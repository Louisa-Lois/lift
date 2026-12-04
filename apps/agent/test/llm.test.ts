import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CHAT_TOOL_DEFINITIONS } from "../src/chat/tools";
import {
  anthropicChatModel,
  anthropicModel,
  BudgetSpent,
  createLlm,
  JOBS,
  type Job,
  MAX_CALLS_PER_TASK,
  newTask,
  TooManyCalls,
} from "../src/llm";
import {
  answer,
  capturingLogger,
  fakeModel,
  memoryBudget,
  TEST_PROMPTS,
  USAGE,
} from "./helpers/fakes";

const Shape = z.object({ port: z.number().int() });
const SUBJECT = { kind: "user" as const, id: "usr_aaaaaaaaaaaaaaaaaaaaaaaa" };
const ask = (llm: ReturnType<typeof createLlm>, task = newTask(SUBJECT, 60_000)) =>
  llm.ask(task, {
    job: "plan",
    prompt: TEST_PROMPTS.planner,
    turns: [{ role: "user", content: "Which port? password=hunter2-secret" }],
    schema: Shape,
  });

function setup(script: Parameters<typeof fakeModel>[0], dailyBudget = 300_000) {
  const { model, requests } = fakeModel(script);
  const budget = memoryBudget();
  const { log, lines } = capturingLogger();
  return { llm: createLlm({ model, budget, dailyBudget, log }), requests, budget, lines };
}

describe("asking the model", () => {
  it("parses and checks the answer, and counts every input token against the subject", async () => {
    const { llm, budget } = setup([
      answer({ port: 8080 }, { ...USAGE, cacheReadTokens: 300, cacheWriteTokens: 100 }),
    ]);
    expect(await ask(llm)).toMatchObject({ ok: true, value: { port: 8080 } });
    expect(budget.totals.get(`user:${SUBJECT.id}`)).toBe(USAGE.inputTokens + 400);
  });

  it("returns the schema's problems for an answer that doesn't fit, with its text for a repair", async () => {
    const { llm } = setup([answer({ port: "eighty" })]);
    const result = await ask(llm);
    expect(result).toMatchObject({ ok: false, reason: "invalid", text: '{"port":"eighty"}' });
    expect(result.ok ? [] : result.problems[0]).toContain("port");
  });

  it("treats a refusal and a cut-off answer as failures, never as content", async () => {
    const { llm } = setup([
      { kind: "refusal", usage: USAGE },
      { kind: "truncated", usage: USAGE },
    ]);
    expect(await ask(llm)).toMatchObject({ ok: false, reason: "refusal" });
    expect(await ask(llm)).toMatchObject({ ok: false, reason: "truncated" });
  });

  it("stops before the call once the day's budget is spent", async () => {
    const { llm, requests, budget } = setup([answer({ port: 1 })], 1_000);
    await budget.add(SUBJECT, 1_000);
    await expect(ask(llm)).rejects.toBeInstanceOf(BudgetSpent);
    expect(requests).toHaveLength(0);
  });

  it("allows a task at most 20 calls, and none once its deadline is close", async () => {
    const { llm } = setup([]);
    const task = newTask(SUBJECT, 60_000);
    task.calls = MAX_CALLS_PER_TASK;
    await expect(ask(llm, task)).rejects.toBeInstanceOf(TooManyCalls);
    await expect(ask(llm, newTask(SUBJECT, 1_000))).rejects.toBeInstanceOf(TooManyCalls);
  });

  it("logs the model, the prompt's hash and the tokens of each call, never its content", async () => {
    const { llm, lines } = setup([answer({ port: 8080 })]);
    await ask(llm);
    const logged = lines.join("\n");
    expect(logged).toContain('"model":"claude-sonnet-5-5"');
    expect(logged).toContain(`"prompt":"planner@${TEST_PROMPTS.planner.hash}"`);
    expect(logged).toContain(`"inputTokens":${USAGE.inputTokens}`);
    expect(logged).not.toContain("hunter2");
    expect(logged).not.toContain("8080");
  });

  it("logs why the provider refused a call, redacted, and passes the error on", async () => {
    // A fake key, built at runtime like the other tests' tokens, so the secret scan stays quiet.
    const key = `sk-ant-${"x".repeat(24)}`;
    const fetch: typeof globalThis.fetch = async () =>
      Response.json(
        {
          type: "error",
          error: {
            type: "invalid_request_error",
            message: `To turn thinking off on this model, send "thinking": {"type": "between_tools"} instead of {"type": "disabled"}. ${key}`,
          },
        },
        { status: 400, headers: { "request-id": "req_test" } },
      );
    const budget = memoryBudget();
    const { log, lines } = capturingLogger();
    const llm = createLlm({
      model: anthropicModel("sk-test-not-a-key", { fetch }),
      budget,
      dailyBudget: 300_000,
      log,
    });
    await expect(ask(llm)).rejects.toBeInstanceOf(Anthropic.BadRequestError);
    const logged = lines.join("\n");
    expect(logged).toContain('"msg":"model call failed"');
    expect(logged).toContain('"status":400');
    expect(logged).toContain('"requestId":"req_test"');
    expect(logged).toContain("between_tools");
    expect(logged).not.toContain(key);
    expect(logged).not.toContain("hunter2");
    expect(budget.totals.size).toBe(0);
  });
});

/**
 * When Anthropic accepts `thinking: {type: "disabled"}`, from its notes on each model: Sonnet 5.5
 * and Opus 5.5 answer 400 at any effort, and Haiku 5.5 takes it at low, medium or high effort.
 * A model missing here hasn't been checked, so disabled thinking on it fails the test.
 */
const DISABLED_THINKING_EFFORTS: Record<string, readonly string[]> = {
  "claude-haiku-5-5": ["low", "medium", "high"],
  "claude-sonnet-5-5": [],
  "claude-opus-5-5": [],
};

describe("the Anthropic request", () => {
  function recordingFetch(response: object) {
    const bodies: Record<string, unknown>[] = [];
    const fetch: typeof globalThis.fetch = async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-sonnet-5-5",
        content: [{ type: "text", text: '{"port":3000}' }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 5 },
        ...response,
      });
    };
    return { fetch, bodies };
  }

  it("asks for structured output, with no temperature and no forced tool", async () => {
    const { fetch, bodies } = recordingFetch({});
    const model = anthropicModel("sk-test-not-a-key", { fetch });
    const result = await model({
      job: "plan",
      system: "System text",
      turns: [{ role: "user", content: "Hi" }],
      schema: Shape,
      timeoutMs: 10_000,
    });
    expect(result).toMatchObject({ kind: "text", text: '{"port":3000}' });
    const body = bodies[0] ?? {};
    expect(body.model).toBe(JOBS.plan.model);
    expect(body).not.toHaveProperty("temperature");
    expect(body).not.toHaveProperty("tool_choice");
    expect(body).not.toHaveProperty("thinking");
    expect(body.output_config).toMatchObject({ effort: "medium", format: { type: "json_schema" } });
    expect(body.system).toEqual([
      { type: "text", text: "System text", cache_control: { type: "ephemeral" } },
    ]);
  });

  it("turns thinking off for classifying, on Haiku", async () => {
    const { fetch, bodies } = recordingFetch({});
    await anthropicModel("sk-test-not-a-key", { fetch })({
      job: "classify",
      system: "S",
      turns: [{ role: "user", content: "Hi" }],
      schema: Shape,
      timeoutMs: 10_000,
    });
    expect(bodies[0]).toMatchObject({
      model: "claude-haiku-5-5",
      max_tokens: 300,
      thinking: { type: "disabled" },
      output_config: { effort: "low" },
    });
  });

  it("lets edits think adaptively at low effort, on Sonnet, which answers 400 to thinking off", async () => {
    const { fetch, bodies } = recordingFetch({});
    await anthropicModel("sk-test-not-a-key", { fetch })({
      job: "edit",
      system: "S",
      turns: [{ role: "user", content: "Hi" }],
      schema: Shape,
      timeoutMs: 10_000,
    });
    expect(bodies[0]).toMatchObject({
      model: "claude-sonnet-5-5",
      output_config: { effort: "low" },
    });
    expect(bodies[0]).not.toHaveProperty("thinking");
  });

  it("sends every job a thinking setting its model accepts", async () => {
    for (const job of Object.keys(JOBS) as Job[]) {
      const { fetch, bodies } = recordingFetch({});
      await anthropicModel("sk-test-not-a-key", { fetch })({
        job,
        system: "S",
        turns: [{ role: "user", content: "Hi" }],
        schema: Shape,
        timeoutMs: 10_000,
      });
      const body = bodies[0] ?? {};
      const thinking = (body.thinking as { type?: string } | undefined)?.type;
      const effort = String((body.output_config as { effort?: string } | undefined)?.effort);
      // A thinking budget ("enabled") is a 400 on every 5.5 model.
      expect([undefined, "adaptive", "disabled"], job).toContain(thinking);
      if (thinking === "disabled") {
        const accepted = DISABLED_THINKING_EFFORTS[String(body.model)] ?? [];
        expect(
          accepted,
          `${job}: ${String(body.model)} refuses thinking off at ${effort} effort`,
        ).toContain(effort);
      }
      expect(body, job).not.toHaveProperty("temperature");
      expect(body, job).not.toHaveProperty("tool_choice");
    }
  });

  it("reads the answer from its text, after any thinking block", async () => {
    const { fetch } = recordingFetch({
      content: [
        { type: "thinking", thinking: "", signature: "sig_test" },
        { type: "text", text: '{"port":3000}' },
      ],
    });
    const result = await anthropicModel("sk-test-not-a-key", { fetch })({
      job: "edit",
      system: "S",
      turns: [{ role: "user", content: "Hi" }],
      schema: Shape,
      timeoutMs: 10_000,
    });
    expect(result).toMatchObject({ kind: "text", text: '{"port":3000}' });
  });

  it("reports a refusal or a cut-off answer before reading any content", async () => {
    for (const [stop, kind] of [
      ["refusal", "refusal"],
      ["max_tokens", "truncated"],
    ] as const) {
      const { fetch } = recordingFetch({ stop_reason: stop });
      const result = await anthropicModel("sk-test-not-a-key", { fetch })({
        job: "plan",
        system: "S",
        turns: [{ role: "user", content: "Hi" }],
        schema: Shape,
        timeoutMs: 10_000,
      });
      expect(result.kind).toBe(kind);
    }
  });
});

describe("Ask Lift's Anthropic request", () => {
  /** Answers like the Messages API's stream: a sentence, then a tool call, stopping to use it. */
  function streamingFetch() {
    const bodies: Record<string, unknown>[] = [];
    const events: [string, object][] = [
      [
        "message_start",
        {
          type: "message_start",
          message: {
            id: "msg_test",
            type: "message",
            role: "assistant",
            model: "claude-sonnet-5-5",
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 900, output_tokens: 1, cache_read_input_tokens: 600 },
          },
        },
      ],
      [
        "content_block_start",
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      ],
      [
        "content_block_delta",
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Let me " } },
      ],
      [
        "content_block_delta",
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "look." } },
      ],
      ["content_block_stop", { type: "content_block_stop", index: 0 }],
      [
        "content_block_start",
        {
          type: "content_block_start",
          index: 1,
          content_block: { type: "tool_use", id: "toolu_1", name: "list_services", input: {} },
        },
      ],
      [
        "content_block_delta",
        {
          type: "content_block_delta",
          index: 1,
          delta: { type: "input_json_delta", partial_json: "{}" },
        },
      ],
      ["content_block_stop", { type: "content_block_stop", index: 1 }],
      [
        "message_delta",
        {
          type: "message_delta",
          delta: { stop_reason: "tool_use", stop_sequence: null },
          usage: { output_tokens: 40 },
        },
      ],
      ["message_stop", { type: "message_stop" }],
    ];
    const fetch: typeof globalThis.fetch = async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      const body = events
        .map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        .join("");
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    };
    return { fetch, bodies };
  }

  const call = (
    fetch: typeof globalThis.fetch,
    toolChoice: "auto" | "none",
    onText = (_: string) => {},
  ) =>
    anthropicChatModel("sk-test-not-a-key", { fetch })({
      job: "chat",
      system: "System text",
      tools: CHAT_TOOL_DEFINITIONS,
      messages: [{ role: "user", content: "Why did it fail?" }],
      toolChoice,
      timeoutMs: 10_000,
      onText,
    });

  it("streams on Sonnet 5.5 at low effort, with no forced tool, no temperature and thinking left adaptive", async () => {
    const { fetch, bodies } = streamingFetch();
    await call(fetch, "auto");
    const body = bodies[0] ?? {};
    expect(body).toMatchObject({
      model: "claude-sonnet-5-5",
      stream: true,
      output_config: { effort: "low" },
      tool_choice: { type: "auto" },
    });
    expect(body).not.toHaveProperty("thinking");
    expect(body).not.toHaveProperty("temperature");
  });

  it("caches the system prompt and tools, and the conversation's growing tail", async () => {
    const { fetch, bodies } = streamingFetch();
    await call(fetch, "auto");
    const body = bodies[0] ?? {};
    expect(body.system).toEqual([
      { type: "text", text: "System text", cache_control: { type: "ephemeral" } },
    ]);
    expect(body.cache_control).toEqual({ type: "ephemeral" });
    const tools = body.tools as { name: string; eager_input_streaming?: boolean }[];
    expect(tools.map((tool) => tool.name)).toEqual(CHAT_TOOL_DEFINITIONS.map((tool) => tool.name));
    expect(tools.every((tool) => tool.eager_input_streaming === true)).toBe(true);
  });

  it("switches tools off for the last step", async () => {
    const { fetch, bodies } = streamingFetch();
    await call(fetch, "none");
    expect(bodies[0]?.tool_choice).toEqual({ type: "none" });
  });

  it("passes text on as it streams, and returns the whole step with its usage", async () => {
    const { fetch } = streamingFetch();
    const deltas: string[] = [];
    const answer = await call(fetch, "auto", (text) => deltas.push(text));
    expect(deltas).toEqual(["Let me ", "look."]);
    expect(answer.stopReason).toBe("tool_use");
    expect(answer.content.map((block) => block.type)).toEqual(["text", "tool_use"]);
    expect(answer.content[1]).toMatchObject({ id: "toolu_1", name: "list_services", input: {} });
    expect(answer.usage).toEqual({
      inputTokens: 900,
      outputTokens: 40,
      cacheReadTokens: 600,
      cacheWriteTokens: 0,
    });
  });
});
