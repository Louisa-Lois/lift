import { Resolver } from "node:dns/promises";
import { type Db, schema } from "@lift/db";
import {
  type Domain,
  isLiftApiError,
  MAX_CUSTOM_DOMAINS,
  newId,
  type ProjectRole,
  platformDomain,
} from "@lift/shared";
import { and, asc, count, eq } from "drizzle-orm";
import { uniqueViolation } from "../lib/db-errors";
import { problem } from "../lib/problem";
import { type Actor, type DeploymentDeps, redeployForDomains } from "./deployments";
import { accessService, type ServiceRow } from "./services";

/**
 * Custom domains (BE-22). A service always has the domain Lift generates for it; a custom one is
 * added `pending`, and goes `active` only once its DNS points at that generated hostname. Then the
 * running image starts again answering on it too, and the apps' Traefik gets it a certificate.
 */

export type DomainRow = typeof schema.domains.$inferSelect;
const domains = schema.domains;

/** The two lookups verification needs. Tests pass a fake; nothing in a test reaches real DNS. */
export interface DnsResolver {
  resolveCname(hostname: string): Promise<string[]>;
  resolve4(hostname: string): Promise<string[]>;
}

/**
 * Public resolvers (Cloudflare, then Google) rather than the VPC's, whose cache could keep
 * answering "no such name" for a while after someone adds their record.
 */
export function publicDnsResolver(): DnsResolver {
  const resolver = new Resolver({ timeout: 3_000, tries: 2 });
  resolver.setServers(["1.1.1.1", "8.8.8.8"]);
  return {
    resolveCname: (hostname) => resolver.resolveCname(hostname),
    resolve4: (hostname) => resolver.resolve4(hostname),
  };
}

export interface DomainDeps extends DeploymentDeps {
  dns: DnsResolver;
  appsDomain: string;
}

export function toDomain(row: DomainRow): Domain {
  return {
    id: row.id as Domain["id"],
    serviceId: row.serviceId as Domain["serviceId"],
    hostname: row.hostname,
    kind: row.kind,
    status: row.status,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** A service's domains: the generated one first, then custom ones as they were added. */
export async function listDomains(db: Db, serviceId: string): Promise<Domain[]> {
  const rows = await db
    .select()
    .from(domains)
    .where(eq(domains.serviceId, serviceId))
    .orderBy(asc(domains.createdAt));
  return [
    ...rows.filter((row) => row.kind === "generated"),
    ...rows.filter((row) => row.kind !== "generated"),
  ].map(toDomain);
}

/** A domain, and its service if the caller has at least `needed` in its project; else 404. */
export async function accessDomain(
  db: Db,
  domainId: string,
  userId: string,
  needed: ProjectRole = "viewer",
): Promise<{ domain: DomainRow; service: ServiceRow }> {
  const [domain] = await db.select().from(domains).where(eq(domains.id, domainId)).limit(1);
  if (!domain) throw problem("not_found", `No domain ${domainId}.`);
  try {
    const { service } = await accessService(db, domain.serviceId, userId, needed);
    return { domain, service };
  } catch (error) {
    if (isLiftApiError(error) && error.code === "not_found") {
      throw problem("not_found", `No domain ${domainId}.`);
    }
    throw error;
  }
}

/** Reserved names no certificate authority issues for. */
const RESERVED_SUFFIXES = [".localhost", ".local", ".internal", ".test", ".example", ".invalid"];

/**
 * A hostname someone may claim: not Lift's own domain or under it (no taking over the dashboard
 * or another app's generated address), and not a reserved name. The schema already makes it a
 * lowercase hostname with a dot and a letter-led top-level domain, so never an IP address.
 */
export function checkCustomHostname(hostname: string, appsDomain: string): void {
  const platform = platformDomain(appsDomain);
  const refuse = (message: string) => {
    throw problem("validation_failed", message, { fields: { hostname: message } });
  };
  if (hostname === platform || hostname.endsWith(`.${platform}`)) {
    refuse(`${hostname} is Lift's own domain. Use a domain you own.`);
  }
  if (RESERVED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    refuse(`${hostname} is a reserved name that can't have a public certificate.`);
  }
}

/** `POST /services/:id/domains`: a custom domain, pending until its DNS is verified. */
export async function addCustomDomain(
  db: Db,
  input: { service: ServiceRow; hostname: string; appsDomain: string },
): Promise<Domain> {
  const { service, hostname } = input;
  checkCustomHostname(hostname, input.appsDomain);
  const [taken] = await db
    .select({ id: domains.id })
    .from(domains)
    .where(eq(domains.hostname, hostname));
  if (taken) throw problem("conflict", `${hostname} is already in use on Lift.`);
  const [{ value: existing } = { value: 0 }] = await db
    .select({ value: count() })
    .from(domains)
    .where(and(eq(domains.serviceId, service.id), eq(domains.kind, "custom")));
  if (existing >= MAX_CUSTOM_DOMAINS) {
    throw problem("conflict", `A service can have at most ${MAX_CUSTOM_DOMAINS} custom domains.`);
  }
  try {
    const [row] = await db
      .insert(domains)
      .values({
        id: newId("dom"),
        serviceId: service.id,
        hostname,
        kind: "custom",
        status: "pending",
      })
      .returning();
    if (!row) throw new Error("insert returned no domain");
    return toDomain(row);
  } catch (error) {
    if (uniqueViolation(error) !== null) {
      throw problem("conflict", `${hostname} is already in use on Lift.`);
    }
    throw error;
  }
}

const bare = (name: string) => name.toLowerCase().replace(/\.$/, "");

/** What resolvers answer for a name with no such record, or no such name at all. */
const NO_RECORD = new Set(["ENODATA", "ENOTFOUND"]);

/** A lookup's records; none when there are none, and a 503 when DNS couldn't be asked. */
async function lookup(query: () => Promise<string[]>): Promise<string[]> {
  try {
    return await query();
  } catch (error) {
    if (NO_RECORD.has((error as { code?: string }).code ?? "")) return [];
    throw problem(
      "upstream_unavailable",
      "Lift couldn't reach DNS to check the domain. Try again in a minute.",
      { cause: error },
    );
  }
}

/**
 * Whether `hostname` reaches the service: a CNAME to its generated hostname, or (for a record
 * that can't be a CNAME, like a domain's root) the same addresses. Otherwise, what DNS shows, so
 * the person can fix it.
 */
async function pointsAt(
  dns: DnsResolver,
  hostname: string,
  target: string,
): Promise<{ ok: true } | { ok: false; found: string }> {
  const cnames = (await lookup(() => dns.resolveCname(hostname))).map(bare);
  if (cnames.includes(target)) return { ok: true };
  const [mine, theirs] = await Promise.all([
    lookup(() => dns.resolve4(hostname)),
    lookup(() => dns.resolve4(target)),
  ]);
  if (mine.length > 0 && mine.some((address) => theirs.includes(address))) return { ok: true };
  const found =
    cnames.length > 0
      ? `a CNAME to ${cnames.join(", ")}`
      : mine.length > 0
        ? `the address ${mine.join(", ")}`
        : "no record yet";
  return { ok: false, found };
}

/**
 * `POST /domains/:id/verify`: once the domain points at the service, it's active and the running
 * app starts answering on it. A domain that doesn't point there yet is a 409 saying what DNS shows.
 */
export async function verifyCustomDomain(
  deps: DomainDeps,
  input: { domain: DomainRow; service: ServiceRow; actor: Actor },
): Promise<Domain> {
  const { domain, service } = input;
  if (domain.kind === "generated" || domain.status === "active") return toDomain(domain);
  const [generated] = await deps.db
    .select({ hostname: domains.hostname })
    .from(domains)
    .where(and(eq(domains.serviceId, service.id), eq(domains.kind, "generated")))
    .limit(1);
  if (!generated) throw problem("conflict", "This service has no generated address to point at.");
  const check = await pointsAt(deps.dns, domain.hostname, generated.hostname);
  if (!check.ok) {
    throw problem(
      "conflict",
      `${domain.hostname} doesn't point at ${generated.hostname} yet: DNS shows ${check.found}. Add a CNAME record from ${domain.hostname} to ${generated.hostname} (DNS only, not proxied), then verify again. A new record can take a few minutes to show.`,
    );
  }
  const [row] = await deps.db
    .update(domains)
    .set({ status: "active", verifiedAt: new Date() })
    .where(eq(domains.id, domain.id))
    .returning();
  if (!row) throw problem("not_found", `No domain ${domain.id}.`);
  await redeployForDomains(deps, {
    service,
    actor: input.actor,
    reason: `Adding ${domain.hostname}.`,
  });
  return toDomain(row);
}

/** `DELETE /domains/:id`: a custom domain; the app stops answering on it if it was active. */
export async function removeCustomDomain(
  deps: DomainDeps,
  input: { domain: DomainRow; service: ServiceRow; actor: Actor },
): Promise<void> {
  const { domain, service } = input;
  if (domain.kind === "generated") {
    throw problem("conflict", "This is the address Lift gave the service; it can't be removed.");
  }
  await deps.db.delete(domains).where(eq(domains.id, domain.id));
  if (domain.status === "active") {
    await redeployForDomains(deps, {
      service,
      actor: input.actor,
      reason: `Removing ${domain.hostname}.`,
    });
  }
}
