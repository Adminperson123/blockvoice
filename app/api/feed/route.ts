import { feed } from "@/lib/feed";
import { clientIp } from "@/lib/guard";
// Public and read only. It spends no API key, so it does not use the shared
// per-IP limit: everyone at one event shares an address.
export async function GET(request: Request) {
  clientIp(request);
  try {
    return Response.json(await feed(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "The feed is not available right now." }, { status: 503 });
  }
}
