import type Anthropic from "@anthropic-ai/sdk";
import { ACT_AS_HEADER, type LogEntry, type ServiceMetrics } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { liftApiAs } from "../../src/lift-api";
import type { ChatCallAnswer, ChatCallRequest, ChatModel, Usage } from "../../src/llm";

export const TOKEN = `lift_svc_${"a".repeat(32)}`;
export const USER = fixtures.users.owner.id;
export const PROJECT = fixtures.project.id;
export const WEB = fixtures.services.web;
export const API_SERVICE = fixtures.services.api;
export const FAILED = fixtures.fixtureIds.deployments.webFailed;
export const OTHER_PROJECT_DEPLOYMENT = "dep_zzzzzzzzzzzzzzzzzzzzzzzz";
export const NOW = new Date("2026-11-18T09:00:00Z");
export const CHAT_USAGE: Usage = {
  inputTokens: 1_000,
  outputTokens: 100,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

const notFound = (detail: string) =>
  new Response(
    JSON.stringify({
      type: "about:blank",
      title: "Not found",
      status: 404,
      detail,
      code: "not_found",
    }),
    { status: 404, headers: { "content-type": "application/problem+json" } },
  );

/**
 * The public API, answering from the demo fixtures, as the agent's client calls it. It records
 * each request and the user it acted as, so a test can tell what was (and wasn't) read.
 */
export function fakeApi(
  options: {
    buildLog?: LogEntry[];
    runtimeLog?: LogEntry[];
    file?: string;
    metrics?: ServiceMetrics;
  } = {},
) {
  const calls: { path: string; actAs: string | null; method: string }[] = [];
  const serviceName = (id: string | undefined) =>
    id === WEB.id ? "web" : id === API_SERVICE.id ? "api" : null;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname.replace("/api/v1", "");
    calls.push({
      path: `${path}${url.search}`,
      actAs: new Headers(init?.headers).get(ACT_AS_HEADER),
      method: init?.method ?? "GET",
    });
    const parts = path.split("/").filter(Boolean);
    const [resource, id, sub] = parts;
    if (resource === "projects" && id === PROJECT && !sub) return Response.json(fixtures.project);
    if (resource === "projects" && id === PROJECT && sub === "services") {
      return Response.json(fixtures.page(fixtures.project.services));
    }
    if (resource === "projects" && id === PROJECT && sub === "events") {
      return Response.json(fixtures.page(fixtures.events.slice(0, 5)));
    }
    const name = resource === "services" ? serviceName(id) : null;
    if (id && name) {
      const limit = Number(url.searchParams.get("limit") ?? 20);
      if (!sub) return Response.json(fixtures.services[name]);
      if (sub === "deployments") {
        return Response.json(fixtures.page(fixtures.deployments[name].slice(0, limit)));
      }
      if (sub === "variables") return Response.json(fixtures.page(fixtures.variables[name]));
      if (sub === "logs") {
        return Response.json({ data: options.runtimeLog ?? fixtures.runtimeLogs[id] ?? [] });
      }
      if (sub === "metrics") {
        const window = url.searchParams.get("window") ?? "1h";
        return Response.json(options.metrics ?? { serviceId: id, window, points: [] });
      }
    }
    if (resource === "deployments" && id === OTHER_PROJECT_DEPLOYMENT && !sub) {
      return Response.json({
        ...fixtures.deploymentDetails[FAILED],
        id: OTHER_PROJECT_DEPLOYMENT,
        projectId: "prj_zzzzzzzzzzzzzzzzzzzzzzzz",
        serviceId: "svc_zzzzzzzzzzzzzzzzzzzzzzzz",
      });
    }
    if (resource === "deployments" && id && fixtures.deploymentDetails[id]) {
      if (!sub) return Response.json(fixtures.deploymentDetails[id]);
      if (sub === "logs") {
        return Response.json({ data: options.buildLog ?? fixtures.deploymentLogs[id] ?? [] });
      }
      if (sub === "diagnosis") {
        return id === FAILED ? Response.json(fixtures.diagnosis) : notFound("No diagnosis");
      }
    }
    if (resource === "github" && parts.at(-1) === "tree") {
      return Response.json({
        sha: "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
        truncated: false,
        files: [{ path: "package.json", size: 120 }],
      });
    }
    if (resource === "github" && parts.at(-1) === "contents") {
      const content = options.file ?? "{}";
      return Response.json({
        path: url.searchParams.get("path"),
        sha: "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
        size: content.length,
        content,
      });
    }
    return notFound(`No fake for ${path}`);
  };
  const api = liftApiAs({ apiUrl: "http://api.test", token: TOKEN, userId: USER, fetch });
  const read = (fragment: string) => calls.filter((call) => call.path.includes(fragment));
  return { api, calls, read };
}

export const text = (value: string) =>
  ({ type: "text", text: value, citations: null }) as Anthropic.TextBlock;
export const toolUse = (id: string, name: string, input: unknown) =>
  ({ type: "tool_use", id, name, input }) as Anthropic.ToolUseBlock;
export const thinking = () =>
  ({ type: "thinking", thinking: "", signature: "sig-abc" }) as Anthropic.ThinkingBlock;

export type Step = { content: Anthropic.ContentBlock[]; stop: Anthropic.StopReason } | Error;
export type Scripted = Step | ((request: ChatCallRequest) => Step);

/**
 * A model that answers each step from a script, "streaming" its text through `onText`, and keeps
 * a copy of every request as it was sent (the loop keeps appending to the same array).
 */
export function fakeChatModel(script: Scripted[]) {
  const requests: ChatCallRequest[] = [];
  const model: ChatModel = async (request) => {
    requests.push(structuredClone({ ...request, onText: undefined, signal: undefined }) as never);
    const next = script.shift();
    if (!next) throw new Error("the fake model has no more steps");
    const step = typeof next === "function" ? next(request) : next;
    if (step instanceof Error) throw step;
    for (const block of step.content) if (block.type === "text") request.onText(block.text);
    const answer: ChatCallAnswer = {
      content: step.content,
      stopReason: step.stop,
      usage: CHAT_USAGE,
    };
    return answer;
  };
  return { model, requests };
}
