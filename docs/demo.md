# Demo script

Owned by WS5 (QA-07, v1 by Nov 23; QA-09 Playwright integration target: Nov 28).

> **Note on this v1:** This is the QA-07 demo script draft. The eight steps cover sign-in,
> AI planning, deployment, variables and databases, rollback, AI autofix, the live editor,
> and CLI usage. The sequence, wording, and timings must be confirmed with Hakim during
> rehearsal against the original proposal and the actual application behaviour.

The fallback account and its projects are still to be confirmed. Once prepared, the account
should hold projects in the required states so that a failure during the live demo can be
handled by switching to a prepared example.

| # | Step | Repo / branch | Click or command | What should appear | Time | Fallback |
|---|------|---------------|------------------|---------------------|------|----------|
| 1 | Sign in | — | "Continue with GitHub" → authorize | Dashboard home and the projects list | ~15s | Confirm fallback account and saved session with Hakim |
| 2 | Connect a repo, get an AI plan | `Lift-platform/next-hello` @ `main` | Select the repository from the list → "Continue with AI" | Plan card: one `web` service, port 3000, no database, no variables, confidence shown | ~15s | Prepare a fallback project with an approved plan before rehearsal |
| 3 | Apply and deploy | `Lift-platform/next-hello` @ `main` | "Approve and deploy" | Build log streams (Railpack), then Deploying → Active; live URL opens to "Hello from Lift 👋" | ~60–90s | Prepare an existing deployment and live URL before rehearsal |
| 4 | Variables and a database | `Lift-platform/lift-express-postgres` @ `main` | Connect repo → Variables tab → "Add Postgres" → deploy | `DATABASE_URL` appears and is filled in automatically; the live page shows a timestamp from the database | ~60s | Prepare a fallback project with Postgres attached before rehearsal |
| 5 | Rollback | `Lift-platform/lift-express-postgres` @ `main` | Deployments tab → select the previous deployment → "Rollback to this" → confirm with "Roll back" | Status switches to the older deployment; live URL keeps answering throughout | ~20s | Prepare a project with at least two deployments |
| 6 | AI autofix | `Lift-platform/lift-broken-port` @ `main` | Connect repo → deploy | Health check fails (port mismatch) → diagnosis appears with category `wrong_port` → fix applies → redeploys → Active | ~2–3 min (includes health-check timeout) | Prepare a project with a diagnosis in its history, or use a screen recording |
| 7 | Live editor | `Lift-platform/next-hello` @ `main` | Open the editor on `app/page.tsx` in two browser windows; type in one | The other window updates live; "Commit & deploy" opens a dialog to enter a commit message before deployment | ~30s | A short screen recording of this step, cued up and ready |
| 8 | The CLI | `Lift-platform/next-hello` @ `main` | Before the demo, run `lift login` and `lift link`; then run `lift status` and `lift logs --follow` | Same project's status and live logs, from the terminal | ~20s | A cued-up terminal recording |

## Rehearsal

- Confirm the eight demo steps, sequence, wording, repository names, and timings with Hakim
  against the original proposal and the actual application behaviour.
- Confirm that the demo repositories have been copied into the `Lift-platform` organization
  and that the application can access them.
- Confirm the fallback GitHub account, bot login, allowed-login configuration, and prepared
  fallback projects with Hakim before rehearsal.
- Perform a full human rehearsal and record any issues or adjustments.
- Run `pnpm demo:check` against production (`app.trylift.dev`) once the QA-06 and QA-09
  Playwright implementation is available.
- Record the results of each rehearsal and aim for three consecutive successful automated
  runs before the final submission on Dec 2.

## Video

- Planned recording date: Nov 30, 2026.
- Resolution: 1080p.
- Target duration: approximately 10 minutes.
- Format: one continuous voice-over script over the screen recording.
- Confirm the final demo flow during rehearsal before recording.
