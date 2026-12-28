"use client";

import { useEffect, useRef } from "react";
import { useFamily } from "@/components/family-provider";
import { Avatar } from "@/components/ui";
import { formatTime, minutesInZone, todayInZone } from "@/lib/dates";
import { isDull, isForEveryone, participantsOf } from "@/lib/participants";
import type { CalendarEvent, EventInvite } from "@/lib/supabase/types";
import { layoutColumn } from "./layout";

const HOUR = 52; // px per hour
const LANE = 118; // px per side-by-side event when there are several people's columns

export function eventColor(e: CalendarEvent, invites: EventInvite[], members: { user_id: string; color: string }[]) {
  if (isForEveryone(e, invites, members.map((m) => m.user_id))) return "#FF385C";
  const p = participantsOf(e, invites);
  const who = p.has(e.created_by) ? e.created_by : (e.assigned_to ?? [...p][0] ?? e.created_by);
  return members.find((m) => m.user_id === who)?.color ?? "#FF385C";
}

type Column = { key: string; label: string; color: string; src?: string | null; events: CalendarEvent[] };

/** One day, hour by hour, with a column per person. Clashes widen the column instead of overlapping. */
export function DayView({
  day,
  events,
  invites,
  mineOnly,
  onOpen,
}: {
  day: string;
  events: CalendarEvent[];
  invites: EventInvite[];
  mineOnly: boolean;
  onOpen: (e: CalendarEvent) => void;
}) {
  const { members, userId, family, me } = useFamily();
  const tz = family.timezone;
  const scroller = useRef<HTMLDivElement>(null);
  const isToday = day === todayInZone(tz);

  // Columns: in "only mine", just me (including events for everyone). Otherwise "Everyone" + each person.
  const columns: Column[] = [];
  if (mineOnly) {
    columns.push({ key: userId, label: me.display_name, color: me.color, src: me.avatar_url, events });
  } else {
    const ids = members.map((m) => m.user_id);
    const everyone = events.filter((e) => isForEveryone(e, invites, ids));
    if (everyone.length) columns.push({ key: "everyone", label: "Everyone", color: "#FF385C", events: everyone });
    for (const m of members) {
      columns.push({
        key: m.user_id,
        label: m.display_name,
        color: m.color,
        src: m.avatar_url,
        events: events.filter((e) => !isForEveryone(e, invites, ids) && participantsOf(e, invites).has(m.user_id)),
      });
    }
  }

  const minutes = (e: CalendarEvent): [number, number] => {
    const s = minutesInZone(e.starts_at, tz);
    let end = e.ends_at ? minutesInZone(e.ends_at, tz) : s + 60;
    if (end <= s) end = 24 * 60; // runs past midnight
    return [s, Math.min(end, 24 * 60)];
  };

  const laid = columns.map((c) => {
    const timed = c.events.filter((e) => !e.all_day);
    return { ...c, allDay: c.events.filter((e) => e.all_day), ...layoutColumn(timed, minutes) };
  });
  const single = laid.length === 1;
  const anyAllDay = laid.some((c) => c.allDay.length);

  // Start scrolled to the morning (or just before now).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const nowMin = minutesInZone(new Date().toISOString(), tz);
    el.scrollTop = Math.max(0, ((isToday ? nowMin - 60 : 7 * 60) / 60) * HOUR);
  }, [day, isToday, tz]);

  const nowTop = (minutesInZone(new Date().toISOString(), tz) / 60) * HOUR;

  return (
    <div ref={scroller} className="relative h-[calc(100dvh-260px)] min-h-[380px] overflow-auto overscroll-contain rounded-2xl border border-line/70">
      <div className="relative" style={{ minWidth: single ? "100%" : undefined, width: single ? "100%" : "max-content" }}>
        {/* Column headers */}
        <div className="sticky top-0 z-20 flex border-b border-line/70 bg-white">
          <div className="sticky left-0 z-30 w-12 shrink-0 bg-white" />
          {laid.map((c) => (
            <div
              key={c.key}
              className="flex items-center gap-1.5 border-l border-line/50 px-2 py-2 text-sm font-semibold"
              style={single ? { flex: 1 } : { width: Math.max(1, c.maxLanes) * LANE }}
            >
              {c.key === "everyone" ? <span className="h-3 w-3 rounded-full" style={{ background: c.color }} /> : <Avatar name={c.label} color={c.color} src={c.src} />}
              <span className="truncate">{c.label}</span>
            </div>
          ))}
        </div>

        {/* All-day row */}
        {anyAllDay && (
          <div className="sticky top-[41px] z-10 flex border-b border-line/70 bg-white">
            <div className="sticky left-0 z-20 w-12 shrink-0 bg-white py-1 pr-1 text-right text-[10px] text-muted">all-day</div>
            {laid.map((c) => (
              <div key={c.key} className="space-y-1 border-l border-line/50 p-1" style={single ? { flex: 1 } : { width: Math.max(1, c.maxLanes) * LANE }}>
                {c.allDay.map((e) => (
                  <EventChip key={e.id} e={e} invites={invites} onOpen={onOpen} />
                ))}
              </div>
            ))}
          </div>
        )}

        {/* Timeline */}
        <div className="relative flex" style={{ height: 24 * HOUR }}>
          <div className="sticky left-0 z-10 w-12 shrink-0 bg-white">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="relative text-right text-[10px] text-muted" style={{ height: HOUR }}>
                {h > 0 && <span className="absolute -top-1.5 right-1.5">{String(h).padStart(2, "0")}:00</span>}
              </div>
            ))}
          </div>
          {laid.map((c) => {
            const width = single ? undefined : Math.max(1, c.maxLanes) * LANE;
            return (
              <div key={c.key} className="relative border-l border-line/50" style={single ? { flex: 1 } : { width }}>
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="border-t border-line/40" style={{ height: HOUR }} />
                ))}
                {c.placed.map((p) => {
                  const dull = isDull(p.event, invites, userId);
                  const color = c.key === "everyone" ? "#FF385C" : c.color;
                  return (
                    <button
                      key={p.event.id}
                      type="button"
                      onClick={() => onOpen(p.event)}
                      className={`absolute overflow-hidden rounded-md px-1.5 py-0.5 text-left text-[12px] leading-tight ${
                        p.event.status === "pending" ? "border border-dashed" : ""
                      }`}
                      style={{
                        top: (p.start / 60) * HOUR + 1,
                        height: ((p.end - p.start) / 60) * HOUR - 2,
                        left: `calc(${(p.lane / p.lanes) * 100}% + 2px)`,
                        width: `calc(${100 / p.lanes}% - 4px)`,
                        background: dull ? "#f4f4f5" : `${color}26`,
                        borderLeft: `3px solid ${dull ? "#d4d4d8" : color}`,
                        borderColor: p.event.status === "pending" ? color : undefined,
                        color: dull ? "#a1a1aa" : "#222",
                        opacity: p.event.status === "declined" ? 0.5 : 1,
                      }}
                    >
                      <span className="block truncate font-semibold">
                        {p.event.visibility === "private" ? "🔒 " : ""}
                        {p.event.kind === "slot" ? "✨ " : ""}
                        {p.event.title}
                      </span>
                      <span className="block truncate opacity-80">
                        {formatTime(p.event.starts_at, tz)}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
          {isToday && (
            <div className="pointer-events-none absolute right-0 left-12 z-[5] flex items-center" style={{ top: nowTop }}>
              <span className="-ml-1 h-2 w-2 rounded-full bg-red-500" />
              <span className="h-px flex-1 bg-red-500" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function EventChip({ e, invites, onOpen }: { e: CalendarEvent; invites: EventInvite[]; onOpen: (e: CalendarEvent) => void }) {
  const { members, userId } = useFamily();
  const dull = isDull(e, invites, userId);
  const color = eventColor(e, invites, members);
  return (
    <button
      type="button"
      onClick={() => onOpen(e)}
      className="block w-full truncate rounded-md px-1.5 py-0.5 text-left text-[12px] font-semibold"
      style={{ background: dull ? "#f4f4f5" : `${color}26`, color: dull ? "#a1a1aa" : "#222", borderLeft: `3px solid ${dull ? "#d4d4d8" : color}` }}
    >
      {e.title}
    </button>
  );
}
