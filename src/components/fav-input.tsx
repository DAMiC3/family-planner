"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { toast } from "@/components/toast";
import { Input } from "@/components/ui";
import { addFavorite, isFavorite, removeFavorite, useFavorites } from "@/lib/favorites";
import { errorMessage } from "@/lib/form";
import type { FavoriteCategory } from "@/lib/supabase/types";

type Props = Omit<ComponentProps<"input">, "onChange"> & {
  category: FavoriteCategory;
  /** Called with the new text (typing or picking a favourite). */
  onValue?: (v: string) => void;
};

/**
 * A text box with a ☆ to star what you typed. Your starred entries for this kind of thing
 * pop up underneath when you tap into it (like search history, but only favourites).
 */
export function FavInput({ category, onValue, className, defaultValue, wrapperClassName, ...props }: Props & { wrapperClassName?: string }) {
  const favorites = useFavorites();
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(String(defaultValue ?? ""));
  const [open, setOpen] = useState(false);
  const starred = isFavorite(favorites, category, value);

  // Follow the form being reset after saving.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onReset = () => setTimeout(() => setValue(ref.current?.value ?? ""), 0);
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);

  const set = (v: string) => {
    if (ref.current) ref.current.value = v;
    setValue(v);
    onValue?.(v);
  };

  const q = value.trim().toLowerCase();
  const suggestions = favorites
    .filter((f) => f.category === category && f.value.toLowerCase() !== q && (!q || f.value.toLowerCase().includes(q)))
    .slice(0, 6);

  async function toggleStar() {
    if (!value.trim()) {
      toast("Type something first, then tap ☆ to favourite it", "error");
      ref.current?.focus();
      return;
    }
    try {
      if (starred) {
        await removeFavorite(category, value);
        toast(`Removed “${value.trim()}” from favourites`);
      } else {
        await addFavorite(category, value);
        toast(`“${value.trim()}” added to favourites`);
      }
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }

  return (
    <div className={`relative ${wrapperClassName ?? ""}`}>
      <Input
        {...props}
        ref={ref}
        defaultValue={defaultValue}
        autoComplete="off"
        className={`pr-11 ${className ?? ""}`}
        onChange={(e) => {
          setValue(e.target.value);
          onValue?.(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggleStar}
        className={`absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-xl ${starred ? "text-amber-500" : "text-zinc-400"}`}
        aria-label={starred ? "Remove from favourites" : "Add to favourites"}
        aria-pressed={starred}
      >
        {starred ? "★" : "☆"}
      </button>
      {open && suggestions.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-40 mt-1 overflow-hidden rounded-xl border border-line bg-white shadow-lg" role="listbox" aria-label="Favourites">
          {suggestions.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  set(f.value);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 px-3.5 py-3 text-left text-[15px] hover:bg-zinc-50"
              >
                <span className="text-amber-500" aria-hidden>
                  ★
                </span>
                <span className="min-w-0 flex-1 truncate">{f.value}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
