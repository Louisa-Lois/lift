import type { DatabaseType, Deployment, ProjectEvent, ProjectRole } from "@lift/shared";
import { CATEGORY } from "@/lib/failure-categories";

/** How many events the feed shows: the newest, kept current by the project's event stream. */
export const ACTIVITY_LIMIT = 30;

export type ActivityTone = "success" | "failed" | "progress" | "assistant" | "neutral";

export type ActivityIcon =
  | "deploy"
  | "building"
  | "starting"
  | "live"
  | "failed"
  | "canceled"
  | "service"
  | "settings"
  | "deleted"
  | "restarted"
  | "database"
  | "variables"
  | "project"
  | "joined"
  | "left"
  | "member"
  | "assistant"
  | "diagnosis"
  | "commit";

/** One line of a project's activity feed. */
export interface ActivityItem {
  icon: ActivityIcon;
  tone: ActivityTone;
  /** Who did what, in one sentence. */
  title: string;
  /** A second line: the commit, the database, the reason. Never a variable's value. */
  detail: string | null;
  /** Where the line leads, if anywhere. */
  href: string | null;
}

export interface ActivityContext {
  /** A service's name: deployment and variable events carry only its ID. */
  serviceName: (serviceId: string) => string;
  /** A member's login, for events a user caused. */
  userLogin: (userId: string) => string | undefined;
}

const DATABASES: Record<DatabaseType, string> = { postgres: "Postgres", redis: "Redis" };
const ROLES: Record<ProjectRole, string> = { owner: "owner", editor: "editor", viewer: "viewer" };
/** The assistant's tools, as "suggests …" and "Lift assistant …". */
const TOOLS: Record<string, readonly [proposed: string, completed: string]> = {
  set_variables: ["setting variables", "set variables"],
  deploy: ["a redeploy", "redeployed"],
  add_database: ["adding a database", "added a database"],
  update_service_settings: ["changing service settings", "changed service settings"],
};

const firstLine = (text: string) => text.split("\n", 1)[0]?.trim() ?? "";
const short = (sha: string) => sha.slice(0, 7);

function commitLine(deployment: Pick<Deployment, "commitSha" | "commitMessage">): string {
  const message = deployment.commitMessage ? firstLine(deployment.commitMessage) : "";
  return message ? `${short(deployment.commitSha)} ${message}` : short(deployment.commitSha);
}

const deploymentPage = (projectId: string, deploymentId: string) =>
  `/p/${projectId}/deployments/${deploymentId}`;
const servicePanel = (projectId: string, serviceId: string) =>
  `/p/${projectId}?service=${serviceId}&tab=deployments`;

/** Who caused an event, as the feed names them. */
export function actorName(event: ProjectEvent, context: ActivityContext): string {
  if (event.actorType === "agent") return "Lift assistant";
  if (event.actorType === "user" && event.actorId) {
    return context.userLogin(event.actorId) ?? "A member";
  }
  return "Lift";
}

/**
 * One sentence for each event the feed shows, or null for the ones it leaves out: a deployment
 * superseded by a newer one, a project deleted. Variable events carry keys, never values.
 */
export function describeEvent(event: ProjectEvent, context: ActivityContext): ActivityItem | null {
  const who = actorName(event, context);
  const project = event.projectId;
  switch (event.type) {
    case "deployment.created": {
      const deployment = event.data;
      return {
        icon: "deploy",
        tone: "neutral",
        title: `${who} started a deploy of ${context.serviceName(deployment.serviceId)}`,
        detail: commitLine(deployment),
        href: deploymentPage(project, deployment.id),
      };
    }
    case "deployment.status_changed": {
      const deployment = event.data;
      const name = context.serviceName(deployment.serviceId);
      const line = {
        detail: commitLine(deployment),
        href: deploymentPage(project, deployment.id),
      };
      switch (deployment.status) {
        case "building":
          return { ...line, icon: "building", tone: "progress", title: `${name} is building` };
        case "deploying":
          return { ...line, icon: "starting", tone: "progress", title: `${name} is starting` };
        case "active":
          return { ...line, icon: "live", tone: "success", title: `${name} is live` };
        case "failed":
          return {
            ...line,
            icon: "failed",
            tone: "failed",
            title: `${name} failed to deploy`,
            detail: deployment.errorMessage ? firstLine(deployment.errorMessage) : line.detail,
          };
        case "canceled":
          return {
            ...line,
            icon: "canceled",
            tone: "neutral",
            title: `${name}'s deploy was canceled`,
          };
        default:
          // Queued again, or superseded by a newer deploy: nothing worth a line.
          return null;
      }
    }
    case "service.created": {
      const { repo } = event.data;
      return {
        icon: "service",
        tone: "neutral",
        title: `${who} created ${event.data.name}`,
        detail: `${repo.owner}/${repo.name} · ${repo.branch}`,
        href: servicePanel(project, event.data.id),
      };
    }
    case "service.updated":
      return {
        icon: "settings",
        tone: "neutral",
        title: `${who} changed ${event.data.name}'s settings`,
        detail: null,
        href: servicePanel(project, event.data.id),
      };
    case "service.deleted":
      return {
        icon: "deleted",
        tone: "neutral",
        title: `${who} deleted ${event.data.name}`,
        detail: null,
        href: null,
      };
    case "service.restarted":
      return {
        icon: "restarted",
        tone: "neutral",
        title: `${who} restarted ${event.data.name}`,
        detail: null,
        href: servicePanel(project, event.data.id),
      };
    case "database.status_changed": {
      const database = event.data;
      const kind = DATABASES[database.type];
      if (database.previousStatus === null) {
        return {
          icon: "database",
          tone: "neutral",
          title: `${who} added ${kind} database ${database.name}`,
          detail: null,
          href: null,
        };
      }
      if (database.status === "ready") {
        return {
          icon: "database",
          tone: "success",
          title: `${database.name} is ready`,
          detail: `${kind} · sets ${database.envVar}`,
          href: null,
        };
      }
      if (database.status === "failed") {
        return {
          icon: "failed",
          tone: "failed",
          title: `${database.name} couldn't be created`,
          detail: kind,
          href: null,
        };
      }
      if (database.status === "deleting") {
        return {
          icon: "deleted",
          tone: "neutral",
          title: `${who} deleted ${database.name}`,
          detail: kind,
          href: null,
        };
      }
      return null;
    }
    case "variables.changed": {
      const { keys } = event.data;
      const shown =
        keys.length > 3
          ? `${keys.slice(0, 3).join(", ")} and ${keys.length - 3} more`
          : keys.join(", ");
      return {
        icon: "variables",
        tone: "neutral",
        title: `${who} set ${shown} on ${context.serviceName(event.data.serviceId)}`,
        detail: null,
        href: null,
      };
    }
    case "project.updated":
      return {
        icon: "project",
        tone: "neutral",
        title: `${who} named the project ${event.data.name}`,
        detail: null,
        href: null,
      };
    case "project.deleted":
      return null;
    case "member.changed": {
      const member = event.data;
      const login = member.user.login;
      if (member.removed) {
        return {
          icon: "left",
          tone: "neutral",
          title: `${login} left the project`,
          detail: null,
          href: null,
        };
      }
      if (member.previousRole === null) {
        return {
          icon: "joined",
          tone: "success",
          title: `${login} joined as ${ROLES[member.role]}`,
          detail: null,
          href: null,
        };
      }
      return {
        icon: "member",
        tone: "neutral",
        title: `${login} is now ${ROLES[member.role]}`,
        detail: null,
        href: null,
      };
    }
    case "agent.action_proposed": {
      const tool = TOOLS[event.data.tool];
      return {
        icon: "assistant",
        tone: "assistant",
        title: `Lift assistant suggests ${tool ? tool[0] : event.data.tool}`,
        detail: event.data.requiresApproval ? "Waiting for approval" : null,
        href: null,
      };
    }
    case "agent.action_completed": {
      const tool = TOOLS[event.data.tool];
      return {
        icon: "assistant",
        tone: "assistant",
        title: `Lift assistant ${tool ? tool[1] : `ran ${event.data.tool}`}`,
        detail: null,
        href: null,
      };
    }
    case "diagnosis.created": {
      const diagnosis = event.data;
      return {
        icon: "diagnosis",
        tone: "assistant",
        title: `Lift assistant diagnosed a failed deploy: ${CATEGORY[diagnosis.category].toLowerCase()}`,
        detail: firstLine(diagnosis.summary),
        href: deploymentPage(project, diagnosis.deploymentId),
      };
    }
    case "editor.committed": {
      const commit = event.data;
      const files = commit.paths.length === 1 ? "1 file" : `${commit.paths.length} files`;
      return {
        icon: "commit",
        tone: "neutral",
        title: `${who} committed ${files} from the editor`,
        detail: `${short(commit.commitSha)} ${firstLine(commit.message)}`,
        href: commit.deploymentId ? deploymentPage(project, commit.deploymentId) : null,
      };
    }
  }
}
