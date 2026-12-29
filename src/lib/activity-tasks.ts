"use client";

// "Tasks that make an activity happen": parents set up task cards per activity; when that activity
// is put on the calendar they're reviewed and sent as real tasks, due relative to the event.

import type { FamilyContextValue } from "@/components/family-provider";
import { dateInZone, formatTime, zonedLocalToUtcIso } from "@/lib/dates";
import { FieldError, check } from "@/lib/form";
import type { ActivityTaskTemplate, CalendarEvent } from "@/lib/supabase/types";

export const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export async function loadTemplates(ctx: FamilyContextValue) {
  const res = await ctx.supabase.from("activity_task_templates").select("*").eq("family_id", ctx.family.id).order("position").order("created_at");
  check(res.error);
  return res.data!;
}

export function templatesFor(all: ActivityTaskTemplate[], activity: string) {
  const key = norm(activity);
  return key ? all.filter((t) => norm(t.activity) === key) : [];
}

function peopleOk(ctx: FamilyContextValue, ids: string[]) {
  const clean = [...new Set(ids.filter(Boolean))];
  if (clean.some((id) => !ctx.members.some((m) => m.user_id === id))) throw new FieldError("That person isn't in your family");
  return clean;
}

function timingOk(anchor: string, offset: number) {
  if (anchor !== "start" && anchor !== "end") throw new FieldError("Pick the start or the end");
  if (!Number.isInteger(offset) || Math.abs(offset) > 43200) throw new FieldError("Pick a time within 30 days of the event");
  return { anchor: anchor as "start" | "end", offset_minutes: offset };
}

export type TemplateDraft = { title: string; assignees: string[]; anchor: "start" | "end"; offset: number };

export async function addTemplate(ctx: FamilyContextValue, activity: string, d: TemplateDraft, position: number) {
  if (!ctx.isParent) throw new FieldError("Only parents can set this up");
  if (!activity.trim()) throw new FieldError("Pick the activity first");
  if (!d.title.trim()) throw new FieldError("What needs doing?");
  check(
    (
      await ctx.supabase.from("activity_task_templates").insert({
        family_id: ctx.family.id,
        activity: activity.trim().slice(0, 200),
        title: d.title.trim().slice(0, 200),
        assignees: peopleOk(ctx, d.assignees),
        ...timingOk(d.anchor, d.offset),
        position,
      })
    ).error,
  );
}

export async function updateTemplate(
  ctx: FamilyContextValue,
  id: string,
  patch: { title?: string; assignees?: string[]; anchor?: "start" | "end"; offset_minutes?: number },
) {
  if (!ctx.isParent) throw new FieldError("Only parents can set this up");
  if (patch.title !== undefined && !patch.title.trim()) throw new FieldError("What needs doing?");
  if (patch.assignees !== undefined) patch.assignees = peopleOk(ctx, patch.assignees);
  if (patch.anchor !== undefined || patch.offset_minutes !== undefined) timingOk(patch.anchor ?? "start", patch.offset_minutes ?? 0);
  check((await ctx.supabase.from("activity_task_templates").update(patch).eq("id", id).eq("family_id", ctx.family.id)).error);
}

export async function deleteTemplate(ctx: FamilyContextValue, id: string) {
  if (!ctx.isParent) throw new FieldError("Only parents can set this up");
  check((await ctx.supabase.from("activity_task_templates").delete().eq("id", id).eq("family_id", ctx.family.id)).error);
}

/** When a task is due: the event's start or end, plus/minus the offset — as "YYYY-MM-DDTHH:MM" in the family's timezone. */
export function dueLocal(anchor: "start" | "end", offsetMinutes: number, event: Pick<CalendarEvent, "starts_at" | "ends_at">, tz: string) {
  const base = anchor === "end" && event.ends_at ? event.ends_at : event.starts_at;
  const iso = new Date(new Date(base).getTime() + offsetMinutes * 60_000).toISOString();
  return `${dateInZone(new Date(iso), tz)}T${formatTime(iso, tz)}`;
}

export type TaskCard = { key: string; title: string; assignees: string[]; due: string };

/** Send the reviewed cards as real tasks linked to the event. */
export async function sendActivityTasks(ctx: FamilyContextValue, eventId: string, cards: TaskCard[]) {
  if (!ctx.isParent) throw new FieldError("Only parents can send tasks");
  const tz = ctx.family.timezone;
  const rows = cards
    .filter((c) => c.title.trim())
    .map((c) => {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(c.due)) throw new FieldError(`Pick when “${c.title}” is due`);
      return {
        family_id: ctx.family.id,
        title: c.title.trim().slice(0, 200),
        assignees: peopleOk(ctx, c.assignees),
        due_date: c.due.slice(0, 10),
        due_at: zonedLocalToUtcIso(c.due, tz),
        event_id: eventId,
      };
    });
  if (!rows.length) throw new FieldError("There are no tasks to send");
  check((await ctx.supabase.from("tasks").insert(rows)).error);
  return rows.length;
}
