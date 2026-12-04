import type Anthropic from "@anthropic-ai/sdk";
import type { AgentChatLine, AgentChatRequest, LogEntry } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { describe, expect, it } from "vitest";
import {
  answerQuestion,
  CHAT_MAX_MODEL_CALLS,
  CHAT_MAX_TOOLS_PER_STEP,
  CHAT_TIME_MS,
} from "../src/chat/chat";
import { CHAT_TOOL_DEFINITIONS, CHAT_TOOL_NAMES, PROPOSALS_PER_ANSWER } from "../src/chat/tools";
import { type ChatCallRequest, createLlm, newTask, ToolInputUnreadable } from "../src/llm";
import {
  API_SERVICE,
  FAILED,
  fakeApi,
  fakeChatModel,
  NOW,
  OTHER_PROJECT_DEPLOYMENT,
  PROJECT,
  type Scripted,
  type Step,
  text,
  thinking,
  toolUse,
  CHAT_USAGE as USAGE,
  USER,
  WEB,
} from "./helpers/chat";
import { capturingLogger, memoryBudget, TEST_PROMPTS } from "./helpers/fakes";

const QUESTION: AgentChatRequest = {
  projectId: PROJECT,
  history: [],
  text: "Why did my last deploy fail?",
};

async function ask(
  script: Scripted[],
  options: {
    request?: Partial<AgentChatRequest>;
    api?: ReturnType<typeof fakeApi>;
    signal?: AbortSignal;
  } = {},
) {
  const { model, requests } = fakeChatModel(script);
  const api = options.api ?? fakeApi();
  const budget = memoryBudget();
  const { log, lines: logLines } = capturingLogger();
  const unused = async (): Promise<never> => {
    throw new Error("Ask Lift doesn't use the structured-output model");
  };
  const llm = createLlm({ model: unused, chatModel: model, budget, dailyBudget: 300_000, log });
  const lines: AgentChatLine[] = [];
  const task = newTask({ kind: "user", id: USER }, CHAT_TIME_MS);
  const end = await answerQuestion(
    { llm, prompts: TEST_PROMPTS, api: api.api, log, now: () => NOW },
    { ...QUESTION, ...options.request },
    task,
    (line) => lines.push(line),
    options.signal,
  );
  return { end, lines, requests, api, budget, task, logLines };
}

const toolResults = (request: ChatCallRequest | undefined) =>
  ((request?.messages.at(-1)?.content ?? []) as Anthropic.ToolResultBlockParam[]).filter(
    (block) => block.type === "tool_result",
  );
const resultText = (result: Anthropic.ToolResultBlockParam | undefined) =>
  typeof result?.content === "string" ? result.content : JSON.stringify(result?.content);

describe("Ask Lift's answer loop", () => {
  it("reads the failed deployment's build log, then answers from it", async () => {
    const { end, lines, requests, api } = await ask([
      {
        content: [thinking(), toolUse("toolu_1", "get_build_logs", { deploymentId: FAILED })],
        stop: "tool_use",
      },
      {
        content: [text("Next.js 16 needs Node 20.9, but the build used Node 18 (line 17).")],
        stop: "end_turn",
      },
    ]);
    expect(end).toEqual({ outcome: "answered" });

    // The chip, then the text, as they happened.
    const chips = lines.filter((line) => line.event === "tool_call").map((line) => line.data);
    expect(chips.map((chip) => chip.status)).toEqual(["running", "done"]);
    // It isn't in the snapshot, so the running chip names it by its ID; once read, by commit.
    expect(chips[0]?.summary).toMatch(/^Read the build log of deployment …[a-z0-9]{6}$/);
    expect(chips[1]?.summary).toMatch(/^Read the build log of web's deploy [0-9a-f]{7}$/);
    expect(lines.at(-1)).toEqual({
      event: "text_delta",
      data: { text: "Next.js 16 needs Node 20.9, but the build used Node 18 (line 17)." },
    });

    // The first step went back exactly as written, thinking block and all, then the result.
    const second = requests[1];
    expect(second?.messages[1]).toEqual({
      role: "assistant",
      content: [thinking(), toolUse("toolu_1", "get_build_logs", { deploymentId: FAILED })],
    });
    const log = resultText(toolResults(second)[0]);
    expect(log).toMatch(/^<untrusted source="build log of web at [0-9a-f]{7}">/);
    expect(log).toMatch(/\n17 \[build\] /);

    // Every read went through the API as the person asking.
    expect(api.calls.length).toBeGreaterThan(0);
    expect(new Set(api.calls.map((call) => call.actAs))).toEqual(new Set([USER]));
    expect(requests.every((request) => request.toolChoice === "auto")).toBe(true);
  });

  it("starts each question with a fresh snapshot, marked untrusted, in the question's own message", async () => {
    const { requests } = await ask([{ content: [text("All good.")], stop: "end_turn" }]);
    const message = requests[0]?.messages.at(-1);
    const blocks = message?.content as Anthropic.TextBlockParam[];
    expect(message?.role).toBe("user");
    expect(blocks[0]?.text).toMatch(/^<untrusted source="project snapshot">/);
    expect(blocks[0]?.text).toContain(WEB.id);
    expect(blocks[0]?.text).toContain(fixtures.deployments.web[0]?.id);
    expect(blocks[1]?.text).toBe(QUESTION.text);
    // The system prompt is the same for everyone: nothing about this project is in it.
    expect(requests[0]?.system).toBe(TEST_PROMPTS.chat.text);
  });

  it("keeps earlier messages as words only, alternating and starting with a question", async () => {
    const { requests } = await ask([{ content: [text("Yes.")], stop: "end_turn" }], {
      request: {
        history: [
          { role: "assistant", text: "A stray answer with no question." },
          { role: "user", text: "Is web up?" },
          { role: "assistant", text: "Yes, web is active." },
          { role: "user", text: "And api? (unanswered)" },
        ],
      },
    });
    const messages = requests[0]?.messages ?? [];
    expect(messages.slice(0, 2)).toEqual([
      { role: "user", content: "Is web up?" },
      { role: "assistant", content: "Yes, web is active." },
    ]);
    expect(messages).toHaveLength(3);
    expect(messages[2]?.role).toBe("user");
  });

  it("redacts secrets in logs and files before the model sees them", async () => {
    const leaked: LogEntry = {
      id: "1-0",
      ts: "2026-11-17T14:05:10Z",
      stream: "build",
      line: "connecting to postgres://app:s3cretpass@db:5432/app with token ghp_abcdefghijklmnopqrstuvwxyz0123",
    };
    const api = fakeApi({ buildLog: [leaked], file: 'API_KEY="sk-ant-abcdefghijklmnop"' });
    const { requests } = await ask(
      [
        {
          content: [
            toolUse("toolu_1", "get_build_logs", { deploymentId: FAILED }),
            toolUse("toolu_2", "read_file", { serviceId: WEB.id, path: ".env.example" }),
          ],
          stop: "tool_use",
        },
        { content: [text("Done.")], stop: "end_turn" },
      ],
      { api },
    );
    const results = toolResults(requests[1]).map(resultText).join("\n");
    expect(results).toContain("[REDACTED]");
    expect(results).not.toContain("s3cretpass");
    expect(results).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123");
    expect(results).not.toContain("sk-ant-abcdefghijklmnop");
  });

  it("gives the model variable names and sources, never values, not even masked", async () => {
    const { requests } = await ask([
      { content: [toolUse("toolu_1", "list_variables", { serviceId: WEB.id })], stop: "tool_use" },
      { content: [text("DATABASE_URL comes from main-db.")], stop: "end_turn" },
    ]);
    const result = resultText(toolResults(requests[1])[0]);
    for (const variable of fixtures.variables.web) {
      expect(result).toContain(variable.key);
      expect(result).not.toContain(variable.value);
    }
    expect(result).not.toContain("•");
    expect(result).not.toContain('"value"');
  });

  it("refuses an ID from another project before reading anything about it", async () => {
    const api = fakeApi();
    const { lines, requests } = await ask(
      [
        {
          content: [
            toolUse("toolu_1", "get_build_logs", { deploymentId: OTHER_PROJECT_DEPLOYMENT }),
            toolUse("toolu_2", "get_runtime_logs", { serviceId: "svc_zzzzzzzzzzzzzzzzzzzzzzzz" }),
          ],
          stop: "tool_use",
        },
        { content: [text("I can only look at this project.")], stop: "end_turn" },
      ],
      { api },
    );
    const [deployment, service] = toolResults(requests[1]);
    expect(deployment?.is_error).toBe(true);
    expect(resultText(deployment)).toContain("isn't in this project");
    expect(service?.is_error).toBe(true);
    expect(resultText(service)).toContain(
      "no service svc_zzzzzzzzzzzzzzzzzzzzzzzz in this project",
    );
    // Its logs were never fetched, and the other service was never read at all.
    expect(api.read(`/deployments/${OTHER_PROJECT_DEPLOYMENT}/logs`)).toEqual([]);
    expect(api.read("/services/svc_zzzzzzzzzzzzzzzzzzzzzzzz")).toEqual([]);
    const statuses = lines
      .filter((line) => line.event === "tool_call")
      .map((line) => line.data.status);
    expect(statuses).toEqual(["running", "failed", "running", "failed"]);
  });

  it("answers a bad input or an unknown tool with an error the model can read", async () => {
    const api = fakeApi();
    const { requests, lines } = await ask(
      [
        {
          content: [
            toolUse("toolu_1", "get_build_logs", { deploymentId: "not-an-id" }),
            toolUse("toolu_2", "delete_project", {}),
            toolUse("toolu_3", "List_Services", {}),
          ],
          stop: "tool_use",
        },
        { content: [text("Here are the services.")], stop: "end_turn" },
      ],
      { api },
    );
    const [bad, unknown, cased] = toolResults(requests[1]);
    expect(bad?.is_error).toBe(true);
    expect(resultText(bad)).toContain("isn't valid");
    expect(unknown?.is_error).toBe(true);
    expect(resultText(unknown)).toContain("There's no tool called delete_project");
    // A name that differs only in case is unambiguous, so it runs.
    expect(cased?.is_error).toBeUndefined();
    expect(api.read("/deployments/not-an-id")).toEqual([]);
    // Only the call that ran shows as a chip.
    const chips = lines
      .filter((line) => line.event === "tool_call")
      .map((line) => line.data.summary);
    expect(chips).toEqual(["Listed the services", "Listed the services"]);
  });

  it(`runs at most ${CHAT_MAX_TOOLS_PER_STEP} look-ups per step`, async () => {
    const uses = Array.from({ length: CHAT_MAX_TOOLS_PER_STEP + 2 }, (_, i) =>
      toolUse(`toolu_${i}`, "list_services", {}),
    );
    const { requests, api } = await ask([
      { content: uses, stop: "tool_use" },
      { content: [text("Done.")], stop: "end_turn" },
    ]);
    const results = toolResults(requests[1]);
    expect(results).toHaveLength(CHAT_MAX_TOOLS_PER_STEP + 2);
    expect(results.filter((result) => result.is_error)).toHaveLength(2);
    expect(api.read(`/projects/${PROJECT}/services`)).toHaveLength(CHAT_MAX_TOOLS_PER_STEP);
  });

  it(`answers by its ${CHAT_MAX_MODEL_CALLS}th model call, with tools switched off for that one`, async () => {
    const lookAgain = (request: ChatCallRequest): Step =>
      request.toolChoice === "none"
        ? { content: [text("Here's what I found so far.")], stop: "end_turn" }
        : { content: [toolUse(`toolu_${Math.random()}`, "list_services", {})], stop: "tool_use" };
    const { end, requests } = await ask(
      Array.from({ length: CHAT_MAX_MODEL_CALLS + 2 }, () => lookAgain),
    );
    expect(end).toEqual({ outcome: "answered" });
    expect(requests).toHaveLength(CHAT_MAX_MODEL_CALLS);
    expect(requests.at(-1)?.toolChoice).toBe("none");
    expect(requests.slice(0, -1).every((request) => request.toolChoice === "auto")).toBe(true);
  });

  it("stops on a refusal without running that step's tools", async () => {
    const api = fakeApi();
    const { end } = await ask(
      [
        {
          content: [toolUse("toolu_1", "get_build_logs", { deploymentId: FAILED })],
          stop: "refusal",
        },
      ],
      { api },
    );
    expect(end.outcome).toBe("failed");
    expect(api.read("/logs")).toEqual([]);
  });

  it("never runs a tool call cut off by max_tokens", async () => {
    const api = fakeApi();
    const { end } = await ask(
      [
        {
          content: [toolUse("toolu_1", "get_build_logs", { deploymentId: FAILED })],
          stop: "max_tokens",
        },
      ],
      { api },
    );
    expect(end.outcome).toBe("stopped");
    expect(api.read("/logs")).toEqual([]);
  });

  it("asks again when a tool call's input couldn't be read", async () => {
    const { end, requests } = await ask([
      new ToolInputUnreadable("bad JSON"),
      { content: [text("Answered on the second try.")], stop: "end_turn" },
    ]);
    expect(end).toEqual({ outcome: "answered" });
    expect(requests).toHaveLength(2);
  });

  it("stops when the person cancels", async () => {
    const controller = new AbortController();
    controller.abort();
    const { end, requests } = await ask([{ content: [text("never")], stop: "end_turn" }], {
      signal: controller.signal,
    });
    expect(end.outcome).toBe("stopped");
    expect(requests).toHaveLength(0);
  });

  it("counts every call against the person's daily budget and logs no content", async () => {
    const { budget, logLines } = await ask([
      {
        content: [toolUse("toolu_1", "get_build_logs", { deploymentId: FAILED })],
        stop: "tool_use",
      },
      { content: [text("Node 18 is too old for Next.js 16.")], stop: "end_turn" },
    ]);
    expect(await budget.spent({ kind: "user", id: USER })).toBe(2 * USAGE.inputTokens);
    const logged = logLines.join("\n");
    expect(logged).toContain('"job":"chat"');
    expect(logged).not.toContain("Why did my last deploy fail");
    expect(logged).not.toContain("Node 18 is too old");
  });
});

describe("Ask Lift's proposals", () => {
  const WEB_FIRST = fixtures.fixtureIds.deployments.webFirst;
  const WEB_ACTIVE = fixtures.fixtureIds.deployments.webActive;
  const proposalsIn = (lines: AgentChatLine[]) =>
    lines.flatMap((line) => (line.event === "proposal" ? [line.data] : []));

  it("turns a rollback into an approval card, and tells the model nothing has changed", async () => {
    const api = fakeApi();
    const { lines, requests, end } = await ask(
      [
        {
          content: [toolUse("toolu_1", "propose_rollback", { deploymentId: WEB_FIRST })],
          stop: "tool_use",
        },
        {
          content: [text("I've proposed rolling web back; approve it to go ahead.")],
          stop: "end_turn",
        },
      ],
      { api },
    );
    expect(end).toEqual({ outcome: "answered" });
    const [card] = proposalsIn(lines);
    expect(card?.args).toEqual({ tool: "rollback", deploymentId: WEB_FIRST });
    expect(card?.summary).toMatch(/^Roll web back to [0-9a-f]{7}/);
    // A proposal is a card, not a look-up: no chip.
    expect(lines.some((line) => line.event === "tool_call")).toBe(false);
    const result = resultText(toolResults(requests[1])[0]);
    expect(result).toContain("Nothing has changed yet");
    expect(result).toContain("only if an editor approves");
    // Proposing only ever reads.
    expect(api.calls.every((call) => call.method === "GET")).toBe(true);
  });

  it("refuses to propose rolling back to the running deployment, or to one from another project", async () => {
    const api = fakeApi();
    const { requests, lines } = await ask(
      [
        {
          content: [
            toolUse("toolu_1", "propose_rollback", { deploymentId: WEB_ACTIVE }),
            toolUse("toolu_2", "propose_rollback", { deploymentId: OTHER_PROJECT_DEPLOYMENT }),
            toolUse("toolu_3", "propose_restart", { serviceId: "svc_zzzzzzzzzzzzzzzzzzzzzzzz" }),
          ],
          stop: "tool_use",
        },
        { content: [text("Nothing to propose.")], stop: "end_turn" },
      ],
      { api },
    );
    const [running, other, outside] = toolResults(requests[1]);
    expect(resultText(running)).toContain("the one running now");
    expect(resultText(other)).toContain("isn't in this project");
    expect(resultText(outside)).toContain(
      "no service svc_zzzzzzzzzzzzzzzzzzzzzzzz in this project",
    );
    expect([running, other, outside].every((result) => result?.is_error)).toBe(true);
    expect(proposalsIn(lines)).toEqual([]);
  });

  it("shows a settings change's before and after, and refuses one that changes nothing", async () => {
    const { lines, requests } = await ask([
      {
        content: [
          toolUse("toolu_1", "propose_settings_change", {
            serviceId: WEB.id,
            port: 8080,
            memoryMb: 1024,
          }),
          toolUse("toolu_2", "propose_settings_change", { serviceId: WEB.id, port: WEB.port }),
          toolUse("toolu_3", "propose_settings_change", { serviceId: WEB.id, memoryMb: 4096 }),
        ],
        stop: "tool_use",
      },
      { content: [text("Proposed.")], stop: "end_turn" },
    ]);
    const [card] = proposalsIn(lines);
    expect(card).toEqual({
      args: {
        tool: "update_settings",
        serviceId: WEB.id,
        settings: { port: 8080, memoryMb: 1024 },
      },
      summary: "Change web's port and memory (MB), then redeploy",
      diff: `port: ${WEB.port} → 8080\nmemory (MB): ${WEB.memoryMb} → 1024`,
    });
    const [, same, tooBig] = toolResults(requests[1]);
    expect(resultText(same)).toContain("already the service's settings");
    expect(resultText(tooBig)).toContain("isn't valid");
  });

  it(`makes at most ${PROPOSALS_PER_ANSWER} proposals in one answer`, async () => {
    const uses = Array.from({ length: PROPOSALS_PER_ANSWER + 1 }, (_, i) =>
      toolUse(`toolu_${i}`, "propose_restart", { serviceId: WEB.id }),
    );
    const { lines, requests } = await ask([
      { content: uses, stop: "tool_use" },
      { content: [text("Proposed.")], stop: "end_turn" },
    ]);
    expect(proposalsIn(lines)).toHaveLength(PROPOSALS_PER_ANSWER);
    expect(toolResults(requests[1]).at(-1)?.is_error).toBe(true);
  });

  it("proposes a redeploy and a Postgres database in words a person can approve", async () => {
    const { lines } = await ask([
      {
        content: [
          toolUse("toolu_1", "propose_redeploy", { serviceId: WEB.id }),
          toolUse("toolu_2", "propose_database", { name: "orders" }),
        ],
        stop: "tool_use",
      },
      { content: [text("Proposed.")], stop: "end_turn" },
    ]);
    expect(proposalsIn(lines).map((card) => [card.args, card.summary])).toEqual([
      [{ tool: "redeploy", serviceId: WEB.id }, `Redeploy web from ${WEB.repo.branch}`],
      [
        { tool: "add_database", type: "postgres", name: "orders" },
        "Add a Postgres database called orders",
      ],
    ]);
  });
});

describe("Ask Lift's tools", () => {
  it("are read-only look-ups, then proposals, in a fixed order with streamed inputs", () => {
    expect(CHAT_TOOL_NAMES).toEqual([
      "list_services",
      "get_service",
      "list_deployments",
      "get_deployment",
      "get_build_logs",
      "get_runtime_logs",
      "get_metrics",
      "list_variables",
      "read_repo_tree",
      "read_file",
      "list_activity",
      // Proposals: cards for the person, never writes.
      "propose_rollback",
      "propose_redeploy",
      "propose_restart",
      "propose_settings_change",
      "propose_database",
    ]);
    for (const definition of CHAT_TOOL_DEFINITIONS) {
      expect(definition.eager_input_streaming).toBe(true);
      expect(definition.input_schema.type).toBe("object");
      expect(definition.input_schema).not.toHaveProperty("$schema");
    }
  });

  it("checks a service's CPU and memory as a short summary, over the window it asks for", async () => {
    // Six hours of quiet, with one busy minute at 13:00.
    const points = Array.from({ length: 360 }, (_, minute) => ({
      ts: new Date(Date.UTC(2026, 10, 18, 3, minute)).toISOString(),
      cpuPct: minute === 600 - 360 ? 92 : 3,
      memMb: 200 + (minute % 10),
      netRxKb: 10,
      netTxKb: 20,
    }));
    const api = fakeApi({ metrics: { serviceId: API_SERVICE.id, window: "6h", points } });
    const { requests, lines } = await ask(
      [
        {
          content: [toolUse("toolu_1", "get_metrics", { serviceId: API_SERVICE.id, window: "6h" })],
          stop: "tool_use",
        },
        { content: [text("api spiked once, at 07:00.")], stop: "end_turn" },
      ],
      { api },
    );
    expect(api.read(`/services/${API_SERVICE.id}/metrics?window=6h`)).toHaveLength(1);
    const chips = lines.filter((line) => line.event === "tool_call").map((line) => line.data);
    expect(chips.at(-1)).toMatchObject({ status: "done", summary: "Checked api's CPU and memory" });

    const body = resultText(toolResults(requests[1])[0]);
    expect(body.startsWith('<untrusted source="metrics of api">')).toBe(true);
    const facts = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1));
    expect(facts).toMatchObject({
      window: "6h",
      minutesWithSamples: 360,
      limits: { vcpu: API_SERVICE.cpu, memoryMb: API_SERVICE.memoryMb },
      cpuPercentOfLimit: { now: 3, peak: 92, peakAt: points[240]?.ts },
      memoryMb: { peak: 209 },
    });
    // A summary and the newest minutes, not 360 points.
    expect(facts.newestMinutes).toHaveLength(15);
    expect(body.length).toBeLessThan(3_000);
  });

  it("says a service has no samples rather than guessing", async () => {
    const { requests } = await ask([
      {
        content: [toolUse("toolu_1", "get_metrics", { serviceId: WEB.id })],
        stop: "tool_use",
      },
      { content: [text("web isn't running.")], stop: "end_turn" },
    ]);
    const body = resultText(toolResults(requests[1])[0]);
    expect(body).toContain('"minutesWithSamples":0');
    expect(body).toContain("wasn't running");
  });

  it("opens a failed deployment with Lift's diagnosis", async () => {
    const { requests } = await ask([
      {
        content: [toolUse("toolu_1", "get_deployment", { deploymentId: FAILED })],
        stop: "tool_use",
      },
      { content: [text("Node version.")], stop: "end_turn" },
    ]);
    const result = resultText(toolResults(requests[1])[0]);
    expect(result).toContain(fixtures.diagnosis.summary);
    expect(result).toContain('"evidenceLines":[17,88,97]');
  });

  it("searches runtime logs from a number of minutes ago", async () => {
    const api = fakeApi();
    await ask(
      [
        {
          content: [
            toolUse("toolu_1", "get_runtime_logs", {
              serviceId: WEB.id,
              query: "error",
              sinceMinutes: 60,
            }),
          ],
          stop: "tool_use",
        },
        { content: [text("No errors.")], stop: "end_turn" },
      ],
      { api },
    );
    const [call] = api.read(`/services/${WEB.id}/logs`);
    const query = new URLSearchParams(call?.path.split("?")[1]);
    expect(query.get("q")).toBe("error");
    expect(query.get("since")).toBe("2026-11-18T08:00:00.000Z");
  });
});
