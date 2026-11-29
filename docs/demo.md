# Demo script

Owned by WS5 (QA-07, v1 by Nov 22; QA-09 wires this into Playwright by Nov 28).

> **Note on this v1:** This is the QA-07 demo script draft. The eight steps cover sign-in,
> AI planning, deployment, variables and databases, rollback, AI autofix, the live editor,
> and CLI usage. The sequence, wording, and timings must be confirmed with Hakim during
> rehearsal against the original proposal and the actual application behaviour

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

- Confirm the eight demo steps, sequence, wording, and timings with Hakim against
  the original proposal and the actual application behaviour.
- Perform a full human rehearsal and record any issues or adjustments.
- Run `pnpm demo:check` against staging once the QA-06 and QA-09 Playwright
  implementation is available.
- Record the results of each rehearsal and aim for three consecutive successful
  automated runs before the final submission on Dec 2.

## Video

- Planned recording date: Nov 30, 2026.
- Resolution: 1080p.
- Target duration: approximately 10 minutes.
- Format: one continuous voice-over script over the screen recording.
- Confirm the final demo flow during rehearsal before recording.
