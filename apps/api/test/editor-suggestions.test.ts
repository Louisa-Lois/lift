import { randomBytes } from "node:crypto";
import { createTestDatabase, type TestDatabase } from "@lift/db/testing";
import {
  API_BASE_PATH,
  EditSuggestion,
  Problem,
  ProjectDetail,
  REDIS_STREAMS,
  Service,
  User,
} from "@lift/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, TEST_AGENT_TOKEN } from "./helpers/app";
import { fakeGithub } from "./helpers/github";
import { as, signIn } from "./helpers/session";

type TestApp = Awaited<ReturnType<typeof buildTestApp>>;

const queuePrefix = `test-${randomBytes(4).toString("hex")}`;
const BODY = {
  path: "app/page.tsx",
  instruction: "Make the heading say Hello from Lift",
  selection: "<h1>Hello world</h1>\n",
};
const SUGGESTION = { replacement: "<h1>Hello from Lift</h1>\n", summary: "Changed the heading." };

interface AgentCall {
  url: string;
  headers: Headers;
  body: unknown;
}

/** Answers like the agent service's POST /edits; `next` replaces one answer. */
const agent: { calls: AgentCall[]; next: null | (() => Response); fetch: typeof fetch } = {
  calls: [],
  next: null,
  fetch: (async (input, init) => {
    const request = new Request(input, init);
    agent.calls.push({ url: request.url, headers: request.headers, body: await request.json() });
    const next = agent.next;
    agent.next = null;
    return next ? next() : Response.json(SUGGESTION);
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
let serviceId: string;

beforeAll(async () => {
  database = await createTestDatabase();
  app = await buildTestApp(
    database,
    {},
    { githubFetch: fakeGithub().fetch, agentFetch: agent.fetch, queuePrefix },
  );
  owner = await signIn(app);
  ownerId = User.parse((await call("GET", "/me")).json()).id;
  other = await buildTestApp(
    database,
    {},
    { githubFetch: fakeGithub({ login: "kofi-mensah", id: 5151 }).fetch, queuePrefix },
  );
  kofi = await signIn(other);
  projectId = ProjectDetail.parse((await call("POST", "/projects", { name: "Edits" })).json()).id;
  serviceId = Service.parse(
    (
      await call("POST", `/projects/${projectId}/services`, {
        name: "web",
        repo: { owner: "lift-demo", name: "next-hello" },
        branch: "main",
      })
    ).json(),
  ).id;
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

const suggest = (payload: object = BODY, session = owner) =>
  call("POST", `/services/${serviceId}/editor/suggestions`, payload, session);

describe("POST /services/:id/editor/suggestions", () => {
  it("asks the assistant as the person, and gives back its suggestion", async () => {
    const response = await suggest();
    expect(response.statusCode, response.body).toBe(200);
    expect(EditSuggestion.parse(response.json())).toEqual(SUGGESTION);
    const [sent] = agent.calls;
    expect(sent?.url).toMatch(/\/edits$/);
    expect(sent?.headers.get("authorization")).toBe(`Bearer ${TEST_AGENT_TOKEN}`);
    expect(sent?.headers.get("x-lift-user")).toBe(ownerId);
    expect(sent?.body).toEqual({ ...BODY, before: "", after: "" });
  });

  it("is for editors: a viewer is refused and an outsider sees nothing, without asking", async () => {
    expect((await suggest(BODY, kofi)).statusCode).toBe(404);
    const added = await call("POST", `/projects/${projectId}/members`, {
      login: "kofi-mensah",
      role: "viewer",
    });
    expect(added.statusCode, added.body).toBe(201);
    expect((await suggest(BODY, kofi)).statusCode).toBe(403);
    expect(agent.calls).toHaveLength(0);
  });

  it("checks the request before asking", async () => {
    expect((await suggest({ ...BODY, instruction: "" })).statusCode).toBe(400);
    expect((await suggest({ ...BODY, selection: "x".repeat(20_001) })).statusCode).toBe(400);
    expect(agent.calls).toHaveLength(0);
  });

  it("passes on the assistant's own explanations", async () => {
    agent.next = () =>
      problemResponse(400, "validation_failed", "The selection holds something like a secret.");
    const refused = await suggest();
    expect(refused.statusCode).toBe(400);
    expect(Problem.parse(refused.json()).detail).toBe(
      "The selection holds something like a secret.",
    );

    agent.next = () => problemResponse(429, "rate_limited", "You've used today's AI budget.");
    expect((await suggest()).statusCode).toBe(429);

    agent.next = () => problemResponse(401, "unauthenticated", "Send AGENT_SERVICE_TOKEN.");
    const broken = await suggest();
    expect(broken.statusCode).toBe(503);
    expect(Problem.parse(broken.json()).code).toBe("upstream_unavailable");
  });
});
