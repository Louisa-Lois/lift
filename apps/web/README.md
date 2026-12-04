# @lift/web

The dashboard and the live editor (Next.js App Router). **Owner:** WS2 Front end. **Spec:** [docs/prd/02-frontend.md](../../docs/prd/02-frontend.md).

**Today:** the app shell with its sidebar, sign-in, the projects page, Deploy from GitHub, deployments with live logs (FE-01 to FE-05), variables (FE-07), databases (FE-08), runtime logs with search in the service panel's Logs tab (FE-09), API tokens (part of FE-11), the live editor (FE-13) with "Edit with AI", which shows the assistant's rewrite of the selected code as a diff before anything changes, and Ask Lift: a drawer on every project page (the Ask Lift button, or ⌘J / Ctrl+J) where the assistant answers questions about the project as it looks things up, read-only. A failed deployment has "Ask Lift why". When a change would help, Ask Lift proposes it as a card: an editor approves or rejects it, and an approved one runs at once, as them. A service's Settings tab lists its domains: Lift's address, and custom ones with the DNS record each needs and a Verify button (BE-22). Its Metrics tab draws CPU, memory and network over the last hour, 6 hours or day (plain SVG, `components/metrics/`), each running service's card shows its CPU over the last hour, and `/p/[projectId]/usage` lists each service's vCPU-hours, GB-hours and illustrative cost for the last 7 days (FE-12).
- Tailwind CSS v4 and shadcn/ui take every colour, font and radius from `src/styles/theme.css`, which Louisa owns (`docs/briefs/louisa-design.md`).
- Signed-in screens live in `src/app/(app)/`, behind a guard that sends signed-out visitors to `/login?next=…`. The sign-in page explains invite-only and failed sign-ins.
- The sidebar (UI-03) links the main pages and the docs, lists the services of the project you're in with live status dots, and shows whether Lift's API answers; on phones it's a drawer. The editor keeps a slim top bar.
- `/projects` lists projects as cards or a list, with search, sort and counts, and creates projects; each card shows its services' statuses, its databases and the commit it last deployed (UI-03); `/new` picks a repo (search, or a pasted GitHub URL) and creates a service with "Configure manually"; `/p/[projectId]` is the project canvas (below).
- `/p/[projectId]/deployments/[deploymentId]` shows a deployment with its timeline and live log (virtualised, ANSI colours as spans). Logs and project events stream over `fetch`, resuming after the last event; project events update the query cache, so statuses move without a reload.
- The service panel is a sheet over `/p/[projectId]` that keeps the URL in sync (`?service=&tab=`): Deployments, Variables, Logs and Settings. The Variables tab masks values, reveals one for editors, stages edits until Save, has a raw `.env` editor with a review of what changes, and "Add from .env". After a save, a banner says how many changes wait for a deploy.
- The Logs tab (FE-09) shows what the running app prints: the last 500 lines, then new ones live (`useServiceLogs`, resuming after a dropped connection). Search covers the last 20,000 lines, ignoring case, with a match count. Copy and Download .log take what's shown.
- Deployments: each row's menu has View logs · Rollback to this · Copy ID, with rollback offered only where `rollbackTarget` from `@lift/shared` allows it, and the reason shown otherwise. The deployment page has Cancel (queued or building), Rollback and Redeploy; a live service has Restart. Each asks first and says what it does.
- The project page's Databases section adds the project's Postgres, follows it from provisioning to ready, shows its credentials to editors (the password behind an eye) and deletes it once its name is typed.
- `/account/tokens` (in the user menu) creates personal tokens for the CLI, shows each one once, and revokes them. The plaintext stays in the dialog's state, never in the query cache. `ConfirmDialog` asks before revoking, and before every later destructive action.
- Every request goes through the typed client in `src/lib/api.ts`; forms validate with the shared Zod schemas, and the API's field errors land on their inputs.
- `NEXT_PUBLIC_USE_MOCKS=1` answers from `@lift/shared/fixtures` (src/mocks).
- In development, `/api/*` on this origin is proxied to the API on port 4000, so the session cookie works without CORS; `@lift/shared` is compiled through `transpilePackages`.
**Project page (FE-06):** a canvas of the project's services and databases on a dotted grid, with a line from each service to the database whose connection string it gets (`ProjectDetail.connections`). Statuses stay live through the project stream, a line moves while its service deploys, and a card opens the service panel (`?service=&tab=`). Beside it (below it on narrow screens), the activity feed (UI-03) says who deployed what, what went live or failed and what the assistant did, from `GET /projects/:id/events`; the stream adds each new event at the top.

**Next:** metrics charts.

| Command | What it does |
| --- | --- |
| `pnpm --filter @lift/web dev` | Start on port 3000 |
| `NEXT_PUBLIC_USE_MOCKS=1 pnpm --filter @lift/web dev` | The same, answering API calls from `@lift/shared/fixtures` (`src/mocks/`); calls without a mock go to the real API |
| `pnpm --filter @lift/web typecheck` | Generate Next's route types, then run TypeScript |
| `pnpm --filter @lift/web test` | Vitest: the theme's variables, no hard-coded colours, component tests |
| `pnpm --filter @lift/web build` | Production build |

Rules:

- Colours come only from the theme: classes like `bg-card`, `text-muted-foreground`, `border-border` or `bg-status-active`, never palette classes (`bg-zinc-900`) or hex values. A test enforces it outside `src/components/ui/`.
- Add shadcn/ui components with `pnpm dlx shadcn@4.23.0 add <name> -y` from this folder. They land in `src/components/ui/`; run `pnpm format` afterwards.
- Pages that update live are client components. No server actions and no route handlers: the API is a separate service.
