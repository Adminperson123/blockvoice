// One photo in, one tracked report out: find the place, name the problem,
// keep the photo, write the email to the city, and credit the reporter.
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { tavily } from "@tavily/core";
import { cities, desks, type City, type Issue } from "./cities";
import { db, photoUrl } from "./db";
import { card, COLUMNS, POINTS } from "./feed";
import { compose, send } from "./mail";
import { extract } from "./claude";
import { look, pinpoint, PLACE, Spot } from "./openai";
import { locate } from "./place";
import { draft } from "./report";

export const Snap = z
  .strictObject({
    token: z.string().max(200),
    image: z
      .string()
      .min(100, "Take a photo first.")
      .max(1400000)
      .regex(/^\/9j\/[a-zA-Z0-9+/]+=*$/, "The photo must be a JPEG."),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    address: z.string().trim().max(300).optional(),
  })
  .refine((v) => (v.lat !== undefined && v.lng !== undefined) || v.address, "Add the location of the problem.");

type Failure = { error: string; status: number };

// Model text goes into the public feed and the city email, so it is kept plain:
// no links, email addresses, phone numbers or line breaks.
export function plain(text: string, max = 400) {
  return text
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ")
    .replace(/\S+@\S+/g, " ")
    .replace(/\b[\w-]+\.(?:com|net|org|io|co|ly|me|info|biz|xyz|app|dev)\b\S*/gi, " ")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, " ")
    .replace(/[^\p{L}\p{N} .,;:'"()&#%-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

// With no search key the photo is still classified, just without city pages.
const noWeb = {
  search: async () => ({ results: [] }),
  extract: async () => ({ results: [] }),
};

// With no Claude key, Tavily still finds the city's own reporting page.
// Only a link on the city's own domain is kept.
async function cityPage(city: string) {
  const desk = cities.includes(city as City) ? desks[city as City] : undefined;
  if (!desk || !process.env.TAVILY_API_KEY) return {};
  try {
    const { results } = await tavily({ apiKey: process.env.TAVILY_API_KEY }).search(
      city + " California report a street problem service request",
      { includeDomains: [desk.domain], maxResults: 3 },
    );
    const hit = results.find((r) => URL.canParse(r.url) && new URL(r.url).hostname.endsWith(desk.domain));
    return hit ? { source: hit.url } : {};
  } catch {
    return {};
  }
}

async function classify(city: string, image: string, notes: string, signal?: AbortSignal) {
  const unknown = { kind: "Other" as Issue, description: "Photo report. Not classified yet.", classified: false };
  if (!process.env.ANTHROPIC_API_KEY) {
    // No Claude key: OpenAI names the problem when its key is set.
    const [page, seen] = await Promise.all([
      cityPage(city),
      process.env.OPENAI_API_KEY ? look(image, notes, signal).catch(() => null) : null,
    ]);
    return seen ? { ...seen, ...page, classified: true } : { ...unknown, ...page };
  }
  try {
    const found = await draft(
      { city, notes, image },
      { signal },
      process.env.TAVILY_API_KEY ? undefined : noWeb,
    );
    return { ...found, classified: true };
  } catch {
    return unknown;
  }
}

// Claude reads a described place when its key is set, OpenAI otherwise.
async function readPlace(words: string, signal?: AbortSignal) {
  if (!process.env.ANTHROPIC_API_KEY) return pinpoint(words, signal);
  const loose = z.object({ search: z.string(), lat: z.number(), lng: z.number() });
  return Spot.parse(await extract(JSON.stringify({ description: words }), loose, { system: PLACE, signal }));
}

export async function snap(
  who: { id: string; name: string },
  input: z.infer<typeof Snap>,
  signal?: AbortSignal,
) {
  let where = input.address
    ? await locate({ address: input.address }).catch(() => null)
    : await locate({ lat: input.lat!, lng: input.lng! }).catch(() => null);
  // Not an address the map knows: read it as a description of the place.
  // The place name still comes from the map, never from the model.
  let described = "";
  if (!where && input.address && (process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY)) {
    const spot = await readPlace(input.address, signal).catch(() => null);
    const near = spot && (await locate({ lat: spot.lat, lng: spot.lng }).catch(() => null));
    if (spot && near) {
      where = near;
      described = plain(spot.search, 160);
    }
  }
  if (!where)
    return {
      error: input.address
        ? "We could not find that address. Add the city and try again."
        : "We could not work out where this is. Type the address instead.",
      status: 422,
    } satisfies Failure;
  const city = where.city ?? (where.cityName || "Unknown city");
  const found = await classify(city, input.image, input.address ?? "", signal);
  found.description = plain(found.description);
  if (described) found.description += " Place described as: " + described + ". The map pin is approximate.";

  const path = randomUUID() + ".jpg";
  const stored = await db()
    .storage.from("photos")
    .upload(path, Buffer.from(input.image, "base64"), { contentType: "image/jpeg" });
  if (stored.error) return { error: "The photo could not be saved. Try again.", status: 502 } satisfies Failure;

  const mail = where.city
    ? compose({
        city: where.city,
        kind: found.kind,
        place: where.place,
        lat: where.lat,
        lng: where.lng,
        description: found.description,
        reporter: who.name,
        photo: photoUrl(path),
        reportedAt: new Date(),
      })
    : null;
  const saved = await db()
    .from("reports")
    .insert({
      reporter_id: who.id,
      kind: found.kind,
      description: found.description,
      city,
      place: where.place,
      lat: where.lat,
      lng: where.lng,
      photo_path: path,
      email_to: mail?.to ?? null,
      guidance: "guidance" in found ? found.guidance : null,
      source: "source" in found ? found.source : null,
    })
    .select("id")
    .single();
  if (saved.error) return { error: "The report could not be saved. Try again.", status: 502 } satisfies Failure;

  // The row exists before any email leaves, so nothing is sent untracked.
  const sent = await send(mail, input.image);
  const final = await db()
    .from("reports")
    .update({ email_status: sent.status, email_id: sent.id ?? null })
    .eq("id", saved.data.id)
    .select(COLUMNS)
    .single();
  const points = await db().rpc("add_points", { who: who.id, amount: POINTS.report });
  if (final.error) return { error: "The report was saved. Refresh to see it.", status: 502 } satisfies Failure;
  return {
    report: card(final.data),
    mail,
    classified: found.classified,
    earned: POINTS.report,
    points: (points.data as number | null) ?? null,
  };
}
