import Anthropic from "@anthropic-ai/sdk";
import type { AgentChatEnd, AgentChatLine, AgentChatRequest, ProjectDetail } from "@lift/shared";
import type { FastifyBaseLogger } from "fastify";
import { untrusted } from "../guardrails/untrusted";
import type { LiftApi } from "../lift-api";
import { type ChatCallAnswer, type Llm, type Task, ToolInputUnreadable } from "../llm";
import type { Prompts } from "../prompts";
import {
  CHAT_TOOL_DEFINITIONS,
  type ChatScope,
  deploymentFacts,
  PROPOSALS_PER_ANSWER,
  runTool,
} from "./tools";

/** How long one question may take, look-ups included. */
export const CHAT_TIME_MS = 90_000;
/** Model calls per question: enough for several rounds of look-ups, then the answer. */
export const CHAT_MAX_MODEL_CALLS = 8;
/** With less time than this left, the next call must answer instead of looking further. */
export const CHAT_WRAP_UP_MS = 25_000;
/** Tool calls run per step; any more in the same step are answered with an error. */
export const CHAT_MAX_TOOLS_PER_STEP = 6;
/** Deployments per service in the snapshot each question starts with (PRD 03). */
export const SNAPSHOT_DEPLOYMENTS = 3;
/** A step whose tool input couldn't be read is asked again this many times. */
const UNREADABLE_RETRIES = 2;

export interface ChatDeps {
  llm: Llm;
  prompts: Prompts;
  /** The public API as the person asking. */
  api: LiftApi;
  log: FastifyBaseLogger;
  now?: () => Date;
}

/** Sends one line of the answer to the API as it happens. */
export type ChatEmit = (line: AgentChatLine) => void;

/**
 * The project as the question finds it (PRD 03: "every turn starts with a fresh project
 * snapshot"): its services, their last three deployments, its databases and what connects them.
 * It comes in the question's own message, never in the system prompt, which stays the same for
 * everyone and so stays cached.
 */
async function snapshotOf(api: LiftApi, project: ProjectDetail, now: Date) {
  const services = await Promise.all(
    project.services.map(async (service) => {
      const page = await api.deployments.list(service.id, { limit: SNAPSHOT_DEPLOYMENTS });
      return { service, deployments: page.data };
    }),
  );
  const snapshot = {
    now: now.toISOString(),
    project: { id: project.id, name: project.name, yourRole: project.role },
    services: services.map(({ service, deployments }) => ({
      id: service.id,
      name: service.name,
      repo: `${service.repo.owner}/${service.repo.name}`,
      branch: service.repo.branch,
      port: service.port,
      healthcheckPath: service.healthcheckPath,
      startCommand: service.startCommand,
      autofix: service.autofix,
      url: service.url,
      activeDeploymentId: service.activeDeploymentId,
      recentDeployments: deployments.map(deploymentFacts),
    })),
    databases: project.databases.map((database) => ({
      id: database.id,
      name: database.name,
      type: database.type,
      status: database.status,
    })),
    connections: project.connections.map((connection) => ({
      service: project.services.find((service) => service.id === connection.serviceId)?.name,
      database: project.databases.find((database) => database.id === connection.databaseId)?.name,
      variable: connection.key,
    })),
  };
  return { text: untrusted("project snapshot", JSON.stringify(snapshot)), services };
}

/**
 * The model reads earlier messages as words only: the questions, and the answers it gave. They
 * alternate, starting with a question, as the Messages API wants.
 */
function historyMessages(history: AgentChatRequest["history"]): Anthropic.MessageParam[] {
  const messages: Anthropic.MessageParam[] = [];
  for (const turn of history) {
    if (turn.text.trim() === "") continue;
    const last = messages.at(-1);
    if (!last && turn.role === "assistant") continue;
    if (last && last.role === turn.role) {
      last.content = `${last.content as string}\n\n${turn.text}`;
    } else {
      messages.push({ role: turn.role, content: turn.text });
    }
  }
  // The question comes next, so the history must end with an answer.
  if (messages.at(-1)?.role === "user") messages.pop();
  return messages;
}

/** Why a step ended the answer, in words for the person, or null to keep going. */
function stopFor(answer: ChatCallAnswer): AgentChatEnd | null {
  if (answer.stopReason === "refusal") {
    return { outcome: "failed", detail: "Lift can't help with that question." };
  }
  const usesTools = answer.content.some((block) => block.type === "tool_use");
  if (answer.stopReason === "max_tokens") {
    // A tool input cut off mid-way can still look valid: never run it.
    return usesTools
      ? { outcome: "stopped", detail: "The answer got too long. Try a narrower question." }
      : { outcome: "answered" };
  }
  if (answer.stopReason !== "tool_use" || !usesTools) return { outcome: "answered" };
  return null;
}

/**
 * Answers one question (Ask Lift, the read-only part of AI-08): the snapshot and the question go
 * to the model, which may call the read-only tools for a few steps and then answers. Text and
 * tool calls are emitted as they happen; the returned end says how it finished.
 */
export async function answerQuestion(
  deps: ChatDeps,
  request: AgentChatRequest,
  task: Task,
  emit: ChatEmit,
  signal?: AbortSignal,
): Promise<AgentChatEnd> {
  const now = deps.now ?? (() => new Date());
  const project = await deps.api.projects.get(request.projectId);
  const { text: snapshot, services } = await snapshotOf(deps.api, project, now());
  const scope: ChatScope = { api: deps.api, project, deployments: new Map(), now };
  for (const { deployments } of services) {
    for (const deployment of deployments) {
      scope.deployments.set(deployment.id, {
        serviceId: deployment.serviceId,
        commitSha: deployment.commitSha,
      });
    }
  }

  const messages: Anthropic.MessageParam[] = [
    ...historyMessages(request.history),
    {
      role: "user",
      content: [
        { type: "text", text: snapshot },
        { type: "text", text: request.text },
      ],
    },
  ];
  let wroteText = false;
  let unreadable = 0;
  let proposals = 0;

  for (;;) {
    if (signal?.aborted) return { outcome: "stopped", detail: "Stopped." };
    const lastStep =
      task.calls >= CHAT_MAX_MODEL_CALLS - 1 || task.deadline - Date.now() < CHAT_WRAP_UP_MS;
    let answer: ChatCallAnswer;
    try {
      answer = await deps.llm.converse(task, {
        job: "chat",
        prompt: deps.prompts.chat,
        tools: CHAT_TOOL_DEFINITIONS,
        messages,
        toolChoice: lastStep ? "none" : "auto",
        ...(signal ? { signal } : {}),
        onText: (text) => {
          wroteText = true;
          emit({ event: "text_delta", data: { text } });
        },
      });
    } catch (error) {
      if (error instanceof ToolInputUnreadable && unreadable < UNREADABLE_RETRIES) {
        unreadable += 1;
        continue;
      }
      if (error instanceof Anthropic.APIUserAbortError || signal?.aborted) {
        return { outcome: "stopped", detail: "Stopped." };
      }
      throw error;
    }
    unreadable = 0;

    const end = stopFor(answer);
    if (end) {
      if (end.outcome === "answered" && !wroteText) {
        return { outcome: "failed", detail: "Lift looked, but didn't write an answer. Try again." };
      }
      return end;
    }
    if (lastStep) {
      return wroteText
        ? { outcome: "answered" }
        : { outcome: "stopped", detail: "Lift ran out of steps before it could answer." };
    }

    // The step goes back exactly as the model wrote it, thinking blocks included.
    messages.push({ role: "assistant", content: answer.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    const uses = answer.content.filter(
      (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
    );
    for (const [index, use] of uses.entries()) {
      if (index >= CHAT_MAX_TOOLS_PER_STEP) {
        results.push({
          type: "tool_result",
          tool_use_id: use.id,
          is_error: true,
          content: `Only ${CHAT_MAX_TOOLS_PER_STEP} look-ups run per step; ask for this one again if you still need it.`,
        });
        continue;
      }
      const outcome = await runTool(use, scope, (summary) =>
        emit({
          event: "tool_call",
          data: { id: use.id, tool: use.name, summary, status: "running" },
        }),
      );
      if (outcome.proposal) {
        // A proposal becomes an approval card; past the cap, the model hears why there's none.
        proposals += 1;
        if (proposals > PROPOSALS_PER_ANSWER) {
          results.push({
            type: "tool_result",
            tool_use_id: use.id,
            is_error: true,
            content: `This answer already has ${PROPOSALS_PER_ANSWER} proposals waiting for approval; propose this one later if it's still needed.`,
          });
          continue;
        }
        emit({ event: "proposal", data: outcome.proposal });
      }
      if (outcome.summary) {
        emit({
          event: "tool_call",
          data: {
            id: use.id,
            tool: use.name,
            summary: outcome.summary,
            status: outcome.ok ? "done" : "failed",
          },
        });
      }
      if (!outcome.ok) deps.log.info({ tool: use.name }, "Ask Lift: a look-up failed");
      results.push({
        type: "tool_result",
        tool_use_id: use.id,
        content: outcome.content,
        ...(outcome.ok ? {} : { is_error: true }),
      });
    }
    messages.push({ role: "user", content: results });
  }
}
