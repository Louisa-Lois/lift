# @lift/agent

The AI service: onboarding planner, autofix, ops chat and watcher. Internal only: the API calls it with `AGENT_SERVICE_TOKEN`, and it acts only by calling the public API as the user. **Owner:** WS3 AI agent. **Spec:** [docs/prd/03-ai-agent.md](../../docs/prd/03-ai-agent.md).

**Today:** an internal Fastify server on port 4100 with three jobs, each a model call through `src/llm.ts` (structured output, prompt caching, a per-user or per-project daily token budget, at most 20 calls a task):
- **Plans** (`POST /plans`, AI-03): reads a repo at a commit and proposes how to deploy it; `src/planner/`.
- **Autofix** (AI-04, AI-06): classifies a failed deployment, explains it, and fixes configuration problems; `src/autofix/`.
- **Edits** (`POST /edits`): the live editor's "Edit with AI", which rewrites the selected code; `src/editor/`. It never sends a selection holding something that looks like a secret, and an answer that would write a hidden value back is refused.

Every rule that must hold is checked in code after the model answers, so the prompts in `src/prompts/` can be rewritten without weakening one. Code, logs and anything an app printed reach the model redacted and wrapped as untrusted (`src/guardrails/`).
**Next:** ops chat (AI-08).

| Command | What it does |
| --- | --- |
| `pnpm --filter agent dev` | Start on port 4100 with the root `.env` |
| `pnpm --filter agent test` | Vitest; model calls use recorded responses, never the live API |
| `pnpm --filter agent build` | Bundle to `dist/index.js` |

Still to come from the PRD's layout: `src/tools/` and `src/chat/`.
