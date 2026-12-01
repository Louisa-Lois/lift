import { schema } from "@lift/db";
import {
  DeploymentId,
  DeploymentLogsQuery,
  LogSnapshot,
  REDIS_STREAMS,
  ServiceId,
  ServiceLogsQuery,
} from "@lift/shared";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { followStream, openSse, type SseConnection, startingPoint } from "../../lib/sse";
import { requireUser } from "../../plugins/auth";
import { isFinished } from "../../services/deployment-state";
import { accessDeployment } from "../../services/deployments";
import {
  compareIds,
  logSnapshot,
  readEntry,
  serviceLogSnapshot,
  storedLog,
} from "../../services/logs";
import { accessService } from "../../services/services";

const DeploymentParams = z.object({ deploymentId: DeploymentId });
const ServiceParams = z.object({ serviceId: ServiceId });
const STREAM_ID = /^\d{1,20}-\d{1,20}$/;

const endOf = (sse: SseConnection, status: string, id?: string) =>
  sse.send({ ...(id ? { id } : {}), event: "end", data: JSON.stringify({ status }) });

/**
 * BE-07: a deployment's build and deploy logs. The snapshot gives the last lines; the stream
 * replays from the start (or after `Last-Event-ID`), follows live, and ends with one `end`
 * event carrying the final status.
 *
 * BE-12: a service's runtime logs, what its running app prints. The snapshot gives the newest
 * lines or a search; the stream starts from now (or after `Last-Event-ID`) and never ends.
 */
export const logRoutes: FastifyPluginAsyncZod<{ heartbeatMs: number }> = async (
  app,
  { heartbeatMs },
) => {
  app.get(
    "/deployments/:deploymentId/logs",
    {
      schema: {
        summary: "A deployment's last log lines, oldest first",
        tags: ["logs"],
        params: DeploymentParams,
        querystring: DeploymentLogsQuery,
        response: { 200: LogSnapshot },
      },
    },
    async (request) => {
      const user = requireUser(request);
      const { deployment } = await accessDeployment(app.db, request.params.deploymentId, user.id);
      return { data: await logSnapshot(app, deployment.id, request.query.tail) };
    },
  );

  app.get(
    "/deployments/:deploymentId/logs/stream",
    {
      schema: {
        summary: "A deployment's logs, live (Server-Sent Events)",
        description:
          "`log` events from the first line (or after `Last-Event-ID`), then one `end` event with the final status.",
        tags: ["logs"],
        params: DeploymentParams,
      },
    },
    async (request, reply) => {
      const user = requireUser(request);
      const { deployment } = await accessDeployment(app.db, request.params.deploymentId, user.id);
      const key = REDIS_STREAMS.deploymentLogs.key(deployment.id);
      const lastEventId = request.headers["last-event-id"];
      const after =
        typeof lastEventId === "string" && STREAM_ID.test(lastEventId) ? lastEventId : "0-0";
      const live = (await app.redis.exists(key)) === 1;
      const sse = openSse(request, reply);
      try {
        if (!live && isFinished(deployment.status)) {
          // The stream has expired: replay the stored copy, then end.
          for (const entry of await storedLog(app.db, deployment.id)) {
            if (compareIds(entry.id, after) <= 0) continue;
            const { id, ...line } = entry;
            await sse.send({ id, event: "log", data: JSON.stringify(line) });
          }
          await endOf(sse, deployment.status);
          return;
        }
        await followStream(app.redis, {
          key,
          after,
          sse,
          heartbeatMs,
          onEntry: async (id, fields) => {
            const read = readEntry(id, fields);
            if (read?.kind === "end") {
              await endOf(sse, read.status, id);
              return false;
            }
            if (read) {
              const { id: _id, ...line } = read.entry;
              await sse.send({ id, event: "log", data: JSON.stringify(line) });
            }
            return true;
          },
          // A deployment that ended without its marker (Redis was down then) still ends here.
          onIdle: async () => {
            const [row] = await app.db
              .select({ status: schema.deployments.status })
              .from(schema.deployments)
              .where(eq(schema.deployments.id, deployment.id));
            if (!row || !isFinished(row.status)) return true;
            await endOf(sse, row.status);
            return false;
          },
        });
      } catch (error) {
        request.log.warn({ err: error }, "deployment log stream stopped");
      } finally {
        sse.end();
      }
    },
  );

  app.get(
    "/services/:serviceId/logs",
    {
      schema: {
        summary: "What a service's running app printed: its newest lines, or a search",
        description:
          "Runtime lines only, oldest first. `q` keeps lines containing it, ignoring case, among the last 20,000; `since` keeps lines printed at or after it.",
        tags: ["logs"],
        params: ServiceParams,
        querystring: ServiceLogsQuery,
        response: { 200: LogSnapshot },
      },
    },
    async (request) => {
      const user = requireUser(request);
      const { service } = await accessService(app.db, request.params.serviceId, user.id);
      return { data: await serviceLogSnapshot(app.redis, service.id, request.query) };
    },
  );

  app.get(
    "/services/:serviceId/logs/stream",
    {
      schema: {
        summary: "A service's runtime logs, live (Server-Sent Events)",
        description:
          "`log` events as the app prints them, from now, or after `Last-Event-ID`: load the snapshot first, then pass its last `id`.",
        tags: ["logs"],
        params: ServiceParams,
      },
    },
    async (request, reply) => {
      const user = requireUser(request);
      // Checked before the stream opens, so an outsider gets a plain 404.
      const { service } = await accessService(app.db, request.params.serviceId, user.id);
      const key = REDIS_STREAMS.serviceLogs.key(service.id);
      const after = await startingPoint(app.redis, key, request.headers["last-event-id"]);
      const sse = openSse(request, reply);
      try {
        await followStream(app.redis, {
          key,
          after,
          sse,
          heartbeatMs,
          onEntry: async (id, fields) => {
            const read = readEntry(id, fields);
            if (read?.kind === "line") {
              const { id: _id, ...line } = read.entry;
              await sse.send({ id, event: "log", data: JSON.stringify(line) });
            }
            return true;
          },
        });
      } catch (error) {
        request.log.warn({ err: error }, "service log stream stopped");
      } finally {
        sse.end();
      }
    },
  );
};
