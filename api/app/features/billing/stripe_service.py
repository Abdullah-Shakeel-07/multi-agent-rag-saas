"""Stripe Checkout and subscription synchronization for the Pro plan."""

from datetime import datetime, timezone
import logging
from urllib.parse import urlsplit

import stripe

from app.core.config import settings
from app.core.exceptions import AppException, AuthorizationError, ConflictError, NotFoundError, ValidationError

from . import repository
from .service import is_plan_active

logger = logging.getLogger("ragsaas.billing")
TERMINAL_STATUSES = {"canceled", "incomplete_expired", "unpaid"}
CHECKOUT_EVENTS = {"checkout.session.completed", "checkout.session.async_payment_succeeded"}
SUBSCRIPTION_EVENTS = {
    "customer.subscription.updated", "customer.subscription.deleted",
    "customer.subscription.paused", "customer.subscription.resumed",
}


def _client() -> stripe.StripeClient:
    if not settings.stripe_secret_key:
        raise AppException("Stripe checkout is not configured. Set STRIPE_SECRET_KEY on the API.", 503)
    return stripe.StripeClient(
        settings.stripe_secret_key, stripe_version="2025-04-30.basil", max_network_retries=2,
    )


def _stripe_call(call, *args, **kwargs):
    try:
        return call(*args, **kwargs)
    except stripe.StripeError as error:
        logger.warning("Stripe request failed (status=%s, code=%s)", error.http_status, error.code)
        raise AppException("Stripe could not complete the billing request. Check the API configuration and try again.", 502) from error


def _company(company_id: str) -> dict:
    company = repository.get_company_subscription(company_id)
    if not company:
        raise NotFoundError("Company not found")
    return company


def _checkout_url(session) -> str:
    url = session.url
    parsed = urlsplit(url or "")
    if parsed.scheme != "https" or parsed.netloc != "checkout.stripe.com":
        raise AppException("Stripe did not return a valid checkout URL.", 502)
    return url


def create_checkout_url(company_id: str, email: str | None) -> str:
    client = _client()
    if not settings.stripe_price_id:
        raise AppException("Stripe checkout is not configured. Set STRIPE_PRICE_ID to the recurring Pro price.", 503)
    company = _company(company_id)
    if is_plan_active(company):
        raise ConflictError("This company already has Pro access.")
    sessions = client.v1.checkout.sessions
    previous = company.get("stripe_checkout_session_id")
    if previous:
        session = _stripe_call(sessions.retrieve, previous)
        if session.status == "open":
            return _checkout_url(session)
        if session.status == "complete" and session.subscription:
            subscription = _stripe_call(client.v1.subscriptions.retrieve, session.subscription)
            if subscription.status not in TERMINAL_STATUSES:
                if session.payment_status in {"paid", "no_payment_required"}:
                    _sync_subscription(client, company_id, session.subscription, checkout=session)
                raise ConflictError("This checkout is already complete. Open Settings to check your subscription.")

    dashboard = settings.admin_dashboard_url.rstrip("/")
    params = {
        "mode": "subscription",
        "payment_method_types": ["card"],
        "line_items": [{"price": settings.stripe_price_id, "quantity": 1}],
        "success_url": dashboard + "/settings?billing=success&session_id={CHECKOUT_SESSION_ID}",
        "cancel_url": dashboard + "/settings",
        "client_reference_id": company_id,
        "subscription_data": {"metadata": {"company_id": company_id}},
    }
    if company.get("stripe_customer_id"):
        params["customer"] = company["stripe_customer_id"]
    elif email:
        params["customer_email"] = email

    # Reuse the same Stripe session if Checkout is clicked concurrently.
    session = _stripe_call(
        sessions.create,
        params,
        options={"idempotency_key": f"pro-checkout:{company_id}:{previous or 'initial'}:{settings.stripe_price_id}"},
    )
    url = _checkout_url(session)
    repository.remember_stripe_checkout(company_id, previous, session.id)
    return url


def _date(timestamp: int | None) -> str | None:
    return datetime.fromtimestamp(timestamp, tz=timezone.utc).isoformat() if timestamp else None


def _snapshot(subscription) -> dict:
    data = subscription.to_dict()
    status = data["status"]
    # Basil and newer versions place the billing period on the item.
    period_end = max((item.get("current_period_end") or 0 for item in data["items"]["data"]), default=0)
    pro = status in {"active", "trialing", "past_due"}
    ends_at = None
    renews_at = None
    cancel_at = data.get("cancel_at")
    if pro and (data.get("cancel_at_period_end") or cancel_at):
        status = "cancelled"
        ends_at = _date(cancel_at or period_end)
    elif pro:
        status = "past_due" if status == "past_due" else "active"
        renews_at = _date(period_end)
    elif status in TERMINAL_STATUSES:
        status = "expired"

    return {
        "stripe_customer_id": subscription.customer,
        "stripe_subscription_id": subscription.id,
        "stripe_subscription_status": status,
        "plan": "pro" if pro else "free",
        "subscription_ends_at": ends_at,
        "subscription_renews_at": renews_at,
    }


def _sync_subscription(client, company_id: str, subscription_id: str, *, checkout=None) -> bool:
    for _ in range(3):
        company = _company(company_id)
        known = company.get("stripe_subscription_id") == subscription_id
        if not known:
            if checkout is None or company.get("stripe_checkout_session_id") != checkout.id:
                return False
            if is_plan_active(company):
                raise ConflictError("This company already has Pro access.")
        # Read after the local revision. If another worker updates that revision
        # first, retrieve the latest Stripe state again before retrying.
        subscription = _stripe_call(client.v1.subscriptions.retrieve, subscription_id)
        if subscription.to_dict().get("metadata", {}).get("company_id") != company_id:
            raise AuthorizationError("Stripe subscription does not belong to this company.")
        if not known:
            if checkout.customer != subscription.customer:
                raise AuthorizationError("Stripe checkout customer does not match this subscription.")
            if not any(item.price.id == settings.stripe_price_id for item in subscription["items"].data):
                raise ValidationError("The checkout does not contain the configured Pro price.")
            if subscription.status not in {"active", "trialing"}:
                return False

        snapshot = _snapshot(subscription)
        if repository.update_stripe_subscription(company_id, company["stripe_billing_revision"], snapshot):
            return is_plan_active(snapshot)

    raise AppException("Subscription is being updated. Please try again.", 503)


def _confirm_checkout(client, session, company_id: str) -> bool:
    if session.client_reference_id != company_id or session.mode != "subscription":
        raise AuthorizationError("Stripe checkout does not belong to this company.")
    if session.status != "complete" or session.payment_status not in {"paid", "no_payment_required"}:
        return False
    if not session.subscription:
        return False
    return _sync_subscription(client, company_id, session.subscription, checkout=session)


def confirm_checkout(company_id: str, session_id: str) -> bool:
    client = _client()
    session = _stripe_call(client.v1.checkout.sessions.retrieve, session_id)
    return _confirm_checkout(client, session, company_id)


def handle_webhook(raw_body: bytes, signature: str) -> None:
    if not settings.stripe_webhook_secret:
        raise AppException("Stripe webhook signing secret is not configured.", 503)
    try:
        event = stripe.Webhook.construct_event(raw_body, signature, settings.stripe_webhook_secret)
    except (ValueError, stripe.SignatureVerificationError) as error:
        raise AuthorizationError("Invalid Stripe webhook signature or payload.") from error

    if event.type not in CHECKOUT_EVENTS | SUBSCRIPTION_EVENTS or repository.is_webhook_processed(event.id):
        return

    payload = event.data.object
    if event.type in CHECKOUT_EVENTS:
        company_id = payload.client_reference_id
        subscription_id = payload.subscription
        if not company_id or not subscription_id:
            return
        client = _client()
        session = _stripe_call(client.v1.checkout.sessions.retrieve, payload.id)
        # Checkout can complete before the session ID is visible locally.
        # Leave the event retryable until the authenticated session can be applied.
        if not _confirm_checkout(client, session, company_id):
            raise AppException("Stripe checkout is awaiting activation.", 503)
    else:
        subscription_id = payload.id
        company = repository.get_company_by_stripe_subscription_id(subscription_id)
        if not company:
            return
        company_id = company["company_id"]
        _sync_subscription(_client(), company_id, subscription_id)
    repository.log_stripe_event(event.id, event.type, company_id, subscription_id)


def set_cancellation(company_id: str, *, cancel: bool) -> dict:
    subscription_id = _company(company_id).get("stripe_subscription_id")
    if not subscription_id:
        raise ValidationError("No Stripe subscription found.")

    client = _client()
    subscription = _stripe_call(client.v1.subscriptions.retrieve, subscription_id)
    if subscription.status not in {"active", "trialing", "past_due"}:
        raise ValidationError("No active Stripe subscription can be updated.")
    _stripe_call(client.v1.subscriptions.update, subscription_id, {"cancel_at_period_end": cancel})
    _sync_subscription(client, company_id, subscription_id)
    return {"message": "Cancellation scheduled at the end of the billing period." if cancel else "Subscription resumed."}
