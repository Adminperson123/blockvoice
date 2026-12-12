import { z } from "zod";
import { guard, badRequest, jsonBody } from "@/lib/guard";
import { db } from "@/lib/db";
import { hashPassword, passwordMatches, tokenFor } from "@/lib/session";
const Body = z.strictObject({
  name: z.string().trim().min(2, "Pick a name with two or more characters.").max(40),
  password: z.string().min(8, "Use a password with eight or more characters.").max(100),
  create: z.boolean(),
});
export async function POST(request: Request) {
  const blocked = guard(request);
  if (blocked) return blocked;
  const parsed = Body.safeParse(await jsonBody(request, 2000));
  if (!parsed.success) return badRequest(parsed.error);
  const { name, password, create } = parsed.data;
  const done = (r: { id: string; name: string; points: number }) =>
    Response.json(
      { token: tokenFor(r.id), name: r.name, points: r.points },
      { headers: { "Cache-Control": "no-store" } },
    );
  try {
    if (create) {
      const made = await db()
        .from("reporters")
        .insert({ name, password_hash: hashPassword(password) })
        .select("id, name, points")
        .single();
      if (made.error?.code === "23505")
        return Response.json({ error: "That name is taken. Pick another." }, { status: 409 });
      if (made.error) throw made.error;
      return done(made.data);
    }
    const found = await db()
      .from("reporters")
      .select("id, name, points, password_hash")
      .eq("name", name)
      .maybeSingle();
    if (!found.data || !passwordMatches(password, found.data.password_hash))
      return Response.json({ error: "That name and password do not match." }, { status: 401 });
    return done(found.data);
  } catch {
    return Response.json({ error: "Sign-in is not available right now." }, { status: 503 });
  }
}
