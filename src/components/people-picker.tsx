"use client";

import { useFamily } from "@/components/family-provider";
import { Avatar } from "@/components/ui";

/**
 * Tap people to put them on a task (several allowed). Nobody ticked = anyone can pick it up.
 * With `name`, the picks are also sent with the form as hidden inputs.
 */
export function PeoplePicker({
  value,
  onChange,
  name,
  emptyLabel = "Nobody yet — anyone can pick it up",
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  name?: string;
  emptyLabel?: string;
}) {
  const { members } = useFamily();
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {members.map((m) => {
          const on = value.includes(m.user_id);
          return (
            <button
              key={m.user_id}
              type="button"
              onClick={() => toggle(m.user_id)}
              aria-pressed={on}
              className={`flex items-center gap-1.5 rounded-full border py-1 pr-3 pl-1 text-sm ${on ? "border-ink bg-ink text-white" : "border-line"}`}
            >
              <Avatar name={m.display_name} color={m.color} src={m.avatar_url} />
              {m.display_name}
              {on && <span aria-hidden>✓</span>}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-muted">{value.length ? `${value.length} ${value.length === 1 ? "person" : "people"} — done when any of them ticks it off` : emptyLabel}</p>
      {name && value.map((id) => <input key={id} type="hidden" name={name} value={id} />)}
    </div>
  );
}
