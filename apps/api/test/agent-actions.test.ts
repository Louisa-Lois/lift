import { randomBytes } from "node:crypto";
import { schema } from "@lift/db";
import { createTestDatabase, type TestDatabase } from "@lift/db/testing";
import {
  type AgentChatLine,
  AgentConversation,
  API_BASE_PATH,
  ChatAction,
  type ChatActionArgs,
  cursorPage,
  Database,
  DeployJob,
  Deployment,
  INTERNAL_BASE_PATH,
  INTERNAL_ROUTES,
  imageTagFor,
  Problem,
  ProjectDetail,
  REDIS_STREAMS,
  Service,
  User,
} from "@lift/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp } from "./helpers/app";
import { fakeGithub } from "./helpers/github";
import { as, asAgent, signIn } from "./helpers/session";

type TestApp = Awaited<ReturnType<typeof buildTestApp>>;

const WORKER_TOKEN = `test-worker-${randomBytes(16).toString("hex")}`;
const queuePrefix = `test-${randomBytes(4).toString("hex")}`;

const ndjson = (lines: AgentChatLine[]) =>
  new Response(lines.map((line) => `${JSON.stringify(line)}\n`).join(""), {
    headers: { "content-type": "application/x-ndjson" },
  });

/** The agent's answer for the next question: a sentence, then one proposal. */
const agent: { next: ChatActionArgs | null; fetch: typeof fetch } = {
  next: null,
  fetch: (async (input, init) => {
    await new Request(input, init).text();
    const args = agent.next;
    agent.next = null;
    return ndjson([
      { event: "text_delta", data: { text: "I can do that once you approve it." } },
      ...(args
        ? [
            {
              event: "proposal" as const,
              data: { args, summary: `Proposed ${args.tool}`, diff: "port: 3000 → 8080" },
            },
          ]
        : []),
      { event: "end", data: { outcome: "answered" } },
    ]);
  }) as typeof fetch,
};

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
    { WORKER_TOKEN },
    { githubFetch: fakeGithub().fetch, agentFetch: agent.fetch, queuePrefix },
  );
  owner = await signIn(app);
  ownerId = User.parse((await call("GET", "/me")).json()).id;
  other = await buildTestApp(
    database,
    {},
    {
      githubFetch: fakeGithub({ login: "kofi-mensah", id: 5151 }).fetch,
      agentFetch: agent.fetch,
      queuePrefix,
    },
  );
  kofi = await signIn(other);
  projectId = ProjectDetail.parse((await call("POST", "/projects", { name: "Actions" })).json()).id;
  const added = await call("POST", `/projects/${projectId}/members`, {
    login: "kofi-mensah",
    role: "viewer",
  });
  expect(added.statusCode, added.body).toBe(201);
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
  agent.next = null;
});

function call(method: "GET" | "POST" | "PATCH", url: string, payload?: object, session = owner) {
  return (session === kofi ? other : app).inject({
    method,
    url: `${API_BASE_PATH}${url}`,
    ...as(session),
    ...(payload ? { payload } : {}),
  });
}

const report = (deploymentId: string, body: object) =>
  app.inject({
    method: "POST",
    url: `${INTERNAL_BASE_PATH}${INTERNAL_ROUTES.deploymentStatus.path(deploymentId)}`,
    headers: { authorization: `Bearer ${WORKER_TOKEN}` },
    payload: { at: new Date().toISOString(), ...body },
  });

let count = 0;
async function newService(): Promise<Service> {
  count += 1;
  const response = await call("POST", `/projects/${projectId}/services`, {
    name: `web${count}`,
    repo: { owner: "lift-demo", name: "next-hello" },
    branch: "main",
  });
  expect(response.statusCode, response.body).toBe(201);
  return Service.parse(response.json());
}

async function deployActive(service: Service): Promise<Deployment> {
  const deployment = Deployment.parse(
    (await call("POST", `/services/${service.id}/deployments`, {})).json(),
  );
  await report(deployment.id, { status: "building" });
  await report(deployment.id, {
    status: "deploying",
    imageTag: imageTagFor(service.id, deployment.id),
  });
  await report(deployment.id, { status: "active", containerId: `c-${deployment.id.slice(-6)}` });
  return deployment;
}

/** Asks a question whose answer proposes `args`; returns the card the stream sent. */
async function propose(args: ChatActionArgs, session = owner): Promise<ChatAction> {
  agent.next = args;
  const response = await call(
    "POST",
    `/projects/${projectId}/agent/messages`,
    { text: "Fix it" },
    session,
  );
  expect(response.statusCode, response.body).toBe(200);
  const frame = response.body
    .split("\n\n")
    .find((part) => part.includes("event: approval_required"));
  const data = /^data: (.*)$/m.exec(frame ?? "")?.[1];
  return ChatAction.parse(JSON.parse(data ?? "null"));
}

const decide = (actionId: string, decision: "approve" | "reject", session = owner) =>
  call("POST", `/agent/actions/${actionId}/${decision}`, undefined, session);
const deploymentsOf = async (service: Service) =>
  cursorPage(Deployment).parse((await call("GET", `/services/${service.id}/deployments`)).json())
    .data;
const opsJobs = async (op: string) =>
  (await app.queues.ops.getJobs(["waiting", "prioritized", "delayed", "active"]))
    .filter((job) => job.name === op)
    .map((job) => job.data);

describe("Ask Lift's proposals", () => {
  it("become a card saved with the answer, and nothing runs until someone approves", async () => {
    const service = await newService();
    await deployActive(service);
    const card = await propose({ tool: "restart", serviceId: service.id });
    expect(card).toMatchObject({
      tool: "restart",
      summary: "Proposed restart",
      diff: "port: 3000 → 8080",
      status: "proposed",
      deploymentId: null,
    });
    expect(new Date(card.expiresAt).getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(await opsJobs("restart")).toEqual([]);

    const saved = AgentConversation.parse(
      (await call("GET", `/projects/${projectId}/agent/messages`)).json(),
    );
    expect(saved.messages.at(-1)?.actions).toEqual([card]);
  });

  it("runs an approved restart as the approver", async () => {
    const service = await newService();
    await deployActive(service);
    const card = await propose({ tool: "restart", serviceId: service.id });
    const response = await decide(card.actionId, "approve");
    expect(response.statusCode, response.body).toBe(200);
    expect(ChatAction.parse(response.json())).toMatchObject({
      status: "completed",
      detail: `Restarting ${service.name}.`,
    });
    expect((await opsJobs("restart")).some((job) => job.serviceId === service.id)).toBe(true);
    const [row] = await app.db
      .select()
      .from(schema.agentActions)
      .where(eq(schema.agentActions.id, card.actionId));
    expect(row).toMatchObject({ status: "completed", decidedByUserId: ownerId });
  });

  it("runs an approved rollback: the old image, no build", async () => {
    const service = await newService();
    const first = await deployActive(service);
    await deployActive(service);
    const card = await propose({ tool: "rollback", deploymentId: first.id });
    const done = ChatAction.parse((await decide(card.actionId, "approve")).json());
    expect(done.status).toBe("completed");
    const job = DeployJob.parse((await app.queues.deploy.getJob(done.deploymentId ?? ""))?.data);
    expect(job.imageTag).toBe(imageTagFor(service.id, first.id));
    const [newest] = await deploymentsOf(service);
    expect(newest).toMatchObject({
      id: done.deploymentId,
      trigger: "rollback",
      rollbackOf: first.id,
    });
  });

  it("runs an approved redeploy: a build of the branch head, marked as the assistant's", async () => {
    const service = await newService();
    const card = await propose({ tool: "redeploy", serviceId: service.id });
    const done = ChatAction.parse((await decide(card.actionId, "approve")).json());
    expect(done.status).toBe("completed");
    expect(await app.queues.build.getJob(done.deploymentId ?? "")).toBeDefined();
    const [newest] = await deploymentsOf(service);
    expect(newest).toMatchObject({
      id: done.deploymentId,
      trigger: "agent",
      createdByActionId: card.actionId,
      createdByUserId: ownerId,
    });
  });

  it("runs an approved settings change, then redeploys with it", async () => {
    const service = await newService();
    const card = await propose({
      tool: "update_settings",
      serviceId: service.id,
      settings: { port: 8080 },
    });
    const done = ChatAction.parse((await decide(card.actionId, "approve")).json());
    expect(done).toMatchObject({ status: "completed" });
    expect(done.detail).toMatch(/^Settings changed\. Deploying [0-9a-f]{7}\.$/);
    expect(Service.parse((await call("GET", `/services/${service.id}`)).json()).port).toBe(8080);
    expect(await app.queues.build.getJob(done.deploymentId ?? "")).toBeDefined();
  });

  it("adds an approved Postgres database", async () => {
    const card = await propose({ tool: "add_database", type: "postgres", name: "orders" });
    const done = ChatAction.parse((await decide(card.actionId, "approve")).json());
    expect(done).toMatchObject({ status: "completed", detail: "Adding orders." });
    const databases = cursorPage(Database).parse(
      (await call("GET", `/projects/${projectId}/databases`)).json(),
    ).data;
    const orders = databases.find((row) => row.name === "orders");
    expect(orders?.type).toBe("postgres");
    expect((await opsJobs("provision_db")).some((job) => job.databaseId === orders?.id)).toBe(true);
  });

  it("runs nothing when rejected", async () => {
    const service = await newService();
    const card = await propose({ tool: "redeploy", serviceId: service.id });
    const rejected = ChatAction.parse((await decide(card.actionId, "reject")).json());
    expect(rejected).toMatchObject({ status: "rejected", deploymentId: null });
    expect(await deploymentsOf(service)).toEqual([]);
  });

  it("is decided once, and not after its 10 minutes", async () => {
    const service = await newService();
    await deployActive(service);
    const card = await propose({ tool: "restart", serviceId: service.id });
    expect((await decide(card.actionId, "approve")).statusCode).toBe(200);
    const again = await decide(card.actionId, "approve");
    expect(again.statusCode).toBe(409);
    expect(Problem.parse(again.json()).detail).toContain("already completed");

    const late = await propose({ tool: "restart", serviceId: service.id });
    await app.db
      .update(schema.agentActions)
      .set({ createdAt: new Date(Date.now() - 11 * 60_000) })
      .where(eq(schema.agentActions.id, late.actionId));
    const expired = await decide(late.actionId, "approve");
    expect(expired.statusCode).toBe(409);
    expect(Problem.parse(expired.json()).detail).toContain("expired");
    const saved = AgentConversation.parse(
      (await call("GET", `/projects/${projectId}/agent/messages`)).json(),
    );
    expect(saved.messages.at(-1)?.actions[0]?.status).toBe("expired");
  });

  it("says why when an approved action can't run", async () => {
    const service = await newService();
    const card = await propose({ tool: "restart", serviceId: service.id });
    const failed = ChatAction.parse((await decide(card.actionId, "approve")).json());
    expect(failed).toMatchObject({ status: "failed" });
    expect(failed.detail).toContain("nothing running to restart");
  });

  it("is only for the asker, who must be an editor; never the agent", async () => {
    const service = await newService();
    // Kofi, a viewer, may ask; Lift may propose; but he can't approve it.
    const kofis = await propose({ tool: "redeploy", serviceId: service.id }, kofi);
    expect((await decide(kofis.actionId, "approve", kofi)).statusCode).toBe(403);
    // Nobody else can decide someone's proposal: it's in their private conversation.
    expect((await decide(kofis.actionId, "approve", owner)).statusCode).toBe(404);
    const mine = await propose({ tool: "redeploy", serviceId: service.id });
    expect((await decide(mine.actionId, "reject", kofi)).statusCode).toBe(404);
    const byAgent = await app.inject({
      method: "POST",
      url: `${API_BASE_PATH}/agent/actions/${mine.actionId}/approve`,
      ...asAgent(ownerId),
    });
    expect(byAgent.statusCode).toBe(403);
    expect(await deploymentsOf(service)).toEqual([]);
  });
});
