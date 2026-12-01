import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config";
import { createLiftMcpServer } from "./server";

// stdout carries the MCP protocol, so anything human-readable goes to stderr. Never the token.
const config = loadConfig();
const server = createLiftMcpServer({ config });
await server.connect(new StdioServerTransport());
console.error(
  `Lift MCP server running on stdio for ${config.appUrl}${config.token ? "" : " (no token yet: set LIFT_TOKEN or run lift login)"}`,
);
