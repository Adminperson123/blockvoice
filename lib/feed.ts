// The public feed, and the checks reporters make on open reports.
import { db, photoUrl } from "./db";

// A report in words earns less; the reporter who adds its photo earns the most.
export const POINTS = { report: 10, check: 2, words: 5, photo: 15 };

export type Card = {
  id: string;
  kind: string;
  description: string;
  city: string;
  place: string;
  lat: number;
  lng: number;
  photo: string | null;
  status: "open" | "fixed";
  reportedAt: string;
  lastCheckedAt: string;
  fixedAt: string | null;
  reporter: string;
  checkedBy: string | null;
  emailTo: string | null;
  emailStatus: string;
  guidance: string | null;
  source: string | null;
};

type Row = {
  id: string;
  kind: string;
  description: string;
  city: string;
  place: string;
  lat: number;
  lng: number;
  photo_path: string | null;
  status: "open" | "fixed";
  reported_at: string;
  last_checked_at: string;
  fixed_at: string | null;
  email_to: string | null;
  email_status: string;
  guidance: string | null;
  source: string | null;
  reporter: { name: string } | null;
  checker: { name: string } | null;
};

export const COLUMNS =
  "id, kind, description, city, place, lat, lng, photo_path, status, reported_at, last_checked_at, fixed_at, email_to, email_status, guidance, source, reporter:reporters!reports_reporter_id_fkey(name), checker:reporters!reports_last_checked_by_fkey(name)";

export function card(row: unknown): Card {
  const r = row as Row;
  return {
    id: r.id,
    kind: r.kind,
    description: r.description,
    city: r.city,
    place: r.place,
    lat: r.lat,
    lng: r.lng,
    photo: r.photo_path ? photoUrl(r.photo_path) : null,
    status: r.status,
    reportedAt: r.reported_at,
    lastCheckedAt: r.last_checked_at,
    fixedAt: r.fixed_at,
    reporter: r.reporter?.name ?? "A reporter",
    checkedBy: r.checker?.name ?? null,
    emailTo: r.email_to,
    emailStatus: r.email_status,
    guidance: r.guidance,
    source: r.source,
  };
}

/** Open reports first, the longest open at the top. Then the fixed ones. */
export function longestOpenFirst(cards: Card[]) {
  const open = cards.filter((c) => c.status === "open").sort((a, b) => a.reportedAt.localeCompare(b.reportedAt));
  const fixed = cards
    .filter((c) => c.status === "fixed")
    .sort((a, b) => (b.fixedAt ?? "").localeCompare(a.fixedAt ?? ""));
  return [...open, ...fixed];
}

export async function feed() {
  const [reports, top] = await Promise.all([
    db().from("reports").select(COLUMNS).order("reported_at", { ascending: true }).limit(300),
    db().from("reporters").select("name, points").order("points", { ascending: false }).limit(10),
  ]);
  if (reports.error || top.error) throw new Error("The feed could not be read");
  return {
    reports: longestOpenFirst(reports.data.map(card)),
    reporters: top.data as { name: string; points: number }[],
  };
}

/**
 * A reporter looked at a report again: still there, or fixed. The database
 * stores the check, works out the status and pays the points in one step
 * (record_check in supabase/schema.sql), so two requests cannot be paid twice
 * and one reporter alone cannot mark someone else's report as fixed.
 */
export async function check(who: { id: string }, id: string, stillThere: boolean) {
  const done = await db().rpc("record_check", { report: id, who: who.id, still: stillThere });
  if (done.error) throw new Error("The check could not be saved");
  const result = done.data as { found: boolean; earned?: number; points?: number | null };
  if (!result.found) return null;
  const row = await db().from("reports").select(COLUMNS).eq("id", id).single();
  if (row.error) throw new Error("The check could not be read back");
  return { report: card(row.data), earned: result.earned ?? 0, points: result.points ?? null };
}
