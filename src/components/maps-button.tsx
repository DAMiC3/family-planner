import { googleMapsPlaceUrl } from "@/lib/geo";

/** Small "Open in Google Maps" button: opens directions to the spot (the Google Maps app on phones). */
export function MapsButton({ lat, lng, className }: { lat: number; lng: number; className?: string }) {
  return (
    <a
      href={googleMapsPlaceUrl({ lat, lng })}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex shrink-0 items-center gap-1 self-start rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-zinc-50 ${className ?? ""}`}
    >
      <span aria-hidden>🧭</span> Open in Google Maps
    </a>
  );
}
