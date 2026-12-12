import { test } from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/report/route";
import { draft } from "../lib/report";
test("guard and payload caps before sponsor calls", async () => {
  const post = (value: object) =>
    POST(
      new Request("https://example.org/api/report", {
        method: "POST",
        body: JSON.stringify(value),
      }),
    );
  process.env.DEMO_PASSCODE = "test-passcode-only";
  assert.equal((await post({})).status, 401);
  delete process.env.DEMO_PASSCODE;
  delete process.env.TAVILY_API_KEY;
  assert.equal((await post({ image: "x".repeat(1450000) })).status, 413);
  const input = { city: "Irvine", kind: "Other", notes: "Sidewalk", image: "" };
  assert.equal((await post({ ...input, image: "not jpeg" })).status, 400);
  assert.equal((await post(input)).status, 503);
});
test("Claude sees the photo, Tavily receives only a public category, invented guidance is discarded", async () => {
  process.env.ANTHROPIC_API_KEY = "test-placeholder";
  const replies = [
    {
      type: "tool_use",
      id: "toolu_a",
      name: "tavily_search",
      input: { category: "Graffiti" },
    },
    { type: "tool_use", id: "toolu_b", name: "tavily_extract", input: {} },
    { type: "text", text: "Paint on wall." },
    {
      type: "text",
      text: JSON.stringify({
        kind: "Graffiti",
        description: "Paint on wall.",
        source: 0,
        guidance: "Invented.",
      }),
    },
  ];
  const requests: string[] = [];
  let search = "",
    links: string[] = [];
  const output = await draft(
    {
      kind: "Other",
      city: "Irvine",
      image: "/9j/AAAA",
      notes: "personal note",
    },
    {
      fetch: async (input, init) => {
        requests.push(await new Request(input, init).text());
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
      search: async (q) => {
        search = q;
        return {
          results: [
            { url: "https://cityofirvine.gov.example.org", content: "invalid" },
          ],
        };
      },
      extract: async (urls) => {
        links = urls;
        return { results: [{ url: urls[0], rawContent: "City instruction." }] };
      },
    },
  );
  assert.ok(requests[0].includes("/9j/AAAA"));
  assert.equal(search, "Irvine California report Graffiti service request");
  assert.equal(links.length, 1);
  assert.equal(output.guidance, undefined);
  assert.equal(output.kind, "Graffiti");
});
