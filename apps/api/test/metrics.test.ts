import { randomBytes } from "node:crypto";
import { schema } from "@lift/db";
import { createTestDatabase, type TestDatabase } from "@lift/db/testing";
import {
  API_BASE_PATH,
  INTERNAL_BASE_PATH,
  INTERNAL_ROUTES,
  type MetricSample,
  newId,
  ProjectDetail,
  ProjectUsage,
  REDIS_STREAMS,
  Service,
  ServiceMetrics,
  User,
} from "@lift/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pruneSamples } from "../src/services/metrics";
import { buildTestApp } from "./helpers/app";
import { fakeGithub } from "./helpers/github";
import { as, signIn } from "./helpers/session";

// BE-13: the worker's samples go in through the internal route; the Metrics tab reads them per
// minute, and the usage page turns them into vCPU-hours, GB-hours and an illustrative cost.

type TestApp = Awaited<ReturnType<typeof buildTestApp>>;

const WORKER_TOKEN = `test-worker-${randomBytes(16).toString("hex")}`;
const queuePrefix = `test-${randomBytes(4).toString("hex")}`;
let database: TestDatabase;
let app: TestApp;
let session: string;
let projectId: string;
let web: Service;
let api: Service;
/** Signed in as someone else: Efua, who becomes a viewer, and Kofi, who's in no project. */
const others: TestApp[] = [];
let viewer: string;
let stranger: string;

const call = (url: string, credentials: object = as(session)) =>
  app.inject({ method: "GET", url: `${API_BASE_PATH}${url}`, ...credentials });

const report = (samples: MetricSample[], token: string | null = WORKER_TOKEN) =>
  app.inject({
    method: "POST",
    url: `${INTERNAL_BASE_PATH}${INTERNAL_ROUTES.metrics.path()}`,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    payload: { samples },
  });

const sample = (serviceId: string, at: Date, values: Partial<MetricSample> = {}): MetricSample => ({
  serviceId,
  ts: at.toISOString(),
  cpuPct: 10,
  memMb: 100,
  netRxKb: 1,
  netTxKb: 2,
  ...values,
});

/** The minute the tests started in: fixed, so a minute that ticks over mid-test changes nothing. */
const THIS_MINUTE = Math.floor(Date.now() / 60_000) * 60_000;
/** The start of the minute `minutesAgo` minutes before that one, plus `seconds`. */
const minute = (minutesAgo: number, seconds = 0) =>
  new Date(THIS_MINUTE - minutesAgo * 60_000 + seconds * 1000);

async function newService(name: string): Promise<Service> {
  const response = await app.inject({
    method: "POST",
    url: `${API_BASE_PATH}/projects/${projectId}/services`,
    ...as(session),
    payload: { name, repo: { owner: "lift-demo", name: "next-hello" }, branch: "main" },
  });
  expect(response.statusCode, response.body).toBe(201);
  return Service.parse(response.json());
}

beforeAll(async () => {
  database = await createTestDatabase();
  app = await buildTestApp(
    database,
    { WORKER_TOKEN },
    { githubFetch: fakeGithub().fetch, queuePrefix },
  );
  session = await signIn(app);
  const project = await app.inject({
    method: "POST",
    url: `${API_BASE_PATH}/projects`,
    ...as(session),
    payload: { name: "Metrics shop" },
  });
  projectId = ProjectDetail.parse(project.json()).id;
  web = await newService("web");
  api = await newService("api");
  for (const [login, id] of [
    ["efua-mensah", 7171],
    ["kofi-mensah", 5151],
  ] as const) {
    const other = await buildTestApp(
      database,
      {},
      { githubFetch: fakeGithub({ login, id }).fetch, queuePrefix },
    );
    others.push(other);
    const signedIn = await signIn(other);
    if (login === "efua-mensah") {
      const me = User.parse((await call("/me", as(signedIn))).json());
      await app.db
        .insert(schema.projectMembers)
        .values({ projectId, userId: me.id, role: "viewer" });
      viewer = signedIn;
    } else {
      stranger = signedIn;
    }
  }
}, 60_000);

afterAll(async () => {
  for (const other of others) await other.close();
  if (app) {
    for (const queue of Object.values(app.queues)) await queue.obliterate({ force: true });
    await app.redis.del(REDIS_STREAMS.projectEvents.key(projectId));
    await app.close();
  }
  await database?.drop();
});

describe("the worker's samples", () => {
  it("are stored for services that exist, and the rest are dropped", async () => {
    const deleted = await newService("gone");
    await app.db
      .update(schema.services)
      .set({ deletedAt: new Date() })
      .where(eq(schema.services.id, deleted.id));
    const response = await report([
      sample(web.id, minute(30, 5)),
      sample(newId("svc"), minute(30, 5)),
      sample(deleted.id, minute(30, 5)),
    ]);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({ accepted: 1 });
  });

  it("need the worker's token", async () => {
    expect((await report([sample(web.id, minute(1))], null)).statusCode).toBe(401);
    expect((await report([sample(web.id, minute(1))], "not-the-token")).statusCode).toBe(401);
  });

  it("must be well-formed", async () => {
    const response = await report([sample(web.id, minute(1), { cpuPct: -1 })]);
    expect(response.statusCode).toBe(400);
  });
});

describe("GET /services/:id/metrics", () => {
  it("averages CPU and memory per minute, sums network, oldest first", async () => {
    await report([
      ...[0, 15, 30, 45].map((seconds, index) =>
        sample(api.id, minute(10, seconds), {
          cpuPct: 10 * (index + 1),
          memMb: 200 + index * 10,
          netRxKb: 1.5,
          netTxKb: 0.5,
        }),
      ),
      sample(api.id, minute(5, 10), { cpuPct: 80, memMb: 300, netRxKb: 4, netTxKb: 4 }),
    ]);
    const response = await call(`/services/${api.id}/metrics?window=1h`);
    expect(response.statusCode, response.body).toBe(200);
    const body = ServiceMetrics.parse(response.json());
    expect(body.serviceId).toBe(api.id);
    expect(body.window).toBe("1h");
    expect(body.points).toEqual([
      { ts: minute(10).toISOString(), cpuPct: 25, memMb: 215, netRxKb: 6, netTxKb: 2 },
      { ts: minute(5).toISOString(), cpuPct: 80, memMb: 300, netRxKb: 4, netTxKb: 4 },
    ]);
  });

  it("keeps to the window, an hour by default", async () => {
    await report([sample(api.id, minute(3 * 60, 20), { cpuPct: 55 })]);
    const hour = ServiceMetrics.parse(
      await call(`/services/${api.id}/metrics`).then((r) => r.json()),
    );
    expect(hour.window).toBe("1h");
    expect(hour.points.some((point) => point.cpuPct === 55)).toBe(false);
    const sixHours = ServiceMetrics.parse(
      (await call(`/services/${api.id}/metrics?window=6h`)).json(),
    );
    expect(sixHours.points[0]).toMatchObject({ ts: minute(3 * 60).toISOString(), cpuPct: 55 });
    expect((await call(`/services/${api.id}/metrics?window=2d`)).statusCode).toBe(400);
  });

  it("is empty for a service that hasn't run", async () => {
    const quiet = await newService("quiet");
    const body = ServiceMetrics.parse((await call(`/services/${quiet.id}/metrics`)).json());
    expect(body.points).toEqual([]);
  });

  it("is open to a viewer, and 404 for anyone outside the project", async () => {
    expect((await call(`/services/${api.id}/metrics`, as(viewer))).statusCode).toBe(200);
    expect((await call(`/services/${api.id}/metrics`, as(stranger))).statusCode).toBe(404);
  });
});

describe("GET /projects/:id/usage", () => {
  it("counts the 15-second slots each service ran, times what it's given", async () => {
    const quiet = await newService("usage-quiet");
    const busy = await newService("usage-busy");
    await app.db
      .update(schema.services)
      .set({ cpu: 1, memoryMb: 2048 })
      .where(eq(schema.services.id, busy.id));
    // 240 slots is an hour. The second container of a deploy reports in the same slots: once.
    const start = minute(6 * 60).getTime();
    const samples: MetricSample[] = [];
    for (let slot = 0; slot < 240; slot += 1) {
      samples.push(sample(busy.id, new Date(start + slot * 15_000 + 1_000)));
      if (slot < 10) samples.push(sample(busy.id, new Date(start + slot * 15_000 + 9_000)));
    }
    for (let from = 0; from < samples.length; from += 1_000) {
      expect((await report(samples.slice(from, from + 1_000))).statusCode).toBe(200);
    }
    const response = await call(`/projects/${projectId}/usage`);
    expect(response.statusCode, response.body).toBe(200);
    const usage = ProjectUsage.parse(response.json());
    const busyUsage = usage.services.find((service) => service.serviceId === busy.id);
    // 1 vCPU and 2 GB for an hour: $0.02 + 2 × $0.01.
    expect(busyUsage).toEqual({
      serviceId: busy.id,
      serviceName: "usage-busy",
      vcpuHours: 1,
      gbHours: 2,
      estimatedCostUsd: 0.04,
    });
    expect(usage.services.find((service) => service.serviceId === quiet.id)).toMatchObject({
      vcpuHours: 0,
      gbHours: 0,
      estimatedCostUsd: 0,
    });
    expect(usage.pricing).toEqual({ vcpuHourUsd: 0.02, gbHourUsd: 0.01, illustrative: true });
    const total = usage.services.reduce((sum, service) => sum + service.estimatedCostUsd, 0);
    expect(usage.total.estimatedCostUsd).toBeCloseTo(total, 4);
    expect(Date.parse(usage.to) - Date.parse(usage.from)).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("keeps to from and to, and refuses a range that ends before it starts", async () => {
    const from = minute(60 * 24 * 2).toISOString();
    const to = minute(60 * 24).toISOString();
    const usage = ProjectUsage.parse(
      (await call(`/projects/${projectId}/usage?from=${from}&to=${to}`)).json(),
    );
    expect(usage.from).toBe(from);
    expect(usage.total.vcpuHours).toBe(0);
    const backwards = await call(`/projects/${projectId}/usage?from=${to}&to=${from}`);
    expect(backwards.statusCode).toBe(400);
  });

  it("is open to a viewer, and 404 for anyone outside the project", async () => {
    expect((await call(`/projects/${projectId}/usage`, as(viewer))).statusCode).toBe(200);
    expect((await call(`/projects/${projectId}/usage`, as(stranger))).statusCode).toBe(404);
  });
});

describe("keeping samples 7 days", () => {
  it("deletes what's older", async () => {
    const old = await newService("old");
    await report([sample(old.id, new Date(Date.now() - 8 * 24 * 60 * 60 * 1000))]);
    await report([sample(old.id, minute(2))]);
    await pruneSamples(app.db, new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    const rows = await app.db
      .select()
      .from(schema.metricSamples)
      .where(eq(schema.metricSamples.serviceId, old.id));
    expect(rows).toHaveLength(1);
  });
});
