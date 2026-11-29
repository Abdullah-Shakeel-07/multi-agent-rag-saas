from datetime import date, time
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, field_validator, model_validator


class AvailabilityWindow(BaseModel):
    start: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(pattern=r"^(([01]\d|2[0-3]):[0-5]\d|24:00)$")


class AppointmentSettings(BaseModel):
    enabled: bool = False
    timezone: str = Field(default="UTC", max_length=64)
    slot_minutes: int = Field(default=30, ge=5, le=240, multiple_of=5)
    weekly: dict[str, list[AvailabilityWindow]] = Field(default_factory=dict)

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Choose a valid IANA time zone")
        return value

    @model_validator(mode="after")
    def validate_windows(self):
        for day, windows in self.weekly.items():
            if day not in "0 1 2 3 4 5 6".split() or len(windows) > 12:
                raise ValueError("Use Monday–Sunday with up to 12 time windows per day")
            previous_end = "00:00"
            for window in sorted(windows, key=lambda window: window.start):
                if window.start < previous_end or window.end <= window.start:
                    raise ValueError("Availability windows must be ordered and cannot overlap")
                start = time.fromisoformat(window.start)
                end_minutes = 1440 if window.end == "24:00" else int(window.end[:2]) * 60 + int(window.end[3:])
                if end_minutes - (start.hour * 60 + start.minute) < self.slot_minutes:
                    raise ValueError("Each availability window must fit at least one slot")
                previous_end = window.end
        if self.enabled and not any(self.weekly.values()):
            raise ValueError("Add availability before enabling booking")
        return self


class BookingTurn(BaseModel):
    timezone: str | None = Field(default=None, max_length=128)
    receipt: str | None = Field(default=None, max_length=1024)
    message: str = Field(min_length=1, max_length=10000)
    state: str | None = Field(default=None, max_length=6000)
    action: str | None = Field(default=None, max_length=80)


class BookingChoice(BaseModel):
    label: str
    action: str


class BookingReply(BaseModel):
    available_dates: list[date] = Field(default_factory=list)
    receipt: str | None = None
    message: str
    state: str | None = None
    choices: list[BookingChoice] = Field(default_factory=list)
    input_kind: str = "text"
    confirmed: bool = False
