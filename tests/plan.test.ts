import assert from "node:assert/strict";
import { test } from "node:test";
import { makePlan, official } from "../lib/plan";
import { POST } from "../app/api/plan/route";

test("plan route guards passcode and rejects oversized input before checking keys", async () => {
  const send = (business: string) =>
    POST(
      new Request("https://example.org/api/plan", {
        method: "POST",
        body: JSON.stringify({ business, city: "Anaheim" }),
      }),
    );
  process.env.DEMO_PASSCODE = "offline-example-only";
  assert.equal((await send("Salon")).status, 401);
  delete process.env.DEMO_PASSCODE;
  delete process.env.TAVILY_API_KEY;
  assert.equal((await send("x".repeat(91))).status, 400);
  assert.match(await (await send("Salon")).text(), /TAVILY_API_KEY/);
});

test("Claude searches, reads, then returns only sourced details", async () => {
  assert.equal(official("https://city.gov.example.org"), false);
  process.env.ANTHROPIC_API_KEY = "offline-placeholder";
  const url = "https://example.gov/form";
  const step = {
    source: 0,
    title: "Business license",
    office: "City Hall",
    requirement: "Apply here.",
    form: "A-42",
    cost: "$600",
    timing: "2 days",
    phone: "555-555-0101",
  };
  const replies = [
    {
      type: "tool_use",
      id: "toolu_a",
      name: "tavily_search",
      input: { query: "Business license" },
    },
    {
      type: "tool_use",
      id: "toolu_b",
      name: "tavily_extract",
      input: { ids: [0] },
    },
    {
      type: "tool_use",
      id: "toolu_c",
      name: "tavily_search",
      input: { query: "Salon Anaheim", market: true },
    },
    { type: "text", text: "ready" },
    {
      type: "text",
      text: JSON.stringify({
        steps: [step, { ...step, source: 1 }, { ...step, source: 5 }],
        competitors: [
          { source: 1, name: "Test Salon", priceOrRating: "$20" },
          { source: 1, name: "Missing", priceOrRating: "" },
        ],
        gap: "Test evenings.",
        moves: ["Offer a trial.", "Host a preview.", "Ask for referrals."],
      }),
    },
  ];
  const lines: string[] = [];
  const result = await makePlan(
    { business: "Salon", city: "Anaheim" },
    (line) => lines.push(line),
    {
      fetch: async () => {
        const block = replies.shift()!;
        return Response.json({
          id: "msg_test",
          type: "message",
          role: "assistant",
          model: "test",
          content: [block],
          stop_reason: block.type === "text" ? "end_turn" : "tool_use",
          usage: { input_tokens: 1, output_tokens: 1 },
        });
      },
    },
    {
      search: async (q) => ({
        results:
          q === "Salon Anaheim"
            ? [
                {
                  url: "https://example.com/salon",
                  content: "Test Salon manicure $200",
                },
              ]
            : [{ url, content: "Business license" }],
      }),
      extract: async () => ({
        results: [
          { url, rawContent: "City Hall Business license Apply here. A-42" },
        ],
      }),
    },
  );
  assert.deepEqual(result.competitors, [
    { name: "Test Salon", url: "https://example.com/salon", detail: "" },
  ]);
  assert.equal(result.moves.length, 3);
  assert.equal(result.steps.length, 1);
  assert.equal(result.steps[0].form, "A-42");
  assert.equal(result.steps[0].url, url);
  assert.equal(result.steps[0].cost, "");
  assert.equal(result.steps[0].phone, "");
  assert.match(lines[0], /^Searching/);
  assert.match(lines[1], /^Reading/);
});
