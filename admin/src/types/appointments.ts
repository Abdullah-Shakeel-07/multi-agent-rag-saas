export type Booking = {
  id: string;
  starts_at: string;
  ends_at: string;
  full_name: string;
  email: string;
  phone: string;
};

export type CalendarRange = { start: string; end: string };

export type AvailabilityWindow = { start: string; end: string };

export type WeeklyAvailability = Record<string, AvailabilityWindow[]>;
