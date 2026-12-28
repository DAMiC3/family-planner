"use client";

import { useEffect, useState } from "react";
import { EventSheet, StatusBadge } from "@/components/add-event-sheet";
import { DayView, eventColor } from "@/components/calendar/day-view";
import { MonthView } from "@/components/calendar/month-view";
import { useFamily } from "@/components/family-provider";
import { SlotCard } from "@/components/slot-card";
import { Skeleton } from "@/components/ui";
import { addDays, addMonths, dateInZone, formatDay, formatTime, startOfMonth, startOfWeek, todayInZone, zonedLocalToUtcIso } from "@/lib/dates";
import { check } from "@/lib/form";
import { shortAddress } from "@/lib/geo";
import { isDull, isMine } from "@/lib/participants";
import { loadSlotExtras } from "@/lib/slot-data";
import type { CalendarEvent } from "@/lib/supabase/types";
import { useFamilyQuery } from "@/lib/use-family-query";

type View = "month" | "day";
const MINE_KEY = "fp.calendar.mineOnly";

/** Apple-style family calendar: Month and Day views, "All" or "Only mine". */
export function CalendarView() {
  const ctx = useFamily();
  const { family, members, userId } = ctx;
  const tz = family.timezone;
  const today = todayInZone(tz);
  const [view, setView] = useState<View>("month");
  const [selected, setSelected] = useState(today);
  const [mineOnly, setMineOnly] = useState(false);
  const [openEvent, setOpenEvent] = useState<CalendarEvent | null>(null);
  const [openSlot, setOpenSlot] = useState<string | null>(null);
  const month = startOfMonth(selected);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the saved toggle once
      setMineOnly(localStorage.getItem(MINE_KEY) === "1");
    } catch {
      /* private mode */
    }
  }, []);
  const setMine = (v: boolean) => {
    setMineOnly(v);
    try {
      localStorage.setItem(MINE_KEY, v ? "1" : "0");
    } catch {
      /* private mode */
    }
  };

  // Load the whole visible month grid (6 weeks), which also covers the day view.
  const gridStart = startOfWeek(month);
  const gridEnd = addDays(gridStart, 42);
  const { data, error, reload } = useFamilyQuery(
    async (c) => {
      const res = await c.supabase
        .from("events")
        .select("*")
        .eq("family_id", family.id)
        .gte("starts_at", zonedLocalToUtcIso(gridStart, tz))
        .lt("starts_at", zonedLocalToUtcIso(gridEnd, tz))
        .order("starts_at");
      check(res.error);
      return { events: res.data!, ...(await loadSlotExtras(c, res.data!)) };
    },
    [gridStart, gridEnd, tz],
    ["events", "event_invites", "activity_requests", "activity_votes"],
  );

  const invites = data?.invites ?? [];
  const shown = (data?.events ?? []).filter((e) => !mineOnly || isMine(e, invites, userId));
  const dayEvents = shown.filter((e) => dateInZone(new Date(e.starts_at), tz) === selected);
  const open = (e: CalendarEvent) => (e.kind === "slot" ? setOpenSlot(e.id) : setOpenEvent(e));
  const slot = data?.events.find((e) => e.id === openSlot) ?? null;

  const step = (dir: 1 | -1) => setSelected(view === "month" ? addMonths(selected, dir) : addDays(selected, dir));
  const heading =
    view === "month"
      ? new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}T12:00:00Z`))
      : formatDay(selected, { weekday: "long", year: "numeric" });

  return (
    <div>
      {/* Header */}
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={() => step(-1)} className="tap h-9 w-9 rounded-full text-2xl text-red-500" aria-label="Previous">
          ‹
        </button>
        <h1 className="min-w-0 flex-1 truncate text-center text-xl font-bold">{heading}</h1>
        <button type="button" onClick={() => step(1)} className="tap h-9 w-9 rounded-full text-2xl text-red-500" aria-label="Next">
          ›
        </button>
      </div>
      <div className="mb-3 flex items-center gap-2">
        <div className="grid flex-1 grid-cols-2 rounded-xl bg-zinc-100 p-1 text-sm font-semibold">
          {(["month", "day"] as View[]).map((v) => (
            <button key={v} type="button" onClick={() => setView(v)} className={`rounded-lg py-1.5 ${view === v ? "bg-white shadow" : "text-muted"}`}>
              {v === "month" ? "Month" : "Day"}
            </button>
          ))}
        </div>
        <div className="grid flex-1 grid-cols-2 rounded-xl bg-zinc-100 p-1 text-sm font-semibold">
          <button type="button" onClick={() => setMine(false)} className={`rounded-lg py-1.5 ${!mineOnly ? "bg-white shadow" : "text-muted"}`}>
            All
          </button>
          <button type="button" onClick={() => setMine(true)} className={`rounded-lg py-1.5 ${mineOnly ? "bg-white shadow" : "text-muted"}`}>
            Only mine
          </button>
        </div>
        {selected !== today && (
          <button type="button" onClick={() => setSelected(today)} className="tap shrink-0 text-sm font-semibold text-red-500">
            Today
          </button>
        )}
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
      {!data ? (
        <Skeleton />
      ) : view === "month" ? (
        <>
          <MonthView month={month} selected={selected} events={shown} invites={invites} onSelect={setSelected} />
          {/* The selected day's events, Apple-style list */}
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-semibold">{selected === today ? "Today" : formatDay(selected, { weekday: "long" })}</h2>
              <button type="button" onClick={() => setView("day")} className="tap text-sm font-semibold text-red-500">
                Open day
              </button>
            </div>
            {dayEvents.length === 0 ? (
              <p className="py-4 text-center text-[15px] text-muted">No events</p>
            ) : (
              <ul className="divide-y divide-line/60 rounded-2xl border border-line/70">
                {dayEvents.map((e) => {
                  const dull = isDull(e, invites, userId);
                  const color = dull ? "#d4d4d8" : eventColor(e, invites, members);
                  return (
                    <li key={e.id}>
                      <button type="button" onClick={() => open(e)} className={`flex w-full items-stretch gap-3 px-3 py-2.5 text-left ${dull ? "text-zinc-400" : ""}`}>
                        <span className="w-12 shrink-0 text-sm tabular-nums">
                          {e.all_day ? "all-day" : formatTime(e.starts_at, tz)}
                          {!e.all_day && e.ends_at && <span className="block text-xs text-muted">{formatTime(e.ends_at, tz)}</span>}
                        </span>
                        <span className="w-1 shrink-0 rounded-full" style={{ background: color }} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">
                            {e.visibility === "private" ? "🔒 " : ""}
                            {e.kind === "slot" ? "✨ " : ""}
                            {e.title}
                          </span>
                          {e.location && <span className="block truncate text-sm text-muted">{shortAddress(e.location)}</span>}
                          {e.status !== "approved" && <StatusBadge event={e} />}
                          {e.driver_id === userId && <span className="text-xs font-semibold text-brand-600">🚗 You drive</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      ) : (
        <DayView day={selected} events={dayEvents} invites={invites} mineOnly={mineOnly} onOpen={open} />
      )}

      <EventSheet open={openEvent !== null} event={openEvent} invites={invites} onClose={() => setOpenEvent(null)} />

      {slot && data && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label={slot.title}>
          <div className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
            <div className="mb-3 flex justify-between">
              <button type="button" onClick={() => setOpenSlot(null)} aria-label="Close">
                ✕
              </button>
              <span className="font-semibold">Activity slot</span>
              <span className="w-4" />
            </div>
            <SlotCard slot={slot} requests={data.requests.filter((r) => r.event_id === slot.id)} votes={data.votes} ctx={ctx} reload={reload} />
          </div>
        </div>
      )}
    </div>
  );
}
