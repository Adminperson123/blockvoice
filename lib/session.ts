// Reporter passwords and sign-in tokens. Server only.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export function hashPassword(password: string, salt = randomBytes(16).toString("hex")) {
  return salt + ":" + scryptSync(password, salt, 32).toString("hex");
}

export function passwordMatches(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const given = scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function sign(id: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET is not set");
  return createHmac("sha256", secret).update(id).digest("hex");
}

export const tokenFor = (id: string) => id + "." + sign(id);

/** Ten US digits, or null when it is not a US phone number. */
export function usPhone(raw: string) {
  const digits = raw.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return /^[2-9]\d{9}$/.test(digits) ? digits : null;
}

const SPELLED: Record<string, string> = {
  st: "street", ave: "avenue", av: "avenue", blvd: "boulevard", dr: "drive", rd: "road", ln: "lane",
  ct: "court", pl: "place", hwy: "highway", pkwy: "parkway", apt: "unit", ste: "unit", suite: "unit",
  apartment: "unit", n: "north", s: "south", e: "east", w: "west", ca: "california",
};
/** One spelling of a home address, so "12 Oak St." and "12 oak street" match. Null without a street number. */
export function homeAddress(raw: string) {
  const words = raw
    .toLowerCase()
    .replace(/#/g, " unit ")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SPELLED[w] ?? w)
    .filter((w, i, all) => w !== all[i - 1]);
  return /^\d/.test(words[0] ?? "") && words.length >= 4 ? words.join(" ") : null;
}

/** What is stored instead of a phone number or home address: a keyed fingerprint, never the value. */
export const fingerprint = (kind: "phone" | "home", value: string) => sign(kind + ":" + value);

/** The reporter id inside a token, or null when the token was not issued here. */
export function reporterId(token: unknown): string | null {
  if (typeof token !== "string") return null;
  const [id, signature] = token.split(".");
  if (!id || !signature || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const expected = Buffer.from(sign(id));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected) ? id : null;
}
