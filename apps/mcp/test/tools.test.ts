import type { Problem } from "@lift/shared";
import {
  database,
  deploymentDetails,
  deployments,
  diagnosis,
  fixtureIds,
  onboardingPlan,
  page,
  project,
  projectListItem,
  services,
} from "@lift/shared/fixtures";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { createLiftMcpServer } from "../src/server";
import { TOOL_NAMES } from "../src/tools";

const APP = "https://lift.test";
const TOKEN = "lift_pat_test-token";
const ids = fixtureIds;

interface Call {
  method: string;
  path: string;
  search: string;
  auth: string | null;
  body: unknown;
}
type Answer = { status: number; body?: unknown };
type Route = unknown | ((call: Call) => Answer);

/** A stand-in for the Lift API: answers by "METHOD /path" and records every request. */
function fakeApi(routes: Record<string, Route>) {
  const calls: Call[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const call: Call = {
      method: init?.method ?? "GET",
      path: url.pathname.replace(/^\/api\/v1/, ""),
      search: url.search,
      auth: new Headers(init?.headers).get("authorization"),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const route = routes[`${call.method} ${call.path}`];
    const answer: Answer =
      route === undefined
        ? { status: 404, body: problem(404, "not_found", `No ${call.path} here.`) }
        : typeof route === "function"
          ? (route as (call: Call) => Answer)(call)
          : isAnswer(route)
            ? route
            : { status: 200, body: route };
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
      headers: {
        "content-type": answer.status >= 400 ? "application/problem+json" : "application/json",
      },
    });
  };
  return { fetch, calls };
}

/** `{ status: 202, body }` sets the status; any other object is a 200 body. */
function isAnswer(route: unknown): route is Answer {
  return (
    typeof route === "object" &&
    route !== null &&
    typeof (route as { status?: unknown }).status === "number" &&
    "body" in route
  );
}

function problem(status: number, code: Problem["code"], detail: string): Problem {
  return { type: "about:blank", title: "Problem", status, detail, code };
}

const open: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (open.length > 0) await open.pop()?.();
});

/** Connects an MCP client to a Lift MCP server that talks to `api`. The clock moves on each sleep. */
async function connect(api: ReturnType<typeof fakeApi>, options: { token?: string | null } = {}) {
  let now = 0;
  const server = createLiftMcpServer({
    config: {
      appUrl: APP,
      apiUrl: `${APP}/api/v1`,
      token: options.token === null ? undefined : (options.token ?? TOKEN),
    },
    fetch: api.fetch,
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "lift-test", version: "0.0.0" });
  await client.connect(clientTransport);
  open.push(async () => {
    await client.close();
    await server.close();
  });
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as Array<{ type: string; text: string }>;
  const text = content.map((part) => part.text).join("\n");
  return { isError: result.isError === true, text };
}

async function json(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await call(client, name, args);
  expect(result.isError, result.text).toBe(false);
  return JSON.parse(result.text);
}

describe("the tool list", () => {
  it("offers the eight tools from PRD 03, each described for an agent", async () => {
    const client = await connect(fakeApi({}));
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([...TOOL_NAMES].sort());
    expect(TOOL_NAMES).toHaveLength(8);
    for (const tool of tools) expect(tool.description?.length).toBeGreaterThan(40);
  });

  it("marks the tools that only read, and the ones that replace what's running", async () => {
    const client = await connect(fakeApi({}));
    const { tools } = await client.listTools();
    const hints = Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations]));
    for (const name of ["list_projects", "get_deployment_status", "get_logs"]) {
      expect(hints[name]?.readOnlyHint).toBe(true);
    }
    for (const name of ["rollback", "set_env"]) expect(hints[name]?.destructiveHint).toBe(true);
  });
});

describe("list_projects", () => {
  it("lists the projects with the person's token, and links each to the dashboard", async () => {
    const api = fakeApi({ "GET /projects": page([projectListItem]) });
    const client = await connect(api);
    const result = await json(client, "list_projects");
    expect(api.calls[0]?.auth).toBe(`Bearer ${TOKEN}`);
    expect(result.projects[0]).toMatchObject({
      id: ids.project,
      name: projectListItem.name,
      dashboardUrl: `${APP}/p/${ids.project}`,
    });
    expect(result.projects[0].services.map((s: { id: string }) => s.id)).toEqual(
      projectListItem.services.map((s) => s.id),
    );
  });
});

describe("create_project_from_repo", () => {
  const plans = () =>
    fakeApi({
      "POST /agent/plans": onboardingPlan,
      [`GET /agent/plans/${onboardingPlan.id}`]: onboardingPlan,
      [`POST /agent/plans/${onboardingPlan.id}/apply`]: { project, serviceId: ids.services.api },
    });

  it("plans first and applies nothing without confirm", async () => {
    const api = plans();
    const client = await connect(api);
    const result = await json(client, "create_project_from_repo", {
      repo: "https://github.com/lift-demo/express-postgres.git",
    });
    expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /agent/plans"]);
    expect(api.calls[0]?.body).toEqual({ owner: "lift-demo", repo: "express-postgres" });
    expect(result.planId).toBe(onboardingPlan.id);
    expect(result.services[0]).toMatchObject({ name: "api", port: 3000 });
    expect(result.needsValues).toEqual(["STRIPE_SECRET_KEY"]);
    expect(result.next).toContain("confirm");
  });

  it("applies the plan when confirmed, with the values the plan asked for", async () => {
    const api = plans();
    const client = await connect(api);
    const result = await json(client, "create_project_from_repo", {
      repo: "lift-demo/express-postgres",
      confirm: true,
      planId: onboardingPlan.id,
      values: { STRIPE_SECRET_KEY: "sk_test_123" },
    });
    const apply = api.calls.find((c) => c.path.endsWith("/apply"));
    expect(apply?.body).toEqual({
      databases: ["notes-db"],
      values: [{ service: "api", key: "STRIPE_SECRET_KEY", value: "sk_test_123" }],
    });
    expect(result).toMatchObject({
      projectId: ids.project,
      serviceId: ids.services.api,
      url: services.api.url,
    });
    expect(result.dashboardUrl).toContain(`${APP}/p/${ids.project}/deployments/`);
    expect(JSON.stringify(result)).not.toContain("sk_test_123");
  });

  it("refuses to apply while a required value is missing, and names it", async () => {
    const api = plans();
    const client = await connect(api);
    const result = await call(client, "create_project_from_repo", {
      repo: "lift-demo/express-postgres",
      confirm: true,
      planId: onboardingPlan.id,
    });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("STRIPE_SECRET_KEY");
    expect(api.calls.some((c) => c.path.endsWith("/apply"))).toBe(false);
  });

  it("needs the planId to confirm, so nothing is applied that wasn't shown", async () => {
    const api = plans();
    const client = await connect(api);
    const result = await call(client, "create_project_from_repo", {
      repo: "lift-demo/express-postgres",
      confirm: true,
    });
    expect(result.isError).toBe(true);
    expect(api.calls).toHaveLength(0);
  });

  it("rejects something that isn't a GitHub repo", async () => {
    const api = plans();
    const client = await connect(api);
    const result = await call(client, "create_project_from_repo", { repo: "not a repo" });
    expect(result.isError).toBe(true);
    expect(api.calls).toHaveLength(0);
  });
});

describe("deploy and rollback", () => {
  it("deploys a service and says where to follow it", async () => {
    const queued = deployments.web[0];
    const api = fakeApi({
      [`POST /services/${ids.services.web}/deployments`]: { status: 202, body: queued },
    });
    const client = await connect(api);
    const result = await json(client, "deploy", { serviceId: ids.services.web });
    expect(api.calls[0]?.body).toEqual({});
    expect(result).toMatchObject({ deploymentId: queued?.id, status: "queued" });
    expect(result.dashboardUrl).toBe(`${APP}/p/${ids.project}/deployments/${queued?.id}`);
  });

  it("rolls back to an earlier deployment", async () => {
    const rollback = deployments.api[0];
    const api = fakeApi({
      [`POST /deployments/${ids.deployments.apiActive}/rollback`]: { status: 202, body: rollback },
    });
    const client = await connect(api);
    const result = await json(client, "rollback", { deploymentId: ids.deployments.apiActive });
    expect(result).toMatchObject({ deploymentId: rollback?.id, rollbackOf: rollback?.rollbackOf });
  });
});

describe("get_deployment_status", () => {
  it("waits until the deployment finishes, then gives the live URL", async () => {
    const building = deploymentDetails[ids.deployments.webBuilding];
    let reads = 0;
    const api = fakeApi({
      [`GET /deployments/${ids.deployments.webBuilding}`]: () => {
        reads += 1;
        return { status: 200, body: reads < 3 ? building : { ...building, status: "active" } };
      },
      [`GET /services/${ids.services.web}`]: services.web,
    });
    const client = await connect(api);
    const result = await json(client, "get_deployment_status", {
      deploymentId: ids.deployments.webBuilding,
      waitSeconds: 30,
    });
    expect(reads).toBe(3);
    expect(result).toMatchObject({ status: "active", finished: true, url: services.web.url });
  });

  it("answers at once without waitSeconds", async () => {
    let reads = 0;
    const api = fakeApi({
      [`GET /deployments/${ids.deployments.webBuilding}`]: () => {
        reads += 1;
        return { status: 200, body: deploymentDetails[ids.deployments.webBuilding] };
      },
    });
    const client = await connect(api);
    const result = await json(client, "get_deployment_status", {
      deploymentId: ids.deployments.webBuilding,
    });
    expect(reads).toBe(1);
    expect(result).toMatchObject({ status: "building", finished: false });
  });

  it("stops waiting at the limit and says it's still going", async () => {
    let reads = 0;
    const api = fakeApi({
      [`GET /deployments/${ids.deployments.webBuilding}`]: () => {
        reads += 1;
        return { status: 200, body: deploymentDetails[ids.deployments.webBuilding] };
      },
    });
    const client = await connect(api);
    const result = await json(client, "get_deployment_status", {
      deploymentId: ids.deployments.webBuilding,
      waitSeconds: 9,
    });
    expect(reads).toBeGreaterThan(1);
    expect(reads).toBeLessThan(6);
    expect(result.finished).toBe(false);
  });

  it("adds the assistant's diagnosis to a failed deployment", async () => {
    const api = fakeApi({
      [`GET /deployments/${ids.deployments.webFailed}`]:
        deploymentDetails[ids.deployments.webFailed],
      [`GET /deployments/${ids.deployments.webFailed}/diagnosis`]: diagnosis,
    });
    const client = await connect(api);
    const result = await json(client, "get_deployment_status", {
      deploymentId: ids.deployments.webFailed,
    });
    expect(result.status).toBe("failed");
    expect(result.diagnosis).toMatchObject({
      category: diagnosis.category,
      summary: diagnosis.summary,
    });
  });
});

describe("get_logs", () => {
  it("returns the newest lines, oldest first, and says they're data", async () => {
    const api = fakeApi({
      [`GET /deployments/${ids.deployments.webFailed}/logs`]: {
        data: [
          { id: "1-0", ts: "2026-11-16T10:00:00.000Z", stream: "build", line: "npm ci" },
          { id: "2-0", ts: "2026-11-16T10:00:01.000Z", stream: "build", line: "Error: boom" },
        ],
      },
    });
    const client = await connect(api);
    const result = await json(client, "get_logs", {
      deploymentId: ids.deployments.webFailed,
      tail: 50,
    });
    expect(api.calls[0]?.search).toBe("?tail=50");
    expect(result.lines).toEqual(["[build] npm ci", "[build] Error: boom"]);
    expect(result.note).toMatch(/data/i);
  });

  it("reads what a running app printed, with times, searched, and links its Logs tab", async () => {
    const api = fakeApi({
      [`GET /services/${ids.services.web}/logs`]: {
        data: [
          {
            id: "1-0",
            ts: "2026-12-01T10:00:00.000Z",
            stream: "runtime",
            line: "GET / 500 in 9ms",
          },
          {
            id: "2-0",
            ts: "2026-12-01T10:00:01.000Z",
            stream: "runtime",
            line: "Error: ECONNREFUSED",
          },
        ],
      },
      [`GET /services/${ids.services.web}`]: services.web,
    });
    const client = await connect(api);
    const result = await json(client, "get_logs", {
      serviceId: ids.services.web,
      search: "error",
      tail: 20,
    });
    const logs = api.calls.find((call) => call.path.endsWith("/logs"));
    expect(Object.fromEntries(new URLSearchParams(logs?.search))).toEqual({
      q: "error",
      limit: "20",
    });
    expect(result.lines).toEqual([
      "2026-12-01T10:00:00.000Z GET / 500 in 9ms",
      "2026-12-01T10:00:01.000Z Error: ECONNREFUSED",
    ]);
    expect(result.dashboardUrl).toBe(
      `${APP}/p/${services.web.projectId}?service=${ids.services.web}&tab=logs`,
    );
    expect(result.note).toMatch(/data/i);
  });

  it("takes one of a deployment or a service, and searches services only", async () => {
    const api = fakeApi({});
    const client = await connect(api);
    for (const args of [
      {},
      { deploymentId: ids.deployments.webFailed, serviceId: ids.services.web },
    ]) {
      const result = await call(client, "get_logs", args);
      expect(result.isError).toBe(true);
      expect(result.text).toMatch(/deploymentId.*serviceId/);
    }
    const searched = await call(client, "get_logs", {
      deploymentId: ids.deployments.webFailed,
      search: "boom",
    });
    expect(searched.isError).toBe(true);
    expect(searched.text).toMatch(/serviceId only/);
    expect(api.calls).toHaveLength(0);
  });
});

describe("set_env", () => {
  it("sets and removes variables, and never repeats a value", async () => {
    const api = fakeApi({
      [`PUT /services/${ids.services.api}/variables`]: { variables: [], requiresRedeploy: true },
    });
    const client = await connect(api);
    const result = await call(client, "set_env", {
      serviceId: ids.services.api,
      variables: { STRIPE_SECRET_KEY: "sk_live_very_secret", OLD_FLAG: null },
    });
    expect(result.isError).toBe(false);
    expect(api.calls[0]?.body).toEqual({
      variables: { STRIPE_SECRET_KEY: "sk_live_very_secret", OLD_FLAG: null },
    });
    expect(result.text).not.toContain("sk_live_very_secret");
    const parsed = JSON.parse(result.text);
    expect(parsed).toMatchObject({ set: ["STRIPE_SECRET_KEY"], removed: ["OLD_FLAG"] });
    expect(parsed.next).toContain("deploy");
  });
});

describe("add_database", () => {
  it("adds Postgres to a project", async () => {
    const api = fakeApi({
      [`POST /projects/${ids.project}/databases`]: { status: 202, body: database },
    });
    const client = await connect(api);
    const result = await json(client, "add_database", { projectId: ids.project });
    expect(api.calls[0]?.body).toEqual({ type: "postgres" });
    expect(result).toMatchObject({ databaseId: ids.database, envVar: "DATABASE_URL" });
  });
});

describe("when something goes wrong", () => {
  it("passes on the API's explanation as a tool error", async () => {
    const api = fakeApi({
      "GET /deployments/dep_missing": {
        status: 404,
        body: problem(404, "not_found", "No deployment dep_missing."),
      },
    });
    const client = await connect(api);
    const result = await call(client, "get_deployment_status", { deploymentId: "dep_missing" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("No deployment dep_missing.");
  });

  it("explains a token without enough scope", async () => {
    const api = fakeApi({
      [`PUT /services/${ids.services.api}/variables`]: {
        status: 403,
        body: problem(403, "forbidden", "This token's scope is read; this needs admin."),
      },
    });
    const client = await connect(api);
    const result = await call(client, "set_env", {
      serviceId: ids.services.api,
      variables: { A: "1" },
    });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("this needs admin");
  });

  it("says how to sign in when there's no token, without calling the API", async () => {
    const api = fakeApi({ "GET /projects": page([projectListItem]) });
    const client = await connect(api, { token: null });
    const result = await call(client, "list_projects");
    expect(result.isError).toBe(true);
    expect(result.text).toContain("LIFT_TOKEN");
    expect(result.text).toContain("lift login");
    expect(result.text).toContain(`${APP}/account/tokens`);
    expect(api.calls).toHaveLength(0);
  });
});
