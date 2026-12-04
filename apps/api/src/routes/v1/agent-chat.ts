import {
  AgentActionId,
  type AgentChatEnd,
  AgentConversation,
  ChatAction,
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
import { decideAction } from "../../services/agent-actions";
import {
  ANSWER_MAX_CHARS,
  conversationOf,
  createChatSession,
  findChatSession,
  historyOf,
  lastMessages,
  proposeAction,
  readAgentLines,
  saveMessage,
} from "../../services/agent-chat";
import type { AgentClient } from "../../services/agent-client";
import type { SecretBox } from "../../services/crypto";
import type { Github } from "../../services/github";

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
  github: Github;
  secretBox: SecretBox | null;
  appsDomain: string;
  heartbeatMs?: number;
}> = async (app, { agent, github, secretBox, appsDomain, heartbeatMs = ASK_HEARTBEAT_MS }) => {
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
        const proposed: string[] = [];
        let end: AgentChatEnd | null = null;
        try {
          for await (const line of readAgentLines(stream, request.log, sse.signal)) {
            if (line.event === "text_delta") {
              answer += line.data.text;
              await sse.send({ event: "text_delta", data: JSON.stringify(line.data) });
            } else if (line.event === "tool_call") {
              tools.set(line.data.id, line.data);
              await sse.send({ event: "tool_call", data: JSON.stringify(line.data) });
            } else if (line.event === "proposal") {
              // Only a record: nothing runs until an editor approves it.
              const card = await proposeAction(app.db, {
                sessionId,
                projectId,
                proposal: line.data,
              });
              proposed.push(card.actionId);
              await sse.send({ event: "approval_required", data: JSON.stringify(card) });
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
            answer.trim() !== "" || tools.size > 0 || proposed.length > 0
              ? await saveMessage(app.db, {
                  sessionId,
                  role: "assistant",
                  content: {
                    text: answer.slice(0, ANSWER_MAX_CHARS),
                    tools: [...tools.values()],
                    outcome: ended.outcome,
                    actions: proposed,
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

  const ActionParams = z.object({ actionId: AgentActionId });
  for (const decision of ["approve", "reject"] as const) {
    app.post(
      `/agent/actions/:actionId/${decision}`,
      {
        // A proposal from your own conversation; the handler checks you're an editor.
        config: { agent: false },
        schema: {
          summary:
            decision === "approve"
              ? "Approve one of Ask Lift's proposals: it runs now, as you (editors)"
              : "Reject one of Ask Lift's proposals: nothing runs",
          description:
            "Only a proposal from your own conversation, still within its 10 minutes, and once. The answer is its card as it now stands: `completed` with what it started, or `failed` with why.",
          tags: ["agent"],
          params: ActionParams,
          response: { 200: ChatAction },
        },
      },
      async (request) => {
        const user = requireUser(request);
        return decideAction(
          {
            db: app.db,
            redis: app.redis,
            queues: app.queues,
            log: request.log,
            github,
            secretBox,
            appsDomain,
          },
          { actionId: request.params.actionId, user, approve: decision === "approve" },
        );
      },
    );
  }
};
