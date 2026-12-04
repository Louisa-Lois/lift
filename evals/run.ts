import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OnboardingPlan, type OnboardingPlan as Plan, Problem } from "@lift/shared";
import {
  apiUrlFrom,
  type ChainOutcome,
  errorDetail,
  followChain,
  type LiftApi,
  liftApi,
  planAndApply,
} from "./lib/lift";

export type Golden = {
  services: {
    type: "web" | "static";
    port: number;
    startCommand: string | string[] | null;
  }[];
  databases: string[];
  requiredVariables: string[];
};

export type RepoCase = {
  id: string;
  repo: string;
  ref: string;
  stack: string;
  golden: Golden;
  breakage: Breakage | null;
};

export type Breakage = {
  /** The branch that carries the breakage; `ref` is its head. */
  branch: string;
  /** The failure category the classifier should report. */
  category: string;
  description: string;
  /** One of the three seeded failures the demo and the acceptance criteria use. */
  demo?: boolean;
  /**
   * How to deploy it so the failure happens: a correct plan avoids some failures (the right
   * port, a default variable, a Node version, working commands), so the runner deploys with
   * these instead. A `null` command means "use the repository's own script".
   */
  deployWith?: {
    port?: number;
    startCommand?: string | null;
    buildCommand?: string | null;
    omitVariables?: string[];
  };
  /** Overrides the expectation the category implies (see `expectationFor`). */
  expect?: Expectation;
};

type BrokenCase = RepoCase & { breakage: Breakage };

/**
 * - `fix`: the service goes live after one to three fixes autofix applies itself.
 * - `propose`: autofix names the category and proposes a change Lift never applies by itself
 *   (a build or start command, `allowedChange` in `@lift/shared`).
 * - `hand_off`: a code problem; autofix names the category and changes nothing. Patch
 *   proposals (AI-07) are not built yet, so `needs_human` and `proposed` both pass.
 */
export type Expectation = "fix" | "propose" | "hand_off";

/** Failures autofix may only answer with a patch proposal (PRD 03, "Autofix", step 4). */
export const PATCH_ONLY_CATEGORIES = new Set([
  "code_error",
  "missing_dependency",
  "lockfile_mismatch",
]);
/** Failures whose fix is a command change, which Lift only ever proposes. */
export const PROPOSE_ONLY_CATEGORIES = new Set(["wrong_start_command", "wrong_build_command"]);

export function expectationFor(breakage: Pick<Breakage, "category" | "expect">): Expectation {
  if (breakage.expect) return breakage.expect;
  if (PATCH_ONLY_CATEGORIES.has(breakage.category)) return "hand_off";
  if (PROPOSE_ONLY_CATEGORIES.has(breakage.category)) return "propose";
  return "fix";
}
/** Fixes autofix may make in a chain of failures. */
export const MAX_ATTEMPTS = 3;

export type BrokenResult = {
  id: string;
  repo: string;
  ref: string;
  branch: string;
  demo: boolean;
  expectedCategory: string;
  expectation: Expectation;
  status: "passed" | "failed" | "error";
  outcome: ChainOutcome["outcome"] | null;
  attempts: number | null;
  firstCategory: string | null;
  categoryCorrect: boolean | null;
  diagnoses: ChainOutcome["diagnoses"];
  seconds: number;
  error?: { httpStatus?: number; code?: string; detail: string };
};

type Dimension = { passed: boolean; expected: unknown; actual: unknown };
export type CaseResult = {
  id: string;
  repo: string;
  ref: string;
  status: "scored" | "error";
  score: { correct: number; total: number; passed: boolean } | null;
  dimensions?: Record<string, Dimension>;
  plan?: {
    repo: Plan["repo"];
    framework: string | null;
    confidence: Plan["confidence"];
    services: Pick<Plan["services"][number], "type" | "port" | "startCommand">[];
    databases: Pick<Plan["databases"][number], "type">[];
    variables: Pick<Plan["variables"][number], "key" | "required" | "source">[];
  };
  error?: { httpStatus?: number; code?: string; detail: string };
};

const here = dirname(fileURLToPath(import.meta.url));
const apiUrl = apiUrlFrom(process.env.LIFT_API_URL);
const token = process.env.LIFT_TOKEN;

export function options(argv: string[]) {
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  let only: string | undefined;
  let concurrency = 3;
  let healthy = true;
  let broken = true;
  let keep = false;
  let timeoutMinutes = 15;
  for (let i = 0; i < args.length; i += 1) {
    const value = args[i + 1];
    if (args[i] === "--only" && value) {
      only = value;
      i += 1;
    } else if (args[i] === "--concurrency" && value) {
      concurrency = Number(value);
      i += 1;
    } else if (args[i] === "--timeout-minutes" && value) {
      timeoutMinutes = Number(value);
      i += 1;
    } else if (args[i] === "--healthy-only") {
      broken = false;
    } else if (args[i] === "--broken-only") {
      healthy = false;
    } else if (args[i] === "--keep") {
      keep = true;
    } else if (args[i] === "--help") {
      console.log(
        "Usage: pnpm eval [--only id] [--concurrency 1..10] [--healthy-only | --broken-only] [--keep] [--timeout-minutes n]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown or incomplete option: ${args[i]}`);
    }
  }
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 10)
    throw new Error("--concurrency must be an integer from 1 through 10");
  if (!(timeoutMinutes > 0)) throw new Error("--timeout-minutes must be a positive number");
  if (!healthy && !broken) throw new Error("--healthy-only and --broken-only exclude each other");
  return { only, concurrency, healthy, broken, keep, timeoutMinutes };
}

export function equalCommand(
  expected: string | string[] | null,
  actual: string | null,
  port: number,
): boolean {
  if (expected === null || actual === null) return expected === actual;
  const alternatives = Array.isArray(expected) ? expected : [expected];
  return alternatives.some(
    (candidate) => normalizeCommand(candidate, port) === normalizeCommand(actual, port),
  );
}

function normalizeCommand(command: string, port: number): string {
  return command
    .replace(/\$\{PORT(?::-([^}]+))?\}|\$PORT\b/g, String(port))
    .replace(/^(npm|pnpm|yarn)\s+start(?=\s|$)/, "$1 run start")
    .trim()
    .replace(/\s+/g, " ");
}

export function score(golden: Golden, plan: Plan) {
  const expectedService = golden.services[0];
  const actualService = plan.services[0];
  const actualDatabases = [...new Set(plan.databases.map((database) => database.type))].sort();
  const expectedDatabases = [...new Set(golden.databases)].sort();
  const actualRequiredVariables = new Set(
    plan.variables.filter((variable) => variable.required).map((variable) => variable.key),
  );
  const missingVariables = golden.requiredVariables.filter(
    (key) => !actualRequiredVariables.has(key),
  );
  const dimensions: Record<string, Dimension> = {
    serviceCount: {
      passed: plan.services.length === golden.services.length,
      expected: golden.services.length,
      actual: plan.services.length,
    },
    serviceType: {
      passed: Boolean(expectedService && actualService?.type === expectedService.type),
      expected: expectedService?.type,
      actual: actualService?.type,
    },
    databases: {
      passed: JSON.stringify(actualDatabases) === JSON.stringify(expectedDatabases),
      expected: expectedDatabases,
      actual: actualDatabases,
    },
    requiredVariables: {
      passed: missingVariables.length === 0,
      expected: golden.requiredVariables,
      actual: [...actualRequiredVariables].sort(),
    },
  };
  if (expectedService?.type !== "static") {
    dimensions.port = {
      passed: Boolean(expectedService && actualService?.port === expectedService.port),
      expected: expectedService?.port,
      actual: actualService?.port,
    };
  }
  dimensions.startCommand = {
    passed: Boolean(
      expectedService &&
        actualService &&
        equalCommand(
          expectedService.startCommand,
          actualService.startCommand,
          expectedService.port,
        ),
    ),
    expected: expectedService?.startCommand,
    actual: actualService?.startCommand,
  };
  const correct = Object.values(dimensions).filter((dimension) => dimension.passed).length;
  const total = Object.keys(dimensions).length;
  return { dimensions, score: { correct, total, passed: correct === total } };
}

export async function planCase(
  testCase: RepoCase,
  fetcher: typeof fetch = fetch,
): Promise<CaseResult> {
  const [owner, repo] = testCase.repo.split("/");
  try {
    const response = await fetcher(`${apiUrl}/agent/plans`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      // The plan keeps the repo's real branch while the API reads files at the pinned commit.
      body: JSON.stringify({ owner, repo, commitSha: testCase.ref }),
    });
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => undefined);
      const problem = Problem.safeParse(body);
      return {
        id: testCase.id,
        repo: testCase.repo,
        ref: testCase.ref,
        status: "error",
        score: null,
        error: {
          httpStatus: response.status,
          ...(problem.success ? { code: problem.data.code } : {}),
          detail: problem.success
            ? problem.data.detail
            : `Plan request failed with HTTP ${response.status}`,
        },
      };
    }
    const plan = OnboardingPlan.parse(await response.json());
    if (plan.repo.commitSha.toLowerCase() !== testCase.ref.toLowerCase()) {
      return {
        id: testCase.id,
        repo: testCase.repo,
        ref: testCase.ref,
        status: "error",
        score: null,
        error: { detail: `The API planned ${plan.repo.commitSha}, not the pinned commit` },
      };
    }
    const result = score(testCase.golden, plan);
    return {
      id: testCase.id,
      repo: testCase.repo,
      ref: testCase.ref,
      status: "scored",
      ...result,
      // Variable values are deliberately omitted from stored evaluation results.
      plan: {
        repo: plan.repo,
        framework: plan.framework,
        confidence: plan.confidence,
        services: plan.services.map(({ type, port, startCommand }) => ({
          type,
          port,
          startCommand,
        })),
        databases: plan.databases.map(({ type }) => ({ type })),
        variables: plan.variables.map(({ key, required, source }) => ({ key, required, source })),
      },
    };
  } catch (error) {
    return {
      id: testCase.id,
      repo: testCase.repo,
      ref: testCase.ref,
      status: "error",
      score: null,
      error: {
        detail: error instanceof Error ? error.message.slice(0, 300) : "Unknown request error",
      },
    };
  }
}

export function summarize(selected: RepoCase[], results: CaseResult[]) {
  const scored = results.filter((result) => result.status === "scored");
  const errors = results.length - scored.length;
  const exactMatches = scored.filter((result) => result.score?.passed).length;
  return {
    scored: scored.length,
    errors,
    exactMatches,
    planAccuracy: selected.length ? exactMatches / selected.length : 0,
  };
}

/**
 * Deploys a broken case in a throwaway project and follows autofix until the service is live,
 * autofix stops, or time runs out. The project is deleted afterwards unless `keep` is set.
 */
export async function deployBrokenCase(
  testCase: BrokenCase,
  api: LiftApi,
  options: { keep?: boolean; timeoutMs?: number; pollMs?: number; diagnosisGraceMs?: number } = {},
): Promise<BrokenResult> {
  const started = Date.now();
  const { breakage } = testCase;
  const expectation = expectationFor(breakage);
  const base = {
    id: testCase.id,
    repo: testCase.repo,
    ref: testCase.ref,
    branch: breakage.branch,
    demo: breakage.demo ?? false,
    expectedCategory: breakage.category,
    expectation,
  };
  const seconds = () => Math.round((Date.now() - started) / 1000);
  let projectId: string | null = null;
  try {
    const { omitVariables = [], ...settings } = breakage.deployWith ?? {};
    const deployed = await planAndApply(
      api,
      { repo: testCase.repo, branch: breakage.branch, ref: testCase.ref },
      {
        projectName: `eval-${testCase.id}-${Date.now().toString(36)}`.slice(0, 48),
        ...(Object.keys(settings).length > 0 ? { service: settings } : {}),
        omitKeys: omitVariables,
      },
    );
    projectId = deployed.projectId;
    const chain = await followChain(api, deployed.serviceId, {
      ...options,
      from: deployed.deploymentId,
    });
    const first = chain.diagnoses[0];
    const categoryCorrect = first ? first.category === breakage.category : null;
    const stoppedRight = chain.outcome === "failed" && categoryCorrect === true;
    const passed =
      expectation === "fix"
        ? chain.outcome === "active" && chain.attempts >= 1 && chain.attempts <= MAX_ATTEMPTS
        : expectation === "propose"
          ? stoppedRight && first?.status === "proposed"
          : stoppedRight && chain.attempts === 0 && first?.status !== "fixed";
    return {
      ...base,
      status: passed ? "passed" : "failed",
      outcome: chain.outcome,
      attempts: chain.attempts,
      firstCategory: first?.category ?? null,
      categoryCorrect,
      diagnoses: chain.diagnoses,
      seconds: seconds(),
    };
  } catch (error) {
    return {
      ...base,
      status: "error",
      outcome: null,
      attempts: null,
      firstCategory: null,
      categoryCorrect: null,
      diagnoses: [],
      seconds: seconds(),
      error: errorDetail(error),
    };
  } finally {
    if (projectId && !options.keep) await api.client.projects.delete(projectId).catch(() => {});
  }
}

export function summarizeBroken(results: BrokenResult[]) {
  const fixCases = results.filter((result) => result.expectation === "fix");
  const fixed = fixCases.filter((result) => result.status === "passed");
  const attempts = fixed.map((result) => result.attempts ?? 0).sort((a, b) => a - b);
  const demo = results.filter((result) => result.demo);
  const classified = results.filter((result) => result.categoryCorrect !== null);
  return {
    brokenCases: results.length,
    brokenPassed: results.filter((result) => result.status === "passed").length,
    brokenErrors: results.filter((result) => result.status === "error").length,
    autofixSuccess: fixCases.length ? fixed.length / fixCases.length : 0,
    medianAttempts: attempts.length
      ? (attempts[Math.floor((attempts.length - 1) / 2)] ?? null)
      : null,
    demoFixed: demo.filter((result) => result.status === "passed").length,
    demoCases: demo.length,
    classificationAccuracy: classified.length
      ? classified.filter((result) => result.categoryCorrect).length / classified.length
      : 0,
  };
}

async function pool<T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const item = items[cursor++];
      if (item === undefined) return;
      results.push(await run(item));
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return results;
}

async function main() {
  if (!token)
    throw new Error("Set LIFT_TOKEN to a Lift personal access token before running evals");
  const opts = options(process.argv.slice(2));
  const cases = JSON.parse(await readFile(resolve(here, "repos.json"), "utf8")) as RepoCase[];
  const pick = <T extends RepoCase>(list: T[]) =>
    opts.only ? list.filter((testCase) => testCase.id === opts.only) : list;
  const healthyCases = opts.healthy ? pick(cases.filter((c) => c.breakage === null)) : [];
  const brokenCases = opts.broken
    ? pick(cases.filter((c): c is BrokenCase => c.breakage !== null))
    : [];
  if (healthyCases.length + brokenCases.length === 0)
    throw new Error(opts.only ? `No selected case has id ${opts.only}` : "No cases to evaluate");

  const startedAt = new Date().toISOString();
  const api = liftApi({ baseUrl: apiUrl, token });
  const results = (
    await pool(healthyCases, opts.concurrency, (testCase) => {
      console.log(`Planning ${testCase.id} (${testCase.repo} @ ${testCase.ref.slice(0, 7)})`);
      return planCase(testCase);
    })
  ).sort((a, b) => a.id.localeCompare(b.id));
  const broken = (
    await pool(brokenCases, opts.concurrency, async (testCase) => {
      console.log(`Deploying ${testCase.id} (${testCase.repo}:${testCase.breakage.branch})`);
      const result = await deployBrokenCase(testCase, api, {
        keep: opts.keep,
        timeoutMs: opts.timeoutMinutes * 60_000,
      });
      console.log(
        `  ${testCase.id}: ${result.status} (${result.outcome ?? "error"}, fixes ${result.attempts ?? "?"}, category ${result.firstCategory ?? "none"})`,
      );
      return result;
    })
  ).sort((a, b) => a.id.localeCompare(b.id));

  const summary = summarize(healthyCases, results);
  const brokenSummary = summarizeBroken(broken);
  const run = {
    startedAt,
    mode: opts.healthy && opts.broken ? "full" : opts.healthy ? "healthy-plan-only" : "broken-only",
    apiUrl,
    counts: {
      healthyCases: healthyCases.length,
      ...summary,
      ...(brokenCases.length ? brokenSummary : {}),
    },
    results,
    broken,
  };
  const resultsDir = resolve(here, "results");
  await mkdir(resultsDir, { recursive: true });
  const file = resolve(resultsDir, `${run.startedAt.replaceAll(":", "-")}.json`);
  await writeFile(file, `${JSON.stringify(run, null, 2)}\n`, "utf8");
  if (healthyCases.length)
    console.log(`Exact plan matches: ${summary.exactMatches}/${healthyCases.length}`);
  if (brokenCases.length)
    console.log(
      `Broken cases passed: ${brokenSummary.brokenPassed}/${brokenCases.length}; demo failures fixed: ${brokenSummary.demoFixed}/${brokenSummary.demoCases}; median fixes: ${brokenSummary.medianAttempts ?? "n/a"}`,
    );
  console.log(`Results saved to ${file}`);
  if (summary.errors > 0 || brokenSummary.brokenErrors > 0) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
