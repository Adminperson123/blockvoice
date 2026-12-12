# BlockVoice

Built at the Claude Community x Tavily Build Day, Orange County, December 12, 2026. Track: City Hall Decoded.

Live: https://build-event-starter.vercel.app (about page and phone install steps: `/about`)

A resident reports a street problem with one photo. BlockVoice finds the place, names the problem,
finds the city's own reporting page, writes the email to the city's 311 desk, and keeps the report on
a public feed until someone confirms it is fixed.

## What it does

- One photo is the whole report. The phone adds the location, or the reporter types an address.
- AI names the problem from the picture: Claude when `ANTHROPIC_API_KEY` is set (`lib/report.ts`,
  `lib/claude.ts`), otherwise OpenAI (`lib/openai.ts`). The live site runs on OpenAI today.
- A place can be typed or dictated as a description ("the overpass where the 10 crosses the 405")
  and the AI turns it into a map pin, marked approximate.
- Tavily searches the city's own website for how to report it and the link is shown on the report
  (`lib/snap.ts`, `lib/report.ts`). Only links on the city's own domain are kept.
- The email to the city is written from a fixed list of published city inboxes (`lib/cities.ts`,
  `lib/mail.ts`). Nothing in a photo can change where it goes.
- The public feed puts the longest open report first. Each open report is green, yellow or red
  against the goal the city itself publishes, and the open time grows as it ages.
- Reporters earn points for reports and for checking other people's reports. A report shows as fixed
  only when its reporter, or two other reporters, say so (`supabase/schema.sql`, `record_check`).
- Any open report has a link that opens a letter to the resident's council member in their own email app.

See `PITCH.md` for the demo script and what is true today, and `docs/feasibility-311.md` for a study
of automated filing in other US cities.

## Stack

Next.js 16 (App Router, TypeScript), the Claude API (`@anthropic-ai/sdk`), the OpenAI API, Tavily (`@tavily/core`),
Supabase (Postgres and photo storage), deployed on Vercel.

## Run it

```bash
cp .env.example .env.local   # then add the keys named in that file
npm run dev
npm run typecheck && npm test && npm run build
```

Reports marked Demo in the feed are examples added with `supabase/demo.mts`. Their photos are from
Wikimedia Commons and each one names its author and license.
