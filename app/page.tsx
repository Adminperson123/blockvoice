"use client";
import { useEffect, useState, useRef, type FormEvent } from "react";
import {
  destination,
  cities,
  kinds,
  reportText,
  type Report,
  type City,
  type Issue,
} from "@/lib/cities";
import { unlock, save, type Resident } from "@/lib/resident";

function empty(): Report {
  return {
    city: "Irvine",
    kind: "Other",
    description: "",
    location: "",
    image: "",
    id: "",
    reference: "",
  };
}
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
export default function Home() {
  const [user, setUser] = useState<Resident>();
  const [screen, show] = useState<
    "home" | "edit" | "review" | "saved" | "login" | "create"
  >("home");
  const [r, set] = useState(empty);
  const [error, notice] = useState("");
  const [busy, status] = useState("");
  const [locked, lock] = useState(false);
  const [copied, copy] = useState(false);
  const location = useRef(0);
  const desk = destination(r.city, r.kind);
  const routing = desk.source && (
    <aside>
      {desk.instructions}{" "}
      <a href={desk.source} target="_blank" rel="noreferrer">City instructions ↗</a>
      {desk.phone && <a className="action" href={"tel:+1"+desk.phone.replaceAll("-","")}>
        Call {desk.office} at {desk.phone}
      </a>}
    </aside>
  );
  function go(next: typeof screen) {
    location.current++;
    // iPhone: close the keyboard before the focused field is removed.
    (document.activeElement as HTMLElement | null)?.blur();
    show(next);
    notice("");
    copy(false);
  }
  // Scroll to the top only after the new screen has been drawn.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    status("Unlocking your profile…");
    try {
      setUser(
        await unlock(
          String(form.get("name")),
          String(form.get("password")),
          screen === "create",
        ),
      );
      go("home");
    } catch (err) {
      notice(
        err instanceof Error ? err.message : "Enable storage in this browser.",
      );
    } finally {
      status("");
    }
  }
  async function prepare(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") || "");
    status(
      "Claude is reviewing the issue and Tavily is looking up city guidance.",
    );
    notice("");
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-demo-passcode": code,
        },
        body: JSON.stringify({
          kind: r.kind,
          city: r.city,
          notes: r.description,
          image: r.image.split(",")[1] || "",
        }),
      });
      if (res.status === 401) lock(true);
      const data = await res.json();
      if (!res.ok) {
        notice(data.error);
        return;
      }
      set({ ...r, ...data });
      go("review");
    } catch {
      notice("The connection failed. You can continue manually.");
    } finally {
      status("");
    }
  }
  async function persist(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!r.location.trim() || !r.description.trim()) {
      notice("Include the location and a description.");
      return;
    }
    status("Saving…");
    const item = { ...r, id: r.id || crypto.randomUUID() };
    try {
      setUser(
        await save(user, [
          item,
          ...user.reports.filter((x) => x.id !== item.id),
        ]),
      );
      set(item);
      go("saved");
      notice(
        item.reference
          ? "Your reference was saved on this device."
          : "Your draft is saved. Finish on the linked site.",
      );
    } catch {
      notice("Unable to save. Check your browser storage.");
    } finally {
      status("");
    }
  }
  const edit = screen === "edit";
  const review = screen === "review";
  const create = screen === "create";
  function locate() {
    const n = ++location.current;
    if (!navigator.geolocation) {
      notice("Enter the nearest address instead.");
      return;
    }
    notice("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (location.current !== n) return;
        set((old) => ({
          ...old,
          location:
            coords.latitude.toFixed(6) + ", " + coords.longitude.toFixed(6),
        }));
        notice("Check the coordinates before continuing.");
      },
      () => {
        if (location.current === n)
          notice("Enter the nearest address or intersection instead.");
      },
      { timeout: 9000, enableHighAccuracy: true },
    );
  }
  const category = (
    <label>
      Issue type
      <select
        value={r.kind}
        onChange={(e) => set({ ...r, kind: e.target.value as Issue })}
      >
        {kinds.map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
    </label>
  );
  const details = (
    <label>
      {edit ? "What did you notice?" : "Description"}
      <textarea
        required={review || !r.image}
        maxLength={edit ? 700 : 1000}
        value={r.description}
        placeholder="A pothole is blocking the bike lane."
        onChange={(e) => set({ ...r, description: e.target.value })}
      />
    </label>
  );
  const preview = r.image && (
    <img
      className="preview"
      src={r.image}
      alt="Photo attached to this report"
    />
  );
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
        {user ? (
          <button
            className="link"
            disabled={!!busy}
            onClick={() => {
              setUser(undefined);
              set(empty());
              lock(false);
              go("home");
            }}
          >
            Sign out
          </button>
        ) : (
          <span>Orange County, CA</span>
        )}
      </header>
      <div className="notes" aria-live="polite">
        {busy && <aside role="status">{busy}</aside>}
        {error && <p role="alert">{error}</p>}
      </div>
      {!user && screen === "home" && (
        <>
          <h1>Give your block a voice.</h1>
          <p>
            Spot a pothole, graffiti or a broken sidewalk? Take a photo and turn
            it into a report for your city.
          </p>
          <article>
            <button onClick={() => go("create")}>
              Create a resident profile
            </button>
            <button className="outline" onClick={() => go("login")}>
              Sign in
            </button>
            <small>
              Reports stay encrypted in this browser. This independent portal
              serves Irvine, Santa Ana and Anaheim.
            </small>
          </article>
        </>
      )}
      {!user && screen !== "home" && (
        <>
          <h1>{create ? "Create your profile." : "Welcome back."}</h1>
          <form onSubmit={login}>
            <label>
              Username
              <input
                required
                name="name"
                maxLength={40}
                autoComplete="username"
              />
            </label>
            <label>
              Password
              <input
                required
                name="password"
                type="password"
                minLength={8}
                placeholder="At least eight characters"
                autoComplete={create ? "new-password" : "current-password"}
              />
            </label>
            <p>
              This login works only in this browser. Clearing its data or losing
              your password means losing access to your saved reports.
            </p>
            <button disabled={!!busy}>
              {create ? "Create profile" : "Sign in"}
            </button>
            <button
              disabled={!!busy}
              type="button"
              className="link"
              onClick={() => go(create ? "login" : "create")}
            >
              {create ? "Sign in instead" : "Create a profile"}
            </button>
          </form>
        </>
      )}
      {user && screen === "home" && (
        <>
          <h1>My reports</h1>
          <button
            onClick={() => {
              set(empty());
              go("edit");
            }}
          >
            Report an issue →
          </button>
          {!user.reports.length && (
            <p>Your first saved report will appear here.</p>
          )}
          {user.reports.map((item) => (
            <button
              className="row"
              key={item.id}
              onClick={() => {
                set(item);
                go("saved");
              }}
            >
              {item.image && (
                <img alt="" width="68" height="68" src={item.image} />
              )}
              <span>
                {item.kind} · {item.city}
                <small>{item.location}</small>
                <small>
                  {item.reference
                    ? "Reference entered · " + item.reference
                    : "Draft · City submission pending"}
                </small>
              </span>
            </button>
          ))}
        </>
      )}
      {user && screen !== "home" && (
        <button className="link" disabled={!!busy} onClick={() => go("home")}>
          ← My reports
        </button>
      )}
      {user && (edit || review) && (
        <>
          <h1>{edit ? "What needs fixing?" : "Review your report."}</h1>
          <form onSubmit={edit ? prepare : persist}>
            <fieldset disabled={!!busy}>
              {!edit && preview}
              {edit ? (
                <>
                  <label className="photo">
                    {r.image ? "Change photo" : "Take or upload a photo"}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        e.target.value = "";
                        status("Preparing photo…");
                        notice("");
                        try {
                          set({ ...r, image: await photo(f) });
                        } catch {
                          notice("Choose a smaller JPEG or PNG.");
                        } finally {
                          status("");
                        }
                      }}
                    />
                  </label>
                  {preview}
                  {r.image && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => set({ ...r, image: "" })}
                    >
                      Remove photo
                    </button>
                  )}
                  <div className="fields">
                    <label>
                      City
                      <select
                        value={r.city}
                        onChange={(e) =>
                          set({ ...r, city: e.target.value as City })
                        }
                      >
                        {cities.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    {category}
                  </div>
                </>
              ) : (
                <>
                  <h3>{desk.name}</h3>
                  {routing}
                  {category}
                </>
              )}
              <label>
                Address or intersection
                <input
                  required
                  maxLength={180}
                  value={r.location}
                  onChange={(e) => {
                    location.current++;
                    set({ ...r, location: e.target.value });
                  }}
                  placeholder="Street and nearest cross street"
                />
              </label>
              {edit && (
                <button type="button" className="link" onClick={locate}>
                  Use my current location
                </button>
              )}
              {details}
              {edit ? (
                <>
                  <small>
                    Keep faces and plates out of the photo. AI drafting sends
                    your photo and notes to Claude. Tavily receives the city and
                    issue type.
                  </small>
                  {locked && (
                    <label>
                      Demo passcode
                      <input name="code" type="password" required />
                    </label>
                  )}
                  <button>Draft with Claude and Tavily</button>
                  <button
                    type="button"
                    className="outline"
                    onClick={() => go("review")}
                  >
                    Continue manually
                  </button>
                </>
              ) : (
                <>
                  {r.source && (
                    <aside>
                      {r.guidance}{" "}
                      <a href={r.source} target="_blank" rel="noreferrer">
                        City guidance ↗
                      </a>
                    </aside>
                  )}
                  <button>Save and see where to report</button>
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      set({ ...r, source: undefined, guidance: undefined });
                      go("edit");
                    }}
                  >
                    Edit photo or city
                  </button>
                </>
              )}
            </fieldset>
          </form>
        </>
      )}
      {user && screen === "saved" && (
        <>
          <h1>
            {r.kind} in {r.city}
          </h1>
          <article>
            {preview}
            <p className="text">{reportText(r)}</p>
            {routing}
            {r.source && (
              <p>
                {r.guidance}{" "}
                <a href={r.source} target="_blank" rel="noreferrer">
                  City guidance ↗
                </a>
              </p>
            )}
            {!r.reference && (
              <p>
                Use the report details on the linked form
                {r.image ? ", attach the photo if supported," : ""} and submit it there.
                Saving here does not notify the city.
              </p>
            )}
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(reportText(r));
                  copy(true);
                } catch {
                  notice("Select and copy the report text above.");
                }
              }}
            >
              {copied ? "Report copied." : "Copy report"}
            </button>
            {r.image && (
              <a className="action" download="issue.jpg" href={r.image}>
                Download photo
              </a>
            )}
            <a
              className="action"
              target="_blank"
              rel="noreferrer"
              onClick={() => {
                if (!copied && navigator.clipboard) {
                  void navigator.clipboard.writeText(reportText(r)).then(()=>copy(true)).catch(()=>notice("Use Copy report before opening the form."));
                }
              }}
              href={desk.url}
            >
              {copied ? "Open" : "Copy report and open"} {desk.name} ↗
            </a>
            {!r.reference && (
              <button className="link" onClick={() => go("review")}>
                Edit report
              </button>
            )}
          </article>
          <form onSubmit={persist}>
            <label>
              City reference number
              <input
                required
                pattern={".*\\S.*"}
                maxLength={80}
                defaultValue={r.reference}
                onChange={(e) =>
                  set({ ...r, reference: e.target.value.trim() })
                }
              />
            </label>
            <small>
              Enter the number the city gave you. The portal cannot verify it.
            </small>
            <button disabled={!!busy}>Save reference</button>
          </form>
        </>
      )}
      <footer>For non-emergency issues only. Call 911 in an emergency.</footer>
    </main>
  );
}
