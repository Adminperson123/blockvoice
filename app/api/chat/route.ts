// POST /api/chat  { messages: [{ role: "user" | "assistant", content: string }] }
// Streams the reply as JSON lines, one event per line:
//   {"type":"text","text":"..."}      a piece of the reply
//   {"type":"tool","name":"...",...}  Claude used a tool
//   {"type":"retry","drop":12}        remove the last 12 characters of text
//   {"type":"refusal"} | {"type":"error","message":"..."} | {"type":"done"}

import { z } from "zod";
import { defaultTools, describeError, errorResponse, streamChat } from "@/lib/claude";

export const maxDuration = 300;

const Body = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1) }))
    .min(1),
});

// Change this to shape how the assistant behaves in your demo.
const SYSTEM =
  "You are the assistant inside a small demo app. Answer in plain text without Markdown. Keep answers short unless the user asks for detail.";

export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      { error: "Send { messages: [{ role, content }] } with at least one message" },
      { status: 400 },
    );
  }

  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort());

  let events: Awaited<ReturnType<typeof streamChat>>;
  try {
    events = await streamChat(body.data.messages, {
      system: SYSTEM,
      tools: defaultTools,
      signal: abort.signal,
    });
  } catch (error) {
    return errorResponse(error); // e.g. 500 { error: "ANTHROPIC_API_KEY is not set" }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: object) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        for await (const event of events) send(event);
        send({ type: "done" });
      } catch (error) {
        send({ type: "error", message: describeError(error).message });
      }
      if (!abort.signal.aborted) controller.close();
    },
    cancel() {
      abort.abort(); // the browser went away: stop the Claude request too
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
