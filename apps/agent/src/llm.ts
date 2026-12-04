import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { FastifyBaseLogger } from "fastify";
import type { z } from "zod";
import type { Budget, BudgetSubject } from "./budget";
import { redact } from "./guardrails/redact";
import type { Prompt } from "./prompts";

/**
 * The model and settings for each job. PRD 03 asks for forced tool calls at temperature 0, but
 * Sonnet 5.5 answers 400 to a forced `tool_choice` and the 5.5 models reject a non-default
 * `temperature`. So answers come as structured output (`output_config.format`), checked by Zod
 * and then by Lift's own rules, which is what makes them predictable.
 *
 * Thinking "off" is for Haiku only: Sonnet 5.5 answers 400 to disabled thinking. The tests check
 * each job's setting against its model, since no test sends a real request.
 */
export const JOBS = {
  plan: {
    model: "claude-sonnet-5-5",
    effort: "medium",
    thinking: "adaptive",
    maxTokens: 16_000,
    timeoutMs: 55_000,
  },
  classify: {
    model: "claude-haiku-5-5",
    effort: "low",
    thinking: "off",
    maxTokens: 300,
    timeoutMs: 30_000,
  },
  fix: {
    model: "claude-sonnet-5-5",
    effort: "medium",
    thinking: "adaptive",
    maxTokens: 8_000,
    timeoutMs: 90_000,
  },
  // The live editor's "Edit with AI": someone is waiting, so a low effort. At low effort the
  // model's thinking is short, and skipped on most simple edits.
  edit: {
    model: "claude-sonnet-5-5",
    effort: "low",
    thinking: "adaptive",
    maxTokens: 8_000,
    timeoutMs: 40_000,
  },
  // Ask Lift: a question someone is waiting on, answered with read-only look-ups. Low effort is
  // what Anthropic suggests for chat; each call is one step of the conversation.
  chat: {
    model: "claude-sonnet-5-5",
    effort: "low",
    thinking: "adaptive",
    maxTokens: 8_000,
    timeoutMs: 40_000,
  },
} as const;
export type Job = keyof typeof JOBS;

/** A task (one plan, one autofix attempt) makes at most this many model calls (PRD 03). */
export const MAX_CALLS_PER_TASK = 20;

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** What counts against the daily budget: every input token, cached or not. */
export const inputTokensOf = (usage: Usage) =>
  usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;

export interface Turn {
  role: "user" | "assistant";
  content: string;
}

export interface ModelRequest {
  job: Job;
  system: string;
  turns: Turn[];
  schema: z.ZodType;
  /** At most this long; less when the task's deadline is near. */
  timeoutMs: number;
}

export type ModelAnswer =
  | { kind: "text"; text: string; usage: Usage }
  | { kind: "refusal"; usage: Usage }
  | { kind: "truncated"; usage: Usage };

/** The one place Lift talks to the model. Tests pass a fake: no test calls Anthropic. */
export type Model = (request: ModelRequest) => Promise<ModelAnswer>;

/** One step of a conversation with tools (Ask Lift): the text streams out as it's written. */
export interface ChatCallRequest {
  job: Job;
  system: string;
  tools: Anthropic.Tool[];
  messages: Anthropic.MessageParam[];
  /** `none` on the last step, so the model answers with what it has instead of looking further. */
  toolChoice: "auto" | "none";
  timeoutMs: number;
  signal?: AbortSignal;
  onText: (text: string) => void;
}

/** The whole step: every block as the model wrote it (thinking included), and why it stopped. */
export interface ChatCallAnswer {
  content: Anthropic.ContentBlock[];
  stopReason: Anthropic.StopReason | null;
  usage: Usage;
}

/** Ask Lift's model: like `Model`, the one place it talks to Anthropic, and faked in tests. */
export type ChatModel = (request: ChatCallRequest) => Promise<ChatCallAnswer>;

/**
 * A tool call whose input the SDK couldn't read as JSON (inputs stream as they're written, so a
 * broken one only shows at the end). The step can be asked again; nothing ran.
 */
export class ToolInputUnreadable extends Error {
  override readonly name = "ToolInputUnreadable";
}

const usageOf = (usage: Anthropic.Usage): Usage => ({
  inputTokens: usage.input_tokens,
  outputTokens: usage.output_tokens,
  cacheReadTokens: usage.cache_read_input_tokens ?? 0,
  cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
});

export function anthropicModel(
  apiKey: string,
  /** Tests pass a fetch that answers like the API; nothing in a test reaches Anthropic. */
  options: { fetch?: typeof globalThis.fetch } = {},
): Model {
  const client = new Anthropic({
    apiKey,
    maxRetries: 1,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  return async ({ job, system, turns, schema, timeoutMs }) => {
    const settings = JOBS[job];
    const message = await client.messages.create(
      {
        model: settings.model,
        max_tokens: settings.maxTokens,
        // Cached once it's long enough (512 tokens on these models); a short prompt just isn't.
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        messages: turns,
        output_config: { effort: settings.effort, format: zodOutputFormat(schema) },
        ...(settings.thinking === "off" ? { thinking: { type: "disabled" as const } } : {}),
      },
      { timeout: timeoutMs },
    );
    const usage = usageOf(message.usage);
    // Checked before reading the content: a refusal or a cut-off answer has no usable JSON.
    if (message.stop_reason === "refusal") return { kind: "refusal", usage };
    if (message.stop_reason === "max_tokens") return { kind: "truncated", usage };
    const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : []));
    return { kind: "text", text: text.join(""), usage };
  };
}

/**
 * Ask Lift's calls, streamed. The system prompt and the tools are cached as one prefix shared by
 * every question; the top-level `cache_control` caches the conversation's growing tail, so each
 * step of a question reads the one before it from the cache.
 */
export function anthropicChatModel(
  apiKey: string,
  options: { fetch?: typeof globalThis.fetch } = {},
): ChatModel {
  const client = new Anthropic({
    apiKey,
    maxRetries: 1,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  return async ({ job, system, tools, messages, toolChoice, timeoutMs, signal, onText }) => {
    const settings = JOBS[job];
    const stream = client.messages.stream(
      {
        model: settings.model,
        max_tokens: settings.maxTokens,
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        tools,
        tool_choice: { type: toolChoice },
        messages,
        cache_control: { type: "ephemeral" },
        output_config: { effort: settings.effort },
        ...(settings.thinking === "off" ? { thinking: { type: "disabled" as const } } : {}),
      },
      { timeout: timeoutMs, ...(signal ? { signal } : {}) },
    );
    stream.on("text", (text) => onText(text));
    let message: Anthropic.Message;
    try {
      message = await stream.finalMessage();
    } catch (error) {
      // The provider's own errors (and a cancel) are APIErrors; anything else is the SDK failing
      // to read a tool input it streamed.
      if (error instanceof Anthropic.APIError) throw error;
      throw new ToolInputUnreadable("A tool call's input wasn't valid JSON", { cause: error });
    }
    return {
      content: message.content,
      stopReason: message.stop_reason,
      usage: usageOf(message.usage),
    };
  };
}

/** The day's budget for this project or user is spent: the task stops and says so. */
export class BudgetSpent extends Error {
  override readonly name = "BudgetSpent";
  constructor(readonly subject: BudgetSubject) {
    super(`Today's AI budget for this ${subject.kind} is spent`);
  }
}

/** A task asked for more model calls than it may make. */
export class TooManyCalls extends Error {
  override readonly name = "TooManyCalls";
}

/** One plan or one autofix attempt: who pays for it, how many calls it made, and its deadline. */
export interface Task {
  subject: BudgetSubject;
  calls: number;
  deadline: number;
}

export function newTask(subject: BudgetSubject, budgetMs: number, now = Date.now()): Task {
  return { subject, calls: 0, deadline: now + budgetMs };
}

export type Answer<T> =
  | { ok: true; value: T; text: string }
  | { ok: false; reason: "refusal" | "truncated" | "invalid"; problems: string[]; text?: string };

export interface LlmDeps {
  model: Model;
  /** Ask Lift's model; without it, `converse` fails (development without a key). */
  chatModel?: ChatModel | null;
  budget: Budget;
  dailyBudget: number;
  log: FastifyBaseLogger;
}

export type Llm = ReturnType<typeof createLlm>;

/**
 * What a failed call logs. From the provider, its status and its own reason (for example, a
 * setting this model refuses), which describes the request, not its content; redacted anyway.
 */
function whyItFailed(error: unknown) {
  if (error instanceof Anthropic.APIError) {
    return {
      status: error.status,
      type: error.type,
      requestId: error.requestID,
      reason: redact(error.apiMessage ?? error.message).slice(0, 500),
    };
  }
  return { error: error instanceof Error ? error.name : typeof error };
}

/**
 * Asks the model for an answer of a given shape. Before the call: the task's call cap, its
 * deadline and the day's budget. After it: the tokens are counted, one log line records the call
 * or why it failed (never its content), and the answer is parsed and checked against the schema.
 */
export function createLlm(deps: LlmDeps) {
  /** Before any call: the task's call cap, its deadline and the day's budget. */
  async function begin(task: Task, job: Job): Promise<number> {
    if (task.calls >= MAX_CALLS_PER_TASK)
      throw new TooManyCalls(`More than ${MAX_CALLS_PER_TASK} model calls`);
    const timeoutMs = Math.min(JOBS[job].timeoutMs, task.deadline - Date.now());
    if (timeoutMs < 5_000) throw new TooManyCalls("No time left for another model call");
    if ((await deps.budget.spent(task.subject)) >= deps.dailyBudget) {
      throw new BudgetSpent(task.subject);
    }
    task.calls += 1;
    return timeoutMs;
  }

  /** What each call's log line says about it: never its content. */
  const describe = (task: Task, job: Job, prompt: Prompt) => ({
    job,
    model: JOBS[job].model,
    prompt: `${prompt.name}@${prompt.hash}`,
    subject: `${task.subject.kind}:${task.subject.id}`,
  });

  async function ask<S extends z.ZodType>(
    task: Task,
    request: { job: Job; prompt: Prompt; turns: Turn[]; schema: S },
  ): Promise<Answer<z.output<S>>> {
    const timeoutMs = await begin(task, request.job);
    const started = Date.now();
    const call = describe(task, request.job, request.prompt);
    let answer: ModelAnswer;
    try {
      answer = await deps.model({
        job: request.job,
        system: request.prompt.text,
        turns: request.turns,
        schema: request.schema,
        timeoutMs,
      });
    } catch (error) {
      deps.log.warn(
        { ...call, ms: Date.now() - started, outcome: "error", ...whyItFailed(error) },
        "model call failed",
      );
      throw error;
    }
    await deps.budget.add(task.subject, inputTokensOf(answer.usage));
    deps.log.info(
      { ...call, ...answer.usage, ms: Date.now() - started, outcome: answer.kind },
      "model call",
    );
    if (answer.kind === "refusal") {
      return { ok: false, reason: "refusal", problems: ["The model declined to answer."] };
    }
    if (answer.kind === "truncated") {
      return { ok: false, reason: "truncated", problems: ["The answer was cut off."] };
    }
    let json: unknown;
    try {
      json = JSON.parse(answer.text);
    } catch {
      return {
        ok: false,
        reason: "invalid",
        problems: ["The answer isn't JSON."],
        text: answer.text,
      };
    }
    const parsed = request.schema.safeParse(json);
    if (!parsed.success) {
      const problems = parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "the answer"}: ${issue.message}`,
      );
      return { ok: false, reason: "invalid", problems, text: answer.text };
    }
    return { ok: true, value: parsed.data, text: answer.text };
  }

  /**
   * One step of a conversation with tools, with the same checks, counting and logging as `ask`.
   * The caller runs the tools and decides whether to take another step.
   */
  async function converse(
    task: Task,
    request: {
      job: Job;
      prompt: Prompt;
      tools: Anthropic.Tool[];
      messages: Anthropic.MessageParam[];
      toolChoice: "auto" | "none";
      signal?: AbortSignal;
      onText: (text: string) => void;
    },
  ): Promise<ChatCallAnswer> {
    if (!deps.chatModel) throw new Error("Ask Lift has no model (ANTHROPIC_API_KEY is missing)");
    const timeoutMs = await begin(task, request.job);
    const started = Date.now();
    const call = describe(task, request.job, request.prompt);
    let answer: ChatCallAnswer;
    try {
      answer = await deps.chatModel({
        job: request.job,
        system: request.prompt.text,
        tools: request.tools,
        messages: request.messages,
        toolChoice: request.toolChoice,
        timeoutMs,
        ...(request.signal ? { signal: request.signal } : {}),
        onText: request.onText,
      });
    } catch (error) {
      deps.log.warn(
        { ...call, ms: Date.now() - started, outcome: "error", ...whyItFailed(error) },
        "model call failed",
      );
      throw error;
    }
    await deps.budget.add(task.subject, inputTokensOf(answer.usage));
    deps.log.info(
      {
        ...call,
        ...answer.usage,
        ms: Date.now() - started,
        outcome: answer.stopReason ?? "unknown",
        toolCalls: answer.content.filter((block) => block.type === "tool_use").length,
      },
      "model call",
    );
    return answer;
  }

  return { ask, converse };
}
