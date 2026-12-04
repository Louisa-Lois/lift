import { type Db, schema } from "@lift/db";
import { type ChatAction, type ChatActionArgs, isLiftApiError } from "@lift/shared";
import { and, eq, isNull } from "drizzle-orm";
import { enqueueOp } from "../jobs/enqueue";
import { problem } from "../lib/problem";
import { accessProject } from "./access";
import { type ActionRow, StoredProposal, toChatAction } from "./agent-chat";
import { requireSecretBox, type SecretBox } from "./crypto";
import { createDatabaseRows } from "./databases";
import {
  accessDeployment,
  type DeploymentDeps,
  resolveCommit,
  restartService,
  rollbackDeployment,
  startDeployment,
} from "./deployments";
import { publishEvents } from "./events";
import type { Github } from "./github";
import { type ServiceRow, serviceViews, updateServiceRows } from "./services";
import type { UserRow } from "./sessions";
import { githubTokenOf } from "./users";

/**
 * Ask Lift's proposals, decided (AI-08). The model can only propose; a proposal runs when the
 * person whose conversation it is approves it, if they're an editor, and it runs as them: the
 * same functions as the dashboard's own buttons, with the same checks. Nothing here trusts the
 * model's words: the stored arguments are checked again, and every ID must be in the project.
 */

const actions = schema.agentActions;

export interface ActionDeps extends DeploymentDeps {
  github: Github;
  secretBox: SecretBox | null;
  appsDomain: string;
}

/** What came of an approved action: words for its card, and the deployment it started. */
interface Outcome {
  detail: string;
  deploymentId: string | null;
}

/** A chat action from the person's own conversation, with its project. 404 for anyone else. */
async function ownAction(db: Db, actionId: string, userId: string): Promise<ActionRow> {
  const [found] = await db
    .select({ action: actions, owner: schema.agentSessions.userId })
    .from(actions)
    .innerJoin(schema.agentSessions, eq(schema.agentSessions.id, actions.sessionId))
    .where(and(eq(actions.id, actionId), eq(actions.kind, "chat")))
    .limit(1);
  if (!found || found.owner !== userId || !found.action.projectId) {
    throw problem("not_found", `No proposal ${actionId}.`);
  }
  return found.action;
}

/** A service of the action's project, live, that the person may change. */
async function serviceOf(db: Db, serviceId: string, projectId: string): Promise<ServiceRow> {
  const [service] = await db
    .select()
    .from(schema.services)
    .where(
      and(
        eq(schema.services.id, serviceId),
        eq(schema.services.projectId, projectId),
        isNull(schema.services.deletedAt),
      ),
    )
    .limit(1);
  if (!service) throw problem("conflict", "That service isn't in this project any more.");
  return service;
}

/** A new build of the service's branch head, started by the approved action. */
async function redeploy(
  deps: ActionDeps,
  input: { service: ServiceRow; user: UserRow; actionId: string },
): Promise<Outcome> {
  const token = githubTokenOf(deps.secretBox, input.user);
  const commit = await resolveCommit(deps.github, token, input.service);
  const row = await startDeployment(deps, {
    service: input.service,
    trigger: "agent",
    commit,
    actor: { type: "user", id: input.user.id },
    createdByActionId: input.actionId,
  });
  return {
    detail: `Deploying ${commit.sha.slice(0, 7)}.`,
    deploymentId: row?.id ?? null,
  };
}

async function run(
  deps: ActionDeps,
  input: { args: ChatActionArgs; projectId: string; user: UserRow; actionId: string },
): Promise<Outcome> {
  const { args, projectId, user, actionId } = input;
  const actor = { type: "user" as const, id: user.id };
  switch (args.tool) {
    case "rollback": {
      const { deployment } = await accessDeployment(deps.db, args.deploymentId, user.id, "editor");
      if (deployment.projectId !== projectId) {
        throw problem("conflict", "That deployment isn't in this project.");
      }
      const service = await serviceOf(deps.db, deployment.serviceId, projectId);
      const row = await rollbackDeployment(deps, { service, target: deployment, actor });
      return {
        detail: `Rolling back to ${deployment.commitSha.slice(0, 7)}.`,
        deploymentId: row.id,
      };
    }
    case "redeploy": {
      const service = await serviceOf(deps.db, args.serviceId, projectId);
      return redeploy(deps, { service, user, actionId });
    }
    case "restart": {
      const service = await serviceOf(deps.db, args.serviceId, projectId);
      const [view] = await serviceViews(deps.db, [service], deps.appsDomain);
      if (!view) throw new Error("no view of the service");
      await restartService(deps, { service, view, actor });
      return { detail: `Restarting ${service.name}.`, deploymentId: null };
    }
    case "update_settings": {
      const service = await serviceOf(deps.db, args.serviceId, projectId);
      const { event } = await updateServiceRows(deps.db, {
        service,
        actorId: user.id,
        patch: args.settings,
        appsDomain: deps.appsDomain,
      });
      await publishEvents(deps.redis, [event], deps.log);
      const changed = await serviceOf(deps.db, args.serviceId, projectId);
      const started = await redeploy(deps, { service: changed, user, actionId });
      return { ...started, detail: `Settings changed. ${started.detail}` };
    }
    case "add_database": {
      const { project } = await accessProject(deps.db, projectId, user.id, "editor");
      const { row, event } = await createDatabaseRows(deps.db, {
        project,
        type: args.type,
        name: args.name,
        actorId: user.id,
        secretBox: requireSecretBox(deps.secretBox),
      });
      await publishEvents(deps.redis, [event], deps.log);
      await enqueueOp(deps.queues, {
        op: "provision_db",
        databaseId: row.id,
        projectId: row.projectId,
        type: row.type,
      });
      return { detail: `Adding ${row.name}.`, deploymentId: null };
    }
  }
}

/**
 * `POST /agent/actions/:id/approve` and `/reject`. Only a proposal still waiting, and inside its
 * 10 minutes, can be decided, once: the status moves from `proposed` in one update, so two clicks
 * can't run it twice. An approved action that fails says why on its card.
 */
export async function decideAction(
  deps: ActionDeps,
  input: { actionId: string; user: UserRow; approve: boolean },
): Promise<ChatAction> {
  const { user } = input;
  const row = await ownAction(deps.db, input.actionId, user.id);
  const projectId = row.projectId as string;
  // Viewers may ask, but writes need an editor (PRD 01).
  await accessProject(deps.db, projectId, user.id, "editor");
  const card = toChatAction(row);
  if (!card) throw problem("conflict", "This proposal can't be read any more.");
  if (card.status === "expired") {
    throw problem("conflict", "This proposal expired. Ask Lift again if you still want it.");
  }
  if (card.status !== "proposed") {
    throw problem("conflict", `This proposal was already ${card.status}.`);
  }
  const now = new Date();
  const [claimed] = await deps.db
    .update(actions)
    .set({
      status: input.approve ? "approved" : "rejected",
      decidedByUserId: user.id,
      decidedAt: now,
    })
    .where(and(eq(actions.id, row.id), eq(actions.status, "proposed")))
    .returning();
  if (!claimed) throw problem("conflict", "This proposal was decided a moment ago.");
  if (!input.approve) return toChatAction(claimed) as ChatAction;

  const stored = StoredProposal.parse(claimed.args);
  let outcome: Outcome;
  let status: "completed" | "failed";
  try {
    outcome = await run(deps, { args: stored.action, projectId, user, actionId: row.id });
    status = "completed";
  } catch (error) {
    // The API's own refusals (nothing running to restart, a repo GitHub won't serve) are words
    // for the card; anything else is logged, and the card says to use the dashboard instead.
    if (!isLiftApiError(error)) {
      deps.log.error({ err: error, actionId: row.id }, "an approved Ask Lift action failed");
    }
    outcome = {
      detail: isLiftApiError(error)
        ? error.detail
        : "Lift couldn't do this. Try it from the dashboard.",
      deploymentId: null,
    };
    status = "failed";
  }
  const [finished] = await deps.db
    .update(actions)
    .set({ status, result: outcome })
    .where(eq(actions.id, row.id))
    .returning();
  return toChatAction(finished ?? claimed) as ChatAction;
}
