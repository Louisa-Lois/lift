import { randomBytes } from "node:crypto";
import { REDIS_STREAMS } from "@lift/shared";
import { Redis } from "ioredis";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import type { DockerLogLine } from "../src/docker";
import { createLogger } from "../src/logger";
import { createRuntimeLogShipper, FIRST_ATTACH_TAIL } from "../src/runtime-logs";
import { fakeDocker } from "./helpers/fake-docker";

// The local stack's Redis (pnpm stack:up), or CI's through REDIS_URL.
const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379");
const log = createLogger("silent");
const keys: string[] = [];
const shippers: { stop(): Promise<void> }[] = [];

afterEach(async () => {
  while (shippers.length > 0) await shippers.pop()?.stop();
});

afterAll(async () => {
  if (keys.length > 0) await redis.del(...keys);
  redis.disconnect();
});

function newService(): string {
  const id = `svc_${randomBytes(12).toString("hex")}`;
  keys.push(REDIS_STREAMS.serviceLogs.key(id));
  return id;
}

/** A running app container as the deploy job labels it. */
function appContainer(id: string, serviceId: string, env: string[] = []) {
  return {
    id,
    name: `lift-app-${id}`,
    labels: { "lift.service": serviceId, "lift.deployment": `dep_${id}`, "lift.project": "prj_x" },
    env,
  };
}

const line = (second: number, text: string): DockerLogLine => ({
  ts: `2026-12-01T10:00:${String(second).padStart(2, "0")}.000Z`,
  stream: "stdout",
  line: text,
});

async function entries(serviceId: string) {
  const raw = await redis.xrange(REDIS_STREAMS.serviceLogs.key(serviceId), "-", "+");
  return raw.map(([, fields]) => {
    const record: Record<string, string> = {};
    for (let i = 0; i < fields.length; i += 2)
      record[fields[i] as string] = fields[i + 1] as string;
    return record;
  });
}

/** Waits until `check` passes, for up to 2 s. */
async function eventually(check: () => Promise<void>) {
  const deadline = Date.now() + 2_000;
  for (;;) {
    try {
      await check();
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}

function ship(docker: ReturnType<typeof fakeDocker>["docker"]) {
  const shipper = createRuntimeLogShipper({ docker, redis, log, intervalMs: 60_000 });
  shippers.push(shipper);
  return shipper;
}

describe("the runtime log shipper", () => {
  it("ships what each running app prints to its service's stream, as runtime lines", async () => {
    const serviceId = newService();
    const fake = fakeDocker({
      existing: [appContainer("c1", serviceId)],
      followed: { c1: [line(1, "Listening on 3000"), line(2, "GET / 200 in 4ms")] },
    });
    const shipper = ship(fake.docker);
    await shipper.sync();
    await eventually(async () => {
      expect(await entries(serviceId)).toEqual([
        {
          ts: "2026-12-01T10:00:01.000Z",
          stream: "runtime",
          line: "Listening on 3000",
          deployment: "dep_c1",
        },
        {
          ts: "2026-12-01T10:00:02.000Z",
          stream: "runtime",
          line: "GET / 200 in 4ms",
          deployment: "dep_c1",
        },
      ]);
    });
    // A container Lift hasn't shipped before starts from its last lines, not its whole history.
    expect(fake.calls).toContain(`follow:c1:${JSON.stringify({ tail: FIRST_ATTACH_TAIL })}`);
  });

  it("hides the app's own variable values, as the deploy log does", async () => {
    const serviceId = newService();
    const fake = fakeDocker({
      existing: [
        appContainer("c1", serviceId, [
          "DATABASE_URL=postgres://app:s3cret-pass@db:5432/app",
          "PORT=3000",
          "PATH=/usr/local/bin:/usr/bin",
        ]),
      ],
      followed: {
        c1: [
          line(1, "connecting to postgres://app:s3cret-pass@db:5432/app"),
          line(2, "PATH is /usr/local/bin:/usr/bin"),
        ],
      },
    });
    await ship(fake.docker).sync();
    await eventually(async () => {
      expect((await entries(serviceId)).map((entry) => entry.line)).toEqual([
        "connecting to ***",
        "PATH is /usr/local/bin:/usr/bin",
      ]);
    });
  });

  it("picks up after a restart from the last line it shipped, so nothing shows twice", async () => {
    const serviceId = newService();
    const first = fakeDocker({
      existing: [appContainer("c1", serviceId)],
      followed: { c1: [line(1, "one"), line(2, "two")] },
    });
    const before = ship(first.docker);
    await before.sync();
    await eventually(async () => expect(await entries(serviceId)).toHaveLength(2));
    await before.stop();

    const again = fakeDocker({
      existing: [appContainer("c1", serviceId)],
      followed: { c1: [line(3, "three")] },
    });
    await ship(again.docker).sync();
    await eventually(async () => {
      expect((await entries(serviceId)).map((entry) => entry.line)).toEqual([
        "one",
        "two",
        "three",
      ]);
    });
    const since = Date.parse("2026-12-01T10:00:02.000Z") + 1;
    expect(again.calls).toContain(`follow:c1:${JSON.stringify({ sinceMs: since })}`);
  });

  it("resumes each container from its own last line, so a new one's start-up isn't skipped", async () => {
    const serviceId = newService();
    // The old container printed at 10:00:09, after the new one started at 10:00:05.
    await redis.xadd(
      REDIS_STREAMS.serviceLogs.key(serviceId),
      "*",
      "ts",
      "2026-12-01T10:00:09.000Z",
      "stream",
      "runtime",
      "line",
      "old, still serving",
      "deployment",
      "dep_old",
    );
    const fake = fakeDocker({
      existing: [appContainer("new", serviceId)],
      followed: { new: [line(5, "new: listening")] },
    });
    await ship(fake.docker).sync();
    await eventually(async () => {
      expect((await entries(serviceId)).map((entry) => entry.line)).toEqual([
        "old, still serving",
        "new: listening",
      ]);
    });
    expect(fake.calls).toContain(`follow:new:${JSON.stringify({ tail: FIRST_ATTACH_TAIL })}`);
  });

  it("stops following a container once it's gone, and follows the one that replaced it", async () => {
    const serviceId = newService();
    const fake = fakeDocker({
      existing: [appContainer("old", serviceId)],
      followed: { old: [line(1, "old")], new: [line(5, "new")] },
    });
    const shipper = ship(fake.docker);
    await shipper.sync();
    expect(shipper.following()).toEqual(["old"]);
    await eventually(async () => expect(await entries(serviceId)).toHaveLength(1));

    // A redeploy: the new container starts, the old one is removed.
    fake.containers.set("new", { ...appContainer("new", serviceId), removed: false });
    await fake.docker.removeContainer("old");
    await shipper.sync();
    expect(shipper.following()).toEqual(["new"]);
    await eventually(async () => expect(fake.aborted).toContain("old"));
    await eventually(async () => {
      expect((await entries(serviceId)).map((entry) => entry.line)).toEqual(["old", "new"]);
    });
  });

  it("leaves stopped containers and other containers alone", async () => {
    const serviceId = newService();
    const fake = fakeDocker({
      existing: [
        { ...appContainer("stopped", serviceId), state: "exited" },
        { id: "probe", name: "lift-probe", labels: { "com.docker.compose.service": "probe" } },
      ],
    });
    const shipper = ship(fake.docker);
    await shipper.sync();
    expect(shipper.following()).toEqual([]);
    expect(fake.calls.filter((call) => call.startsWith("follow:"))).toEqual([]);
  });

  it("keeps going when Docker can't list containers", async () => {
    const fake = fakeDocker();
    fake.docker.listContainers = async () => {
      throw new Error("Docker is restarting");
    };
    await expect(ship(fake.docker).sync()).resolves.toBeUndefined();
  });
});
