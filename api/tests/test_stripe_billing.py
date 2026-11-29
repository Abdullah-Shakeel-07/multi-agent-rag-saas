import hashlib
import hmac
import json
import time
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
import stripe

from app.features.auth.dependencies import UserContext, get_current_company
from app.features.billing import repository, service, stripe_service


@pytest.fixture
def checkout(app, client, monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, get_current_company, lambda: UserContext(
        "company-a", "company-a", "company", "billing@example.com",
    ))
    monkeypatch.setattr(stripe_service.settings, "stripe_price_id", "price_test")
    monkeypatch.setattr(stripe_service.settings, "stripe_webhook_secret", "whsec_test_only")
    company = {"company_id": "company-a", "plan": "free", "stripe_billing_revision": 0}
    session = stripe.StripeObject.construct_from({
        "id": "cs_test_example", "status": "open", "mode": "subscription",
        "url": "https://checkout.stripe.com/c/pay/cs_test_example", "payment_status": "unpaid",
        "subscription": None, "customer": "cus_example", "client_reference_id": "company-a",
    }, None)
    subscription = stripe.StripeObject.construct_from({
        "id": "sub_example", "customer": "cus_example", "status": "active",
        "metadata": {"company_id": "company-a"},
        "items": {"data": [{"price": {"id": "price_test"}, "current_period_end": int(time.time()) + 3600}]},
    }, None)
    sessions = SimpleNamespace(create=Mock(return_value=session), retrieve=Mock(return_value=session))
    subscriptions = SimpleNamespace(retrieve=Mock(return_value=subscription), update=Mock())
    monkeypatch.setattr(stripe_service, "_client", lambda: SimpleNamespace(
        v1=SimpleNamespace(checkout=SimpleNamespace(sessions=sessions), subscriptions=subscriptions),
    ))
    monkeypatch.setattr(repository, "get_company_subscription", lambda _: company.copy())
    monkeypatch.setattr(service, "get_company_subscription", repository.get_company_subscription)

    def remember(_, previous, session_id):
        assert company.get("stripe_checkout_session_id") == previous
        company["stripe_checkout_session_id"] = session_id

    def update(_, revision, snapshot):
        assert company["stripe_billing_revision"] == revision
        company.update(snapshot, stripe_billing_revision=revision + 1)
        return True

    monkeypatch.setattr(repository, "remember_stripe_checkout", remember)
    monkeypatch.setattr(repository, "update_stripe_subscription", update)
    monkeypatch.setattr(repository, "get_company_by_stripe_subscription_id", lambda subscription_id:
        company if company.get("stripe_subscription_id") == subscription_id else None
    )
    return client, company, session, subscription, sessions, subscriptions


def test_checkout_reuses_open_session_and_validates_company_before_granting_pro(checkout):
    client, company, session, _, sessions, _ = checkout
    assert client.post("/billing/checkout").json() == {"checkout_url": session.url}
    assert client.post("/billing/checkout").json() == {"checkout_url": session.url}
    sessions.create.assert_called_once()
    params = sessions.create.call_args.args[0]
    assert params["mode"] == "subscription"
    assert params["line_items"] == [{"price": "price_test", "quantity": 1}]
    assert params["client_reference_id"] == "company-a"
    assert params["success_url"].endswith("session_id={CHECKOUT_SESSION_ID}")

    session.status = "complete"
    session.subscription = "sub_example"
    body = {"session_id": session.id}
    assert client.post("/billing/checkout/confirm", json=body).json() == {"active": False}
    assert company["plan"] == "free"

    session.payment_status = "paid"
    session.client_reference_id = "company-b"
    assert client.post("/billing/checkout/confirm", json=body).status_code == 403
    assert company["plan"] == "free"

    session.client_reference_id = "company-a"
    assert client.post("/billing/checkout/confirm", json=body).json() == {"active": True}
    assert client.post("/billing/checkout/confirm", json=body).json() == {"active": True}
    assert company["stripe_subscription_status"] == "active"
    assert client.get("/billing/subscription").json()["subscription_status"] == "active"
    assert client.post("/billing/checkout").status_code == 409


def test_signed_webhook_is_idempotent_and_tracks_stripe_lifecycle(checkout, monkeypatch):
    client, company, session, subscription, _, subscriptions = checkout
    assert client.post("/billing/checkout").status_code == 200
    session.status = "complete"
    session.payment_status = "paid"
    session.subscription = subscription.id
    processed = {}
    monkeypatch.setattr(repository, "is_webhook_processed", lambda event_id: event_id in processed)
    monkeypatch.setattr(repository, "log_stripe_event", lambda event_id, *args: processed.update({event_id: args}))

    def webhook(event_id, name, payload, good_signature=True):
        body = json.dumps({"id": event_id, "object": "event", "type": name, "data": {"object": payload}}).encode()
        timestamp = int(time.time())
        digest = hmac.new(b"whsec_test_only", str(timestamp).encode() + b"." + body, hashlib.sha256).hexdigest()
        signature = f"t={timestamp},v1={digest if good_signature else 'invalid'}"
        return client.post("/billing/webhook/stripe", content=body, headers={"Stripe-Signature": signature})

    assert webhook("evt_start", "checkout.session.completed", session.to_dict(), False).status_code == 403
    assert company["plan"] == "free"
    assert webhook("evt_start", "checkout.session.completed", session.to_dict()).status_code == 200
    revision = company["stripe_billing_revision"]
    assert webhook("evt_start", "checkout.session.completed", session.to_dict()).status_code == 200
    assert company["stripe_billing_revision"] == revision

    def update_cancellation(_, params):
        subscription.cancel_at_period_end = params["cancel_at_period_end"]
        return subscription

    subscriptions.update.side_effect = update_cancellation
    assert client.post("/billing/cancel").status_code == 200
    assert company["stripe_subscription_status"] == "cancelled"
    assert stripe_service.is_plan_active(company)
    assert client.post("/billing/resume").status_code == 200
    assert company["subscription_ends_at"] is None

    subscription.status = "canceled"
    assert webhook("evt_expired", "customer.subscription.deleted", {"id": subscription.id}).status_code == 200
    assert company["plan"] == "free"
    assert not stripe_service.is_plan_active(company)
