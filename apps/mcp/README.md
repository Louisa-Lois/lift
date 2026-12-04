# @lift/mcp

The MCP server that lets coding agents (Claude Code, Cursor, Codex) deploy and debug through Lift. **Owner:** WS3 AI agent. **Spec:** "MCP server" in [docs/prd/03-ai-agent.md](../../docs/prd/03-ai-agent.md).

**Today (AI-09):** an MCP server named `lift` over stdio, with the eight tools below. Each tool calls the public Lift API with your own token, through the typed client in `@lift/shared`, so an agent can do exactly what you can do in the dashboard, and nothing more.
**Next:** AI-11 (cut list): the same tools over Streamable HTTP at `/mcp`.

## Tools

| Tool | What it does |
| --- | --- |
| `list_projects` | Your projects, their services and each one's latest status |
| `create_project_from_repo` | Two steps: plans a GitHub repo and returns the plan, then applies it only when called again with `confirm: true` and that `planId` |
| `deploy` | Builds and deploys a service from its branch head, or from one commit |
| `get_deployment_status` | Status and timeline; the live URL once active; the assistant's diagnosis if it failed. `waitSeconds` (up to 50) waits for it to finish |
| `get_logs` | A deployment's build and start-up log, or what a service's running app printed: each line with its time, searchable, with a link to its Logs tab |
| `set_env` | Sets or removes a service's variables (applied on the next deploy); never returns a value |
| `add_database` | Adds Postgres to a project; its services get `DATABASE_URL` once it's ready |
| `rollback` | Puts an earlier deployment back live, without building |

Results are short JSON with the links a person would want (`url`, `dashboardUrl`). A failure comes back as a tool error that says what went wrong, such as the API's own problem text, so the agent can explain it or recover.

## Set it up

1. Build it: `pnpm --filter @lift/mcp build` writes `apps/mcp/dist/stdio.js`, the file MCP clients launch.
2. Get a token at `https://app.trylift.dev/account/tokens` with the **admin** scope: creating projects, variables and databases are writes. Or run `lift login` once: when `LIFT_TOKEN` isn't set, the server uses the CLI's token from `~/.lift/config.json` (or `$LIFT_CONFIG_DIR/config.json`).
3. Add it to your agent. `LIFT_API_URL` defaults to `http://localhost:3000`, like the CLI's.
   - **Claude Code:** `claude mcp add lift --env LIFT_API_URL=https://app.trylift.dev --env LIFT_TOKEN=lift_pat_… -- node /path/to/lift/apps/mcp/dist/stdio.js`
   - **Cursor**, in `.cursor/mcp.json`:
     ```json
     {
       "mcpServers": {
         "lift": {
           "command": "node",
           "args": ["/path/to/lift/apps/mcp/dist/stdio.js"],
           "env": { "LIFT_API_URL": "https://app.trylift.dev", "LIFT_TOKEN": "lift_pat_…" }
         }
       }
     }
     ```
   - **Codex**, in `~/.codex/config.toml`:
     ```toml
     [mcp_servers.lift]
     command = "node"
     args = ["/path/to/lift/apps/mcp/dist/stdio.js"]
     env = { LIFT_API_URL = "https://app.trylift.dev", LIFT_TOKEN = "lift_pat_…" }
     ```
4. Ask it something like "Deploy Lift-platform/next-hello with Lift". It plans first, shows you the plan, and deploys once you say yes.

## How it fits together

- `src/stdio.ts` starts the server for an MCP client. On stdio, stdout carries the protocol, so the server logs to stderr only, and never the token.
- `src/config.ts` finds the token and the API URL.
- `src/server.ts` builds the `McpServer` and the API client.
- `src/tools.ts` defines the tools. Each one is a call or two to the API, plus the rules that keep an agent safe:
  - nothing is applied without `confirm` and the `planId` the person saw;
  - variable values never appear in a result;
  - log lines are marked as data, not instructions.

| Command | What it does |
| --- | --- |
| `pnpm --filter @lift/mcp build` | Bundle to `dist/stdio.js` |
| `pnpm --filter @lift/mcp test` | Vitest: an in-memory MCP client against a fake API |
