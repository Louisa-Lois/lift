import {
  AGENT_USER_HEADER,
  type AgentChatRequest,
  type AgentPlanRequest,
  AgentPlanResponse,
  EditSuggestion,
  type EditSuggestionBody,
  type ErrorCode,
  Problem,
} from "@lift/shared";
import type { z } from "zod";
import { problem } from "../lib/problem";

/** How long the API waits for a plan: PRD 03 aims for 30 seconds and allows 60. */
export const PLAN_TIMEOUT_MS = 60_000;
/** How long the API waits for an AI edit: the agent gives up after 40 seconds. */
export const EDIT_TIMEOUT_MS = 45_000;
/** How long an Ask Lift answer may stream: the agent gives up on a question after 90 seconds. */
export const CHAT_TIMEOUT_MS = 120_000;

/**
 * The agent's answers the API passes on as they are. Anything else (its token check failing,
 * say) is the server's problem, not the user's, and becomes `upstream_unavailable`.
 */
const PASSED_ON: ErrorCode[] = [
  "not_found",
  "validation_failed",
  "rate_limited",
  "github_error",
  "upstream_unavailable",
];

export interface AgentClientOptions {
  /** AGENT_URL: http://agent:4100 in production. */
  url: string;
  token: string | undefined;
  /** Tests answer like the agent service. */
  fetch?: typeof globalThis.fetch | undefined;
  timeoutMs?: number;
}

export type AgentClient = ReturnType<typeof createAgentClient>;

/** The agent service's internal routes, called with AGENT_SERVICE_TOKEN and the user's ID. */
export function createAgentClient(options: AgentClientOptions) {
  const fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const base = options.url.replace(/\/+$/, "");

  /**
   * One POST to the agent as `userId`. Its own explanations (PASSED_ON) reach the user as they
   * are; anything else becomes `upstream_unavailable` with `messages`, which say what to do instead.
   */
  async function post<S extends z.ZodType>(
    path: string,
    userId: string,
    body: unknown,
    schema: S,
    wait: { timeoutMs: number; timedOut: string; unreachable: string; broken: string },
  ): Promise<z.output<S>> {
    if (!options.token) {
      throw problem(
        "upstream_unavailable",
        "The assistant isn't set up on this server (AGENT_SERVICE_TOKEN).",
      );
    }
    let response: Response;
    try {
      response = await fetchFn(`${base}${path}`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${options.token}`,
          "Content-Type": "application/json",
          [AGENT_USER_HEADER]: userId,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(options.timeoutMs ?? wait.timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw problem("upstream_unavailable", timedOut ? wait.timedOut : wait.unreachable, {
        cause: error,
      });
    }
    if (!response.ok) throw await refusalFrom(response);
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      throw problem("upstream_unavailable", wait.broken, { cause: parsed.error });
    }
    return parsed.data;
  }

  /** The agent's own explanations (PASSED_ON) as they are; anything else as upstream_unavailable. */
  async function refusalFrom(response: Response) {
    const answered = Problem.safeParse(await response.json().catch(() => null));
    if (answered.success && PASSED_ON.includes(answered.data.code)) {
      return problem(answered.data.code, answered.data.detail);
    }
    return problem("upstream_unavailable", `The assistant answered ${response.status}.`, {
      cause: answered.success ? answered.data : undefined,
    });
  }

  /**
   * Ask Lift: one question as `userId`. Resolves with the answer's stream (newline-delimited JSON)
   * once the agent has started it; what stops it before then (a spent budget, no model) is thrown
   * like the other routes' problems. `signal` ends it early: the person pressed Stop, or left.
   */
  async function chat(
    userId: string,
    sessionId: string,
    body: AgentChatRequest,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>> {
    if (!options.token) {
      throw problem(
        "upstream_unavailable",
        "The assistant isn't set up on this server (AGENT_SERVICE_TOKEN).",
      );
    }
    let response: Response;
    try {
      response = await fetchFn(`${base}/chat/${encodeURIComponent(sessionId)}/messages`, {
        method: "POST",
        headers: {
          Accept: "application/x-ndjson",
          Authorization: `Bearer ${options.token}`,
          "Content-Type": "application/json",
          [AGENT_USER_HEADER]: userId,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(options.timeoutMs ?? CHAT_TIMEOUT_MS),
        ]),
      });
    } catch (error) {
      throw problem(
        "upstream_unavailable",
        "The assistant isn't reachable right now. Try again in a minute.",
        { cause: error },
      );
    }
    if (!response.ok) throw await refusalFrom(response);
    if (!response.body) {
      throw problem("upstream_unavailable", "The assistant's answer had no body.");
    }
    return response.body;
  }

  return {
    /** Ask Lift's answer stream (AI-08, read-only). */
    chat,

    /** BE-19: the agent's plan for a repo the user can read, at a commit the API resolved. */
    plan: (userId: string, body: AgentPlanRequest): Promise<AgentPlanResponse> =>
      post("/plans", userId, body, AgentPlanResponse, {
        timeoutMs: PLAN_TIMEOUT_MS,
        timedOut:
          "The assistant took more than a minute to plan this repo. Try again, or configure the service yourself.",
        unreachable:
          "The assistant isn't reachable right now. Try again in a minute, or configure the service yourself.",
        broken: "The assistant's plan didn't fit the contract.",
      }),

    /** The live editor's "Edit with AI": the agent's rewrite of the selected code. */
    edit: (userId: string, body: EditSuggestionBody): Promise<EditSuggestion> =>
      post("/edits", userId, body, EditSuggestion, {
        timeoutMs: EDIT_TIMEOUT_MS,
        timedOut: "The assistant took too long with this edit. Try again with less code selected.",
        unreachable: "The assistant isn't reachable right now. Try again in a minute.",
        broken: "The assistant's suggestion didn't fit the contract.",
      }),
  };
}
