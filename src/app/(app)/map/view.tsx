"use client";

import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { useEffect, useRef, useState } from "react";
import { ActButton, ActionForm, Button } from "@/components/action-form";
import { useFamily } from "@/components/family-provider";
import { useLocationSharing } from "@/components/location-provider";
import { MapsButton } from "@/components/maps-button";
import { Avatar } from "@/components/ui";
import { todayInZone } from "@/lib/dates";
import { loadSleep } from "@/lib/sleep";
import { check } from "@/lib/form";
import { DAY_LABELS, addLocationWindow, currentWindow, deleteLocationWindow, describeWindow, nextStart, timeAgo, untilLabel } from "@/lib/location";
import type { MemberLocation, SleepEntry } from "@/lib/supabase/types";
import { personPin, spreadAnchors } from "@/lib/person-pin";
import { useFamilyQuery } from "@/lib/use-family-query";

const STALE_MS = 30 * 60_000;
export function MapView() {
  const ctx = useFamily();
  const { family, members, isParent, userId } = ctx;
  const tz = family.timezone;
  const share = useLocationSharing();
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);
  const [showTimes, setShowTimes] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [picked, setPicked] = useState<string | null>(null);
  const [tonight, setTonight] = useState<SleepEntry[]>([]);
  useEffect(() => {
    loadSleep(ctx, todayInZone(tz), todayInZone(tz)).then(setTonight, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  }, []);

  const { data, error, reload } = useFamilyQuery(
    async (c) => {
      const res = await c.supabase.from("member_locations").select("*").eq("family_id", family.id);
      check(res.error);
      return res.data!;
    },
    [share.sharingNow],
    ["member_locations"],
  );

  // Refresh "x min ago" and pick up locations every minute.
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      void reload();
    }, 60_000);
    return () => clearInterval(id);
  }, [reload]);
  // Show my own new position straight away.
  useEffect(() => {
    if (share.lastSent) void reload();
  }, [share.lastSent, reload]);

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !mapEl.current || map.current) return;
      const m = L.map(mapEl.current, { zoomControl: false, attributionControl: true }).setView([-26.2, 28.04], 11);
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

  const locations = (data ?? []).filter((l) => members.some((m) => m.user_id === l.user_id));

  useEffect(() => {
    if (!ready || !map.current || !layer.current) return;
    void import("leaflet").then((L) => {
      const group = layer.current!;
      group.clearLayers();
      const pts: [number, number][] = [];
      for (const [loc, anchor] of spreadAnchors(locations)) {
        const m = members.find((x) => x.user_id === loc.user_id)!;
        const stale = now - new Date(loc.updated_at).getTime() > STALE_MS;
        const icon = L.divIcon({ html: personPin(m, stale), className: "", iconSize: [52, 62], iconAnchor: anchor, popupAnchor: [26 - anchor[0], -56] });
        L.marker([loc.lat, loc.lng], { icon, zIndexOffset: loc.user_id === userId ? 1000 : 0, title: m.display_name })
          .on("click", () => setPicked(loc.user_id))
          .addTo(group);
        pts.push([loc.lat, loc.lng]);
      }
      if (!fitted.current && pts.length) {
        fitted.current = true;
        if (pts.length === 1) map.current!.setView(pts[0], 15);
        else map.current!.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 15 });
      }
    });
  }, [ready, locations, members, now, userId]);

  const focus = (loc: MemberLocation) => {
    setPicked(loc.user_id);
    map.current?.flyTo([loc.lat, loc.lng], 16, { duration: 0.6 });
  };
  const pickedMember = members.find((m) => m.user_id === picked);
  const pickedLoc = locations.find((l) => l.user_id === picked);
  const pickedSleep = tonight.find((e) => e.user_id === picked);
  const active = currentWindow(share.windows, tz, userId);
  const next = nextStart(share.windows, tz, userId);
  const anyoneSharing = members.some((m) => currentWindow(share.windows, tz, m.user_id));

  return (
    <div className="-mx-4 -mt-5">
      {/* Sharing status */}
      <div className="flex items-center gap-2 px-4 py-3">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${active ? "bg-green-500" : "bg-zinc-300"}`} aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          {!share.loaded ? (
            "…"
          ) : active ? (
            <>
              <strong>Sharing locations</strong> {untilLabel(active)}
            </>
          ) : share.windows.length ? (
            <>
              <strong>{anyoneSharing ? "You're not sharing right now" : "Sharing is off right now"}</strong>
              {next ? ` · yours starts ${next}` : ""}
            </>
          ) : (
            <>
              <strong>No sharing times yet</strong>
              {isParent ? "" : " · a parent sets them"}
            </>
          )}
        </p>
        {isParent && (
          <button type="button" onClick={() => setShowTimes(true)} className="shrink-0 rounded-full border border-line px-3 py-1.5 text-sm font-semibold">
            Sharing times
          </button>
        )}
      </div>

      {share.sharingNow && !share.enabled && (
        <div className="mx-4 mb-3 flex items-center gap-3 rounded-2xl bg-brand-50 p-3">
          <p className="flex-1 text-sm">Let your family see where you are during sharing times.</p>
          <Button className="px-4 py-2" onClick={() => share.enable()}>
            Share my location
          </Button>
        </div>
      )}
      {share.sharingNow && share.enabled && share.error && (
        <p role="alert" className="mx-4 mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {share.error}
        </p>
      )}

      <div className="isolate z-0">
        <div ref={mapEl} className="h-[52dvh] w-full bg-zinc-100" />
      </div>

      {/* Tapped someone: everything about them */}
      {pickedMember && pickedLoc && (
        <div className="relative mx-4 -mt-6 mb-2 rounded-2xl border border-line/70 bg-white p-4 shadow-lg" role="region" aria-label={pickedMember.display_name}>
          <button type="button" onClick={() => setPicked(null)} className="tap absolute top-3 right-3 text-muted" aria-label="Close">
            ✕
          </button>
          <div className="flex items-center gap-3">
            <Avatar name={pickedMember.display_name} color={pickedMember.color} src={pickedMember.avatar_url} size={56} />
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold">{pickedMember.display_name}</p>
              <p className="text-sm text-muted">
                {pickedMember.role === "parent" ? "Parent" : pickedMember.role === "child" ? "Child" : "Family"} · updated {timeAgo(pickedLoc.updated_at, now)}
                {pickedLoc.accuracy ? ` · within ${pickedLoc.accuracy} m` : ""}
              </p>
            </div>
          </div>
          <p className="mt-3 text-[15px]">🛏️ Tonight: {pickedSleep ? pickedSleep.place_name : <span className="text-muted">not filled in</span>}</p>
          <MapsButton lat={pickedLoc.lat} lng={pickedLoc.lng} className="mt-3" />
        </div>
      )}

      {/* People */}
      <ul className="divide-y divide-line/60 px-4">
        {members.map((m) => {
          const loc = locations.find((l) => l.user_id === m.user_id);
          const stale = loc ? now - new Date(loc.updated_at).getTime() > STALE_MS : false;
          return (
            <li key={m.user_id}>
              <button
                type="button"
                disabled={!loc}
                onClick={() => loc && focus(loc)}
                className="flex w-full items-center gap-3 py-3 text-left disabled:opacity-100"
              >
                <Avatar name={m.display_name} color={m.color} src={m.avatar_url} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">
                    {m.display_name}
                    {m.user_id === userId ? " (you)" : ""}
                  </span>
                  <span className={`block text-sm ${loc && !stale ? "text-muted" : "text-zinc-400"}`}>
                    {loc ? `Updated ${timeAgo(loc.updated_at, now)}` : currentWindow(share.windows, tz, m.user_id) ? "Hasn't shared yet" : "Not sharing right now"}
                  </span>
                </span>
                {loc && <span className="text-muted">›</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {active && share.enabled && (
        <div className="px-4 pt-1 pb-2">
          <button type="button" onClick={() => share.sendNow()} className="tap py-2 text-sm font-semibold text-brand-600">
            ↻ Update my location now
          </button>
        </div>
      )}
      <p className="px-4 pb-4 text-xs text-muted">
        Locations update whenever someone has the app open during sharing times. Phones don&apos;t let apps like this track in the background.
      </p>
      {error && <p role="alert" className="px-4 pb-4 text-sm text-red-600">{error}</p>}

      {showTimes && <SharingTimesSheet onClose={() => setShowTimes(false)} />}
    </div>
  );
}

/** Parents: when locations are shared — repeating (days of the week) or once-off (a date), for the people ticked. */
function SharingTimesSheet({ onClose }: { onClose: () => void }) {
  const ctx = useFamily();
  const { windows } = useLocationSharing();
  const [kind, setKind] = useState<"repeat" | "once">("repeat");
  const order = [1, 2, 3, 4, 5, 6, 0];
  const today = todayInZone(ctx.family.timezone);
  const names = (ids: string[] | null) =>
    !ids ? "Everyone" : ids.map((id) => ctx.members.find((m) => m.user_id === id)?.display_name ?? "Former member").join(", ");
  if (!ctx.isParent) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label="Sharing times">
      <div className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
          <button type="button" onClick={onClose} aria-label="Close">
            ✕
          </button>
          <h2 className="text-base font-semibold">Sharing times</h2>
          <span className="w-4" />
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <p className="mb-3 text-sm text-muted">People&apos;s locations are only sent and shown during their sharing times. Only parents can change these.</p>
          {windows.length === 0 ? (
            <p className="mb-4 rounded-xl bg-zinc-50 p-3 text-[15px]">No sharing times yet, so nobody&apos;s location is shared.</p>
          ) : (
            <ul className="mb-4 divide-y divide-line/60 rounded-2xl border border-line/70">
              {windows.map((w) => (
                <li key={w.id} className="flex items-center gap-3 px-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px]">
                      {w.date ? "📅 " : "🔁 "}
                      {describeWindow(w)}
                    </span>
                    <span className="block truncate text-sm text-muted">👥 {names(w.user_ids)}</span>
                  </span>
                  <ActButton run={() => deleteLocationWindow(ctx, w.id)} success="Sharing time removed" label="Remove sharing time" className="px-2 text-muted hover:text-red-600">
                    ✕
                  </ActButton>
                </li>
              ))}
            </ul>
          )}

          <h3 className="mb-2 font-semibold">Add a sharing time</h3>
          <div className="mb-3 grid grid-cols-2 rounded-xl bg-zinc-100 p-1 text-sm font-semibold">
            <button type="button" onClick={() => setKind("repeat")} className={`rounded-lg py-2 ${kind === "repeat" ? "bg-white shadow" : "text-muted"}`}>
              🔁 Repeating
            </button>
            <button type="button" onClick={() => setKind("once")} className={`rounded-lg py-2 ${kind === "once" ? "bg-white shadow" : "text-muted"}`}>
              📅 Once-off
            </button>
          </div>
          <ActionForm key={kind} onSubmit={(f) => addLocationWindow(ctx, f)} submitLabel="Add" successMessage="Sharing time added" resetOnSuccess={false} className="flex flex-col gap-3">
            <input type="hidden" name="kind" value={kind} />
            {kind === "repeat" ? (
              <div className="flex flex-wrap gap-1.5">
                {order.map((d) => (
                  <label
                    key={d}
                    className="flex h-10 w-11 cursor-pointer items-center justify-center rounded-full border border-line text-sm font-semibold has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-white"
                  >
                    <input type="checkbox" name="days" value={d} defaultChecked={d >= 1 && d <= 5} className="sr-only" />
                    {DAY_LABELS[d].slice(0, 2)}
                  </label>
                ))}
              </div>
            ) : (
              <label className="flex flex-col gap-1 text-sm font-medium">
                Date
                <input name="date" type="date" required min={today} defaultValue={today} className="rounded-xl border border-line px-3 py-2.5 text-base" />
              </label>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-medium">
                From
                <input name="start_time" type="time" defaultValue="07:00" required className="rounded-xl border border-line px-3 py-2.5 text-base" />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Until
                <input name="end_time" type="time" defaultValue="18:00" required className="rounded-xl border border-line px-3 py-2.5 text-base" />
              </label>
            </div>
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Who it applies to</legend>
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
        </div>
      </div>
    </div>
  );
}
