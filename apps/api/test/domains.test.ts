import { randomBytes } from "node:crypto";
import { createTestDatabase, type TestDatabase } from "@lift/db/testing";
import {
  API_BASE_PATH,
  cursorPage,
  DeployJob,
  Deployment,
  DeploymentDetail,
  Domain,
  INTERNAL_BASE_PATH,
  INTERNAL_ROUTES,
  imageTagFor,
  LogSnapshot,
  MAX_CUSTOM_DOMAINS,
  Problem,
  ProjectDetail,
  REDIS_STREAMS,
  Service,
} from "@lift/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DnsResolver } from "../src/services/domains";
import { buildTestApp } from "./helpers/app";
import { fakeGithub } from "./helpers/github";
import { as, signIn } from "./helpers/session";

type TestApp = Awaited<ReturnType<typeof buildTestApp>>;

const WORKER_TOKEN = `test-worker-${randomBytes(16).toString("hex")}`;
const queuePrefix = `test-${randomBytes(4).toString("hex")}`;
const WORKER_IP = "203.0.113.10";
const DomainPage = cursorPage(Domain);

/** DNS as a test sets it: CNAMEs and A records by name; anything else has no record. */
const records = { cname: new Map<string, string[]>(), a: new Map<string, string[]>() };
const noRecord = () => Object.assign(new Error("queryA ENODATA"), { code: "ENODATA" });
const dns: DnsResolver = {
  resolveCname: async (hostname) => {
    const found = records.cname.get(hostname);
    if (!found) throw noRecord();
    return found;
  },
  resolve4: async (hostname) => {
    const found = records.a.get(hostname);
    if (!found) throw noRecord();
    return found;
  },
};

let database: TestDatabase;
let app: TestApp;
let other: TestApp;
let owner: string;
let kofi: string;
let projectId: string;

beforeAll(async () => {
  database = await createTestDatabase();
  app = await buildTestApp(
    database,
    { WORKER_TOKEN, APPS_DOMAIN: "apps.trylift.dev" },
    { githubFetch: fakeGithub().fetch, queuePrefix, dns },
  );
  owner = await signIn(app);
  other = await buildTestApp(
    database,
    { APPS_DOMAIN: "apps.trylift.dev" },
    { githubFetch: fakeGithub({ login: "kofi-mensah", id: 5151 }).fetch, queuePrefix, dns },
  );
  kofi = await signIn(other);
  projectId = ProjectDetail.parse((await call("POST", "/projects", { name: "Shop" })).json()).id;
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
  records.cname.clear();
  records.a.clear();
});

function call(method: "GET" | "POST" | "DELETE", url: string, payload?: object, session = owner) {
  return app.inject({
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

/** A deployment taken all the way to active, as the worker would. */
async function deployActive(service: Service): Promise<Deployment> {
  const response = await call("POST", `/services/${service.id}/deployments`, {});
  const deployment = Deployment.parse(response.json());
  await report(deployment.id, { status: "building" });
  await report(deployment.id, {
    status: "deploying",
    imageTag: imageTagFor(service.id, deployment.id),
  });
  await report(deployment.id, { status: "active", containerId: `c-${deployment.id.slice(-6)}` });
  return deployment;
}

const generatedOf = (service: Service) => new URL(service.url).hostname;
const add = (service: Service, hostname: string, session = owner) =>
  call("POST", `/services/${service.id}/domains`, { hostname }, session);
const verify = (domainId: string, session = owner) =>
  call("POST", `/domains/${domainId}/verify`, undefined, session);
const list = async (service: Service) =>
  DomainPage.parse((await call("GET", `/services/${service.id}/domains`)).json()).data;
const deploymentsOf = async (service: Service) =>
  cursorPage(Deployment).parse((await call("GET", `/services/${service.id}/deployments`)).json())
    .data;

describe("custom domains", () => {
  it("lists the generated domain, adds a custom one as pending, and lists it after", async () => {
    const service = await newService();
    const response = await add(service, "shop.example.com");
    expect(response.statusCode, response.body).toBe(201);
    expect(Domain.parse(response.json())).toMatchObject({
      hostname: "shop.example.com",
      kind: "custom",
      status: "pending",
      verifiedAt: null,
    });
    expect(
      (await list(service)).map(({ hostname, kind, status }) => [hostname, kind, status]),
    ).toEqual([
      [generatedOf(service), "generated", "active"],
      ["shop.example.com", "custom", "pending"],
    ]);
  });

  it("refuses Lift's own domain, reserved names, malformed names and duplicates", async () => {
    const service = await newService();
    for (const hostname of [
      "trylift.dev",
      "app.trylift.dev",
      "evil.apps.trylift.dev",
      "shop.localhost",
      "router.internal",
    ]) {
      const refused = await add(service, hostname);
      expect(refused.statusCode, hostname).toBe(400);
      expect(Problem.parse(refused.json()).fields?.hostname).toBeTruthy();
    }
    for (const hostname of ["Shop.Example.com", "203.0.113.10", "nodot", "-bad.example.com"]) {
      expect((await add(service, hostname)).statusCode, hostname).toBe(400);
    }
    expect((await add(service, "dup.example.com")).statusCode).toBe(201);
    const again = await add(await newService(), "dup.example.com");
    expect(again.statusCode).toBe(409);
    expect(Problem.parse(again.json()).detail).toContain("already in use");
  });

  it(`allows at most ${MAX_CUSTOM_DOMAINS} custom domains per service`, async () => {
    const service = await newService();
    for (let i = 0; i < MAX_CUSTOM_DOMAINS; i++) {
      expect((await add(service, `d${i}.example.com`)).statusCode).toBe(201);
    }
    expect((await add(service, "one-more.example.com")).statusCode).toBe(409);
  });

  it("won't verify until DNS points at the service, and says what DNS shows", async () => {
    const service = await newService();
    const domain = Domain.parse((await add(service, "www.example.com")).json());

    const missing = await verify(domain.id);
    expect(missing.statusCode).toBe(409);
    expect(Problem.parse(missing.json()).detail).toContain("DNS shows no record yet");
    expect(Problem.parse(missing.json()).detail).toContain(generatedOf(service));

    // Proxied through a CDN: the address is the CDN's, not Lift's.
    records.a.set("www.example.com", ["104.21.1.1"]);
    records.a.set(generatedOf(service), [WORKER_IP]);
    const proxied = await verify(domain.id);
    expect(proxied.statusCode).toBe(409);
    expect(Problem.parse(proxied.json()).detail).toContain("the address 104.21.1.1");
    expect(Problem.parse(proxied.json()).detail).toContain("not proxied");

    records.cname.set("www.example.com", ["somewhere-else.example.net"]);
    expect(Problem.parse((await verify(domain.id)).json()).detail).toContain(
      "a CNAME to somewhere-else.example.net",
    );
    expect((await list(service)).find((row) => row.id === domain.id)?.status).toBe("pending");
  });

  it("says DNS couldn't be asked when a lookup fails, rather than that there's no record", async () => {
    const service = await newService();
    const domain = Domain.parse((await add(service, "slow.example.com")).json());
    const resolveCname = dns.resolveCname;
    dns.resolveCname = async () => {
      throw Object.assign(new Error("queryCname ETIMEOUT"), { code: "ETIMEOUT" });
    };
    try {
      const response = await verify(domain.id);
      expect(response.statusCode).toBe(503);
      expect(Problem.parse(response.json()).detail).toContain("couldn't reach DNS");
    } finally {
      dns.resolveCname = resolveCname;
    }
    expect((await list(service)).find((row) => row.id === domain.id)?.status).toBe("pending");
  });

  it("goes live on a CNAME to the service: active, and the running image starts again with it", async () => {
    const service = await newService();
    const live = await deployActive(service);
    const domain = Domain.parse((await add(service, "shop.example.org")).json());
    records.cname.set("shop.example.org", [`${generatedOf(service)}.`]);

    const response = await verify(domain.id);
    expect(response.statusCode, response.body).toBe(200);
    const verified = Domain.parse(response.json());
    expect(verified.status).toBe("active");
    expect(verified.verifiedAt).not.toBeNull();

    // A new deployment of the same image, no build, answering on both hostnames.
    const [redeploy] = await deploymentsOf(service);
    expect(redeploy).toMatchObject({
      status: "deploying",
      trigger: "manual",
      imageTag: imageTagFor(service.id, live.id),
      commitSha: live.commitSha,
      rollbackOf: null,
    });
    if (!redeploy) throw new Error("no redeploy");
    expect(await app.queues.build.getJob(redeploy.id)).toBeUndefined();
    const job = DeployJob.parse((await app.queues.deploy.getJob(redeploy.id))?.data);
    expect(job.hostnames).toEqual([generatedOf(service), "shop.example.org"]);
    const detail = DeploymentDetail.parse(
      (await call("GET", `/deployments/${redeploy.id}`)).json(),
    );
    expect(detail.timeline.map((step) => step.message)).toEqual(["Adding shop.example.org."]);
    const log = LogSnapshot.parse((await call("GET", `/deployments/${redeploy.id}/logs`)).json());
    expect(log.data.map((entry) => entry.line)).toContainEqual(
      expect.stringContaining("No build runs."),
    );

    // Verifying again changes nothing.
    expect((await verify(domain.id)).statusCode).toBe(200);
    expect(await deploymentsOf(service)).toHaveLength(2);
  });

  it("also goes live when the domain has the service's address (a root domain can't CNAME)", async () => {
    const service = await newService();
    const domain = Domain.parse((await add(service, "example.net")).json());
    records.a.set("example.net", [WORKER_IP]);
    records.a.set(generatedOf(service), [WORKER_IP]);
    expect(Domain.parse((await verify(domain.id)).json()).status).toBe("active");
    // Nothing runs yet, so nothing restarts: the first deploy will answer on it.
    expect(await deploymentsOf(service)).toHaveLength(0);
  });

  it("doesn't restart over a deploy that's already on its way", async () => {
    const service = await newService();
    await deployActive(service);
    const building = Deployment.parse(
      (await call("POST", `/services/${service.id}/deployments`, {})).json(),
    );
    const domain = Domain.parse((await add(service, "busy.example.com")).json());
    records.cname.set("busy.example.com", [generatedOf(service)]);
    expect(Domain.parse((await verify(domain.id)).json()).status).toBe("active");
    const [newest] = await deploymentsOf(service);
    expect(newest?.id).toBe(building.id);
  });

  it("removes a custom domain and stops answering on it; the generated one stays", async () => {
    const service = await newService();
    await deployActive(service);
    const domain = Domain.parse((await add(service, "gone.example.com")).json());
    records.cname.set("gone.example.com", [generatedOf(service)]);
    await verify(domain.id);
    const [afterAdd] = await deploymentsOf(service);
    await report(afterAdd?.id ?? "", { status: "active", containerId: "c-added" });

    const removed = await call("DELETE", `/domains/${domain.id}`);
    expect(removed.statusCode).toBe(204);
    expect((await list(service)).map((row) => row.hostname)).toEqual([generatedOf(service)]);
    const [redeploy] = await deploymentsOf(service);
    const job = DeployJob.parse((await app.queues.deploy.getJob(redeploy?.id ?? ""))?.data);
    expect(job.hostnames).toEqual([generatedOf(service)]);

    const generated = (await list(service))[0];
    const kept = await call("DELETE", `/domains/${generated?.id}`);
    expect(kept.statusCode).toBe(409);
    expect(await list(service)).toHaveLength(1);
  });

  it("lets viewers see domains but not change them, and outsiders see nothing", async () => {
    const service = await newService();
    const domain = Domain.parse((await add(service, "team.example.com")).json());
    expect((await call("GET", `/services/${service.id}/domains`, undefined, kofi)).statusCode).toBe(
      404,
    );
    expect((await verify(domain.id, kofi)).statusCode).toBe(404);
    expect((await call("DELETE", `/domains/${domain.id}`, undefined, kofi)).statusCode).toBe(404);

    const joined = await call("POST", `/projects/${projectId}/members`, {
      login: "kofi-mensah",
      role: "viewer",
    });
    expect(joined.statusCode, joined.body).toBe(201);
    expect((await call("GET", `/services/${service.id}/domains`, undefined, kofi)).statusCode).toBe(
      200,
    );
    expect((await add(service, "viewer.example.com", kofi)).statusCode).toBe(403);
    expect((await verify(domain.id, kofi)).statusCode).toBe(403);
    expect((await call("DELETE", `/domains/${domain.id}`, undefined, kofi)).statusCode).toBe(403);
  });
});
