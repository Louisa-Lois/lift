/**
 * How deployed apps are served under an apps domain (APPS_DOMAIN). The local stack's Traefik has
 * no certificates, so `*.localhost` apps are plain HTTP on entry point `web`; everywhere else they
 * are HTTPS on `websecure` with the wildcard certificate. The API uses it for app URLs, the worker
 * for Traefik labels, so the two always agree.
 */
export interface AppsRouting {
  scheme: "http" | "https";
  /** The Traefik entry point app routers attach to. */
  entryPoint: "web" | "websecure";
  /** Whether app routers set `tls=true`. */
  tls: boolean;
}

export function appsRouting(appsDomain: string): AppsRouting {
  const domain = appsDomain.toLowerCase();
  const local = domain === "localhost" || domain.endsWith(".localhost");
  return local
    ? { scheme: "http", entryPoint: "web", tls: false }
    : { scheme: "https", entryPoint: "websecure", tls: true };
}

/** Whether a hostname is one Lift gives out (`*.{appsDomain}`) rather than a custom domain. */
export function isGeneratedHostname(hostname: string, appsDomain: string): boolean {
  return hostname.toLowerCase().endsWith(`.${appsDomain.toLowerCase()}`);
}

/**
 * The domain Lift itself runs on: `trylift.dev` for `apps.trylift.dev`. No custom domain may be
 * it or under it, so nobody can take over the dashboard's or another app's address.
 */
export function platformDomain(appsDomain: string): string {
  const domain = appsDomain.toLowerCase();
  return domain.startsWith("apps.") ? domain.slice("apps.".length) : domain;
}

/** The Traefik certificate resolver for custom domains: one certificate each, by TLS-ALPN-01. */
export const CUSTOM_DOMAIN_CERT_RESOLVER = "custom";

/** A service's generated hostname: `{subdomain}.{appsDomain}`. */
export function appHostname(subdomain: string, appsDomain: string): string {
  return `${subdomain}.${appsDomain.toLowerCase()}`;
}

/** The URL people open for a hostname, e.g. `https://web-demo-shop.apps.trylift.dev`. */
export function appUrl(hostname: string, appsDomain: string): string {
  return `${appsRouting(appsDomain).scheme}://${hostname}`;
}
