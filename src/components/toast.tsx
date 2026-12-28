"use client";

import { useEffect, useState } from "react";

type Toast = { id: number; text: string; kind: "ok" | "error" };
type Listener = (t: Toast) => void;
const listeners = new Set<Listener>();
let nextId = 1;

/** Show a short message at the top of the screen ("✓ Saved" / "✕ Couldn't save"). Callable from anywhere. */
export function toast(text: string, kind: "ok" | "error" = "ok") {
  const t = { id: nextId++, text, kind };
  for (const l of listeners) l(t);
}

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    const add: Listener = (t) => {
      setItems((list) => [...list.slice(-2), t]);
      setTimeout(() => setItems((list) => list.filter((x) => x.id !== t.id)), t.kind === "error" ? 4000 : 2200);
    };
    listeners.add(add);
    return () => {
      listeners.delete(add);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[100] flex flex-col items-center gap-2 px-4" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          className={`toast-in flex max-w-sm items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white shadow-lg ${
            t.kind === "ok" ? "bg-emerald-600" : "bg-red-600"
          }`}
        >
          <span aria-hidden>{t.kind === "ok" ? "✓" : "✕"}</span>
          <span className="min-w-0 truncate">{t.text}</span>
        </div>
      ))}
    </div>
  );
}
