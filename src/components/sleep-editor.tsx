"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/action-form";
import { FavInput } from "@/components/fav-input";
import { useFamily } from "@/components/family-provider";
import { LocationPicker } from "@/components/location-picker";
import { toast } from "@/components/toast";
import { channelName } from "@/lib/supabase/client";
import { formatDay, todayInZone } from "@/lib/dates";
import { errorMessage } from "@/lib/form";
import type { Place } from "@/lib/geo";
import { deleteSleep, lastEntryBefore, loadSleep, loadSleepRequests, myAskedNights, placeOfEntry, saveSleep } from "@/lib/sleep";
import type { SleepEntry } from "@/lib/supabase/types";

type Night = { name: string; place: Place | null; guests: string[]; saved: boolean; v: number };

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
          <button type="button" onClick={onClose} aria-label="Close">
            ✕
          </button>
          <h2 className="text-base font-semibold">{title}</h2>
          <span className="w-4" />
        </div>
        {children}
      </div>
    </div>
  );
}

/** Place name (with favourites) + where it is (saved places, search or a dropped pin). */
function NightFields({ night, onChange }: { night: Night; onChange: (n: Night) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">Sleeping at</span>
        <FavInput
          key={night.v}
          category="sleep"
          defaultValue={night.name}
          maxLength={100}
          placeholder="Home, Grandma's, Sam's house…"
          onValue={(name) => onChange({ ...night, name, saved: false })}
          aria-label="Where you're sleeping"
        />
      </label>
      <GuestsField guests={night.guests} onChange={(guests) => onChange({ ...night, guests, saved: false })} />
      <LocationPicker
        value={night.place}
        onChange={(place) =>
          // Picking a place fills in the name when it's still empty.
          onChange({ ...night, place, saved: false, ...(place && !night.name.trim() ? { name: place.name, v: night.v + 1 } : {}) })
        }
      />
    </div>
  );
}

const fromEntry = (e: SleepEntry | undefined, v = 0): Night =>
  e ? { name: e.place_name, place: placeOfEntry(e), guests: e.guests ?? [], saved: true, v } : { name: "", place: null, guests: [], saved: false, v };

/** People from outside the family sleeping over with this person (with favourites). */
function GuestsField({ guests, onChange }: { guests: string[]; onChange: (g: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const [v, setV] = useState(0);
  const add = () => {
    const name = draft.trim();
    if (!name) return toast("Type the guest's name first", "error");
    if (guests.some((g) => g.toLowerCase() === name.toLowerCase())) return toast(`${name} is already added`, "error");
    if (guests.length >= 20) return toast("At most 20 guests", "error");
    onChange([...guests, name.slice(0, 60)]);
    setDraft("");
    setV((x) => x + 1);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">Guests (not in the family)</span>
      {guests.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {guests.map((g) => (
            <li key={g} className="flex items-center gap-1 rounded-full bg-zinc-100 py-1 pr-1 pl-3 text-[15px]">
              {g}
              <button type="button" onClick={() => onChange(guests.filter((x) => x !== g))} className="flex h-7 w-7 items-center justify-center rounded-full text-muted" aria-label={`Remove ${g}`}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <FavInput
          key={v}
          category="guest"
          placeholder="Friend's name"
          maxLength={60}
          wrapperClassName="min-w-0 flex-1"
          onValue={setDraft}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          aria-label="Guest's name"
        />
        <button type="button" onClick={add} className="shrink-0 rounded-xl border border-line px-4 font-semibold">
          Add
        </button>
      </div>
    </div>
  );
}

/** Fill in (or change) one person's night. */
export function SleepNightSheet({
  userId,
  date,
  entry,
  onClose,
}: {
  userId: string;
  date: string;
  entry?: SleepEntry;
  onClose: () => void;
}) {
  const ctx = useFamily();
  const who = ctx.members.find((m) => m.user_id === userId);
  const [night, setNight] = useState<Night>(fromEntry(entry));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<void>, done: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      toast(done);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function useLastEntry() {
    try {
      const prev = await lastEntryBefore(ctx, userId, date);
      if (!prev) return toast("Nothing filled in before this night yet", "error");
      setNight((n) => ({ ...fromEntry(prev, n.v + 1), saved: false }));
      toast(`Copied from ${formatDay(prev.date, { weekday: "short" })}`);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }


  const title = `${userId === ctx.userId ? "Your" : `${who?.display_name ?? "Their"}'s`} night · ${formatDay(date, { weekday: "short" })}`;
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <button type="button" onClick={useLastEntry} className="mb-4 rounded-full border border-line px-4 py-2 text-sm font-semibold">
          ↺ Use last entry
        </button>
        <NightFields night={night} onChange={setNight} />
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      </div>
      <div className="flex gap-2 border-t border-line/70 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {entry && (
          <Button variant="danger" disabled={busy} onClick={() => run(() => deleteSleep(ctx, userId, date), "Night removed")}>
            Remove
          </Button>
        )}
        <Button className="flex-1" disabled={busy} onClick={() => run(() => saveSleep(ctx, userId, date, night.name, night.place, night.guests), "Sleep info saved")}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </Sheet>
  );
}

/** "Where are you sleeping?" — every night that's being asked about, with Use last entry. */
export function SleepAskSheet({ nights, onClose, onDone }: { nights: string[]; onClose: () => void; onDone?: () => void }) {
  const ctx = useFamily();
  const [state, setState] = useState<Record<string, Night>>({});
  const [openNight, setOpenNight] = useState<string | null>(nights[0] ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!nights.length) return;
    loadSleep(ctx, nights[0], nights[nights.length - 1], ctx.userId)
      .then((rows) => {
        const byDate = new Map(rows.map((r) => [r.date, r]));
        setState(Object.fromEntries(nights.map((d) => [d, fromEntry(byDate.get(d))])));
        setOpenNight(nights.find((d) => !byDate.has(d)) ?? null);
      })
      .catch((e) => setError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per set of nights
  }, [nights.join(",")]);

  /** Each empty night gets the night before it (the first one: your last entry before these nights). */
  async function useLastEntry() {
    try {
      const before = await lastEntryBefore(ctx, ctx.userId, nights[0]);
      let prev: Night | null = before ? fromEntry(before) : null;
      const next = { ...state };
      let filled = 0;
      for (const d of nights) {
        const cur = next[d];
        if (cur && (cur.saved || cur.name.trim())) {
          prev = cur;
          continue;
        }
        if (prev && (prev.name.trim() || prev.place)) {
          next[d] = { ...prev, saved: false, v: (cur?.v ?? 0) + 1 };
          filled++;
        }
      }
      setState(next);
      if (filled) toast("Filled in from your last entry — check and save");
      else if (!prev) toast("Nothing filled in before these nights yet", "error");
      else toast("Every night is already filled in");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }

  async function saveAll() {
    setBusy(true);
    setError(null);
    try {
      const todo = nights.filter((d) => state[d] && !state[d].saved && (state[d].name.trim() || state[d].place));
      for (const d of todo) await saveSleep(ctx, ctx.userId, d, state[d].name, state[d].place, state[d].guests);
      setState((s) => Object.fromEntries(Object.entries(s).map(([d, n]) => [d, todo.includes(d) ? { ...n, saved: true } : n])));
      const missing = nights.filter((d) => !state[d]?.saved && !todo.includes(d));
      toast(todo.length ? `Saved ${todo.length} ${todo.length === 1 ? "night" : "nights"}` : "Nothing new to save");
      if (!missing.length) {
        onDone?.();
        onClose();
      } else setOpenNight(missing[0]);
    } catch (e) {
      setError(errorMessage(e));
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const loaded = Object.keys(state).length > 0;
  return (
    <Sheet title="Where are you sleeping? 🛏️" onClose={onClose}>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <p className="mb-3 text-[15px] text-muted">
          A parent asked for your sleep info for {formatDay(nights[0], { weekday: "short" })}
          {nights.length > 1 ? ` – ${formatDay(nights[nights.length - 1], { weekday: "short" })}` : ""}.
        </p>
        <button type="button" onClick={useLastEntry} className="mb-4 rounded-full border border-line px-4 py-2 text-sm font-semibold">
          ↺ Use last entry for all
        </button>
        {!loaded ? (
          <p className="text-muted">Loading…</p>
        ) : (
          <ul className="divide-y divide-line/60 rounded-2xl border border-line/70">
            {nights.map((d) => {
              const n = state[d];
              const isOpen = openNight === d;
              return (
                <li key={d}>
                  <button type="button" onClick={() => setOpenNight(isOpen ? null : d)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                    <span className="w-24 shrink-0 font-semibold">{formatDay(d, { weekday: "short" })}</span>
                    <span className={`min-w-0 flex-1 truncate ${n?.name ? "" : "text-muted"}`}>{n?.name || "Not filled in"}</span>
                    {n?.saved ? <span className="text-emerald-600" aria-label="Saved">✓</span> : <span className="text-muted">{isOpen ? "⌃" : "⌄"}</span>}
                  </button>
                  {isOpen && n && (
                    <div className="px-4 pb-4">
                      <NightFields night={n} onChange={(nn) => setState((s) => ({ ...s, [d]: nn }))} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      </div>
      <div className="flex gap-2 border-t border-line/70 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button variant="ghost" onClick={onClose}>
          Later
        </Button>
        <Button className="flex-1" disabled={busy || !loaded} onClick={saveAll}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </Sheet>
  );
}

/** Pops up once per visit when a parent asked for sleep info and you haven't filled it all in. */
export function SleepAskPrompt() {
  const ctx = useFamily();
  const [nights, setNights] = useState<string[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const requests = await loadSleepRequests(ctx).catch(() => null);
      if (!requests || cancelled) return;
      const asked = myAskedNights(requests, ctx.userId, todayInZone(ctx.family.timezone));
      if (!asked.length) return;
      try {
        if (sessionStorage.getItem(`fp.sleepask.${asked.join(",")}`)) return;
      } catch {
        /* private mode */
      }
      const mine = await loadSleep(ctx, asked[0], asked[asked.length - 1], ctx.userId).catch(() => null);
      if (!mine || cancelled) return;
      const have = new Set(mine.map((m) => m.date));
      if (asked.some((d) => !have.has(d))) setNights((cur) => cur ?? asked);
    };
    void check();
    // Home-screen apps are resumed, not reloaded: check again whenever the app comes back to the front
    // and whenever a parent adds a request.
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    const channel = ctx.supabase
      .channel(channelName(`sleep-requests-${ctx.family.id}`))
      .on("postgres_changes", { event: "*", schema: "family_planner", table: "sleep_requests", filter: `family_id=eq.${ctx.family.id}` }, () => void check())
      .subscribe();
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void ctx.supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per family / person
  }, [ctx.family.id, ctx.userId]);

  if (!nights) return null;
  const close = () => {
    try {
      sessionStorage.setItem(`fp.sleepask.${nights.join(",")}`, "1");
    } catch {
      /* private mode */
    }
    setNights(null);
  };
  return <SleepAskSheet nights={nights} onClose={close} />;
}
