// The shared database. Server only: the service key never reaches the browser.
// The names are this app's own, so a SUPABASE_URL left in a shell or a shared
// environment can never point it at another project's data.
import { createClient } from "@supabase/supabase-js";
import { reporterId } from "./session";

export function db() {
  const url = process.env.BLOCKVOICE_DB_URL;
  const key = process.env.BLOCKVOICE_DB_KEY;
  if (!url || !key) throw new Error("The database is not set up");
  return createClient(url, key, { auth: { persistSession: false } });
}

export const photoUrl = (path: string) =>
  process.env.BLOCKVOICE_DB_URL + "/storage/v1/object/public/photos/" + path;

/** The signed-in reporter behind a token, or null. */
export async function reporter(token: unknown) {
  const id = reporterId(token);
  if (!id) return null;
  const { data } = await db().from("reporters").select("id, name, points").eq("id", id).maybeSingle();
  return data as { id: string; name: string; points: number } | null;
}
