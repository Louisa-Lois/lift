# Demo script

Owned by WS5 (QA-07, v1 by Nov 22; QA-09 wires this into Playwright by Nov 28).

> **Note on this v1:** I don't have the original written proposal in the repo to copy the eight
> steps from verbatim, so this draft reconstructs them from what the product actually does
> (PRDs, `start-here.md`'s dates, and the code itself) — sign in, AI plan, deploy, variables,
> rollback, autofix, live editor, CLI. Walk through it once with Hakim and fix the exact wording,
> order, and timings against the real proposal and against how the app actually behaves once
> rehearsed.

A fallback account (`demo-fallback`) holds a project already parked at the state each step needs,
so any single failure on stage can skip straight to the next one.

| # | Step | Repo / branch | Click or command | What should appear | Time | Fallback |
|---|------|---------------|-------------------|---------------------|------|----------|
| 1 | Sign in | — | "Sign in with GitHub" → authorize | Dashboard home, empty project list | ~15s | `demo-fallback` is already signed in (saved session) |
| 2 | Connect a repo, get an AI plan | `lift-demo/next-hello` @ `main` | Paste repo URL → "Plan with AI" | Plan card: one `web` service, port 3000, no database, no variables, confidence shown | ~15s | `demo-fallback` has this project already planned, ready to apply |
| 3 | Apply and deploy | `lift-demo/next-hello` @ `main` | "Apply & Deploy" | Build log streams (Railpack), then Deploying → Active, live URL opens to "Hello from Lift 👋" | ~60–90s | `demo-fallback` has an existing deployment — click "Redeploy," or just open the live URL |
| 4 | Variables and a database | `lift-demo/express-postgres` @ `main` | Connect repo → Variables tab → "Add database" → Postgres → deploy | `DATABASE_URL` appears, filled in automatically; the live page shows a timestamp from the database | ~60s | `demo-fallback` project already has Postgres attached — just open the live URL |
| 5 | Rollback | `lift-demo/express-postgres` @ `main` | Deployments tab → pick the previous deployment → "Rollback" | Status flips to the older deployment; live URL keeps answering throughout | ~20s | `demo-fallback` project already has 2+ deployments to roll between |
| 6 | AI autofix | `lift-demo/broken-port` @ `main` | Connect repo → deploy | Health check fails (port mismatch) → a diagnosis appears: category `wrong_port` → the fix applies automatically → redeploys → Active | ~2–3 min (includes the health-check timeout) | `demo-fallback` project already sits at "diagnosis applied, redeploying" — or show the diagnosis from its history |
| 7 | Live editor | `lift-demo/next-hello` @ `main` | Open the editor on `app/page.tsx` in two browser windows; type in one | The other window updates live; "Save & Deploy" triggers a new deployment | ~30s | A short screen recording of this step, cued up and ready |
| 8 | The CLI | `lift-demo/next-hello` @ `main` | In a terminal: `lift status`, then `lift logs --follow` | Same project's status and live logs, from the terminal | ~20s | A cued-up terminal recording |

## Rehearsal

- `pnpm demo:check` runs these same eight steps as a Playwright test (QA-06 for steps 1–5,
  QA-09 adds 6–8) against staging.
- From Nov 24: one full human run plus `pnpm demo:check`, daily. Three green runs in a row
  before Dec 2.

## Video

Recorded Nov 30, 1080p, ~10 minutes, one continuous voice-over script read over the screen
recording — not line-by-line pointing cues.
