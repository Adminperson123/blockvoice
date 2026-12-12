"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Plan } from "@/lib/plan";

const unknown = "Not confirmed. Call to check.";
type Step = Plan["steps"][number];

function Source({ url }: { url: string }) {
  return (
    <a target="_blank" rel="noreferrer" href={url}>
      {new URL(url).hostname.replace(/^www\./, "")} ↗
    </a>
  );
}

function Phone({ step }: { step: Step }) {
  return step.phone ? (
    <a href={"tel:" + step.phone.replace(/[^+\d]/g, "")}>{step.phone}</a>
  ) : (
    unknown
  );
}

function Progress({ lines }: { lines: string[] }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(interval);
  }, []);
  return (
    <section>
      <div className="bar">
        <h2>Research in progress</h2>
        <span>{elapsed}s</span>
      </div>
      <p>
        Claude is using Tavily to check local sources. This usually takes about
        a minute.
      </p>
      <div role="log">
        {lines.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>
    </section>
  );
}

function Copy({ plan, heading }: { plan: Plan; heading: string }) {
  const [state, setState] = useState("Copy checklist");
  const content = [
    heading,
    ...plan.steps.map((step, i) =>
      [
        i + 1 + ". " + step.title,
        step.requirement || unknown,
        "Office: " + (step.office || unknown),
        "Form: " + (step.form || unknown),
        "Cost: " + (step.cost || unknown),
        "Timing: " + (step.timing || unknown),
        "Phone: " + (step.phone || unknown),
        step.url,
      ].join("\n"),
    ),
  ].join("\n\n");
  return (
    <>
      <button
        className="copy"
        aria-live="polite"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(content);
            setState("Checklist copied.");
          } catch {
            setState("Select and copy below.");
          }
        }}
      >
        {state}
      </button>
      {state === "Select and copy below." && (
        <textarea
          aria-label="Checklist text"
          readOnly
          onFocus={(e) => e.target.select()}
          value={content}
        />
      )}
    </>
  );
}

export default function Home() {
  const [business, setBusiness] = useState("");
  const [city, setCity] = useState("Santa Ana, CA");
  const [code, setCode] = useState("");
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lines, setLines] = useState<string[]>([]);
  const [plan, setPlan] = useState<Plan>();

  async function submit(e: FormEvent) {
    e.preventDefault();
    window.scrollTo(0, 0);
    setBusy(true);
    setError("");
    setLines([]);
    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-demo-passcode": code,
        },
        body: JSON.stringify({ business, city }),
      });
      if (response.status === 401) setLocked(true);
      if (!response.ok) {
        setError((await response.json()).error);
        return;
      }
      const reader = response
        .body!.pipeThrough(new TextDecoderStream())
        .getReader();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) throw new Error();
        const rows = (buffer + value).split("\n");
        buffer = rows.pop()!;
        for (const row of rows) {
          const event = JSON.parse(row);
          if (event.error) {
            setError(event.error);
            return;
          }
          if (event.plan) {
            setPlan(event.plan);
            return;
          }
          if (event.line) setLines((old) => [...old, event.line]);
        }
      }
    } catch {
      setError("The connection ended early. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <header>
        <strong>
          <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
            <path
              d="M6 18 19 5l15 13"
              stroke="currentColor"
              strokeWidth="2"
              fill="none"
            />
            <circle cx="19" cy="5" r="3" fill="currentColor" />
            <g transform="rotate(-6 20 24)">
              <rect x="1" y="13" width="38" height="23" rx="4" fill="#116046" />
              <path
                d="M8 21h24M13 28h14"
                stroke="#ffda96"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </g>
          </svg>
          Open Sign
        </strong>
        <span>Claude × Tavily</span>
      </header>
      {busy ? (
        <Progress lines={lines} />
      ) : !plan ? (
        <>
          <h1>What are you opening?</h1>
          <p>
            Find the permits, fees and people to call before you open. See
            nearby competitors and three ways to reach your first customers.
          </p>
          <form onSubmit={submit}>
            <div className="fields">
              <label>
                Business type
                <input
                  required
                  minLength={2}
                  maxLength={90}
                  disabled={busy}
                  placeholder="Taco truck"
                  value={business}
                  onChange={(e) => setBusiness(e.target.value)}
                />
              </label>
              <label>
                City
                <input
                  required
                  minLength={2}
                  maxLength={90}
                  disabled={busy}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </label>
            </div>
            {locked && (
              <label>
                Demo passcode
                <input
                  required
                  autoFocus
                  type="password"
                  disabled={busy}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
            )}
            <button>Build my checklist →</button>
          </form>
          {error && <p role="alert">{error}</p>}
          <div className="examples">
            {["Taco truck", "Nail salon"].map((name, i) => {
              const place = i ? "Anaheim" : "Santa Ana";
              return (
                <button
                  key={name}
                  onClick={() => {
                    setCity(place + ", CA");
                    setBusiness(name);
                    setError("");
                  }}
                >
                  {name} in {place}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <button
            className="back"
            onClick={() => {
              window.scrollTo(0, 0);
              setPlan(undefined);
            }}
          >
            ← Change business or city
          </button>
          <h1>
            {business} in {city}
          </h1>
          <div className="bar">
            <h2>Your opening checklist</h2>
            <Copy plan={plan} heading={business + " in " + city} />
          </div>
          <p>
            Confirm which requirements apply to your location and business
            before filing.
          </p>
          {plan.steps.map((step, i) => (
            <article key={i}>
              <h3>
                {i + 1}. {step.title}
              </h3>
              <p>{step.requirement || unknown}</p>
              <dl>
                {(["office", "form", "cost", "timing", "phone"] as const).map(
                  (field) => (
                    <div key={field}>
                      <dt>{field}</dt>
                      <dd>
                        {field === "phone" ? (
                          <Phone step={step} />
                        ) : (
                          step[field] || unknown
                        )}
                      </dd>
                    </div>
                  ),
                )}
              </dl>
              <Source url={step.url} />
            </article>
          ))}
          <h2>Who to call</h2>
          {plan.steps
            .filter(
              (s, i, a) =>
                a.findIndex(
                  (t) =>
                    (t.office || t.title) === (s.office || s.title) &&
                    t.phone === s.phone,
                ) === i,
            )
            .map((step, i) => (
              <article key={i}>
                <h3>{step.office || step.title}</h3>
                <p>
                  <Phone step={step} />
                </p>
                <Source url={step.url} />
              </article>
            ))}
          <h2>Local market</h2>
          {plan.competitors.length ? (
            <>
              {plan.competitors.map((c) => (
                <article key={c.name}>
                  <h3>{c.name}</h3>
                  <p>{c.detail || unknown}</p>
                  <Source url={c.url} />
                </article>
              ))}
              {plan.gap && (
                <aside>
                  <h3>A gap to test</h3>
                  <p>{plan.gap}</p>
                </aside>
              )}
            </>
          ) : (
            <p>We could not verify any local competitors from this search.</p>
          )}
          <h2>First customers</h2>
          <ol>
            {plan.moves.map((move) => (
              <li key={move}>{move}</li>
            ))}
          </ol>
        </>
      )}
    </main>
  );
}
