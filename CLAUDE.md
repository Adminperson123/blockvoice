# Build event starter

@AGENTS.md

A small Claude app that already builds. Oscar opens this folder at a build event and says what to
build. There are about two hours. Read `PLAYBOOK.md` for the time plan.

## The one rule

**Demo path first, deploy early.** Pick the single path the audience will see. Make it work end to
end, even if it is ugly. Deploy it. Only then improve it. Do not build anything that is not on the
demo path.

## What is here

| File | What it does |
| --- | --- |
| `app/page.tsx` | The whole UI. A chat that streams, with a "Tool used" line when Claude calls a tool. |
| `app/api/chat/route.ts` | POST. Streams the reply to the browser as JSON lines. Holds the system prompt. |
| `app/api/extract/route.ts` | POST `{ text }`. Returns JSON checked against a zod schema. |
| `lib/claude.ts` | The only file that calls Claude: `streamChat`, `runWithTools`, `extract`, the tools, the model ids. |
| `lib/guard.ts` | Guards for the API routes: size caps, a rate limit per IP, the optional passcode. |
| `tests/` | Fast tests. No network. They use canned API replies. |

Stack: Next.js 16 (App Router, TypeScript, Tailwind 4), `@anthropic-ai/sdk`, zod. No database and
no login. Add one only if the demo path needs it.

## Where to add a feature

- **A new thing Claude can do (a tool):** `lib/claude.ts`. Copy `getCurrentTime`, change the name,
  the zod schema and `run()`, then add it to `defaultTools`. The chat shows it by itself.
- **How the assistant talks or what it knows:** `SYSTEM` in `app/api/chat/route.ts`.
- **Text in, JSON out:** change the `Summary` schema in `app/api/extract/route.ts`, or add a new
  route that calls `extract(prompt, schema)`.
- **A one-off call with tools and no streaming:** `runWithTools(messages, tools)`.
- **A new server endpoint:** `app/api/<name>/route.ts`. Call `guard(request)` first, check the
  body with a zod schema that has size caps, then call `lib/claude.ts`.
- **The screen:** `app/page.tsx`. A new page is `app/<name>/page.tsx`.
- **A quick, cheap call:** pass `{ model: FAST_MODEL }`. For a hard task pass `{ effort: "high" }`.
- **Replies get cut off:** raise `CHAT_MAX_TOKENS` in `app/api/chat/route.ts` (2,000 now, and it
  counts the model's thinking). `extract` uses the fast model with a 2,000 cap unless you pass
  `{ model: MODEL, maxTokens }`.

## Claude API rules

- Load the `claude-api` skill before you change `lib/claude.ts`. Do not write Claude API code from
  memory. The API changed a lot in 2026.
- Main model: `claude-fable-5-2` (override with the `CLAUDE_MODEL` env var). Fast model:
  `claude-haiku-5-5`.
- On these models do not send `temperature`, `top_p`, `thinking` budgets, a forced `tool_choice`,
  or a prefilled assistant message. The main model answers each one with a 400 error.
- The key is read only from `process.env.ANTHROPIC_API_KEY`, on the server. Never import
  `lib/claude.ts` code into a `"use client"` file (types are fine). Never add a `NEXT_PUBLIC_` key.
- The browser sends the chat history back as plain text each turn. Keep it append-only.

## Guards on the API routes

Both routes spend Oscar's API key, so both call `guard(request)` from `lib/guard.ts` first.

- Size caps: a chat is at most 40 messages, 8,000 characters each, 32,000 in total. Extract text
  is at most 20,000 characters. Over a cap is a 400.
- Rate limit: 20 requests per minute per IP, both routes together, then a 429. It is counted in
  memory on each server instance. It is a demo guard, not real protection. The IP comes from the
  host's own header (x-vercel-forwarded-for, trusted only on Vercel), never from the first address a
  caller sends.
  One more cap ignores the IP: 300 requests a minute in total from callers who passed the passcode.
  A DEMO_PASSCODE under 12 characters is refused: its length is what stops guessing. Past 600 wrong
  passcodes a minute from everyone together, no passcode is tried until the minute is over.
- Passcode: when the `DEMO_PASSCODE` env var is set, both routes need the `x-demo-passcode` header
  or answer 401. The page then shows a passcode field. When it is not set, nothing changes.
- Set DEMO_PASSCODE (12 or more characters) before the first public deploy, so strangers cannot spend the API key.

## Run and check

```bash
npm run dev         # http://localhost:3000 (one dev server at a time on this Mac)
npm run typecheck   # next typegen + tsc --noEmit
npm test            # about one second, no network
npm run build       # production build
```

Run one heavy command at a time. Run `typecheck` and `test` after each change, and `build` before
each deploy.

For local use the key goes in `.env.local` (copy `.env.example`). Oscar types the key into that
file himself. Never ask for it in chat, never print it, never commit it. Without a key the app
still loads and the API answers `500 { "error": "ANTHROPIC_API_KEY is not set" }`.

## Deploy

1. Ask Oscar before the first deploy. `vercel deploy --prod` from this folder creates a new Vercel
   project.
2. Oscar sets the key himself: `vercel env add ANTHROPIC_API_KEY production`. He types the value
   into the prompt. It is never pasted in chat.
3. Oscar sets the passcode the same way: `vercel env add DEMO_PASSCODE production`. He tells the
   people who should try the demo.
4. Run `vercel deploy --prod` again so the new deploy picks up both values.
5. Open the live URL on a phone and run the demo path once.

## Next.js notes

- This is Next.js 16.5. Before you use a Next API that this repo does not use yet, read the guide
  in `node_modules/next/dist/docs/`.
- Cache Components is on (the default). Do not export `runtime` or `dynamic` from a route. A server
  component that reads live data must sit inside `<Suspense>`; see
  `node_modules/next/dist/docs/messages/blocking-route.md` if the build complains.
- No emojis in the UI. No glow, blur or gradient effects. Keep it working on a phone.
