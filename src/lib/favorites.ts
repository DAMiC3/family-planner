"use client";

// Personal favourites ("starred" things you type a lot), shared across every screen.

import { friendlyError } from "@/lib/form";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import type { Favorite, FavoriteCategory } from "@/lib/supabase/types";

export const FAVORITE_CATEGORIES: { key: FavoriteCategory; label: string; icon: string; placeholder: string }[] = [
  { key: "event", label: "Events", icon: "📅", placeholder: "Soccer practice" },
  { key: "shopping", label: "Shopping items", icon: "🛒", placeholder: "Full cream milk" },
  { key: "meal", label: "Meals", icon: "🍽️", placeholder: "Spaghetti bolognese" },
  { key: "task", label: "Tasks", icon: "✅", placeholder: "Empty the dishwasher" },
  { key: "activity", label: "Activity ideas", icon: "✨", placeholder: "Go-karting" },
  { key: "sleep", label: "Sleep places", icon: "🛏️", placeholder: "Grandma's house" },
  { key: "guest", label: "Sleepover guests", icon: "👥", placeholder: "Sam" },
];

let cache: Favorite[] | null = null;
let cacheUser: string | null = null;
let loading: Promise<void> | null = null;
const subscribers = new Set<(f: Favorite[]) => void>();
const emit = () => subscribers.forEach((s) => s(cache ?? []));

async function load(force = false) {
  // A shared phone: never show the previous person's favourites after they sign out.
  const { data } = await getSupabase().auth.getSession();
  const uid = data.session?.user.id ?? null;
  if (uid !== cacheUser) {
    cache = null;
    cacheUser = uid;
    force = true;
  }
  if (cache && !force) return;
  if (!loading || force) {
    loading = (async () => {
      const { data, error } = await getSupabase().from("favorites").select("*").order("value");
      if (error) throw new Error(friendlyError(error));
      cache = data!;
      emit();
    })().finally(() => {
      loading = null;
    });
  }
  await loading;
}

const norm = (v: string) => v.trim().toLowerCase();

export function useFavorites() {
  const [list, setList] = useState<Favorite[]>(cache ?? []);
  useEffect(() => {
    subscribers.add(setList);
    load().catch(() => {});
    return () => {
      subscribers.delete(setList);
    };
  }, []);
  return list;
}

export function isFavorite(list: Favorite[], category: FavoriteCategory, value: string) {
  const v = norm(value);
  return v !== "" && list.some((f) => f.category === category && norm(f.value) === v);
}

export async function addFavorite(category: FavoriteCategory, value: string) {
  const v = value.trim().slice(0, 200);
  if (!v) throw new Error("Type something first");
  await load();
  if (isFavorite(cache ?? [], category, v)) return;
  const { data, error } = await getSupabase().from("favorites").insert({ category, value: v }).select("*").single();
  if (error) throw new Error(friendlyError(error));
  cache = [...(cache ?? []), data!].sort((a, b) => a.value.localeCompare(b.value));
  emit();
}

export async function removeFavorite(category: FavoriteCategory, value: string) {
  await load();
  const hit = (cache ?? []).filter((f) => f.category === category && norm(f.value) === norm(value));
  if (!hit.length) return;
  const { error } = await getSupabase().from("favorites").delete().in("id", hit.map((h) => h.id));
  if (error) throw new Error(friendlyError(error));
  cache = (cache ?? []).filter((f) => !hit.includes(f));
  emit();
}
