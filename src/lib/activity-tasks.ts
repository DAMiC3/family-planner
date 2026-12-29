"use client";

// "Tasks that make an activity happen": parents set up task cards per activity; when that activity
// is put on the calendar they're reviewed and sent as real tasks, due relative to the event.

import type { FamilyContextValue } from "@/components/family-provider";
import { addDays, dateInZone, formatTime, zonedLocalToUtcIso } from "@/lib/dates";
import { FieldError, check } from "@/lib/form";
import type { ActivityTaskTemplate, CalendarEvent, DueWhen } from "@/lib/supabase/types";

export const DUE_WHEN: { key: DueWhen; label: string }[] = [
  { key: "day_before", label: "The evening before (18:00)" },
  { key: "before_start", label: "Before it starts" },
  { key: "by_end", label: "By the time it ends" },
];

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

function memberOk(ctx: FamilyContextValue, id: string | null) {
  if (id && !ctx.members.some((m) => m.user_id === id)) throw new FieldError("That person isn't in your family");
  return id;
}

export async function addTemplate(ctx: FamilyContextValue, activity: string, form: FormData, position: number) {
  if (!ctx.isParent) throw new FieldError("Only parents can set this up");
  const title = String(form.get("title") ?? "").trim();
  if (!activity.trim()) throw new FieldError("Pick the activity first");
  if (!title) throw new FieldError("What needs doing?");
  const due = String(form.get("due_when") ?? "before_start") as DueWhen;
  if (!DUE_WHEN.some((d) => d.key === due)) throw new FieldError("Pick when it's due");
  check(
    (
      await ctx.supabase.from("activity_task_templates").insert({
        family_id: ctx.family.id,
        activity: activity.trim().slice(0, 200),
        title: title.slice(0, 200),
        assigned_to: memberOk(ctx, String(form.get("assigned_to") ?? "") || null),
        due_when: due,
        position,
      })
    ).error,
  );
}

export async function updateTemplate(ctx: FamilyContextValue, id: string, patch: { title?: string; assigned_to?: string | null; due_when?: DueWhen }) {
  if (!ctx.isParent) throw new FieldError("Only parents can set this up");
  if (patch.title !== undefined && !patch.title.trim()) throw new FieldError("What needs doing?");
  if (patch.assigned_to !== undefined) memberOk(ctx, patch.assigned_to);
  check((await ctx.supabase.from("activity_task_templates").update(patch).eq("id", id).eq("family_id", ctx.family.id)).error);
}

export async function deleteTemplate(ctx: FamilyContextValue, id: string) {
  if (!ctx.isParent) throw new FieldError("Only parents can set this up");
  check((await ctx.supabase.from("activity_task_templates").delete().eq("id", id).eq("family_id", ctx.family.id)).error);
}

/** When a task is due for this event, as "YYYY-MM-DDTHH:MM" in the family's timezone (for the form). */
export function dueLocal(due: DueWhen, event: Pick<CalendarEvent, "starts_at" | "ends_at">, tz: string) {
  const day = dateInZone(new Date(event.starts_at), tz);
  if (due === "day_before") return `${addDays(day, -1)}T18:00`;
  const iso = due === "by_end" && event.ends_at ? event.ends_at : event.starts_at;
  return `${dateInZone(new Date(iso), tz)}T${formatTime(iso, tz)}`;
}

export type TaskCard = { key: string; title: string; assigned_to: string | null; due: string };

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
        assigned_to: memberOk(ctx, c.assigned_to),
        due_date: c.due.slice(0, 10),
        due_at: zonedLocalToUtcIso(c.due, tz),
        event_id: eventId,
      };
    });
  if (!rows.length) throw new FieldError("There are no tasks to send");
  check((await ctx.supabase.from("tasks").insert(rows)).error);
  return rows.length;
}
