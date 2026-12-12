import { z } from "zod";
import { guard, badRequest, jsonBody } from "@/lib/guard";
import { reporter } from "@/lib/db";
import { check } from "@/lib/feed";
const Body = z.strictObject({
  token: z.string().max(200),
  id: z.uuid(),
  stillThere: z.boolean(),
});
export async function POST(request: Request) {
  const blocked = guard(request);
  if (blocked) return blocked;
  const parsed = Body.safeParse(await jsonBody(request, 2000));
  if (!parsed.success) return badRequest(parsed.error);
  try {
    const who = await reporter(parsed.data.token);
    if (!who) return Response.json({ error: "Sign in as a reporter first." }, { status: 401 });
    const result = await check(who, parsed.data.id, parsed.data.stillThere);
    if (!result) return Response.json({ error: "That report was not found." }, { status: 404 });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "The check could not be saved. Try again." }, { status: 502 });
  }
}
