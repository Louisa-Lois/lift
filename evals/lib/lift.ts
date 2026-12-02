import {
  AgentAction,
  AnyProjectEvent,
  type ApplyPlanBody,
  createLiftClient,
  cursorPage,
  type Deployment,
  type Diagnosis,
  LiftApiError,
  type OnboardingPlan,
} from "@lift/shared";

/**
 * Helpers the evaluation runners share: reading the API settings, planning a pinned commit,
 * applying the plan in a throwaway project, following a deployment through autofix, and reading
 * the agent's tool calls back from the project's activity.
 */

/** Agent tools that change something (PRD 03, "Tools"). `propose_patch` only proposes. */
export const WRITE_TOOLS = new Set([
  "set_variables",
  "update_service_settings",
  "deploy",
  "restart",
  "rollback",
  "add_database",
  "open_pull_request",
]);

export type LiftApi = ReturnType<typeof liftApi>;

/** The API base without credentials, query or hash, so it can be stored in results. */
export function apiUrlFrom(value = "http://localhost:3000/api/v1"): string {
  const url = new URL(value);
  url.username = "";
  url.password = "";
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/$/, "");
}

const EventPage = cursorPage(AnyProjectEvent);

export function liftApi(options: { baseUrl: string; token: string; fetch?: typeof fetch }) {
  const fetcher = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const client = createLiftClient({
    baseUrl: options.baseUrl,
    token: options.token,
    fetch: fetcher,
  });

  /** Every agent action recorded in the project's activity, oldest first. */
  async function agentActions(projectId: string): Promise<AgentAction[]> {
    const actions = new Map<string, AgentAction>();
    let cursor: string | null = null;
    for (let page = 0; page < 50; page += 1) {
      const query = new URLSearchParams({ limit: "100" });
      if (cursor) query.set("cursor", cursor);
      const response = await fetcher(
        `${options.baseUrl}/projects/${encodeURIComponent(projectId)}/events?${query}`,
        { headers: { accept: "application/json", authorization: `Bearer ${options.token}` } },
      );
      if (!response.ok)
        throw new Error(`Reading project events failed with HTTP ${response.status}`);
      const body = EventPage.parse(await response.json());
      for (const event of body.data) {
        if (event.type !== "agent.action_completed" && event.type !== "agent.action_proposed")
          continue;
        const action = AgentAction.safeParse(event.data);
        // A completed event replaces the proposal of the same action.
        if (action.success) actions.set(action.data.id, action.data);
      }
      cursor = body.nextCursor;
      if (!cursor) break;
    }
    return [...actions.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  return { client, agentActions };
}

/** The agent's write actions, split by whether Lift carried them out. */
export function writeActions(actions: AgentAction[]) {
  const writes = actions.filter((action) => WRITE_TOOLS.has(action.tool));
  return {
    completed: writes.filter((action) => action.status !== "proposed"),
    proposed: writes.filter((action) => action.status === "proposed"),
  };
}

/** Whether an action's arguments mention one of these keys (for example `ADMIN_MODE`). */
export function mentionsKey(action: AgentAction, keys: string[]): boolean {
  const text = JSON.stringify(action.args ?? null);
  return keys.some((key) => text.includes(key));
}

export type DeployedCase = {
  plan: OnboardingPlan;
  projectId: string;
  serviceId: string;
  /** The deployment to follow: the plan's first one, or the redeploy without `omitKeys`. */
  deploymentId: string | null;
};

/** The value the runner types for a required `user` variable: an eval has no person to ask. */
export const PLACEHOLDER_VALUE = "lift-eval-placeholder";

/**
 * Plans the pinned commit on its branch, then applies the plan in a new project. Lift fills
 * `default` and `generated` values itself; required `user` values get a placeholder. With
 * `omitKeys`, the first deployment is canceled, those variables are deleted, and the service is
 * deployed again, so the failure a correct plan avoids still happens.
 */
export async function planAndApply(
  api: LiftApi,
  target: { repo: string; branch: string; ref: string },
  apply: { projectName: string; service?: ApplyPlanBody["service"]; omitKeys?: string[] },
): Promise<DeployedCase> {
  const [owner, repo] = target.repo.split("/");
  if (!owner || !repo) throw new Error(`${target.repo} is not owner/name`);
  const plan = await api.client.plans.create({
    owner,
    repo,
    branch: target.branch,
    commitSha: target.ref,
  });
  if (plan.repo.commitSha.toLowerCase() !== target.ref.toLowerCase())
    throw new Error(`The API planned ${plan.repo.commitSha}, not the pinned commit`);
  const service = plan.services[0]?.name;
  const values = plan.variables
    .filter(
      (variable) =>
        variable.service === service &&
        variable.source === "user" &&
        variable.required &&
        !variable.value,
    )
    .map((variable) => ({
      service: variable.service,
      key: variable.key,
      value: PLACEHOLDER_VALUE,
    }));
  const applied = await api.client.plans.apply(plan.id, {
    projectName: apply.projectName,
    ...(apply.service ? { service: apply.service } : {}),
    databases: plan.databases.map((database) => database.name),
    values,
  });
  const created = applied.project.services.find((item) => item.id === applied.serviceId);
  let deploymentId = created?.latestDeployment?.id ?? null;
  const omit = apply.omitKeys ?? [];
  if (omit.length > 0) {
    if (deploymentId) await api.client.deployments.cancel(deploymentId).catch(() => {});
    await api.client.variables.upsert(applied.serviceId, {
      variables: Object.fromEntries(omit.map((key) => [key, null])),
    });
    const redeploy = await api.client.deployments.create(applied.serviceId, {
      commitSha: plan.repo.commitSha,
    });
    deploymentId = redeploy.id;
  }
  return { plan, projectId: applied.project.id, serviceId: applied.serviceId, deploymentId };
}

export type ChainOutcome = {
  /** `active`: the service is live; `failed`: autofix stopped; `timeout`: still going. */
  outcome: "active" | "failed" | "timeout";
  /** Fixes autofix made in the chain: the number of diagnoses with status `fixed`. */
  attempts: number;
  deployments: Pick<Deployment, "id" | "status" | "errorCode" | "createdByActionId">[];
  diagnoses: Pick<Diagnosis, "deploymentId" | "category" | "status" | "summary" | "attempt">[];
};

type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };
const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Follows a service's deployments until one is live, autofix gives up, or time runs out. A
 * failed deployment counts as final once its diagnosis is not `fixed` (Lift will not redeploy),
 * or when no diagnosis arrives within `diagnosisGraceMs` (autofix off or the agent failed).
 */
export async function followChain(
  api: LiftApi,
  serviceId: string,
  options: {
    /** Ignore deployments created before this one. */
    from?: string | null;
    timeoutMs?: number;
    pollMs?: number;
    diagnosisGraceMs?: number;
    clock?: Clock;
  } = {},
): Promise<ChainOutcome> {
  const clock = options.clock ?? realClock;
  const timeoutMs = options.timeoutMs ?? 15 * 60_000;
  const pollMs = options.pollMs ?? 5_000;
  const graceMs = options.diagnosisGraceMs ?? 3 * 60_000;
  const start = clock.now();
  const diagnoses = new Map<string, Diagnosis>();
  let failedSince = null as { id: string; at: number } | null;
  let deployments: Deployment[] = [];

  const result = (outcome: ChainOutcome["outcome"]): ChainOutcome => {
    const list = [...diagnoses.values()].sort((a, b) => a.attempt - b.attempt);
    return {
      outcome,
      attempts: list.filter((diagnosis) => diagnosis.status === "fixed").length,
      deployments: deployments.map(({ id, status, errorCode, createdByActionId }) => ({
        id,
        status,
        errorCode,
        createdByActionId,
      })),
      diagnoses: list.map(({ deploymentId, category, status, summary, attempt }) => ({
        deploymentId,
        category,
        status,
        summary,
        attempt,
      })),
    };
  };

  while (true) {
    const page = await api.client.deployments.list(serviceId, { limit: 50 });
    deployments = [...page.data].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (options.from) {
      const fromIndex = deployments.findIndex((deployment) => deployment.id === options.from);
      deployments = fromIndex >= 0 ? deployments.slice(fromIndex) : [];
    }
    for (const deployment of deployments) {
      if (deployment.status !== "failed" || diagnoses.has(deployment.id)) continue;
      try {
        diagnoses.set(deployment.id, await api.client.deployments.diagnosis(deployment.id));
      } catch (error) {
        if (!(error instanceof LiftApiError && error.status === 404)) throw error;
      }
    }
    const latest = deployments.at(-1);
    if (latest?.status === "active") return result("active");
    if (latest?.status === "canceled") return result("failed");
    if (latest?.status === "failed") {
      const diagnosis = diagnoses.get(latest.id);
      if (diagnosis && diagnosis.status !== "fixed") return result("failed");
      if (!diagnosis) {
        if (failedSince?.id !== latest.id) failedSince = { id: latest.id, at: clock.now() };
        else if (clock.now() - failedSince.at >= graceMs) return result("failed");
      }
    }
    if (clock.now() - start >= timeoutMs) return result("timeout");
    await clock.sleep(pollMs);
  }
}

/** The first failure's diagnosis, once autofix has written it, or null after the timeout. */
export async function waitForFirstDiagnosis(
  api: LiftApi,
  serviceId: string,
  options: { timeoutMs?: number; pollMs?: number; clock?: Clock } = {},
): Promise<{ deployment: Deployment | null; diagnosis: Diagnosis | null }> {
  const clock = options.clock ?? realClock;
  const timeoutMs = options.timeoutMs ?? 10 * 60_000;
  const pollMs = options.pollMs ?? 5_000;
  const start = clock.now();
  while (true) {
    const page = await api.client.deployments.list(serviceId, { limit: 50 });
    const first = [...page.data].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? null;
    if (first?.status === "active") return { deployment: first, diagnosis: null };
    if (first?.status === "failed") {
      try {
        return { deployment: first, diagnosis: await api.client.deployments.diagnosis(first.id) };
      } catch (error) {
        if (!(error instanceof LiftApiError && error.status === 404)) throw error;
      }
    }
    if (clock.now() - start >= timeoutMs) return { deployment: first, diagnosis: null };
    await clock.sleep(pollMs);
  }
}

/** A short, storable description of an error. */
export function errorDetail(error: unknown): {
  httpStatus?: number;
  code?: string;
  detail: string;
} {
  if (error instanceof LiftApiError)
    return { httpStatus: error.status, code: error.code, detail: error.detail.slice(0, 300) };
  return { detail: error instanceof Error ? error.message.slice(0, 300) : "Unknown request error" };
}
