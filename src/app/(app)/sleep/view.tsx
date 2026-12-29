"use client";

import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { useEffect, useRef, useState } from "react";
import { ActButton, ActionForm } from "@/components/action-form";
import { useFamily } from "@/components/family-provider";
import { MapsButton } from "@/components/maps-button";
import { SleepAskSheet, SleepNightSheet } from "@/components/sleep-editor";
import { Avatar, Skeleton } from "@/components/ui";
import { addDays, addMonths, formatDay, startOfMonth, startOfWeek, todayInZone } from "@/lib/dates";
import { shortAddress } from "@/lib/geo";
import { esc, personPin, spreadAnchors } from "@/lib/person-pin";
import { addSleepRequest, canEditSleep, deleteSleepRequest, loadSleep, loadSleepRequests, myAskedNights, requestMessageLabel } from "@/lib/sleep";
import type { SleepEntry, SleepRequest } from "@/lib/supabase/types";
import { useFamilyQuery } from "@/lib/use-family-query";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/** Where everyone sleeps: an Apple-style month, then each day's people, places and pins. */
export function SleepView() {
  const ctx = useFamily();
  const { family, members, isParent, userId } = ctx;
  const tz = family.timezone;
  const today = todayInZone(tz);
  const [selected, setSelected] = useState(today);
  const [editing, setEditing] = useState<{ userId: string; date: string; entry?: SleepEntry } | null>(null);
  const [asking, setAsking] = useState<string[] | null>(null);
  const month = startOfMonth(selected);
  const gridStart = startOfWeek(month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const weeks = days.slice(35).every((d) => d.slice(0, 7) !== month.slice(0, 7)) ? days.slice(0, 35) : days;

  const { data, error } = useFamilyQuery((c) => loadSleep(c, gridStart, addDays(gridStart, 41)), [gridStart], ["sleep_entries"]);
  const entries = data ?? [];
  const dayEntries = entries.filter((e) => e.date === selected);
  const heading = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}T12:00:00Z`));
  const { data: requests } = useFamilyQuery((c) => loadSleepRequests(c), [], ["sleep_requests"]);
  const asked = myAskedNights(requests ?? [], userId, today);

  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={() => setSelected(addMonths(selected, -1))} className="tap h-9 w-9 rounded-full text-2xl text-red-500" aria-label="Previous month">
          ‹
        </button>
        <h1 className="min-w-0 flex-1 truncate text-center text-xl font-bold">🛏️ {heading}</h1>
        <button type="button" onClick={() => setSelected(addMonths(selected, 1))} className="tap h-9 w-9 rounded-full text-2xl text-red-500" aria-label="Next month">
          ›
        </button>
      </div>
      {selected !== today && (
        <div className="-mt-1 mb-2 text-center">
          <button type="button" onClick={() => setSelected(today)} className="tap text-sm font-semibold text-red-500">
            Today
          </button>
        </div>
      )}

      {/* Month grid: a coloured dot per person who's filled in that night */}
      <div className="grid grid-cols-7 pb-1 text-center text-[11px] font-semibold text-muted">
        {WEEKDAYS.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 border-t border-line/60">
        {weeks.map((d) => {
          const inMonth = d.slice(0, 7) === month.slice(0, 7);
          const isToday = d === today;
          const isSel = d === selected;
          const who = entries.filter((e) => e.date === d);
          return (
            <button key={d} type="button" onClick={() => setSelected(d)} className="flex h-14 flex-col items-center border-b border-line/40 pt-1" aria-label={d} aria-pressed={isSel}>
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-[15px] ${
                  isSel && isToday ? "bg-red-500 font-bold text-white" : isSel ? "bg-ink font-bold text-white" : isToday ? "font-bold text-red-500" : inMonth ? "text-ink" : "text-zinc-300"
                }`}
              >
                {Number(d.slice(8))}
              </span>
              <span className="mt-1 flex h-1.5 gap-0.5">
                {who.slice(0, 4).map((e) => (
                  <span key={e.user_id} className="h-1.5 w-1.5 rounded-full" style={{ background: members.find((m) => m.user_id === e.user_id)?.color ?? "#999" }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      {asked.length > 0 && (
        <button type="button" onClick={() => setAsking(asked)} className="mt-4 w-full rounded-xl bg-brand-50 px-4 py-3 text-left text-[15px] font-semibold text-brand-700">
          📝 Fill in my sleep info for {formatDay(asked[0], { weekday: "short" })}
          {asked.length > 1 ? ` – ${formatDay(asked[asked.length - 1], { weekday: "short" })}` : ""} ›
        </button>
      )}

      {/* The selected night */}
      <h2 className="mt-5 mb-2 font-semibold">{selected === today ? "Tonight" : formatDay(selected, { weekday: "long" })}</h2>
      {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
      {!data ? (
        <Skeleton />
      ) : (
        <>
          <ul className="divide-y divide-line/60 rounded-2xl border border-line/70">
            {members.map((m) => {
              const e = dayEntries.find((x) => x.user_id === m.user_id);
              const editable = canEditSleep(ctx, m.user_id) && selected >= today;
              return (
                <li key={m.user_id} className="flex items-start gap-3 px-3 py-3">
                  <Avatar name={m.display_name} color={m.color} src={m.avatar_url} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {m.display_name}
                      {m.user_id === userId ? " (you)" : ""}
                    </p>
                    {e ? (
                      <>
                        <p className="text-[15px]">🛏️ {e.place_name}</p>
                        {e.address && e.address !== e.place_name && <p className="truncate text-sm text-muted">{shortAddress(e.address)}</p>}
                        {e.guests?.length > 0 && <p className="text-sm">👥 With: {e.guests.join(", ")}</p>}
                        {e.lat != null && e.lng != null && <MapsButton lat={e.lat} lng={e.lng} className="mt-1.5" />}
                      </>
                    ) : (
                      <p className="text-sm text-muted">Not filled in</p>
                    )}
                  </div>
                  {editable && (
                    <button type="button" onClick={() => setEditing({ userId: m.user_id, date: selected, entry: e })} className="shrink-0 rounded-full border border-line px-3 py-1.5 text-sm font-semibold">
                      {e ? "Edit" : "Add"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <SleepMap entries={dayEntries} />
        </>
      )}

      {isParent && <SleepRequests requests={requests ?? []} />}

      {editing && <SleepNightSheet {...editing} onClose={() => setEditing(null)} />}
      {asking && <SleepAskSheet nights={asking} onClose={() => setAsking(null)} />}
    </div>
  );
}

/** Pins for everyone's sleeping place that night (photo pins, tap for name + place + Google Maps). */
function SleepMap({ entries }: { entries: SleepEntry[] }) {
  const { members } = useFamily();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const [ready, setReady] = useState(false);
  const pinned = entries.filter((e) => e.lat != null && e.lng != null);
  // Only redraw (and re-fit) when the pins really change — not on every re-render — so zooming in sticks.
  const pinsKey = pinned.map((e) => `${e.user_id}:${e.lat},${e.lng}:${e.place_name}:${(e.guests ?? []).join("|")}`).join(";");
  const memberKey = members.map((m) => `${m.user_id}:${m.avatar_url ?? ""}:${m.color}`).join(";");
  const fitKey = useRef("");

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current || map.current) return;
      const m = L.map(el.current, { zoomControl: false }).setView([-26.2, 28.04], 10);
      m.attributionControl.setPrefix(false); // plain credit text: a link would open a website inside the installed app
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
      layer.current = L.layerGroup().addTo(m);
      map.current = m;
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    void import("leaflet").then((L) => {
      layer.current!.clearLayers();
      const pts: [number, number][] = [];
      const anchors = spreadAnchors(pinned.map((e) => ({ e, lat: e.lat!, lng: e.lng! })));
      for (const [{ e }, anchor] of anchors) {
        const m = members.find((x) => x.user_id === e.user_id);
        if (!m) continue;
        const icon = L.divIcon({ html: personPin(m, false), className: "", iconSize: [52, 62], iconAnchor: anchor, popupAnchor: [26 - anchor[0], -56] });
        const url = `https://www.google.com/maps/dir/?api=1&destination=${e.lat},${e.lng}`;
        L.marker([e.lat!, e.lng!], { icon })
          .bindPopup(
            `<strong>${esc(m.display_name)}</strong>${e.guests?.length ? ` <span style="color:#717171">+ ${esc(e.guests.join(", "))}</span>` : ""}<br/>🛏️ ${esc(e.place_name)}${e.address && e.address !== e.place_name ? `<br/><span style="color:#717171">${esc(e.address)}</span>` : ""}<br/><a href="${esc(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;font-weight:600">🧭 Open in Google Maps</a>`,
          )
          .addTo(layer.current!);
        pts.push([e.lat!, e.lng!]);
      }
      const fit = pts.map((p) => p.join(",")).join(";");
      if (fit === fitKey.current) return;
      fitKey.current = fit;
      if (pts.length === 1) map.current!.setView(pts[0], 14);
      else if (pts.length > 1) map.current!.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 14 });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on what's drawn
  }, [ready, pinsKey, memberKey]);

  return (
    <div className="mt-4">
      <div className="isolate z-0 overflow-hidden rounded-2xl border border-line/70">
        <div ref={el} className="h-72 w-full bg-zinc-100" />
      </div>
      {pinned.length === 0 && <p className="mt-2 text-sm text-muted">No pinned places for this night yet.</p>}
    </div>
  );
}

/** Parents: ask for sleep info for certain nights. The message goes out the Wednesday before (or straight away if that's passed). */
function SleepRequests({ requests }: { requests: SleepRequest[] }) {
  const ctx = useFamily();
  const today = todayInZone(ctx.family.timezone);
  const names = (ids: string[] | null) => (!ids ? "Everyone" : ids.map((id) => ctx.members.find((m) => m.user_id === id)?.display_name ?? "Former member").join(", "));
  return (
    <section className="mt-6 rounded-2xl border border-line/70 p-4">
      <h2 className="font-semibold">📨 Request sleep info</h2>
      <p className="mt-1 mb-3 text-sm text-muted">
        Pick the nights and who to ask. The &ldquo;Where are you sleeping?&rdquo; message goes out on the Wednesday before at 09:00, or straight away if the nights start
        before then. No request, no message.
      </p>
      {requests.length > 0 && (
        <ul className="mb-4 divide-y divide-line/60 rounded-xl border border-line/70">
          {requests.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium">
                  {formatDay(r.start_date, { weekday: "short" })}
                  {r.end_date > r.start_date ? ` – ${formatDay(r.end_date, { weekday: "short" })}` : ""}
                </span>
                <span className="block truncate text-sm text-muted">
                  👥 {names(r.user_ids)} · {requestMessageLabel(r, today)}
                </span>
              </span>
              <ActButton run={() => deleteSleepRequest(ctx, r.id)} success="Request removed" label="Remove request" className="px-2 text-muted hover:text-red-600">
                ✕
              </ActButton>
            </li>
          ))}
        </ul>
      )}
      <ActionForm onSubmit={(f) => addSleepRequest(ctx, f)} submitLabel="Request" successMessage="Sleep info requested" resetOnSuccess={false} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            First night
            <input name="start_date" type="date" required min={today} className="rounded-xl border border-line px-3 py-2.5 text-base" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Last night
            <input name="end_date" type="date" min={today} className="rounded-xl border border-line px-3 py-2.5 text-base" />
          </label>
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Who to ask</legend>
          <ul className="divide-y divide-line/60 rounded-xl border border-line/70">
            {ctx.members.map((m) => (
              <li key={m.user_id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-[15px]">
                  <input type="checkbox" name="user_ids" value={m.user_id} defaultChecked className="h-5 w-5 accent-brand-600" />
                  <Avatar name={m.display_name} color={m.color} src={m.avatar_url} />
                  {m.display_name}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      </ActionForm>
    </section>
  );
}
