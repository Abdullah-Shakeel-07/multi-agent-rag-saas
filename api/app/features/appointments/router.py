from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from app.features.auth.dependencies import UserContext, get_current_company
from app.features.public.service import get_chatbot_info_by_slug

from . import repository
from .schemas import AppointmentSettings

router = APIRouter(tags=["appointments"])


@router.get("/appointments/settings")
def get_settings(company: UserContext = Depends(get_current_company)) -> AppointmentSettings:
    return repository.get_settings(company.company_id)


@router.put("/appointments/settings")
def save_settings(schedule: AppointmentSettings, company: UserContext = Depends(get_current_company)) -> AppointmentSettings:
    repository.save_settings(company.company_id, schedule)
    return schedule


@router.get("/appointments")
def list_appointments(
    page: int = Query(1, ge=1, le=100000),
    page_size: int = Query(20, ge=1, le=500),
    start: datetime | None = None,
    end: datetime | None = None,
    company: UserContext = Depends(get_current_company),
):
    if (start is None) != (end is None) or (
        start is not None and end is not None and (
            start.utcoffset() is None or end.utcoffset() is None or
            not timedelta(0) < end - start <= timedelta(days=62)
        )
    ):
        raise HTTPException(422, "Use a time-zone-aware range of up to 62 days.")
    return repository.list_bookings(company.company_id, page, page_size, start, end)


@router.get("/public/chatbot/{company_slug}/booking")
def booking_status(company_slug: str, response: Response) -> dict[str, bool]:
    response.headers["Cache-Control"] = "no-store"
    company = get_chatbot_info_by_slug(company_slug)
    return {"enabled": repository.get_settings(company["company_id"]).enabled}
