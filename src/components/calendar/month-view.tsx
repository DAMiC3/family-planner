"use client";

import { useFamily } from "@/components/family-provider";
import { addDays, dateInZone, startOfWeek, todayInZone } from "@/lib/dates";
import { isDull } from "@/lib/participants";
import type { CalendarEvent, EventInvite } from "@/lib/supabase/types";
import { eventColor } from "./day-view";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/** Apple-style month grid: day numbers, today in red, a dot per event. Tap a day to select it. */
export function MonthView({
  month,
  selected,
  events,
  invites,
  onSelect,
}: {
  month: string; // YYYY-MM-01
  selected: string;
  events: CalendarEvent[];
  invites: EventInvite[];
  onSelect: (day: string) => void;
}) {
  const { family, members, userId } = useFamily();
  const tz = family.timezone;
  const today = todayInZone(tz);
  const gridStart = startOfWeek(month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  // Drop a trailing week that's entirely in the next month.
  const weeks = days.slice(35, 42).every((d) => d.slice(0, 7) !== month.slice(0, 7)) ? days.slice(0, 35) : days;

  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    const d = dateInZone(new Date(e.starts_at), tz);
    byDay.set(d, [...(byDay.get(d) ?? []), e]);
  }

  return (
    <div>
      <div className="grid grid-cols-7 pb-1 text-center text-[11px] font-semibold text-muted">
        {WEEKDAYS.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 border-t border-line/60">
        {weeks.map((d) => {
          const inMonth = d.slice(0, 7) === month.slice(0, 7);
          const isToday = d === today;
          const isSel = d === selected;
          const list = byDay.get(d) ?? [];
          return (
            <button
              key={d}
              type="button"
              onClick={() => onSelect(d)}
              className="flex h-14 flex-col items-center border-b border-line/40 pt-1"
              aria-label={d}
              aria-pressed={isSel}
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-[15px] ${
                  isSel && isToday
                    ? "bg-red-500 font-bold text-white"
                    : isSel
                      ? "bg-ink font-bold text-white"
                      : isToday
                        ? "font-bold text-red-500"
                        : inMonth
                          ? "text-ink"
                          : "text-zinc-300"
                }`}
              >
                {Number(d.slice(8))}
              </span>
              <span className="mt-1 flex h-1.5 gap-0.5">
                {list.slice(0, 3).map((e) => (
                  <span
                    key={e.id}
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: isDull(e, invites, userId) ? "#d4d4d8" : eventColor(e, invites, members) }}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
