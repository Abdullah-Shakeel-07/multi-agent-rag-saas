from datetime import datetime

from postgrest.exceptions import APIError

from app.core.database import db
from app.core.exceptions import AppException

from .schemas import AppointmentSettings


def _execute(query):
    try:
        return query.execute()
    except APIError as error:
        if error.code == "PGRST205":
            raise AppException("Appointments are unavailable until the database migration is applied.", 503) from error
        raise


def get_settings(company_id: str) -> AppointmentSettings:
    response = _execute(db.table("appointment_settings").select("*").eq("company_id", company_id))
    return AppointmentSettings.model_validate(response.data[0]) if response.data else AppointmentSettings()


def save_settings(company_id: str, schedule: AppointmentSettings) -> None:
    _execute(db.table("appointment_settings").upsert({
        "company_id": company_id,
        **schedule.model_dump(),
    }))


def busy_ranges(company_id: str, start: datetime, end: datetime) -> list[tuple[datetime, datetime]]:
    query = (db.table("appointments").select("starts_at,ends_at").eq("company_id", company_id)
             .lt("starts_at", end.isoformat()).gt("ends_at", start.isoformat()).order("starts_at").order("id"))
    ranges = []
    while True:
        rows = _execute(query.range(len(ranges), len(ranges) + 499)).data
        ranges.extend((datetime.fromisoformat(row["starts_at"]), datetime.fromisoformat(row["ends_at"])) for row in rows)
        if len(rows) < 500:
            return ranges



def list_bookings(company_id: str, page: int, size: int, start: datetime | None, end: datetime | None):
    query = db.table("appointments").select(
        "id,starts_at,ends_at,full_name,email,phone", count="exact"
    ).eq("company_id", company_id)
    if start is not None:
        query = query.gt("ends_at", start.isoformat())
    if end is not None:
        query = query.lt("starts_at", end.isoformat())
    offset = (page - 1) * size
    response = _execute(query.order("starts_at", desc=start is None).order("id").range(offset, offset + size - 1))
    return {"items": response.data, "total": response.count or 0, "page": page, "page_size": size}


def get_booking(company_id: str, booking_id: str) -> dict | None:
    query = db.table("appointments").select("*").eq("company_id", company_id).eq("id", booking_id)
    rows = _execute(query).data
    return rows[0] if rows else None


def create_booking(company_id: str, booking_id: str, start: datetime, end: datetime, timezone: str, contact: dict) -> dict:
    response = _execute(db.table("appointments").insert({
        "id": booking_id,
        "company_id": company_id,
        "starts_at": start.isoformat(),
        "ends_at": end.isoformat(),
        "timezone": timezone,
        **contact,
    }))
    return response.data[0]
