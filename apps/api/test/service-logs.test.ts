import { randomBytes } from "node:crypto";
import { createTestDatabase, type TestDatabase } from "@lift/db/testing";
import {
  API_BASE_PATH,
  LogLine,
  LogSnapshot,
  ProjectDetail,
  REDIS_STREAMS,
  SESSION_COOKIE,
  Service,
} from "@lift/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp } from "./helpers/app";
import { fakeGithub } from "./helpers/github";
import { as, signIn } from "./helpers/session";
import { openStream } from "./helpers/sse";

type TestApp = Awaited<ReturnType<typeof buildTestApp>>;

const HEARTBEAT_MS = 300;
const queuePrefix = `test-${randomBytes(4).toString("hex")}`;
const logKey = REDIS_STREAMS.serviceLogs.key;

let database: TestDatabase;
let app: TestApp;
let other: TestApp;
let owner: string;
let kofi: string;
let projectId: string;
let base: string;
const serviceIds: string[] = [];

beforeAll(async () => {
  database = await createTestDatabase();
  app = await buildTestApp(
    database,
    {},
    { githubFetch: fakeGithub().fetch, queuePrefix, sseHeartbeatMs: HEARTBEAT_MS },
  );
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  owner = await signIn(app);
  // Kofi signs in once, through an app that answers GitHub as him; he isn't a member yet.
  other = await buildTestApp(
    database,
    {},
    { githubFetch: fakeGithub({ login: "kofi-mensah", id: 5151 }).fetch, queuePrefix },
  );
  kofi = await signIn(other);
  projectId = ProjectDetail.parse((await call("POST", "/projects", { name: "Shop" })).json()).id;
}, 60_000);

afterAll(async () => {
  if (app) {
    for (const queue of Object.values(app.queues)) await queue.obliterate({ force: true });
    for (const id of serviceIds) await app.redis.del(logKey(id));
    await app.redis.del(REDIS_STREAMS.projectEvents.key(projectId));
    await app.close();
  }
  await other?.close();
  await database?.drop();
});

function call(method: "GET" | "POST", url: string, payload?: object, session = owner) {
  return app.inject({
    method,
    url: `${API_BASE_PATH}${url}`,
    ...as(session),
    ...(payload ? { payload } : {}),
  });
}

let serviceCount = 0;
async function newService(): Promise<string> {
  serviceCount += 1;
  const response = await call("POST", `/projects/${projectId}/services`, {
    name: `web${serviceCount}`,
    repo: { owner: "lift-demo", name: "next-hello" },
    branch: "main",
  });
  const service = Service.parse(response.json());
  serviceIds.push(service.id);
  return service.id;
}

/** What the worker writes for a running app: `runtime` lines with Docker's time and the deployment. */
async function print(serviceId: string, lines: (string | [string, string])[]): Promise<string[]> {
  const ids: string[] = [];
  for (const item of lines) {
    const [ts, line] = typeof item === "string" ? [new Date().toISOString(), item] : item;
    const id = await app.redis.xadd(
      logKey(serviceId),
      "*",
      "ts",
      ts,
      "stream",
      "runtime",
      "line",
      line,
      "deployment",
      "dep_test",
    );
    ids.push(id ?? "");
  }
  return ids;
}

async function snapshot(serviceId: string, query = "") {
  const response = await call("GET", `/services/${serviceId}/logs${query}`);
  expect(response.statusCode, response.body).toBe(200);
  return LogSnapshot.parse(response.json()).data;
}

const stream = (serviceId: string, headers: Record<string, string> = {}, session = owner) =>
  openStream(`${base}${API_BASE_PATH}/services/${serviceId}/logs/stream`, {
    cookie: `${SESSION_COOKIE}=${session}`,
    ...headers,
  });

describe("a service's runtime logs (BE-12)", () => {
  it("are the newest lines, oldest first, as runtime lines", async () => {
    const serviceId = await newService();
    await print(serviceId, ["one", "two", "three", "four", "five"]);
    const lines = await snapshot(serviceId, "?limit=3");
    expect(lines.map((line) => line.line)).toEqual(["three", "four", "five"]);
    expect(lines.every((line) => line.stream === "runtime")).toBe(true);
    expect(lines[0]?.id).toMatch(/^\d+-\d+$/);
  });

  it("are empty for an app that hasn't printed anything", async () => {
    expect(await snapshot(await newService())).toEqual([]);
  });

  it("can be searched without regard to case, newest matches first kept", async () => {
    const serviceId = await newService();
    await print(serviceId, [
      "GET /health 200 2ms",
      "Error: connect ECONNREFUSED",
      "POST /notes 201 9ms",
      "an error was logged",
    ]);
    const all = await snapshot(serviceId, "?q=ERROR");
    expect(all.map((line) => line.line)).toEqual([
      "Error: connect ECONNREFUSED",
      "an error was logged",
    ]);
    const newest = await snapshot(serviceId, "?q=error&limit=1");
    expect(newest.map((line) => line.line)).toEqual(["an error was logged"]);
  });

  it("finds a match more than a page back", async () => {
    const serviceId = await newService();
    const pipeline = app.redis.pipeline();
    const ts = new Date().toISOString();
    for (let n = 0; n < 2_500; n += 1) {
      const text = n === 10 ? "the needle" : `request ${n}`;
      pipeline.xadd(logKey(serviceId), "*", "ts", ts, "stream", "runtime", "line", text);
    }
    await pipeline.exec();
    expect((await snapshot(serviceId, "?q=needle")).map((line) => line.line)).toEqual([
      "the needle",
    ]);
  });

  it("can start at a time", async () => {
    const serviceId = await newService();
    await print(serviceId, [
      ["2026-12-01T10:00:00.000Z", "before"],
      ["2026-12-01T10:00:05.000Z", "at"],
      ["2026-12-01T10:00:06.000Z", "after"],
    ]);
    const lines = await snapshot(serviceId, "?since=2026-12-01T10:00:05.000Z");
    expect(lines.map((line) => line.line)).toEqual(["at", "after"]);
  });

  it("refuses a search that isn't one", async () => {
    const serviceId = await newService();
    expect((await call("GET", `/services/${serviceId}/logs?limit=0`)).statusCode).toBe(400);
    expect((await call("GET", `/services/${serviceId}/logs?q=${"x".repeat(201)}`)).statusCode).toBe(
      400,
    );
  });

  it("follow new lines live, starting from now", async () => {
    const serviceId = await newService();
    await print(serviceId, ["printed before anyone looked"]);
    const live = await stream(serviceId);
    try {
      expect(live.response.headers.get("content-type")).toContain("text/event-stream");
      expect((await live.next()).comment).toBe("connected");
      const [id] = await print(serviceId, ["GET / 200 in 4ms"]);
      const frame = await live.nextEvent();
      expect(frame).toMatchObject({ id, event: "log" });
      expect(LogLine.parse(JSON.parse(frame.data ?? ""))).toMatchObject({
        stream: "runtime",
        line: "GET / 200 in 4ms",
      });
    } finally {
      live.close();
    }
  });

  it("resume after the last line a client has", async () => {
    const serviceId = await newService();
    const ids = await print(serviceId, ["one", "two", "three"]);
    const live = await stream(serviceId, { "last-event-id": ids[0] ?? "" });
    try {
      expect((await live.nextEvent()).id).toBe(ids[1]);
      expect((await live.nextEvent()).id).toBe(ids[2]);
    } finally {
      live.close();
    }
  });

  it("are hidden from anyone outside the project, and shown to its viewers", async () => {
    const serviceId = await newService();
    await print(serviceId, ["hello"]);
    const outside = await call("GET", `/services/${serviceId}/logs`, undefined, kofi);
    expect(outside.statusCode).toBe(404);
    const refused = await stream(serviceId, {}, kofi);
    expect(refused.response.status).toBe(404);
    refused.close();

    const added = await call("POST", `/projects/${projectId}/members`, {
      login: "kofi-mensah",
      role: "viewer",
    });
    expect(added.statusCode, added.body).toBe(201);
    const seen = await call("GET", `/services/${serviceId}/logs`, undefined, kofi);
    expect(seen.statusCode).toBe(200);
    expect(LogSnapshot.parse(seen.json()).data.map((line) => line.line)).toEqual(["hello"]);
  });
});
