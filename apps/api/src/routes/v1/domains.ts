import { CreateDomainBody, cursorPage, Domain, DomainId, ServiceId } from "@lift/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { requireUser } from "../../plugins/auth";
import {
  accessDomain,
  addCustomDomain,
  type DnsResolver,
  listDomains,
  removeCustomDomain,
  verifyCustomDomain,
} from "../../services/domains";
import { accessService } from "../../services/services";

const ServiceParams = z.object({ serviceId: ServiceId });
const DomainParams = z.object({ domainId: DomainId });
const DomainPage = cursorPage(Domain);

/**
 * BE-22: a service's addresses (docs/prd/01-backend-api.md, "Domains"). Anyone in the project
 * sees them; editors add, verify and remove custom ones.
 */
export const domainRoutes: FastifyPluginAsyncZod<{ appsDomain: string; dns: DnsResolver }> = async (
  app,
  { appsDomain, dns },
) => {
  const deps = () => ({
    db: app.db,
    redis: app.redis,
    queues: app.queues,
    log: app.log,
    dns,
    appsDomain,
  });

  app.get(
    "/services/:serviceId/domains",
    {
      schema: {
        summary: "A service's domains: the generated one, then custom ones",
        tags: ["domains"],
        params: ServiceParams,
        response: { 200: DomainPage },
      },
    },
    async (request) => {
      const user = requireUser(request);
      await accessService(app.db, request.params.serviceId, user.id, "viewer");
      return { data: await listDomains(app.db, request.params.serviceId), nextCursor: null };
    },
  );

  app.post(
    "/services/:serviceId/domains",
    {
      schema: {
        summary: "Add a custom domain (pending until its DNS is verified)",
        description:
          "Point it at the service's generated hostname with a CNAME record (DNS only, not proxied), then `POST /domains/:id/verify`. Lift's own domain and reserved names are refused, and a service has at most 5 custom domains.",
        tags: ["domains"],
        params: ServiceParams,
        body: CreateDomainBody,
        response: { 201: Domain },
      },
    },
    async (request, reply) => {
      const user = requireUser(request);
      const { service } = await accessService(app.db, request.params.serviceId, user.id, "editor");
      const domain = await addCustomDomain(app.db, {
        service,
        hostname: request.body.hostname,
        appsDomain,
      });
      return reply.code(201).send(domain);
    },
  );

  app.post(
    "/domains/:domainId/verify",
    {
      schema: {
        summary: "Check a custom domain's DNS; once it points at the service, it goes live",
        description:
          "When the domain's CNAME (or its address) leads to the service's generated hostname, it becomes `active` and the running image starts again answering on it too; its certificate follows within a minute. A 409 says what DNS shows instead.",
        tags: ["domains"],
        params: DomainParams,
        response: { 200: Domain },
      },
    },
    async (request) => {
      const user = requireUser(request);
      const { domain, service } = await accessDomain(
        app.db,
        request.params.domainId,
        user.id,
        "editor",
      );
      return verifyCustomDomain(deps(), { domain, service, actor: { type: "user", id: user.id } });
    },
  );

  app.delete(
    "/domains/:domainId",
    {
      schema: {
        summary: "Remove a custom domain (the generated one stays)",
        tags: ["domains"],
        params: DomainParams,
      },
    },
    async (request, reply) => {
      const user = requireUser(request);
      const { domain, service } = await accessDomain(
        app.db,
        request.params.domainId,
        user.id,
        "editor",
      );
      await removeCustomDomain(deps(), { domain, service, actor: { type: "user", id: user.id } });
      return reply.code(204).send();
    },
  );
};
