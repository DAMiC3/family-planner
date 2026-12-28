"use client";

import type { FamilyContextValue } from "@/components/family-provider";
import { addDays, todayInZone } from "@/lib/dates";
import { FieldError, check } from "@/lib/form";
import type { Place } from "@/lib/geo";
import type { Family, SleepEntry } from "@/lib/supabase/types";

export type SleepPeriod = NonNullable<Family["sleep_ask_period"]>;

export const SLEEP_PERIODS: { key: SleepPeriod; label: string }[] = [
  { key: "weekend", label: "The coming weekend (Fri–Sun)" },
  { key: "next7", label: "The next 7 nights (Thu–Wed)" },
  { key: "nextweek", label: "Next week (Mon–Sun)" },
];

/** Same rule as family_planner.sleep_period in the database. */
export function sleepPeriod(period: SleepPeriod, wednesday: string) {
  const [s, e] = period === "weekend" ? [2, 4] : period === "next7" ? [1, 7] : [5, 11];
  return { start: addDays(wednesday, s), end: addDays(wednesday, e) };
}

const dow = (isoDate: string) => new Date(`${isoDate}T12:00:00Z`).getUTCDay();

/** The nights this week's Wednesday ask covers that haven't passed yet (empty when nothing is being asked). */
export function askedNights(family: Family): string[] {
  if (!family.sleep_ask_period) return [];
  const today = todayInZone(family.timezone);
  const wednesday = addDays(today, -((dow(today) + 4) % 7)); // most recent Wednesday (today if it's Wednesday)
  const { start, end } = sleepPeriod(family.sleep_ask_period, wednesday);
  const nights: string[] = [];
  for (let d = start < today ? today : start; d <= end; d = addDays(d, 1)) nights.push(d);
  return nights;
}

export async function loadSleep(ctx: FamilyContextValue, from: string, to: string, userId?: string) {
  let q = ctx.supabase.from("sleep_entries").select("*").eq("family_id", ctx.family.id).gte("date", from).lte("date", to);
  if (userId) q = q.eq("user_id", userId);
  const res = await q;
  check(res.error);
  return res.data!;
}

/** Last week's entries for the same weekdays (for "Use last week's"). */
export async function lastWeekFor(ctx: FamilyContextValue, userId: string, nights: string[]) {
  if (!nights.length) return new Map<string, SleepEntry>();
  const prev = nights.map((d) => addDays(d, -7));
  const rows = await loadSleep(ctx, prev[0], prev[prev.length - 1], userId);
  return new Map(rows.map((r) => [addDays(r.date, 7), r]));
}

export function canEditSleep(ctx: FamilyContextValue, userId: string) {
  return ctx.isParent || userId === ctx.userId;
}

export async function saveSleep(ctx: FamilyContextValue, userId: string, date: string, name: string, place: Place | null) {
  if (!canEditSleep(ctx, userId)) throw new FieldError("You can only fill in your own nights");
  if (date < todayInZone(ctx.family.timezone)) throw new FieldError("That night has already passed");
  const placeName = name.trim().slice(0, 100) || place?.name?.slice(0, 100) || "";
  if (!placeName) throw new FieldError("Name the place you're sleeping");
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
      })
    ).error,
  );
}

export async function deleteSleep(ctx: FamilyContextValue, userId: string, date: string) {
  if (!canEditSleep(ctx, userId)) throw new FieldError("You can only change your own nights");
  check((await ctx.supabase.from("sleep_entries").delete().eq("family_id", ctx.family.id).eq("user_id", userId).eq("date", date)).error);
}

export async function setSleepAsk(ctx: FamilyContextValue, period: SleepPeriod | null) {
  if (!ctx.isParent) throw new FieldError("Only parents can change this");
  check((await ctx.supabase.from("families").update({ sleep_ask_period: period }).eq("id", ctx.family.id)).error);
  await ctx.reloadFamily();
}

export function placeOfEntry(e: SleepEntry): Place | null {
  return e.lat != null && e.lng != null ? { name: e.place_name, address: e.address ?? e.place_name, lat: e.lat, lng: e.lng } : null;
}
