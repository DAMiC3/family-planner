"use client";

import { useState } from "react";
import { ActButton, ActionForm, RunButton } from "@/components/action-form";
import { FavInput } from "@/components/fav-input";
import { PeoplePicker } from "@/components/people-picker";
import { useFamily, type FamilyContextValue } from "@/components/family-provider";
import { Avatar, Card, Empty, Field, Input, PageHeader, RestrictedNotice, Select, Skeleton } from "@/components/ui";
import { addDays, dateInZone, formatDay, formatTime, startOfWeek, todayInZone } from "@/lib/dates";
import { check } from "@/lib/form";
import { addTask, deleteTask, pickUpTask, toggleTask } from "@/lib/planner";
import type { Task } from "@/lib/supabase/types";
import { useFamilyQuery } from "@/lib/use-family-query";

type Tab = "mine" | "all";
type Status = "open" | "done" | "all";
type Due = "any" | "overdue" | "today" | "week";

/** The day a task is due (from its exact time when it has one). */
function dueDay(t: Task, tz: string) {
  return t.due_at ? dateInZone(new Date(t.due_at), tz) : t.due_date;
}

export function TasksView() {
  const ctx = useFamily();
  const { family, members, isParent, userId } = ctx;
  const tz = family.timezone;
  const today = todayInZone(tz);
  const [tab, setTab] = useState<Tab>("mine");
  const [who, setWho] = useState<string>("any"); // "any" | "open" (nobody yet) | user id
  const [status, setStatus] = useState<Status>("open");
  const [due, setDue] = useState<Due>("any");
  const [now] = useState(() => Date.now());
  const [people, setPeople] = useState<string[]>([]);
  const [formKey, setFormKey] = useState(0);

  const { data, error, reload } = useFamilyQuery(
    async ({ supabase }) => {
      const res = await supabase
        .from("tasks")
        .select("*, event:events(title)")
        .eq("family_id", family.id)
        .order("completed_at", { ascending: false, nullsFirst: true })
        .order("due_at", { ascending: true, nullsFirst: false })
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(300);
      check(res.error);
      return res.data as unknown as (Task & { event: { title: string } | null })[];
    },
    [],
    ["tasks"],
  );

  const all = data ?? [];
  const weekEnd = addDays(startOfWeek(today), 6);
  const matchesDue = (t: Task) => {
    const d = dueDay(t, tz);
    if (due === "any") return true;
    if (!d) return false;
    if (due === "overdue") return !t.completed_at && d < today;
    if (due === "today") return d === today;
    return d >= today && d <= weekEnd;
  };

  const has = (t: Task, id: string) => (t.assignees ?? []).includes(id);
  const nobody = (t: Task) => !(t.assignees ?? []).length;
  const mineOpen = all.filter((t) => has(t, userId) && !t.completed_at);
  const mineDone = all.filter((t) => has(t, userId) && t.completed_at).slice(0, 15);
  const up = all.filter((t) => nobody(t) && !t.completed_at);
  const filtered = all.filter(
    (t) =>
      (who === "any" || (who === "open" ? nobody(t) : has(t, who))) &&
      (status === "all" || (status === "open" ? !t.completed_at : Boolean(t.completed_at))) &&
      matchesDue(t),
  );

  return (
    <>
      <PageHeader title="Tasks" subtitle="Who's doing what" />
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      <div className="mb-4 grid grid-cols-2 rounded-xl bg-zinc-100 p-1 text-sm font-semibold">
        <button type="button" onClick={() => setTab("mine")} className={`rounded-lg py-2 ${tab === "mine" ? "bg-white shadow" : "text-muted"}`}>
          My tasks{mineOpen.length ? ` (${mineOpen.length})` : ""}
        </button>
        <button type="button" onClick={() => setTab("all")} className={`rounded-lg py-2 ${tab === "all" ? "bg-white shadow" : "text-muted"}`}>
          All tasks
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {!data ? (
            <Skeleton />
          ) : tab === "mine" ? (
            <>
              <Card title={`To do (${mineOpen.length})`}>
                {mineOpen.length ? <TaskList now={now} tasks={mineOpen} ctx={ctx} today={today} reload={reload} /> : <Empty>Nothing to do 🎉</Empty>}
              </Card>
              {up.length > 0 && (
                <Card title={`Up for grabs (${up.length})`}>
                  <p className="-mt-2 mb-2 text-sm text-muted">Nobody&apos;s doing these yet — tap Pick up to make one yours.</p>
                  <TaskList now={now} tasks={up} ctx={ctx} today={today} reload={reload} />
                </Card>
              )}
              {mineDone.length > 0 && (
                <Card title="Done">
                  <TaskList now={now} tasks={mineDone} ctx={ctx} today={today} reload={reload} />
                </Card>
              )}
            </>
          ) : (
            <Card>
              <div className="mb-3 grid grid-cols-2 gap-2">
                <Select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Who" className="col-span-2 px-2 py-2 text-sm">
                  <option value="any">Everyone</option>
                  <option value="open">Not assigned yet</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.display_name}
                    </option>
                  ))}
                </Select>
                <Select value={status} onChange={(e) => setStatus(e.target.value as Status)} aria-label="Status" className="px-2 py-2 text-sm">
                  <option value="open">To do</option>
                  <option value="done">Done</option>
                  <option value="all">All</option>
                </Select>
                <Select value={due} onChange={(e) => setDue(e.target.value as Due)} aria-label="Due" className="px-2 py-2 text-sm">
                  <option value="any">Any time</option>
                  <option value="overdue">Overdue</option>
                  <option value="today">Today</option>
                  <option value="week">This week</option>
                </Select>
              </div>
              {filtered.length ? <TaskList now={now} tasks={filtered} ctx={ctx} today={today} reload={reload} showWho /> : <Empty>No tasks match.</Empty>}
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {isParent ? (
            <Card title="Add a task">
              <RestrictedNotice rule={ctx.blockedBy("tasks")} what="tasks" />
              <ActionForm
                onSubmit={async (f) => {
                  await addTask(ctx, f);
                  setPeople([]);
                  setFormKey((k) => k + 1);
                  await reload();
                }}
                submitLabel="Add task"
                successMessage="Task added"
              >
                <Field label="Task">
                  <FavInput category="task" name="title" required maxLength={200} placeholder="Empty the dishwasher" />
                </Field>
                <div>
                  <span className="mb-1.5 block text-sm font-semibold">Who</span>
                  <PeoplePicker key={formKey} value={people} onChange={setPeople} name="assignees" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Due">
                    <Input name="due_date" type="date" min={today} />
                  </Field>
                  <Field label="Time (optional)">
                    <Input name="due_time" type="time" />
                  </Field>
                </div>
              </ActionForm>
            </Card>
          ) : (
            <p className="rounded-2xl bg-zinc-50 p-4 text-sm text-muted">Parents add tasks. You can tick yours off, and pick up any task nobody&apos;s doing yet.</p>
          )}
        </div>
      </div>
    </>
  );
}

function TaskList({
  now,
  tasks,
  ctx,
  today,
  reload,
  showWho = false,
}: {
  now: number;
  tasks: (Task & { event?: { title: string } | null })[];
  ctx: FamilyContextValue;
  today: string;
  reload: () => Promise<void>;
  showWho?: boolean;
}) {
  const tz = ctx.family.timezone;
  const memberById = new Map(ctx.members.map((m) => [m.user_id, m]));
  const blocked = Boolean(ctx.blockedBy("tasks"));
  return (
    <ul className="divide-y divide-zinc-100">
      {tasks.map((t) => {
        const people = (t.assignees ?? []).map((id) => memberById.get(id)).filter((m) => m !== undefined);
        const day = dueDay(t, tz);
        const overdue = !t.completed_at && ((t.due_at && new Date(t.due_at).getTime() < now) || (!t.due_at && day && day < today));
        const canTick = ctx.isParent || !(t.assignees ?? []).length || (t.assignees ?? []).includes(ctx.userId);
        return (
          <li key={t.id} className="flex items-center gap-3 py-2.5 text-sm">
            <ActButton
              run={async () => {
                await toggleTask(ctx, t.id, Boolean(t.completed_at));
                await reload();
              }}
              success={t.completed_at ? "Marked not done" : "Done! 🎉"}
              disabled={blocked || !canTick}
              label={t.completed_at ? "Mark not done" : "Mark done"}
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border ${
                t.completed_at ? "border-emerald-600 bg-emerald-600 text-white" : "border-zinc-400 hover:border-brand-500"
              }`}
            >
              {t.completed_at ? "✓" : ""}
            </ActButton>
            <span className="min-w-0 flex-1">
              <span className={`block ${t.completed_at ? "text-zinc-400 line-through" : ""}`}>{t.title}</span>
              {(day || t.event) && (
                <span className={`block text-xs ${overdue ? "font-semibold text-red-600" : "text-zinc-500"}`}>
                  {day ? `Due ${day === today ? "today" : formatDay(day, { weekday: "short" })}${t.due_at ? ` ${formatTime(t.due_at, tz)}` : ""}` : ""}
                  {t.event ? `${day ? " · " : ""}for “${t.event.title}”` : ""}
                </span>
              )}
            </span>
            {people.length ? (
              (showWho || people.length > 1 || people[0]!.user_id !== ctx.userId) && (
                <span className="flex shrink-0 -space-x-1.5">
                  {people.slice(0, 4).map((m) => (
                    <Avatar key={m!.user_id} name={m!.display_name} color={m!.color} src={m!.avatar_url} />
                  ))}
                  {people.length > 4 && <span className="flex h-6 items-center pl-2.5 text-xs text-muted">+{people.length - 4}</span>}
                </span>
              )
            ) : (
              !t.completed_at && (
                <RunButton run={async () => { await pickUpTask(ctx, t.id); await reload(); }} success="It's yours" className="shrink-0 px-3 py-1.5 text-xs" disabled={blocked}>
                  Pick up
                </RunButton>
              )
            )}
            {ctx.isParent && (
              <ActButton
                run={async () => {
                  if (!confirm(`Delete “${t.title}”?`)) return false;
                  await deleteTask(ctx, t.id);
                  await reload();
                }}
                success="Task deleted"
                label="Delete task"
                className="px-1 text-zinc-400 hover:text-red-600"
              >
                ✕
              </ActButton>
            )}
          </li>
        );
      })}
    </ul>
  );
}
