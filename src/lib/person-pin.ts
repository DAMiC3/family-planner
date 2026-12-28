import type { FamilyMember } from "@/lib/supabase/types";

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Life360-style pin: the person's photo (or initial) in a white bubble with a point at the bottom. */
export function personPin(m: FamilyMember, stale: boolean) {
  const inner = m.avatar_url
    ? `<img src="${esc(m.avatar_url)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:9999px" />`
    : `<span style="display:flex;width:100%;height:100%;align-items:center;justify-content:center;border-radius:9999px;background:${esc(m.color)};color:#fff;font:600 18px system-ui">${esc(m.display_name.slice(0, 1).toUpperCase())}</span>`;
  return `<div style="position:relative;width:52px;height:62px;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35));${stale ? "opacity:.6" : ""}">
    <div style="position:absolute;left:0;top:0;width:52px;height:52px;border-radius:9999px;background:#fff;padding:3px;box-sizing:border-box">
      <div style="width:100%;height:100%;border-radius:9999px;padding:2px;box-sizing:border-box;background:${esc(m.color)}">${inner}</div>
    </div>
    <div style="position:absolute;left:19px;top:46px;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-top:12px solid #fff"></div>
  </div>`;
}

