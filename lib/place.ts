// Turns coordinates (or a typed address) into a city and a street-level place
// name, using OpenStreetMap's public geocoder. Only the location is sent.
import { cities, type City } from "./cities";

export type Place = { lat: number; lng: number; city: City | null; cityName: string; place: string };

type Address = Record<string, string | undefined>;
type Hit = { lat: string; lon: string; address?: Address };

const BASE = "https://nominatim.openstreetmap.org";
const HEADERS = { "User-Agent": "BlockVoice (build-event-starter.vercel.app)" };

function describe(hit: Hit): Place {
  const a = hit.address ?? {};
  const cityName = a.city || a.town || a.village || a.municipality || a.county || "";
  const street = [a.house_number, a.road].filter(Boolean).join(" ");
  const area = a.neighbourhood || a.suburb || a.quarter || "";
  const lat = Number(hit.lat);
  const lng = Number(hit.lon);
  return {
    lat,
    lng,
    cityName,
    city: a.state === "California" ? (cities.find((c) => c === cityName) ?? null) : null,
    place: [street, area].filter(Boolean).join(", ") || lat.toFixed(5) + ", " + lng.toFixed(5),
  };
}

export async function locate(
  where: { lat: number; lng: number } | { address: string },
  get: typeof fetch = fetch,
): Promise<Place | null> {
  const url =
    "address" in where
      ? BASE + "/search?format=jsonv2&addressdetails=1&limit=1&countrycodes=us&q=" + encodeURIComponent(where.address)
      : BASE + "/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=" + where.lat + "&lon=" + where.lng;
  const res = await get(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const data = (await res.json()) as Hit | Hit[] | { error: string };
  const hit = Array.isArray(data) ? data[0] : "error" in data ? undefined : data;
  if (!hit) return null;
  const found = describe(hit);
  // Keep the phone's own reading: the geocoder snaps to the nearest building.
  return "address" in where ? found : { ...found, lat: where.lat, lng: where.lng };
}
