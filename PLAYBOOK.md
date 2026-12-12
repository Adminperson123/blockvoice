# Two-hour build playbook

One page. Keep it open. The clock decides, not the idea.

## 0 to 10 min: pick it

- Write one sentence: **"X for Y that does Z."** If it needs an "and", cut it.
- Write the one demo path: the three or four clicks the audience will watch.
- Write what you will fake. Anything off the demo path is fake or missing.
- Tell the coding agent the sentence and the demo path. Nothing else yet.

## 10 to 30 min: make the demo path work, ugly

- Go end to end first: input, Claude, result on screen.
- Use what is here. A new tool goes in `lib/claude.ts`. The prompt goes in `app/api/chat/route.ts`.
- No styling. No extra pages. No login. No database unless the demo dies without one.
- Done means you can click through the demo path once without touching code.

## 30 to 40 min: first deploy

- Run `npm run typecheck`, `npm test`, `npm run build`.
- Deploy with `vercel deploy --prod`. Set `ANTHROPIC_API_KEY` with `vercel env add`, then deploy
  again.
- Set DEMO_PASSCODE (12 or more characters) before the first public deploy, so strangers cannot spend the API key.
- Open the live link on your phone and run the demo path. From now on there is always a working
  link.

## 40 to 90 min: the one impressive thing

- Pick the single moment that makes people say "wait, it did that?"
- Put all the time here. Usually it is a better tool, real data, or a result that looks finished.
- Deploy after each step that works. If a step breaks the demo path, roll it back.
- At minute 75, stop starting new things.

## 90 to 110 min: polish the demo path only

- Fix what the audience will see: the first screen, the wait, the result.
- Seed demo data so nothing starts empty. Pick the exact inputs you will type.
- Handle the one error that could happen on stage. Leave the rest.
- Final deploy at minute 105. After that, no code changes.

## 110 to 120 min: rehearse the 60-second pitch

- 10 seconds: who has the problem.
- 10 seconds: the one sentence.
- 30 seconds: the live demo path, on the deployed link.
- 10 seconds: what you would build next.
- Say it out loud twice, with a timer. Keep a screen recording as a backup.

## If you fall behind

- Behind at minute 30: cut scope until the demo path works. Do not skip the deploy.
- Behind at minute 90: stop building. Polish and rehearse what works.
