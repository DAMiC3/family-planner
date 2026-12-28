"use client";

import { errorMessage } from "@/lib/form";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFamily, type FamilyContextValue } from "@/components/family-provider";
import { channelName } from "@/lib/supabase/client";

type LiveTable =
  | "events"
  | "tasks"
  | "shopping_items"
  | "meals"
  | "activity_requests"
  | "activity_votes"
  | "event_invites"
  | "member_locations"
  | "sleep_entries"
  | "sleep_requests";

/**
 * Runs `query` for the current family and re-runs it whenever `deps` change or
 * another family member changes one of `liveTables` (Supabase Realtime), so
 * everyone's screen stays in sync.
 */
export function useFamilyQuery<T>(
  query: (ctx: FamilyContextValue) => Promise<T>,
  deps: unknown[],
  liveTables: LiveTable[] = [],
) {
  const ctx = useFamily();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Always call the latest query/context without re-subscribing on every render.
  const latest = useRef({ query, ctx });
  useEffect(() => {
    latest.current = { query, ctx };
  });

  const familyId = ctx.family.id;
  const depsKey = JSON.stringify(deps);

  // Only the newest request may update the screen (fast taps on ‹ › over a slow network).
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const result = await latest.current.query(latest.current.ctx);
      if (mine !== seq.current) return;
      setData(result);
      setError(null);
    } catch (e) {
      if (mine !== seq.current) return;
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, familyId, depsKey]);

  // Changes made from the + sheet (outside this page) refresh the page right away, and so does
  // coming back to the app or getting the network back (live updates pause while a phone sleeps).
  useEffect(() => {
    const onChange = () => void reload();
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    window.addEventListener("planner:changed", onChange);
    window.addEventListener("online", onChange);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("planner:changed", onChange);
      window.removeEventListener("online", onChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [reload]);

  const supabase = ctx.supabase;
  const tablesKey = liveTables.join(",");
  useEffect(() => {
    if (!tablesKey) return;
    const channel = supabase.channel(channelName(`family-${familyId}-${tablesKey}`));
    for (const table of tablesKey.split(",")) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "family_planner", table, filter: `family_id=eq.${familyId}` },
        () => void reload(),
      );
    }
    channel.subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, familyId, tablesKey, reload]);

  return { data, error, reload };
}
