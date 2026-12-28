"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/action-form";
import { useFamily } from "@/components/family-provider";
import { FavInput } from "@/components/fav-input";
import { LocationPicker } from "@/components/location-picker";
import { toast } from "@/components/toast";
import { Avatar, Field, Input, Select } from "@/components/ui";
import { dateInZone, formatDay, formatTime, todayInZone } from "@/lib/dates";
import { errorMessage } from "@/lib/form";
import { shortAddress, type Place } from "@/lib/geo";
import {
  addEvent,
  canDeleteEvent,
  canEditEvent,
  deleteEvent,
  respondToInvite,
  setEventStatus,
  updateEvent,
} from "@/lib/planner";
import { MapsButton } from "@/components/maps-button";
import type { CalendarEvent, EventInvite } from "@/lib/supabase/types";

/** The current time "HH:MM" in the family's timezone (earliest start time for today). */
function nowHHMM(tz: string) {
  return formatTime(new Date().toISOString(), tz);
}

/** Collapsible section for the less common options. */
function More({ icon, title, children, open }: { icon: string; title: string; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group border-b border-line/70 py-1 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center gap-3 py-3 font-medium">
        <span aria-hidden>{icon}</span>
        <span className="flex-1">{title}</span>
        <span className="text-muted transition group-open:rotate-180" aria-hidden>
          ⌄
        </span>
      </summary>
      <div className="flex flex-col gap-3 pb-4">{children}</div>
    </details>
  );
}

function placeOf(e: CalendarEvent): Place | null {
  if (e.lat == null || e.lng == null) return null;
  const [name, ...rest] = (e.location ?? "").split(" — ");
  return { name: name || "Location", address: rest.join(" — ") || e.location || name, lat: e.lat, lng: e.lng };
}

export function StatusBadge({ event }: { event: CalendarEvent }) {
  if (event.status === "pending")
    return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">⏳ WAITING FOR APPROVAL</span>;
  if (event.status === "declined")
    return <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-[11px] font-bold text-zinc-700">DECLINED</span>;
  return null;
}

type Props = {
  open: boolean;
  onClose: () => void;
  /** Present when editing / viewing an existing event. */
  event?: CalendarEvent | null;
  invites?: EventInvite[];
  /** Start a new event at this spot (e.g. a pin dropped on the map). */
  initialPlace?: Place | null;
};

/** Bottom sheet: add an event (from the + button) or open one to edit, approve, or answer an invite. */
export function EventSheet({ open, onClose, event, invites = [], initialPlace = null }: Props) {
  const ctx = useFamily();
  const tz = ctx.family.timezone;
  const today = todayInZone(tz);
  const [place, setPlace] = useState<Place | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSlot, setIsSlot] = useState(false);
  const [mode, setMode] = useState<"view" | "edit">("edit");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [flash, setFlash] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [startTime, setStartTime] = useState("");
  const blocked = ctx.blockedBy("events");
  const eventInvites = event ? invites.filter((i) => i.event_id === event.id) : [];
  const myInvite = eventInvites.find((i) => i.user_id === ctx.userId);
  const editable = event ? canEditEvent(ctx, event, invites) && !blocked : true;
  const owner = event ? ctx.members.find((m) => m.user_id === event.created_by) : ctx.me;

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form each time the sheet opens
    setPlace(event ? placeOf(event) : initialPlace);
    setIsSlot(event?.kind === "slot");
    setMode(event ? "view" : "edit");
    setVisibility(event?.visibility ?? "public");
    setDate(event ? dateInZone(new Date(event.starts_at), tz) : today);
    setStartTime(event && !event.all_day ? formatTime(event.starts_at, tz) : "");
    setError(null);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, event, initialPlace, today, tz]);

  if (!open) return null;

  async function run(fn: () => Promise<void>, done: string, close = true) {
    setPending(true);
    setError(null);
    try {
      await fn();
      toast(done);
      if (close) onClose();
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      setFlash(msg.length > 28 ? "Didn't save" : msg);
      setTimeout(() => setFlash(null), 1800);
      toast(msg, "error");
    } finally {
      setPending(false);
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const what = String(form.get("title") ?? "").trim() || "Event";
    await run(() => (event ? updateEvent(ctx, event, invites, form, place) : addEvent(ctx, form, place)), event ? `“${what}” saved` : `“${what}” added to the calendar`);
  }

  const addBlocked = !event && !ctx.isParent && ctx.me.event_permission === "blocked";
  const needsApproval = !ctx.isParent && ctx.me.event_permission === "approval";
  const title = !event ? "Add to calendar" : mode === "edit" ? "Edit event" : event.kind === "slot" ? "Activity slot" : "Event";
  const creatorId = event?.created_by ?? ctx.userId;
  const canChangeSharing = !event || ctx.isParent || event.created_by === ctx.userId;
  const canChangeVisibility = !event || event.created_by === ctx.userId;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
          <button type="button" onClick={onClose} className="text-ink" aria-label="Close">
            ✕
          </button>
          <h2 className="text-base font-semibold">{title}</h2>
          <span className="w-4" />
        </div>

        {!event && (blocked || addBlocked) ? (
          <p className="p-6 text-[15px]">
            🔒 {addBlocked ? "A parent has turned off adding events for you." : "A parent has paused adding to the calendar for you right now."}
            {blocked?.note ? ` “${blocked.note}”` : ""}
          </p>
        ) : event && mode === "view" ? (
          <>
            <EventSummary event={event} invites={eventInvites} />
            <div className="flex flex-wrap gap-2 border-t border-line/70 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {ctx.isParent && event.status !== "approved" && (
                <>
                  <Button className="flex-1" disabled={pending} onClick={() => run(() => setEventStatus(ctx, event.id, "approved"), "Approved")}>
                    Approve
                  </Button>
                  {event.status === "pending" && (
                    <Button variant="ghost" disabled={pending} onClick={() => run(() => setEventStatus(ctx, event.id, "declined"), "Not approved")}>
                      Don&apos;t approve
                    </Button>
                  )}
                </>
              )}
              {editable && (
                <Button variant={ctx.isParent && event.status !== "approved" ? "ghost" : "primary"} className="flex-1" onClick={() => setMode("edit")}>
                  Edit
                </Button>
              )}
              {myInvite?.status === "accepted" && (
                <Button
                  variant="danger"
                  className={editable ? "" : "flex-1"}
                  disabled={pending}
                  onClick={() => {
                    if (confirm(`Decline "${event.title}"?`)) void run(() => respondToInvite(ctx, event.id, "declined"), "You declined");
                  }}
                >
                  Decline
                </Button>
              )}
              {myInvite?.status === "declined" && (
                <Button variant="ghost" className="flex-1" disabled={pending} onClick={() => run(() => respondToInvite(ctx, event.id, "accepted"), "You're going")}>
                  I&apos;m going after all
                </Button>
              )}
              {!editable && !myInvite && !(ctx.isParent && event.status !== "approved") && (
                <Button variant="ghost" className="flex-1" onClick={onClose}>
                  Close
                </Button>
              )}
            </div>
          </>
        ) : (
          <form key={event?.id ?? "new"} onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 overflow-y-auto px-5 pt-4">
              <div className="flex flex-col gap-4">
                {needsApproval && !event && (
                  <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">A parent will approve this before everyone sees it.</p>
                )}
                <Field label="What">
                  <FavInput category="event" name="title" required maxLength={200} placeholder="Soccer practice" defaultValue={event?.title} autoFocus={!event} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Date">
                    <Input name="date" type="date" required value={date} min={event && date < today ? undefined : today} onChange={(e) => setDate(e.target.value)} />
                  </Field>
                  <Field label="Time">
                    <Input
                      name="start_time"
                      type="time"
                      value={startTime}
                      min={date === today && !event ? nowHHMM(tz) : undefined}
                      onChange={(e) => setStartTime(e.target.value)}
                    />
                  </Field>
                </div>
                <LocationPicker value={place} onChange={setPlace} />

                {!isSlot && canChangeVisibility && (
                  <div>
                    <input type="hidden" name="visibility" value={visibility} />
                    <div className="grid grid-cols-2 rounded-xl bg-zinc-100 p-1 text-sm font-semibold">
                      {(["public", "private"] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setVisibility(v)}
                          className={`rounded-lg py-2 ${visibility === v ? "bg-white shadow" : "text-muted"}`}
                        >
                          {v === "public" ? "🌍 Public" : "🔒 Private"}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1.5 text-xs text-muted">
                      {visibility === "public" ? "Everyone in the family can see it." : "Only the people ticked below can see it."}
                    </p>
                  </div>
                )}

                {!isSlot && (
                  <div className="going">
                    <div className="mb-1 flex items-center justify-between">
                      <p className="text-sm font-semibold">Who&apos;s going</p>
                      <button
                        type="button"
                        className="text-sm font-semibold text-brand-600"
                        onClick={(e) => {
                          const boxes = e.currentTarget.closest("div.going")?.querySelectorAll<HTMLInputElement>("input[type=checkbox]") ?? [];
                          const all = [...boxes].every((b) => b.checked);
                          boxes.forEach((b) => (b.checked = !all));
                        }}
                      >
                        Tick everyone
                      </button>
                    </div>
                    <ul className="divide-y divide-line/60 rounded-xl border border-line/70">
                      {ctx.members.map((m) => {
                        const isCreator = m.user_id === creatorId;
                        const inv = eventInvites.find((i) => i.user_id === m.user_id);
                        const checked = isCreator ? (event ? event.owner_going !== false : true) : Boolean(inv) || event?.assigned_to === m.user_id;
                        return (
                          <li key={m.user_id}>
                            <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-[15px]">
                              <input
                                type="checkbox"
                                name={isCreator ? "owner_going" : "invitees"}
                                value={isCreator ? "on" : m.user_id}
                                defaultChecked={checked}
                                className="h-5 w-5 shrink-0 accent-brand-600"
                              />
                              <Avatar name={m.display_name} color={m.color} src={m.avatar_url} />
                              <span className="flex-1">
                                {m.display_name}
                                {m.user_id === ctx.userId ? " (you)" : ""}
                              </span>
                              {inv?.status === "declined" && <span className="text-xs text-muted">declined</span>}
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="mt-1.5 text-xs text-muted">Untick yourself to make it just for other people.</p>
                    {canChangeSharing && (
                      <Select
                        name="invitees_can_edit"
                        defaultValue={event && !event.invitees_can_edit ? "false" : "true"}
                        aria-label="What invitees can do"
                        className="mt-2"
                      >
                        <option value="true">Invited people can change it too</option>
                        <option value="false">Invited people can only see it</option>
                      </Select>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-4 border-t border-line/70">
                <More icon="⏰" title="End time / all day">
                  <Field label="Ends">
                    <Input name="end_time" type="time" min={startTime || undefined} defaultValue={event?.ends_at ? formatTime(event.ends_at, tz) : undefined} />
                  </Field>
                  <label className="flex items-center gap-2 text-[15px]">
                    <input type="checkbox" name="all_day" defaultChecked={event?.all_day && !!event} className="h-5 w-5 accent-brand-600" /> All day
                  </label>
                </More>
                <More icon="📝" title="Notes">
                  <textarea
                    name="description"
                    maxLength={2000}
                    rows={3}
                    defaultValue={event?.description ?? ""}
                    className="w-full rounded-xl border border-line px-3.5 py-3 focus:border-ink focus:outline-none"
                    placeholder="Bring shin guards"
                  />
                </More>
                {ctx.isParent && !event && (
                  <More icon="✨" title="Make it an activity slot">
                    <label className="flex items-center gap-2 text-[15px]">
                      <input
                        type="checkbox"
                        name="kind"
                        value="slot"
                        checked={isSlot}
                        onChange={(e) => setIsSlot(e.target.checked)}
                        className="h-5 w-5 accent-brand-600"
                      />
                      Let everyone request what to do
                    </label>
                    {isSlot && (
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Requests close">
                          <Input name="close_date" type="date" min={today} max={date} />
                        </Field>
                        <Field label="at">
                          <Input name="close_time" type="time" />
                        </Field>
                      </div>
                    )}
                  </More>
                )}
                {event && (
                  <p className="py-3 text-sm text-muted">
                    Added by {owner?.display_name ?? "a former member"}
                    {needsApproval && event.status === "approved" ? " · changes need a parent's approval again" : ""}
                  </p>
                )}
              </div>
            </div>

            <div className="flex gap-2 border-t border-line/70 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {event && canDeleteEvent(ctx, event) && (
                <Button
                  variant="danger"
                  disabled={pending}
                  onClick={() => {
                    if (confirm(`Delete "${event.title}"?`)) void run(() => deleteEvent(ctx, event.id), `“${event.title}” deleted`);
                  }}
                >
                  Delete
                </Button>
              )}
              {event && (
                <Button variant="ghost" disabled={pending} onClick={() => setMode("view")}>
                  Cancel
                </Button>
              )}
              <Button type="submit" disabled={pending} className="flex-1" flash={flash ? { kind: "error", text: flash } : null}>
                {pending ? "Saving…" : "Save"}
              </Button>
            </div>
          </form>
        )}
        {error && (
          <p role="alert" className="px-5 pb-4 text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

/** The event's details (shown first when you tap an event). */
function EventSummary({ event, invites }: { event: CalendarEvent; invites: EventInvite[] }) {
  const ctx = useFamily();
  const tz = ctx.family.timezone;
  const name = (id: string | null) => ctx.members.find((m) => m.user_id === id)?.display_name;
  const going = invites.filter((i) => i.status !== "declined");
  const declined = invites.filter((i) => i.status === "declined");
  return (
    <div className="flex flex-col gap-3 overflow-y-auto px-5 py-5 text-[15px]">
      <div>
        <h3 className="text-2xl font-bold leading-tight">{event.title}</h3>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <StatusBadge event={event} />
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-bold text-zinc-700">
            {event.visibility === "private" ? "🔒 PRIVATE" : "🌍 PUBLIC"}
          </span>
        </div>
      </div>
      <p>
        🗓️ {formatDay(dateInZone(new Date(event.starts_at), tz), { weekday: "long" })}
        {event.all_day ? " · all day" : ` · ${formatTime(event.starts_at, tz)}${event.ends_at ? `–${formatTime(event.ends_at, tz)}` : ""}`}
      </p>
      {event.location && <p>📍 {shortAddress(event.location)}</p>}
      {event.assigned_to && <p>👤 For {name(event.assigned_to) ?? "a former member"}</p>}
      {going.length > 0 && <p>👥 Going: {going.map((i) => name(i.user_id) ?? "?").join(", ")}{!event.invitees_can_edit && " · they can only view"}</p>}
      {declined.length > 0 && <p className="text-muted">🙅 Declined: {declined.map((i) => name(i.user_id) ?? "?").join(", ")}</p>}
      {event.lat != null && <MapsButton lat={event.lat} lng={event.lng!} />}
      {event.description && <p className="whitespace-pre-wrap text-muted">📝 {event.description}</p>}
      <p className="text-sm text-muted">Added by {name(event.created_by) ?? "a former member"}</p>
    </div>
  );
}
