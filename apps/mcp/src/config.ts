import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { API_BASE_PATH } from "@lift/shared";

/** Where Lift is and who is calling: what the server needs before its first tool call. */
export interface McpConfig {
  /** The dashboard's origin, for the links the tools return: `https://app.trylift.dev`. */
  appUrl: string;
  /** The API's base URL: `${appUrl}/api/v1`. */
  apiUrl: string;
  /** A `lift_pat_` token. Without one, every tool explains how to get one. */
  token: string | undefined;
}

/** Where `pnpm dev` serves Lift. The CLI has the same default. */
export const DEFAULT_APP_URL = "http://localhost:3000";

type Env = Record<string, string | undefined>;
type ReadFile = (path: string) => string;

/**
 * The token and the API URL, from LIFT_TOKEN and LIFT_API_URL first, then from the file
 * `lift login` writes (`~/.lift/config.json`, or `$LIFT_CONFIG_DIR/config.json`), so that signing
 * in to the CLI once is enough. The server only reads that file; the CLI owns it.
 */
export function loadConfig(
  env: Env = process.env,
  readFile: ReadFile = (path) => readFileSync(path, "utf8"),
): McpConfig {
  const dir = env.LIFT_CONFIG_DIR || join(homedir(), ".lift");
  const file = readConfigFile(join(dir, "config.json"), readFile);
  const appUrl = appOrigin(env.LIFT_API_URL || file.apiUrl || DEFAULT_APP_URL);
  return {
    appUrl,
    apiUrl: `${appUrl}${API_BASE_PATH}`,
    token: env.LIFT_TOKEN || file.token || undefined,
  };
}

function readConfigFile(path: string, readFile: ReadFile): { apiUrl?: string; token?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFile(path));
  } catch {
    // No file yet, or one that isn't JSON: the environment alone decides.
    return {};
  }
  if (typeof parsed !== "object" || parsed === null) return {};
  const { apiUrl, token } = parsed as Record<string, unknown>;
  return {
    apiUrl: typeof apiUrl === "string" ? apiUrl : undefined,
    token: typeof token === "string" ? token : undefined,
  };
}

/** `https://app.trylift.dev/api/v1/` becomes `https://app.trylift.dev`: people set either form. */
function appOrigin(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "");
  return trimmed.endsWith(API_BASE_PATH) ? trimmed.slice(0, -API_BASE_PATH.length) : trimmed;
}
