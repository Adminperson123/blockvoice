import { z } from "zod";
import { guard, badRequest, jsonBody } from "@/lib/guard";
import { db } from "@/lib/db";
import { fingerprint, hashPassword, homeAddress, passwordMatches, tokenFor, usPhone } from "@/lib/session";
const Body = z.strictObject({
  name: z.string().trim().min(2, "Pick a name with two or more characters.").max(40),
  password: z.string().min(8, "Use a password with eight or more characters.").max(100),
  create: z.boolean(),
  phone: z.string().trim().max(30).optional(),
  home: z.string().trim().max(200).optional(),
});
const refuse = (error: string, status: number) => Response.json({ error }, { status });
export async function POST(request: Request) {
  const blocked = guard(request);
  if (blocked) return blocked;
  const parsed = Body.safeParse(await jsonBody(request, 2000));
  if (!parsed.success) return badRequest(parsed.error);
  const { name, password, create } = parsed.data;
  // One reporter per phone and per home address. Only fingerprints are stored.
  const phone = usPhone(parsed.data.phone ?? "");
  const home = homeAddress(parsed.data.home ?? "");
  if (create && !phone) return refuse("Enter a US mobile number with its area code.", 400);
  if (create && !home) return refuse("Enter your home address with the street number, street and city.", 400);
  const done = (r: { id: string; name: string; points: number }) =>
    Response.json(
      { token: tokenFor(r.id), name: r.name, points: r.points },
      { headers: { "Cache-Control": "no-store" } },
    );
  try {
    if (create) {
      const made = await db()
        .from("reporters")
        .insert({
          name,
          password_hash: hashPassword(password),
          phone_hash: fingerprint("phone", phone!),
          home_hash: fingerprint("home", home!),
        })
        .select("id, name, points")
        .single();
      if (made.error?.code === "23505")
        return refuse(
          made.error.message.includes("reporters_one_per_phone")
            ? "That phone number already has a reporter. Sign in instead."
            : made.error.message.includes("reporters_one_per_home")
              ? "That home address already has a reporter. Sign in instead."
              : "That name is taken. Pick another.",
          409,
        );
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
