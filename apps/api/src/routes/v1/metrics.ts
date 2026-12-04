import {
  MetricsQuery,
  ProjectId,
  ProjectUsage,
  ServiceId,
  ServiceMetrics,
  UsageQuery,
} from "@lift/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { requireUser } from "../../plugins/auth";
import { accessProject } from "../../services/access";
import { projectUsage, serviceMetrics } from "../../services/metrics";
import { accessService } from "../../services/services";

/**
 * BE-13: what the worker measures (INF-09), for the Metrics tab, the usage page and Ask Lift.
 * Both only read, so viewers and the agent service may call them.
 */
export const metricRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/services/:serviceId/metrics",
    {
      schema: {
        summary: "A service's CPU, memory and network, per minute",
        description:
          "Oldest minute first. CPU is a percentage of the service's CPU limit and memory is in MB, both averaged over the minute; network is the KB received and sent in it. Minutes the service didn't run have no point.",
        tags: ["metrics"],
        params: z.object({ serviceId: ServiceId }),
        querystring: MetricsQuery,
        response: { 200: ServiceMetrics },
      },
    },
    async (request) => {
      const user = requireUser(request);
      const { service } = await accessService(app.db, request.params.serviceId, user.id);
      const { window } = request.query;
      return {
        serviceId: service.id,
        window,
        points: await serviceMetrics(app.db, service.id, window),
      };
    },
  );

  app.get(
    "/projects/:projectId/usage",
    {
      schema: {
        summary: "A project's usage and its illustrative cost",
        description:
          "Per service: vCPU-hours and GB-hours of what it's given while it ran, and a cost at illustrative prices. `from` and `to` default to the last 7 days, which is as far back as samples are kept.",
        tags: ["metrics"],
        params: z.object({ projectId: ProjectId }),
        querystring: UsageQuery,
        response: { 200: ProjectUsage },
      },
    },
    async (request) => {
      const user = requireUser(request);
      const { project } = await accessProject(app.db, request.params.projectId, user.id);
      return projectUsage(app.db, project.id, request.query);
    },
  );
};
