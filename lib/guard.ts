// Small guards for the API routes, so a public demo link is not an open door
// to the API key: request size caps, a per-IP rate limit and an optional
// passcode. This is a demo guard, not real protection. For anything that
// stays online after the event, add real auth and a real rate limiter.

import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const LIMITS = {
  messages: 40, // messages in one chat request
  messageChars: 8_000, // characters in one message
  totalChars: 32_000, // characters in the whole chat request
  extractChars: 20_000, // characters of text sent to /api/extract
  requestsPerMinute: 20, // per IP, both routes together
  totalRequestsPerMinute: 300, // every caller who got past the passcode, per server instance
  minPasscodeChars: 12, // a DEMO_PASSCODE shorter than this is refused
  wrongPasscodesPerMinute: 600, // every caller together; past it, no passcode is tried for the rest of the minute
};

// ---------------------------------------------------------------------------
// Size caps: the request bodies the routes accept. Anything else is a 400.
// ---------------------------------------------------------------------------

export const ChatBody = z.object(
  {
    messages: z
      .array(
        z.object(
          {
            role: z.enum(["user", "assistant"], 'Each message role must be "user" or "assistant"'),
            content: z
              .string("Each message needs text in content")
              .min(1, "A message cannot be empty")
              .max(LIMITS.messageChars, "A message can be at most 8,000 characters"),
          },
          "Each message must look like { role, content }",
        ),
        "Send { messages: [{ role, content }] }",
      )
      .min(1, "Send at least one message")
      .max(LIMITS.messages, "A chat can be at most 40 messages. Start a new chat.")
      .refine(
        (messages) => messages.reduce((sum, m) => sum + m.content.length, 0) <= LIMITS.totalChars,
        "A chat can be at most 32,000 characters in total. Start a new chat.",
      ),
  },
  "Send { messages: [{ role, content }] }",
);

export const ExtractBody = z.object(
  {
    text: z
      .string("Send { text } with some text in it")
      .min(1, "Send { text } with some text in it")
      .max(LIMITS.extractChars, "The text can be at most 20,000 characters"),
  },
  "Send { text } with some text in it",
);

/** 400 with the first thing that is wrong with the body. */
export function badRequest(error: z.ZodError): Response {
  return Response.json({ error: error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
}

/** The JSON body, or null when it is larger than max bytes or not JSON. */
export async function jsonBody(request: Request, max: number): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > max) return null;
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let raw = "";
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    raw += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(raw + decoder.decode());
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Rate limit: 20 requests per minute per IP, counted in memory. Each server
// instance keeps its own count and forgets it on restart, so on Vercel the
// real limit is looser than the number says.
// ---------------------------------------------------------------------------

const WINDOW_MS = 60_000;
const hits = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(
  ip: string,
  now: number = Date.now(),
): { ok: boolean; retryAfterSeconds: number } {
  if (hits.size > 5_000) {
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
  }
  let entry = hits.get(ip);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + WINDOW_MS };
    hits.set(ip, entry);
  }
  entry.count += 1;
  return {
    ok: entry.count <= LIMITS.requestsPerMinute,
    retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
  };
}

// One counter that does not depend on the caller's address: every request that
// got past the passcode, together. It bounds what the API key can spend in a
// minute. Callers without the passcode never touch it, so they cannot use it
// to lock everyone else out.
type Counter = { count: number; resetAt: number };
const total: Counter = { count: 0, resetAt: 0 };
// Wrong passcodes from everyone together. The number is high on purpose: a
// handful of wrong guesses must not close the demo, but a guessing run from
// many addresses is held to this many tries a minute.
const wrongPasscodes: Counter = { count: 0, resetAt: 0 };

function bump(counter: Counter, now: number): number {
  if (counter.resetAt <= now) {
    counter.count = 0;
    counter.resetAt = now + WINDOW_MS;
  }
  counter.count += 1;
  return counter.count;
}

const secondsLeft = (counter: Counter, now: number) => Math.max(1, Math.ceil((counter.resetAt - now) / 1000));

/** For tests. */
export function resetRateLimit(): void {
  hits.clear();
  total.count = 0;
  total.resetAt = 0;
  wrongPasscodes.count = 0;
  wrongPasscodes.resetAt = 0;
}

/**
 * The caller's IP from a header the host writes, not one the caller can send.
 * On Vercel (process.env.VERCEL is set there) that is x-vercel-forwarded-for,
 * then x-real-ip: Vercel sets both itself. Anywhere else those two could be
 * typed by the caller, so only the LAST address in x-forwarded-for is used:
 * the one the nearest proxy added. Callers without one share one bucket.
 */
export function clientIp(request: Request, onVercel: boolean = !!process.env.VERCEL): string {
  const last = (value: string | null) => value?.split(",").pop()?.trim() || "";
  if (onVercel) {
    const fromHost = last(request.headers.get("x-vercel-forwarded-for")) || request.headers.get("x-real-ip")?.trim();
    if (fromHost) return fromHost;
  }
  return last(request.headers.get("x-forwarded-for")) || "unknown";
}

// ---------------------------------------------------------------------------
// Passcode: only when DEMO_PASSCODE is set. The browser sends it in the
// x-demo-passcode header. Hashing both sides first gives equal lengths, so
// the comparison takes the same time whatever was sent.
//
// Guessing is stopped first by the passcode's length: a DEMO_PASSCODE shorter
// than 12 characters is refused outright. Use a long random one. Guesses are
// slowed by the per-IP limit, and held to 600 a minute from everyone together:
// past that, no passcode is tried at all until the minute is over (the right
// one included, or the cap would stop nothing).
// ---------------------------------------------------------------------------

export const PASSCODE_HEADER = "x-demo-passcode";

export function passcodeOk(
  given: string | null,
  expected: string | undefined = process.env.DEMO_PASSCODE,
): boolean {
  if (!expected) return true; // no passcode set: the demo is open
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given ?? ""), digest(expected));
}

/** A passcode is set but too short to resist guessing. */
export function passcodeTooShort(expected: string | undefined = process.env.DEMO_PASSCODE): boolean {
  return !!expected && expected.length < LIMITS.minPasscodeChars;
}

// ---------------------------------------------------------------------------
// guard: call first in every API route. Returns a response to send back, or
// null when the request may go on. Order: the per-IP limit (wrong passcodes
// count toward it), the passcode, then the cap on everyone together.
// ---------------------------------------------------------------------------

export function guard(request: Request, now: number = Date.now()): Response | null {
  const tooMany = (seconds: number) =>
    Response.json(
      { error: `Too many requests. Try again in ${seconds} seconds.` },
      { status: 429, headers: { "Retry-After": String(seconds) } },
    );

  const limit = checkRateLimit(clientIp(request), now);
  if (!limit.ok) return tooMany(limit.retryAfterSeconds);

  if (passcodeTooShort()) {
    return Response.json(
      { error: `DEMO_PASSCODE must be at least ${LIMITS.minPasscodeChars} characters. Set a longer one and deploy again.` },
      { status: 503 },
    );
  }
  if (process.env.DEMO_PASSCODE) {
    if (wrongPasscodes.resetAt > now && wrongPasscodes.count >= LIMITS.wrongPasscodesPerMinute) {
      return tooMany(secondsLeft(wrongPasscodes, now));
    }
    if (!passcodeOk(request.headers.get(PASSCODE_HEADER))) {
      bump(wrongPasscodes, now);
      return Response.json({ error: "This demo needs a passcode" }, { status: 401 });
    }
  }

  if (bump(total, now) > LIMITS.totalRequestsPerMinute) return tooMany(secondsLeft(total, now));
  return null;
}
