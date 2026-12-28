"use client";

import { toast } from "@/components/toast";
import { useRef, useState } from "react";
import { useFamily } from "@/components/family-provider";
import { Avatar } from "@/components/ui";
import { removeAvatar, uploadAvatar } from "@/lib/avatar";
import { errorMessage } from "@/lib/form";
import type { FamilyMember } from "@/lib/supabase/types";

/** Big round photo with "Add photo / Change / Remove" (takes a picture or picks one from the phone). */
export function PhotoPicker({ person, name }: { person: FamilyMember; name: string }) {
  const ctx = useFamily();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<void>, done: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      toast(done);
    } catch (e) {
      setError(errorMessage(e));
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <button type="button" onClick={() => input.current?.click()} disabled={busy} className="relative shrink-0 rounded-full" aria-label={`Change ${name}'s photo`}>
        <Avatar name={name} color={person.color} src={person.avatar_url} size={72} />
        <span className="absolute -right-1 -bottom-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-ink text-sm text-white" aria-hidden>
          📷
        </span>
      </button>
      <div className="flex flex-col items-start gap-1">
        <button type="button" onClick={() => input.current?.click()} disabled={busy} className="font-semibold text-brand-600">
          {busy ? "Saving…" : person.avatar_path ? "Change photo" : "Add photo"}
        </button>
        {person.avatar_path && !busy && (
          <button type="button" onClick={() => run(() => removeAvatar(ctx, person.user_id), "Photo removed")} className="text-sm text-muted underline">
            Remove photo
          </button>
        )}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void run(() => uploadAvatar(ctx, person.user_id, file), `Photo saved for ${name}`);
        }}
      />
    </div>
  );
}
