"""
Billing repository — database operations for subscription state.

All functions are synchronous (matching the Supabase SDK pattern).
"""

from typing import Dict, Any, Optional

from app.core.database import db, generate_id


# ---------------------------------------------------------------------------
# Webhook event logging & idempotency
# ---------------------------------------------------------------------------

def is_webhook_processed(event_id: str) -> bool:
    """Check if a webhook event has already been processed (idempotency)."""
    res = (
        db.table("webhook_events")
        .select("id")
        .eq("event_id", event_id)
        .execute()
    )
    return bool(res.data)


def get_company_subscription(company_id: str) -> Optional[Dict[str, Any]]:
    """Get subscription-related fields for a company."""
    res = (
        db.table("companies")
        .select(
            "company_id, plan, "
            "subscription_ends_at, subscription_renews_at, stripe_customer_id, "
            "stripe_subscription_id, stripe_subscription_status, stripe_checkout_session_id, stripe_billing_revision"
        )
        .eq("company_id", company_id)
        .execute()
    )
    return res.data[0] if res.data else None



def get_company_by_stripe_subscription_id(subscription_id: str) -> Optional[Dict[str, Any]]:
    rows = (db.table("companies").select("company_id")
            .eq("stripe_subscription_id", subscription_id).limit(1).execute().data)
    return rows[0] if rows else None


def remember_stripe_checkout(company_id: str, previous: Optional[str], session_id: str) -> None:
    query = db.table("companies").update({"stripe_checkout_session_id": session_id}).eq("company_id", company_id)
    query = query.eq("stripe_checkout_session_id", previous) if previous else query.is_("stripe_checkout_session_id", "null")
    query.execute()


def update_stripe_subscription(company_id: str, revision: int, snapshot: Dict[str, Any]) -> bool:
    result = (db.table("companies").update({**snapshot, "stripe_billing_revision": revision + 1})
              .eq("company_id", company_id).eq("stripe_billing_revision", revision).execute())
    return bool(result.data)


def log_stripe_event(event_id: str, name: str, company_id: str, subscription_id: str) -> None:
    db.table("webhook_events").upsert({
        "id": generate_id(),
        "event_id": event_id,
        "event_name": name,
        "company_id": company_id,
        "stripe_subscription_id": subscription_id,
    }, on_conflict="event_id", ignore_duplicates=True).execute()
