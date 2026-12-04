# Lift

Deploy a GitHub repo in a few clicks, edit its code live with your team, and get an AI that explains what broke and asks before it changes anything.

Lift is a platform-as-a-service built for the Web Technologies final project at Ashesi University in 2026. It runs in production at **https://app.trylift.dev**. Sign-in there is invite-only.

![A project in Lift: its services and database on the canvas, with the Mission log beside them](docs/images/canvas.webp)

## What Lift does

### Deploy

- **Deploy from GitHub with an AI plan.** Pick a repo and Lift's planner reads it: the file tree, `package.json` and other manifests, `.env.example`, framework configs, the README and database schemas. It proposes the service's build and start commands, port and health check, a Postgres database if the code uses one, and every variable the app reads. You review and edit the plan before anything is created.
- **Railpack builds every app on BuildKit,** so no Dockerfile is needed, and one in the repo isn't used. Each app gets its own HTTPS address.
- **Every push deploys.** Lift checks GitHub's webhook signature, and never deploys the same commit twice.
- **Watch it go live.** Launch steps (Queued, Building, Deploying, Live) and the build log update live. A deploy that crashes or fails its health check never replaces the version that's running.
- **Roll back, cancel, restart or redeploy** in a click. A rollback reuses the earlier image, so nothing is rebuilt.
- **Custom domains** get their own certificate once Lift has checked the DNS record.
- **Postgres databases,** each connected to its services through `DATABASE_URL`.

![Lift reading a repo to plan its deployment](docs/images/planning.webp)

### Run

- **Runtime logs** follow live, with search over each service's last 20,000 lines, copy and download.
- **Metrics:** CPU, memory and network for each service over the last hour, 6 hours or day. A usage page adds vCPU-hours, GB-hours and an illustrative cost.
- **The project canvas** shows services and databases with their live status and the lines between them. The Mission log lists everything that happens in the project as it happens.

<img src="docs/images/metrics.webp" alt="The Metrics tab: CPU, memory and network graphs for one service" width="420">

### Code together

- **A live editor** in the browser where several people edit the same file at once, with everyone's cursor, who's here, and follow mode. Built on Monaco and Yjs.
- **Edit with AI (⌘I):** select some code, say what should change, review the diff, then accept it.
- **Commit & deploy** commits to GitHub as you, and a lift-off panel follows the deployment it starts.

![The live editor after Commit & deploy, with the lift-off panel showing the new version live](docs/images/editor.webp)

### AI that asks first

- **Diagnosis and autofix.** A failed deploy gets a diagnosis: the failure's category, a one-line cause and the log lines that show it. Autofix applies only a few safe changes by itself: the port, the health check path, more memory, or a runtime version. It gives up after three attempts. Anything else, such as a new start command, is proposed for you to approve. These rules are enforced in code, not only in the prompt.
- **Ask Lift (⌘J)** answers questions about a project in plain words. It looks up deployments and their diagnoses, build and runtime logs, metrics, the repo's files and recent activity, and quotes what it found. When a rollback, redeploy, restart, settings change or new database would help, it proposes it as a card. Nothing happens until an editor approves.
- **An MCP server** lets coding agents such as Claude Code, Cursor and Codex use Lift with your own token. They can list projects, create one from a repo, deploy, check a deployment, read logs, set variables, add a database and roll back.
- **Evaluated:** `evals/` runs the planner on real repos, deploys deliberately broken apps to measure autofix, and tries prompt-injection attacks against each stage. Results are in `evals/results/`.

<img src="docs/images/ask-lift.webp" alt="Ask Lift explaining a failed deploy, with an approved rollback card" width="420">

### Teams and security

- **Sign-in** is with GitHub, invite-only. A project's members are owners, editors or viewers, and a viewer can only read.
- **API tokens** have a read, deploy or admin scope. The `lift` CLI uses them: `login`, `link`, `up`, `logs`, `env`, `db`, `status`, `redeploy`, `restart`.
- **Secrets stay secret.** Variables are encrypted at rest (AES-256-GCM). Secret values are scrubbed from build and runtime logs and redacted from everything the AI sees. Text from repos and logs reaches the model marked as untrusted, and the AI's own credential can only read.
- **The dashboard and servers are locked down.** Every page sends a Content-Security-Policy (report-only for now) and frame, content-type and referrer headers. The worker's internal API isn't reachable from the internet, and the servers accept no SSH.

## How it fits together

```mermaid
flowchart LR
  B["Browser: dashboard and editor"] -->|HTTPS| T["Traefik (control VM)"]
  T --> W["web: Next.js"]
  T --> A["api: Fastify, /api/v1"]
  T --> C["collab: Hocuspocus"]
  A --- P[("Postgres")]
  A --- R[("Redis: queues, logs, events")]
  A --> AG["agent: Claude"]
  R -->|BullMQ jobs| WK["worker (worker VM)"]
  WK -->|internal API| A
  WK --> D["Docker, BuildKit, Railpack"]
  D --> APPS["users' apps"]
  TA["Traefik (apps)"] --> APPS
  APPS --- PG[("lift-pg: users' databases")]
```

- **Deploying:** the API records a `queued` deployment and puts a build job on a BullMQ queue in Redis. The worker builds the image with Railpack on BuildKit, starts the container with Traefik labels for its addresses, waits for its health check, then reports it `active` through the API's internal routes. The previous container serves until the new one is live.
- **Logs and live updates** are Redis streams that the API sends to the browser as Server-Sent Events, resuming where they left off after a reconnect.
- **The agent** reads the public API as the person who asked, with a read-only service credential. Every change goes through rules checked in code, or an editor's approval.
- **The contract** between the apps (Zod schemas, IDs, job shapes and the typed API client) lives in `packages/shared`, so every part agrees on the same types.

## Tech stack

| Part | Built with |
| --- | --- |
| Dashboard and editor | Next.js 16, React 19, TanStack Query, Tailwind CSS 4, shadcn/ui, Monaco, Yjs |
| API | Fastify 5, Zod 4, Drizzle ORM, PostgreSQL, Redis, BullMQ |
| Worker | Node.js 24, the Docker Engine API, BuildKit, Railpack, Traefik |
| Live editing | Hocuspocus, Yjs, y-monaco |
| AI | The Anthropic SDK: Claude Sonnet 5.5 and Haiku 5.5, structured outputs, prompt caching |
| Infrastructure | Two AWS EC2 VMs (Terraform), Cloudflare DNS, Let's Encrypt, GitHub Actions, AWS SSM |
| Quality | Vitest, Biome, TypeScript, lefthook, gitleaks |

## What's where

| Path | What it is |
| --- | --- |
| `apps/web` | The dashboard, the live editor and the landing page |
| `apps/api` | The REST API (`/api/v1`): sign-in, projects, deployments, logs, metrics, live events, and the worker's internal API |
| `apps/worker` | Builds images, runs containers, ships logs and metrics, provisions databases |
| `apps/agent` | The AI: the planner, diagnosis and autofix, Ask Lift and Edit with AI |
| `apps/collab` | The Hocuspocus server behind the live editor |
| `apps/mcp` | The MCP server for coding agents |
| `apps/cli` | The `lift` command-line tool |
| `packages/shared` | The shared contract: schemas, IDs, events, jobs, the typed API client and test fixtures |
| `packages/db` | The Drizzle schema, migrations and seed |
| `packages/config` | Shared TypeScript presets |
| `infra/` | Terraform, Compose stacks, Traefik config, the Dockerfile and deploy scripts |
| `evals/` | The AI evaluations and their results |
| `docs/` | How the team works, the contracts, one PRD per workstream, decisions and the demo script |

Each app's README covers what it does and how to run it.

## Run it locally

You need Node.js 24 (`nvm use`), pnpm 10 (`npm install -g pnpm@10`) and Docker.

```bash
pnpm install
pnpm env:init      # creates .env with fresh development secrets
pnpm stack:up      # Postgres, Redis, BuildKit, Traefik, lift-pg and lift-probe in Docker
pnpm db:migrate    # creates the tables
pnpm dev           # web, api, agent, collab and worker
```

Then open http://localhost:3000. The API answers at http://localhost:3000/api/v1/health.

- **Signing in** needs your own GitHub OAuth app. `.env.example` says how to register one.
- **The AI features** need an `ANTHROPIC_API_KEY` in `.env`. Without one, they say the assistant isn't set up.
- **Deployed apps** open at `http://{service}-{project}.apps.localhost`. [infra/README.md](infra/README.md) covers the local stack's ports.
- **Just the dashboard:** `NEXT_PUBLIC_USE_MOCKS=1 pnpm --filter @lift/web dev` serves every screen from sample data, with no API or database.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Runs every app, reloading on changes |
| `pnpm check` | Lint, typecheck and every test, as CI does |
| `pnpm test` | Every package's tests (the API's run against the local Postgres and Redis) |
| `pnpm build` | Builds every app |
| `pnpm format` | Formats with Biome |
| `pnpm stack:up` · `pnpm stack:down` | Starts or stops the local Docker stack |
| `pnpm db:migrate` · `pnpm db:seed` | Applies migrations · loads sample data |
| `pnpm eval` | Runs the AI evaluations: they call Claude and deploy test apps through a Lift API ([evals/README.md](evals/README.md)) |

## Quality

- **Every pull request** runs Biome, the TypeScript compiler, the tests and the build, plus a gitleaks secret scan. There are over 1,100 tests, and the API's run against a real Postgres and Redis.
- **Before each commit,** lefthook formats the staged files and typechecks the packages that changed.
- **`main` takes squash merges only,** and every merge deploys to production.

## Deployment

- **Two EC2 VMs,** defined in Terraform:
  - the control VM runs the dashboard, the API, the collab server, the agent, Postgres, Redis and Traefik;
  - the worker VM runs the builds, users' apps and their databases.
- **On every merge to `main`,** GitHub Actions builds the six images, pushes them to GitHub's container registry, and rolls them out to both VMs through AWS SSM with a short-lived OIDC role.
- **Migrations only ever add,** so a release never breaks the one still running.
- **App addresses** share a wildcard certificate (DNS-01 through Cloudflare), and custom domains get their own (TLS-ALPN-01).

## Docs

- [docs/start-here.md](docs/start-here.md): who's who and how the team works.
- [docs/contracts.md](docs/contracts.md): the contracts and rules every app follows.
- [docs/prd/](docs/prd/): one PRD per workstream (back end, front end, AI, infrastructure, quality and delivery).
- [docs/adr/](docs/adr/): architecture decisions.
- [docs/demo.md](docs/demo.md): the demo script.
- [AGENTS.md](AGENTS.md): the brief for coding agents working in this repo.

## Team

| Person | Part |
| --- | --- |
| Hakim | The platform end to end: the API, the worker and servers, the dashboard, the AI, the live editor |
| Louisa | Brand, design system and the dashboard's look |
| David | The `lift` CLI |
| Lyse | The AI's prompts and evaluations |
| Esbert | CI, repo rules, quality and delivery |
