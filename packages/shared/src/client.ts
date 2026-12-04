import { z } from "zod";
import type { MetricsWindow } from "./enums";
import { codeForStatus, LiftApiError, LiftContractError, Problem } from "./errors";
import {
  type DeploymentLogStreamEvent,
  LAST_EVENT_ID_HEADER,
  ProjectStreamData,
  type ProjectStreamEvent,
  type ServiceLogStreamEvent,
  STREAM_PATHS,
} from "./events";
import {
  AgentConversation,
  CHAT_STREAM_EVENTS,
  ChatAction,
  type ChatStreamEvent,
  type SendAgentMessageBody,
} from "./schemas/agent";
import {
  CliLoginDecisionResponse,
  CreateSessionResponse,
  PollCliLoginResponse,
  StartCliLoginResponse,
} from "./schemas/auth";
import { type CursorPage, cursorPage, HealthResponse } from "./schemas/common";
import { type CreateDatabaseBody, Database, DatabaseCredentials } from "./schemas/database";
import { type CreateDeploymentBody, Deployment, DeploymentDetail } from "./schemas/deployment";
import { Diagnosis } from "./schemas/diagnosis";
import { type CreateDomainBody, Domain } from "./schemas/domain";
import {
  EditorChange,
  type EditorCommitBody,
  EditorCommitResponse,
  type EditorDiscardBody,
  EditorDiscardResponse,
  EditorSession,
  type EditorSessionBody,
  EditorTree,
  EditSuggestion,
  type EditSuggestionBody,
} from "./schemas/editor";
import { AnyProjectEvent, isKnownProjectEvent, type ProjectEvent } from "./schemas/event";
import { GithubBranch, GithubFile, GithubRepo, GithubTree } from "./schemas/github";
import { DeploymentLogEnd, LogLine, LogSnapshot } from "./schemas/logs";
import { type AddMemberBody, ProjectMember, type UpdateMemberBody } from "./schemas/member";
import { ProjectUsage, ServiceMetrics } from "./schemas/metrics";
import {
  type ApplyPlanBody,
  ApplyPlanResponse,
  type CreatePlanBody,
  OnboardingPlan,
} from "./schemas/plan";
import {
  type CreateProjectBody,
  ProjectDetail,
  ProjectListItem,
  type UpdateProjectBody,
} from "./schemas/project";
import { type CreateServiceBody, Service, type UpdateServiceBody } from "./schemas/service";
import { ApiToken, CreatedApiToken, type CreateTokenBody } from "./schemas/token";
import { User } from "./schemas/user";
import { type UpsertVariablesBody, UpsertVariablesResponse, Variable } from "./schemas/variable";

export interface LiftClientOptions {
  /**
   * The API's base URL including `/api/v1`: `"/api/v1"` in the browser, `${LIFT_API_URL}/api/v1`
   * in the CLI and the MCP server.
   */
  baseUrl: string;
  /**
   * A `lift_pat_` token, sent as `Authorization: Bearer`. Leave it out in the browser, which signs
   * requests with the `lift_session` cookie.
   */
  token?: string;
  /**
   * A fetch to use instead of the global one: for tests, or for the agent service, which wraps
   * fetch to add `X-Lift-Act-As` to its `lift_svc_` requests.
   */
  fetch?: typeof globalThis.fetch;
}

export interface StreamOptions {
  /** Resume after this event: the `id` of the last event or snapshot line you have. */
  lastEventId?: string;
  signal?: AbortSignal;
}

type ListParams = { limit?: number; cursor?: string };
type Query = Record<string, string | number | boolean | undefined>;

const ProjectPage = cursorPage(ProjectListItem);
const ProjectEventPage = cursorPage(AnyProjectEvent);
const ServicePage = cursorPage(Service);
const DeploymentPage = cursorPage(Deployment);
const GithubRepoPage = cursorPage(GithubRepo);
const GithubBranchPage = cursorPage(GithubBranch);
const ProjectMemberPage = cursorPage(ProjectMember);
const EditorChangePage = cursorPage(EditorChange);
const ApiTokenPage = cursorPage(ApiToken);
const VariablePage = cursorPage(Variable);
const DatabasePage = cursorPage(Database);
const DomainPage = cursorPage(Domain);
/** A problem body whose `code` this version doesn't know: keep its text, take the code from the status. */
const PartialProblem = z.object({
  type: z.string().optional(),
  title: z.string(),
  detail: z.string().optional(),
  fields: z.record(z.string(), z.string()).optional(),
});

const segment = encodeURIComponent;
const listQuery = (params: ListParams): Query => ({ limit: params.limit, cursor: params.cursor });

/**
 * The typed client for the public API: methods for the routes BE-01 to BE-11 and BE-14 serve. Every response
 * is checked against its schema; an error response throws `LiftApiError`, a response that breaks
 * the contract throws `LiftContractError`, and network failures come through as fetch throws them.
 * Later routes get methods as they ship (an additive change).
 */
export function createLiftClient(options: LiftClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const fetcher: typeof globalThis.fetch =
    options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  function url(path: string, query?: Query): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) params.set(key, String(value));
    }
    const search = params.toString();
    return `${baseUrl}${path}${search ? `?${search}` : ""}`;
  }

  /** `bearer` replaces the client's token for one call: the CLI login's poll secret. */
  function headers(extra: Record<string, string>, bearer = options.token): Record<string, string> {
    return bearer ? { ...extra, Authorization: `Bearer ${bearer}` } : extra;
  }

  async function send(
    method: string,
    path: string,
    init: { query?: Query; body?: unknown; bearer?: string },
  ) {
    const hasBody = init.body !== undefined;
    const response = await fetcher(url(path, init.query), {
      method,
      headers: headers(
        hasBody
          ? { Accept: "application/json", "Content-Type": "application/json" }
          : { Accept: "application/json" },
        init.bearer,
      ),
      body: hasBody ? JSON.stringify(init.body) : undefined,
    });
    if (!response.ok) throw await errorFrom(response);
    return response;
  }

  async function call<S extends z.ZodType>(
    method: string,
    path: string,
    schema: S,
    init: { query?: Query; body?: unknown; bearer?: string } = {},
  ): Promise<z.output<S>> {
    const response = await send(method, path, init);
    return check(schema, await response.text(), method, path, response.status);
  }

  async function callVoid(method: string, path: string, init: { body?: unknown } = {}) {
    const response = await send(method, path, init);
    await response.body?.cancel();
  }

  async function* stream(path: string, options: StreamOptions = {}) {
    const requestHeaders = headers({ Accept: "text/event-stream" });
    if (options.lastEventId) requestHeaders[LAST_EVENT_ID_HEADER] = options.lastEventId;
    const response = await fetcher(url(path), {
      method: "GET",
      headers: requestHeaders,
      signal: options.signal,
    });
    if (!response.ok) throw await errorFrom(response);
    if (!response.body) {
      throw new LiftContractError(
        "GET",
        path,
        response.status,
        new Error("The stream has no body"),
      );
    }
    yield* readSse(response.body);
  }

  /** A POST whose answer is an event stream: Ask Lift's reply. */
  async function* streamPost(path: string, body: unknown, signal?: AbortSignal) {
    const response = await fetcher(url(path), {
      method: "POST",
      headers: headers({ Accept: "text/event-stream", "Content-Type": "application/json" }),
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) throw await errorFrom(response);
    if (!response.body) {
      throw new LiftContractError(
        "POST",
        path,
        response.status,
        new Error("The stream has no body"),
      );
    }
    yield* readSse(response.body);
  }

  /** Ask Lift's reply, event by event. Events this version doesn't know are left out. */
  async function* askLift(
    projectId: string,
    body: z.input<typeof SendAgentMessageBody>,
    options: { signal?: AbortSignal } = {},
  ): AsyncGenerator<ChatStreamEvent> {
    const path = `/projects/${segment(projectId)}/agent/messages`;
    for await (const message of streamPost(path, body, options.signal)) {
      if (message.event === "text_delta") {
        const data = check(CHAT_STREAM_EVENTS.text_delta, message.data, "POST", path);
        yield { event: "text_delta", data };
      } else if (message.event === "tool_call") {
        const data = check(CHAT_STREAM_EVENTS.tool_call, message.data, "POST", path);
        yield { event: "tool_call", data };
      } else if (message.event === "approval_required") {
        const data = check(CHAT_STREAM_EVENTS.approval_required, message.data, "POST", path);
        yield { event: "approval_required", data };
      } else if (message.event === "done") {
        yield { event: "done", data: check(CHAT_STREAM_EVENTS.done, message.data, "POST", path) };
        return;
      }
    }
  }

  async function* streamDeploymentLogs(
    deploymentId: string,
    options?: StreamOptions,
  ): AsyncGenerator<DeploymentLogStreamEvent> {
    const path = STREAM_PATHS.deploymentLogs(segment(deploymentId));
    for await (const message of stream(path, options)) {
      if (message.event === "log") {
        yield { id: message.id, event: "log", data: check(LogLine, message.data, "GET", path) };
      } else if (message.event === "end") {
        yield {
          id: message.id,
          event: "end",
          data: check(DeploymentLogEnd, message.data, "GET", path),
        };
      }
    }
  }

  async function* streamServiceLogs(
    serviceId: string,
    options?: StreamOptions,
  ): AsyncGenerator<ServiceLogStreamEvent> {
    const path = STREAM_PATHS.serviceLogs(segment(serviceId));
    for await (const message of stream(path, options)) {
      if (message.event === "log") {
        yield { id: message.id, event: "log", data: check(LogLine, message.data, "GET", path) };
      }
    }
  }

  async function* streamProjectEvents(
    projectId: string,
    options?: StreamOptions,
  ): AsyncGenerator<ProjectStreamEvent> {
    const path = STREAM_PATHS.projectEvents(segment(projectId));
    for await (const message of stream(path, options)) {
      const event = check(ProjectStreamData, message.data, "GET", path);
      if (isKnownProjectEvent(event)) yield { id: message.id, event: event.type, data: event };
    }
  }

  return {
    /** `GET /health` (public). */
    health: () => call("GET", "/health", HealthResponse),
    /** `GET /me`. */
    me: () => call("GET", "/me", User),
    /** `POST /auth/logout`. */
    logout: () => callVoid("POST", "/auth/logout"),
    /**
     * `POST /auth/session`: swaps this client's personal token (admin scope) for a browser
     * session, set as the `lift_session` cookie. For end-to-end tests.
     */
    createSession: () => call("POST", "/auth/session", CreateSessionResponse),

    github: {
      /** `GET /github/repos?query=`. */
      repos: (params: { query?: string } & ListParams = {}) =>
        call("GET", "/github/repos", GithubRepoPage, {
          query: { query: params.query, ...listQuery(params) },
        }),
      /** `GET /github/repos/:owner/:repo/branches`. */
      branches: (owner: string, repo: string, params: ListParams = {}) =>
        call("GET", `/github/repos/${segment(owner)}/${segment(repo)}/branches`, GithubBranchPage, {
          query: listQuery(params),
        }),
      /** `GET /github/repos/:owner/:repo/tree?ref=`: without `ref`, the default branch. */
      tree: (owner: string, repo: string, params: { ref?: string } = {}) =>
        call("GET", `/github/repos/${segment(owner)}/${segment(repo)}/tree`, GithubTree, {
          query: { ref: params.ref },
        }),
      /** `GET /github/repos/:owner/:repo/contents?path=&ref=`: one text file, at most 1 MB. */
      contents: (owner: string, repo: string, path: string, params: { ref?: string } = {}) =>
        call("GET", `/github/repos/${segment(owner)}/${segment(repo)}/contents`, GithubFile, {
          query: { path, ref: params.ref },
        }),
    },

    projects: {
      list: (params: ListParams = {}) =>
        call("GET", "/projects", ProjectPage, { query: listQuery(params) }),
      create: (body: z.input<typeof CreateProjectBody>) =>
        call("POST", "/projects", ProjectDetail, { body }),
      get: (projectId: string) => call("GET", `/projects/${segment(projectId)}`, ProjectDetail),
      update: (projectId: string, body: z.input<typeof UpdateProjectBody>) =>
        call("PATCH", `/projects/${segment(projectId)}`, ProjectDetail, { body }),
      delete: (projectId: string) => callVoid("DELETE", `/projects/${segment(projectId)}`),
      /** `GET /projects/:id/events`: the activity, newest first, known events only. */
      events: async (
        projectId: string,
        params: ListParams = {},
      ): Promise<CursorPage<ProjectEvent>> => {
        const page = await call("GET", `/projects/${segment(projectId)}/events`, ProjectEventPage, {
          query: listQuery(params),
        });
        return { data: page.data.filter(isKnownProjectEvent), nextCursor: page.nextCursor };
      },
      /** `GET /projects/:id/events/stream`: known events only; resume with `lastEventId`. */
      streamEvents: (projectId: string, options?: StreamOptions) =>
        streamProjectEvents(projectId, options),
      /**
       * `GET /projects/:id/usage`: vCPU-hours, GB-hours and an illustrative cost per service,
       * from the metric samples between `from` and `to` (the last 7 days by default).
       */
      usage: (projectId: string, params: { from?: string; to?: string } = {}) =>
        call("GET", `/projects/${segment(projectId)}/usage`, ProjectUsage, {
          query: { from: params.from, to: params.to },
        }),
    },

    services: {
      list: (projectId: string, params: ListParams = {}) =>
        call("GET", `/projects/${segment(projectId)}/services`, ServicePage, {
          query: listQuery(params),
        }),
      create: (projectId: string, body: z.input<typeof CreateServiceBody>) =>
        call("POST", `/projects/${segment(projectId)}/services`, Service, { body }),
      get: (serviceId: string) => call("GET", `/services/${segment(serviceId)}`, Service),
      update: (serviceId: string, body: z.input<typeof UpdateServiceBody>) =>
        call("PATCH", `/services/${segment(serviceId)}`, Service, { body }),
      delete: (serviceId: string) => callVoid("DELETE", `/services/${segment(serviceId)}`),
      /** `POST /services/:id/restart`: restarts the running container (202). */
      restart: (serviceId: string) =>
        call("POST", `/services/${segment(serviceId)}/restart`, Service),
      /**
       * `GET /services/:id/logs?since=&q=&limit=` (BE-12): what the running app printed, newest
       * `limit` lines, oldest first. With `q`, only lines containing it, ignoring case.
       */
      logs: (serviceId: string, params: { since?: string; q?: string; limit?: number } = {}) =>
        call("GET", `/services/${segment(serviceId)}/logs`, LogSnapshot, {
          query: { since: params.since, q: params.q, limit: params.limit },
        }),
      /** `GET /services/:id/logs/stream`: `log` events as the app prints them (or after `lastEventId`). */
      streamLogs: (serviceId: string, options?: StreamOptions) =>
        streamServiceLogs(serviceId, options),
      /** `GET /services/:id/metrics`: CPU, memory and network per minute, oldest first. */
      metrics: (serviceId: string, params: { window?: MetricsWindow } = {}) =>
        call("GET", `/services/${segment(serviceId)}/metrics`, ServiceMetrics, {
          query: { window: params.window },
        }),
    },

    deployments: {
      list: (serviceId: string, params: ListParams = {}) =>
        call("GET", `/services/${segment(serviceId)}/deployments`, DeploymentPage, {
          query: listQuery(params),
        }),
      /** `POST /services/:id/deployments` → 202 with the queued deployment. */
      create: (serviceId: string, body: z.input<typeof CreateDeploymentBody> = {}) =>
        call("POST", `/services/${segment(serviceId)}/deployments`, Deployment, { body }),
      get: (deploymentId: string) =>
        call("GET", `/deployments/${segment(deploymentId)}`, DeploymentDetail),
      /** `POST /deployments/:id/cancel`: while it's queued or building. */
      cancel: (deploymentId: string) =>
        call("POST", `/deployments/${segment(deploymentId)}/cancel`, Deployment),
      /** `POST /deployments/:id/rollback`: a new deployment running this one's image, no build (202). */
      rollback: (deploymentId: string) =>
        call("POST", `/deployments/${segment(deploymentId)}/rollback`, Deployment),
      /** `GET /deployments/:id/logs?tail=`: the snapshot, oldest line first. */
      /** `GET /deployments/:id/diagnosis`: the assistant's explanation of a failure (404 until then). */
      diagnosis: (deploymentId: string) =>
        call("GET", `/deployments/${segment(deploymentId)}/diagnosis`, Diagnosis),
      logs: (deploymentId: string, params: { tail?: number } = {}) =>
        call("GET", `/deployments/${segment(deploymentId)}/logs`, LogSnapshot, {
          query: { tail: params.tail },
        }),
      /** `GET /deployments/:id/logs/stream`: `log` events, then one `end`. */
      streamLogs: (deploymentId: string, options?: StreamOptions) =>
        streamDeploymentLogs(deploymentId, options),
    },

    /** BE-09: a service's variables; changes apply on its next deployment. */
    variables: {
      /** `GET /services/:id/variables`: every one, sorted by key; masked unless `reveal` (editors). */
      list: (serviceId: string, params: { reveal?: boolean } = {}) =>
        call("GET", `/services/${segment(serviceId)}/variables`, VariablePage, {
          query: { reveal: params.reveal || undefined },
        }),
      /** `PUT /services/:id/variables`: `{ variables: { KEY: value } }`; null deletes a key. */
      upsert: (serviceId: string, body: z.input<typeof UpsertVariablesBody>) =>
        call("PUT", `/services/${segment(serviceId)}/variables`, UpsertVariablesResponse, { body }),
    },

    /** BE-10: a project's Postgres database; once ready, its services get DATABASE_URL. */
    databases: {
      list: (projectId: string) =>
        call("GET", `/projects/${segment(projectId)}/databases`, DatabasePage),
      /** `POST /projects/:id/databases`: answers 202 with the database `provisioning`. */
      create: (projectId: string, body: z.input<typeof CreateDatabaseBody>) =>
        call("POST", `/projects/${segment(projectId)}/databases`, Database, { body }),
      get: (databaseId: string) => call("GET", `/databases/${segment(databaseId)}`, Database),
      /** `DELETE /databases/:id`: answers 202 with the database `deleting`. */
      delete: (databaseId: string) => call("DELETE", `/databases/${segment(databaseId)}`, Database),
      /** `GET /databases/:id/credentials` (editors): the connection string and password. */
      credentials: (databaseId: string) =>
        call("GET", `/databases/${segment(databaseId)}/credentials`, DatabaseCredentials),
    },

    /** BE-17: the live editor. Editing itself goes through the collab server, not the API. */
    editor: {
      /** `GET /services/:id/editor/tree?ref=`: without `ref`, the service's branch. */
      tree: (serviceId: string, params: { ref?: string } = {}) =>
        call("GET", `/services/${segment(serviceId)}/editor/tree`, EditorTree, {
          query: { ref: params.ref },
        }),
      /**
       * `POST /services/:id/editor/session`: a collab token for one file, which the first open
       * loads from GitHub. Ask again for each connection: the token lasts 10 minutes.
       */
      session: (serviceId: string, body: z.input<typeof EditorSessionBody>) =>
        call("POST", `/services/${segment(serviceId)}/editor/session`, EditorSession, { body }),
      /** BE-18 `GET /services/:id/editor/changes`: every file with a draft, at once. */
      changes: (serviceId: string) =>
        call("GET", `/services/${segment(serviceId)}/editor/changes`, EditorChangePage),
      /**
       * `POST /services/:id/editor/commit`: commits the drafts (or `paths`) to the branch as you,
       * and deploys the commit. A 409 lists the files that changed on GitHub in `fields`.
       */
      commit: (serviceId: string, body: z.input<typeof EditorCommitBody>) =>
        call("POST", `/services/${segment(serviceId)}/editor/commit`, EditorCommitResponse, {
          body,
        }),
      /** `POST /services/:id/editor/discard`: reloads the drafts (or `paths`) from the branch. */
      discard: (serviceId: string, body: z.input<typeof EditorDiscardBody> = {}) =>
        call("POST", `/services/${segment(serviceId)}/editor/discard`, EditorDiscardResponse, {
          body,
        }),
      /**
       * `POST /services/:id/editor/suggestions`: the assistant's rewrite of the selected code.
       * Nothing changes until the editor applies it (up to a minute).
       */
      suggest: (serviceId: string, body: z.input<typeof EditSuggestionBody>) =>
        call("POST", `/services/${segment(serviceId)}/editor/suggestions`, EditSuggestion, {
          body,
        }),
    },

    /** BE-15: a project's members; only its owner adds, changes and removes them. */
    members: {
      /** `GET /projects/:id/members`: everyone at once, the owner first. */
      list: (projectId: string) =>
        call("GET", `/projects/${segment(projectId)}/members`, ProjectMemberPage),
      /** `POST /projects/:id/members`: by GitHub login; they must have signed in to Lift once. */
      add: (projectId: string, body: z.input<typeof AddMemberBody>) =>
        call("POST", `/projects/${segment(projectId)}/members`, ProjectMember, { body }),
      /** `PATCH /projects/:id/members/:userId`: editor or viewer. */
      update: (projectId: string, userId: string, body: z.input<typeof UpdateMemberBody>) =>
        call("PATCH", `/projects/${segment(projectId)}/members/${segment(userId)}`, ProjectMember, {
          body,
        }),
      /** `DELETE /projects/:id/members/:userId`. */
      remove: (projectId: string, userId: string) =>
        callVoid("DELETE", `/projects/${segment(projectId)}/members/${segment(userId)}`),
    },

    /** BE-14: your personal tokens (`lift_pat_…`). */
    tokens: {
      /** `GET /tokens`: newest first, revoked ones included; never a token's plaintext. */
      list: (params: ListParams = {}) =>
        call("GET", "/tokens", ApiTokenPage, { query: listQuery(params) }),
      /** `POST /tokens`: the answer is the only place the token's plaintext ever appears. */
      create: (body: z.input<typeof CreateTokenBody>) =>
        call("POST", "/tokens", CreatedApiToken, { body }),
      /** `DELETE /tokens/:id`: the token stops working at once. */
      revoke: (tokenId: string) => callVoid("DELETE", `/tokens/${segment(tokenId)}`),
    },

    /**
     * BE-14: `lift login` through the browser. The CLI starts a login and opens its `verifyUrl`;
     * the user approves the code in the dashboard; the CLI polls until it gets its token.
     */
    cliLogins: {
      /** `POST /auth/cli` (public): the code to show, the page to open and the poll secret. */
      start: () => call("POST", "/auth/cli", StartCliLoginResponse),
      /**
       * `GET /auth/cli/:code` (public), with the poll secret as the bearer for this call only:
       * `pending` until the user decides, then `approved` with a new token, which comes once.
       */
      poll: (code: string, pollSecret: string) =>
        call("GET", `/auth/cli/${segment(code)}`, PollCliLoginResponse, { bearer: pollSecret }),
      /** `POST /auth/cli/:code/approve`: the signed-in user lets that CLI sign in as them. */
      approve: (code: string) =>
        call("POST", `/auth/cli/${segment(code)}/approve`, CliLoginDecisionResponse),
      /** `POST /auth/cli/:code/deny`. */
      deny: (code: string) =>
        call("POST", `/auth/cli/${segment(code)}/deny`, CliLoginDecisionResponse),
    },

    /** BE-19 and BE-20: the assistant's deployment plan for a repo, and applying it. */
    plans: {
      /** `POST /agent/plans`: the assistant reads the repo and plans it (up to 60 seconds). */
      create: (body: z.input<typeof CreatePlanBody>) =>
        call("POST", "/agent/plans", OnboardingPlan, { body }),
      /** `GET /agent/plans/:id`: a plan you asked for. */
      get: (planId: string) => call("GET", `/agent/plans/${segment(planId)}`, OnboardingPlan),
      /** `POST /agent/plans/:id/apply`: creates what the plan says, then the first deployment. */
      apply: (planId: string, body: z.input<typeof ApplyPlanBody>) =>
        call("POST", `/agent/plans/${segment(planId)}/apply`, ApplyPlanResponse, { body }),
    },

    /** Ask Lift (AI-08, read-only): questions about a project, answered from its status and logs. */
    chat: {
      /** `GET /projects/:id/agent/messages`: your newest conversation here, its last 20 messages. */
      conversation: (projectId: string) =>
        call("GET", `/projects/${segment(projectId)}/agent/messages`, AgentConversation),
      /**
       * `POST /projects/:id/agent/messages`: asks a question, and yields the answer as it comes:
       * text, the look-ups it makes, and `done` with the saved conversation's ID.
       */
      send: askLift,
      /** `POST /agent/actions/:id/approve`: runs a proposal as you (editors); the card's new state. */
      approve: (actionId: string) =>
        call("POST", `/agent/actions/${segment(actionId)}/approve`, ChatAction),
      /** `POST /agent/actions/:id/reject`: declines a proposal; nothing runs. */
      reject: (actionId: string) =>
        call("POST", `/agent/actions/${segment(actionId)}/reject`, ChatAction),
    },

    /** BE-22: a service's addresses, Lift's generated one and custom domains. */
    domains: {
      /** `GET /services/:id/domains`: the generated domain first, then custom ones. */
      list: (serviceId: string) =>
        call("GET", `/services/${segment(serviceId)}/domains`, DomainPage),
      /** `POST /services/:id/domains`: a custom domain, `pending` until its DNS is verified. */
      create: (serviceId: string, body: z.input<typeof CreateDomainBody>) =>
        call("POST", `/services/${segment(serviceId)}/domains`, Domain, { body }),
      /**
       * `POST /domains/:id/verify`: checks the domain's DNS points at the service; once it does,
       * it's `active` and the running app starts answering on it (409 says what DNS shows).
       */
      verify: (domainId: string) => call("POST", `/domains/${segment(domainId)}/verify`, Domain),
      /** `DELETE /domains/:id`: a custom domain only; the app stops answering on it. */
      delete: (domainId: string) => callVoid("DELETE", `/domains/${segment(domainId)}`),
    },

    /** Absolute URLs for things the browser opens itself: EventSource, the sign-in redirect. */
    urls: {
      githubSignIn: (next?: string) => url("/auth/github/start", { next }),
      deploymentLogStream: (deploymentId: string) =>
        url(STREAM_PATHS.deploymentLogs(segment(deploymentId))),
      serviceLogStream: (serviceId: string) => url(STREAM_PATHS.serviceLogs(segment(serviceId))),
      projectEventStream: (projectId: string) =>
        url(STREAM_PATHS.projectEvents(segment(projectId))),
    },
  };
}

export type LiftClient = ReturnType<typeof createLiftClient>;

/** Parses `text` as JSON and checks it, throwing LiftContractError on any mismatch. */
function check<S extends z.ZodType>(
  schema: S,
  text: string,
  method: string,
  path: string,
  status = 200,
): z.output<S> {
  let body: unknown;
  try {
    body = text === "" ? undefined : JSON.parse(text);
  } catch (error) {
    throw new LiftContractError(method, path, status, error);
  }
  const result = schema.safeParse(body);
  if (!result.success) throw new LiftContractError(method, path, status, result.error);
  return result.data;
}

/** Builds a LiftApiError from an error response, problem+json or not. */
async function errorFrom(response: Response): Promise<LiftApiError> {
  const text = await response.text().catch(() => "");
  let body: unknown;
  try {
    body = text === "" ? undefined : JSON.parse(text);
  } catch {
    body = undefined;
  }
  const problem = Problem.safeParse(body);
  if (problem.success) return new LiftApiError(problem.data);

  const partial = PartialProblem.safeParse(body);
  if (partial.success) {
    const { type, title, detail, fields } = partial.data;
    return new LiftApiError({
      type: type ?? "about:blank",
      title,
      status: response.status,
      detail: detail ?? title,
      code: codeForStatus(response.status),
      ...(fields ? { fields } : {}),
    });
  }
  return LiftApiError.fromStatus(response.status, response.statusText);
}

/** One Server-Sent Event. `id` is the last ID the stream set, as EventSource reports it. */
export interface SseMessage {
  id: string | null;
  event: string;
  data: string;
}

/**
 * Reads a `text/event-stream` body (the WHATWG format: `event:`, `data:`, `id:`, comment lines
 * starting with `:`). Works over fetch in Node and the browser, unlike EventSource, which can't
 * send an Authorization header.
 */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseMessage> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let lastEventId: string | null = null;
  let eventName = "";
  let data: string[] = [];
  let finished = false;
  try {
    while (!finished) {
      const chunk = await reader.read();
      finished = chunk.done;
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        const raw = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
        if (line === "") {
          if (data.length > 0) {
            yield { id: lastEventId, event: eventName || "message", data: data.join("\n") };
          }
          eventName = "";
          data = [];
        } else if (!line.startsWith(":")) {
          const colon = line.indexOf(":");
          const field = colon === -1 ? line : line.slice(0, colon);
          const rawValue = colon === -1 ? "" : line.slice(colon + 1);
          const value = rawValue.startsWith(" ") ? rawValue.slice(1) : rawValue;
          if (field === "event") eventName = value;
          else if (field === "data") data.push(value);
          else if (field === "id" && !value.includes("\0")) lastEventId = value;
        }
        newline = buffer.indexOf("\n");
      }
    }
  } finally {
    // Stopping early (break, an error) closes the connection.
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
