"""
Public router — thin HTTP layer for public chatbot endpoints.
"""

import asyncio

import requests
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from typing import Dict, Any

from app.features.appointments import service as booking_service
from app.features.appointments.schemas import BookingTurn
from app.features.public import service
from app.features.public.schemas import PublicCompanyInfo, PublicChatMessageRequest
from app.core.config import settings

router = APIRouter(prefix="/public", tags=["public"])

MAX_AUDIO_BYTES = 10 * 1024 * 1024
AUDIO_TYPES = {
    "audio/webm", "audio/ogg", "audio/mp4", "audio/wav", "audio/mpeg",
}


@router.get("/chatbot/{company_slug}")
def get_public_chatbot_info(company_slug: str) -> PublicCompanyInfo:
    company = service.get_chatbot_info_by_slug(company_slug)
    return PublicCompanyInfo(**company)


@router.get("/chatbot/{company_slug}/embed-settings")
def get_public_embed_settings(company_slug: str) -> Dict[str, Any]:
    return service.get_embed_settings(company_slug)


@router.post("/chatbot/{company_slug}/chat")
def send_public_message(
    company_slug: str,
    data: PublicChatMessageRequest,
    request: Request,
) -> Response:
    company = service.get_chatbot_info_by_slug(company_slug)
    context = data.booking.model_dump() if data.booking else {}
    booking = booking_service.run_turn(company["company_id"], BookingTurn(message=data.message, **context))
    if booking is not None:
        return JSONResponse(booking.model_dump(mode="json"), headers={"Cache-Control": "no-store"})

    chat_id, session_id, stream = service.send_public_message(
        company=company,
        message=data.message,
        chat_id=data.chat_id,
        model=data.model,
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    )
    # "I'm not booking, how much is a cleaning?" gets an answer and also ends the booking.
    booking_closed = bool(context.get("state")) and booking_service.declines_booking(data.message, in_booking=True)
    return StreamingResponse(
        stream,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Chat-ID": chat_id,
            "X-Session-ID": session_id,
            "X-Company-Slug": company_slug,
            **({"X-Booking-Closed": "true"} if booking_closed else {}),
        },
    )


@router.post("/chatbot/{company_slug}/transcribe")
async def transcribe_public_audio(company_slug: str, request: Request) -> Dict[str, str]:
    # Confirm that this is a published chatbot before spending on transcription.
    service.get_chatbot_info_by_slug(company_slug)
    if not settings.deepgram_api_key:
        raise HTTPException(status_code=503, detail="Voice input is not configured")

    content_type = request.headers.get("content-type", "").split(";", 1)[0].lower()
    if content_type not in AUDIO_TYPES:
        raise HTTPException(status_code=415, detail="Unsupported audio format")
    audio = bytearray()
    async for chunk in request.stream():
        audio.extend(chunk)
        if len(audio) > MAX_AUDIO_BYTES:
            raise HTTPException(status_code=413, detail="Audio recording is too large")
    if not audio:
        raise HTTPException(status_code=400, detail="Audio recording is empty")

    try:
        response = await asyncio.to_thread(
            requests.post,
            "https://api.deepgram.com/v1/listen",
            params={"model": "nova-3", "smart_format": "true", "language": "multi", "mip_opt_out": "true"},
            headers={"Authorization": f"Token {settings.deepgram_api_key}", "Content-Type": content_type},
            data=bytes(audio),
            timeout=30,
        )
        response.raise_for_status()
        transcript = response.json()["results"]["channels"][0]["alternatives"][0]["transcript"].strip()
    except (requests.RequestException, ValueError, KeyError, IndexError, TypeError) as exc:
        raise HTTPException(status_code=502, detail="Transcription failed") from exc
    if not transcript:
        raise HTTPException(status_code=422, detail="No speech detected")
    return {"transcript": transcript}


@router.get("/company/{company_slug}/info")
def get_public_company_info(company_slug: str) -> Dict[str, Any]:
    return service.get_public_company_info(company_slug)


@router.get("/health")
def health_check() -> Dict[str, str]:
    return {"status": "healthy", "service": "public_chatbot"}
