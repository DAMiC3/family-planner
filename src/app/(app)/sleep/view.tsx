"use client";

import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { useEffect, useRef, useState } from "react";
import { useFamily } from "@/components/family-provider";
import { MapsButton } from "@/components/maps-button";
import { SleepAskSheet, SleepNightSheet } from "@/components/sleep-editor";
import { toast } from "@/components/toast";
import { Avatar, Skeleton } from "@/components/ui";
import { addDays, addMonths, formatDay, startOfMonth, startOfWeek, todayInZone } from "@/lib/dates";
import { errorMessage } from "@/lib/form";
import { shortAddress } from "@/lib/geo";
import { esc, personPin } from "@/lib/person-pin";
import { SLEEP_PERIODS, askedNights, canEditSleep, loadSleep, setSleepAsk, type SleepPeriod } from "@/lib/sleep";
import type { SleepEntry } from "@/lib/supabase/types";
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
  const asked = askedNights(family);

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

      {isParent && <WeeklyAskSetting />}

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

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current || map.current) return;
      const m = L.map(el.current, { zoomControl: false }).setView([-26.2, 28.04], 10);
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
      for (const e of pinned) {
        const m = members.find((x) => x.user_id === e.user_id);
        if (!m) continue;
        const icon = L.divIcon({ html: personPin(m, false), className: "", iconSize: [52, 62], iconAnchor: [26, 60], popupAnchor: [0, -56] });
        const url = `https://www.google.com/maps/dir/?api=1&destination=${e.lat},${e.lng}`;
        L.marker([e.lat!, e.lng!], { icon })
          .bindPopup(
            `<strong>${esc(m.display_name)}</strong><br/>🛏️ ${esc(e.place_name)}${e.address && e.address !== e.place_name ? `<br/><span style="color:#717171">${esc(e.address)}</span>` : ""}<br/><a href="${esc(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;font-weight:600">🧭 Open in Google Maps</a>`,
          )
          .addTo(layer.current!);
        pts.push([e.lat!, e.lng!]);
      }
      if (pts.length === 1) map.current!.setView(pts[0], 14);
      else if (pts.length > 1) map.current!.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 14 });
    });
  }, [ready, pinned, members]);

  return (
    <div className="mt-4">
      <div className="isolate z-0 overflow-hidden rounded-2xl border border-line/70">
        <div ref={el} className="h-72 w-full bg-zinc-100" />
      </div>
      {pinned.length === 0 && <p className="mt-2 text-sm text-muted">No pinned places for this night yet.</p>}
    </div>
  );
}

/** Parents: ask everyone every Wednesday where they're sleeping. */
function WeeklyAskSetting() {
  const ctx = useFamily();
  const [busy, setBusy] = useState(false);
  return (
    <section className="mt-6 rounded-2xl border border-line/70 p-4">
      <h2 className="font-semibold">📨 Weekly sleep check</h2>
      <p className="mt-1 mb-3 text-sm text-muted">Every Wednesday at 09:00 everyone gets a message to fill in where they&apos;re sleeping. They&apos;re asked again when they open the app.</p>
      <select
        value={ctx.family.sleep_ask_period ?? ""}
        disabled={busy}
        onChange={async (e) => {
          const v = (e.target.value || null) as SleepPeriod | null;
          setBusy(true);
          try {
            await setSleepAsk(ctx, v);
            toast(v ? "Weekly sleep check turned on" : "Weekly sleep check turned off");
          } catch (err) {
            toast(errorMessage(err), "error");
          } finally {
            setBusy(false);
          }
        }}
        className="w-full rounded-xl border border-line bg-white px-3 py-3 text-base"
        aria-label="Weekly sleep check"
      >
        <option value="">Off</option>
        {SLEEP_PERIODS.map((p) => (
          <option key={p.key} value={p.key}>
            Ask about {p.label.charAt(0).toLowerCase() + p.label.slice(1)}
          </option>
        ))}
      </select>
    </section>
  );
}
