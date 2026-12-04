import { INTERNAL_ROUTES } from "@lift/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireBearer } from "../../plugins/worker-auth";
import { storeSamples } from "../../services/metrics";

/** The worker's samples (INF-09), every 15 seconds; never in the OpenAPI document. */
export const internalMetricRoutes: FastifyPluginAsyncZod<{
  workerToken: string | undefined;
}> = async (app, { workerToken }) => {
  requireBearer(app, workerToken, "WORKER_TOKEN");
  const { metrics } = INTERNAL_ROUTES;
  app.post(
    metrics.path(),
    { schema: { hide: true, body: metrics.body, response: { 200: metrics.response } } },
    async (request) => ({ accepted: await storeSamples(app.db, request.body.samples) }),
  );
};
