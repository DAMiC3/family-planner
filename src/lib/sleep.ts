"use client";

import type { FamilyContextValue } from "@/components/family-provider";
import { addDays, formatDay, todayInZone } from "@/lib/dates";
import { FieldError, check } from "@/lib/form";
import type { Place } from "@/lib/geo";
import type { SleepEntry, SleepRequest } from "@/lib/supabase/types";

/** Every night between two dates (inclusive). */
function nightsBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function requestIncludes(r: SleepRequest, userId: string) {
  return !r.user_ids || r.user_ids.includes(userId);
}

/** Open requests (not over yet), soonest first. */
export async function loadSleepRequests(ctx: FamilyContextValue) {
  const res = await ctx.supabase
    .from("sleep_requests")
    .select("*")
    .eq("family_id", ctx.family.id)
    .gte("end_date", todayInZone(ctx.family.timezone))
    .order("start_date");
  check(res.error);
  return res.data!;
}

/** Nights I've been asked about (message already sent) that haven't passed yet. */
export function myAskedNights(requests: SleepRequest[], userId: string, today: string): string[] {
  const set = new Set<string>();
  for (const r of requests) {
    if (!r.notified_at || !requestIncludes(r, userId)) continue;
    for (const d of nightsBetween(r.start_date < today ? today : r.start_date, r.end_date)) set.add(d);
  }
  return [...set].sort();
}

/** When the Wednesday message for a request goes out (or went out). */
export function requestMessageLabel(r: SleepRequest, today: string) {
  if (r.notified_at) return "Message sent";
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  let wed = addDays(today, (3 - dow + 7) % 7);
  while (addDays(wed, 7) < r.start_date) wed = addDays(wed, 7);
  return `Message goes out ${formatDay(wed, { weekday: "short" })} 09:00`;
}

export async function addSleepRequest(ctx: FamilyContextValue, form: FormData) {
  if (!ctx.isParent) throw new FieldError("Only parents can ask for sleep info");
  const today = todayInZone(ctx.family.timezone);
  const start = String(form.get("start_date") ?? "");
  const end = String(form.get("end_date") ?? "") || start;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw new FieldError("Pick the dates");
  if (start < today) throw new FieldError("The first night has already passed");
  if (end < start) throw new FieldError("The last night is before the first night");
  if (addDays(start, 31) < end) throw new FieldError("Ask for at most a month at a time");
  const ids = [...new Set(form.getAll("user_ids").map(String))].filter((id) => ctx.members.some((m) => m.user_id === id));
  if (!ids.length) throw new FieldError("Tick at least one person");
  check(
    (
      await ctx.supabase
        .from("sleep_requests")
        .insert({ family_id: ctx.family.id, start_date: start, end_date: end, user_ids: ids })
    ).error,
  );
}

export async function deleteSleepRequest(ctx: FamilyContextValue, id: string) {
  if (!ctx.isParent) throw new FieldError("Only parents can change this");
  check((await ctx.supabase.from("sleep_requests").delete().eq("id", id).eq("family_id", ctx.family.id)).error);
}

export async function loadSleep(ctx: FamilyContextValue, from: string, to: string, userId?: string) {
  let q = ctx.supabase.from("sleep_entries").select("*").eq("family_id", ctx.family.id).gte("date", from).lte("date", to);
  if (userId) q = q.eq("user_id", userId);
  const res = await q;
  check(res.error);
  return res.data!;
}

/** This person's most recent night filled in before `date` (for "Use last entry"). */
export async function lastEntryBefore(ctx: FamilyContextValue, userId: string, date: string): Promise<SleepEntry | null> {
  const res = await ctx.supabase
    .from("sleep_entries")
    .select("*")
    .eq("family_id", ctx.family.id)
    .eq("user_id", userId)
    .lt("date", date)
    .order("date", { ascending: false })
    .limit(1);
  check(res.error);
  return res.data![0] ?? null;
}

export function canEditSleep(ctx: FamilyContextValue, userId: string) {
  return ctx.isParent || userId === ctx.userId;
}

export async function saveSleep(ctx: FamilyContextValue, userId: string, date: string, name: string, place: Place | null, guests: string[] = []) {
  if (!canEditSleep(ctx, userId)) throw new FieldError("You can only fill in your own nights");
  if (date < todayInZone(ctx.family.timezone)) throw new FieldError("That night has already passed");
  const placeName = name.trim().slice(0, 100) || place?.name?.slice(0, 100) || "";
  if (!placeName) throw new FieldError("Name the place you're sleeping");
  const cleanGuests = [...new Set(guests.map((g) => g.trim().slice(0, 60)).filter(Boolean))];
  if (cleanGuests.length > 20) throw new FieldError("At most 20 guests");
  check(
    (
      await ctx.supabase.from("sleep_entries").upsert({
        family_id: ctx.family.id,
        user_id: userId,
        date,
        place_name: placeName,
        address: place ? place.address.slice(0, 300) : null,
        lat: place?.lat ?? null,
        lng: place?.lng ?? null,
        guests: cleanGuests,
      })
    ).error,
  );
}

export async function deleteSleep(ctx: FamilyContextValue, userId: string, date: string) {
  if (!canEditSleep(ctx, userId)) throw new FieldError("You can only change your own nights");
  check((await ctx.supabase.from("sleep_entries").delete().eq("family_id", ctx.family.id).eq("user_id", userId).eq("date", date)).error);
}

export function placeOfEntry(e: SleepEntry): Place | null {
  return e.lat != null && e.lng != null ? { name: e.place_name, address: e.address ?? e.place_name, lat: e.lat, lng: e.lng } : null;
}
