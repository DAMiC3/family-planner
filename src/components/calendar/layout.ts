// Lay out timed events in a column so clashing events sit side by side (never on top of each other).

import type { CalendarEvent } from "@/lib/supabase/types";

export type Placed = { event: CalendarEvent; start: number; end: number; lane: number; lanes: number };

/**
 * `minutes(e)` gives [start, end] in minutes since midnight. Returns each event with its lane and the
 * number of lanes in its clash group, plus the most lanes any group needed (to size the column).
 */
export function layoutColumn(events: CalendarEvent[], minutes: (e: CalendarEvent) => [number, number]) {
  const items = events
    .map((event) => {
      const [start, end] = minutes(event);
      return { event, start, end: Math.max(end, start + 30), lane: 0, lanes: 1 };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const placed: Placed[] = [];
  let group: typeof items = [];
  let groupEnd = -1;
  let maxLanes = 1;

  const flush = () => {
    const laneEnds: number[] = [];
    for (const it of group) {
      let lane = laneEnds.findIndex((end) => end <= it.start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(it.end);
      } else laneEnds[lane] = it.end;
      it.lane = lane;
    }
    for (const it of group) it.lanes = laneEnds.length;
    maxLanes = Math.max(maxLanes, laneEnds.length);
    placed.push(...group);
    group = [];
  };

  for (const it of items) {
    if (group.length && it.start >= groupEnd) flush();
    group.push(it);
    groupEnd = Math.max(groupEnd, it.end);
  }
  if (group.length) flush();
  return { placed, maxLanes };
}
