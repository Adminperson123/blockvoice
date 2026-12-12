// Runs the three functions end to end against canned API replies. Nothing
// leaves this machine: the SDK's network layer is swapped for the fake below.
// This checks our loop and what we send; it does not prove the live API agrees.

import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { FAST_MODEL, MODEL, type ChatEvent, defaultTools, extract, runWithTools, streamChat } from "../lib/claude";

process.env.ANTHROPIC_API_KEY = "test-placeholder-not-a-real-key";

type Sent = { url: string; beta: string | null; body: Record<string, any> };

/** A fetch that answers each call with the next canned reply and records what was sent. */
function fakeApi(replies: Response[]) {
  const sent: Sent[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    sent.push({
      url: request.url,
      beta: request.headers.get("anthropic-beta"),
      body: JSON.parse(await request.text()),
    });
    const reply = replies.shift();
    assert.ok(reply, "the code made more API calls than expected");
    return reply;
  }) as typeof globalThis.fetch;
  return { fetch, sent };
}

function message(content: object[], stop_reason: string) {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: MODEL,
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  };
}

const json = (body: object) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

/** The same message as a server-sent event stream, the way the API streams it. */
function sse(content: any[], stop_reason: string) {
  const events: object[] = [
    { type: "message_start", message: { ...message([], stop_reason), stop_reason: null } },
  ];
  content.forEach((block, index) => {
    if (block.type === "text") {
      events.push({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
      for (const piece of block.text.match(/.{1,6}/gs) ?? []) {
        events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: piece } });
      }
    } else {
      events.push({ type: "content_block_start", index, content_block: { ...block, input: {} } });
      events.push({
        type: "content_block_delta",
        index,
        delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) },
      });
    }
    events.push({ type: "content_block_stop", index });
  });
  events.push({
    type: "message_delta",
    delta: { stop_reason, stop_sequence: null },
    usage: { output_tokens: 10 },
  });
  events.push({ type: "message_stop" });
  const body = events.map((e: any) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

const toolTurn = [
  { type: "text", text: "Let me check." },
  { type: "tool_use", id: "toolu_test", name: "get_current_time", input: { timezone: "Asia/Tokyo" } },
];
const finalTurn = [{ type: "text", text: "It is morning in Tokyo." }];
const ask = [{ role: "user" as const, content: "What time is it in Tokyo?" }];

test("streamChat streams text, runs the tool and reports it", async () => {
  const api = fakeApi([sse(toolTurn, "tool_use"), sse(finalTurn, "end_turn")]);
  const events: ChatEvent[] = [];
  for await (const event of await streamChat(ask, { tools: defaultTools, fetch: api.fetch })) {
    events.push(event);
  }

  const text = events.map((e) => (e.type === "text" ? e.text : "")).join("");
  assert.equal(text, "Let me check.It is morning in Tokyo.");
  assert.ok(events.filter((e) => e.type === "text").length > 2, "text arrives in pieces");

  const tools = events.filter((e) => e.type === "tool");
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, "get_current_time");
  assert.deepEqual(tools[0].input, { timezone: "Asia/Tokyo" });
  assert.match(tools[0].result ?? "", /\(Asia\/Tokyo\)$/);
  assert.equal(tools[0].isError, false);

  // What went to the API.
  assert.equal(api.sent.length, 2);
  const [first, second] = api.sent;
  assert.match(first.url, /\/v1\/messages/);
  assert.equal(first.body.model, MODEL);
  assert.equal(first.body.stream, true);
  assert.equal(first.body.thread, undefined);
  assert.equal(first.body.thinking, undefined);
  assert.equal(first.body.temperature, undefined);
  assert.deepEqual(first.body.output_config, { effort: "medium" });
  assert.equal(first.body.tools[0].name, "get_current_time");
  assert.equal(first.body.tools[0].eager_input_streaming, true);
  assert.equal(first.body.tools[0].input_schema.type, "object");
  if (MODEL === "claude-fable-5-2") {
    assert.equal(first.body.fallbacks, "default");
    assert.match(first.beta ?? "", /server-side-fallback-2026-07-01/);
  }
  // The second call carries the tool result back, in one user message.
  const tail = second.body.messages.slice(-2);
  assert.equal(tail[0].role, "assistant");
  assert.equal(tail[1].role, "user");
  assert.equal(tail[1].content[0].type, "tool_result");
  assert.equal(tail[1].content[0].tool_use_id, "toolu_test");
});

test("streamChat without tools is a plain streamed reply", async () => {
  const api = fakeApi([sse(finalTurn, "end_turn")]);
  const events: ChatEvent[] = [];
  for await (const event of await streamChat(ask, { model: FAST_MODEL, fetch: api.fetch })) {
    events.push(event);
  }
  assert.ok(events.every((e) => e.type === "text"));
  assert.equal(api.sent.length, 1);
  assert.equal(api.sent[0].body.model, FAST_MODEL);
  assert.equal(api.sent[0].body.stream, true);
  assert.equal(api.sent[0].body.tools, undefined);
  assert.equal(api.sent[0].body.fallbacks, undefined, "Haiku takes no fallbacks");
});

test("streamChat reports a refusal instead of running tools", async () => {
  const api = fakeApi([sse([], "refusal")]);
  const events: ChatEvent[] = [];
  for await (const event of await streamChat(ask, { tools: defaultTools, fetch: api.fetch })) {
    events.push(event);
  }
  assert.deepEqual(events, [{ type: "refusal" }]);
  assert.equal(api.sent.length, 1);
});

test("streamChat says when a reply hits the output cap", async () => {
  for (const tools of [defaultTools, []]) {
    const api = fakeApi([sse(finalTurn, "max_tokens")]);
    const events: ChatEvent[] = [];
    for await (const event of await streamChat(ask, { tools, maxTokens: 2000, fetch: api.fetch })) {
      events.push(event);
    }
    assert.equal(api.sent[0].body.max_tokens, 2000);
    assert.deepEqual(events.at(-1), { type: "truncated" });
  }
});

test("runWithTools loops until Claude is done", async () => {
  const api = fakeApi([json(message(toolTurn, "tool_use")), json(message(finalTurn, "end_turn"))]);
  const result = await runWithTools(ask, defaultTools, { fetch: api.fetch });
  assert.equal(result.text, "It is morning in Tokyo.");
  assert.deepEqual(result.toolCalls, [
    { name: "get_current_time", input: { timezone: "Asia/Tokyo" } },
  ]);
  assert.equal(api.sent.length, 2);
  assert.notEqual(api.sent[0].body.stream, true);
  assert.match(api.sent[1].body.messages.at(-1).content[0].content, /\(Asia\/Tokyo\)$/);
});

test("extract returns JSON checked against the zod schema", async () => {
  const Person = z.object({ name: z.string(), age: z.number() });
  const api = fakeApi([json(message([{ type: "text", text: '{"name":"Ada","age":36}' }], "end_turn"))]);
  assert.deepEqual(await extract("Ada is 36.", Person, { fetch: api.fetch }), { name: "Ada", age: 36 });

  // Defaults: the fast model, low effort and a small output cap.
  assert.equal(api.sent[0].body.model, FAST_MODEL);
  assert.equal(api.sent[0].body.max_tokens, 2000);
  assert.equal(api.sent[0].body.output_config.effort, "low");
  assert.equal(api.sent[0].body.fallbacks, undefined);

  // The caller can ask for the main model and more room.
  const big = fakeApi([json(message([{ type: "text", text: '{"name":"Ada","age":36}' }], "end_turn"))]);
  await extract("Ada is 36.", Person, { model: MODEL, maxTokens: 16000, fetch: big.fetch });
  assert.equal(big.sent[0].body.model, MODEL);
  assert.equal(big.sent[0].body.max_tokens, 16000);

  const format = api.sent[0].body.output_config.format;
  assert.equal(format.type, "json_schema");
  assert.deepEqual(Object.keys(format.schema.properties), ["name", "age"]);
  assert.equal(format.schema.additionalProperties, false);

  // A reply in the wrong shape is rejected, not passed through.
  const bad = fakeApi([json(message([{ type: "text", text: '{"name":"Ada"}' }], "end_turn"))]);
  await assert.rejects(extract("Ada is 36.", Person, { fetch: bad.fetch }));
});
