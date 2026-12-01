"use client";

import { isLiftApiError, type LogEntry } from "@lift/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { appendLines } from "@/lib/log-buffer";
import { reconnectDelay, wait } from "@/lib/reconnect";
import type { LogStreamState } from "./use-log-stream";

/** How many recent lines the Logs tab starts with, and the most a search shows. */
export const RUNTIME_LINES = 500;
/** Lines are applied at most this often, so a busy app renders a few times a second, not per line. */
const FLUSH_MS = 100;

/**
 * A service's runtime logs, live (FE-09): the newest lines first, then what the app prints as it
 * runs. When the connection drops it reconnects after 1, 2, 5, then 10 seconds, resuming after
 * the last line it holds (Last-Event-ID), so no line shows twice and none is missed.
 */
export function useServiceLogs(serviceId: string): { lines: LogEntry[]; state: LogStreamState } {
  const [lines, setLines] = useState<LogEntry[]>([]);
  const [state, setState] = useState<LogStreamState>("connecting");

  useEffect(() => {
    const controller = new AbortController();
    let pending: LogEntry[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastId: string | undefined;
    const flush = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      const batch = pending;
      pending = [];
      if (batch.length > 0) setLines((current) => appendLines(current, batch));
    };

    setLines([]);
    setState("connecting");

    void (async () => {
      for (let attempt = 0; !controller.signal.aborted; ) {
        try {
          // The newest lines first; the stream then starts after the last one.
          if (lastId === undefined) {
            const snapshot = await api.services.logs(serviceId, { limit: RUNTIME_LINES });
            if (controller.signal.aborted) return;
            setLines((current) => appendLines(current, snapshot.data));
            lastId = snapshot.data.at(-1)?.id;
          }
          setState("live");
          const messages = api.services.streamLogs(serviceId, {
            signal: controller.signal,
            ...(lastId ? { lastEventId: lastId } : {}),
          });
          for await (const message of messages) {
            attempt = 0;
            if (!message.id) continue;
            pending.push({ id: message.id, ...message.data });
            lastId = message.id;
            timer ??= setTimeout(flush, FLUSH_MS);
          }
          // Closed (the API restarted): reconnect.
        } catch (error) {
          if (controller.signal.aborted) return;
          // Gone, or no longer ours to see: nothing to follow.
          if (isLiftApiError(error) && [401, 403, 404].includes(error.status)) {
            flush();
            setState("ended");
            return;
          }
        }
        if (controller.signal.aborted) return;
        flush();
        setState("reconnecting");
        await wait(reconnectDelay(attempt), controller.signal);
        attempt += 1;
      }
    })();

    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [serviceId]);

  return { lines, state };
}

/** The newest lines containing `query`, ignoring case, among the last 20,000; off while it's empty. */
export function useServiceLogSearch(serviceId: string, query: string) {
  return useQuery({
    queryKey: ["service-logs", serviceId, query],
    queryFn: () => api.services.logs(serviceId, { q: query, limit: RUNTIME_LINES }),
    enabled: query !== "",
  });
}
