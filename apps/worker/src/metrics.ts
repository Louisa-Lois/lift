import {
  METRICS_INTERVAL_SECONDS,
  type MetricSample,
  type MetricsReport,
  ServiceId,
} from "@lift/shared";
import type { ContainerStats, Docker } from "./docker";
import type { Logger } from "./logger";

/** How often every running app container is read: the contract's 15 seconds. */
export const METRICS_INTERVAL_MS = METRICS_INTERVAL_SECONDS * 1000;
/** A failure is logged at most this often, so an API that's down doesn't flood the log. */
const WARN_EVERY_MS = 5 * 60 * 1000;
/** The most samples one report may carry (`MetricsReport` allows 1,000). */
const REPORT_MAX = 1_000;

/** A reading's running totals, kept until the next reading turns them into a rate. */
export interface Totals {
  /** The container's CPU time, in nanoseconds. */
  cpu: number;
  /** The host's CPU time across all its CPUs, in nanoseconds. */
  system: number;
  /** Bytes received and sent, over all its networks. */
  rx: number;
  tx: number;
}

/** The totals a stats reading carries, or null when Docker left out the CPU counters. */
export function totalsOf(stats: ContainerStats): Totals | null {
  const cpu = stats.cpu_stats?.cpu_usage?.total_usage;
  const system = stats.cpu_stats?.system_cpu_usage;
  if (cpu === undefined || system === undefined) return null;
  let rx = 0;
  let tx = 0;
  for (const network of Object.values(stats.networks ?? {})) {
    rx += network.rx_bytes ?? 0;
    tx += network.tx_bytes ?? 0;
  }
  return { cpu, system, rx, tx };
}

/** Memory in use as `docker stats` counts it: usage less the page cache the kernel can drop. */
export function memoryMb(stats: ContainerStats): number {
  const usage = stats.memory_stats?.usage ?? 0;
  const cache =
    stats.memory_stats?.stats?.inactive_file ?? stats.memory_stats?.stats?.total_inactive_file ?? 0;
  return Math.max(0, usage - cache) / (1024 * 1024);
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * One sample from two readings of a container, as docs/contracts.md describes it: CPU as a
 * percentage of the container's limit (of the host's CPUs when it has none), at most 100; memory
 * in MB now; network as the KB moved between the readings.
 */
export function sampleFrom(
  before: Totals,
  now: Totals,
  stats: ContainerStats,
  limitCpus: number,
): Pick<MetricSample, "cpuPct" | "memMb" | "netRxKb" | "netTxKb"> {
  const online = stats.cpu_stats?.online_cpus || 1;
  const cpuDelta = now.cpu - before.cpu;
  const systemDelta = now.system - before.system;
  // Docker's own formula: the share of the host's CPU time, times its CPUs, is CPUs in use.
  const used = cpuDelta > 0 && systemDelta > 0 ? (cpuDelta / systemDelta) * online : 0;
  const limit = limitCpus > 0 ? limitCpus : online;
  // A container's counters start again when it restarts: what it has now all came since.
  const moved = (current: number, previous: number) =>
    (current >= previous ? current - previous : current) / 1024;
  return {
    cpuPct: round2(Math.min(100, (used / limit) * 100)),
    memMb: round2(memoryMb(stats)),
    netRxKb: round2(moved(now.rx, before.rx)),
    netTxKb: round2(moved(now.tx, before.tx)),
  };
}

export interface MetricsSampler {
  /** Reads every running app container once; a container's first reading is its baseline. */
  sample(at?: Date): Promise<MetricSample[]>;
  /** Samples, then sends what it has to the API. Never throws. */
  tick(): Promise<void>;
  /** Ticks now, then every 15 seconds, each tick starting after the last one ended. */
  start(): void;
  /** Stops ticking, after the tick under way. */
  stop(): Promise<void>;
}

/**
 * The metrics half of INF-09: every 15 seconds, each running app container's CPU, memory and
 * network, sent to the API (`POST /internal/v1/metrics`), which keeps them for the Metrics tab and
 * the usage page (BE-13). It only reads from Docker, and a failure costs that tick's samples,
 * nothing else: deploys and log shipping never wait on it.
 */
export function createMetricsSampler(deps: {
  docker: Docker;
  api: { reportMetrics(report: MetricsReport): Promise<unknown> };
  log: Logger;
  intervalMs?: number;
}): MetricsSampler {
  const previous = new Map<string, Totals>();
  /** Each container's CPU limit in CPUs, from `inspect`: a container's limit never changes. */
  const limits = new Map<string, number>();
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> | null = null;
  let stopped = false;
  let warnedAt = Number.NEGATIVE_INFINITY;

  function warn(error: unknown, message: string): void {
    if (Date.now() - warnedAt < WARN_EVERY_MS) return;
    warnedAt = Date.now();
    deps.log.warn({ err: error }, message);
  }

  async function limitOf(containerId: string): Promise<number> {
    const known = limits.get(containerId);
    if (known !== undefined) return known;
    const details = await deps.docker.inspectContainer(containerId);
    const cpus = (details?.HostConfig?.NanoCpus ?? 0) / 1e9;
    limits.set(containerId, cpus);
    return cpus;
  }

  async function sample(at: Date = new Date()): Promise<MetricSample[]> {
    const containers = await deps.docker.listContainers(["lift.service"]);
    const running = containers.filter(
      (container) =>
        container.State === "running" &&
        ServiceId.safeParse(container.Labels["lift.service"]).success,
    );
    const ids = new Set(running.map((container) => container.Id));
    for (const id of [...previous.keys()]) if (!ids.has(id)) previous.delete(id);
    for (const id of [...limits.keys()]) if (!ids.has(id)) limits.delete(id);

    const samples = await Promise.all(
      running.map(async (container): Promise<MetricSample | null> => {
        try {
          const stats = await deps.docker.containerStats(container.Id);
          const totals = stats ? totalsOf(stats) : null;
          if (!stats || !totals) return null;
          const before = previous.get(container.Id);
          previous.set(container.Id, totals);
          if (!before) return null;
          return {
            serviceId: container.Labels["lift.service"] as string,
            ts: at.toISOString(),
            ...sampleFrom(before, totals, stats, await limitOf(container.Id)),
          };
        } catch (error) {
          warn(error, "couldn't read an app container's stats; the next tick tries again");
          return null;
        }
      }),
    );
    return samples.filter((one): one is MetricSample => one !== null);
  }

  async function tick(): Promise<void> {
    let samples: MetricSample[];
    try {
      samples = await sample();
    } catch (error) {
      warn(error, "couldn't list app containers to sample their metrics");
      return;
    }
    for (let from = 0; from < samples.length; from += REPORT_MAX) {
      try {
        await deps.api.reportMetrics({ samples: samples.slice(from, from + REPORT_MAX) });
      } catch (error) {
        warn(error, "couldn't send metrics to the API; this tick's samples are dropped");
        return;
      }
    }
  }

  return {
    sample,
    tick,
    start() {
      const loop = () => {
        if (stopped) return;
        current = tick().finally(() => {
          current = null;
          if (!stopped) timer = setTimeout(loop, deps.intervalMs ?? METRICS_INTERVAL_MS);
        });
      };
      loop();
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await current;
    },
  };
}
