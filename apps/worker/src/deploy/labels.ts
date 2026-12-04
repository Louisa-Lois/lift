import {
  appsRouting,
  CUSTOM_DOMAIN_CERT_RESOLVER,
  type DeployJob,
  isGeneratedHostname,
} from "@lift/shared";

/** Shared by Traefik and every app container; lift-release.sh (or `pnpm stack:up`) creates it. */
export const EDGE_NETWORK = "lift-edge";

/** A project's private network: its services reach each other by service slug. */
export const projectNetwork = (projectId: string) => `lift-prj-${projectId}`;

/** `lift-{serviceSlug}-{last 6 of deploymentId}` (docs/contracts.md, "Worker jobs"). */
export const containerName = (serviceSlug: string, deploymentId: string) =>
  `lift-${serviceSlug}-${deploymentId.slice(-6)}`;

/**
 * Traefik's labels for one deployment (docs/prd/04-infrastructure.md, "Deploy job"): a router
 * named `dep-{deploymentId}` matching every hostname, on `websecure` with TLS (the wildcard
 * certificate) or, for `*.localhost`, plain `web`; plus the `lift.*` labels the worker finds its
 * containers by.
 *
 * Every deployment of a service joins one Traefik service, `svc-{serviceId}`, so during a swap the
 * old and the new container sit in one load balancer, whichever router Traefik follows. The
 * router retries a request that couldn't connect (a container still starting, or just removed)
 * on another container, so no request fails during a redeploy. The retry middleware is named
 * after the deployment, so containers made by different worker releases never share (and so can
 * never disagree about) one definition.
 *
 * Custom domains (BE-22) get a second router, `dep-{deploymentId}-custom`, the same in every way
 * but its certificate: the wildcard can't cover them, so Traefik's `custom` resolver gets one per
 * hostname from Let's Encrypt, by TLS-ALPN-01 on port 443, the first time it sees them.
 */
export function deploymentLabels(job: DeployJob, appsDomain: string): Record<string, string> {
  const routing = appsRouting(appsDomain);
  const name = `dep-${job.deploymentId}`;
  const router = `traefik.http.routers.${name}`;
  const customRouter = `traefik.http.routers.${name}-custom`;
  const service = `svc-${job.serviceId}`;
  const retry = `retry-${job.deploymentId}`;
  const rule = (hostnames: string[]) =>
    hostnames.map((hostname) => `Host(\`${hostname}\`)`).join(" || ");
  // Without TLS (development's *.localhost), every hostname shares the one plain-HTTP router.
  const custom = routing.tls
    ? job.hostnames.filter((hostname) => !isGeneratedHostname(hostname, appsDomain))
    : [];
  const generated = job.hostnames.filter((hostname) => !custom.includes(hostname));
  // Every service has its generated hostname; were one ever missing, the main router would take
  // the custom ones, with their resolver.
  const split = custom.length > 0 && generated.length > 0;
  return {
    "traefik.enable": "true",
    "traefik.docker.network": EDGE_NETWORK,
    [`${router}.rule`]: rule(split ? generated : job.hostnames),
    [`${router}.entrypoints`]: routing.entryPoint,
    ...(routing.tls ? { [`${router}.tls`]: "true" } : {}),
    ...(custom.length > 0 && !split
      ? { [`${router}.tls.certresolver`]: CUSTOM_DOMAIN_CERT_RESOLVER }
      : {}),
    [`${router}.service`]: service,
    [`${router}.middlewares`]: retry,
    ...(split
      ? {
          [`${customRouter}.rule`]: rule(custom),
          [`${customRouter}.entrypoints`]: routing.entryPoint,
          [`${customRouter}.tls`]: "true",
          [`${customRouter}.tls.certresolver`]: CUSTOM_DOMAIN_CERT_RESOLVER,
          [`${customRouter}.service`]: service,
          [`${customRouter}.middlewares`]: retry,
        }
      : {}),
    [`traefik.http.middlewares.${retry}.retry.attempts`]: "3",
    [`traefik.http.middlewares.${retry}.retry.initialinterval`]: "100ms",
    [`traefik.http.services.${service}.loadbalancer.server.port`]: String(job.port),
    "lift.project": job.projectId,
    "lift.service": job.serviceId,
    "lift.deployment": job.deploymentId,
  };
}
