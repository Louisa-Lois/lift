import type Anthropic from "@anthropic-ai/sdk";
import {
  type AgentChatProposal,
  CHAT_APPROVAL_MINUTES,
  type ChatActionArgs,
  type Deployment,
  type DeploymentDetail,
  DeploymentId,
  type Diagnosis,
  FilePath,
  LiftApiError,
  LOG_SNAPSHOT_MAX_LINES,
  type MetricPoint,
  MetricsWindow,
  type ProjectDetail,
  type ProjectEvent,
  type Service,
  ServiceId,
  type ServiceMetrics,
  ServiceSettings,
} from "@lift/shared";
import { z } from "zod";
import { stripAnsi } from "../autofix/gather";
import { redact } from "../guardrails/redact";
import { untrusted } from "../guardrails/untrusted";
import type { LiftApi } from "../lift-api";

/**
 * Ask Lift's tools (PRD 03, "Ops chat", the read-only half). Each one reads the public API as the
 * person asking, through the agent's `lift_svc_` credential, which the API lets only read and
 * never shows a secret. On top of that, every ID the model passes must belong to the project the
 * question is about, checked here before anything is fetched, and everything that came from
 * outside Lift (logs, files, commit messages) is redacted and wrapped as untrusted. None of these
 * rules lives only in the prompt.
 */

/** Build logs: the last 150 lines unless the model asks for more, and never more than 400. */
export const BUILD_LOG_DEFAULT_LINES = 150;
export const BUILD_LOG_MAX_LINES = 400;
/** Runtime logs, the same. */
export const RUNTIME_LOG_DEFAULT_LINES = 150;
export const RUNTIME_LOG_MAX_LINES = 400;
/** A line longer than this is cut: one minified bundle shouldn't fill the conversation. */
export const LOG_LINE_MAX_CHARS = 500;
/** A file is cut here (PRD 03 allows 100 KB; this keeps a question within the daily budget). */
export const FILE_MAX_CHARS = 30_000;
/** The repo tree lists at most this many paths. */
export const TREE_MAX_PATHS = 400;
export const DEPLOYMENTS_DEFAULT = 5;
export const DEPLOYMENTS_MAX = 20;
export const ACTIVITY_DEFAULT = 15;
export const ACTIVITY_MAX = 30;

/** What every tool works from: the API as the person, and the project as the question found it. */
export interface ChatScope {
  api: LiftApi;
  project: ProjectDetail;
  /** Deployments seen so far (the snapshot's, then any listed), to name them on the chips. */
  deployments: Map<string, { serviceId: string; commitSha: string }>;
  now: () => Date;
}

/** A tool's input names something outside this project, or something that isn't there. */
export class OutOfScope extends Error {
  override readonly name = "OutOfScope";
}

interface ChatTool<S extends z.ZodType> {
  description: string;
  input: S;
  /** The person's chip ("Read web's build log"), from the input alone, before anything runs. */
  summary: (input: z.output<S>, scope: ChatScope) => string;
  /** The model's view of the result. */
  run: (input: z.output<S>, scope: ChatScope) => Promise<string>;
}

const tool = <S extends z.ZodType>(definition: ChatTool<S>) => definition;

const short = (sha: string) => sha.slice(0, 7);

function serviceIn(scope: ChatScope, serviceId: string): Service {
  const service = scope.project.services.find((candidate) => candidate.id === serviceId);
  if (!service) {
    throw new OutOfScope(
      `There's no service ${serviceId} in this project. Use a service ID from the project snapshot.`,
    );
  }
  return service;
}

const nameOf = (scope: ChatScope, serviceId: string) =>
  scope.project.services.find((service) => service.id === serviceId)?.name ?? "a service";

/** Fetches a deployment, then refuses it unless it belongs to one of this project's services. */
async function deploymentIn(scope: ChatScope, deploymentId: string): Promise<DeploymentDetail> {
  const deployment = await scope.api.deployments.get(deploymentId);
  const ours = scope.project.services.some((service) => service.id === deployment.serviceId);
  if (!ours || deployment.projectId !== scope.project.id) {
    throw new OutOfScope(`Deployment ${deploymentId} isn't in this project.`);
  }
  remember(scope, deployment);
  return deployment;
}

type DeploymentLike = Partial<Deployment> &
  Pick<Deployment, "id" | "status" | "commitSha" | "createdAt">;

/** A deployment as the model reads it: what happened, never its image or container IDs. */
export function deploymentFacts(deployment: DeploymentLike) {
  return {
    id: deployment.id,
    status: deployment.status,
    commit: short(deployment.commitSha),
    ...(deployment.commitMessage !== undefined ? { commitMessage: deployment.commitMessage } : {}),
    ...(deployment.trigger ? { trigger: deployment.trigger } : {}),
    ...(deployment.errorCode ? { errorCode: deployment.errorCode } : {}),
    ...(deployment.errorMessage ? { errorMessage: deployment.errorMessage } : {}),
    createdAt: deployment.createdAt,
    ...(deployment.finishedAt ? { finishedAt: deployment.finishedAt } : {}),
  };
}

/** "web's deploy 488692b" when it's been seen, else its ID's end. */
function deploymentName(scope: ChatScope, deploymentId: string): string {
  const seen = scope.deployments.get(deploymentId);
  return seen
    ? `${nameOf(scope, seen.serviceId)}'s deploy ${short(seen.commitSha)}`
    : `deployment …${deploymentId.slice(-6)}`;
}

const remember = (
  scope: ChatScope,
  deployment: Pick<Deployment, "id" | "serviceId" | "commitSha">,
) =>
  scope.deployments.set(deployment.id, {
    serviceId: deployment.serviceId,
    commitSha: deployment.commitSha,
  });

function serviceFacts(service: Service) {
  return {
    id: service.id,
    name: service.name,
    repo: `${service.repo.owner}/${service.repo.name}`,
    branch: service.repo.branch,
    rootDir: service.rootDir,
    builder: service.builder,
    buildCommand: service.buildCommand,
    startCommand: service.startCommand,
    port: service.port,
    healthcheckPath: service.healthcheckPath,
    memoryMb: service.memoryMb,
    autofix: service.autofix,
    url: service.url,
    activeDeploymentId: service.activeDeploymentId,
    latestDeployment: service.latestDeployment ? deploymentFacts(service.latestDeployment) : null,
  };
}

/** How many of the newest minutes `get_metrics` lists one by one, after its summary. */
export const METRICS_RECENT_MINUTES = 15;

const one = (value: number) => Math.round(value * 10) / 10;

/**
 * A service's metrics as the model sees them: for each measure, where it is now, its average and
 * its peak (and when), then the newest minutes one by one. Short on purpose: a day is 1,440
 * points, and the summary answers "is it busy, is it running out of memory".
 */
export function metricsFacts(service: Service, metrics: ServiceMetrics) {
  const { points } = metrics;
  if (points.length === 0) {
    return {
      window: metrics.window,
      minutesWithSamples: 0,
      note: "No samples in this window: the service wasn't running, or it started under a minute ago.",
    };
  }
  const measure = (key: keyof Omit<MetricPoint, "ts">) => {
    const values = points.map((point) => point[key]);
    const peak = Math.max(...values);
    return {
      now: values.at(-1),
      average: one(values.reduce((sum, value) => sum + value, 0) / values.length),
      peak,
      peakAt: points[values.indexOf(peak)]?.ts,
    };
  };
  return {
    window: metrics.window,
    minutesWithSamples: points.length,
    firstMinute: points[0]?.ts,
    lastMinute: points.at(-1)?.ts,
    limits: { vcpu: service.cpu, memoryMb: service.memoryMb },
    cpuPercentOfLimit: measure("cpuPct"),
    memoryMb: measure("memMb"),
    networkKbPerMinute: { received: measure("netRxKb"), sent: measure("netTxKb") },
    newestMinutes: points
      .slice(-METRICS_RECENT_MINUTES)
      .map((point) => ({ ts: point.ts, cpuPct: point.cpuPct, memMb: point.memMb })),
  };
}

const LogLines = (count: { max: number; default: number }) =>
  z.number().int().min(1).max(count.max).default(count.default);

/** Numbered as the deployment page numbers them, so "line 42" means the same line there. */
function numbered(lines: { n: number; stream: string; text: string }[]): string {
  return lines
    .map(({ n, stream, text }) => {
      const cut = text.length > LOG_LINE_MAX_CHARS ? `${text.slice(0, LOG_LINE_MAX_CHARS)}…` : text;
      return `${n} [${stream}] ${cut}`;
    })
    .join("\n");
}

function describeEvent(event: ProjectEvent) {
  const data = event.data as Record<string, unknown>;
  const pick = (key: string) => (key in data ? { [key]: data[key] } : {});
  return {
    at: event.createdAt,
    type: event.type,
    actor: event.actorType,
    ...pick("serviceId"),
    ...pick("status"),
    ...pick("previousStatus"),
    ...("commitSha" in data && typeof data.commitSha === "string"
      ? { commit: short(data.commitSha) }
      : {}),
    ...pick("commitMessage"),
    ...pick("keys"),
    ...pick("name"),
  };
}

export const CHAT_TOOLS = {
  list_services: tool({
    description:
      "Lists the project's services with their settings and latest deployment. The project snapshot already has this; call it again only to see a change since.",
    input: z.object({}),
    summary: () => "Listed the services",
    async run(_input, scope) {
      const page = await scope.api.services.list(scope.project.id);
      const ours = page.data.filter((service) =>
        scope.project.services.some((known) => known.id === service.id),
      );
      return untrusted("services", JSON.stringify(ours.map(serviceFacts)));
    },
  }),

  get_service: tool({
    description:
      "One service's settings: repo, branch, root directory, build and start commands, port, health check path, memory, autofix, URL, and its latest deployment.",
    input: z.object({ serviceId: ServiceId }),
    summary: ({ serviceId }, scope) => `Checked ${nameOf(scope, serviceId)}'s settings`,
    async run({ serviceId }, scope) {
      serviceIn(scope, serviceId);
      const service = await scope.api.services.get(serviceId);
      return untrusted(`settings of ${service.name}`, JSON.stringify(serviceFacts(service)));
    },
  }),

  list_deployments: tool({
    description:
      "A service's deployments, newest first: status, commit, trigger, error code and message, and times.",
    input: z.object({
      serviceId: ServiceId,
      limit: z.number().int().min(1).max(DEPLOYMENTS_MAX).default(DEPLOYMENTS_DEFAULT),
    }),
    summary: ({ serviceId }, scope) => `Looked at ${nameOf(scope, serviceId)}'s deployments`,
    async run({ serviceId, limit }, scope) {
      const service = serviceIn(scope, serviceId);
      const page = await scope.api.deployments.list(serviceId, { limit });
      for (const deployment of page.data) remember(scope, deployment);
      return untrusted(
        `deployments of ${service.name}`,
        JSON.stringify(page.data.map(deploymentFacts)),
      );
    },
  }),

  get_deployment: tool({
    description:
      "One deployment in detail, with its timeline and, if it failed, Lift's diagnosis: the failure's category, a summary, the build log lines that show it, and what autofix did or suggested.",
    input: z.object({ deploymentId: DeploymentId }),
    summary: ({ deploymentId }, scope) => `Opened ${deploymentName(scope, deploymentId)}`,
    async run({ deploymentId }, scope) {
      const deployment = await deploymentIn(scope, deploymentId);
      let diagnosis: Diagnosis | null = null;
      if (deployment.status === "failed") {
        try {
          diagnosis = await scope.api.deployments.diagnosis(deploymentId);
        } catch (error) {
          if (!(error instanceof LiftApiError && error.status === 404)) throw error;
        }
      }
      const facts = {
        ...deploymentFacts(deployment),
        service: nameOf(scope, deployment.serviceId),
        commitAuthor: deployment.commitAuthor,
        rollbackOf: deployment.rollbackOf,
        timeline: deployment.timeline,
        diagnosis: diagnosis && {
          category: diagnosis.category,
          summary: diagnosis.summary,
          evidenceLines: diagnosis.evidence,
          attempt: diagnosis.attempt,
          status: diagnosis.status,
          actions: diagnosis.actions.map((action) => ({
            summary: action.summary,
            status: action.status,
          })),
        },
      };
      return untrusted(`deployment ${deploymentId}`, JSON.stringify(facts));
    },
  }),

  get_build_logs: tool({
    description: `A deployment's build and deploy log: its last lines (${BUILD_LOG_DEFAULT_LINES} unless you ask for up to ${BUILD_LOG_MAX_LINES}), numbered from the log's first line as the deployment page shows them.`,
    input: z.object({
      deploymentId: DeploymentId,
      tail: LogLines({ max: BUILD_LOG_MAX_LINES, default: BUILD_LOG_DEFAULT_LINES }),
    }),
    summary: ({ deploymentId }, scope) =>
      `Read the build log of ${deploymentName(scope, deploymentId)}`,
    async run({ deploymentId, tail }, scope) {
      const deployment = await deploymentIn(scope, deploymentId);
      // The whole log (up to the snapshot's cap), so the numbers match the deployment page.
      const snapshot = await scope.api.deployments.logs(deploymentId, {
        tail: LOG_SNAPSHOT_MAX_LINES,
      });
      const lines = snapshot.data
        .map((entry, index) => ({
          n: index + 1,
          stream: entry.stream,
          text: stripAnsi(entry.line),
        }))
        .slice(-tail);
      const label = `build log of ${nameOf(scope, deployment.serviceId)} at ${short(deployment.commitSha)}`;
      return untrusted(label, lines.length > 0 ? numbered(lines) : "(the log is empty)");
    },
  }),

  get_runtime_logs: tool({
    description: `What a running service printed: its newest lines (${RUNTIME_LOG_DEFAULT_LINES} unless you ask for up to ${RUNTIME_LOG_MAX_LINES}). \`query\` keeps only lines containing it, ignoring case; \`sinceMinutes\` keeps only the last N minutes.`,
    input: z.object({
      serviceId: ServiceId,
      query: z.string().trim().min(1).max(200).optional(),
      sinceMinutes: z
        .number()
        .int()
        .min(1)
        .max(7 * 24 * 60)
        .optional(),
      limit: LogLines({ max: RUNTIME_LOG_MAX_LINES, default: RUNTIME_LOG_DEFAULT_LINES }),
    }),
    summary: ({ serviceId, query }, scope) =>
      query
        ? `Searched ${nameOf(scope, serviceId)}'s logs for “${query.slice(0, 40)}”`
        : `Read ${nameOf(scope, serviceId)}'s logs`,
    async run({ serviceId, query, sinceMinutes, limit }, scope) {
      const service = serviceIn(scope, serviceId);
      const since =
        sinceMinutes === undefined
          ? undefined
          : new Date(scope.now().getTime() - sinceMinutes * 60_000).toISOString();
      const snapshot = await scope.api.services.logs(serviceId, {
        ...(query ? { q: query } : {}),
        ...(since ? { since } : {}),
        limit,
      });
      const lines = snapshot.data.map((entry, index) => ({
        n: index + 1,
        stream: entry.stream,
        text: `${entry.ts} ${stripAnsi(entry.line)}`,
      }));
      return untrusted(
        `runtime log of ${service.name}`,
        lines.length > 0 ? numbered(lines) : "(no lines match)",
      );
    },
  }),

  get_metrics: tool({
    description:
      "A running service's CPU, memory and network over the last hour (or `6h`, `24h`), from samples taken every 15 seconds: now, average and peak for each, then the newest minutes one by one. CPU is a percentage of the service's CPU limit; memory is MB, against its limit. Use it for slowness, crashes from memory, or whether a service is busy.",
    input: z.object({ serviceId: ServiceId, window: MetricsWindow.default("1h") }),
    summary: ({ serviceId }, scope) => `Checked ${nameOf(scope, serviceId)}'s CPU and memory`,
    async run({ serviceId, window }, scope) {
      const service = serviceIn(scope, serviceId);
      const metrics = await scope.api.services.metrics(serviceId, { window });
      return untrusted(
        `metrics of ${service.name}`,
        JSON.stringify(metricsFacts(service, metrics)),
      );
    },
  }),

  list_variables: tool({
    description:
      "A service's variable names and where each came from (you, a database, Lift, the assistant). Values never reach you: ask the person to check one in the Variables tab.",
    input: z.object({ serviceId: ServiceId }),
    summary: ({ serviceId }, scope) => `Listed ${nameOf(scope, serviceId)}'s variable names`,
    async run({ serviceId }, scope) {
      const service = serviceIn(scope, serviceId);
      const page = await scope.api.variables.list(serviceId);
      // Names and sources only: the API masks values for this credential, and not even the
      // masked form (its last characters) goes to the model.
      const names = page.data.map((variable) => ({ key: variable.key, source: variable.source }));
      return untrusted(`variable names of ${service.name}`, JSON.stringify(names));
    },
  }),

  read_repo_tree: tool({
    description: `The files in a service's repo at its branch (at most ${TREE_MAX_PATHS} paths), with sizes in bytes.`,
    input: z.object({ serviceId: ServiceId }),
    summary: ({ serviceId }, scope) => {
      const service = scope.project.services.find((candidate) => candidate.id === serviceId);
      return service ? `Listed the files in ${service.repo.name}` : "Listed a repo's files";
    },
    async run({ serviceId }, scope) {
      const service = serviceIn(scope, serviceId);
      const { owner, name, branch } = service.repo;
      const tree = await scope.api.github.tree(owner, name, { ref: branch });
      const files = tree.files.slice(0, TREE_MAX_PATHS).map((file) => `${file.path} ${file.size}`);
      const cut = tree.truncated || tree.files.length > TREE_MAX_PATHS;
      return untrusted(
        `files in ${owner}/${name}@${branch}`,
        `${files.join("\n")}${cut ? "\n(more files not listed)" : ""}`,
      );
    },
  }),

  read_file: tool({
    description: `One file from a service's repo at its branch, as text (cut at ${FILE_MAX_CHARS.toLocaleString("en-US")} characters). The path is from the repo's root.`,
    input: z.object({ serviceId: ServiceId, path: FilePath }),
    summary: ({ path }) => `Read ${path.split("/").slice(-2).join("/")}`,
    async run({ serviceId, path }, scope) {
      const service = serviceIn(scope, serviceId);
      const { owner, name, branch } = service.repo;
      const file = await scope.api.github.contents(owner, name, path, { ref: branch });
      const content =
        file.content.length > FILE_MAX_CHARS
          ? `${file.content.slice(0, FILE_MAX_CHARS)}\n(cut at ${FILE_MAX_CHARS} characters)`
          : file.content;
      return untrusted(`${owner}/${name}@${branch}:${path}`, content);
    },
  }),

  list_activity: tool({
    description:
      "The project's recent activity, newest first: deployments starting and ending, commits from the editor, variable keys changed, members joining, and the assistant's diagnoses.",
    input: z.object({
      limit: z.number().int().min(1).max(ACTIVITY_MAX).default(ACTIVITY_DEFAULT),
    }),
    summary: () => "Read the project's activity",
    async run({ limit }, scope) {
      const page = await scope.api.projects.events(scope.project.id, { limit });
      return untrusted("project activity", JSON.stringify(page.data.map(describeEvent)));
    },
  }),
} as const;

/** At most this many proposals in one answer: a person approves each one by hand. */
export const PROPOSALS_PER_ANSWER = 3;

interface ProposalTool<S extends z.ZodType> {
  description: string;
  input: S;
  /** Checks the proposal against the project and words its card; it never changes anything. */
  propose: (input: z.output<S>, scope: ChatScope) => Promise<AgentChatProposal>;
}

const proposal = <S extends z.ZodType>(definition: ProposalTool<S>) => definition;

const APPROVAL = `Nothing happens unless an editor approves it, within ${CHAT_APPROVAL_MINUTES} minutes.`;

/** A setting's name on a card, and its value: "none" for a command that isn't set. */
const SETTING_LABELS = {
  port: "port",
  healthcheckPath: "health check path",
  startCommand: "start command",
  buildCommand: "build command",
  rootDir: "root directory",
  memoryMb: "memory (MB)",
} as const;
const shown = (value: unknown) => (value === null || value === undefined ? "none" : String(value));

/**
 * Ask Lift's write tools (PRD 03's chat writes, "approval in chat"). They only propose: the agent's
 * credential can't write, so each one checks its request against the project and returns a card
 * for the person. The API runs it, as the editor who approves it, and only then.
 */
export const PROPOSAL_TOOLS = {
  propose_rollback: proposal({
    description: `Proposes rolling a service back to an earlier deployment's image (no build; today's settings and variables). ${APPROVAL}`,
    input: z.object({ deploymentId: DeploymentId }),
    async propose({ deploymentId }, scope) {
      const deployment = await deploymentIn(scope, deploymentId);
      if (!deployment.imageTag) {
        throw new OutOfScope(
          "That deployment never built an image, so there's nothing to roll back to.",
        );
      }
      if (deployment.status === "active") {
        throw new OutOfScope("That deployment is the one running now.");
      }
      const message = deployment.commitMessage
        ? ` (“${deployment.commitMessage.slice(0, 60)}”)`
        : "";
      const args: ChatActionArgs = { tool: "rollback", deploymentId };
      return {
        args,
        summary: `Roll ${nameOf(scope, deployment.serviceId)} back to ${short(deployment.commitSha)}${message}`,
      };
    },
  }),

  propose_redeploy: proposal({
    description: `Proposes deploying a service again from the head of its branch (a new build). ${APPROVAL}`,
    input: z.object({ serviceId: ServiceId }),
    async propose({ serviceId }, scope) {
      const service = serviceIn(scope, serviceId);
      const args: ChatActionArgs = { tool: "redeploy", serviceId };
      return { args, summary: `Redeploy ${service.name} from ${service.repo.branch}` };
    },
  }),

  propose_restart: proposal({
    description: `Proposes restarting a service's running container (same image, same settings). ${APPROVAL}`,
    input: z.object({ serviceId: ServiceId }),
    async propose({ serviceId }, scope) {
      const service = serviceIn(scope, serviceId);
      const args: ChatActionArgs = { tool: "restart", serviceId };
      return { args, summary: `Restart ${service.name}` };
    },
  }),

  propose_settings_change: proposal({
    description: `Proposes changing a service's port, health check path, start or build command, root directory or memory (128 to 1024 MB), then redeploying it so the change takes effect. Send only the settings to change. ${APPROVAL}`,
    input: z.object({ serviceId: ServiceId }).extend(
      ServiceSettings.pick({
        port: true,
        healthcheckPath: true,
        startCommand: true,
        buildCommand: true,
        rootDir: true,
        memoryMb: true,
      }).partial().shape,
    ),
    async propose({ serviceId, ...changes }, scope) {
      const service = serviceIn(scope, serviceId);
      const settings: Record<string, unknown> = {};
      const diff: string[] = [];
      for (const key of Object.keys(SETTING_LABELS) as (keyof typeof SETTING_LABELS)[]) {
        if (!(key in changes) || changes[key] === undefined) continue;
        const next = changes[key];
        if (next === service[key]) continue;
        settings[key] = next;
        diff.push(`${SETTING_LABELS[key]}: ${shown(service[key])} → ${shown(next)}`);
      }
      if (diff.length === 0) throw new OutOfScope("Those are already the service's settings.");
      const names = Object.keys(settings).map(
        (key) => SETTING_LABELS[key as keyof typeof SETTING_LABELS],
      );
      const args = { tool: "update_settings", serviceId, settings } as ChatActionArgs;
      return {
        args,
        summary: `Change ${service.name}'s ${names.join(" and ")}, then redeploy`,
        diff: diff.join("\n"),
      };
    },
  }),

  propose_database: proposal({
    description: `Proposes adding a Postgres database to the project; Lift gives every service its DATABASE_URL. Lift offers Postgres only. ${APPROVAL}`,
    input: z.object({ name: z.string().trim().min(1).max(64).optional() }),
    async propose({ name }) {
      const args: ChatActionArgs = {
        tool: "add_database",
        type: "postgres",
        ...(name ? { name } : {}),
      };
      return {
        args,
        summary: name ? `Add a Postgres database called ${name}` : "Add a Postgres database",
      };
    },
  }),
} as const;

export type ChatToolName = keyof typeof CHAT_TOOLS | keyof typeof PROPOSAL_TOOLS;
export const CHAT_TOOL_NAMES = [
  ...Object.keys(CHAT_TOOLS),
  ...Object.keys(PROPOSAL_TOOLS),
] as ChatToolName[];

const isProposalTool = (name: ChatToolName): name is keyof typeof PROPOSAL_TOOLS =>
  name in PROPOSAL_TOOLS;
const definitionOf = (name: ChatToolName) =>
  isProposalTool(name) ? PROPOSAL_TOOLS[name] : CHAT_TOOLS[name as keyof typeof CHAT_TOOLS];

/**
 * The tools as the model sees them, in a fixed order: the list is part of the cached prefix, and
 * changing it mid-conversation would invalidate the model's earlier thinking. Inputs stream as
 * they're written (`eager_input_streaming`), so the API doesn't check them: `runTool` does.
 */
export const CHAT_TOOL_DEFINITIONS: Anthropic.Tool[] = CHAT_TOOL_NAMES.map((name) => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(definitionOf(name).input, {
    io: "input",
  }) as Record<string, unknown>;
  return {
    name,
    description: definitionOf(name).description,
    input_schema: { ...schema, type: "object" } as Anthropic.Tool.InputSchema,
    eager_input_streaming: true,
  };
});

/** A tool the model named: exactly, or by a different letter case when that's unambiguous. */
export function resolveToolName(name: string): ChatToolName | null {
  if ((CHAT_TOOL_NAMES as string[]).includes(name)) return name as ChatToolName;
  const matches = CHAT_TOOL_NAMES.filter((known) => known.toLowerCase() === name.toLowerCase());
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

export type ToolOutcome =
  | { ok: true; summary: string; content: string; proposal?: undefined }
  | { ok: true; summary: null; content: string; proposal: AgentChatProposal }
  | { ok: false; summary: string | null; content: string; proposal?: undefined };

/**
 * Runs one tool call: checks the name and the input, then the scope, then reads. A failure is an
 * answer for the model (`is_error`), never a crash: it can try another way or explain.
 */
export async function runTool(
  call: { name: string; input: unknown },
  scope: ChatScope,
  onStart: (summary: string) => void,
): Promise<ToolOutcome> {
  const name = resolveToolName(call.name);
  if (!name) {
    return {
      ok: false,
      summary: null,
      content: `There's no tool called ${call.name}. The tools are: ${CHAT_TOOL_NAMES.join(", ")}.`,
    };
  }
  if (isProposalTool(name)) return proposeWith(name, call.input, scope);
  const definition = CHAT_TOOLS[name as keyof typeof CHAT_TOOLS] as ChatTool<z.ZodType>;
  const parsed = definition.input.safeParse(call.input ?? {});
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "input"}: ${issue.message}`,
    );
    return {
      ok: false,
      summary: null,
      content: `The input for ${name} isn't valid: ${problems.join("; ")}.`,
    };
  }
  onStart(definition.summary(parsed.data, scope));
  // Asked again once it ran: by then a deployment it read can be named ("web's deploy 3f9c2a1").
  const after = () => definition.summary(parsed.data, scope);
  try {
    const content = await definition.run(parsed.data, scope);
    return { ok: true, summary: after(), content };
  } catch (error) {
    if (error instanceof OutOfScope) return { ok: false, summary: after(), content: error.message };
    if (error instanceof LiftApiError) {
      return {
        ok: false,
        summary: after(),
        content: `Lift's API answered ${error.status}: ${redact(error.detail)}`,
      };
    }
    throw error;
  }
}

/** A proposal tool's call: a card for the person, and words for the model. Nothing is written. */
async function proposeWith(
  name: keyof typeof PROPOSAL_TOOLS,
  input: unknown,
  scope: ChatScope,
): Promise<ToolOutcome> {
  const definition = PROPOSAL_TOOLS[name] as ProposalTool<z.ZodType>;
  const parsed = definition.input.safeParse(input ?? {});
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "input"}: ${issue.message}`,
    );
    return {
      ok: false,
      summary: null,
      content: `The input for ${name} isn't valid: ${problems.join("; ")}.`,
    };
  }
  try {
    const proposed = await definition.propose(parsed.data, scope);
    return {
      ok: true,
      summary: null,
      proposal: proposed,
      content: `Shown to the person as an approval card: "${proposed.summary}". Nothing has changed yet: it runs only if an editor approves it within ${CHAT_APPROVAL_MINUTES} minutes. Tell them what it will do and that it's waiting for their approval; don't say it's done.`,
    };
  } catch (error) {
    if (error instanceof OutOfScope) return { ok: false, summary: null, content: error.message };
    if (error instanceof LiftApiError) {
      return {
        ok: false,
        summary: null,
        content: `Lift's API answered ${error.status}: ${redact(error.detail)}`,
      };
    }
    throw error;
  }
}
