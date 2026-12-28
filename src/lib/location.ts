"use client";

// Location sharing: parents set sharing times; during those times each phone sends its
// position whenever the app is open. The database refuses (and hides) locations outside them.

import type { FamilyContextValue } from "@/components/family-provider";
import { FieldError, check } from "@/lib/form";
import type { LocationWindow } from "@/lib/supabase/types";

export const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Day of week (0 = Sunday) and minutes since midnight, in the family's timezone. */
function nowInZone(tz: string, at = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { dow: WEEKDAY_INDEX[get("weekday")] ?? 0, min: Number(get("hour")) * 60 + Number(get("minute")) };
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (t: string) => t.slice(0, 5);

/** Is `w` active at day `dow`, minute `min`? Handles windows that run past midnight. */
function activeAt(w: LocationWindow, dow: number, min: number) {
  const s = toMin(w.start_time);
  const e = toMin(w.end_time);
  const dayOk = (d: number) => !w.days || w.days.includes(d);
  if (s <= e) return dayOk(dow) && min >= s && min < e;
  // e.g. 20:00–06:00: the evening belongs to `dow`, the early morning to the day before
  return (dayOk(dow) && min >= s) || (dayOk((dow + 6) % 7) && min < e);
}

export function currentWindow(windows: LocationWindow[], tz: string) {
  const { dow, min } = nowInZone(tz);
  return windows.find((w) => activeAt(w, dow, min)) ?? null;
}

/** When sharing next starts, e.g. "Mon 07:00" (looks ahead a week). */
export function nextStart(windows: LocationWindow[], tz: string): string | null {
  if (!windows.length) return null;
  const { dow, min } = nowInZone(tz);
  for (let offset = 0; offset < 8; offset++) {
    const d = (dow + offset) % 7;
    const starts = windows
      .filter((w) => !w.days || w.days.includes(d))
      .map((w) => toMin(w.start_time))
      .filter((s) => offset > 0 || s > min)
      .sort((a, b) => a - b);
    if (starts.length) {
      const t = `${String(Math.floor(starts[0] / 60)).padStart(2, "0")}:${String(starts[0] % 60).padStart(2, "0")}`;
      return offset === 0 ? `today ${t}` : offset === 1 ? `tomorrow ${t}` : `${DAY_LABELS[d]} ${t}`;
    }
  }
  return null;
}

export function describeWindow(w: LocationWindow) {
  const days = !w.days || w.days.length === 7 ? "Every day" : describeDays(w.days);
  return `${days} · ${hhmm(w.start_time)}–${hhmm(w.end_time)}`;
}

function describeDays(days: number[]) {
  const sorted = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // Monday first
  const key = sorted.join(",");
  if (key === "1,2,3,4,5") return "Mon–Fri";
  if (key === "6,0") return "Weekends";
  return sorted.map((d) => DAY_LABELS[d]).join(", ");
}

export function untilLabel(w: LocationWindow) {
  return `until ${hhmm(w.end_time)}`;
}

// ---------------------------------------------------------------- parents: sharing times

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function addLocationWindow(ctx: FamilyContextValue, form: FormData) {
  if (!ctx.isParent) throw new FieldError("Only parents can set sharing times");
  const start = String(form.get("start_time") ?? "");
  const end = String(form.get("end_time") ?? "");
  if (!TIME_RE.test(start) || !TIME_RE.test(end)) throw new FieldError("Choose a start and end time");
  if (start === end) throw new FieldError("Start and end can't be the same");
  const days = [...new Set(form.getAll("days").map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (!days.length) throw new FieldError("Pick at least one day");
  check(
    (
      await ctx.supabase
        .from("location_windows")
        .insert({ family_id: ctx.family.id, start_time: start, end_time: end, days: days.length === 7 ? null : days })
    ).error,
  );
}

export async function deleteLocationWindow(ctx: FamilyContextValue, id: string) {
  if (!ctx.isParent) throw new FieldError("Only parents can set sharing times");
  check((await ctx.supabase.from("location_windows").delete().eq("id", id).eq("family_id", ctx.family.id)).error);
}

// ---------------------------------------------------------------- sending my location

export function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new FieldError("This phone can't share its location"));
    navigator.geolocation.getCurrentPosition(resolve, (e) => {
      reject(
        new FieldError(
          e.code === e.PERMISSION_DENIED
            ? "Location is blocked for this app. Allow it in your phone's settings (Safari/Chrome → Location)."
            : "Couldn't find your location right now",
        ),
      );
    }, { enableHighAccuracy: true, maximumAge: 60_000, timeout: 20_000 });
  });
}

export async function sendLocation(ctx: FamilyContextValue, pos: GeolocationPosition) {
  check(
    (
      await ctx.supabase.from("member_locations").upsert({
        family_id: ctx.family.id,
        user_id: ctx.userId,
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
        updated_at: new Date().toISOString(),
      })
    ).error,
  );
}

export function timeAgo(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
