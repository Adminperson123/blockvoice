import { guard, badRequest } from "@/lib/guard";
import { draft, Input } from "@/lib/report";
export const maxDuration = 120;
export async function POST(request: Request) {
  const blocked = guard(request);
  if (blocked) return blocked;
  const oversize = () =>
    Response.json({ error: "Please select a smaller photo." }, { status: 413 });
  if (Number(request.headers.get("content-length")) > 1450000)
    return oversize();
  const reader = request.body?.getReader();
  let size = 0;
  const decoder = new TextDecoder();
  let raw = "";
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 1450000) {
      await reader.cancel();
      return oversize();
    }
    raw += decoder.decode(value, { stream: true });
  }
  let data: unknown;
  try {
    data = JSON.parse(raw + decoder.decode());
  } catch {
    data = null;
  }
  const parsed = Input.safeParse(data);
  if (!parsed.success) return badRequest(parsed.error);
  if (!process.env.ANTHROPIC_API_KEY || !process.env.TAVILY_API_KEY)
    return Response.json(
      {
        error:
          "AI setup is incomplete. You can still prepare your report manually.",
      },
      { status: 503 },
    );
  try {
    return Response.json(await draft(parsed.data, { signal: request.signal }), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      { error: "The photo review failed. You can continue manually." },
      { status: 502 },
    );
  }
}
