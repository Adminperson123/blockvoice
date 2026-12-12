// Runs with `npm test`. No network: these only check what happens before a
// request would be sent.

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { z } from "zod";
import {
  FAST_MODEL,
  MISSING_KEY_MESSAGE,
  MODEL,
  defaultTools,
  describeError,
  extract,
  getCurrentTime,
  runWithTools,
  streamChat,
} from "../lib/claude";
import { POST as chatRoute } from "../app/api/chat/route";
import { POST as extractRoute } from "../app/api/extract/route";

const hello = [{ role: "user" as const, content: "Hello" }];
const missingKey = { name: "MissingApiKeyError", message: MISSING_KEY_MESSAGE };

beforeEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
});

test("the missing-key message is the one the routes promise", () => {
  assert.equal(MISSING_KEY_MESSAGE, "ANTHROPIC_API_KEY is not set");
  assert.deepEqual(describeError(new Error("x")), { status: 500, message: "x" });
});

test("streamChat rejects when ANTHROPIC_API_KEY is unset", async () => {
  await assert.rejects(streamChat(hello), missingKey);
});

test("runWithTools rejects when ANTHROPIC_API_KEY is unset", async () => {
  await assert.rejects(runWithTools(hello), missingKey);
});

test("extract rejects when ANTHROPIC_API_KEY is unset", async () => {
  await assert.rejects(extract("Hello", z.object({ greeting: z.string() })), missingKey);
});

test("an empty ANTHROPIC_API_KEY counts as unset", async () => {
  process.env.ANTHROPIC_API_KEY = "";
  await assert.rejects(streamChat(hello), missingKey);
});

test("the model ids are set", () => {
  assert.equal(FAST_MODEL, "claude-haiku-5-5");
  assert.equal(MODEL, process.env.CLAUDE_MODEL || "claude-fable-5-2");
});

test("the zod tool converts to a valid tool definition", async () => {
  assert.deepEqual(defaultTools, [getCurrentTime]);

  // What the API receives: JSON drops the local run() and parse() functions.
  const { run, parse } = getCurrentTime;
  const definition = JSON.parse(JSON.stringify(getCurrentTime));
  assert.deepEqual(definition, {
    type: "custom",
    name: "get_current_time",
    description: definition.description,
    eager_input_streaming: true,
    input_schema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {
        timezone: {
          type: "string",
          description: 'IANA time zone such as "America/Los_Angeles". Defaults to UTC.',
        },
      },
      additionalProperties: false,
    },
  });
  assert.match(definition.name, /^[a-zA-Z0-9_-]{1,64}$/);
  assert.ok(definition.description.length > 20);

  // The tool checks its input with zod, then runs.
  assert.throws(() => parse({ timezone: 42 }));
  assert.match(String(await run(parse({ timezone: "Asia/Tokyo" }))), /\(Asia\/Tokyo\)$/);
  assert.match(String(await run({ timezone: "Nowhere/Land" })), /Unknown time zone/);
});

const post = (url: string, body: unknown) =>
  new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

test("POST /api/chat answers 500 with a JSON error when the key is missing", async () => {
  const response = await chatRoute(post("http://localhost/api/chat", { messages: hello }));
  assert.equal(response.status, 500);
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
  assert.deepEqual(await response.json(), { error: "ANTHROPIC_API_KEY is not set" });
});

test("POST /api/extract answers 500 with a JSON error when the key is missing", async () => {
  const response = await extractRoute(post("http://localhost/api/extract", { text: "Hello" }));
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "ANTHROPIC_API_KEY is not set" });
});

test("the routes answer 400 to a body they cannot use", async () => {
  assert.equal((await chatRoute(post("http://localhost/api/chat", { messages: [] }))).status, 400);
  assert.equal((await extractRoute(post("http://localhost/api/extract", {}))).status, 400);
});
