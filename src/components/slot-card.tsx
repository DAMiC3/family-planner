"use client";

import { ActButton, ActionForm } from "@/components/action-form";
import type { FamilyContextValue } from "@/components/family-provider";
import { FavInput } from "@/components/fav-input";
import { Avatar } from "@/components/ui";
import { formatTime } from "@/lib/dates";
import { addRequest, chooseRequest, deleteEvent, deleteRequest, toggleVote } from "@/lib/planner";
import type { ActivityRequest, ActivityVote, CalendarEvent } from "@/lib/supabase/types";

/** An activity slot: parents set the time, everyone suggests what to do and votes, a parent decides. */
export function SlotCard({
  slot,
  requests,
  votes,
  ctx,
  reload,
}: {
  slot: CalendarEvent;
  requests: ActivityRequest[];
  votes: ActivityVote[];
  ctx: FamilyContextValue;
  reload: () => Promise<void>;
}) {
  const tz = ctx.family.timezone;
  const memberById = new Map(ctx.members.map((m) => [m.user_id, m]));
  const closed =
    Boolean(slot.chosen_request_id) || (slot.requests_close_at !== null && new Date(slot.requests_close_at) < new Date());
  const blocked = ctx.blockedBy("requests");
  const canRequest = !closed && !blocked;
  const chosen = requests.find((r) => r.id === slot.chosen_request_id);
  const sorted = [...requests].sort(
    (a, b) => votes.filter((v) => v.request_id === b.id).length - votes.filter((v) => v.request_id === a.id).length,
  );

  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3">
      <div className="flex items-start gap-2">
        <span aria-hidden>✨</span>
        <div className="flex-1">
          <p className="font-semibold">{slot.title}</p>
          <p className="text-xs text-zinc-500">
            Activity slot · {slot.all_day ? "all day" : formatTime(slot.starts_at, tz)}
            {slot.ends_at && !slot.all_day ? `–${formatTime(slot.ends_at, tz)}` : ""}
            {slot.requests_close_at && !slot.chosen_request_id
              ? ` · requests close ${new Date(slot.requests_close_at).toLocaleString("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit" })}`
              : ""}
          </p>
        </div>
        {ctx.isParent && (
          <ActButton
            run={async () => {
              if (!confirm(`Delete the slot "${slot.title}"?`)) return false;
              await deleteEvent(ctx, slot.id);
              await reload();
            }}
            label="Delete slot"
            success="Slot deleted"
            className="px-1 text-zinc-400 hover:text-red-600"
          >
            ✕
          </ActButton>
        )}
      </div>

      {chosen && (
        <p className="mt-2 rounded-lg bg-emerald-100 px-3 py-2 text-sm font-medium text-emerald-900">
          ✅ Plan: {chosen.title}
        </p>
      )}

      <ul className="mt-3 space-y-1.5">
        {sorted.map((r) => {
          const who = memberById.get(r.requested_by);
          const count = votes.filter((v) => v.request_id === r.id).length;
          const mine = votes.some((v) => v.request_id === r.id && v.user_id === ctx.userId);
          const isChosen = r.id === slot.chosen_request_id;
          return (
            <li key={r.id} className={`flex items-center gap-2 rounded-lg bg-white px-2 py-1.5 text-sm ${isChosen ? "ring-2 ring-emerald-500" : ""}`}>
              {who && <Avatar name={who.display_name} color={who.color} src={who.avatar_url} />}
              <span className="flex-1">{r.title}</span>
              <ActButton
                run={async () => { await toggleVote(ctx, r.id, mine); await reload(); }}
                label={mine ? "Remove my vote" : "Vote for this"}
                success={mine ? "Vote removed" : "Voted 👍"}
                disabled={Boolean(blocked)}
                className={`rounded-full px-2 py-0.5 text-xs ${mine ? "bg-brand-600 text-white" : "bg-zinc-100 text-zinc-600"}`}
              >
                👍 {count}
              </ActButton>
              {ctx.isParent && (
                <ActButton
                  run={async () => { await chooseRequest(ctx, slot.id, isChosen ? null : r.id); await reload(); }}
                  label={isChosen ? "Undo choice" : "Choose this"}
                  success={isChosen ? "Choice undone" : `Chosen: ${r.title}`}
                  className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs text-white hover:bg-emerald-500"
                >
                  {isChosen ? "Undo" : "Choose"}
                </ActButton>
              )}
              {(ctx.isParent || r.requested_by === ctx.userId) && (
                <ActButton
                  run={async () => { await deleteRequest(ctx, r.id); await reload(); }}
                  label="Remove request"
                  success="Request removed"
                  className="px-1 text-zinc-400 hover:text-red-600"
                >
                  ✕
                </ActButton>
              )}
            </li>
          );
        })}
        {requests.length === 0 && <li className="text-sm text-zinc-500">No ideas yet — be the first!</li>}
      </ul>

      {canRequest ? (
        <ActionForm
          onSubmit={async (f) => { await addRequest(ctx, slot.id, f); await reload(); }}
          submitLabel="Request"
          successMessage="Request sent"
          className="mt-3 flex gap-2"
        >
          <FavInput category="activity" name="title" required maxLength={200} placeholder="What should we do?" aria-label="Your request" wrapperClassName="min-w-0 flex-1" />
        </ActionForm>
      ) : (
        !slot.chosen_request_id && (
          <p className="mt-3 text-xs text-zinc-500">{blocked ? "🔒 Requests are paused for you right now." : "Requests are closed."}</p>
        )
      )}
    </div>
  );
}
