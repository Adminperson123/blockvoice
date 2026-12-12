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
  totalRequestsPerMinute: 300, // every caller together, per server instance
  wrongPasscodesPerMinute: 30, // every caller together, per server instance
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

// Two counters that do not depend on the caller's address, so a caller who
// fakes an address still runs into them: every request together, and every
// wrong passcode together.
type Counter = { count: number; resetAt: number };
const total: Counter = { count: 0, resetAt: 0 };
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
 * On Vercel that is x-vercel-forwarded-for (then x-real-ip): Vercel sets both
 * itself. Elsewhere, the LAST address in x-forwarded-for is the one the nearest
 * proxy added; the first one is whatever the caller typed, so it is never used.
 * Callers without any of these share one bucket.
 */
export function clientIp(request: Request): string {
  const last = (value: string | null) => value?.split(",").pop()?.trim() || "";
  return (
    last(request.headers.get("x-vercel-forwarded-for")) ||
    request.headers.get("x-real-ip")?.trim() ||
    last(request.headers.get("x-forwarded-for")) ||
    "unknown"
  );
}

// ---------------------------------------------------------------------------
// Passcode: only when DEMO_PASSCODE is set. The browser sends it in the
// x-demo-passcode header. Hashing both sides first gives equal lengths, so
// the comparison takes the same time whatever was sent.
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

// ---------------------------------------------------------------------------
// guard: call first in every API route. Returns a response to send back, or
// null when the request may go on. Wrong passcodes count toward the limit.
// ---------------------------------------------------------------------------

export function guard(request: Request, now: number = Date.now()): Response | null {
  const tooMany = (seconds: number) =>
    Response.json(
      { error: `Too many requests. Try again in ${seconds} seconds.` },
      { status: 429, headers: { "Retry-After": String(seconds) } },
    );

  const limit = checkRateLimit(clientIp(request), now);
  if (!limit.ok) return tooMany(limit.retryAfterSeconds);
  if (bump(total, now) > LIMITS.totalRequestsPerMinute) return tooMany(secondsLeft(total, now));

  if (!passcodeOk(request.headers.get(PASSCODE_HEADER))) {
    // Guessing is capped for everyone together, whatever address each guess claims.
    if (wrongPasscodes.resetAt > now && wrongPasscodes.count >= LIMITS.wrongPasscodesPerMinute) {
      return tooMany(secondsLeft(wrongPasscodes, now));
    }
    bump(wrongPasscodes, now);
    return Response.json({ error: "This demo needs a passcode" }, { status: 401 });
  }
  return null;
}
