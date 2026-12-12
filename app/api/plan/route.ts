import { guard, badRequest } from "@/lib/guard";
import { Input, makePlan, PlanError } from "@/lib/plan";

export const maxDuration = 300;

export async function POST(request: Request) {
  const blocked = guard(request);
  if (blocked) return blocked;
  const body = Input.safeParse(await request.json().catch(() => null));
  if (!body.success) return badRequest(body.error);
  const missing = ["ANTHROPIC_API_KEY", "TAVILY_API_KEY"].filter(
    (key) => !process.env[key],
  );
  if (missing.length)
    return Response.json(
      {
        error:
          "Setup required. Set " +
          missing.join(" and ") +
          " in Vercel and redeploy.",
      },
      { status: 503 },
    );
  const abort = new AbortController();
  const signal = AbortSignal.any([request.signal, abort.signal]);
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(controller) {
        const send = (event: object) => {
          if (!signal.aborted)
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        };
        try {
          send({ line: "Claude is planning the search." });
          const plan = await makePlan(body.data, (line) => send({ line }), {
            signal,
          });
          send({ plan });
        } catch (e) {
          send({
            error:
              e instanceof PlanError
                ? e.message
                : "Claude could not finish the checklist. Please try again.",
          });
        } finally {
          if (!signal.aborted) controller.close();
        }
      },
      cancel() {
        abort.abort();
      },
    }),
    {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
      },
    },
  );
}
