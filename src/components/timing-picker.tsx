"use client";

import { Select } from "@/components/ui";

const UNITS = [
  { key: "min", label: "minutes", mins: 1 },
  { key: "hr", label: "hours", mins: 60 },
  { key: "day", label: "days", mins: 1440 },
] as const;

/** Split minutes into the biggest whole unit (90 → 90 minutes, 120 → 2 hours, 1440 → 1 day). */
function split(minutes: number) {
  const abs = Math.abs(minutes);
  const unit = abs !== 0 && abs % 1440 === 0 ? UNITS[2] : abs !== 0 && abs % 60 === 0 ? UNITS[1] : UNITS[0];
  return { amount: abs / unit.mins, unit: unit.key as (typeof UNITS)[number]["key"], after: minutes > 0 };
}

/** "Complete by [30] [minutes] [before] [the start]" → anchor + offset in minutes (negative = before). */
export function TimingPicker({
  anchor,
  offset,
  onChange,
}: {
  anchor: "start" | "end";
  offset: number;
  onChange: (anchor: "start" | "end", offset: number) => void;
}) {
  const { amount, unit, after } = split(offset);
  const emit = (a: number, u: string, aft: boolean, anc: "start" | "end") => {
    const mins = Math.round(Math.max(0, Math.min(a || 0, 999)) * (UNITS.find((x) => x.key === u)?.mins ?? 1));
    onChange(anc, Math.min(43200, aft ? mins : -mins));
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-muted">Complete by</span>
      <div className="grid grid-cols-[4.5rem_1fr] gap-2">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={999}
          value={amount}
          onChange={(e) => emit(Number(e.target.value), unit, after, anchor)}
          className="rounded-xl border border-line px-3 py-2 text-base"
          aria-label="How long"
        />
        <Select value={unit} onChange={(e) => emit(amount, e.target.value, after, anchor)} className="py-2" aria-label="Unit">
          {UNITS.map((u) => (
            <option key={u.key} value={u.key}>
              {u.label}
            </option>
          ))}
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Select value={after ? "after" : "before"} onChange={(e) => emit(amount, unit, e.target.value === "after", anchor)} className="py-2" aria-label="Before or after">
          <option value="before">before</option>
          <option value="after">after</option>
        </Select>
        <Select value={anchor} onChange={(e) => emit(amount, unit, after, e.target.value as "start" | "end")} className="py-2" aria-label="Start or end">
          <option value="start">the start</option>
          <option value="end">the end</option>
        </Select>
      </div>
    </div>
  );
}

/** "30 min before the start", "1 day after the end", "at the start". */
export function describeTiming(anchor: "start" | "end", offset: number) {
  const where = anchor === "start" ? "the start" : "the end";
  if (offset === 0) return `At ${where}`;
  const { amount, unit, after } = split(offset);
  const u = unit === "min" ? "min" : unit === "hr" ? (amount === 1 ? "hour" : "hours") : amount === 1 ? "day" : "days";
  return `${amount} ${u} ${after ? "after" : "before"} ${where}`;
}
