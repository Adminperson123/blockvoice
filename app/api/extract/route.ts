// POST /api/extract  { text: string }  ->  { data: { ...fields below } }
// Turns free text into JSON that matches a zod schema. Uses the fast model
// with a small output cap; pass { model: MODEL, maxTokens } to extract() for more.
// Answers 400 (bad or oversized body), 401 (passcode), 429 (rate limit) as JSON.

import { z } from "zod";
import { errorResponse, extract } from "@/lib/claude";
import { ExtractBody, badRequest, guard } from "@/lib/guard";

export const maxDuration = 300;

// Example shape. Replace it with the fields your demo needs.
const Summary = z.object({
  title: z.string().describe("A title of ten words or fewer"),
  summary: z.string().describe("Two or three plain sentences"),
  key_points: z.array(z.string()).describe("The main points, one short sentence each"),
  sentiment: z.enum(["positive", "neutral", "negative"]),
});

export async function POST(request: Request) {
  const blocked = guard(request); // rate limit, then the optional passcode
  if (blocked) return blocked;

  const body = ExtractBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return badRequest(body.error);

  try {
    const data = await extract(
      `Read the text below and fill in the fields.\n\n<text>\n${body.data.text}\n</text>`,
      Summary,
    );
    return Response.json({ data });
  } catch (error) {
    return errorResponse(error); // e.g. 500 { error: "ANTHROPIC_API_KEY is not set" }
  }
}
