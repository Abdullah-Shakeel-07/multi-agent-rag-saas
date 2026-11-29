"""Subscription status and Pro entitlement checks."""

from datetime import datetime, timezone

from app.core.exceptions import NotFoundError

from .repository import get_company_subscription


def is_plan_active(company: dict) -> bool:
    if company.get("plan") != "pro":
        return False

    status = company.get("stripe_subscription_status")
    if status in ("active", "past_due"):
        return True

    ends_at = company.get("subscription_ends_at")
    if status == "cancelled" and ends_at:
        try:
            return datetime.fromisoformat(ends_at) > datetime.now(timezone.utc)
        except (ValueError, TypeError):
            return False
    return False


def get_subscription_status(company_id: str) -> dict:
    subscription = get_company_subscription(company_id)
    if not subscription:
        raise NotFoundError("Company not found")

    return {
        "plan": subscription["plan"],
        "subscription_status": subscription.get("stripe_subscription_status") or "none",
        "subscription_ends_at": subscription.get("subscription_ends_at"),
        "subscription_renews_at": subscription.get("subscription_renews_at"),
    }
