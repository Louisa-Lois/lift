import {
  type AgentChatEnd,
  AgentConversation,
  type ChatDone,
  type ChatToolCall,
  newId,
  ProjectId,
  SendAgentMessageBody,
} from "@lift/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { problem } from "../../lib/problem";
import { openSse } from "../../lib/sse";
import { requireUser } from "../../plugins/auth";
import { accessProject } from "../../services/access";
import {
  ANSWER_MAX_CHARS,
  conversationOf,
  createChatSession,
  findChatSession,
  historyOf,
  lastMessages,
  readAgentLines,
  saveMessage,
} from "../../services/agent-chat";
import type { AgentClient } from "../../services/agent-client";

const ProjectParams = z.object({ projectId: ProjectId });

/** While Lift is looking things up and writing nothing, a comment this often keeps the stream open. */
export const ASK_HEARTBEAT_MS = 15_000;

/**
 * Ask Lift (AI-08, the read-only part): questions about a project, answered by the agent from
 * the project's status, logs, files and activity. Anyone in the project may ask, viewers too: the
 * assistant only reads, as the person asking. Conversations are private to that person.
 */
export const agentChatRoutes: FastifyPluginAsyncZod<{
  agent: AgentClient;
  heartbeatMs?: number;
}> = async (app, { agent, heartbeatMs = ASK_HEARTBEAT_MS }) => {
  /** People with an answer on its way: one at a time each, so a double click can't pay twice. */
  const answering = new Set<string>();

  app.get(
    "/projects/:projectId/agent/messages",
    {
      config: { agent: false },
      schema: {
        summary: "Your newest Ask Lift conversation in this project",
        description:
          "Its last 20 messages, oldest first: your questions, and the answers with what Lift looked at. `sessionId` is null before your first question.",
        tags: ["agent"],
        params: ProjectParams,
        response: { 200: AgentConversation },
      },
    },
    async (request) => {
      const user = requireUser(request);
      await accessProject(app.db, request.params.projectId, user.id, "viewer");
      return conversationOf(app.db, request.params.projectId, user.id);
    },
  );

  app.post(
    "/projects/:projectId/agent/messages",
    {
      // It only reads, as the person asking, so viewers and read tokens may ask.
      config: { role: "viewer", scope: "read", agent: false },
      schema: {
        summary: "Ask Lift a question about this project (an SSE stream of the answer)",
        description:
          "Without `sessionId` it starts a new conversation. The answer streams as Server-Sent Events: `text_delta` (`{ text }`) as it's written, `tool_call` (`{ id, tool, summary, status }`) for each look-up, then `done` (`{ sessionId, messageId, outcome, detail? }`). Lift can't change anything from here.",
        tags: ["agent"],
        params: ProjectParams,
        body: SendAgentMessageBody,
      },
    },
    async (request, reply) => {
      const user = requireUser(request);
      const { projectId } = request.params;
      const { sessionId: asked, text } = request.body;
      await accessProject(app.db, projectId, user.id, "viewer");
      const existing = asked
        ? await findChatSession(app.db, { sessionId: asked, projectId, userId: user.id })
        : null;
      if (asked && !existing) {
        throw problem("not_found", "There's no conversation with that ID in this project.");
      }
      if (answering.has(user.id)) {
        throw problem(
          "conflict",
          "Lift is still answering your last question. Wait for it to finish, or stop it.",
        );
      }
      answering.add(user.id);
      try {
        const sessionId = existing?.id ?? newId("ags");
        const history = existing ? historyOf(await lastMessages(app.db, sessionId)) : [];
        const stop = new AbortController();
        // A refusal before the answer starts (a spent budget, no model) is a plain problem here.
        const stream = await agent.chat(
          user.id,
          sessionId,
          { projectId, history, text },
          stop.signal,
        );
        if (!existing)
          await createChatSession(app.db, { id: sessionId, projectId, userId: user.id });
        await saveMessage(app.db, { sessionId, role: "user", content: { text } });

        const sse = openSse(request, reply);
        // The person pressed Stop or left: stop the agent too, so the model call ends.
        sse.signal.addEventListener("abort", () => stop.abort(), { once: true });
        const heartbeat = setInterval(() => sse.comment("working"), heartbeatMs);
        let answer = "";
        const tools = new Map<string, ChatToolCall>();
        let end: AgentChatEnd | null = null;
        try {
          for await (const line of readAgentLines(stream, request.log, sse.signal)) {
            if (line.event === "text_delta") {
              answer += line.data.text;
              await sse.send({ event: "text_delta", data: JSON.stringify(line.data) });
            } else if (line.event === "tool_call") {
              tools.set(line.data.id, line.data);
              await sse.send({ event: "tool_call", data: JSON.stringify(line.data) });
            } else {
              end = line.data;
            }
          }
        } catch (error) {
          if (!sse.signal.aborted) request.log.warn({ err: error }, "Ask Lift's answer broke off");
        } finally {
          clearInterval(heartbeat);
        }

        const ended: AgentChatEnd = sse.signal.aborted
          ? { outcome: "stopped", detail: "Stopped." }
          : (end ?? { outcome: "failed", detail: "Lift stopped answering. Try again." });
        try {
          const saved =
            answer.trim() !== "" || tools.size > 0
              ? await saveMessage(app.db, {
                  sessionId,
                  role: "assistant",
                  content: {
                    text: answer.slice(0, ANSWER_MAX_CHARS),
                    tools: [...tools.values()],
                    outcome: ended.outcome,
                  },
                })
              : null;
          const done: ChatDone = {
            sessionId: sessionId as ChatDone["sessionId"],
            messageId: saved?.id ?? null,
            ...ended,
          };
          await sse.send({ event: "done", data: JSON.stringify(done) });
        } catch (error) {
          request.log.error({ err: error }, "Ask Lift couldn't save the answer");
        }
        request.log.info(
          { session: sessionId, outcome: ended.outcome, lookups: tools.size },
          "Ask Lift answered",
        );
        sse.end();
      } finally {
        answering.delete(user.id);
      }
    },
  );
};
