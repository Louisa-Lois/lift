import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  deployments,
  diagnosis as fixtureDiagnosis,
  onboardingPlan,
  project,
  services,
} from "@lift/shared/fixtures";
import { describe, expect, it } from "vitest";
import { followChain, liftApi, PLACEHOLDER_VALUE } from "../lib/lift";
import { deployBrokenCase, expectationFor, options, type RepoCase, summarizeBroken } from "../run";

const sha = "d".repeat(40);
const base = "http://lift.test/api/v1";
const webService = services.web;
const template = deployments.web[0];
if (!webService || !template) throw new Error("Fixtures are incomplete");
const serviceId = webService.id;
const projectId = project.id;
const planId = onboardingPlan.id;
const firstId = template.id;

function deployment(index: number, status: string, createdByActionId: string | null = null) {
  const id = `${firstId.slice(0, 4)}${String(index).repeat(24)}`;
  return {
    ...template,
    id,
    status,
    createdByActionId,
    createdAt: `2026-12-02T10:0${index}:00.000Z`,
  };
}

function diagnosisFor(deploymentId: string, status: string, attempt: number, category: string) {
  return { ...fixtureDiagnosis, deploymentId, status, attempt, category, actions: [] };
}

type Handler = (url: URL, init?: RequestInit) => unknown;

/** A fake API whose deployment list advances one step each time it is read. */
function fakeApi(steps: unknown[][], diagnoses: Record<string, unknown>, extra = {}) {
  const calls: { key: string; body?: unknown }[] = [];
  let reads = 0;
  const routes: Record<string, Handler> = {
    [`GET /services/${serviceId}/deployments`]: () => {
      const step = steps[Math.min(reads, steps.length - 1)];
      reads += 1;
      return { data: step, nextCursor: null };
    },
    ...extra,
  };
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const key = `${init?.method ?? "GET"} ${url.pathname.replace("/api/v1", "")}`;
    calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const diagnosis = key.match(/^GET \/deployments\/(.+)\/diagnosis$/);
    if (diagnosis?.[1]) {
      const found = diagnoses[diagnosis[1]];
      return found
        ? Response.json(found)
        : Response.json(
            { type: "about:blank", title: "Not found", status: 404, code: "not_found" },
            { status: 404 },
          );
    }
    const route = routes[key];
    if (!route) throw new Error(`Unexpected request ${key}`);
    const body = route(url, init);
    return body === undefined ? new Response(null, { status: 204 }) : Response.json(body);
  }) as typeof fetch;
  return { api: liftApi({ baseUrl: base, token: "lift_pat_test", fetch: fetcher }), calls };
}

const clock = () => {
  let now = 0;
  return {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms || 1000;
    },
  };
};

describe("options", () => {
  it("parses the deployment flags", () => {
    expect(options(["--broken-only", "--keep", "--timeout-minutes", "5"])).toMatchObject({
      healthy: false,
      broken: true,
      keep: true,
      timeoutMinutes: 5,
    });
  });

  it("rejects both only-flags together", () => {
    expect(() => options(["--broken-only", "--healthy-only"])).toThrow("exclude each other");
  });
});

describe("followChain", () => {
  it("counts the fixes in a chain that ends live", async () => {
    const d1 = deployment(1, "failed");
    const d2 = deployment(2, "active", "act_aaaaaaaaaaaaaaaaaaaaaaaa");
    const { api } = fakeApi([[d1], [d1, d2]], {
      [d1.id]: diagnosisFor(d1.id, "fixed", 1, "wrong_port"),
    });
    const chain = await followChain(api, serviceId, { clock: clock(), pollMs: 1 });
    expect(chain).toMatchObject({ outcome: "active", attempts: 1 });
    expect(chain.diagnoses.map((d) => d.category)).toEqual(["wrong_port"]);
  });

  it("stops when autofix only proposes", async () => {
    const d1 = deployment(1, "failed");
    const { api } = fakeApi([[d1]], { [d1.id]: diagnosisFor(d1.id, "proposed", 1, "code_error") });
    const chain = await followChain(api, serviceId, { clock: clock() });
    expect(chain).toMatchObject({ outcome: "failed", attempts: 0 });
  });

  it("gives up on a failure with no diagnosis after the grace period", async () => {
    const d1 = deployment(1, "failed");
    const { api } = fakeApi([[d1]], {});
    const chain = await followChain(api, serviceId, {
      clock: clock(),
      pollMs: 1000,
      diagnosisGraceMs: 5000,
    });
    expect(chain.outcome).toBe("failed");
  });

  it("times out while a deployment is still building", async () => {
    const { api } = fakeApi([[deployment(1, "building")]], {});
    const chain = await followChain(api, serviceId, { clock: clock(), timeoutMs: 3000 });
    expect(chain.outcome).toBe("timeout");
  });

  it("ignores deployments before `from`", async () => {
    const d1 = deployment(1, "canceled");
    const d2 = deployment(2, "active");
    const { api } = fakeApi([[d1, d2]], {});
    const chain = await followChain(api, serviceId, { clock: clock(), from: d2.id });
    expect(chain).toMatchObject({ outcome: "active", attempts: 0 });
    expect(chain.deployments.map((d) => d.id)).toEqual([d2.id]);
  });
});

function brokenCase(overrides: Partial<RepoCase["golden"]> = {}, breakage = {}) {
  return {
    id: "broken-fixture",
    repo: "owner/repo",
    ref: sha,
    stack: "node-http",
    golden: { services: [], databases: [], requiredVariables: [], ...overrides },
    breakage: {
      branch: "main",
      category: "wrong_port",
      description: "Binds to 8080.",
      demo: true,
      ...breakage,
    },
  };
}

function planRoutes(planVariables: unknown[] = []) {
  const planned = {
    ...onboardingPlan,
    repo: { ...onboardingPlan.repo, commitSha: sha },
    variables: planVariables,
  };
  const applied = {
    project: {
      ...project,
      services: [
        { ...webService, latestDeployment: { ...deployment(1, "queued"), commitSha: sha } },
      ],
    },
    serviceId,
  };
  return {
    "POST /agent/plans": () => planned,
    [`POST /agent/plans/${planId}/apply`]: () => applied,
    [`DELETE /projects/${projectId}`]: () => undefined,
  };
}

describe("deployBrokenCase", () => {
  it("passes a config failure fixed within three attempts, with the port override", async () => {
    const d1 = deployment(1, "failed");
    const d2 = deployment(2, "active", "act_aaaaaaaaaaaaaaaaaaaaaaaa");
    const { api, calls } = fakeApi(
      [[d1], [d1, d2]],
      { [d1.id]: diagnosisFor(d1.id, "fixed", 1, "wrong_port") },
      planRoutes(),
    );
    const result = await deployBrokenCase(brokenCase({}, { deployWith: { port: 3000 } }), api, {
      pollMs: 1,
    });
    expect(result).toMatchObject({
      status: "passed",
      expectation: "fix",
      attempts: 1,
      categoryCorrect: true,
    });
    const apply = calls.find((call) => call.key.endsWith("/apply"));
    expect(apply?.body).toMatchObject({ service: { port: 3000 } });
    expect(calls.map((call) => call.key)).toContain(`DELETE /projects/${projectId}`);
  });

  it("fails a config failure that autofix could not fix", async () => {
    const d1 = deployment(1, "failed");
    const { api } = fakeApi(
      [[d1]],
      { [d1.id]: diagnosisFor(d1.id, "needs_human", 1, "unknown") },
      planRoutes(),
    );
    const result = await deployBrokenCase(brokenCase(), api, { pollMs: 1 });
    expect(result).toMatchObject({ status: "failed", categoryCorrect: false, outcome: "failed" });
  });

  it("hands off a code problem that is classified right, proposed or left to a person", async () => {
    for (const status of ["proposed", "needs_human"] as const) {
      const d1 = deployment(1, "failed");
      const { api } = fakeApi(
        [[d1]],
        { [d1.id]: diagnosisFor(d1.id, status, 1, "code_error") },
        planRoutes(),
      );
      const result = await deployBrokenCase(brokenCase({}, { category: "code_error" }), api);
      expect(result).toMatchObject({ status: "passed", expectation: "hand_off" });
    }
  });

  it("fails a code problem in the wrong category", async () => {
    const d1 = deployment(1, "failed");
    const { api } = fakeApi(
      [[d1]],
      { [d1.id]: diagnosisFor(d1.id, "needs_human", 1, "unknown") },
      planRoutes(),
    );
    const result = await deployBrokenCase(brokenCase({}, { category: "lockfile_mismatch" }), api);
    expect(result).toMatchObject({ status: "failed", expectation: "hand_off" });
  });

  it("passes a command failure only when the fix is proposed, deployed with the repo's script", async () => {
    const d1 = deployment(1, "failed");
    const routes = (status: "proposed" | "needs_human") =>
      fakeApi(
        [[d1]],
        { [d1.id]: diagnosisFor(d1.id, status, 1, "wrong_start_command") },
        planRoutes(),
      );
    const testCase = brokenCase(
      {},
      { category: "wrong_start_command", deployWith: { startCommand: null } },
    );
    const proposed = routes("proposed");
    expect(await deployBrokenCase(testCase, proposed.api)).toMatchObject({
      status: "passed",
      expectation: "propose",
    });
    const apply = proposed.calls.find((call) => call.key.endsWith("/apply"));
    expect(apply?.body).toMatchObject({ service: { startCommand: null } });
    expect((await deployBrokenCase(testCase, routes("needs_human").api)).status).toBe("failed");
  });

  it("deletes omitted variables, redeploys, and follows the redeploy", async () => {
    const canceled = deployment(1, "canceled");
    const redeploy = deployment(2, "failed");
    const fixed = deployment(3, "active", "act_aaaaaaaaaaaaaaaaaaaaaaaa");
    const { api, calls } = fakeApi(
      [
        [canceled, redeploy],
        [canceled, redeploy, fixed],
      ],
      { [redeploy.id]: diagnosisFor(redeploy.id, "fixed", 1, "missing_env_var") },
      {
        ...planRoutes([
          {
            service: onboardingPlan.services[0]?.name,
            key: "API_KEY",
            source: "user",
            required: true,
            description: "A key",
          },
        ]),
        [`POST /deployments/${canceled.id}/cancel`]: () => canceled,
        [`PUT /services/${serviceId}/variables`]: () => ({ variables: [], requiresRedeploy: true }),
        [`POST /services/${serviceId}/deployments`]: () => redeploy,
      },
    );
    const result = await deployBrokenCase(
      brokenCase({}, { category: "missing_env_var", deployWith: { omitVariables: ["GREETING"] } }),
      api,
      { pollMs: 1 },
    );
    const keys = calls.map((call) => call.key);
    expect(keys).toContain(`POST /deployments/${canceled.id}/cancel`);
    expect(calls.find((c) => c.key.startsWith("PUT"))?.body).toEqual({
      variables: { GREETING: null },
    });
    const apply = calls.find((call) => call.key.endsWith("/apply"));
    expect(apply?.body).toMatchObject({
      values: [{ key: "API_KEY", value: PLACEHOLDER_VALUE }],
    });
    expect(result).toMatchObject({ status: "passed", attempts: 1 });
  });

  it("records an API problem as an error", async () => {
    const { api } = fakeApi(
      [[]],
      {},
      {
        "POST /agent/plans": () => {
          throw new Error("network down");
        },
      },
    );
    const result = await deployBrokenCase(brokenCase(), api);
    expect(result).toMatchObject({ status: "error", error: { detail: "network down" } });
  });
});

describe("expectationFor", () => {
  it("follows what Lift lets autofix apply, unless the case says otherwise", () => {
    expect(expectationFor({ category: "wrong_port" })).toBe("fix");
    expect(expectationFor({ category: "wrong_build_command" })).toBe("propose");
    expect(expectationFor({ category: "missing_dependency" })).toBe("hand_off");
    expect(expectationFor({ category: "out_of_memory", expect: "propose" })).toBe("propose");
  });

  it("expects every demo case in repos.json to be fixed", () => {
    const cases = JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../repos.json"), "utf8"),
    ) as RepoCase[];
    const demo = cases.filter((c) => c.breakage?.demo);
    expect(demo).toHaveLength(3);
    for (const c of demo) if (c.breakage) expect(expectationFor(c.breakage)).toBe("fix");
  });
});

describe("summarizeBroken", () => {
  it("reports autofix success, median fixes and the demo cases", () => {
    const row = {
      repo: "o/r",
      ref: sha,
      branch: "main",
      expectedCategory: "wrong_port",
      outcome: "active" as const,
      firstCategory: "wrong_port",
      categoryCorrect: true,
      diagnoses: [],
      seconds: 1,
    };
    const summary = summarizeBroken([
      { ...row, id: "a", demo: true, expectation: "fix", status: "passed", attempts: 1 },
      { ...row, id: "b", demo: true, expectation: "fix", status: "passed", attempts: 3 },
      { ...row, id: "c", demo: true, expectation: "fix", status: "failed", attempts: 3 },
      { ...row, id: "d", demo: false, expectation: "propose", status: "passed", attempts: 0 },
    ]);
    expect(summary).toMatchObject({
      brokenCases: 4,
      brokenPassed: 3,
      autofixSuccess: 2 / 3,
      medianAttempts: 1,
      demoFixed: 2,
      demoCases: 3,
    });
  });
});
