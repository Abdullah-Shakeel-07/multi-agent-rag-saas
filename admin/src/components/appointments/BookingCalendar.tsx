"use client";

import { useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import type { DatesSetArg, EventInput } from "@fullcalendar/core";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import luxonPlugin from "@fullcalendar/luxon3";
import { Icons } from "@/components/ui";
import IOSLoader from "@/components/ui/IOSLoader";
import type { Booking, CalendarRange, WeeklyAvailability } from "@/types/appointments";

const plugins = [dayGridPlugin, timeGridPlugin, luxonPlugin];
const views = [
  { type: "dayGridMonth", label: "Month" },
  { type: "timeGridWeek", label: "Week" },
] as const;

const navigationButton = "inline-flex h-8 items-center justify-center rounded-md px-2 text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 dark:text-slate-300 dark:hover:bg-white/[0.06]";

interface BookingCalendarProps {
  bookings: Booking[];
  availability?: WeeklyAvailability;
  timezone: string;
  loading: boolean;
  onRangeChange: (range: CalendarRange) => void;
  onSelect: (booking: Booking) => void;
}

export default function BookingCalendar({
  bookings, availability, timezone, loading, onRangeChange, onSelect,
}: BookingCalendarProps) {
  const calendar = useRef<FullCalendar>(null);
  const [title, setTitle] = useState("");
  const [week, setWeek] = useState(false);

  const scheduledHours = Object.entries(availability ?? {}).flatMap<EventInput>(([day, windows]) => {
    // The schedule starts at Monday (0). FullCalendar starts at Sunday (0).
    const background: EventInput = {
      daysOfWeek: [(Number(day) + 1) % 7],
      display: "background",
      interactive: false,
      classNames: ["appointment-availability"],
    };
    if (week) {
      return windows.map(({ start, end }) => ({ ...background, startTime: start, endTime: end }));
    }
    return windows.length ? [{ ...background, allDay: true }] : [];
  });

  function handleDates({ start, end, view }: DatesSetArg) {
    setTitle(view.title);
    setWeek(view.type === "timeGridWeek");
    onRangeChange({ start: start.toISOString(), end: end.toISOString() });
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-white/[0.06] sm:px-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 p-0.5 dark:border-white/[0.08]">
            <button type="button" className={navigationButton} aria-label="Previous period" onClick={() => calendar.current?.getApi().prev()}>
              <Icons.ChevronLeft className="h-4 w-4" />
            </button>
            <button type="button" className={navigationButton + " text-xs font-medium"} onClick={() => calendar.current?.getApi().today()}>
              Today
            </button>
            <button type="button" className={navigationButton} aria-label="Next period" onClick={() => calendar.current?.getApi().next()}>
              <Icons.ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <h2 aria-live="polite" className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
            {title}
          </h2>
          {loading && (
            <div role="status" aria-label="Loading appointments">
              <IOSLoader size="sm" />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {scheduledHours.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span className="h-2.5 w-2.5 rounded-sm bg-teal-500/20 ring-1 ring-inset ring-teal-500/25" aria-hidden="true" />
              Scheduled hours
            </span>
          )}
          <div role="group" aria-label="Calendar period" className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 p-0.5 dark:bg-white/[0.04]">
            {views.map(({ type, label }) => {
              const active = week === (type === "timeGridWeek");
              return (
                <button
                  type="button"
                  key={type}
                  aria-pressed={active}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${active
                    ? "bg-white text-teal-700 shadow-sm dark:bg-teal-500/15 dark:text-teal-300 dark:shadow-none"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"}`}
                  onClick={() => calendar.current?.getApi().changeView(type)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="appointments-calendar overflow-x-auto">
        <div className={week ? "min-w-[34rem]" : "min-w-[19rem]"}>
          <FullCalendar
            ref={calendar}
            plugins={plugins}
            initialView="dayGridMonth"
            timeZone={timezone}
            firstDay={1}
            headerToolbar={false}
            datesSet={handleDates}
            height={week ? 580 : "auto"}
            fixedWeekCount={false}
            allDaySlot={false}
            slotDuration="01:00:00"
            slotLabelInterval="01:00:00"
            scrollTime="08:00:00"
            eventMinHeight={26}
            dayMaxEvents={3}
            eventDisplay="block"
            displayEventEnd={false}
            eventInteractive
            eventTimeFormat={{ hour: "numeric", minute: "2-digit" }}
            events={[
              ...scheduledHours,
              ...bookings.map((booking) => ({
                id: booking.id,
                title: booking.full_name,
                start: booking.starts_at,
                end: booking.ends_at,
              })),
            ]}
            eventContent={({ timeText, event }) => (
              event.display === "background" ? null : (
                <span className="appointment-event-content">
                  <span className="appointment-event-time">{timeText}</span>
                  <span className="min-w-0 truncate">{event.title}</span>
                </span>
              )
            )}
            eventDidMount={({ event, el, timeText }) => {
              if (event.display !== "background") {
                el.title = [timeText, event.title].filter(Boolean).join(" · ");
              }
            }}
            eventClick={({ event }) => {
              const booking = bookings.find(({ id }) => id === event.id);
              if (booking) onSelect(booking);
            }}
          />
        </div>
      </div>
    </div>
  );
}
