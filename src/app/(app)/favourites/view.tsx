"use client";

import { ActButton, ActionForm } from "@/components/action-form";
import { Card, Input, PageHeader } from "@/components/ui";
import { FAVORITE_CATEGORIES, addFavorite, removeFavorite, useFavorites } from "@/lib/favorites";

/** Every favourite, by category: add and delete them here. They pop up when you type in that kind of box. */
export function FavouritesView() {
  const favorites = useFavorites();
  return (
    <>
      <PageHeader title="Favourites" subtitle="Only you see these. Tap ☆ in any box to star what you typed." />
      <div className="grid gap-6 md:grid-cols-2">
        {FAVORITE_CATEGORIES.map((c) => {
          const items = favorites.filter((f) => f.category === c.key);
          return (
            <Card key={c.key} title={`${c.icon} ${c.label} (${items.length})`}>
              {items.length === 0 ? (
                <p className="mb-3 text-sm text-muted">No favourites yet.</p>
              ) : (
                <ul className="mb-3 divide-y divide-line/60">
                  {items.map((f) => (
                    <li key={f.id} className="flex items-center gap-3 py-2.5 text-[15px]">
                      <span className="text-amber-500" aria-hidden>
                        ★
                      </span>
                      <span className="min-w-0 flex-1 truncate">{f.value}</span>
                      <ActButton run={() => removeFavorite(c.key, f.value)} success={`“${f.value}” removed`} label={`Remove ${f.value}`} className="px-2 text-muted hover:text-red-600">
                        ✕
                      </ActButton>
                    </li>
                  ))}
                </ul>
              )}
              <ActionForm onSubmit={(f) => addFavorite(c.key, String(f.get("value") ?? ""))} submitLabel="Add" successMessage="Favourite added" className="flex flex-wrap gap-2">
                <Input name="value" required maxLength={200} placeholder={c.placeholder} className="min-w-0 flex-1" aria-label={`New ${c.label.toLowerCase()} favourite`} />
              </ActionForm>
            </Card>
          );
        })}
      </div>
    </>
  );
}
