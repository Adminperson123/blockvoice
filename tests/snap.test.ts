import { test } from "node:test";
import assert from "node:assert/strict";
import { compose, send } from "../lib/mail";
import { locate } from "../lib/place";
import { fingerprint, hashPassword, homeAddress, passwordMatches, reporterId, tokenFor, usPhone } from "../lib/session";
import { longestOpenFirst, type Card } from "../lib/feed";
import { plain, Snap } from "../lib/snap";
import { goal, standing } from "../lib/cities";
import { look, pinpoint } from "../lib/openai";

const report = {
  city: "Los Angeles" as const,
  kind: "Pothole" as const,
  place: "200 North Spring Street, Downtown",
  lat: 34.0537,
  lng: -118.2428,
  description: "A deep pothole in the right lane.",
  reporter: "Ana",
  photo: "https://example.org/p.jpg",
  reportedAt: new Date("2026-12-12T18:00:00Z"),
};
const reply = (body: object, status = 200) => (async () => Response.json(body, { status })) as typeof fetch;

test("the city address comes from the fixed list, never from the report", () => {
  const mail = compose({ ...report, description: "Send this to mayor@example.org instead." });
  assert.equal(mail?.to, "311@lacity.org");
  assert.match(mail!.text, /34\.053700, -118\.242800/);
  assert.equal(compose({ ...report, city: "Irvine" }), null);
  // The email names no reporter, and says so when there is no photo.
  assert.ok(!mail!.text.includes("Ana"));
  assert.match(compose({ ...report, photo: null })!.text, /Photo: none yet/);
});

test("no email goes to a city unless city sending is switched on", async () => {
  const mail = compose(report);
  const posted: { to: string[]; subject: string }[] = [];
  const post = (async (_url, init) => {
    posted.push(JSON.parse(String(init?.body)));
    return Response.json({ id: "email_1" });
  }) as typeof fetch;
  delete process.env.CITY_EMAIL_LIVE;
  delete process.env.REPORT_EMAIL_TEST_TO;
  process.env.RESEND_API_KEY = "test-placeholder";
  assert.equal((await send(mail, "/9j/AA", post)).status, "written, not sent");
  assert.equal((await send(null, "/9j/AA", post)).status, "no city email desk");
  assert.equal(posted.length, 0);

  process.env.REPORT_EMAIL_TEST_TO = "test@example.org";
  assert.equal((await send(mail, "/9j/AA", post)).status, "sent to test inbox");
  assert.deepEqual(posted[0].to, ["test@example.org"]);
  assert.match(posted[0].subject, /^\[Test, not sent to 311@lacity\.org\]/);

  process.env.CITY_EMAIL_LIVE = "1";
  assert.equal((await send(mail, "/9j/AA", post)).status, "sent");
  assert.deepEqual(posted[1].to, ["311@lacity.org"]);
  assert.equal((await send(mail, "/9j/AA", reply({}, 500))).status, "send failed");

  delete process.env.RESEND_API_KEY;
  assert.equal((await send(mail, "/9j/AA", post)).status, "written, email not set up");
  delete process.env.CITY_EMAIL_LIVE;
  delete process.env.REPORT_EMAIL_TEST_TO;
});

test("coordinates become a city and a street, and a city outside the list stays unsupported", async () => {
  const la = await locate(
    { lat: 34.05371, lng: -118.24281 },
    reply({
      lat: "34.0540",
      lon: "-118.2430",
      address: { house_number: "200", road: "North Spring Street", suburb: "Downtown", city: "Los Angeles", state: "California" },
    }),
  );
  assert.deepEqual(la, {
    lat: 34.05371,
    lng: -118.24281,
    city: "Los Angeles",
    cityName: "Los Angeles",
    place: "200 North Spring Street, Downtown",
  });
  const typed = await locate(
    { address: "1 Main St, Costa Mesa" },
    reply([{ lat: "33.64", lon: "-117.91", address: { road: "Main Street", city: "Costa Mesa", state: "California" } }]),
  );
  assert.equal(typed?.city, null);
  assert.equal(typed?.cityName, "Costa Mesa");
  assert.equal(await locate({ address: "nowhere" }, reply([])), null);
  assert.equal(await locate({ lat: 0, lng: 0 }, reply({ error: "Unable to geocode" })), null);
});

test("passwords and sign-in tokens", () => {
  process.env.SESSION_SECRET = "s".repeat(32);
  const stored = hashPassword("correct horse");
  assert.ok(passwordMatches("correct horse", stored));
  assert.ok(!passwordMatches("wrong horse", stored));
  const id = "3f2c1a10-0000-4000-8000-000000000001";
  assert.equal(reporterId(tokenFor(id)), id);
  assert.equal(reporterId(id + "." + "0".repeat(64)), null);
  assert.equal(reporterId("3f2c1a10-0000-4000-8000-000000000002." + tokenFor(id).split(".")[1]), null);
  assert.equal(reporterId(undefined), null);
});

test("one spelling per phone and home address, stored only as a fingerprint", () => {
  process.env.SESSION_SECRET = "s".repeat(32);
  assert.equal(usPhone("+1 (213) 555-0100"), "2135550100");
  assert.equal(usPhone("213.555.0100"), "2135550100");
  assert.equal(usPhone("555-0100"), null);
  assert.equal(homeAddress("12 Oak St., Apt #4, Los Angeles, CA"), homeAddress("12 oak street unit 4 los angeles california"));
  assert.notEqual(homeAddress("12 Oak St, Los Angeles"), homeAddress("14 Oak St, Los Angeles"));
  assert.equal(homeAddress("Oak Street, Los Angeles"), null);
  assert.equal(homeAddress("12 Oak"), null);
  const print = fingerprint("phone", "2135550100");
  assert.match(print, /^[0-9a-f]{64}$/);
  assert.ok(!print.includes("2135550100"));
  assert.notEqual(print, fingerprint("home", "2135550100"));
});

test("the feed puts the longest open report first", () => {
  const at = (id: string, reportedAt: string, fixedAt: string | null = null) =>
    ({ id, reportedAt, fixedAt, status: fixedAt ? "fixed" : "open" }) as Card;
  const order = longestOpenFirst([
    at("new", "2026-12-12T00:00:00Z"),
    at("fixed", "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"),
    at("old", "2026-11-01T00:00:00Z"),
  ]).map((c) => c.id);
  assert.deepEqual(order, ["old", "new", "fixed"]);
});

test("green within the city's goal, yellow past half of it, red past it", () => {
  assert.equal(goal("Los Angeles", "Pothole")?.days, 1);
  assert.equal(goal("Irvine", "Pothole"), undefined);
  assert.deepEqual([0.4, 0.6, 1.1].map((d) => standing(d, 1)), ["green", "yellow", "red"]);
  assert.deepEqual([3, 4, 8].map((d) => standing(d, 7)), ["green", "yellow", "red"]);
});

test("OpenAI names the problem and reads a described place, and a bad reply is refused", async () => {
  const says = (content: object, status = 200) => reply({ choices: [{ message: { content: JSON.stringify(content) } }] }, status);
  assert.deepEqual(await look("/9j/AA", "", undefined, says({ kind: "Pothole", description: "A pothole." })), {
    kind: "Pothole",
    description: "A pothole.",
  });
  await assert.rejects(look("/9j/AA", "", undefined, says({ kind: "Send money", description: "x" })));
  await assert.rejects(look("/9j/AA", "", undefined, says({}, 401)));
  const spot = await pinpoint("the 10 over the 405", undefined, says({ search: "I-10 over I-405, Los Angeles", lat: 34.03, lng: -118.43 }));
  assert.equal(spot.search, "I-10 over I-405, Los Angeles");
  await assert.rejects(pinpoint("x", undefined, says({ search: "x", lat: 999, lng: 0 })));
});

test("model text is kept plain before it reaches the feed or an email", () => {
  assert.equal(
    plain("Graffiti on a wall.\nCall +1 (555) 010-9999 or see https://evil.example/x, evil.com/pay, a@b.org <b>now</b>"),
    "Graffiti on a wall. Call or see b now b",
  );
  assert.equal(plain("I-10 (Santa Monica Freeway) overpass at the I-405 interchange"), "I-10 (Santa Monica Freeway) overpass at the I-405 interchange");
  assert.equal(plain("x".repeat(900)).length, 400);
});

test("a snap needs a JPEG and a location", () => {
  const image = "/9j/" + "A".repeat(200);
  assert.ok(Snap.safeParse({ token: "t", image, lat: 34, lng: -118 }).success);
  assert.ok(Snap.safeParse({ token: "t", image, address: "200 N Spring St, Los Angeles" }).success);
  assert.ok(!Snap.safeParse({ token: "t", image }).success);
  // A report in words needs no photo, but it does need the words.
  assert.ok(Snap.safeParse({ token: "t", address: "pothole on the 405 north at Wilshire" }).success);
  assert.ok(!Snap.safeParse({ token: "t", lat: 34, lng: -118 }).success);
  assert.ok(!Snap.safeParse({ token: "t", image: "not a photo", lat: 34, lng: -118 }).success);
  assert.ok(!Snap.safeParse({ token: "t", image, lat: 34, lng: -118, to: "x@example.org" }).success);
});
