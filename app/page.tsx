"use client";

import { useState, type FormEvent } from "react";
import type { Plan } from "@/lib/plan";

const unknown = "Not confirmed. Call to check.";
type Step = Plan["steps"][number];

function Source({url}:{url:string}) {
  return <a target="_blank" rel="noreferrer" href={url}>{new URL(url).hostname.replace(/^www\./,"")} ↗</a>;
}

function Phone({step}:{step:Step}) {
  return step.phone ? <a href={"tel:"+step.phone.replace(/[^+\d]/g,"")}>{step.phone}</a> : unknown;
}

export default function Home() {
  const [business,setBusiness] = useState("");
  const [city,setCity] = useState("Santa Ana, CA");
  const [code,setCode] = useState("");
  const [locked,setLocked] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [lines,setLines] = useState<string[]>([]);
  const [plan,setPlan] = useState<Plan>();

  async function submit(e:FormEvent) {
    e.preventDefault();
    setBusy(true); setError(""); setLines([]);
    try {
      const response = await fetch("/api/plan",{method:"POST",headers:{"Content-Type":"application/json","x-demo-passcode":code},body:JSON.stringify({business,city})});
      if (response.status===401) setLocked(true);
      if (!response.ok) {
        setError((await response.json()).error);
        return;
      }
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      while (true) {
        const {done,value} = await reader.read();
        if (done) throw new Error();
        const rows = (buffer+value).split("\n");
        buffer = rows.pop()!;
        for (const row of rows) {
          const event = JSON.parse(row);
          if (event.error) {setError(event.error); return;}
          if (event.plan) {setPlan(event.plan); return;}
          if (event.line) setLines(old=>[...old,event.line]);
        }
      }
    } catch { setError("The connection ended early. Please try again."); }
    finally { setBusy(false); }
  }

  return <main>
    <header><strong>Open Sign</strong><span>Claude × Tavily</span></header>
    {!plan ? <>
      <h1>What are you opening?</h1>
      <p>Find the permits, fees and people to call before you open. See nearby competitors and three ways to reach your first customers.</p>
      <form onSubmit={submit}>
        <label>Business type<input required minLength={2} maxLength={90} disabled={busy} placeholder="Taco truck" value={business} onChange={e=>setBusiness(e.target.value)}/></label>
        <label>City<input required minLength={2} maxLength={90} disabled={busy} value={city} onChange={e=>setCity(e.target.value)}/></label>
        {locked && <label>Demo passcode<input required type="password" disabled={busy} value={code} onChange={e=>setCode(e.target.value)}/></label>}
        <button disabled={busy}>{busy?"Building your checklist…":"Build my checklist →"}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {busy && <section role="log">{lines.map((line,i)=><p key={i}>{line}</p>)}</section>}
    </> : <>
      <button className="back" onClick={()=>setPlan(undefined)}>← Change business or city</button>
      <h1>{business} in {city}</h1>
      <h2>Your opening checklist</h2>
      <p>Confirm which requirements apply to your location and business before filing.</p>
      {plan.steps.map((step,i)=><article key={i}>
        <h3>{i+1}. {step.title}</h3>
        <p>{step.requirement || unknown}</p>
        <dl>{(["office","form","cost","timing","phone"] as const).map(field=><div key={field}><dt>{field}</dt><dd>{field==="phone"?<Phone step={step}/>:step[field]||unknown}</dd></div>)}</dl>
        <Source url={step.url}/>
      </article>)}
      <h2>Who to call</h2>
      {plan.steps.filter((s,i,a)=>a.findIndex(t=>t.office===s.office && t.phone===s.phone)===i).map((step,i)=><article key={i}><h3>{step.office||step.title}</h3><p><Phone step={step}/></p><Source url={step.url}/></article>)}
      <h2>Local market</h2>
      {plan.competitors.length ? <>
        {plan.competitors.map(c=><article key={c.name}><h3>{c.name}</h3><p>{c.detail||unknown}</p><Source url={c.url}/></article>)}
        {plan.gap && <aside><h3>A gap to test</h3><p>{plan.gap}</p></aside>}
      </> : <p>We could not verify any local competitors from this search.</p>}
      <h2>First customers</h2>
      <ol>{plan.moves.map(move=><li key={move}>{move}</li>)}</ol>
    </>}
  </main>;
}
