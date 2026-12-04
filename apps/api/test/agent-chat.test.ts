import { randomBytes } from "node:crypto";
import { createTestDatabase, type TestDatabase } from "@lift/db/testing";
import {
  type AgentChatLine,
  AgentConversation,
  API_BASE_PATH,
  ChatDone,
  type ChatToolCall,
  Problem,
  ProjectDetail,
  REDIS_STREAMS,
  SESSION_COOKIE,
  User,
} from "@lift/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, TEST_AGENT_TOKEN } from "./helpers/app";
import { fakeGithub } from "./helpers/github";
import { as, asAgent, signIn } from "./helpers/session";

type TestApp = Awaited<ReturnType<typeof buildTestApp>>;

const queuePrefix = `test-${randomBytes(4).toString("hex")}`;
const QUESTION = "Why did my last deploy fail?";
const RUNNING: ChatToolCall = {
  id: "toolu_1",
  tool: "get_build_logs",
  summary: "Read the build log of web's deploy 3f9c2a1",
  status: "running",
};
const ANSWER: AgentChatLine[] = [
  { event: "tool_call", data: RUNNING },
  { event: "tool_call", data: { ...RUNNING, status: "done" } },
  { event: "text_delta", data: { text: "Next.js 16 needs Node 20.9; " } },
  { event: "text_delta", data: { text: "the build used Node 18 (line 17)." } },
  { event: "end", data: { outcome: "answered" } },
];
const ANSWER_TEXT = "Next.js 16 needs Node 20.9; the build used Node 18 (line 17).";

interface AgentCall {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
  signal: AbortSignal | null | undefined;
}

const ndjson = (lines: (AgentChatLine | string)[]) =>
  new Response(
    lines.map((line) => `${typeof line === "string" ? line : JSON.stringify(line)}\n`).join(""),
    {
      headers: { "content-type": "application/x-ndjson" },
    },
  );

/** Answers like the agent's POST /chat/:sessionId/messages; `next` replaces one answer. */
const agent: {
  calls: AgentCall[];
  next: null | ((call: AgentCall) => Response);
  fetch: typeof fetch;
} = {
  calls: [],
  next: null,
  fetch: (async (input, init) => {
    const request = new Request(input, init);
    const call: AgentCall = {
      url: request.url,
      headers: request.headers,
      body: (await request.json()) as Record<string, unknown>,
      signal: init?.signal,
    };
    agent.calls.push(call);
    const next = agent.next;
    agent.next = null;
    return next ? next(call) : ndjson(ANSWER);
  }) as typeof fetch,
};

const problemResponse = (status: number, code: string, detail: string) =>
  new Response(JSON.stringify({ type: "about:blank", title: "x", status, detail, code }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

let database: TestDatabase;
let app: TestApp;
let other: TestApp;
let owner: string;
let ownerId: string;
let kofi: string;
let projectId: string;

beforeAll(async () => {
  database = await createTestDatabase();
  app = await buildTestApp(
    database,
    {},
    { githubFetch: fakeGithub().fetch, agentFetch: agent.fetch, queuePrefix, sseHeartbeatMs: 50 },
  );
  owner = await signIn(app);
  ownerId = User.parse((await call("GET", "/me")).json()).id;
  other = await buildTestApp(
    database,
    {},
    { githubFetch: fakeGithub({ login: "kofi-mensah", id: 5151 }).fetch, queuePrefix },
  );
  kofi = await signIn(other);
  projectId = ProjectDetail.parse((await call("POST", "/projects", { name: "Ask" })).json()).id;
}, 60_000);

afterAll(async () => {
  if (app) {
    for (const queue of Object.values(app.queues)) await queue.obliterate({ force: true });
    await app.redis.del(REDIS_STREAMS.projectEvents.key(projectId));
    await app.close();
  }
  await other?.close();
  await database?.drop();
});

beforeEach(() => {
  agent.calls = [];
  agent.next = null;
});

function call(method: "GET" | "POST", url: string, payload?: object, session = owner) {
  return app.inject({
    method,
    url: `${API_BASE_PATH}${url}`,
    ...as(session),
    ...(payload ? { payload } : {}),
  });
}

const ask = (payload: object = { text: QUESTION }, session = owner) =>
  call("POST", `/projects/${projectId}/agent/messages`, payload, session);
const conversation = async (session = owner) =>
  AgentConversation.parse(
    (await call("GET", `/projects/${projectId}/agent/messages`, undefined, session)).json(),
  );

/** The SSE frames of a finished answer: `[event, data]`, heartbeats left out. */
function framesOf(body: string): [string, unknown][] {
  return body
    .split("\n\n")
    .filter((frame) => frame.includes("event: "))
    .map((frame) => {
      const event = /^event: (.*)$/m.exec(frame)?.[1] ?? "";
      const data = /^data: (.*)$/m.exec(frame)?.[1] ?? "null";
      return [event, JSON.parse(data)];
    });
}

describe("Ask Lift", () => {
  it("refuses outsiders before asking anything", async () => {
    expect((await ask(undefined, kofi)).statusCode).toBe(404);
    expect(
      (await call("GET", `/projects/${projectId}/agent/messages`, undefined, kofi)).statusCode,
    ).toBe(404);
    expect(agent.calls).toHaveLength(0);
  });

  it("asks the agent as the person, relays the answer as it comes, and saves both", async () => {
    const response = await ask();
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    const frames = framesOf(response.body);
    expect(frames.map(([event]) => event)).toEqual([
      "tool_call",
      "tool_call",
      "text_delta",
      "text_delta",
      "done",
    ]);
    const done = ChatDone.parse(frames.at(-1)?.[1]);
    expect(done).toMatchObject({ outcome: "answered" });
    expect(done.messageId).not.toBeNull();

    const [sent] = agent.calls;
    expect(sent?.url).toMatch(new RegExp(`/chat/${done.sessionId}/messages$`));
    expect(sent?.headers.get("authorization")).toBe(`Bearer ${TEST_AGENT_TOKEN}`);
    expect(sent?.headers.get("x-lift-user")).toBe(ownerId);
    expect(sent?.body).toEqual({ projectId, history: [], text: QUESTION });

    const saved = await conversation();
    expect(saved.sessionId).toBe(done.sessionId);
    expect(saved.messages.map(({ role, text, tools }) => ({ role, text, tools }))).toEqual([
      { role: "user", text: QUESTION, tools: [] },
      { role: "assistant", text: ANSWER_TEXT, tools: [{ ...RUNNING, status: "done" }] },
    ]);
    expect(saved.messages[1]?.id).toBe(done.messageId);
  });

  it("continues a conversation with its earlier words, and starts a new one without an ID", async () => {
    const { sessionId } = await conversation();
    const followUp = await ask({ sessionId, text: "And how do I fix it?" });
    expect(followUp.statusCode, followUp.body).toBe(200);
    expect(agent.calls[0]?.body.history).toEqual([
      { role: "user", text: QUESTION },
      { role: "assistant", text: ANSWER_TEXT },
    ]);
    expect((await conversation()).messages).toHaveLength(4);

    const fresh = await ask({ text: "Is api healthy?" });
    const done = ChatDone.parse(framesOf(fresh.body).at(-1)?.[1]);
    expect(done.sessionId).not.toBe(sessionId);
    expect(agent.calls[1]?.body.history).toEqual([]);
    // The drawer opens on the newest conversation.
    const newest = await conversation();
    expect(newest.sessionId).toBe(done.sessionId);
    expect(newest.messages).toHaveLength(2);
  });

  it("lets viewers ask, but keeps each person's conversations to themselves", async () => {
    const added = await call("POST", `/projects/${projectId}/members`, {
      login: "kofi-mensah",
      role: "viewer",
    });
    expect(added.statusCode, added.body).toBe(201);
    expect(await conversation(kofi)).toEqual({ sessionId: null, messages: [] });
    const { sessionId } = await conversation();
    const intruding = await ask({ sessionId, text: "What did they ask?" }, kofi);
    expect(intruding.statusCode).toBe(404);
    expect(agent.calls).toHaveLength(0);
    expect((await ask({ text: "Is web up?" }, kofi)).statusCode).toBe(200);
  });

  it("isn't for the agent itself: its credential can't ask", async () => {
    const response = await app.inject({
      method: "POST",
      url: `${API_BASE_PATH}/projects/${projectId}/agent/messages`,
      ...asAgent(ownerId),
      payload: { text: QUESTION },
    });
    expect(response.statusCode).toBe(403);
    expect(agent.calls).toHaveLength(0);
  });

  it("checks the question before asking", async () => {
    for (const payload of [
      { text: "" },
      { text: "x".repeat(4001) },
      { text: QUESTION, extra: true },
      { text: QUESTION, sessionId: "not-a-session" },
    ]) {
      expect((await ask(payload)).statusCode).toBe(400);
    }
    expect(agent.calls).toHaveLength(0);
  });

  it("passes on the agent's refusals before the answer starts, and saves nothing", async () => {
    const before = await conversation();
    agent.next = () => problemResponse(429, "rate_limited", "You've used today's AI budget.");
    const spent = await ask();
    expect(spent.statusCode).toBe(429);
    expect(Problem.parse(spent.json()).detail).toBe("You've used today's AI budget.");

    agent.next = () => problemResponse(401, "unauthenticated", "Send AGENT_SERVICE_TOKEN.");
    const broken = await ask();
    expect(broken.statusCode).toBe(503);
    expect(Problem.parse(broken.json()).code).toBe("upstream_unavailable");
    expect(await conversation()).toEqual(before);
  });

  it("ends as failed when the answer breaks off, keeping what it said, and skips lines that don't fit", async () => {
    agent.next = () =>
      ndjson([
        "{not json",
        JSON.stringify({ event: "mystery", data: {} }),
        { event: "text_delta", data: { text: "Half an answer" } },
      ]);
    const response = await ask();
    const frames = framesOf(response.body);
    expect(frames.map(([event]) => event)).toEqual(["text_delta", "done"]);
    expect(ChatDone.parse(frames[1]?.[1])).toMatchObject({
      outcome: "failed",
      detail: "Lift stopped answering. Try again.",
    });
    expect((await conversation()).messages.at(-1)?.text).toBe("Half an answer");
  });

  it("answers one question at a time per person", async () => {
    let release = () => {};
    agent.next = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            release = () => {
              controller.enqueue(new TextEncoder().encode(`${JSON.stringify(ANSWER.at(-1))}\n`));
              controller.close();
            };
          },
        }),
        { headers: { "content-type": "application/x-ndjson" } },
      );
    const first = ask();
    while (agent.calls.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await ask();
    expect(second.statusCode).toBe(409);
    expect(Problem.parse(second.json()).code).toBe("conflict");
    release();
    expect((await first).statusCode).toBe(200);
    expect((await ask()).statusCode).toBe(200);
  });

  it("stops the agent when the person stops the answer, and keeps what came", async () => {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    let agentSignal: AbortSignal | null | undefined;
    agent.next = (sent) => {
      agentSignal = sent.signal;
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                `${JSON.stringify({ event: "text_delta", data: { text: "Looking" } })}\n`,
              ),
            );
          },
        }),
        { headers: { "content-type": "application/x-ndjson" } },
      );
    };
    const stop = new AbortController();
    const response = await fetch(
      `http://127.0.0.1:${port}${API_BASE_PATH}/projects/${projectId}/agent/messages`,
      {
        method: "POST",
        headers: {
          cookie: `${SESSION_COOKIE}=${owner}`,
          "content-type": "application/json",
          accept: "text/event-stream",
        },
        body: JSON.stringify({ text: "Is it up?" }),
        signal: stop.signal,
      },
    );
    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
    let seen = "";
    while (!seen.includes("Looking")) seen += (await reader?.read())?.value ?? "";
    stop.abort();
    await reader?.cancel().catch(() => {});
    // The API notices the closed stream, stops the agent, and saves the half-answer as stopped.
    for (let i = 0; i < 100 && !agentSignal?.aborted; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(agentSignal?.aborted).toBe(true);
    let last = (await conversation()).messages.at(-1);
    for (let i = 0; i < 50 && last?.text !== "Looking"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      last = (await conversation()).messages.at(-1);
    }
    expect(last).toMatchObject({ role: "assistant", text: "Looking" });
  });
});
