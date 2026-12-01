import { REDIS_STREAMS } from "@lift/shared";
import type { Redis } from "ioredis";
import type { Docker, LogStart } from "./docker";
import { createStreamSink, variableSecrets } from "./log-sink";
import type { Logger } from "./logger";

/** How often the shipper looks for app containers that started or stopped. */
export const RUNTIME_SYNC_MS = 5_000;
/** A container Lift hasn't shipped before starts from its last lines, not its whole history. */
export const FIRST_ATTACH_TAIL = 200;
/** How many of a service's newest entries a restarted worker searches for a container's last line. */
const RESUME_SCAN = 2_000;
/**
 * Variables every container has whose values aren't secrets. Scrubbing them would turn ordinary
 * lines ("PATH is …", "Listening on https://…") into stars.
 */
const NOT_SECRET = new Set([
  "PATH",
  "HOME",
  "HOSTNAME",
  "PORT",
  "NODE_ENV",
  "LIFT_SERVICE_ID",
  "LIFT_DEPLOYMENT_ID",
  "LIFT_PUBLIC_URL",
]);

export interface RuntimeLogShipper {
  /** Follows each running app container not followed yet, and lets go of the ones that are gone. */
  sync(): Promise<void>;
  /** Syncs now, then every few seconds. */
  start(): void;
  /** Stops following and sends what's queued. */
  stop(): Promise<void>;
  /** The containers being followed. */
  following(): string[];
}

interface AppLabels {
  serviceId: string;
  deploymentId: string;
}

/**
 * The log half of INF-09: what running apps print goes to `logs:svc:{serviceId}`, where the API's
 * runtime logs routes (BE-12) read it.
 *
 * Every few seconds it lists Lift's app containers (label `lift.service`) and follows each running
 * one through Docker. Lines are written as `runtime` entries with Docker's own timestamps and the
 * deployment they came from, scrubbed of the container's variable values and cut at 8 KB, like the
 * deploy log. A restarted worker resumes each container just after the last line it shipped from
 * it, so nothing is lost or shown twice; a container it never shipped starts from its last lines.
 */
export function createRuntimeLogShipper(deps: {
  docker: Docker;
  redis: Redis;
  log: Logger;
  intervalMs?: number;
}): RuntimeLogShipper {
  const followed = new Map<string, { controller: AbortController; done: Promise<void> }>();
  let timer: NodeJS.Timeout | undefined;
  let syncing: Promise<void> | null = null;

  async function sync(): Promise<void> {
    let containers: Awaited<ReturnType<Docker["listContainers"]>>;
    try {
      containers = await deps.docker.listContainers(["lift.service"]);
    } catch (error) {
      deps.log.warn({ err: error }, "couldn't list app containers to follow their logs");
      return;
    }
    const running = new Map<string, AppLabels>();
    for (const container of containers) {
      const serviceId = container.Labels["lift.service"];
      const deploymentId = container.Labels["lift.deployment"];
      if (container.State === "running" && serviceId && deploymentId) {
        running.set(container.Id, { serviceId, deploymentId });
      }
    }
    for (const [id, follow] of followed) {
      if (running.has(id)) continue;
      follow.controller.abort();
      followed.delete(id);
    }
    for (const [id, labels] of running) {
      if (!followed.has(id)) attach(id, labels);
    }
  }

  function attach(containerId: string, labels: AppLabels): void {
    const controller = new AbortController();
    const done = ship(containerId, labels, controller.signal)
      .catch((error) => {
        if (!controller.signal.aborted) {
          deps.log.warn(
            { err: error, containerId, serviceId: labels.serviceId },
            "stopped following an app's logs; the next sync tries again",
          );
        }
      })
      .finally(() => {
        // The container stopped (or failed): forget it, so the next sync can follow it again.
        if (followed.get(containerId)?.controller === controller) followed.delete(containerId);
      });
    followed.set(containerId, { controller, done });
  }

  async function ship(containerId: string, labels: AppLabels, signal: AbortSignal): Promise<void> {
    const stream = REDIS_STREAMS.serviceLogs;
    const key = stream.key(labels.serviceId);
    const from = await startOf(key, labels.deploymentId);
    const details = await deps.docker.inspectContainer(containerId);
    // Gone already, while Redis and Docker answered.
    if (signal.aborted || !details) return;
    const sink = createStreamSink(
      deps.redis,
      { key, maxLength: stream.maxLength },
      {
        secrets: variableSecrets(secretValues(details?.Config?.Env ?? [])),
        log: deps.log,
        fields: { deployment: labels.deploymentId },
        context: { serviceId: labels.serviceId },
      },
    );
    try {
      for await (const line of deps.docker.followLogs(containerId, from, signal)) {
        sink.write("runtime", line.line, line.ts);
      }
    } finally {
      await sink.flush();
    }
  }

  /** Just after this deployment's last shipped line, or its last lines when it has none. */
  async function startOf(key: string, deploymentId: string): Promise<LogStart> {
    const newest = await deps.redis.xrevrange(key, "+", "-", "COUNT", RESUME_SCAN);
    for (const [, list] of newest) {
      const fields = fieldsOf(list);
      if (fields.deployment !== deploymentId) continue;
      const time = Date.parse(fields.ts ?? "");
      if (!Number.isNaN(time)) return { sinceMs: time + 1 };
    }
    return { tail: FIRST_ATTACH_TAIL };
  }

  return {
    sync,
    start() {
      const tick = () => {
        syncing ??= sync().finally(() => {
          syncing = null;
        });
      };
      tick();
      timer = setInterval(tick, deps.intervalMs ?? RUNTIME_SYNC_MS);
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      await syncing;
      const all = [...followed.values()];
      followed.clear();
      for (const follow of all) follow.controller.abort();
      await Promise.allSettled(all.map((follow) => follow.done));
    },
    following: () => [...followed.keys()],
  };
}

/** The values of `KEY=value` pairs, without the ones that are never secret. */
function secretValues(env: readonly string[]): string[] {
  return env.flatMap((pair) => {
    const equals = pair.indexOf("=");
    if (equals <= 0 || NOT_SECRET.has(pair.slice(0, equals))) return [];
    return [pair.slice(equals + 1)];
  });
}

/** Redis returns an entry's fields as `[name, value, name, value…]`. */
function fieldsOf(list: string[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (let i = 0; i + 1 < list.length; i += 2) fields[list[i] as string] = list[i + 1] as string;
  return fields;
}
