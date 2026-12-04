import { type Db, schema } from "@lift/db";
import {
  AGENT_HISTORY_MESSAGES,
  AgentChatLine,
  type AgentChatProposal,
  type AgentConversation,
  type AgentHistoryTurn,
  type AgentMessage,
  CHAT_APPROVAL_MINUTES,
  type ChatAction,
  ChatActionArgs,
  type ChatActionStatus,
  type ChatOutcome,
  ChatToolCall,
  newId,
} from "@lift/shared";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import { z } from "zod";

/**
 * Ask Lift's conversations (the read-only part of AI-08), in the agent tables from the first
 * migration: one `agent_sessions` row (kind `chat`) per conversation, one `agent_messages` row per
 * question or answer. A conversation belongs to one person in one project; nobody else reads it.
 */

const sessions = schema.agentSessions;
const messages = schema.agentMessages;
const actions = schema.agentActions;
type MessageRow = typeof messages.$inferSelect;
export type ActionRow = typeof actions.$inferSelect;

/** An answer is saved up to this many characters. */
export const ANSWER_MAX_CHARS = 20_000;
/** What the model reads of each earlier message, at most (AgentHistoryTurn's limit). */
const HISTORY_TURN_MAX_CHARS = 20_000;

/** What a message's `content` holds: the words, and for an answer what it looked at and how it ended. */
const StoredContent = z.object({
  text: z.string(),
  tools: z.array(ChatToolCall).default([]),
  outcome: z.string().optional(),
  /** The answer's proposals: `agent_actions` IDs, whose rows hold where each one stands. */
  actions: z.array(z.string()).default([]),
});
type StoredContent = {
  text: string;
  tools?: ChatToolCall[];
  outcome?: ChatOutcome;
  actions?: string[];
};

/** What a chat proposal's `agent_actions.args` holds: the action, and its card's words. */
export const StoredProposal = z.object({
  action: ChatActionArgs,
  summary: z.string(),
  diff: z.string().optional(),
});

/** What a decided proposal's `agent_actions.result` holds. */
const StoredResult = z.object({
  detail: z.string().optional(),
  deploymentId: z.string().nullable().optional(),
});

/** A proposal's card from its row: `proposed` turns `expired` once its 10 minutes are up. */
export function toChatAction(row: ActionRow, now = new Date()): ChatAction | null {
  const proposal = StoredProposal.safeParse(row.args);
  if (!proposal.success) return null;
  const result = StoredResult.safeParse(row.result ?? {});
  const expiresAt = new Date(row.createdAt.getTime() + CHAT_APPROVAL_MINUTES * 60_000);
  const status: ChatActionStatus =
    row.status === "proposed" && now >= expiresAt
      ? "expired"
      : ((["proposed", "approved", "completed", "failed", "rejected"].includes(row.status)
          ? row.status
          : "failed") as ChatActionStatus);
  return {
    actionId: row.id as ChatAction["actionId"],
    tool: proposal.data.action.tool,
    summary: proposal.data.summary,
    ...(proposal.data.diff ? { diff: proposal.data.diff } : {}),
    status,
    ...(result.success && result.data.detail ? { detail: result.data.detail } : {}),
    deploymentId: (result.success
      ? (result.data.deploymentId ?? null)
      : null) as ChatAction["deploymentId"],
    expiresAt: expiresAt.toISOString(),
  };
}

/** Stores the agent's proposal as a `proposed` chat action, and returns its card. */
export async function proposeAction(
  db: Db,
  input: { sessionId: string; projectId: string; proposal: AgentChatProposal },
): Promise<ChatAction> {
  const { proposal } = input;
  const [row] = await db
    .insert(actions)
    .values({
      id: newId("act"),
      sessionId: input.sessionId,
      projectId: input.projectId,
      kind: "chat",
      tool: proposal.args.tool,
      args: {
        action: proposal.args,
        summary: proposal.summary,
        ...(proposal.diff ? { diff: proposal.diff } : {}),
      },
      status: "proposed",
      requiresApproval: true,
    })
    .returning();
  const card = row ? toChatAction(row) : null;
  if (!card) throw new Error("insert returned no action");
  return card;
}

function toAgentMessage(row: MessageRow, cards: Map<string, ChatAction>): AgentMessage {
  const content = StoredContent.safeParse(row.content);
  return {
    id: row.id as AgentMessage["id"],
    role: row.role === "assistant" ? "assistant" : "user",
    text: content.success ? content.data.text : "",
    tools: content.success ? content.data.tools : [],
    actions: content.success
      ? content.data.actions.flatMap((id) => {
          const card = cards.get(id);
          return card ? [card] : [];
        })
      : [],
    createdAt: row.createdAt.toISOString(),
  };
}

/** The cards of the actions these messages proposed, by action ID. */
async function cardsFor(db: Db, rows: MessageRow[]): Promise<Map<string, ChatAction>> {
  const ids = rows.flatMap((row) => {
    const content = StoredContent.safeParse(row.content);
    return content.success ? content.data.actions : [];
  });
  if (ids.length === 0) return new Map();
  const found = await db.select().from(actions).where(inArray(actions.id, ids));
  const cards = new Map<string, ChatAction>();
  for (const row of found) {
    const card = toChatAction(row);
    if (card) cards.set(row.id, card);
  }
  return cards;
}

/** The person's conversation with this ID in this project, or null. */
export async function findChatSession(
  db: Db,
  input: { sessionId: string; projectId: string; userId: string },
) {
  const [row] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.id, input.sessionId),
        eq(sessions.projectId, input.projectId),
        eq(sessions.userId, input.userId),
        eq(sessions.kind, "chat"),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function createChatSession(
  db: Db,
  input: { id: string; projectId: string; userId: string },
): Promise<void> {
  await db.insert(sessions).values({ ...input, kind: "chat" });
}

/** A conversation's newest messages (at most 20), oldest first. */
export async function lastMessages(
  db: Db,
  sessionId: string,
  limit = AGENT_HISTORY_MESSAGES,
): Promise<AgentMessage[]> {
  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.sessionId, sessionId))
    .orderBy(desc(messages.createdAt))
    .limit(limit);
  const cards = await cardsFor(db, rows);
  return rows.reverse().map((row) => toAgentMessage(row, cards));
}

export async function saveMessage(
  db: Db,
  input: { sessionId: string; role: "user" | "assistant"; content: StoredContent },
): Promise<AgentMessage> {
  const [row] = await db
    .insert(messages)
    .values({
      id: newId("msg"),
      sessionId: input.sessionId,
      role: input.role,
      content: input.content,
    })
    .returning();
  if (!row) throw new Error("insert returned no message");
  return toAgentMessage(row, await cardsFor(db, [row]));
}

/** `GET /projects/:id/agent/messages`: the person's newest conversation here. */
export async function conversationOf(
  db: Db,
  projectId: string,
  userId: string,
): Promise<AgentConversation> {
  const [newest] = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.projectId, projectId),
        eq(sessions.userId, userId),
        eq(sessions.kind, "chat"),
      ),
    )
    .orderBy(desc(sessions.createdAt))
    .limit(1);
  if (!newest) return { sessionId: null, messages: [] };
  return {
    sessionId: newest.id as AgentConversation["sessionId"],
    messages: await lastMessages(db, newest.id),
  };
}

/** What the model reads of a conversation: the words only, each message cut to its limit. */
export function historyOf(conversation: AgentMessage[]): AgentHistoryTurn[] {
  return conversation
    .filter((message) => message.text.trim() !== "" || message.actions.length > 0)
    .map((message) => {
      // What became of each proposal, so the model knows what was approved, done or turned down.
      const outcomes = message.actions.map(
        (action) =>
          `(Proposal "${action.summary}": ${action.status}${action.detail ? `, ${action.detail}` : ""}.)`,
      );
      const text = [message.text, ...outcomes].filter((part) => part !== "").join("\n\n");
      return { role: message.role, text: text.slice(0, HISTORY_TURN_MAX_CHARS) };
    });
}

/**
 * The agent's answer, line by line (newline-delimited JSON), each checked against the contract.
 * A line that doesn't fit is skipped and logged: the person still gets the rest.
 */
export async function* readAgentLines(
  body: ReadableStream<Uint8Array>,
  log: FastifyBaseLogger,
  /** Stops reading at once (the person stopped the answer), even if the agent's stream lingers. */
  signal?: AbortSignal,
): AsyncGenerator<AgentChatLine> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += value;
    let newline = buffer.indexOf("\n");
    while (newline !== -1 || (done && buffer.trim() !== "")) {
      const line = newline === -1 ? buffer : buffer.slice(0, newline);
      buffer = newline === -1 ? "" : buffer.slice(newline + 1);
      if (line.trim() !== "") {
        let parsed: ReturnType<typeof AgentChatLine.safeParse>;
        try {
          parsed = AgentChatLine.safeParse(JSON.parse(line));
        } catch {
          parsed = AgentChatLine.safeParse(null);
        }
        if (parsed.success) yield parsed.data;
        else log.warn("Ask Lift: skipped an answer line that doesn't fit the contract");
      }
      newline = buffer.indexOf("\n");
    }
    if (done) return;
  }
}
