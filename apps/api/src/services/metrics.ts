import { type Db, schema } from "@lift/db";
import {
  METRICS_INTERVAL_SECONDS,
  type MetricPoint,
  type MetricSample,
  type MetricsWindow,
  type ProjectUsage,
} from "@lift/shared";
import { and, asc, eq, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { problem } from "../lib/problem";

const m = schema.metricSamples;

/** docs/prd/01-backend-api.md: samples are kept 7 days, so usage reaches back that far at most. */
export const METRICS_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
/** Old samples are deleted on the way in, at most this often. */
const PRUNE_EVERY_MS = 60 * 60 * 1000;

const WINDOW_MS: Record<MetricsWindow, number> = {
  "1h": 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
};

/**
 * PRD 01's illustrative prices for the usage page, per vCPU-hour and GB-hour of what a service is
 * given (its limits), not what it uses. The response and the UI both say they're illustrative.
 */
export const PRICING = { vcpuHourUsd: 0.02, gbHourUsd: 0.01 } as const;

const round = (value: number, places = 1) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

let lastPrune = 0;

/** Deletes every sample older than `before`. */
export async function pruneSamples(db: Db, before: Date): Promise<void> {
  await db.delete(m).where(lt(m.ts, before));
}

/**
 * BE-13: stores the worker's samples (INF-09), only for services that exist and aren't deleted, so
 * a container that outlived its service can't fail the batch. Answers how many were stored.
 * Samples past the 7 days are deleted on the way, at most once an hour.
 */
export async function storeSamples(
  db: Db,
  samples: MetricSample[],
  now: Date = new Date(),
): Promise<number> {
  const ids = [...new Set(samples.map((sample) => sample.serviceId))];
  const live = await db
    .select({ id: schema.services.id })
    .from(schema.services)
    .where(and(inArray(schema.services.id, ids), isNull(schema.services.deletedAt)));
  const known = new Set(live.map((row) => row.id));
  const rows = samples
    .filter((sample) => known.has(sample.serviceId))
    .map((sample) => ({
      serviceId: sample.serviceId,
      ts: new Date(sample.ts),
      cpuPct: sample.cpuPct,
      memMb: sample.memMb,
      netRxKb: sample.netRxKb,
      netTxKb: sample.netTxKb,
    }));
  if (rows.length > 0) await db.insert(m).values(rows);
  if (now.getTime() - lastPrune >= PRUNE_EVERY_MS) {
    lastPrune = now.getTime();
    await pruneSamples(db, new Date(now.getTime() - METRICS_KEEP_MS));
  }
  return rows.length;
}

/**
 * `GET /services/:id/metrics`: one point per minute over the window, oldest first. CPU and memory
 * are averaged over the minute; network is summed, so it's KB moved in that minute. Minutes with
 * no sample (the service wasn't running) have no point.
 */
export async function serviceMetrics(
  db: Db,
  serviceId: string,
  window: MetricsWindow,
  now: Date = new Date(),
): Promise<MetricPoint[]> {
  const since = new Date(now.getTime() - WINDOW_MS[window]);
  const minute = sql<string>`date_trunc('minute', ${m.ts})`;
  const rows = await db
    .select({
      minute,
      cpuPct: sql<string>`avg(${m.cpuPct})`,
      memMb: sql<string>`avg(${m.memMb})`,
      netRxKb: sql<string>`sum(${m.netRxKb})`,
      netTxKb: sql<string>`sum(${m.netTxKb})`,
    })
    .from(m)
    .where(and(eq(m.serviceId, serviceId), gte(m.ts, since), lte(m.ts, now)))
    .groupBy(minute)
    .orderBy(asc(minute));
  return rows.map((row) => ({
    ts: new Date(row.minute).toISOString(),
    cpuPct: round(Number(row.cpuPct)),
    memMb: round(Number(row.memMb)),
    netRxKb: round(Number(row.netRxKb)),
    netTxKb: round(Number(row.netTxKb)),
  }));
}

/**
 * `GET /projects/:id/usage` (PRD 01): for each service, the time it ran between `from` and `to`
 * (the last 7 days by default) times what it's given: `cpu` vCPUs and `memoryMb` of memory. Time
 * counts 15-second slots with at least one sample, so the two containers that overlap during a
 * deploy count once.
 */
export async function projectUsage(
  db: Db,
  projectId: string,
  range: { from?: string; to?: string },
  now: Date = new Date(),
): Promise<ProjectUsage> {
  const to = range.to ? new Date(range.to) : now;
  const from = range.from ? new Date(range.from) : new Date(to.getTime() - METRICS_KEEP_MS);
  if (from.getTime() >= to.getTime()) {
    throw problem("validation_failed", "`from` must be before `to`.", {
      fields: { from: "Must be before `to`." },
    });
  }
  const services = await db
    .select({
      id: schema.services.id,
      name: schema.services.name,
      cpu: schema.services.cpu,
      memoryMb: schema.services.memoryMb,
    })
    .from(schema.services)
    .where(and(eq(schema.services.projectId, projectId), isNull(schema.services.deletedAt)))
    .orderBy(asc(schema.services.createdAt));

  const slot = sql`floor(extract(epoch from ${m.ts}) / ${METRICS_INTERVAL_SECONDS})`;
  const counted =
    services.length === 0
      ? []
      : await db
          .select({ serviceId: m.serviceId, slots: sql<string>`count(distinct ${slot})` })
          .from(m)
          .where(
            and(
              inArray(
                m.serviceId,
                services.map((service) => service.id),
              ),
              gte(m.ts, from),
              lt(m.ts, to),
            ),
          )
          .groupBy(m.serviceId);
  const slots = new Map(counted.map((row) => [row.serviceId, Number(row.slots)]));

  const perService = services.map((service) => {
    const hours = ((slots.get(service.id) ?? 0) * METRICS_INTERVAL_SECONDS) / 3600;
    const vcpuHours = service.cpu * hours;
    const gbHours = (service.memoryMb / 1024) * hours;
    return {
      serviceId: service.id,
      serviceName: service.name,
      vcpuHours: round(vcpuHours, 3),
      gbHours: round(gbHours, 3),
      estimatedCostUsd: round(vcpuHours * PRICING.vcpuHourUsd + gbHours * PRICING.gbHourUsd, 4),
    };
  });
  const sum = (key: "vcpuHours" | "gbHours" | "estimatedCostUsd", places: number) =>
    round(
      perService.reduce((total, service) => total + service[key], 0),
      places,
    );
  return {
    projectId,
    from: from.toISOString(),
    to: to.toISOString(),
    services: perService,
    total: {
      vcpuHours: sum("vcpuHours", 3),
      gbHours: sum("gbHours", 3),
      estimatedCostUsd: sum("estimatedCostUsd", 4),
    },
    pricing: { ...PRICING, illustrative: true },
  };
}
