"""Route booking turns through deterministic scheduling tools."""

import re
from collections import Counter
from datetime import UTC, date, datetime, time, timedelta
from difflib import get_close_matches
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import dateparser
import jwt
from fastapi import HTTPException
from postgrest.exceptions import APIError
from pydantic import EmailStr, TypeAdapter, ValidationError

from app.core.config import settings
from app.core.email import accepts_mail

from . import repository
from .schemas import AppointmentSettings, BookingChoice, BookingReply, BookingTurn

BOOKING_INTENT = re.compile(
    r"\b(?:book(?:ing)?|schedule|reserve|make|set up)\b.{0,48}\b(?:appointments?|bookings?|slots?|consultations?)\b"
    r"|\b(?:appointments?|slots?)\b.{0,32}\b(?:available|availability|book|open|free)\b"
    r"|\b(?:available|availability|open|free)\b.{0,32}\b(?:appointments?|slots?)\b"
    r"|\b(?:book|schedule|reserve)\s+(?:for|on)\b"
    r"|\b(?:need|want|like)\s+(?:an?\s+)?(?:appointment|booking|slot)\b"
    r"|^(?:book|appointments?|booking|book now)[.!? ]*$",
    re.IGNORECASE,
)
QUESTION = re.compile(
    r"^(?:(?:who|what|when|where|why|how|which|do|does|is|are|can|could|will|would)\b(?:\W+\w+){3}|tell me\b|i have (?:a|another) question\b)",
    re.I,
)
# Questions the booking flow answers itself, such as "any other times?" or "can you confirm it?".
BOOKING_QUESTION = re.compile(
    r"\b(?:what|which|any|other|more|another|different)\s+(?:other\s+|free\s+)?(?:times?|days?|dates?|slots?)\b(?!.*\b(?:open|close|opening|closing)\b)"
    r"|\b(?:earlier|later)\W*$"
    r"|\b(?:can|could|would|will)\s+(?:you|i|we)\s+(?:please\s+)?(?:book|reserve|schedule|reschedule|confirm|cancel|change)\b"
    r"|\bis\s+(?:it|my \w+|the \w+)\s+(?:booked|confirmed|cancelled|canceled)\b",
    re.I,
)
# "I don't want to book the slot", "I'm not booking anything on Friday"
DECLINE = re.compile(
    r"\b(?:(?:do not|don't|dont|did not|didn't|will not|won't|would not|wouldn't|not|no longer)\s+(?:(?:really|actually|even|currently)\s+)?"
    r"(?:(?:want|wanna|need|wish|like|plan|intend|trying|looking|going|gonna|planning|ready|here)\s+(?:to\s+)?(?:(?:really|actually)\s+)?)?"
    r"(?:book|booking|reserve|reserving|schedule|scheduling|make an? (?:appointment|booking)|making an? (?:appointment|booking))"
    r"|(?:do not|don't|dont|didn't|no longer)\s+(?:(?:really|actually|even)\s+)?(?:want|need)\s+(?:(?:an?|the|this|that|any)\s+)?(?:appointments?|bookings?|slots?)(?=\W*$|\s*[.,!?]|\s+(?:for|right|now|today|anymore|yet)\b))\b"
    r"(?:\s+(?:an?|the|this|that|any|anything|it|one|appointments?|slots?|bookings?|on|for|at|right|now|next|today|tomorrow"
    r"|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b)*",
    re.I,
)
# These only mean "no booking" while a booking is open.
SOFT_DECLINE = re.compile(
    r"\b(?:just|only)\s+(?:asking|checking|wondering|curious|browsing|looking(?!\s+for))\b"
    r"|\bnot\s+(?:right\s+now|now|today|yet|interested)\b|\bno\W+(?:thanks?|thank you)\b|^\W*(?:no|nope|nah)\W*$"
    r"|\bmaybe\s+(?:later|another\s+(?:time|day))\b|\bnever\s?mind\b|\bforget\s+(?:about\s+)?it\b|\bchanged\s+my\s+mind\b",
    re.I,
)
SMALL_TALK = re.compile(r"^(?:hello|hi|hey|thanks?|thank you|good (?:morning|afternoon|evening)|bye|goodbye)\b", re.I)
# Words that may be an attempt to pick a date or time, so the booking flow keeps the message.
PICKING = re.compile(
    r"\d|\b(?:first|second|third|last|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|quarter|o'?clock"
    r"|morning|afternoon|evening|midday|weeks?|weekend|months?|days?|dates?|times?|slots?|calendar|book\w*|appointments?|reserve|schedule"
    r"|early|earliest|earlier|late|later|latest|soon|soonest|asap|any\w*|available|that|this|it|works?|fine|yes|ok|okay|sure|please|put)\b",
    re.I,
)
CLOCK = re.compile(r"(?<![\d:-])(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*[ap]\.?m\.?(?!\w)|\b(?:[01]?\d|2[0-3]):[0-5]\d\b", re.I)
DATE = re.compile(
    r"\b\d{4}-\d{2}-\d{2}\b|\b(?:today|tomorrow|yesterday|(?:(?:next|last)\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b"
    r"|\bin\s+\d{1,3}\s+(?:days?|weeks?)\b"
    r"|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?"
    r"|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+\d{4})?",
    re.I,
)
MONTH_NAMES = ("january", "february", "march", "april", "may", "june", "july", "august",
               "september", "october", "november", "december")
MONTH_AND_DAY = re.compile(
    r"(?=(?:\b(?P<day_first>\d{1,2}(?:st|nd|rd|th)?)\s+(?P<after>[a-z]{3,12})\b"
    r"|\b(?P<before>[a-z]{3,12})\s+(?P<day_last>\d{1,2}(?:st|nd|rd|th)?)\b))", re.I
)
WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
EMAIL = TypeAdapter(EmailStr)
CONTACT_PROMPTS = {
    "full_name": "What’s your full name?",
    "email": "What’s your email address?",
    "phone": "What’s your phone number, including the country code if applicable?",
}
CONFIRM = BookingChoice(label="Confirm booking", action="confirm")
CHANGE_DATE = BookingChoice(label="Choose another date", action="date")
DATE_PROMPT = "What date works for you?"
MAX_DAYS = 180


def _state_token(state: dict) -> str:
    return jwt.encode({**state, "aud": "appointment-chat", "exp": datetime.now(UTC) + timedelta(minutes=30)},
                      settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def _decode_state(token: str, company_id: str) -> dict:
    try:
        state = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm],
                           audience="appointment-chat", options={"require": ["exp", "aud"]})
    except jwt.PyJWTError as error:
        raise HTTPException(410, "Booking session expired. Ask to book an appointment to start again.") from error
    if state.get("company_id") != company_id:
        raise HTTPException(410, "Booking session expired. Ask to book an appointment to start again.")
    return state


def reply(state: dict, message: str, choices: list[BookingChoice] | None = None, input_kind: str = "text") -> BookingReply:
    return BookingReply(message=message, state=_state_token(state), choices=choices or [], input_kind=input_kind)


def _date_match(message: str):
    exact = DATE.search(message)
    if exact:
        return exact

    for match in MONTH_AND_DAY.finditer(message):
        word = (match["before"] or match["after"]).lower()
        months = [month for month in MONTH_NAMES if month[:3] == word]
        if not months and len(word) >= 5:
            months = get_close_matches(word, MONTH_NAMES, n=2, cutoff=0.8)
        if len(months) == 1:
            start, end = match.span("before" if match["before"] else "after")
            return DATE.search(message[:start] + months[0] + message[end:])
    return None


def parse_date(message: str, now: datetime) -> date | None:
    match = _date_match(message)
    if not match:
        return None
    text = match.group().lower()
    weekday = text.split()[-1]
    if weekday in WEEKDAYS:
        index = WEEKDAYS.index(weekday)
        if text.startswith("last "):
            return now.date() - timedelta(days=(now.weekday() - index) % 7 or 7)
        return now.date() + timedelta(days=(index - now.weekday()) % 7 or 7)
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        try:
            return date.fromisoformat(text)
        except ValueError:
            return None
    parsed = dateparser.parse(text, languages=["en"], settings={
        "RELATIVE_BASE": now.replace(tzinfo=None),
        "PREFER_DATES_FROM": "future",
    })
    return parsed.date() if parsed is not None else None


def format_day(day) -> str:
    return f"{day.day} {day.strftime('%B %Y')}"


def format_clock(moment: datetime) -> str:
    return f"{moment.hour % 12 or 12}:{moment.minute:02d} {'AM' if moment.hour < 12 else 'PM'}"


def parse_clock(message: str) -> str | None:
    for word, clock in (("noon", "12:00"), ("midnight", "00:00")):
        if re.search(rf"\b{word}\b", message, re.I):
            return clock
    match = CLOCK.search(message)
    if not match:
        return None
    value = match.group().lower().replace(".", "").replace(" ", "")
    for format_string in ("%I:%M%p", "%I%p", "%H:%M"):
        try:
            return datetime.strptime(value, format_string).strftime("%H:%M")
        except ValueError:
            continue
    return None


def _utc_times(local: datetime, timezone: ZoneInfo) -> set[datetime]:
    candidates = {local.replace(tzinfo=timezone, fold=fold).astimezone(UTC) for fold in (0, 1)}
    return {instant for instant in candidates if instant.astimezone(timezone).replace(tzinfo=None) == local}


def available_slots(schedule: AppointmentSettings, day: date, now: datetime, busy: list[tuple[datetime, datetime]]):
    timezone = ZoneInfo(schedule.timezone)
    duration = timedelta(minutes=schedule.slot_minutes)
    midnight = datetime.combine(day, time.min)
    for window in sorted(schedule.weekly.get(str(day.weekday()), []), key=lambda window: window.start):
        start = datetime.combine(day, time.fromisoformat(window.start))
        end = midnight + timedelta(days=1) if window.end == "24:00" else datetime.combine(day, time.fromisoformat(window.end))
        while start + duration <= end:
            valid_ends = _utc_times(start + duration, timezone)
            for instant in sorted(_utc_times(start, timezone)):
                finish = instant + duration
                if instant > now and finish in valid_ends and not any(a < finish and instant < b for a, b in busy):
                    yield instant
            start += duration


def _date_prompt(schedule: AppointmentSettings, state: dict, now: datetime, message: str) -> BookingReply:
    visitor = ZoneInfo(state.get("visitor_zone") or schedule.timezone)
    business = ZoneInfo(schedule.timezone)
    today = now.astimezone(visitor).date()
    limit = today + timedelta(days=MAX_DAYS + 1)
    end = datetime.combine(limit, time.min, tzinfo=visitor)
    busy = repository.busy_ranges(state["company_id"], now, end + timedelta(minutes=schedule.slot_minutes))
    days = set()
    business_day = now.astimezone(business).date()
    while business_day <= end.astimezone(business).date():
        midnight = datetime.combine(business_day, time.min, tzinfo=business)
        next_midnight = midnight + timedelta(days=1)
        day_busy = [(a, b) for a, b in busy if a < next_midnight and midnight < b]
        for slot in available_slots(schedule, business_day, now, day_busy):
            day = slot.astimezone(visitor).date()
            if today <= day < limit:
                days.add(day)
        business_day += timedelta(days=1)
    if not days:
        return BookingReply(message="There are no upcoming appointments available to book.")
    result = reply(state, message, input_kind="date")
    result.available_dates = sorted(days)
    return result


def _slots(schedule: AppointmentSettings, state: dict, day: date, now: datetime, prefix: str = "") -> BookingReply:
    timezone = ZoneInfo(schedule.timezone)
    visitor = ZoneInfo(state.get("visitor_zone") or schedule.timezone)
    today = now.astimezone(visitor).date()
    if day < today or day > today + timedelta(days=MAX_DAYS):
        state.update(step="date", day=None, preferred=None, selected=None)
        return _date_prompt(schedule, state, now, f"Choose a date from today through the next {MAX_DAYS} days.")

    start = datetime.combine(day, time.min, tzinfo=visitor)
    end = datetime.combine(day + timedelta(days=1), time.min, tzinfo=visitor)
    busy = repository.busy_ranges(state["company_id"], start.astimezone(UTC), end.astimezone(UTC) + timedelta(minutes=schedule.slot_minutes))
    business_day = start.astimezone(timezone).date()
    slots = []
    while business_day <= end.astimezone(timezone).date():
        slots.extend(slot for slot in available_slots(schedule, business_day, now, busy)
                     if slot.astimezone(visitor).date() == day)
        business_day += timedelta(days=1)
    state.update(step="slot", day=day.isoformat(), selected=None)
    label = format_day(day)
    if not slots:
        state.update(step="date", day=None)
        return _date_prompt(schedule, state, now, f"{prefix}There are no available slots on {label}. Choose another date.")
    choices = [BookingChoice(label=format_clock(slot.astimezone(visitor)), action=slot.isoformat())
               for slot in slots]
    time_counts = Counter(choice.label for choice in choices)
    for choice in choices:
        if time_counts[choice.label] > 1:
            fold = datetime.fromisoformat(choice.action).astimezone(visitor).fold
            choice.label += " (second)" if fold else " (first)"
    requested = state.get("preferred")
    if requested:
        matching = [choice for choice in choices if parse_clock(choice.label) == requested]
        state["preferred"] = None
        if len(matching) == 1:
            return _select(schedule, state, matching[0], day)
        offered = bool(matching)
        prefix += f"{requested} is available. " if offered else f"{requested} is unavailable. "
    return reply(state, f"{prefix}Available times on {label}. Tap a time or type it.",
                 [*choices, CHANGE_DATE])


def declines_booking(message: str, in_booking: bool) -> bool:
    """True when the visitor says they don't want to book, and asks for no other date, time or slot."""
    text = message.replace("’", "'")
    rest = DECLINE.sub(" ", text)
    if in_booking:
        rest = SOFT_DECLINE.sub(" ", rest)
    if rest == text or _date_match(rest) or parse_clock(rest) or BOOKING_QUESTION.search(rest):
        return False
    # "I'm not booking, I was just asking about a free slot" ends an open booking; as a question it shows the slots.
    return not (BOOKING_INTENT.search(rest) and ("?" in text or not in_booking))


def _is_for_ai(message: str, step: str) -> bool:
    """True for a message that is not about the booking, which the AI should answer while the booking waits."""
    if step in {"date", "slot"} and not (_date_match(message) or parse_clock(message)):
        if SMALL_TALK.search(message) and not PICKING.search(SMALL_TALK.sub("", message)):
            return True
        if len(message.split()) >= 4 and not PICKING.search(message):
            return True
    if not ("?" in message or QUESTION.search(message)):
        return False
    if parse_clock(message) or BOOKING_INTENT.search(message) or BOOKING_QUESTION.search(message):
        return False
    if step in CONTACT_PROMPTS:
        return step == "full_name" or _valid_contact(step, message) is None
    return not _date_match(message)


def _valid_contact(field: str, message: str) -> str | None:
    if field == "full_name":
        return message if len(message) <= 120 and len(message.split()) >= 2 and not any(char.isdigit() or char == "?" for char in message) else None
    if field == "email":
        try:
            email = EMAIL.validate_python(message) if len(message) <= 254 else None
        except ValidationError:
            return None
        return email if email and accepts_mail(email) else None
    digits = re.sub(r"\D", "", message)
    return message if len(message) <= 32 and 7 <= len(digits) <= 15 and re.fullmatch(r"\+?[\d ().-]+", message) else None


def _success(booking: dict, state: dict) -> BookingReply:
    start = datetime.fromisoformat(booking["starts_at"]).astimezone(ZoneInfo(state.get("visitor_zone") or booking["timezone"]))
    when = f"{format_day(start)} at {format_clock(start)}"
    receipt = jwt.encode({"aud": "booking-receipt", "company_id": state["company_id"], "id": state["id"],
                          "exp": start + timedelta(days=1)}, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return BookingReply(confirmed=True, receipt=receipt, message=(
        f"Booking confirmed for {when}.\n"
        f"Name: {booking['full_name']}\nEmail: {booking['email']}\nPhone: {booking['phone']}"
    ))


def _confirmation(state: dict) -> BookingReply:
    local = datetime.fromisoformat(state["selected"]).astimezone(ZoneInfo(state.get("visitor_zone") or state["timezone"]))
    when = f"{format_day(local)} at {format_clock(local)}"
    state["step"] = "confirm"
    return reply(state, f"Book {when} for {state['contact']['full_name']}? Tap Confirm booking or type yes.",
                 [CONFIRM, CHANGE_DATE])


def _visitor_zone(name: str | None, fallback: str) -> str:
    try:
        return ZoneInfo(name or fallback).key
    except (ZoneInfoNotFoundError, ValueError):
        return fallback


def run_turn(company_id: str, turn: BookingTurn) -> BookingReply | None:
    message = turn.message.strip()
    if re.search(r"\b(?:my (?:next |latest |upcoming )?(?:appointments?|bookings?)|what did i book)\b", message, re.I) and not turn.state:
        empty = BookingReply(message="I couldn’t find a confirmed booking from this chat.")
        if not turn.receipt:
            return empty
        try:
            receipt = jwt.decode(turn.receipt, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm],
                                 audience="booking-receipt", options={"require": ["exp", "id", "company_id"]})
        except jwt.PyJWTError:
            return empty
        if receipt["company_id"] != company_id:
            return empty
        booking = repository.get_booking(company_id, receipt["id"])
        if booking:
            receipt["visitor_zone"] = _visitor_zone(turn.timezone, booking["timezone"])
            return _success(booking, receipt)
        return empty
    dated_request = re.search(r"\b(book|booking|appointment|available|free|reserve|schedule|openings)\b", message, re.I) and _date_match(message)
    if not turn.state and not (turn.action == "start" or BOOKING_INTENT.search(message) or dated_request):
        return None
    state = _decode_state(turn.state, company_id) if turn.state else None
    command = message.casefold().rstrip(".!?")
    if state and (turn.action == "cancel" or command in {"cancel", "stop", "cancel booking", "cancel the booking"}):
        return BookingReply(message="Booking cancelled. You can ask me to book an appointment any time.")
    if not turn.action and declines_booking(message, in_booking=state is not None):
        if state is None or "?" in message:
            return None
        return BookingReply(message="No problem, nothing was booked. Can I help with anything else?")
    schedule = repository.get_settings(company_id)
    now = datetime.now(UTC)
    visitor_zone = (state or {}).get("visitor_zone") or _visitor_zone(turn.timezone, schedule.timezone)
    local_now = now.astimezone(ZoneInfo(visitor_zone))
    if state and state["step"] == "confirm" and (turn.action == "confirm" or command.replace(",", "") in {"yes", "confirm", "confirm booking", "book it", "yes please"}):
        existing = repository.get_booking(company_id, state["id"])
        if existing:
            return _success(existing, state)
        selected = datetime.fromisoformat(state["selected"])
        try:
            booking = repository.create_booking(company_id, state["id"], selected,
                                               datetime.fromisoformat(state["selected_end"]), state["timezone"], state["contact"])
        except APIError as error:
            if error.code not in {"23P01", "23514", "23505"}:
                raise
            existing = repository.get_booking(company_id, state["id"])
            if existing:
                return _success(existing, state)
            schedule = repository.get_settings(company_id)
            if not schedule.enabled:
                return BookingReply(message="Online booking is currently disabled.")
            return _slots(schedule, state, date.fromisoformat(state["day"]), now, "That slot is no longer available. ")
        return _success(booking, state)

    if state and not turn.action and _is_for_ai(message, state["step"]):
        return None

    if not schedule.enabled:
        return BookingReply(message="Online booking is currently disabled. Please contact the business to arrange an appointment.")

    if state is None:
        requested = parse_date(message, local_now)
        state = {"id": str(uuid4()), "company_id": company_id, "step": "date", "contact": {}, "visitor_zone": visitor_zone,
                 "day": None, "preferred": parse_clock(message)}
        if requested:
            return _slots(schedule, state, requested, now)
        return _date_prompt(schedule, state, now, DATE_PROMPT)

    step = state["step"]
    if step in CONTACT_PROMPTS and state.get("selected") and not turn.action:
        changed_day = parse_date(message, local_now)
        changed_time = parse_clock(message)
        if changed_time or (changed_day and (len(message.split()) == 1 or BOOKING_INTENT.search(message))):
            state["preferred"] = changed_time
            return _slots(schedule, state, changed_day or date.fromisoformat(state["day"]), now)
    if step in CONTACT_PROMPTS:
        value = _valid_contact(step, message)
        if value is None:
            problem = "That email address isn’t valid. " if step == "email" else "Please check that entry. "
            return reply(state, problem + CONTACT_PROMPTS[step], input_kind=step)
        state["contact"][step] = value
        remaining = next((field for field in CONTACT_PROMPTS if field not in state["contact"]), None)
        if remaining:
            state["step"] = remaining
            return reply(state, CONTACT_PROMPTS[remaining], input_kind=remaining)
        if state.get("selected"):
            return _confirmation(state)
        # A session started before the slots-first flow may already be collecting contact details.
        if state["day"]:
            return _slots(schedule, state, date.fromisoformat(state["day"]), now)
        state["step"] = "date"
        return _date_prompt(schedule, state, now, DATE_PROMPT)

    if turn.action == "date":
        state.update(step="date", day=None, preferred=None, selected=None)
        return _date_prompt(schedule, state, now, DATE_PROMPT)

    requested = parse_date(message, local_now) if not turn.action else None
    if requested:
        state["preferred"] = parse_clock(message)
        return _slots(schedule, state, requested, now)
    if step == "date":
        return _date_prompt(schedule, state, now, "Please enter a date, such as tomorrow or YYYY-MM-DD.")

    day = date.fromisoformat(state["day"])
    if step == "confirm" and not (turn.action or parse_clock(message)):
        return _confirmation(state)

    clock = parse_clock(message)
    current = _slots(schedule, state, day, now)
    matches = [choice for choice in current.choices if choice.action != "date" and
               (choice.action == turn.action or (not turn.action and parse_clock(choice.label) == clock))]
    if len(matches) != 1:
        if clock and not matches and current.choices:
            current.message = f"{clock} is unavailable. {current.message}"
        return current
    return _select(schedule, state, matches[0], day)


def _select(schedule: AppointmentSettings, state: dict, choice: BookingChoice, day: date) -> BookingReply:
    state.update(
        selected=choice.action, timezone=schedule.timezone,
        selected_end=(datetime.fromisoformat(choice.action) + timedelta(minutes=schedule.slot_minutes)).isoformat(),
    )
    remaining = next((field for field in CONTACT_PROMPTS if field not in state["contact"]), None)
    if remaining:
        state["step"] = remaining
        return reply(state, f"{choice.label} is available on {format_day(day)}. {CONTACT_PROMPTS[remaining]}",
                     input_kind=remaining)
    return _confirmation(state)
