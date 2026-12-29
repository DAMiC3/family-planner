"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ActButton, ActionForm } from "@/components/action-form";
import { FavInput } from "@/components/fav-input";
import { useFamily } from "@/components/family-provider";
import { toast } from "@/components/toast";
import { Card, Field, Input, PageHeader, Select, Skeleton } from "@/components/ui";
import { DUE_WHEN, addTemplate, deleteTemplate, loadTemplates, norm, templatesFor, updateTemplate } from "@/lib/activity-tasks";
import { useFavorites } from "@/lib/favorites";
import { errorMessage } from "@/lib/form";
import type { ActivityTaskTemplate, DueWhen } from "@/lib/supabase/types";

/** Parents: the tasks that make each favourite activity happen. They're sent when the activity is put on the calendar. */
export function ActivityTasksView() {
  const ctx = useFamily();
  const router = useRouter();
  const favorites = useFavorites();
  const [templates, setTemplates] = useState<ActivityTaskTemplate[] | null>(null);
  const [activity, setActivity] = useState("");
  const [custom, setCustom] = useState("");

  const reload = async () => setTemplates(await loadTemplates(ctx));
  useEffect(() => {
    if (!ctx.isParent) {
      router.replace("/tasks");
      return;
    }
    loadTemplates(ctx).then(setTemplates, (e) => toast(errorMessage(e), "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);
  if (!ctx.isParent) return null;

  // Activities to choose from: favourite events and activity ideas, plus any that already have tasks.
  const names = new Map<string, string>();
  for (const f of favorites) if (f.category === "event" || f.category === "activity") names.set(norm(f.value), f.value);
  for (const t of templates ?? []) if (!names.has(norm(t.activity))) names.set(norm(t.activity), t.activity);
  const choices = [...names.values()].sort((a, b) => a.localeCompare(b));
  const mine = activity ? templatesFor(templates ?? [], activity) : [];

  return (
    <>
      <PageHeader title="Tasks that make an activity happen" subtitle="When you create one of these activities, its tasks are ready to check and send." />
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="1. Choose the activity">
          {!templates ? (
            <Skeleton />
          ) : (
            <>
              {choices.length === 0 && (
                <p className="mb-3 text-sm text-muted">No favourite activities yet. Star (☆) an event name when you add one, or type an activity below.</p>
              )}
              <div className="flex flex-wrap gap-2">
                {choices.map((c) => {
                  const n = templatesFor(templates, c).length;
                  const sel = norm(c) === norm(activity);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setActivity(c)}
                      className={`rounded-full border px-3 py-2 text-[15px] ${sel ? "border-ink bg-ink text-white" : "border-line"}`}
                      aria-pressed={sel}
                    >
                      ★ {c}
                      {n > 0 && <span className={`ml-1.5 rounded-full px-1.5 text-xs font-bold ${sel ? "bg-white/20" : "bg-emerald-100 text-emerald-800"}`}>{n}</span>}
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex gap-2">
                <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Or type an activity" maxLength={200} className="min-w-0 flex-1" aria-label="Activity" />
                <button
                  type="button"
                  onClick={() => {
                    if (!custom.trim()) return toast("Type the activity first", "error");
                    setActivity(custom.trim());
                    setCustom("");
                  }}
                  className="shrink-0 rounded-xl border border-line px-4 font-semibold"
                >
                  Choose
                </button>
              </div>
            </>
          )}
        </Card>

        <Card title={activity ? `2. Tasks for “${activity}”` : "2. Its tasks"}>
          {!activity ? (
            <p className="text-sm text-muted">Choose an activity first.</p>
          ) : (
            <>
              {mine.length === 0 && <p className="mb-3 text-sm text-muted">No tasks yet — add the first one below.</p>}
              <ul className="mb-4 flex flex-col gap-3">
                {mine.map((t, i) => (
                  <TemplateCard key={t.id} t={t} n={i + 1} onChanged={reload} />
                ))}
              </ul>
              <ActionForm
                key={activity}
                onSubmit={async (f) => {
                  await addTemplate(ctx, activity, f, mine.length);
                  await reload();
                }}
                submitLabel="Add task"
                successMessage="Task added"
              >
                <Field label="Task">
                  <FavInput category="task" name="title" required maxLength={200} placeholder="Pack the soccer kit" />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Who">
                    <Select name="assigned_to" defaultValue="">
                      <option value="">Assign later (anyone)</option>
                      {ctx.members.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.display_name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Due">
                    <Select name="due_when" defaultValue="before_start">
                      {DUE_WHEN.map((d) => (
                        <option key={d.key} value={d.key}>
                          {d.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              </ActionForm>
            </>
          )}
        </Card>
      </div>
    </>
  );
}

function TemplateCard({ t, n, onChanged }: { t: ActivityTaskTemplate; n: number; onChanged: () => Promise<void> }) {
  const ctx = useFamily();
  const [title, setTitle] = useState(t.title);
  const save = async (patch: Parameters<typeof updateTemplate>[2], msg: string) => {
    try {
      await updateTemplate(ctx, t.id, patch);
      await onChanged();
      toast(msg);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  return (
    <li className="rounded-2xl border border-line/70 p-3 shadow-sm">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800">{n}</span>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() !== t.title && save({ title: title.trim() }, "Task renamed")}
          maxLength={200}
          aria-label="Task"
          className="py-2"
        />
        <ActButton run={async () => { await deleteTemplate(ctx, t.id); await onChanged(); }} success="Task removed" label={`Remove ${t.title}`} className="px-1 text-muted hover:text-red-600">
          ✕
        </ActButton>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Select value={t.assigned_to ?? ""} onChange={(e) => save({ assigned_to: e.target.value || null }, "Saved")} className="py-2" aria-label="Who">
          <option value="">Assign later (anyone)</option>
          {ctx.members.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.display_name}
            </option>
          ))}
        </Select>
        <Select value={t.due_when} onChange={(e) => save({ due_when: e.target.value as DueWhen }, "Saved")} className="py-2" aria-label="Due">
          {DUE_WHEN.map((d) => (
            <option key={d.key} value={d.key}>
              {d.label}
            </option>
          ))}
        </Select>
      </div>
    </li>
  );
}
