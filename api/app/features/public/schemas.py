"""Public feature — request/response schemas."""

from pydantic import BaseModel, Field
from typing import Optional, Dict, Any


class PublicCompanyInfo(BaseModel):
    company_id: str
    name: str
    slug: str
    chatbot_title: str
    chatbot_description: str
    published_at: Optional[str] = None
    enable_user_portal: bool = True


class BookingChatContext(BaseModel):
    timezone: str | None = Field(default=None, max_length=128)
    receipt: str | None = Field(default=None, max_length=1024)
    state: str | None = Field(default=None, max_length=6000)
    action: str | None = Field(default=None, max_length=80)


class PublicChatMessageRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=10000)
    chat_id: Optional[str] = None
    model: str = "Llama-large"
    booking: BookingChatContext | None = None


class PublicEmbedSettingsResponse(BaseModel):
    settings: Dict[str, Any]


class PublicCompanyInfoResponse(BaseModel):
    company_id: str
    name: str
    slug: str
    chatbot_title: Optional[str] = None
    chatbot_description: Optional[str] = None
    is_published: bool = False
    published_at: Optional[str] = None
