"use client";

import type { FamilyContextValue } from "@/components/family-provider";
import { FieldError, check, friendlyError } from "@/lib/form";

const SIZE = 400;

/** Square-crop and shrink a photo on the phone before uploading (small, fast, strips location data). */
async function toSquareJpeg(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new FieldError("Choose a photo");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new FieldError("That photo couldn't be opened"));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const g = canvas.getContext("2d");
    if (!g) throw new FieldError("Your phone couldn't process the photo");
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new FieldError("Your phone couldn't process the photo");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canChangePhoto(ctx: FamilyContextValue, userId: string) {
  if (ctx.isParent) return true;
  return userId === ctx.userId && ctx.me.role !== "child";
}

/** Parents set anyone's picture; adults (parents and others) can set their own. */
export async function uploadAvatar(ctx: FamilyContextValue, userId: string, file: File) {
  if (!canChangePhoto(ctx, userId)) throw new FieldError("Only parents can change children's pictures");
  const blob = await toSquareJpeg(file);
  const path = `${ctx.family.id}/${userId}.jpg`;
  const { error } = await ctx.supabase.storage.from("family-avatars").upload(path, blob, { upsert: true, contentType: "image/jpeg", cacheControl: "60" });
  if (error) throw new Error(friendlyError(error));
  check(
    (
      await ctx.supabase
        .from("family_members")
        .update({ avatar_path: path, avatar_updated_at: new Date().toISOString() })
        .eq("family_id", ctx.family.id)
        .eq("user_id", userId)
    ).error,
  );
  await ctx.reloadFamily();
}

export async function removeAvatar(ctx: FamilyContextValue, userId: string) {
  if (!canChangePhoto(ctx, userId)) throw new FieldError("Only parents can change children's pictures");
  const path = `${ctx.family.id}/${userId}.jpg`;
  await ctx.supabase.storage.from("family-avatars").remove([path]);
  check(
    (
      await ctx.supabase
        .from("family_members")
        .update({ avatar_path: null, avatar_updated_at: new Date().toISOString() })
        .eq("family_id", ctx.family.id)
        .eq("user_id", userId)
    ).error,
  );
  await ctx.reloadFamily();
}
