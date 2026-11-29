"""
Billing router — HTTP endpoints for subscription management.

Mounted at /billing.
"""

from fastapi import APIRouter, Request, Depends
from starlette.concurrency import run_in_threadpool

from app.features.auth.dependencies import get_current_company, UserContext
from app.features.billing import service, stripe_service
from app.features.billing.schemas import (
    CheckoutConfirmation, CheckoutConfirmationRequest, CheckoutResponse, SubscriptionStatusResponse,
)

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
    return stripe_service.set_cancellation(current_company.company_id, cancel=True)


@router.post("/resume")
def resume_subscription(
    current_company: UserContext = Depends(get_current_company),
):
    """Resume a cancelled subscription during the grace period."""
    return stripe_service.set_cancellation(current_company.company_id, cancel=False)
