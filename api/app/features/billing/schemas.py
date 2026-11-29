"""
Billing schemas — request/response models for subscription management.
"""

from pydantic import BaseModel, Field
from typing import Optional


class CheckoutResponse(BaseModel):
    checkout_url: str


class CheckoutConfirmationRequest(BaseModel):
    session_id: str = Field(pattern=r"^cs_(test|live)_[A-Za-z0-9]+$", max_length=200)


class CheckoutConfirmation(BaseModel):
    active: bool


class SubscriptionStatusResponse(BaseModel):
    plan: str
    ls_subscription_status: str
    subscription_status: str
    subscription_ends_at: Optional[str] = None
    subscription_renews_at: Optional[str] = None
    manage_url: Optional[str] = None
