import { type Db, schema } from "@lift/db";
import {
  AGENT_HISTORY_MESSAGES,
  AgentChatLine,
  type AgentConversation,
  type AgentHistoryTurn,
  type AgentMessage,
  type ChatOutcome,
  ChatToolCall,
  newId,
} from "@lift/shared";
import { and, desc, eq } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import { z } from "zod";

/**
 * Ask Lift's conversations (the read-only part of AI-08), in the agent tables from the first
 * migration: one `agent_sessions` row (kind `chat`) per conversation, one `agent_messages` row per
 * question or answer. A conversation belongs to one person in one project; nobody else reads it.
 */

const sessions = schema.agentSessions;
const messages = schema.agentMessages;
type MessageRow = typeof messages.$inferSelect;

/** An answer is saved up to this many characters. */
export const ANSWER_MAX_CHARS = 20_000;
/** What the model reads of each earlier message, at most (AgentHistoryTurn's limit). */
const HISTORY_TURN_MAX_CHARS = 20_000;

/** What a message's `content` holds: the words, and for an answer what it looked at and how it ended. */
const StoredContent = z.object({
  text: z.string(),
  tools: z.array(ChatToolCall).default([]),
  outcome: z.string().optional(),
});
type StoredContent = { text: string; tools?: ChatToolCall[]; outcome?: ChatOutcome };

function toAgentMessage(row: MessageRow): AgentMessage {
  const content = StoredContent.safeParse(row.content);
  return {
    id: row.id as AgentMessage["id"],
    role: row.role === "assistant" ? "assistant" : "user",
    text: content.success ? content.data.text : "",
    tools: content.success ? content.data.tools : [],
    createdAt: row.createdAt.toISOString(),
  };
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
  return rows.reverse().map(toAgentMessage);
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
  return toAgentMessage(row);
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
    .filter((message) => message.text.trim() !== "")
    .map((message) => ({
      role: message.role,
      text: message.text.slice(0, HISTORY_TURN_MAX_CHARS),
    }));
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
