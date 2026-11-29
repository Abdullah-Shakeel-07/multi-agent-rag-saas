"""Booking flow, tenant isolation and calendar time edge cases."""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from postgrest.exceptions import APIError
from pydantic import ValidationError

from app.features.appointments import repository, service
from app.features.auth.dependencies import UserContext, get_current_company
from app.features.appointments.schemas import AppointmentSettings
from app.features.public import router as public_router


def test_schedule_rejects_overlapping_hours():
    with pytest.raises(ValidationError, match="cannot overlap"):
        AppointmentSettings(weekly={"1": [
            {"start": "09:00", "end": "12:00"},
            {"start": "11:00", "end": "13:00"},
        ]})


def test_slots_skip_past_busy_and_nonexistent_wall_times():
    schedule = AppointmentSettings(timezone="Europe/Paris", weekly={"6": [
        {"start": "01:00", "end": "05:00"},
    ]})
    now = datetime(2026, 3, 29, 0, 30, tzinfo=UTC)
    busy = [(datetime(2026, 3, 29, 1, 30, tzinfo=UTC), datetime(2026, 3, 29, 2, tzinfo=UTC))]
    slots = list(service.available_slots(schedule, date(2026, 3, 29), now, busy))
    timezone = ZoneInfo(schedule.timezone)
    assert [slot.astimezone(timezone).strftime("%H:%M") for slot in slots] == ["03:00", "04:00", "04:30"]


def test_relative_dates_use_the_company_local_date():
    now = datetime(2026, 11, 29, 23, 30, tzinfo=ZoneInfo("Europe/Paris"))
    assert service.parse_date("Book for tomorrow at 9 am", now) == date(2026, 11, 30)
    assert service.parse_date("Book for last Monday", now) == date(2026, 11, 23)
    assert service.parse_date("Book in 3 days", now) == date(2026, 12, 2)


@pytest.mark.parametrize("message", [
    "1 decmeber", "1 demeber 2026", "book for 1 decmeber at noon", "Decmeber 1, 2026", "1 Dec",
])
def test_typed_month_dates(message):
    now = datetime(2026, 11, 29, 12, tzinfo=UTC)
    assert service.parse_date(message, now) == date(2026, 12, 1)


@pytest.fixture
def booking_api(client, monkeypatch):
    monkeypatch.setattr(public_router.service, "get_chatbot_info_by_slug", lambda slug: {"company_id": slug})
    schedule = AppointmentSettings(enabled=True, timezone="UTC", weekly={
        str(day): [{"start": "09:00", "end": "10:00"}] for day in range(7)
    })
    bookings = {}
    monkeypatch.setattr(repository, "get_settings", lambda _: schedule)
    monkeypatch.setattr(repository, "busy_ranges", lambda *_: [])
    monkeypatch.setattr(repository, "get_booking", lambda company, key: bookings.get((company, key)))

    def create(company, key, start, end, timezone, contact):
        booking = {"starts_at": start.isoformat(), "timezone": timezone, **contact}
        bookings[company, key] = booking
        return booking

    monkeypatch.setattr(repository, "create_booking", create)

    def send(message, state=None, action=None, tenant="demo", **context):
        return client.post(f"/public/chatbot/{tenant}/chat", json={
            "message": message, "booking": {"state": state, "action": action, **context},
        })

    return send, bookings


def _collect_contact(send, reply):
    assert reply["input_kind"] == "full_name"
    assert not reply["choices"]
    for message in ("Jane Example", "jane@example.com", "+33 612345678"):
        reply = send(message, reply["state"]).json()
    return reply


def test_booking_requires_confirmation_and_can_be_retried(booking_api):
    send, bookings = booking_api
    response = send("I need a booking tomorrow at 6:30 pm", timezone="Asia/Tokyo")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    reply = response.json()
    assert "18:30 is available" in reply["message"]
    selection = _collect_contact(send, reply)
    assert "for Jane Example?" in selection["message"]
    assert [choice["action"] for choice in selection["choices"]] == ["confirm", "date"]
    assert not bookings

    cross_tenant = send("Confirm booking", selection["state"], "confirm", tenant="other")
    assert cross_tenant.status_code == 410

    first = send("Confirm booking", selection["state"], "confirm").json()
    retry = send("Confirm booking", selection["state"], "confirm").json()
    assert "18:30" in first["message"] and "UTC" not in first["message"]
    assert send("show my booking", receipt=first["receipt"], timezone="Asia/Tokyo").json()["message"] == first["message"]
    for context in ({}, {"receipt": "invalid"}, {"receipt": first["receipt"], "tenant": "other"}):
        assert "Jane" not in send("show my booking", **context).json()["message"]
    assert first == retry
    assert first["confirmed"] and first["state"] is None and len(bookings) == 1
    assert "Jane Example" in first["message"] and "jane@example.com" in first["message"]


def test_past_date_rejected_and_typed_time_supports_conflict_recovery(booking_api, monkeypatch):
    send, bookings = booking_api
    yesterday = (datetime.now(UTC).date() - timedelta(days=1)).isoformat()
    reply = send(f"Book an appointment on {yesterday}").json()
    assert reply["input_kind"] == "date"
    assert "from today" in reply["message"]
    slots = send("tomorrow", reply["state"]).json()
    selection = send("9:30 am", slots["state"]).json()
    selection = _collect_contact(send, selection)

    def unavailable(*_):
        raise APIError({"code": "23P01", "message": "Overlapping slot"})

    monkeypatch.setattr(repository, "create_booking", unavailable)
    reply = send("yes", selection["state"]).json()
    assert not bookings
    assert not reply["confirmed"]
    assert "no longer available" in reply["message"]
    assert any(choice["label"].startswith("09:00") for choice in reply["choices"])
    new_slot = send("09:00", reply["state"]).json()
    assert "for Jane Example?" in new_slot["message"]


def test_availability_question_shows_slots_and_accepts_typed_cancellation(booking_api):
    send, bookings = booking_api
    slots = send("What slots are available for Monday?").json()
    assert "Available times on Monday" in slots["message"]
    assert [choice["label"] for choice in slots["choices"]] == ["09:00", "09:30", "Choose another date"]

    cancelled = send("Cancel booking.", slots["state"]).json()
    assert cancelled["state"] is None
    assert not cancelled["choices"] and not bookings
    assert "Booking cancelled" in cancelled["message"]

    restarted = send("Book an appointment", action="start").json()
    assert restarted["input_kind"] == "date"
    assert not restarted["choices"]


def test_unapplied_migration_reports_service_unavailable(app, client, _mock_supabase, monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, get_current_company, lambda: UserContext("demo", "demo", "company"))
    monkeypatch.setattr(repository, "db", _mock_supabase)
    query = _mock_supabase.table.return_value.select.return_value.eq.return_value
    query.execute.side_effect = APIError({"code": "PGRST205", "message": "Table not found"})

    response = client.get("/appointments/settings")

    assert response.status_code == 503
    assert "database migration" in response.json()["detail"]


def test_date_picker_only_lists_local_days_with_a_remaining_slot(monkeypatch):
    now = datetime(2026, 11, 30, 23, 45, tzinfo=UTC)
    schedule = AppointmentSettings(enabled=True, timezone="UTC", weekly={
        "0": [{"start": "23:00", "end": "23:30"}],
        "1": [{"start": "23:00", "end": "23:30"}],
    })
    busy_start = datetime(2026, 12, 1, 23, tzinfo=UTC)
    monkeypatch.setattr(repository, "busy_ranges", lambda *_: [(busy_start, busy_start + timedelta(minutes=30))])
    state = {"company_id": "demo", "visitor_zone": "Asia/Tokyo"}
    reply = service._date_prompt(schedule, state, now, "Choose a date.")
    # Monday's slot has passed and Tuesday's is booked. Next Monday evening is Tuesday in Tokyo.
    assert reply.available_dates[:2] == [date(2026, 12, 8), date(2026, 12, 9)]
    assert all(day.weekday() in {1, 2} for day in reply.available_dates)
