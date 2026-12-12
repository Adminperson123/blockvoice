"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { cities, destination, goal, standing, DEFAULT_GOAL_DAYS, type City, type Issue } from "@/lib/cities";
import type { Card } from "@/lib/feed";

type Me = { token: string; name: string; points: number };
type Sent = { report: Card; mail: { to: string; subject: string; text: string } | null; classified: boolean; earned: number };
const KEY = "blockvoice.reporter";

async function photo(file: File) {
  if (file.size > 20000000) throw Error();
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1100 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width * scale;
  canvas.height = bitmap.height * scale;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const data = canvas.toDataURL("image/jpeg", 0.72);
  if (data.length > 1400000) throw Error();
  return data;
}
function position() {
  return new Promise<{ lat: number; lng: number } | null>((done) => {
    if (!navigator.geolocation) return done(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => done({ lat: coords.latitude, lng: coords.longitude }),
      () => done(null),
      { timeout: 9000, enableHighAccuracy: true, maximumAge: 60000 },
    );
  });
}
function span(from: string, to: number) {
  const hours = Math.max(0, (to - Date.parse(from)) / 3600000);
  if (hours < 1) return "less than an hour";
  if (hours < 24) return Math.floor(hours) + (hours < 2 ? " hour" : " hours");
  const days = Math.floor(hours / 24);
  return days + (days === 1 ? " day" : " days");
}
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
function emailLine(c: Card) {
  if (c.emailStatus === "demo") return "Demo report. No email was written or sent.";
  if (!c.emailTo) return "This city publishes no email desk, so no email was sent.";
  if (c.emailStatus === "sent") return "Emailed to " + c.emailTo + ".";
  if (c.emailStatus === "sent to test inbox")
    return "Email to " + c.emailTo + " written and sent to the test inbox. City sending is off.";
  if (c.emailStatus === "send failed") return "Email to " + c.emailTo + " failed to send.";
  return "Email to " + c.emailTo + " written, not sent yet. City sending is off.";
}

export default function Home() {
  const [me, setMe] = useState<Me>();
  const [screen, show] = useState<"feed" | "login" | "create">("feed");
  const [reports, setReports] = useState<Card[]>();
  const [top, setTop] = useState<{ name: string; points: number }[]>([]);
  const [now, setNow] = useState(0);
  const [sent, setSent] = useState<Sent>();
  const [held, hold] = useState("");
  const [typing, type] = useState(false);
  const [address, setAddress] = useState("");
  const [error, notice] = useState("");
  const [note, tell] = useState("");
  const [busy, status] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/feed");
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      setReports(data.reports);
      setTop(data.reporters);
      setNow(Date.now());
    } catch (err) {
      setReports((old) => old ?? []);
      notice(err instanceof Error && err.message ? err.message : "The feed did not load.");
    }
  }, []);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) setMe(JSON.parse(saved));
    } catch {
      /* Private mode: the reporter signs in again. */
    }
    void load();
  }, [load]);
  // Scroll to the top only after the new screen has been drawn.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen, sent]);

  function remember(next?: Me) {
    setMe(next);
    try {
      if (next) localStorage.setItem(KEY, JSON.stringify(next));
      else localStorage.removeItem(KEY);
    } catch {
      /* Private mode. */
    }
  }
  function go(next: typeof screen) {
    // iPhone: close the keyboard before the focused field is removed.
    (document.activeElement as HTMLElement | null)?.blur();
    show(next);
    notice("");
    tell("");
  }
  async function post(path: string, body: object) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== "/api/reporters") remember();
    if (!res.ok) throw Error(data.error || "That did not work. Try again.");
    return data;
  }
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    status("Signing you in…");
    notice("");
    try {
      remember(
        await post("/api/reporters", {
          name: String(form.get("name")),
          password: String(form.get("password")),
          create: screen === "create",
          ...(screen === "create" && { phone: String(form.get("phone")), home: String(form.get("home")) }),
        }),
      );
      go("feed");
    } catch (err) {
      notice((err as Error).message);
    } finally {
      status("");
    }
  }
  async function send(image: string, where: { lat: number; lng: number } | { address: string }) {
    if (!me) return;
    status("Sending. Working out what this is and writing to the city…");
    notice("");
    try {
      const data = await post("/api/snap", { token: me.token, image: image ? image.split(",")[1] : undefined, ...where });
      remember({ ...me, points: data.points ?? me.points + data.earned });
      setSent(data);
      hold("");
      type(false);
      setAddress("");
      void load();
    } catch (err) {
      hold(image);
      type(true);
      notice((err as Error).message);
    } finally {
      status("");
    }
  }
  async function snapped(file: File) {
    status("Reading the photo and your location…");
    notice("");
    tell("");
    setSent(undefined);
    try {
      const [image, here] = await Promise.all([photo(file), address.trim() ? null : position()]);
      if (address.trim()) return await send(image, { address: address.trim() });
      if (here) return await send(image, here);
      hold(image);
      type(true);
      status("");
      notice("Your phone did not share a location. Type the address and send.");
    } catch {
      status("");
      notice("That photo could not be read. Try another.");
    }
  }
  async function pictured(c: Card, file: File) {
    if (!me) return go("create");
    status("Adding your photo…");
    notice("");
    tell("");
    try {
      const image = await photo(file);
      const data = await post("/api/photo", { token: me.token, id: c.id, image: image.split(",")[1] });
      if (data.points !== null) remember({ ...me, points: data.points });
      await load();
      tell("Photo added. You earned " + data.earned + " points.");
    } catch (err) {
      notice((err as Error).message || "That photo could not be read. Try another.");
    } finally {
      status("");
    }
  }
  async function checked(c: Card, stillThere: boolean) {
    if (!me) return go("create");
    status("Saving your check…");
    notice("");
    tell("");
    try {
      const data = await post("/api/check", { token: me.token, id: c.id, stillThere });
      if (data.points !== null) remember({ ...me, points: data.points });
      await load();
      tell(
        !stillThere && data.report.status === "open"
          ? "Recorded. It shows as fixed once a second reporter, or the person who reported it, agrees."
          : data.earned
            ? "Check saved. You earned " + data.earned + " points."
            : "Check saved.",
      );
    } catch (err) {
      notice((err as Error).message);
    } finally {
      status("");
    }
  }

  const create = screen === "create";
  const open = reports?.filter((c) => c.status === "open") ?? [];
  const openDays = (c: Card) => Math.max(0, (now - Date.parse(c.reportedAt)) / 86400000);
  const tone = (c: Card) => standing(openDays(c), goal(c.city, c.kind)?.days ?? DEFAULT_GOAL_DAYS);
  const count = (t: ReturnType<typeof tone>) => open.filter((c) => tone(c) === t).length;
  // A letter the resident sends from their own email app. The recipient is theirs to add.
  function letter(c: Card) {
    const body = [
      "Dear Council Member,",
      "I live in your district. A problem at " + c.place + ", " + c.city + " (" + c.kind.toLowerCase() + ") was reported on " + day(c.reportedAt) + " and is still there after " + span(c.reportedAt, now) + ".",
      "Map: https://www.google.com/maps?q=" + c.lat + "," + c.lng,
      c.photo ? "Photo: " + c.photo : "There is no photo yet.",
      "Please ask the responsible department to fix it, and let me know when it is scheduled.",
      "Thank you,",
    ].join("\n\n");
    const subject = c.kind + " at " + c.place + ", " + c.city + ": open " + span(c.reportedAt, now);
    return "mailto:?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  }
  function item(c: Card, mine = false) {
    const desk = cities.includes(c.city as City) ? destination(c.city as City, c.kind as Issue) : null;
    const isOpen = c.status === "open";
    const target = goal(c.city, c.kind);
    return (
      <article key={c.id} className={isOpen ? tone(c) : undefined}>
        {c.photo ? (
          <img className="preview shot" src={c.photo} alt={c.kind + " at " + c.place} loading="lazy" />
        ) : (
          <div className="preview shot blank" role="img" aria-label="No photo yet">
            ?
          </div>
        )}
        <span
          className={isOpen ? "badge " + tone(c) : "badge"}
          style={isOpen ? { fontSize: 15 + Math.min(21, openDays(c) * 0.7) } : undefined}
        >
          {isOpen
            ? "Open " + span(c.reportedAt, now)
            : "Fixed after " + span(c.reportedAt, Date.parse(c.fixedAt ?? c.lastCheckedAt))}
        </span>
        {c.emailStatus === "demo" && <span className="badge">Demo</span>}
        <h3>
          {c.kind} · {c.city}
        </h3>
        <p>
          <a href={"https://www.google.com/maps?q=" + c.lat + "," + c.lng} target="_blank" rel="noreferrer">
            {c.place} ↗
          </a>
        </p>
        <p>{c.description}</p>
        {isOpen && (
          <small>
            {target ? (
              <>
                The city's goal for this is {target.says} (
                <a href={target.source} target="_blank" rel="noreferrer">
                  source ↗
                </a>
                ).
              </>
            ) : (
              "The city publishes no goal for this, so BlockVoice measures it against " + DEFAULT_GOAL_DAYS + " days."
            )}
          </small>
        )}
        {c.source && (
          <small>
            <a href={c.source} target="_blank" rel="noreferrer">
              The city's own reporting page, found with Tavily ↗
            </a>
          </small>
        )}
        <small>
          Reported {day(c.reportedAt)} by {c.reporter}.{" "}
          {c.checkedBy
            ? "Last checked " + span(c.lastCheckedAt, now) + " ago by " + c.checkedBy + "."
            : "No reporter has checked it since."}
        </small>
        <small>
          {emailLine(c)}{" "}
          {!c.emailTo && desk && (
            <a href={desk.url} target="_blank" rel="noreferrer">
              {desk.name} ↗
            </a>
          )}
        </small>
        {isOpen && (
          <small>
            <a href={letter(c)}>Write to your council member from your own email ↗</a>
          </small>
        )}
        {!c.photo && isOpen && !mine && (
          <label className="snap">
            Add the photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={!!busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void pictured(c, f);
              }}
            />
          </label>
        )}
        {!c.photo && isOpen && (
          <small>
            Reported in words, with no photo yet. The reporter who adds the photo earns 15 points.
          </small>
        )}
        {!mine && (
          <div className="fields pair">
            <button className="outline" disabled={!!busy} onClick={() => checked(c, true)}>
              Still there
            </button>
            <button className="outline" disabled={!!busy} onClick={() => checked(c, false)}>
              {c.status === "open" ? "It is fixed" : "Confirm fixed"}
            </button>
          </div>
        )}
      </article>
    );
  }
  return (
    <main>
      <header>
        <strong>
          <svg width="35" height="38" viewBox="0 0 36 38" aria-hidden="true">
            <path
              fill="#126043"
              d="M1 4Q1 1 5 1H31Q35 1 35 5V25Q35 29 31 29H15L5 37V29Q1 29 1 25Z"
            />
            <path
              fill="#ffda96"
              d="M7 23V13H13V23ZM15 23V7H21V23ZM23 23V10H29V23Z"
            />
          </svg>
          BlockVoice
        </strong>
        {me ? (
          <span>
            {me.name} · {me.points} points{" "}
            <button className="link" disabled={!!busy} onClick={() => remember()}>
              Sign out
            </button>
          </span>
        ) : (
          <span>Los Angeles and Orange County</span>
        )}
      </header>
      <div className="notes" aria-live="polite">
        {busy ? <aside role="status">{busy}</aside> : note && <aside role="status">{note}</aside>}
        {error && <p role="alert">{error}</p>}
      </div>
      {screen !== "feed" && (
        <>
          <button className="link" disabled={!!busy} onClick={() => go("feed")}>
            ← Public feed
          </button>
          <h1>{create ? "Become a reporter." : "Welcome back."}</h1>
          <form onSubmit={login}>
            <label>
              Reporter name
              <input required name="name" minLength={2} maxLength={40} autoComplete="username" />
            </label>
            <label>
              Password
              <input
                required
                name="password"
                type="password"
                minLength={8}
                maxLength={100}
                placeholder="At least eight characters"
                autoComplete={create ? "new-password" : "current-password"}
              />
            </label>
            {create && (
              <>
                <label>
                  Mobile phone
                  <input required name="phone" type="tel" maxLength={30} placeholder="(213) 555-0100" autoComplete="tel" />
                </label>
                <label>
                  Home address
                  <input
                    required
                    name="home"
                    maxLength={200}
                    placeholder="Street number, street, city"
                    autoComplete="street-address"
                  />
                </label>
                <p>
                  One reporter per phone and per home address, to keep out fake accounts. BlockVoice keeps
                  only a scrambled fingerprint of each. The number and the address are not stored and are
                  never shown.
                </p>
              </>
            )}
            <p>
              Use a nickname, not your real name. It is public and shows on every report and check you
              make. BlockVoice never asks for your real name.
            </p>
            <button disabled={!!busy}>{create ? "Start reporting" : "Sign in"}</button>
            <button
              disabled={!!busy}
              type="button"
              className="link"
              onClick={() => go(create ? "login" : "create")}
            >
              {create ? "Sign in instead" : "Become a reporter"}
            </button>
          </form>
        </>
      )}
      {screen === "feed" && (
        <>
          <div className="tally" aria-label="Open reports by how late they are">
            <div className="red">
              <b>{reports ? count("red") : "–"}</b>
              <small>Past the city's goal</small>
            </div>
            <div className="yellow">
              <b>{reports ? count("yellow") : "–"}</b>
              <small>Over half the goal used</small>
            </div>
            <div className="green">
              <b>{reports ? count("green") : "–"}</b>
              <small>Within the goal</small>
            </div>
          </div>
          <h1>Snap it. The city hears it.</h1>
          <p>
            Take one photo of a pothole, graffiti or dumping. BlockVoice names the problem, finds the
            address, writes the email to the city and tracks it here until it is fixed.
          </p>
          {me ? (
            <>
              <label className="snap">
                {busy ? "Working…" : "Take a photo"}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={!!busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void snapped(f);
                  }}
                />
              </label>
              {typing ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send(held, { address: address.trim() });
                  }}
                >
                  {held && <img className="preview shot" src={held} alt="Your photo" />}
                  <label>
                    {held ? "Where is the problem?" : "What is the problem, and where?"}
                    <input
                      required
                      maxLength={300}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={held ? "Address, or describe the place" : "Pothole on the 405 north at Wilshire"}
                    />
                  </label>
                  <button disabled={!!busy}>{held ? "Send report" : "Send without a photo"}</button>
                  {!held && (
                    <small>
                      Type it or use the microphone on your keyboard. Then take the photo above, or send it
                      without one. A report with no photo earns 5 points and shows a question mark until a
                      reporter adds the photo.
                    </small>
                  )}
                </form>
              ) : (
                <button className="link" onClick={() => type(true)}>
                  Not standing at the problem? Type or say where it is
                </button>
              )}
            </>
          ) : (
            <article>
              <button onClick={() => go("create")}>Become a reporter</button>
              <button className="outline" onClick={() => go("login")}>
                Sign in
              </button>
              <small>Reporters earn 10 points for each report and 2 for checking someone else's report.</small>
            </article>
          )}
          {sent && (
            <>
              <h2>Done. You earned {sent.earned} points.</h2>
              {item(sent.report, true)}
              {!sent.classified && (
                <aside>The report was saved, but the AI review did not run, so it is filed as Other.</aside>
              )}
              {sent.mail && (
                <article>
                  <h3>{sent.mail.subject}</h3>
                  <small>To {sent.mail.to}</small>
                  <p className="text">{sent.mail.text}</p>
                </article>
              )}
            </>
          )}
          <div className="bar">
            <h2>Longest open</h2>
            <span>{reports ? open.length + " open of " + reports.length : "Loading…"}</span>
          </div>
          {reports && !reports.length && <p>No reports yet. The first photo starts the feed.</p>}
          {reports?.map((c) => item(c))}
          <h2>Top reporters</h2>
          {top.length ? (
            <ol>
              {top.map((r) => (
                <li key={r.name}>
                  {r.name} · {r.points} points
                </li>
              ))}
            </ol>
          ) : (
            <p>No reporters yet.</p>
          )}
          <aside>
            <h3>Sponsor rewards</h3>
            <p>
              Points are built to be redeemed with a sponsoring local business. No sponsor has signed on
              yet, so points have no cash value today.
            </p>
          </aside>
        </>
      )}
      <footer>
        For non-emergency issues only. Call 911 in an emergency. BlockVoice is an independent tool, not a
        city service. <a href="/about">About BlockVoice and how to put it on your phone</a>
      </footer>
    </main>
  );
}
