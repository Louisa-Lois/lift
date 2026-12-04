"use client";

import {
  type AgentMessage,
  type ChatAction,
  type ChatOutcome,
  type ChatToolCall,
  isLiftApiError,
} from "@lift/shared";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";

/** One message in the drawer: a question, or an answer and what Lift looked at for it. */
export interface ChatEntry {
  key: string;
  role: "user" | "assistant";
  text: string;
  tools: ChatToolCall[];
  /** The answer's approval cards: what Lift proposes, and where each one stands. */
  actions: ChatAction[];
  /** The answer is still coming. */
  streaming: boolean;
  /** How an answer ended when it didn't simply answer, with why in words. */
  outcome?: ChatOutcome;
  detail?: string;
}

const fromSaved = (message: AgentMessage): ChatEntry => ({
  key: message.id,
  role: message.role,
  text: message.text,
  tools: message.tools,
  actions: message.actions,
  streaming: false,
});

/** The same look-up's newer state replaces its chip; a new one goes at the end. */
function upsert(tools: ChatToolCall[], call: ChatToolCall): ChatToolCall[] {
  const index = tools.findIndex((tool) => tool.id === call.id);
  if (index === -1) return [...tools, call];
  return tools.map((tool, i) => (i === index ? call : tool));
}

let localKeys = 0;
const localKey = (prefix: string) => `${prefix}-${++localKeys}`;

/**
 * Ask Lift's conversation for one project (AI-08, read-only): the saved one, loaded the first
 * time the drawer opens, then each question's answer as it streams in. One question at a time;
 * `stop` cancels the answer, and `startOver` begins a new conversation.
 */
export function useAskLift(projectId: string | null, enabled: boolean) {
  const conversation = useQuery({
    queryKey: queryKeys.agentConversation(projectId ?? ""),
    queryFn: () => api.chat.conversation(projectId ?? ""),
    enabled: projectId !== null && enabled,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const loadedFor = useRef<string | null>(null);

  // Another project: another conversation.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it runs when the project changes
  useEffect(() => {
    abort.current?.abort();
    loadedFor.current = null;
    setSessionId(null);
    setEntries([]);
  }, [projectId]);

  // The saved conversation, once per project, unless a question has already started a new one.
  useEffect(() => {
    if (!projectId || !conversation.data || loadedFor.current === projectId) return;
    loadedFor.current = projectId;
    const saved = conversation.data;
    setSessionId((current) => current ?? saved.sessionId);
    setEntries((current) => (current.length > 0 ? current : saved.messages.map(fromSaved)));
  }, [projectId, conversation.data]);

  const ask = useCallback(
    async (question: string) => {
      const text = question.trim();
      if (!projectId || text === "" || abort.current) return;
      const controller = new AbortController();
      abort.current = controller;
      loadedFor.current = projectId;
      setBusy(true);
      const answerKey = localKey("answer");
      setEntries((current) => [
        ...current,
        { key: localKey("question"), role: "user", text, tools: [], actions: [], streaming: false },
        { key: answerKey, role: "assistant", text: "", tools: [], actions: [], streaming: true },
      ]);
      const update = (change: (entry: ChatEntry) => ChatEntry) =>
        setEntries((current) =>
          current.map((entry) => (entry.key === answerKey ? change(entry) : entry)),
        );
      try {
        const body = sessionId ? { sessionId, text } : { text };
        for await (const event of api.chat.send(projectId, body, { signal: controller.signal })) {
          if (event.event === "text_delta") {
            update((entry) => ({ ...entry, text: entry.text + event.data.text }));
          } else if (event.event === "tool_call") {
            update((entry) => ({ ...entry, tools: upsert(entry.tools, event.data) }));
          } else if (event.event === "approval_required") {
            const card = event.data;
            update((entry) => ({ ...entry, actions: [...entry.actions, card] }));
          } else {
            setSessionId(event.data.sessionId);
            const { outcome, detail } = event.data;
            update((entry) => ({
              ...entry,
              streaming: false,
              ...(outcome === "answered" ? {} : { outcome, ...(detail ? { detail } : {}) }),
            }));
          }
        }
      } catch (error) {
        const stopped = controller.signal.aborted;
        const detail = stopped
          ? "Stopped."
          : isLiftApiError(error)
            ? error.detail
            : "Lift couldn't answer. Check your connection and try again.";
        update((entry) => ({ ...entry, outcome: stopped ? "stopped" : "failed", detail }));
      } finally {
        update((entry) => ({ ...entry, streaming: false }));
        abort.current = null;
        setBusy(false);
      }
    },
    [projectId, sessionId],
  );

  const stop = useCallback(() => abort.current?.abort(), []);

  /** Puts a card's new state wherever it shows. */
  const replaceAction = useCallback((card: ChatAction) => {
    setEntries((current) =>
      current.map((entry) =>
        entry.actions.some((action) => action.actionId === card.actionId)
          ? {
              ...entry,
              actions: entry.actions.map((action) =>
                action.actionId === card.actionId ? card : action,
              ),
            }
          : entry,
      ),
    );
  }, []);

  /**
   * Approves or rejects a proposal. While it runs the card shows `approved`; then it shows what
   * came of it. If the API refuses (expired, already decided), the card shows why.
   */
  const decide = useCallback(
    async (card: ChatAction, approve: boolean) => {
      replaceAction({ ...card, status: approve ? "approved" : card.status });
      try {
        replaceAction(await (approve ? api.chat.approve : api.chat.reject)(card.actionId));
      } catch (error) {
        const detail = isLiftApiError(error)
          ? error.detail
          : "Lift couldn't reach the server. Try again.";
        const expired = isLiftApiError(error) && /expired/i.test(error.detail);
        replaceAction({ ...card, status: expired ? "expired" : card.status, detail });
      }
    },
    [replaceAction],
  );

  const startOver = useCallback(() => {
    abort.current?.abort();
    setSessionId(null);
    setEntries([]);
  }, []);

  return {
    entries,
    ask,
    stop,
    decide,
    startOver,
    busy,
    loading: enabled && projectId !== null && conversation.isPending,
    loadError: conversation.isError,
  };
}

export type AskLiftChat = ReturnType<typeof useAskLift>;
