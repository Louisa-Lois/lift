# @lift/agent

The AI service: onboarding planner, autofix, ops chat and watcher. Internal only: the API calls it with `AGENT_SERVICE_TOKEN`, and it acts only by calling the public API as the user. **Owner:** WS3 AI agent. **Spec:** [docs/prd/03-ai-agent.md](../../docs/prd/03-ai-agent.md).

**Today:** an internal Fastify server on port 4100 with four jobs, each through `src/llm.ts` (prompt caching, a per-user or per-project daily token budget, at most 20 calls a task):
- **Plans** (`POST /plans`, AI-03): reads a repo at a commit and proposes how to deploy it; `src/planner/`.
- **Autofix** (AI-04, AI-06): classifies a failed deployment, explains it, and fixes configuration problems; `src/autofix/`.
- **Edits** (`POST /edits`): the live editor's "Edit with AI", which rewrites the selected code; `src/editor/`. It never sends a selection holding something that looks like a secret, and an answer that would write a hidden value back is refused.
- **Ask Lift** (`POST /chat/:sessionId/messages`, the read-only part of AI-08): answers a question about a project, streaming newline-delimited JSON back to the API; `src/chat/`.
  - Each question starts with a snapshot of the project (services, their last 3 deployments, databases).
  - Then up to 8 model calls (Sonnet 5.5, low effort), with eleven read-only tools from PRD 03: services, deployments with their diagnosis, build and runtime logs, a service's CPU and memory (`get_metrics`, a summary of the window and its newest minutes), variable names, repo files, and activity.
  - The last call has tools switched off, so it always ends with an answer.
  - Every tool reads the public API as the person, through the `lift_svc_` credential, which can only read.
  - Every ID must belong to the project, checked before any read, and results are redacted and wrapped as untrusted. Variable values never reach the model.
  - Five `propose_` tools (rollback, redeploy, restart, a settings change, a Postgres database) only describe a change: the API shows it as an approval card and runs it only when an editor approves. At most 3 a question.

Every rule that must hold is checked in code after the model answers, so the prompts in `src/prompts/` can be rewritten without weakening one. Code, logs and anything an app printed reach the model redacted and wrapped as untrusted (`src/guardrails/`).
**Next:** patch proposals for code problems (AI-07).

| Command | What it does |
| --- | --- |
| `pnpm --filter agent dev` | Start on port 4100 with the root `.env` |
| `pnpm --filter agent test` | Vitest; model calls use recorded responses, never the live API |
| `pnpm --filter agent build` | Bundle to `dist/index.js` |

Still to come from the PRD's layout: `src/tools/` and `src/chat/`.
