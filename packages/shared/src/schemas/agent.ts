// Fields come from docs/contracts.md ("AgentSession, AgentAction") and docs/prd/03-ai-agent.md
// ("Ops chat"). Ask Lift (AI-08) settles the chat: the request, the reply stream's text, tool
// calls, approval cards and end, and the saved conversation.
import { z } from "zod";
import { AgentSessionKind, type ChatEventType } from "../enums";
import {
  AgentActionId,
  AgentMessageId,
  AgentSessionId,
  DeploymentId,
  ProjectId,
  ServiceId,
  UserId,
} from "../ids";
import { ResourceName, Timestamp } from "./common";
import { ServiceSettings } from "./service";

/** One conversation or job: one chat session per project per user, or one autofix chain. */
export const AgentSession = z.object({
  id: AgentSessionId,
  /** Null for onboarding, which happens before the project exists. */
  projectId: ProjectId.nullable(),
  userId: UserId,
  kind: AgentSessionKind,
  createdAt: Timestamp,
});
export type AgentSession = z.infer<typeof AgentSession>;

/**
 * Something the agent did or proposes to do: one tool call. Writes that need approval start as
 * `proposed` (the only status the docs name; AI-00 lists the rest).
 */
export const AgentAction = z.object({
  id: AgentActionId,
  sessionId: AgentSessionId.nullable(),
  projectId: ProjectId.nullable(),
  kind: AgentSessionKind,
  tool: z.string().min(1),
  args: z.unknown(),
  status: z.string().min(1),
  requiresApproval: z.boolean(),
  result: z.unknown(),
  createdAt: Timestamp,
});
export type AgentAction = z.infer<typeof AgentAction>;

/** The longest question Lift takes, in characters. */
export const AGENT_MESSAGE_MAX_CHARS = 4000;
/** How many earlier messages of a conversation the model reads, and the drawer shows (PRD 03). */
export const AGENT_HISTORY_MESSAGES = 20;

/**
 * `POST /projects/:id/agent/messages` → an SSE stream of the assistant's reply. Without a
 * `sessionId` it starts a new conversation; with one, it continues that conversation.
 */
export const SendAgentMessageBody = z.strictObject({
  sessionId: AgentSessionId.optional(),
  text: z.string().trim().min(1).max(AGENT_MESSAGE_MAX_CHARS),
});
export type SendAgentMessageBody = z.infer<typeof SendAgentMessageBody>;

/** Part of the answer, as the model writes it. */
export const ChatTextDelta = z.object({ text: z.string() });
export type ChatTextDelta = z.infer<typeof ChatTextDelta>;

export const CHAT_TOOL_STATUSES = ["running", "done", "failed"] as const;

/**
 * Something the assistant looked at, as the person sees it: "Read web's build log". The same `id`
 * comes first as `running`, then as `done` or `failed`.
 */
export const ChatToolCall = z.object({
  id: z.string().min(1).max(200),
  tool: z.string().min(1).max(100),
  summary: z.string().min(1).max(300),
  status: z.enum(CHAT_TOOL_STATUSES),
});
export type ChatToolCall = z.infer<typeof ChatToolCall>;

export const CHAT_OUTCOMES = ["answered", "stopped", "failed"] as const;
export const ChatOutcome = z.enum(CHAT_OUTCOMES);
export type ChatOutcome = z.infer<typeof ChatOutcome>;

/**
 * The reply's last event. `messageId` is the saved answer (null when the answer failed before it
 * said anything); `detail` says in plain words why it stopped or failed.
 */
export const ChatDone = z.object({
  sessionId: AgentSessionId,
  messageId: AgentMessageId.nullable(),
  outcome: ChatOutcome,
  detail: z.string().optional(),
});
export type ChatDone = z.infer<typeof ChatDone>;

/**
 * What Ask Lift may propose, each only ever run by the API once an editor approves it (PRD 03:
 * "writes need an editor's approval"): a rollback, a redeploy from the branch, a restart, a
 * settings change followed by a redeploy, or a Postgres database.
 */
export const CHAT_ACTION_TOOLS = [
  "rollback",
  "redeploy",
  "restart",
  "update_settings",
  "add_database",
] as const;
export const ChatActionTool = z.enum(CHAT_ACTION_TOOLS);
export type ChatActionTool = z.infer<typeof ChatActionTool>;

/** The settings a proposal may change: a few of PATCH /services/:id's, the ones that fix deploys. */
export const ProposedSettings = ServiceSettings.pick({
  port: true,
  healthcheckPath: true,
  startCommand: true,
  buildCommand: true,
  rootDir: true,
  memoryMb: true,
})
  .partial()
  .refine((settings) => Object.keys(settings).length > 0, "Change at least one setting");
export type ProposedSettings = z.infer<typeof ProposedSettings>;

/** A proposal's arguments, checked by the agent when proposing and by the API before running. */
export const ChatActionArgs = z.discriminatedUnion("tool", [
  z.strictObject({ tool: z.literal("rollback"), deploymentId: DeploymentId }),
  z.strictObject({ tool: z.literal("redeploy"), serviceId: ServiceId }),
  z.strictObject({ tool: z.literal("restart"), serviceId: ServiceId }),
  z.strictObject({
    tool: z.literal("update_settings"),
    serviceId: ServiceId,
    settings: ProposedSettings,
  }),
  // Lift offers Postgres only for now.
  z.strictObject({
    tool: z.literal("add_database"),
    type: z.literal("postgres"),
    name: ResourceName.optional(),
  }),
]);
export type ChatActionArgs = z.infer<typeof ChatActionArgs>;

/** A proposal waits this long for a decision; after it, ask again (PRD 03: up to 10 minutes). */
export const CHAT_APPROVAL_MINUTES = 10;

/** `approved` is the moment between an editor's approval and the action's end. */
export const CHAT_ACTION_STATUSES = [
  "proposed",
  "approved",
  "completed",
  "failed",
  "rejected",
  "expired",
] as const;
export const ChatActionStatus = z.enum(CHAT_ACTION_STATUSES);
export type ChatActionStatus = z.infer<typeof ChatActionStatus>;

/**
 * An approval card: what Lift proposes, in words ("Roll web back to 3f9c2a1"), with a before and
 * after for a settings change, and what came of it. `deploymentId` is the deployment it started.
 */
export const ChatAction = z.object({
  actionId: AgentActionId,
  tool: ChatActionTool,
  summary: z.string(),
  diff: z.string().optional(),
  status: ChatActionStatus,
  detail: z.string().optional(),
  deploymentId: DeploymentId.nullable(),
  expiresAt: Timestamp,
});
export type ChatAction = z.infer<typeof ChatAction>;

/** The chat reply stream: SSE event name → data. */
export const CHAT_STREAM_EVENTS = {
  text_delta: ChatTextDelta,
  tool_call: ChatToolCall,
  approval_required: ChatAction,
  tool_result: z.unknown(),
  done: ChatDone,
} as const satisfies Record<ChatEventType, z.ZodType>;

/** What the client yields for one reply; events this version doesn't know are left out. */
export type ChatStreamEvent =
  | { event: "text_delta"; data: ChatTextDelta }
  | { event: "tool_call"; data: ChatToolCall }
  | { event: "approval_required"; data: ChatAction }
  | { event: "done"; data: ChatDone };

/** One saved message: the person's question, or the assistant's answer and what it looked at. */
export const AgentMessage = z.object({
  id: AgentMessageId,
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  tools: z.array(ChatToolCall),
  /** The answer's approval cards, as they stand now. */
  actions: z.array(ChatAction).default([]),
  createdAt: Timestamp,
});
export type AgentMessage = z.infer<typeof AgentMessage>;

/**
 * `GET /projects/:id/agent/messages`: your newest conversation in the project, oldest message
 * first, at most AGENT_HISTORY_MESSAGES of them. `sessionId` is null before your first question.
 */
export const AgentConversation = z.object({
  sessionId: AgentSessionId.nullable(),
  messages: z.array(AgentMessage),
});
export type AgentConversation = z.infer<typeof AgentConversation>;

/** One earlier message, as the model reads it: words only. */
export const AgentHistoryTurn = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().max(20_000),
});
export type AgentHistoryTurn = z.infer<typeof AgentHistoryTurn>;

/** `POST /chat/:sessionId/messages` on the agent service (internal): one question, as one user. */
export const AgentChatRequest = z.strictObject({
  projectId: ProjectId,
  history: z.array(AgentHistoryTurn).max(AGENT_HISTORY_MESSAGES),
  text: z.string().trim().min(1).max(AGENT_MESSAGE_MAX_CHARS),
});
export type AgentChatRequest = z.infer<typeof AgentChatRequest>;

/** A proposal from the agent: the API stores it as an agent action and sends its card. */
export const AgentChatProposal = z.object({
  args: ChatActionArgs,
  summary: z.string().min(1).max(300),
  diff: z.string().max(2000).optional(),
});
export type AgentChatProposal = z.infer<typeof AgentChatProposal>;

/** How the agent's answer ended, before the API saves it and sends `done`. */
export const AgentChatEnd = z.object({
  outcome: ChatOutcome,
  detail: z.string().optional(),
});
export type AgentChatEnd = z.infer<typeof AgentChatEnd>;

/**
 * One line of the agent's answer to the API, as newline-delimited JSON. The API checks each line,
 * relays text and tool calls as they come, and ends with `done` once it has saved the answer.
 */
export const AgentChatLine = z.discriminatedUnion("event", [
  z.object({ event: z.literal("text_delta"), data: ChatTextDelta }),
  z.object({ event: z.literal("tool_call"), data: ChatToolCall }),
  z.object({ event: z.literal("proposal"), data: AgentChatProposal }),
  z.object({ event: z.literal("end"), data: AgentChatEnd }),
]);
export type AgentChatLine = z.infer<typeof AgentChatLine>;
