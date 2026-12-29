"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ActButton, RunButton } from "@/components/action-form";
import { FavInput } from "@/components/fav-input";
import { useFamily } from "@/components/family-provider";
import { PeoplePicker } from "@/components/people-picker";
import { TimingPicker, describeTiming } from "@/components/timing-picker";
import { toast } from "@/components/toast";
import { Card, Field, Input, PageHeader, Skeleton } from "@/components/ui";
import { addTemplate, deleteTemplate, loadTemplates, norm, templatesFor, updateTemplate, type TemplateDraft } from "@/lib/activity-tasks";
import { useFavorites } from "@/lib/favorites";
import { errorMessage } from "@/lib/form";
import type { ActivityTaskTemplate } from "@/lib/supabase/types";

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
              <NewTemplate activity={activity} position={mine.length} onAdded={reload} />
            </>
          )}
        </Card>
      </div>
    </>
  );
}

/** Add a task card: what, who (several or nobody yet) and when it must be done. */
function NewTemplate({ activity, position, onAdded }: { activity: string; position: number; onAdded: () => Promise<void> }) {
  const ctx = useFamily();
  const [draft, setDraft] = useState<TemplateDraft>({ title: "", assignees: [], anchor: "start", offset: -30 });
  const [v, setV] = useState(0);
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-zinc-50 p-3">
      <Field label="New task">
        <FavInput key={v} category="task" maxLength={200} placeholder="Pack the soccer kit" onValue={(title) => setDraft({ ...draft, title })} aria-label="Task" />
      </Field>
      <div>
        <span className="mb-1 block text-xs font-semibold text-muted">Who</span>
        <PeoplePicker value={draft.assignees} onChange={(assignees) => setDraft({ ...draft, assignees })} emptyLabel="Assign later — anyone can pick it up" />
      </div>
      <TimingPicker anchor={draft.anchor} offset={draft.offset} onChange={(anchor, offset) => setDraft({ ...draft, anchor, offset })} />
      <RunButton
        className="self-start"
        success="Task added"
        run={async () => {
          await addTemplate(ctx, activity, draft, position);
          setDraft({ ...draft, title: "" });
          setV((x) => x + 1);
          await onAdded();
        }}
      >
        Add task
      </RunButton>
    </div>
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
      <p className="mb-2 text-sm text-muted">⏰ {describeTiming(t.anchor, t.offset_minutes)}</p>
      <div className="flex flex-col gap-3">
        <PeoplePicker value={t.assignees ?? []} onChange={(assignees) => save({ assignees }, "Saved")} emptyLabel="Assign later — anyone can pick it up" />
        <TimingPicker anchor={t.anchor} offset={t.offset_minutes} onChange={(anchor, offset_minutes) => save({ anchor, offset_minutes }, "Saved")} />
      </div>
    </li>
  );
}
