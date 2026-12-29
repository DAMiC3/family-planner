"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ActButton, ActionForm } from "@/components/action-form";
import { ALL_CHILDREN, ChildSheet } from "@/components/child-sheet";
import { FavInput } from "@/components/fav-input";
import { PeoplePicker } from "@/components/people-picker";
import { useFamily } from "@/components/family-provider";
import { Avatar, Card, Empty, Field, Input, PageHeader, Skeleton } from "@/components/ui";
import { formatDay, todayInZone } from "@/lib/dates";
import { check } from "@/lib/form";
import { addTask, toggleTask } from "@/lib/planner";
import { useFamilyQuery } from "@/lib/use-family-query";

/** Parents' hub: what needs attention, chores per child, and family settings. */
export function ManageView() {
  const ctx = useFamily();
  const { family, members, isParent } = ctx;
  const router = useRouter();
  const [child, setChild] = useState<string | null>(null);
  const [chorePeople, setChorePeople] = useState<string[]>([]);
  const [choreKey, setChoreKey] = useState(0);
  const today = todayInZone(family.timezone);

  useEffect(() => {
    if (!isParent) router.replace("/tasks");
  }, [isParent, router]);

  const { data, error, reload } = useFamilyQuery(
    async ({ supabase }) => {
      const [pending, tasks] = await Promise.all([
        supabase.from("events").select("id", { count: "exact", head: true }).eq("family_id", family.id).eq("status", "pending"),
        supabase.from("tasks").select("*").eq("family_id", family.id).order("due_date", { ascending: true, nullsFirst: false }).limit(300),
      ]);
      check(pending.error);
      check(tasks.error);
      return { pending: pending.count ?? 0, tasks: tasks.data! };
    },
    [],
    ["events", "tasks"],
  );

  if (!isParent) return null;
  const kids = members.filter((m) => m.role !== "parent");

  return (
    <>
      <PageHeader title="Manage" subtitle={family.name} />
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Needs your attention">
          {!data ? (
            <Skeleton />
          ) : data.pending === 0 ? (
            <Empty>All sorted 👌</Empty>
          ) : (
            <ul className="space-y-2">
              {data.pending > 0 && (
                <li>
                  <Link href="/calendar" className="flex items-center justify-between rounded-xl bg-amber-50 p-3 font-medium">
                    ⏳ {data.pending} {data.pending === 1 ? "event waits" : "events wait"} for your approval <span>›</span>
                  </Link>
                </li>
              )}
            </ul>
          )}
        </Card>

        <Card title="Children">
          <ul className="divide-y divide-line/60">
            <li>
              <button type="button" onClick={() => setChild(ALL_CHILDREN)} className="flex w-full items-center gap-3 py-3 text-left">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">∗</span>
                <span className="flex-1 font-semibold">All children</span>
                <span className="text-sm text-muted">{members.filter((m) => m.role === "child").length}</span>
                <span className="text-muted">›</span>
              </button>
            </li>
            {members
              .filter((m) => m.role !== "parent")
              .map((m) => (
                <li key={m.user_id}>
                  <button type="button" onClick={() => setChild(m.user_id)} className="flex w-full items-center gap-3 py-3 text-left">
                    <Avatar name={m.display_name} color={m.color} src={m.avatar_url} />
                    <span className="flex-1 font-medium">{m.display_name}</span>
                    {m.role === "other" && <span className="text-xs text-muted">other</span>}
                    <span className="text-muted">›</span>
                  </button>
                </li>
              ))}
          </ul>
          {members.every((m) => m.role === "parent") && (
            <p className="pt-2 text-sm text-muted">No children yet — invite them from Family, roles &amp; invites.</p>
          )}
        </Card>

        <Card title="Family settings">
          <ul className="divide-y divide-line/60">
            {[
              { href: "/family", icon: "👨‍👩‍👧", label: "Family, roles & invites" },
              { href: "/rules", icon: "🔒", label: "House rules" },
              { href: "/history", icon: "🕘", label: "History" },
              { href: "/places", icon: "📍", label: "My places" },
              { href: "/favourites", icon: "⭐", label: "Favourites" },
              { href: "/activity-tasks", icon: "✅", label: "Tasks that make an activity happen" },
            ].map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="flex items-center gap-3 py-3 text-[15px]">
                  <span aria-hidden>{l.icon}</span>
                  <span className="flex-1">{l.label}</span>
                  <span className="text-muted">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Chores">
          {!data ? (
            <Skeleton />
          ) : kids.length === 0 ? (
            <Empty>Invite your children (Family, roles & invites) to give them chores.</Empty>
          ) : (
            <ul className="space-y-5">
              {kids.map((k) => {
                const mine = data.tasks.filter((t) => (t.assignees ?? []).includes(k.user_id));
                const open = mine.filter((t) => !t.completed_at);
                return (
                  <li key={k.user_id}>
                    <p className="mb-1 flex items-center gap-2 font-semibold">
                      <Avatar name={k.display_name} color={k.color} src={k.avatar_url} />
                      <span className="flex-1">{k.display_name}</span>
                    </p>
                    {open.length === 0 ? (
                      <p className="pl-8 text-sm text-muted">No open chores</p>
                    ) : (
                      <ul className="space-y-1 pl-8">
                        {open.map((t) => (
                          <li key={t.id} className="flex items-center gap-2 text-[15px]">
                            <ActButton
                              run={async () => {
                                await toggleTask(ctx, t.id, false);
                                await reload();
                              }}
                              label="Mark done"
                              success="Chore done"
                              className="h-5 w-5 shrink-0 rounded border border-zinc-400"
                            >
                              {""}
                            </ActButton>
                            <span className={`flex-1 ${t.due_date && t.due_date < today ? "text-red-600" : ""}`}>{t.title}</span>
                            {t.due_date && <span className="text-xs text-muted">{t.due_date === today ? "Today" : formatDay(t.due_date)}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Give a chore">
          <ActionForm
            onSubmit={async (f) => {
              await addTask(ctx, f);
              setChorePeople([]);
              setChoreKey((k) => k + 1);
              await reload();
            }}
            submitLabel="Add chore"
            successMessage="Chore added"
          >
            <Field label="Chore">
              <FavInput category="task" name="title" required maxLength={200} placeholder="Feed the dog" />
            </Field>
            <div>
              <span className="mb-1.5 block text-sm font-semibold">For</span>
              <PeoplePicker key={choreKey} value={chorePeople} onChange={setChorePeople} name="assignees" />
            </div>
            <Field label="Due">
              <Input name="due_date" type="date" defaultValue={today} min={today} />
            </Field>
          </ActionForm>
        </Card>
      </div>
      <ChildSheet target={child} onClose={() => setChild(null)} />
    </>
  );
}
