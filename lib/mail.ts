// Writes the email to the city and sends it. The address always comes from
// the fixed list in lib/cities.ts: nothing a model or a reporter writes can
// change where a report goes.
import { inboxes, type City, type Issue } from "./cities";

export type Mail = { to: string; subject: string; text: string };
export type Sent = { to: string | null; status: string; id?: string };

export function compose(r: {
  city: City;
  kind: Issue;
  place: string;
  lat: number;
  lng: number;
  description: string;
  photo: string | null;
  reportedAt: Date;
}): Mail | null {
  const inbox = inboxes[r.city];
  if (!inbox) return null;
  const when = r.reportedAt.toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    dateStyle: "long",
    timeStyle: "short",
  });
  return {
    to: inbox.email,
    subject: "Service request: " + r.kind + " at " + r.place + ", " + r.city,
    text: [
      "Hello,",
      "A resident reported a problem in " + r.city + " and asks the city to open a service request.",
      "Problem: " + r.kind,
      "Location: " + r.place + ", " + r.city + ", CA",
      "Coordinates: " + r.lat.toFixed(6) + ", " + r.lng.toFixed(6),
      "Map: https://www.google.com/maps?q=" + r.lat.toFixed(6) + "," + r.lng.toFixed(6),
      "Seen: " + when + " Pacific time",
      "Description: " + r.description,
      r.photo ? "Photo: attached, and at " + r.photo : "Photo: none yet. The problem was described in words.",
      "Please reply with the service request number so the reporter can follow it.",
      "Reported through BlockVoice, an independent resident reporting tool. It is not a city service.",
    ].join("\n\n"),
  };
}

/**
 * City sending is off unless CITY_EMAIL_LIVE is "1". Until then the email goes
 * to REPORT_EMAIL_TEST_TO when that is set, and nowhere when it is not.
 */
export async function send(mail: Mail | null, photoBase64: string | null, post: typeof fetch = fetch): Promise<Sent> {
  if (!mail) return { to: null, status: "no city email desk" };
  const live = process.env.CITY_EMAIL_LIVE === "1";
  const recipient = live ? mail.to : process.env.REPORT_EMAIL_TEST_TO;
  if (!recipient) return { to: mail.to, status: "written, not sent" };
  if (!process.env.RESEND_API_KEY) return { to: mail.to, status: "written, email not set up" };
  try {
    const res = await post("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.RESEND_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.MAIL_FROM || "BlockVoice <onboarding@resend.dev>",
        to: [recipient],
        subject: live ? mail.subject : "[Test, not sent to " + mail.to + "] " + mail.subject,
        text: mail.text,
        ...(photoBase64 && { attachments: [{ filename: "photo.jpg", content: photoBase64 }] }),
      }),
      signal: AbortSignal.timeout(15000),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string };
    if (!res.ok || !data.id) return { to: mail.to, status: "send failed" };
    return { to: mail.to, status: live ? "sent" : "sent to test inbox", id: data.id };
  } catch {
    return { to: mail.to, status: "send failed" };
  }
}
