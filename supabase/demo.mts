// Fills the public feed with example reports, each marked Demo on the screen.
// Run: node --env-file=.env.local node_modules/.bin/tsx supabase/demo.mts <folder of photos>
// Running it again replaces the earlier examples. Photos are from Wikimedia Commons.
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { db } from "../lib/db";
import { hashPassword } from "../lib/session";

const NAME = "BlockVoice demo";
const hours = (n: number) => new Date(Date.now() - n * 3600000).toISOString();
const by = { nola: "Infrogmation of New Orleans", la: "Downtowngal" };

// file, kind, city, place, lat, lng, hours open, what it shows, photo credit, hours it took to fix
const examples: [string, string, string, string, number, number, number, string, string, number?][] = [
  ["sidewalk-9.jpg", "Broken sidewalk", "Los Angeles", "South Hill Street near West 7th Street, Downtown", 34.0462, -118.2553, 93 * 24, "Sidewalk slabs lifted and cracked across the full width.", by.la + ", CC BY-SA 4.0"],
  ["pothole-4.jpg", "Pothole", "Los Angeles", "West 6th Street near South Alvarado Street, Westlake", 34.0597, -118.2752, 41 * 24, "Deep pothole in the right lane.", by.nola + ", CC BY-SA 2.5"],
  ["graffiti-6.jpg", "Graffiti", "Los Angeles", "East 1st Street near South Mission Road, Boyle Heights", 34.0489, -118.2261, 19 * 24, "Graffiti across a stone wall facing the street.", "Michael Gaylard, CC BY 4.0"],
  ["graffiti-7.jpg", "Graffiti", "Los Angeles", "Sunset Boulevard near Echo Park Avenue, Echo Park", 34.0776, -118.2587, 5 * 24, "Graffiti on a rock face beside the road.", "BLMUtah, public domain"],
  ["pothole-3.jpg", "Pothole", "Los Angeles", "South Vermont Avenue near West Adams Boulevard, West Adams", 34.0327, -118.2917, 16, "Pothole wide enough to catch a wheel.", by.nola + ", CC BY-SA 2.5"],
  ["sidewalk-10.jpg", "Broken sidewalk", "Irvine", "Culver Drive near Walnut Avenue", 33.7003, -117.7947, 2 * 24, "Raised sidewalk slab, a trip hazard.", by.la + ", CC BY-SA 4.0"],
  ["pothole-1.jpg", "Pothole", "Los Angeles", "North Broadway near West College Street, Chinatown", 34.0642, -118.2378, 3, "Pothole at the kerb, filling with litter.", by.nola + ", CC BY-SA 4.0"],
  ["sidewalk-11.jpg", "Broken sidewalk", "Los Angeles", "South Spring Street near West 5th Street, Downtown", 34.0479, -118.2499, 30 * 24, "Cracked sidewalk outside a shop front.", by.la + ", CC BY-SA 4.0", 12 * 24],
];

const folder = process.argv[2];
if (!folder) throw new Error("Give the folder that holds the demo photos");
const found = await db().from("reporters").select("id").eq("name", NAME).maybeSingle();
const who =
  found.data?.id ??
  (await db().from("reporters").insert({ name: NAME, password_hash: hashPassword(randomUUID()) }).select("id").single()).data?.id;
if (!who) throw new Error("The demo reporter could not be made");

const old = await db().from("reports").select("id, photo_path").eq("reporter_id", who);
if (old.data?.length) {
  await db().from("checks").delete().in("report_id", old.data.map((r) => r.id));
  await db().from("reports").delete().eq("reporter_id", who);
  await db().storage.from("photos").remove(old.data.map((r) => r.photo_path));
}

for (const [file, kind, city, place, lat, lng, open, shows, credit, fixedAfter] of examples) {
  const path = "demo-" + randomUUID() + ".jpg";
  const stored = await db().storage.from("photos").upload(path, await readFile(join(folder, file)), { contentType: "image/jpeg" });
  if (stored.error) throw new Error(file + ": " + stored.error.message);
  const fixedAt = fixedAfter ? hours(open - fixedAfter) : null;
  const saved = await db().from("reports").insert({
    reporter_id: who,
    kind,
    city,
    place,
    lat,
    lng,
    photo_path: path,
    description: "Demo report. " + shows + " Photo: " + credit + ", Wikimedia Commons.",
    status: fixedAt ? "fixed" : "open",
    reported_at: hours(open),
    last_checked_at: fixedAt ?? hours(Math.min(open, 20) / 2),
    fixed_at: fixedAt,
    email_status: "demo",
  });
  if (saved.error) throw new Error(file + ": " + saved.error.message);
  console.log("added", kind, city, fixedAt ? "fixed" : "open " + Math.round(open / 24) + " d");
}
