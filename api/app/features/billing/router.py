"""
Billing router — HTTP endpoints for subscription management.

Mounted at /billing.
"""

import logging

from fastapi import APIRouter, Request, Depends
from starlette.concurrency import run_in_threadpool

from app.core.exceptions import AuthorizationError
from app.features.auth.dependencies import get_current_company, UserContext
from app.features.billing import repository, service, stripe_service
from app.features.billing.schemas import (
    CheckoutConfirmation, CheckoutConfirmationRequest, CheckoutResponse, SubscriptionStatusResponse,
)

logger = logging.getLogger("ragsaas.billing")

router = APIRouter(prefix="/billing", tags=["billing"])


@router.post("/checkout", response_model=CheckoutResponse)
def create_checkout(
    current_company: UserContext = Depends(get_current_company),
):
    """Generate a hosted Stripe Checkout URL for the Pro subscription."""
    url = stripe_service.create_checkout_url(
        company_id=current_company.company_id,
        email=current_company.email,
    )
    return CheckoutResponse(checkout_url=url)


@router.post("/checkout/confirm", response_model=CheckoutConfirmation)
def confirm_checkout(
    data: CheckoutConfirmationRequest,
    current_company: UserContext = Depends(get_current_company),
):
    active = stripe_service.confirm_checkout(current_company.company_id, data.session_id)
    return CheckoutConfirmation(active=active)


@router.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    await run_in_threadpool(
        stripe_service.handle_webhook, await request.body(), request.headers.get("Stripe-Signature", ""),
    )
    return {"status": "ok"}


@router.get("/subscription", response_model=SubscriptionStatusResponse)
def get_subscription(
    current_company: UserContext = Depends(get_current_company),
):
    """Get current subscription status."""
    return service.get_subscription_status(current_company.company_id)


@router.post("/cancel")
def cancel_subscription(
    current_company: UserContext = Depends(get_current_company),
):
    """Cancel the current subscription (effective at end of billing period)."""
    company = repository.get_company_subscription(current_company.company_id)
    if company and company.get("stripe_subscription_id"):
        return stripe_service.set_cancellation(company, cancel=True)
    return service.cancel_subscription(current_company.company_id)


@router.post("/resume")
def resume_subscription(
    current_company: UserContext = Depends(get_current_company),
):
    """Resume a cancelled subscription during the grace period."""
    company = repository.get_company_subscription(current_company.company_id)
    if company and company.get("stripe_subscription_id"):
        return stripe_service.set_cancellation(company, cancel=False)
    return service.resume_subscription(current_company.company_id)


@router.post("/webhook")
async def webhook(request: Request):
    """LemonSqueezy webhook endpoint. No auth — verified via HMAC signature.

    Returns 200 on success or duplicate (idempotent).
    Returns 401 on invalid signature (prevents retries).
    Returns 500 on processing errors (allows LemonSqueezy to retry).
    """
    raw_body = await request.body()
    signature = request.headers.get("x-signature", "")

    try:
        service.handle_webhook(raw_body, signature)
    except AuthorizationError:
        logger.warning("Webhook rejected: invalid signature")
        raise  # 401 — don't retry
    except Exception:
        logger.exception("Webhook processing failed")
        raise  # 500 — LemonSqueezy will retry

    return {"status": "ok"}
