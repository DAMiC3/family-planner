"use client";

import { useState } from "react";
import { ActButton, ActionForm } from "@/components/action-form";
import { useFamily } from "@/components/family-provider";
import { FavInput } from "@/components/fav-input";
import { PageHeader, RestrictedNotice, Select, Skeleton } from "@/components/ui";
import { addDays, formatDay, startOfWeek, todayInZone } from "@/lib/dates";
import { check } from "@/lib/form";
import { MEAL_TYPES, addMeal, deleteMeal } from "@/lib/planner";
import { useFamilyQuery } from "@/lib/use-family-query";

const MEAL_ICON: Record<string, string> = { breakfast: "🥣", lunch: "🥪", dinner: "🍽️", snack: "🍎" };

/** "14 – 20 Dec 2026" (or "29 Dec 2026 – 4 Jan 2027"). */
function weekRange(start: string) {
  const end = addDays(start, 6);
  const f = (d: string, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
  if (start.slice(0, 7) === end.slice(0, 7)) return `${f(start, { day: "numeric" })} – ${f(end, { day: "numeric", month: "short", year: "numeric" })}`;
  if (start.slice(0, 4) === end.slice(0, 4)) return `${f(start, { day: "numeric", month: "short" })} – ${f(end, { day: "numeric", month: "short", year: "numeric" })}`;
  return `${f(start, { day: "numeric", month: "short", year: "numeric" })} – ${f(end, { day: "numeric", month: "short", year: "numeric" })}`;
}

/** The family's meal plan, a week at a time. */
export function MealsView() {
  const ctx = useFamily();
  const { family } = ctx;
  const tz = family.timezone;
  const today = todayInZone(tz);
  const thisWeek = startOfWeek(today);
  const [weekStart, setWeekStart] = useState(thisWeek);
  const [mealDay, setMealDay] = useState<string | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const blocked = ctx.blockedBy("meals");

  const { data, error, reload } = useFamilyQuery(
    async (c) => {
      const res = await c.supabase.from("meals").select("*").eq("family_id", family.id).gte("date", weekStart).lte("date", addDays(weekStart, 6));
      check(res.error);
      return res.data!;
    },
    [weekStart],
    ["meals"],
  );

  return (
    <>
      <PageHeader title="Meals" />
      <div className="mb-5 flex flex-col items-center">
        <div className="flex w-full items-center gap-2">
          <button type="button" onClick={() => setWeekStart(addDays(weekStart, -7))} className="tap h-10 w-10 rounded-full text-2xl" aria-label="Previous week">
            ‹
          </button>
          <p className="flex-1 text-center text-lg font-semibold">{weekRange(weekStart)}</p>
          <button type="button" onClick={() => setWeekStart(addDays(weekStart, 7))} className="tap h-10 w-10 rounded-full text-2xl" aria-label="Next week">
            ›
          </button>
        </div>
        {weekStart !== thisWeek && (
          <button type="button" onClick={() => setWeekStart(thisWeek)} className="mt-2 rounded-full border border-line px-4 py-1.5 text-sm font-semibold">
            Back to today
          </button>
        )}
      </div>
      <RestrictedNotice rule={blocked} what="meals" />
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
      {!data ? (
        <Skeleton />
      ) : (
        <div className="space-y-3">
          {days.map((day) => {
            const meals = data.filter((m) => m.date === day).sort((a, b) => MEAL_TYPES.indexOf(a.meal_type) - MEAL_TYPES.indexOf(b.meal_type));
            const isToday = day === today;
            return (
              <section key={day} className={`rounded-2xl border p-4 ${isToday ? "border-ink" : "border-line/70"}`}>
                <h2 className="mb-2 flex items-baseline gap-2">
                  <span className="text-lg font-semibold">{formatDay(day, { weekday: "long", month: undefined, day: undefined })}</span>
                  <span className="text-sm text-muted">{formatDay(day, { weekday: undefined })}</span>
                  {isToday && <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-bold text-white">TODAY</span>}
                </h2>
                {meals.length === 0 && <p className="text-[15px] text-muted">Nothing planned</p>}
                <ul className="space-y-1">
                  {meals.map((m) => (
                    <li key={m.id} className="flex items-center gap-2 text-[15px]">
                      <span aria-hidden>{MEAL_ICON[m.meal_type]}</span>
                      <span className="w-20 shrink-0 text-sm capitalize text-muted">{m.meal_type}</span>
                      <span className="min-w-0 flex-1">{m.title}</span>
                      {!blocked && (
                        <ActButton run={async () => { await deleteMeal(ctx, m.id); await reload(); }} label="Remove meal" success="Meal removed" className="px-1 text-muted hover:text-red-600">
                          ✕
                        </ActButton>
                      )}
                    </li>
                  ))}
                </ul>
                {!blocked && day >= today &&
                  (mealDay === day ? (
                    <ActionForm
                      onSubmit={async (f) => {
                        await addMeal(ctx, f);
                        setMealDay(null);
                        await reload();
                      }}
                      submitLabel="Add"
                      successMessage="Meal added"
                      className="mt-2 flex flex-wrap gap-2"
                    >
                      <input type="hidden" name="date" value={day} />
                      <Select name="meal_type" defaultValue="dinner" className="w-auto! py-2" aria-label="Meal">
                        {MEAL_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t[0].toUpperCase() + t.slice(1)}
                          </option>
                        ))}
                      </Select>
                      <FavInput category="meal" name="title" required maxLength={200} placeholder="Spaghetti" wrapperClassName="min-w-0 flex-1" className="py-2" aria-label="What's cooking" autoFocus />
                    </ActionForm>
                  ) : (
                    <button type="button" onClick={() => setMealDay(day)} className="tap mt-2 text-sm font-semibold text-ink underline underline-offset-2">
                      + Meal
                    </button>
                  ))}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
