// Runs with `npm test`. No network. Checks the guards in lib/guard.ts and
// that both routes use them.

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  ChatBody,
  ExtractBody,
  LIMITS,
  badRequest,
  checkRateLimit,
  clientIp,
  guard,
  passcodeOk,
  resetRateLimit,
} from "../lib/guard";
import { POST as chatRoute } from "../app/api/chat/route";
import { POST as extractRoute } from "../app/api/extract/route";

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

const user = (content: string) => ({ role: "user", content });
const firstError = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message;

beforeEach(() => {
  resetRateLimit();
  delete process.env.DEMO_PASSCODE;
  delete process.env.ANTHROPIC_API_KEY;
});

// --- size caps -------------------------------------------------------------

test("the limits are the agreed ones", () => {
  assert.deepEqual(LIMITS, {
    messages: 40,
    messageChars: 8000,
    totalChars: 32000,
    extractChars: 20000,
    requestsPerMinute: 20,
    totalRequestsPerMinute: 300,
    minPasscodeChars: 12,
    wrongPasscodesPerMinute: 600,
  });
});

test("chat accepts a request at the caps", () => {
  const forty = Array.from({ length: 40 }, () => user("x".repeat(800))); // 32,000 in total
  assert.equal(ChatBody.safeParse({ messages: forty }).success, true);
  assert.equal(ChatBody.safeParse({ messages: [user("x".repeat(8000))] }).success, true);
  assert.equal(
    ChatBody.safeParse({ messages: [user("Hi"), { role: "assistant", content: "Hello" }] }).success,
    true,
  );
});

test("chat rejects more than 40 messages", () => {
  const result = ChatBody.safeParse({ messages: Array.from({ length: 41 }, () => user("x")) });
  assert.equal(result.success, false);
  assert.match(firstError(result) ?? "", /at most 40 messages/);
});

test("chat rejects a message over 8,000 characters", () => {
  const result = ChatBody.safeParse({ messages: [user("x".repeat(8001))] });
  assert.equal(result.success, false);
  assert.match(firstError(result) ?? "", /at most 8,000 characters/);
});

test("chat rejects more than 32,000 characters in total", () => {
  const result = ChatBody.safeParse({
    messages: [...Array.from({ length: 4 }, () => user("x".repeat(8000))), user("x")],
  });
  assert.equal(result.success, false);
  assert.match(firstError(result) ?? "", /32,000 characters in total/);
});

test("chat accepts only the roles user and assistant", () => {
  for (const role of ["system", "tool", "developer", "", 1, null]) {
    const result = ChatBody.safeParse({ messages: [{ role, content: "Hi" }] });
    assert.equal(result.success, false, `role ${JSON.stringify(role)} must be rejected`);
    assert.match(firstError(result) ?? "", /"user" or "assistant"/);
  }
});

test("chat rejects bodies of the wrong shape", () => {
  for (const body of [null, "hi", {}, { messages: [] }, { messages: "hi" }, { messages: [user("")] },
    { messages: [{ role: "user", content: [{ type: "text", text: "Hi" }] }] }]) {
    assert.equal(ChatBody.safeParse(body).success, false, JSON.stringify(body));
  }
});

test("extract caps the text at 20,000 characters", () => {
  assert.equal(ExtractBody.safeParse({ text: "x".repeat(20000) }).success, true);
  const result = ExtractBody.safeParse({ text: "x".repeat(20001) });
  assert.equal(result.success, false);
  assert.match(firstError(result) ?? "", /at most 20,000 characters/);
  for (const body of [null, {}, { text: "" }, { text: 5 }]) {
    assert.equal(ExtractBody.safeParse(body).success, false, JSON.stringify(body));
  }
});

test("badRequest is a 400 with a JSON error", async () => {
  const result = ExtractBody.safeParse({ text: "x".repeat(20001) });
  assert.ok(!result.success);
  const response = badRequest(result.error);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "The text can be at most 20,000 characters" });
});

test("both routes answer 400 over the caps, before any call to Claude", async () => {
  const chat = await chatRoute(post("/api/chat", { messages: [user("x".repeat(8001))] }));
  assert.equal(chat.status, 400);
  assert.deepEqual(await chat.json(), { error: "A message can be at most 8,000 characters" });

  const system = await chatRoute(post("/api/chat", { messages: [{ role: "system", content: "x" }] }));
  assert.equal(system.status, 400);

  const extract = await extractRoute(post("/api/extract", { text: "x".repeat(20001) }));
  assert.equal(extract.status, 400);
  assert.deepEqual(await extract.json(), { error: "The text can be at most 20,000 characters" });
});

// --- rate limit ------------------------------------------------------------

test("the rate limit allows 20 requests a minute per IP, then blocks", () => {
  const start = 1_000_000;
  for (let i = 0; i < 20; i++) assert.equal(checkRateLimit("1.1.1.1", start + i).ok, true);
  const blocked = checkRateLimit("1.1.1.1", start + 30_000);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.retryAfterSeconds, 30);

  assert.equal(checkRateLimit("2.2.2.2", start + 30_000).ok, true, "other IPs are not affected");
  assert.equal(checkRateLimit("1.1.1.1", start + 59_999).ok, false);
  assert.equal(checkRateLimit("1.1.1.1", start + 60_000).ok, true, "the window resets after a minute");
});

test("clientIp reads the address the host reports", () => {
  const withHeaders = (headers: Record<string, string>) => new Request("http://localhost/", { headers });
  // The first address in x-forwarded-for is whatever the caller typed: never used.
  assert.equal(clientIp(withHeaders({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" }), false), "10.0.0.1");
  // Off Vercel, the Vercel headers could be typed by the caller: ignored.
  assert.equal(clientIp(withHeaders({ "x-vercel-forwarded-for": "7.7.7.7", "x-real-ip": "8.8.8.8" }), false), "unknown");
  // On Vercel, the host's own header wins over anything the caller sends.
  assert.equal(clientIp(withHeaders({ "x-vercel-forwarded-for": "7.7.7.7", "x-forwarded-for": "1.2.3.4", "x-real-ip": "8.8.8.8" }), true), "7.7.7.7");
  assert.equal(clientIp(withHeaders({ "x-real-ip": "8.8.8.8" }), true), "8.8.8.8");
  assert.equal(clientIp(withHeaders({}), true), "unknown");
});

test("callers without the passcode cannot use up the cap on everyone together", () => {
  process.env.DEMO_PASSCODE = "open-sesame-2026";
  const from = (i: number) => `10.1.${Math.floor(i / 250)}.${i % 250}`;
  for (let i = 0; i < 400; i++) {
    assert.equal(guard(post("/api/chat", {}, { "x-forwarded-for": from(i), "x-demo-passcode": "guess" }), 1_000)?.status, 401);
  }
  assert.equal(guard(post("/api/chat", {}, { "x-forwarded-for": "10.9.9.9", "x-demo-passcode": "open-sesame-2026" }), 1_000), null);
});

test("600 wrong passcodes in a minute stop every passcode try until the minute is over", () => {
  process.env.DEMO_PASSCODE = "open-sesame-2026";
  const from = (i: number) => `10.4.${Math.floor(i / 250)}.${i % 250}`;
  const tryCode = (i: number, code: string, now: number) => guard(post("/api/chat", {}, { "x-forwarded-for": from(i), "x-demo-passcode": code }), now);
  for (let i = 0; i < 600; i++) assert.equal(tryCode(i, "guess", 2_000)?.status, 401);
  assert.equal(tryCode(600, "guess", 2_000)?.status, 429);
  assert.equal(tryCode(601, "open-sesame-2026", 2_000)?.status, 429, "the right passcode is not tried either");
  assert.equal(tryCode(602, "open-sesame-2026", 2_000 + 60_000), null, "open again after a minute");
});

test("a DEMO_PASSCODE shorter than 12 characters is refused for everyone, right passcode included", async () => {
  process.env.DEMO_PASSCODE = "short";
  const res = guard(post("/api/chat", {}, { "x-forwarded-for": "10.3.0.1", "x-demo-passcode": "short" }));
  assert.equal(res?.status, 503);
  assert.match((await res!.json()).error, /at least 12 characters/);
});

test("every caller together is capped at 300 requests a minute", () => {
  const call = (i: number, now: number) => guard(post("/api/chat", {}, { "x-forwarded-for": `10.2.${Math.floor(i / 250)}.${i % 250}` }), now);
  for (let i = 0; i < 300; i++) assert.equal(call(i, 5_000), null);
  assert.equal(call(300, 5_000)?.status, 429);
  assert.equal(call(301, 5_000 + 60_000), null, "the window resets after a minute");
});

test("guard answers 429 with a clear message once the limit is hit", async () => {
  const request = () => post("/api/chat", {}, { "x-forwarded-for": "3.3.3.3" });
  for (let i = 0; i < 20; i++) assert.equal(guard(request()), null);
  const blocked = guard(request());
  assert.equal(blocked?.status, 429);
  assert.match(blocked?.headers.get("retry-after") ?? "", /^\d+$/);
  assert.match((await blocked?.json()).error, /^Too many requests\. Try again in \d+ seconds\.$/);
  assert.equal(guard(post("/api/chat", {}, { "x-forwarded-for": "4.4.4.4" })), null);
});

test("the two routes share one limit", async () => {
  const from = { "x-forwarded-for": "5.5.5.5" };
  for (let i = 0; i < 10; i++) {
    assert.equal((await chatRoute(post("/api/chat", {}, from))).status, 400);
    assert.equal((await extractRoute(post("/api/extract", {}, from))).status, 400);
  }
  assert.equal((await chatRoute(post("/api/chat", {}, from))).status, 429);
  assert.equal((await extractRoute(post("/api/extract", {}, from))).status, 429);
});

// --- passcode --------------------------------------------------------------

test("passcodeOk: no passcode set means the demo is open", () => {
  assert.equal(passcodeOk(null, undefined), true);
  assert.equal(passcodeOk(null, ""), true);
  assert.equal(passcodeOk("anything", undefined), true);
});

test("passcodeOk: with a passcode set, only an exact match passes", () => {
  assert.equal(passcodeOk("open-sesame-2026", "open-sesame-2026"), true);
  for (const given of [null, "", "open-sesam", "open-sesame ", "OPEN-SESAME", "x".repeat(5000)]) {
    assert.equal(passcodeOk(given, "open-sesame-2026"), false, JSON.stringify(given?.slice(0, 20)));
  }
});

test("passcodeOk reads DEMO_PASSCODE from the environment", () => {
  assert.equal(passcodeOk(null), true);
  process.env.DEMO_PASSCODE = "open-sesame-2026";
  assert.equal(passcodeOk(null), false);
  assert.equal(passcodeOk("open-sesame-2026"), true);
});

test("with DEMO_PASSCODE set, both routes answer 401 without the right header", async () => {
  process.env.DEMO_PASSCODE = "open-sesame-2026";
  const body = { messages: [user("Hi")] };

  const none = await chatRoute(post("/api/chat", body));
  assert.equal(none.status, 401);
  assert.deepEqual(await none.json(), { error: "This demo needs a passcode" });

  const wrong = await chatRoute(post("/api/chat", body, { "x-demo-passcode": "guess" }));
  assert.equal(wrong.status, 401);
  assert.equal((await extractRoute(post("/api/extract", { text: "Hi" }))).status, 401);

  // The right passcode gets past the guard. The next stop is the missing API key.
  const right = await chatRoute(post("/api/chat", body, { "x-demo-passcode": "open-sesame-2026" }));
  assert.equal(right.status, 500);
  assert.deepEqual(await right.json(), { error: "ANTHROPIC_API_KEY is not set" });
  const extract = await extractRoute(post("/api/extract", { text: "Hi" }, { "x-demo-passcode": "open-sesame-2026" }));
  assert.equal(extract.status, 500);
});

test("without DEMO_PASSCODE nothing changes", async () => {
  const response = await chatRoute(post("/api/chat", { messages: [user("Hi")] }));
  assert.equal(response.status, 500); // straight to the missing API key
});

test("wrong passcodes count toward the rate limit", () => {
  process.env.DEMO_PASSCODE = "open-sesame-2026";
  const guess = () => guard(post("/api/chat", {}, { "x-forwarded-for": "6.6.6.6", "x-demo-passcode": "guess" }));
  for (let i = 0; i < 20; i++) assert.equal(guess()?.status, 401);
  assert.equal(guess()?.status, 429);
});
