import { createLiftClient } from "@lift/shared";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadConfig, type McpConfig } from "./config";
import { registerTools } from "./tools";

export const SERVER_INFO = { name: "lift", version: "0.0.0" } as const;

/** What the server tells a coding agent about itself when it connects. */
const INSTRUCTIONS =
  "Lift deploys GitHub repos as running web apps. To put a repo online, call create_project_from_repo, show the person its plan, and confirm only once they agree. For an existing project, start with list_projects. After deploy, create_project_from_repo or rollback, follow the deployment with get_deployment_status (waitSeconds: 50); if it failed, read its diagnosis and get_logs. To debug a running app, call get_logs with its serviceId.";

export interface LiftMcpOptions {
  /** Defaults to loadConfig(): LIFT_TOKEN and LIFT_API_URL, then the CLI's config file. */
  config?: McpConfig;
  /** Tests pass a fake API here. */
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * The Lift MCP server (AI-09): the tools from docs/prd/03-ai-agent.md, each one a call to the
 * public Lift API with the person's own token, so it can do exactly what they can in the dashboard.
 */
export function createLiftMcpServer(options: LiftMcpOptions = {}): McpServer {
  const config = options.config ?? loadConfig();
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });
  const client = config.token
    ? createLiftClient({ baseUrl: config.apiUrl, token: config.token, fetch: options.fetch })
    : null;
  registerTools(server, {
    client,
    appUrl: config.appUrl,
    now: options.now ?? Date.now,
    sleep: options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
  });
  return server;
}
