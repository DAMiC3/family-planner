// Who an event is for: the people ticked on it (the creator, unless they unticked themselves, and invitees).

import type { CalendarEvent, EventInvite } from "@/lib/supabase/types";

export function invitesFor(e: CalendarEvent, invites: EventInvite[]) {
  return invites.filter((i) => i.event_id === e.id);
}

/** People taking part: the creator (if going), anyone it was set "for" (older events) and invitees who haven't declined. */
export function participantsOf(e: CalendarEvent, invites: EventInvite[]): Set<string> {
  const ids = new Set<string>();
  if (e.owner_going !== false) ids.add(e.created_by);
  if (e.assigned_to) ids.add(e.assigned_to);
  for (const i of invitesFor(e, invites)) if (i.status !== "declined") ids.add(i.user_id);
  return ids;
}

/** Everyone in the family is ticked (and there's more than one person). */
export function isForEveryone(e: CalendarEvent, invites: EventInvite[], memberIds: string[]) {
  if (memberIds.length < 2) return false;
  const p = participantsOf(e, invites);
  return memberIds.every((id) => p.has(id));
}

/** Is this event on "my" calendar (I'm ticked, or I made it)? */
export function isMine(e: CalendarEvent, invites: EventInvite[], userId: string) {
  return e.created_by === userId || participantsOf(e, invites).has(userId);
}

/** Public events I'm not part of are shown dimmed. */
export function isDull(e: CalendarEvent, invites: EventInvite[], userId: string) {
  return !isMine(e, invites, userId);
}
