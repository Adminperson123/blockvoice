import { guard, badRequest, jsonBody } from "@/lib/guard";
import { reporter } from "@/lib/db";
import { snap, Snap } from "@/lib/snap";
export const maxDuration = 120;
export async function POST(request: Request) {
  const blocked = guard(request);
  if (blocked) return blocked;
  const data = await jsonBody(request, 1450000);
  if (data === null)
    return Response.json({ error: "Please take a smaller photo." }, { status: 413 });
  const parsed = Snap.safeParse(data);
  if (!parsed.success) return badRequest(parsed.error);
  try {
    const who = await reporter(parsed.data.token);
    if (!who) return Response.json({ error: "Sign in as a reporter first." }, { status: 401 });
    const result = await snap(who, parsed.data, request.signal);
    return Response.json(result, {
      status: "error" in result ? result.status : 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: "The report could not be sent. Try again." }, { status: 502 });
  }
}
