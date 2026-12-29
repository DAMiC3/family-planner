"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useFamily } from "@/components/family-provider";
import { errorMessage } from "@/lib/form";
import { currentWindow, getPosition, sendLocation } from "@/lib/location";
import { channelName } from "@/lib/supabase/client";
import type { LocationWindow } from "@/lib/supabase/types";

const ON_KEY = "fp.location.on";
const EVERY_MS = 2 * 60_000;

type LocationState = {
  windows: LocationWindow[];
  loaded: boolean;
  /** Is it a sharing time right now? */
  sharingNow: boolean;
  /** Has this phone been allowed to share? */
  enabled: boolean;
  lastSent: string | null;
  error: string | null;
  /** Ask the phone for permission (needs a tap on iPhone) and send straight away. */
  enable: () => Promise<void>;
  sendNow: () => Promise<void>;
};

const Ctx = createContext<LocationState | null>(null);

/**
 * Sends this phone's location during the family's sharing times — when the app opens, when it comes
 * back to the front, and every couple of minutes while it's open. Phones don't let web apps track in
 * the background, so a location is only as fresh as the last time that person opened the app.
 */
export function LocationProvider({ children }: { children: ReactNode }) {
  const ctx = useFamily();
  const familyId = ctx.family.id;
  const tz = ctx.family.timezone;
  const [windows, setWindows] = useState<LocationWindow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [lastSent, setLastSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const latest = useRef(ctx);
  useEffect(() => {
    latest.current = ctx;
  });

  const loadWindows = useCallback(async () => {
    const { data } = await latest.current.supabase.from("location_windows").select("*").eq("family_id", familyId).order("start_time");
    if (data) setWindows(data);
    setLoaded(true);
  }, [familyId]);

  useEffect(() => {
    void loadWindows();
    const supabase = latest.current.supabase;
    const ch = supabase
      .channel(channelName(`location-windows-${familyId}`))
      .on("postgres_changes", { event: "*", schema: "family_planner", table: "location_windows", filter: `family_id=eq.${familyId}` }, () => void loadWindows())
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [familyId, loadWindows]);

  // Was sharing switched on on this phone before, or has the browser already been allowed?
  useEffect(() => {
    let on = false;
    try {
      on = localStorage.getItem(ON_KEY) === "1";
    } catch {
      /* private mode */
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved choice once
    if (on) setEnabled(true);
    navigator.permissions
      ?.query({ name: "geolocation" as PermissionName })
      .then((p) => {
        if (p.state === "granted") setEnabled(true);
        if (p.state === "denied") setEnabled(false);
      })
      .catch(() => {});
  }, []);

  // Re-check the sharing window every minute.
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);
  void tick;
  const sharingNow = currentWindow(windows, tz, ctx.userId) !== null;

  const sendNow = useCallback(async () => {
    try {
      const pos = await getPosition();
      await sendLocation(latest.current, pos);
      setLastSent(new Date().toISOString());
      setError(null);
    } catch (e) {
      // At the very edge of a sharing time the phone's and server's clocks can disagree; that refusal isn't worth showing.
      const msg = errorMessage(e);
      if (/not allowed/i.test(msg)) return;
      setError(msg);
    }
  }, []);

  const enable = useCallback(async () => {
    try {
      localStorage.setItem(ON_KEY, "1");
    } catch {
      /* private mode */
    }
    setEnabled(true);
    await sendNow();
  }, [sendNow]);

  // While it's a sharing time and the app is on screen: send now, then every couple of minutes.
  useEffect(() => {
    if (!enabled || !sharingNow) return;
    const send = () => {
      if (document.visibilityState === "visible") void sendNow();
    };
    send();
    const id = setInterval(send, EVERY_MS);
    document.addEventListener("visibilitychange", send);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", send);
    };
  }, [enabled, sharingNow, sendNow]);

  return <Ctx.Provider value={{ windows, loaded, sharingNow, enabled, lastSent, error, enable, sendNow }}>{children}</Ctx.Provider>;
}

export function useLocationSharing() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLocationSharing must be used inside <LocationProvider>");
  return v;
}
