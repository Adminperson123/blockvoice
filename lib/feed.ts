// The public feed, and the checks reporters make on open reports.
import { db, photoUrl } from "./db";

export const POINTS = { report: 10, check: 2 };

export type Card = {
  id: string;
  kind: string;
  description: string;
  city: string;
  place: string;
  lat: number;
  lng: number;
  photo: string;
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
  photo_path: string;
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
    photo: photoUrl(r.photo_path),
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

/** A reporter looked at a report again: still there, or fixed. */
export async function check(who: { id: string }, id: string, stillThere: boolean) {
  const now = new Date().toISOString();
  const day = new Date(Date.now() - 86400000).toISOString();
  const earlier = await db()
    .from("checks")
    .select("id", { count: "exact", head: true })
    .eq("report_id", id)
    .eq("reporter_id", who.id)
    .gte("created_at", day);
  const updated = await db()
    .from("reports")
    .update({
      status: stillThere ? "open" : "fixed",
      fixed_at: stillThere ? null : now,
      last_checked_at: now,
      last_checked_by: who.id,
    })
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle();
  if (updated.error) throw new Error("The check could not be saved");
  if (!updated.data) return null;
  await db().from("checks").insert({ report_id: id, reporter_id: who.id, still_there: stillThere });
  // One paid check per reporter, per report, per day.
  const earned = earlier.count ? 0 : POINTS.check;
  const points = earned ? await db().rpc("add_points", { who: who.id, amount: earned }) : null;
  return { report: card(updated.data), earned, points: (points?.data as number | null) ?? null };
}
