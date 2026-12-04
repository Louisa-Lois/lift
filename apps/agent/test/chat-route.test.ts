import { AgentChatLine, Problem } from "@lift/shared";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../src/server";
import {
  FAILED,
  fakeApi,
  fakeChatModel,
  PROJECT,
  type Scripted,
  text,
  toolUse,
  USER,
} from "./helpers/chat";
import { fakeModel, memoryBudget, TEST_PROMPTS } from "./helpers/fakes";

const TOKEN = `lift_svc_${"a".repeat(32)}`;
const SESSION = "ags_aaaaaaaaaaaaaaaaaaaaaaaa";
const ENV = {
  LOG_LEVEL: "silent" as const,
  AGENT_SERVICE_TOKEN: TOKEN,
  AGENT_DAILY_TOKEN_BUDGET: 300_000,
};
const BODY = { projectId: PROJECT, history: [], text: "Why did my last deploy fail?" };
const auth = { authorization: `Bearer ${TOKEN}`, "x-lift-user": USER };

const apps: ReturnType<typeof buildServer>[] = [];
afterAll(async () => {
  for (const app of apps) await app.close();
});

function serve(script: Scripted[], options: { chat?: boolean; spent?: number } = {}) {
  const { model: chatModel, requests } = fakeChatModel(script);
  const budget = memoryBudget();
  if (options.spent) budget.totals.set(`user:${USER}`, options.spent);
  const api = fakeApi();
  const app = buildServer(ENV, {
    prompts: TEST_PROMPTS,
    budget,
    model: fakeModel([]).model,
    repoFor: () => {
      throw new Error("unused");
    },
    chatModel: options.chat === false ? null : chatModel,
    apiAs: () => api.api,
  });
  apps.push(app);
  return { app, requests };
}

const send = (
  app: ReturnType<typeof buildServer>,
  headers: Record<string, string> = auth,
  payload: object = BODY,
  session = SESSION,
) => app.inject({ method: "POST", url: `/chat/${session}/messages`, headers, payload });

const linesOf = (payload: string) =>
  payload
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => AgentChatLine.parse(JSON.parse(line)));

describe("POST /chat/:sessionId/messages", () => {
  it("streams the answer as JSON lines, and ends by saying how it ended", async () => {
    const { app } = serve([
      {
        content: [toolUse("toolu_1", "get_build_logs", { deploymentId: FAILED })],
        stop: "tool_use",
      },
      { content: [text("Node 18 is too old for Next.js 16.")], stop: "end_turn" },
    ]);
    const response = await send(app);
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("application/x-ndjson");
    const lines = linesOf(response.payload);
    expect(lines.map((line) => line.event)).toEqual([
      "tool_call",
      "tool_call",
      "text_delta",
      "end",
    ]);
    expect(lines.at(-1)).toEqual({ event: "end", data: { outcome: "answered" } });
  });

  it("answers only the API: AGENT_SERVICE_TOKEN, and a user", async () => {
    const { app, requests } = serve([]);
    const refused: Record<string, string>[] = [
      {},
      { "x-lift-user": USER },
      { ...auth, authorization: "Bearer nope" },
    ];
    for (const headers of refused) {
      expect((await send(app, headers)).statusCode).toBe(401);
    }
    expect((await send(app, { authorization: auth.authorization })).statusCode).toBe(400);
    expect(requests).toHaveLength(0);
  });

  it("refuses a bad session ID or body before calling the model", async () => {
    const { app, requests } = serve([]);
    expect((await send(app, auth, BODY, "not-a-session")).statusCode).toBe(400);
    for (const payload of [
      { ...BODY, text: "" },
      { ...BODY, projectId: "nope" },
      { ...BODY, extra: true },
      { ...BODY, history: Array.from({ length: 21 }, () => ({ role: "user", text: "hi" })) },
    ]) {
      const response = await send(app, auth, payload);
      expect(response.statusCode).toBe(400);
      expect(Problem.parse(response.json()).code).toBe("validation_failed");
    }
    expect(requests).toHaveLength(0);
  });

  it("says it isn't set up when there's no model", async () => {
    const { app } = serve([], { chat: false });
    const response = await send(app);
    expect(response.statusCode).toBe(503);
    expect(Problem.parse(response.json()).code).toBe("upstream_unavailable");
  });

  it("answers 429 before streaming once the person's daily budget is spent", async () => {
    const { app, requests } = serve([], { spent: 300_000 });
    const response = await send(app);
    expect(response.statusCode).toBe(429);
    expect(Problem.parse(response.json()).detail).toContain("today's AI budget");
    expect(requests).toHaveLength(0);
  });

  it("ends with what went wrong when the project can't be read", async () => {
    const { app, requests } = serve([]);
    const response = await send(app, auth, { ...BODY, projectId: "prj_zzzzzzzzzzzzzzzzzzzzzzzz" });
    expect(response.statusCode).toBe(200);
    expect(linesOf(response.payload)).toEqual([
      {
        event: "end",
        data: { outcome: "failed", detail: "This project doesn't exist, or you aren't a member." },
      },
    ]);
    expect(requests).toHaveLength(0);
  });
});
