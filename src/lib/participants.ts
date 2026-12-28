// Who an event is for. An event with nobody specific (no "for" person and no invitees) is for everyone.

import type { CalendarEvent, EventInvite } from "@/lib/supabase/types";

export function invitesFor(e: CalendarEvent, invites: EventInvite[]) {
  return invites.filter((i) => i.event_id === e.id);
}

export function isForEveryone(e: CalendarEvent, invites: EventInvite[]) {
  return e.visibility === "public" && !e.assigned_to && !invitesFor(e, invites).some((i) => i.status !== "declined");
}

/** People taking part: owner, the person it's for, the driver and invitees who haven't declined. */
export function participantsOf(e: CalendarEvent, invites: EventInvite[]): Set<string> {
  const ids = new Set<string>([e.created_by]);
  if (e.assigned_to) ids.add(e.assigned_to);
  if (e.driver_id) ids.add(e.driver_id);
  for (const i of invitesFor(e, invites)) if (i.status !== "declined") ids.add(i.user_id);
  return ids;
}

/** Is this event on "my" calendar (not just visible to me)? */
export function isMine(e: CalendarEvent, invites: EventInvite[], userId: string) {
  return isForEveryone(e, invites) || participantsOf(e, invites).has(userId);
}

/** Public events I'm not part of are shown dimmed. */
export function isDull(e: CalendarEvent, invites: EventInvite[], userId: string) {
  return !isMine(e, invites, userId);
}
