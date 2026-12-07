"use client";

import { useCallback, useEffect, useState } from "react";
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from "@headlessui/react";
import { isAxiosError } from "axios";
import { List, Plus, Trash2 } from "lucide-react";
import BookingCalendar from "@/components/appointments/BookingCalendar";
import { Icons, Toggle } from "@/components/ui";
import IOSLoader from "@/components/ui/IOSLoader";
import PaginationFooter from "@/components/ui/PaginationFooter";
import type { AvailabilityWindow, Booking, CalendarRange, WeeklyAvailability } from "@/types/appointments";
import { companyApi } from "@/utils/company/api";

type Schedule = {
  enabled: boolean;
  timezone: string;
  slot_minutes: number;
  weekly: WeeklyAvailability;
};
type BookingPage = { items: Booking[]; total: number; page: number; page_size: number };

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const columns = ["Customer", "Starts", "Ends", "Email", "Phone"];
const surface = "border border-neutral-200 bg-white dark:border-white/[0.06] dark:bg-white/[0.02]";
const muted = "text-sm text-slate-500 dark:text-slate-400";
const heading = "text-sm font-semibold tracking-tight text-slate-900 dark:text-white";
const control = "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 disabled:opacity-40 dark:border-white/[0.08] dark:text-slate-300 dark:hover:bg-white/[0.04]";
const input = "min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition-colors focus:border-teal-400 focus:ring-2 focus:ring-teal-500/30 disabled:opacity-40 dark:border-white/[0.10] dark:bg-white/[0.04] dark:text-slate-200 dark:focus:border-teal-500/50";
const primary = "inline-flex items-center justify-center rounded-full bg-primary-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 disabled:opacity-40 dark:border dark:border-teal-500/30 dark:bg-teal-500/20 dark:text-teal-100 dark:hover:bg-teal-500/25";

function buttonClass(active: boolean, variant: "primary" | "subtle" = "primary") {
  const selected = variant === "primary"
    ? "border-transparent bg-primary-600 text-white shadow-sm dark:border-teal-500/30 dark:bg-teal-500/20 dark:text-teal-100 dark:shadow-none"
    : "border-transparent bg-white text-teal-700 shadow-sm dark:bg-teal-500/15 dark:text-teal-300 dark:shadow-none";

  return `inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${active
    ? selected
    : "border-transparent text-slate-500 hover:bg-neutral-50 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/[0.04] dark:hover:text-slate-100"}`;
}

function errorMessage(error: unknown, fallback: string) {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && typeof detail[0]?.msg === "string") {
      return detail[0].msg.replace(/^Value error, /, "");
    }
  }
  return fallback;
}

function formatDate(value: string, timezone: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone, dateStyle: "medium", timeStyle: "short",
  }).format(new Date(value));
}

function deviceTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function timezoneOptions(current: string) {
  // Browsers can leave UTC and some aliases out of their list.
  return Array.from(new Set([current, deviceTimezone(), "UTC", ...Intl.supportedValuesOf("timeZone")])).sort();
}

export default function AppointmentsPage() {
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [savedSchedule, setSavedSchedule] = useState<Schedule | null>(null);
  const [section, setSection] = useState<"bookings" | "availability">("bookings");
  const [view, setView] = useState<"calendar" | "table">("calendar");
  const [range, setRange] = useState<CalendarRange | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [table, setTable] = useState<BookingPage | null>(null);
  const [calendar, setCalendar] = useState<Booking[]>([]);
  const [selected, setSelected] = useState<Booking | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [bookingsError, setBookingsError] = useState("");
  const [loading, setLoading] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsRetry, setSettingsRetry] = useState(0);
  const [bookingsRetry, setBookingsRetry] = useState(0);
  const timezone = savedSchedule?.timezone ?? "UTC";

  useEffect(() => {
    const controller = new AbortController();
    setSettingsLoading(true);
    companyApi.get<Schedule>("/appointments/settings", { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        // A schedule with no days has not been set up yet, so start in the owner's time zone.
        const loaded = Object.keys(data.weekly).length ? data : { ...data, timezone: deviceTimezone() };
        setSchedule(loaded);
        setSavedSchedule(loaded);
        setSettingsError("");
      })
      .catch((error) => {
        if (!controller.signal.aborted) setSettingsError(errorMessage(error, "Couldn’t load availability."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setSettingsLoading(false);
      });
    return () => controller.abort();
  }, [settingsRetry]);

  useEffect(() => {
    if (section !== "bookings" || (view === "calendar" && !range)) return;
    const controller = new AbortController();
    setLoading(true);

    async function load() {
      if (view === "table") {
        const { data } = await companyApi.get<BookingPage>("/appointments", {
          params: { page, page_size: pageSize },
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setTable(data);
          setPage(Math.min(page, Math.max(1, Math.ceil(data.total / pageSize))));
        }
        return;
      }

      const items: Booking[] = [];
      for (let current = 1; ; current++) {
        const { data } = await companyApi.get<BookingPage>("/appointments", {
          params: { ...range, page: current, page_size: 500 },
          signal: controller.signal,
        });
        items.push(...data.items);
        if (!data.items.length || items.length >= data.total) break;
      }
      if (!controller.signal.aborted) setCalendar(items);
    }

    void load().then(() => {
      if (!controller.signal.aborted) setBookingsError("");
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setBookingsError(errorMessage(error, "Couldn’t load appointments."));
        if (view === "calendar") setCalendar([]);
        else setTable(null);
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [section, view, range, page, pageSize, bookingsRetry]);

  const handleRangeChange = useCallback((next: CalendarRange) => {
    setRange((current) => current?.start === next.start && current.end === next.end ? current : next);
  }, []);

  function updateDay(day: number, windows: AvailabilityWindow[]) {
    setSchedule((current) => current && ({ ...current, weekly: { ...current.weekly, [day]: windows } }));
  }

  async function saveAvailability(event: React.FormEvent) {
    event.preventDefault();
    if (!schedule) return;
    setSaving(true);
    setNotice("");
    setSettingsError("");
    try {
      const { data } = await companyApi.put<Schedule>("/appointments/settings", schedule);
      setSchedule(data);
      setSavedSchedule(data);
      setNotice("Availability saved.");
    } catch (error) {
      setSettingsError(errorMessage(error, "Couldn’t save availability."));
    } finally {
      setSaving(false);
    }
  }

  const total = table?.total ?? 0;
  const tableRows = table?.page === page && table.page_size === pageSize ? table.items : [];

  return (
    <div className="space-y-4 pb-8">
      <nav aria-label="Appointment sections" className={`inline-flex items-center gap-0.5 rounded-full p-1 ${surface}`}>
        <button type="button" className={buttonClass(section === "bookings")} aria-pressed={section === "bookings"} onClick={() => setSection("bookings")}>
          <Icons.CalendarDays className="h-4 w-4" />
          Bookings
        </button>
        <button type="button" className={buttonClass(section === "availability")} aria-pressed={section === "availability"} onClick={() => setSection("availability")}>
          <Icons.Clock className="h-4 w-4" />
          Availability
        </button>
      </nav>

      {section === "availability" ? (
        <section className={`${surface} rounded-xl p-4 sm:p-5`} aria-label="Availability">
          {settingsError && (
            <div role="alert" className="mb-4 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              <Icons.AlertCircle className="h-4 w-4 shrink-0" />
              {settingsError}
            </div>
          )}
          {notice && (
            <p role="status" className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
              <Icons.CheckCircle className="h-4 w-4 shrink-0" />
              {notice}
            </p>
          )}

          {!schedule ? (
            settingsError ? (
              <button type="button" className={control} disabled={settingsLoading} aria-busy={settingsLoading}
                onClick={() => setSettingsRetry((current) => current + 1)}>
                {settingsLoading && <IOSLoader size="sm" />}
                {settingsLoading ? "Retrying…" : "Try again"}
              </button>
            ) : (
              <div role="status" className={`flex items-center gap-2 ${muted}`}>
                <IOSLoader size="sm" color="primary" /> Loading availability…
              </div>
            )
          ) : (
            <form onSubmit={saveAvailability}>
              <fieldset disabled={saving} className="min-w-0 space-y-5">
                <Toggle
                  checked={schedule.enabled}
                  onChange={(enabled) => setSchedule({ ...schedule, enabled })}
                  label="Online booking"
                  description="Let customers book appointments in your chat widget."
                />

                <div className="border-t border-slate-100 pt-5 dark:border-white/[0.06]">
                  <label className="grid max-w-xs gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                    Slot length (minutes)
                    <input className={input} type="number" min={5} max={240} step={5} required value={schedule.slot_minutes || ""}
                      onChange={(event) => setSchedule({ ...schedule, slot_minutes: Number(event.target.value) })} />
                  </label>
                  <label className="mt-4 grid max-w-xs gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                    Time zone
                    <select className={`${input} dark:[color-scheme:dark]`} value={schedule.timezone}
                      onChange={(event) => setSchedule({ ...schedule, timezone: event.target.value })}>
                      {timezoneOptions(schedule.timezone).map((zone) => (
                        <option key={zone} value={zone}>{zone.replace(/_/g, " ")}</option>
                      ))}
                    </select>
                  </label>
                  {schedule.timezone !== deviceTimezone() && (
                    <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                      Your device uses {deviceTimezone().replace(/_/g, " ")}.{" "}
                      <button type="button" className="font-semibold underline"
                        onClick={() => setSchedule({ ...schedule, timezone: deviceTimezone() })}>
                        Use this time zone
                      </button>
                    </p>
                  )}
                </div>

                <div className="border-t border-slate-100 pt-5 dark:border-white/[0.06]">
                  <h2 className={heading}>Weekly availability</h2>
                  <div className="mt-2 divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {DAYS.map((name, day) => {
                      const windows = schedule.weekly[day] ?? [];
                      return (
                        <div key={name} className="grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-2 py-3 sm:grid-cols-[6.5rem_1fr_auto]">
                          <span className="pt-1.5 text-sm font-medium text-slate-700 dark:text-slate-200">{name}</span>
                          <div className="col-span-2 row-start-2 space-y-2 sm:col-span-1 sm:row-start-auto">
                            {!windows.length && <p className={`py-1.5 ${muted}`}>Unavailable</p>}
                            {windows.map((window, index) => (
                              <div key={index} className="flex flex-wrap items-center gap-2">
                                {(["start", "end"] as const).map((edge) => (
                                  <input key={edge} className={input} type="time" required value={window[edge] === "24:00" ? "" : window[edge]}
                                    aria-label={`${name} window ${index + 1} ${edge}`}
                                    onChange={(event) => updateDay(day, windows.map((entry, i) => i === index ? { ...entry, [edge]: event.target.value } : entry))}
                                    disabled={edge === "end" && window.end === "24:00"} />
                                ))}
                                <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                                  <input type="checkbox" className="accent-teal-600" checked={window.end === "24:00"}
                                    onChange={(event) => updateDay(day, windows.map((entry, i) => i === index ? { ...entry, end: event.target.checked ? "24:00" : "17:00" } : entry))} />
                                  Ends at midnight
                                </label>
                                <button
                                  type="button"
                                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 dark:text-slate-300 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                                  aria-label={`Remove ${name} window ${index + 1}`}
                                  onClick={() => updateDay(day, windows.filter((_, i) => i !== index))}
                                >
                                  <Trash2 className="h-5 w-5" />
                                </button>
                              </div>
                            ))}
                          </div>
                          <button type="button" className={`${control} col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto`} disabled={windows.length >= 12}
                            aria-label={`Add hours for ${name}`} onClick={() => updateDay(day, [...windows, { start: "09:00", end: "17:00" }])}>
                            <Plus className="h-3.5 w-3.5" /> Add hours
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-white/[0.06]">
                  <button type="submit" className={`${primary} min-w-[9rem] gap-2`} disabled={saving} aria-busy={saving}>
                    {saving && <IOSLoader size="sm" color="white" />}
                    {saving ? "Saving…" : "Save availability"}
                  </button>
                </div>
              </fieldset>
            </form>
          )}
        </section>
      ) : (
        <section className={`${surface} overflow-hidden rounded-xl`} aria-label="Bookings" aria-busy={loading}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-white/[0.06] sm:px-5">
            <div role="group" aria-label="Booking view" className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 p-0.5 dark:bg-white/[0.04]">
              <button type="button" className={buttonClass(view === "calendar", "subtle")} aria-pressed={view === "calendar"} onClick={() => setView("calendar")}>
                <Icons.CalendarDays className="h-3.5 w-3.5" /> Calendar
              </button>
              <button type="button" className={buttonClass(view === "table", "subtle")} aria-pressed={view === "table"} onClick={() => setView("table")}>
                <List className="h-3.5 w-3.5" /> Table
              </button>
            </div>
            {savedSchedule && (
              <p className="text-xs text-slate-500 dark:text-slate-400">Times in {timezone.replace(/_/g, " ")}</p>
            )}
          </div>
          {bookingsError && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-rose-50 px-4 py-2.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300 sm:px-5">
              <p role="alert" className="flex items-center gap-2">
                <Icons.AlertCircle className="h-4 w-4 shrink-0" />
                {bookingsError}
              </p>
              <button type="button" className={control} disabled={loading} aria-busy={loading}
                onClick={() => setBookingsRetry((current) => current + 1)}>
                {loading && <IOSLoader size="sm" />}
                {loading ? "Retrying…" : "Try again"}
              </button>
            </div>
          )}

          {view === "calendar" ? (
            <BookingCalendar
              bookings={calendar}
              availability={savedSchedule?.weekly}
              timezone={timezone}
              loading={loading}
              onRangeChange={handleRangeChange}
              onSelect={setSelected}
            />
          ) : (
            <>
              {tableRows.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 bg-neutral-50/40 dark:border-white/[0.06] dark:bg-white/[0.02]">
                        {columns.map((label) => (
                          <th key={label} scope="col" className="px-5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 dark:divide-white/[0.06]">
                      {tableRows.map((booking) => (
                        <tr key={booking.id} className="transition-colors hover:bg-neutral-50 dark:hover:bg-white/[0.04]">
                          <td className="px-5 py-3.5">
                            <button type="button" className="text-left font-medium text-slate-900 hover:text-teal-700 dark:text-slate-100 dark:hover:text-teal-300"
                              onClick={() => setSelected(booking)}>{booking.full_name}</button>
                          </td>
                          <td className={`whitespace-nowrap px-5 py-3.5 tabular-nums ${muted}`}>{formatDate(booking.starts_at, timezone)}</td>
                          <td className={`whitespace-nowrap px-5 py-3.5 tabular-nums ${muted}`}>{formatDate(booking.ends_at, timezone)}</td>
                          <td className={`px-5 py-3.5 ${muted}`}>{booking.email}</td>
                          <td className={`whitespace-nowrap px-5 py-3.5 ${muted}`}>{booking.phone}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : loading ? (
                <div role="status" className={`flex items-center justify-center gap-2 py-20 ${muted}`}>
                  <IOSLoader size="sm" color="primary" /> Loading appointments…
                </div>
              ) : !bookingsError && (
                <div className="px-5 py-20 text-center">
                  <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-neutral-100 dark:bg-white/[0.04]">
                    <Icons.CalendarDays className="h-5 w-5 text-slate-400" />
                  </div>
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No appointments yet</p>
                </div>
              )}
              {total > 0 && (
                <PaginationFooter
                  startNum={(page - 1) * pageSize + 1}
                  endNum={Math.min(page * pageSize, total)}
                  total={total}
                  pageSize={pageSize}
                  setPageSize={(size) => { setPageSize(size); setPage(1); }}
                  page={page}
                  totalPages={Math.ceil(total / pageSize)}
                  setPage={setPage}
                  disabled={loading}
                />
              )}
            </>
          )}
        </section>
      )}

      {selected && (
        <Dialog open onClose={() => setSelected(null)} className="fixed inset-0 z-50">
          <DialogBackdrop className="fixed inset-0 bg-slate-950/45" />
          <div className="fixed inset-0 flex items-center justify-center overflow-y-auto p-4">
            <DialogPanel className="w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-5 shadow-xl dark:border-white/[0.08] dark:bg-sidebar-bg">
              <div className="flex items-start justify-between gap-3">
                <DialogTitle className="break-words text-base font-semibold tracking-tight text-slate-900 dark:text-white">{selected.full_name}</DialogTitle>
                <button type="button" onClick={() => setSelected(null)} className={`${control} h-8 w-8 px-0`} aria-label="Close appointment">
                  <Icons.Close className="h-4 w-4" />
                </button>
              </div>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
                <dt className="text-slate-500 dark:text-slate-400">Starts</dt>
                <dd className="text-slate-700 dark:text-slate-200">{formatDate(selected.starts_at, timezone)}</dd>
                <dt className="text-slate-500 dark:text-slate-400">Ends</dt>
                <dd className="text-slate-700 dark:text-slate-200">{formatDate(selected.ends_at, timezone)}</dd>
                <dt className="text-slate-500 dark:text-slate-400">Email</dt>
                <dd className="break-all text-slate-700 dark:text-slate-200">{selected.email}</dd>
                <dt className="text-slate-500 dark:text-slate-400">Phone</dt>
                <dd className="break-all text-slate-700 dark:text-slate-200">{selected.phone}</dd>
              </dl>
            </DialogPanel>
          </div>
        </Dialog>
      )}
    </div>
  );
}
