"use client";

// All writes to the database. Row-level security in Postgres is what actually
// stops anyone touching another family's data; these checks give nicer errors.

import type { FamilyContextValue } from "@/components/family-provider";
import { getSupabase } from "@/lib/supabase/client";
import { FieldError, check, friendlyError, isoDate, requiredStr, str, uuid } from "@/lib/form";
import { isValidTimeZone, todayInZone, zonedLocalToUtcIso } from "@/lib/dates";
import type { Place } from "@/lib/geo";
import type {
  CalendarEvent,
  EventInvite,
  FamilyMember,
  EventPermission,
  MealType,
  MemberRole,
  RuleArea,
} from "@/lib/supabase/types";

export const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner", "snack"];
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

function assignee(form: FormData, ctx: FamilyContextValue) {
  const id = uuid(form, "assigned_to");
  if (id && !ctx.members.some((m) => m.user_id === id)) throw new FieldError("That person isn't in your family");
  return id;
}

// ---------------------------------------------------------------- family

export async function createFamily(form: FormData) {
  const supabase = getSupabase();
  const name = requiredStr(form, "name", "Family name", 80);
  const displayName = requiredStr(form, "display_name", "Your name", 50);
  const tz = str(form, "timezone", 64);
  const { data: family, error } = await supabase.rpc("create_family", { p_name: name, p_display_name: displayName });
  check(error);
  if (tz && isValidTimeZone(tz)) {
    check((await supabase.from("families").update({ name, timezone: tz }).eq("id", family!.id)).error);
  }
}

export async function joinFamily(form: FormData) {
  const supabase = getSupabase();
  const code = requiredStr(form, "invite_code", "Invite code", 20);
  const displayName = requiredStr(form, "display_name", "Your name", 50);
  const { error } = await supabase.rpc("join_family", { p_invite_code: code, p_display_name: displayName });
  if (error) throw new FieldError(error.message.includes("invalid invite") ? "That invite code didn't work" : friendlyError(error));
}

export async function updateMyProfile(ctx: FamilyContextValue, form: FormData) {
  if (!ctx.isParent && !ctx.rawMe.can_edit_profile) throw new FieldError("A parent has locked your name, nickname and colour");
  const displayName = requiredStr(form, "display_name", "Name", 50);
  const nickname = str(form, "nickname", 40);
  const color = str(form, "color", 7) ?? "#6366f1";
  if (!COLOR_RE.test(color)) throw new FieldError("Pick a valid colour");
  check(
    (
      await ctx.supabase
        .from("family_members")
        .update({ display_name: displayName, nickname, color })
        .eq("family_id", ctx.family.id)
        .eq("user_id", ctx.userId)
    ).error,
  );
  await ctx.reloadFamily();
}

/** Parents: set someone's name / nickname. */
export async function updateMemberProfile(ctx: FamilyContextValue, userId: string, form: FormData) {
  if (!ctx.isParent) throw new FieldError("Only parents can do this");
  const displayName = requiredStr(form, "display_name", "Name", 50);
  const nickname = str(form, "nickname", 40);
  check(
    (
      await ctx.supabase
        .from("family_members")
        .update({ display_name: displayName, nickname })
        .eq("family_id", ctx.family.id)
        .eq("user_id", userId)
    ).error,
  );
  await ctx.reloadFamily();
}

type MemberSettings = Partial<
  Pick<FamilyMember, "event_permission" | "can_edit_profile" | "role">
>;

/** Parents: change settings for one or more people at once (the "All children" panel). */
export async function setMemberSettings(ctx: FamilyContextValue, userIds: string[], patch: MemberSettings) {
  if (!ctx.isParent) throw new FieldError("Only parents can change this");
  if (!userIds.length) return;
  check(
    (await ctx.supabase.from("family_members").update(patch).eq("family_id", ctx.family.id).in("user_id", userIds)).error,
  );
  await ctx.reloadFamily();
}

export async function updateFamily(ctx: FamilyContextValue, form: FormData) {
  if (!ctx.isParent) throw new FieldError("Only parents can do this");
  const name = requiredStr(form, "name", "Family name", 80);
  const tz = requiredStr(form, "timezone", "Timezone", 64);
  if (!isValidTimeZone(tz)) throw new FieldError("Unknown timezone");
  check((await ctx.supabase.from("families").update({ name, timezone: tz }).eq("id", ctx.family.id)).error);
  await ctx.reloadFamily();
}

export async function regenerateInviteCode(ctx: FamilyContextValue) {
  check((await ctx.supabase.rpc("regenerate_invite_code", { p_family_id: ctx.family.id })).error);
  await ctx.reloadFamily();
}

export async function leaveFamily(ctx: FamilyContextValue) {
  check(
    (await ctx.supabase.from("family_members").delete().eq("family_id", ctx.family.id).eq("user_id", ctx.userId)).error,
  );
}

// ---------------------------------------------------------------- events

/** For single-row changes: a house rule or permission can make the database skip the row silently — say so. */
function checkChanged(res: { error: { message: string } | null; data: unknown[] | null }) {
  check(res.error);
  if (!res.data?.length) throw new FieldError("That couldn't be changed — a parent's rule or permission may be stopping it right now.");
}

/** Let every open screen know the calendar changed (the + sheet lives outside the pages). */
export function announceChange() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("planner:changed"));
}

/** Read the shared fields of the event sheet (add + edit). */
const placeText = (p: Place) => (p.name === p.address ? p.address.slice(0, 200) : `${p.name} — ${p.address}`.slice(0, 200));

/**
 * Every event has a start and an end time (no all-day events) and, apart from activity slots,
 * a drop-off place (where it starts) and a pick-up place (where it ends).
 */
function eventFields(
  ctx: FamilyContextValue,
  form: FormData,
  place: Place | null,
  endPlace: Place | null,
  placeOptional = false,
  existing?: CalendarEvent,
) {
  const tz = ctx.family.timezone;
  const title = requiredStr(form, "title", "What");
  if (!place && !placeOptional) throw new FieldError("Add the drop-off — where it starts");
  if (!endPlace && !placeOptional) throw new FieldError("Add the pick-up — where it ends (or tap Same as drop-off)");
  const date = isoDate(form, "date");
  if (!date) throw new FieldError("Pick a date");
  const startTime = str(form, "start_time", 5);
  const endTime = str(form, "end_time", 5);
  if (!startTime) throw new FieldError("Pick a start time");
  if (!endTime) throw new FieldError("Pick an end time");
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) throw new FieldError("Invalid time");
  const startsAt = zonedLocalToUtcIso(`${date}T${startTime}`, tz);
  const endsAt = zonedLocalToUtcIso(`${date}T${endTime}`, tz);
  if (endsAt <= startsAt) throw new FieldError("The end time must be after the start time");
  // No new events (or moved events) in the past. Leaving an old event's time alone is fine.
  // Compare instants: the database writes "…+00:00" and the app "….000Z" for the same time.
  const timeChanged = !existing || new Date(existing.starts_at).getTime() !== new Date(startsAt).getTime() || existing.all_day;
  if (timeChanged && new Date(startsAt).getTime() < Date.now() - 60_000) {
    throw new FieldError("That time has already passed — pick a later time");
  }
  return {
    title,
    location: place ? placeText(place) : null,
    lat: place?.lat ?? null,
    lng: place?.lng ?? null,
    end_location: endPlace ? placeText(endPlace) : null,
    end_lat: endPlace?.lat ?? null,
    end_lng: endPlace?.lng ?? null,
    description: str(form, "description", 2000),
    starts_at: startsAt,
    ends_at: endsAt as string | null,
    all_day: false,
    // "Who's it for" is now just who's ticked (invites); kept empty on new saves.
    assigned_to: null as string | null,
  };
}

function inviteesField(ctx: FamilyContextValue, form: FormData, ownerId: string) {
  const ids = form.getAll("invitees").map(String);
  return [...new Set(ids)].filter((id) => id !== ownerId && ctx.members.some((m) => m.user_id === id));
}

/** Can I change this event? Mirrors family_planner.can_edit_event (the database decides). */
export function canEditEvent(ctx: FamilyContextValue, e: CalendarEvent, invites: EventInvite[]) {
  if (ctx.isParent) return true;
  if (e.kind !== "event") return false;
  if (e.created_by === ctx.userId) return true;
  return e.invitees_can_edit && invites.some((i) => i.event_id === e.id && i.user_id === ctx.userId && i.status === "accepted");
}

export function canDeleteEvent(ctx: FamilyContextValue, e: CalendarEvent) {
  return ctx.isParent || (e.kind === "event" && e.created_by === ctx.userId);
}

export async function addEvent(ctx: FamilyContextValue, form: FormData, place: Place | null, endPlace: Place | null): Promise<CalendarEvent> {
  const tz = ctx.family.timezone;
  const isSlot = form.get("kind") === "slot";
  if (isSlot && !ctx.isParent) throw new FieldError("Only parents can add activity slots");
  if (!ctx.isParent && ctx.me.event_permission === "blocked") throw new FieldError("A parent has turned off adding events for you");
  const fields = eventFields(ctx, form, place, endPlace, isSlot); // activity slots don't need a place
  const closeDate = isoDate(form, "close_date");
  const closeTime = str(form, "close_time", 5);
  if (closeTime && !TIME_RE.test(closeTime)) throw new FieldError("Invalid time");
  const closesAt = isSlot && closeDate ? zonedLocalToUtcIso(closeTime ? `${closeDate}T${closeTime}` : `${closeDate}T23:59`, tz) : null;
  if (closesAt && new Date(closesAt).getTime() < Date.now()) throw new FieldError("Requests can't close in the past");
  if (closesAt && closesAt > fields.starts_at) throw new FieldError("Requests must close before the activity starts");

  const invitees = isSlot ? [] : inviteesField(ctx, form, ctx.userId);
  const ownerGoing = isSlot || form.get("owner_going") === "on";
  if (!isSlot && !ownerGoing && !invitees.length) throw new FieldError("Tick at least one person who's going");

  const { data, error } = await ctx.supabase
    .from("events")
    .insert({
      family_id: ctx.family.id,
      kind: isSlot ? "slot" : "event",
      requests_close_at: closesAt,
      ...fields,
      owner_going: ownerGoing,
      invitees_can_edit: form.get("invitees_can_edit") !== "false",
      visibility: form.get("visibility") === "private" ? "private" : "public",
    })
    .select("*")
    .single();
  check(error);

  if (invitees.length) {
    const inv = await ctx.supabase.from("event_invites").insert(invitees.map((user_id) => ({ event_id: data!.id, user_id, family_id: ctx.family.id })));
    if (inv.error) {
      // Don't leave a half-made event behind (saving again would make a duplicate).
      await ctx.supabase.from("events").delete().eq("id", data!.id);
      check(inv.error);
    }
  }
  announceChange();
  return data!;
}

export async function updateEvent(
  ctx: FamilyContextValue,
  event: CalendarEvent,
  invites: EventInvite[],
  form: FormData,
  place: Place | null,
  endPlace: Place | null,
) {
  if (!canEditEvent(ctx, event, invites)) throw new FieldError("You can't change this event");
  const fields = eventFields(ctx, form, place, endPlace, event.kind === "slot", event);
  const patch: {
    [K in keyof ReturnType<typeof eventFields>]?: ReturnType<typeof eventFields>[K];
  } & {
    invitees_can_edit?: boolean;
    visibility?: "public" | "private";
    owner_going?: boolean;
  } = { ...fields };
  const wantedInvitees = event.kind === "event" ? inviteesField(ctx, form, event.created_by) : [];
  if (event.kind === "event") {
    patch.owner_going = form.get("owner_going") === "on";
    if (!patch.owner_going && !wantedInvitees.length) throw new FieldError("Tick at least one person who's going");
  }
  if (event.kind === "slot") patch.assigned_to = null;
  if (ctx.isParent || event.created_by === ctx.userId) patch.invitees_can_edit = form.get("invitees_can_edit") !== "false";
  // Only the person who made it decides public / private (a parent making someone's event private would lose sight of it).
  if (event.created_by === ctx.userId) patch.visibility = form.get("visibility") === "private" ? "private" : "public";
  {
    // Count instead of reading the row back: an edit can leave the event hidden from whoever saved it.
    const res = await ctx.supabase.from("events").update(patch, { count: "exact" }).eq("id", event.id).eq("family_id", ctx.family.id);
    check(res.error);
    if (res.count === 0) throw new FieldError("That couldn't be changed — a parent's rule or permission may be stopping it right now.");
  }

  if (event.kind === "event") {
    const wanted = wantedInvitees;
    const current = invites.filter((i) => i.event_id === event.id).map((i) => i.user_id);
    const add = wanted.filter((id) => !current.includes(id));
    const remove = current.filter((id) => !wanted.includes(id));
    if (add.length) {
      check(
        (await ctx.supabase.from("event_invites").insert(add.map((user_id) => ({ event_id: event.id, user_id, family_id: ctx.family.id }))))
          .error,
      );
    }
    if (remove.length) {
      check((await ctx.supabase.from("event_invites").delete().eq("event_id", event.id).in("user_id", remove)).error);
    }
  }
  announceChange();
}

/** Parents approve or decline an event a child (or other) asked to add. */
export async function setEventStatus(ctx: FamilyContextValue, eventId: string, status: "approved" | "declined") {
  if (!ctx.isParent) throw new FieldError("Only parents can approve events");
  // Done in the database: approving a child's private event hides it from the parent straight away.
  check((await ctx.supabase.rpc("set_event_status", { p_event_id: eventId, p_status: status })).error);
  announceChange();
}

/** Decline an invite (or change your mind and go after all). Being invited means you're going. */
export async function respondToInvite(ctx: FamilyContextValue, eventId: string, status: "accepted" | "declined") {
  check(
    (await ctx.supabase.from("event_invites").update({ status }).eq("event_id", eventId).eq("user_id", ctx.userId)).error,
  );
  announceChange();
}

/** Parents: can this person add events freely, with approval, or not at all? */
export async function setEventPermission(ctx: FamilyContextValue, userId: string, permission: EventPermission) {
  if (!ctx.isParent) throw new FieldError("Only parents can change this");
  check(
    (
      await ctx.supabase
        .from("family_members")
        .update({ event_permission: permission })
        .eq("family_id", ctx.family.id)
        .eq("user_id", userId)
    ).error,
  );
  await ctx.reloadFamily();
}

export async function deleteEvent(ctx: FamilyContextValue, id: string) {
  checkChanged(await ctx.supabase.from("events").delete().eq("id", id).eq("family_id", ctx.family.id).select("id"));
  announceChange();
}

// ---------------------------------------------------------------- tasks

/** Parents give tasks to anyone (or to nobody yet, so anyone can pick it up). */
export async function addTask(ctx: FamilyContextValue, form: FormData) {
  if (!ctx.isParent) throw new FieldError("Only parents can add tasks");
  const tz = ctx.family.timezone;
  const due = isoDate(form, "due_date");
  const time = str(form, "due_time", 5);
  if (time && !TIME_RE.test(time)) throw new FieldError("Invalid time");
  if (time && !due) throw new FieldError("Pick a due date for that time");
  if (due && due < todayInZone(tz)) throw new FieldError("The due date has already passed");
  const dueAt = due && time ? zonedLocalToUtcIso(`${due}T${time}`, tz) : null;
  if (dueAt && new Date(dueAt).getTime() < Date.now()) throw new FieldError("That time has already passed");
  check(
    (
      await ctx.supabase.from("tasks").insert({
        family_id: ctx.family.id,
        title: requiredStr(form, "title", "Task"),
        notes: str(form, "notes", 2000),
        due_date: due,
        due_at: dueAt,
        assigned_to: assignee(form, ctx),
      })
    ).error,
  );
}

/** Take an open task (nobody assigned yet) as your own. */
export async function pickUpTask(ctx: FamilyContextValue, id: string) {
  const res = await ctx.supabase
    .from("tasks")
    .update({ assigned_to: ctx.userId })
    .eq("id", id)
    .eq("family_id", ctx.family.id)
    .is("assigned_to", null)
    .select("id");
  check(res.error);
  if (!res.data?.length) throw new FieldError("Someone else just picked that one up");
}

export async function toggleTask(ctx: FamilyContextValue, id: string, done: boolean) {
  checkChanged(await ctx.supabase
        .from("tasks")
        .update(
          done
            ? { completed_at: null, completed_by: null }
            : { completed_at: new Date().toISOString(), completed_by: ctx.userId },
        )
        .eq("id", id)
        .eq("family_id", ctx.family.id).select("id"));
}

export async function deleteTask(ctx: FamilyContextValue, id: string) {
  if (!ctx.isParent) throw new FieldError("Only parents can delete tasks");
  checkChanged(await ctx.supabase.from("tasks").delete().eq("id", id).eq("family_id", ctx.family.id).select("id"));
}

// ---------------------------------------------------------------- shopping

export async function addShoppingItem(ctx: FamilyContextValue, listId: string, form: FormData) {
  const name = requiredStr(form, "name", "Item");
  // Reuse the Checkers product link from the last time this item was on the list.
  const { data: previous } = await ctx.supabase
    .from("shopping_items")
    .select("checkers_url")
    .eq("family_id", ctx.family.id)
    .ilike("name", name.replace(/[%_\\]/g, (c) => `\\${c}`))
    .not("checkers_url", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  check(
    (
      await ctx.supabase.from("shopping_items").insert({
        family_id: ctx.family.id,
        list_id: listId,
        name,
        quantity: str(form, "quantity", 50),
        checkers_url: previous?.[0]?.checkers_url ?? null,
      })
    ).error,
  );
}

const CHECKERS_RE = /^https:\/\/(www\.|shop\.)?checkers\.co\.za\/\S*$/;

/** Checkers search link for an item name. */
export function checkersSearchUrl(name: string) {
  return `https://www.checkers.co.za/search?q=${encodeURIComponent(name)}`;
}

/** Save (or clear, with an empty string) the exact Checkers product link for an item. */
export async function setCheckersLink(ctx: FamilyContextValue, id: string, url: string) {
  const trimmed = url.trim();
  if (trimmed && (!CHECKERS_RE.test(trimmed) || trimmed.length > 500)) {
    throw new FieldError("Paste a link that starts with https://www.checkers.co.za/");
  }
  checkChanged(await ctx.supabase
        .from("shopping_items")
        .update({ checkers_url: trimmed || null })
        .eq("id", id)
        .eq("family_id", ctx.family.id).select("id"));
}

export async function toggleShoppingItem(ctx: FamilyContextValue, id: string, checked: boolean) {
  checkChanged(await ctx.supabase.from("shopping_items").update({ checked: !checked }).eq("id", id).eq("family_id", ctx.family.id).select("id"));
}

export async function deleteShoppingItem(ctx: FamilyContextValue, id: string) {
  checkChanged(await ctx.supabase.from("shopping_items").delete().eq("id", id).eq("family_id", ctx.family.id).select("id"));
}

export async function clearCheckedItems(ctx: FamilyContextValue, listId: string) {
  check(
    (
      await ctx.supabase
        .from("shopping_items")
        .delete()
        .eq("family_id", ctx.family.id)
        .eq("list_id", listId)
        .eq("checked", true)
    ).error,
  );
}

// ---------------------------------------------------------------- meals

export async function addMeal(ctx: FamilyContextValue, form: FormData) {
  const date = isoDate(form, "date");
  if (!date) throw new FieldError("Date is required");
  if (date < todayInZone(ctx.family.timezone)) throw new FieldError("That day is already over");
  const mealType = String(form.get("meal_type") ?? "dinner") as MealType;
  if (!MEAL_TYPES.includes(mealType)) throw new FieldError("Invalid meal type");
  check(
    (
      await ctx.supabase.from("meals").insert({
        family_id: ctx.family.id,
        date,
        meal_type: mealType,
        title: requiredStr(form, "title", "Meal"),
        notes: str(form, "notes", 1000),
      })
    ).error,
  );
  announceChange();
}

export async function deleteMeal(ctx: FamilyContextValue, id: string) {
  checkChanged(await ctx.supabase.from("meals").delete().eq("id", id).eq("family_id", ctx.family.id).select("id"));
}

// ---------------------------------------------------------------- activity slots

export async function addRequest(ctx: FamilyContextValue, eventId: string, form: FormData) {
  check(
    (
      await ctx.supabase.from("activity_requests").insert({
        family_id: ctx.family.id,
        event_id: eventId,
        title: requiredStr(form, "title", "Idea"),
        notes: str(form, "notes", 1000),
      })
    ).error,
  );
}

export async function deleteRequest(ctx: FamilyContextValue, id: string) {
  checkChanged(await ctx.supabase.from("activity_requests").delete().eq("id", id).eq("family_id", ctx.family.id).select("id"));
}

export async function toggleVote(ctx: FamilyContextValue, requestId: string, voted: boolean) {
  const q = voted
    ? ctx.supabase.from("activity_votes").delete().eq("request_id", requestId).eq("user_id", ctx.userId)
    : ctx.supabase.from("activity_votes").insert({ request_id: requestId, family_id: ctx.family.id });
  check((await q).error);
}

export async function chooseRequest(ctx: FamilyContextValue, eventId: string, requestId: string | null) {
  if (!ctx.isParent) throw new FieldError("Only parents can decide");
  checkChanged(await ctx.supabase.from("events").update({ chosen_request_id: requestId }).eq("id", eventId).eq("family_id", ctx.family.id).select("id"));
}

// ---------------------------------------------------------------- rules (parents)

const TIME_OR_NULL = (v: string | null) => {
  if (v && !TIME_RE.test(v)) throw new FieldError("Invalid time");
  return v;
};

export async function addRule(ctx: FamilyContextValue, form: FormData) {
  if (!ctx.isParent) throw new FieldError("Only parents can add rules");
  const who = String(form.get("who") ?? "all");
  let target_user: string | null = null;
  let target_role: MemberRole | null = null;
  if (who === "role:child") target_role = "child";
  else if (who === "role:other") target_role = "other";
  else if (who.startsWith("user:")) {
    target_user = who.slice(5);
    const m = ctx.members.find((x) => x.user_id === target_user);
    if (!m) throw new FieldError("That person isn't in your family");
    if (m.role === "parent") throw new FieldError("Rules don't apply to parents");
  }
  const area = String(form.get("area") ?? "everything") as RuleArea;
  const days = form.getAll("days").map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const start_time = TIME_OR_NULL(str(form, "start_time", 5));
  const end_time = TIME_OR_NULL(str(form, "end_time", 5));
  if ((start_time === null) !== (end_time === null)) throw new FieldError("Set both a start and an end time, or neither");
  const start_date = isoDate(form, "start_date");
  const end_date = isoDate(form, "end_date");
  if (start_date && end_date && end_date < start_date) throw new FieldError("End date is before start date");
  if (end_date && end_date < todayInZone(ctx.family.timezone)) throw new FieldError("That end date has already passed");

  check(
    (
      await ctx.supabase.from("member_rules").insert({
        family_id: ctx.family.id,
        target_user,
        target_role,
        area,
        days: days.length && days.length < 7 ? days : null,
        start_time,
        end_time,
        start_date,
        end_date,
        note: str(form, "note", 200),
      })
    ).error,
  );
  await ctx.reloadFamily();
}

export async function deleteRule(ctx: FamilyContextValue, id: string) {
  check((await ctx.supabase.from("member_rules").delete().eq("id", id).eq("family_id", ctx.family.id)).error);
  await ctx.reloadFamily();
}

// ---------------------------------------------------------------- members, invites (parents)

export async function setMemberRole(ctx: FamilyContextValue, userId: string, role: MemberRole) {
  check(
    (await ctx.supabase.from("family_members").update({ role }).eq("family_id", ctx.family.id).eq("user_id", userId)).error,
  );
  await ctx.reloadFamily();
}

export async function removeMember(ctx: FamilyContextValue, userId: string) {
  check((await ctx.supabase.from("family_members").delete().eq("family_id", ctx.family.id).eq("user_id", userId)).error);
  await ctx.reloadFamily();
}

export async function inviteByEmail(ctx: FamilyContextValue, form: FormData) {
  const email = requiredStr(form, "email", "Email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FieldError("Enter a valid email address");
  const role = String(form.get("role") ?? "other") as MemberRole;
  if (!["parent", "child", "other"].includes(role)) throw new FieldError("Pick a role");
  const { error } = await ctx.supabase.from("invites").insert({ family_id: ctx.family.id, email, role });
  if (error?.code === "23505") throw new FieldError("That person already has a pending invite");
  check(error);
}

export async function revokeInvite(ctx: FamilyContextValue, id: string) {
  check((await ctx.supabase.from("invites").delete().eq("id", id).eq("family_id", ctx.family.id)).error);
}

export async function acceptInvite(inviteId: string, displayName: string) {
  const name = displayName.trim();
  if (!name || name.length > 50) throw new FieldError("Enter your name (max 50 characters)");
  check((await getSupabase().rpc("accept_invite", { p_invite_id: inviteId, p_display_name: name })).error);
}

export async function declineInvite(inviteId: string) {
  check((await getSupabase().from("invites").delete().eq("id", inviteId)).error);
}

// ---------------------------------------------------------------- inbox

export async function markRead(ids: string[]) {
  if (!ids.length) return;
  check((await getSupabase().from("notifications").update({ read_at: new Date().toISOString() }).in("id", ids)).error);
}

export async function deleteNotification(id: string) {
  check((await getSupabase().from("notifications").delete().eq("id", id)).error);
}
