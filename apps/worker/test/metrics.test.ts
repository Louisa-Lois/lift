import { type MetricsReport, newId } from "@lift/shared";
import { describe, expect, it, vi } from "vitest";
import type { ContainerStats } from "../src/docker";
import { createLogger } from "../src/logger";
import { createMetricsSampler, memoryMb, sampleFrom, totalsOf } from "../src/metrics";
import { fakeDocker } from "./helpers/fake-docker";

// The metrics half of INF-09: Docker's running totals, read every 15 seconds, become samples of CPU
// (a share of the service's limit), memory and network, sent to the API for the Metrics tab.

const log = createLogger("silent");
const MiB = 1024 * 1024;
const SECOND = 1e9;

/**
 * A stats reading `seconds` into the container's life on a 2-CPU host, having used `cpus` CPUs
 * all along, with `rx`/`tx` bytes moved so far and `memory` MiB in use (plus 50 MiB of cache).
 */
function reading(
  seconds: number,
  options: { cpus?: number; rx?: number; tx?: number; memory?: number } = {},
): ContainerStats {
  return {
    cpu_stats: {
      cpu_usage: { total_usage: (options.cpus ?? 0.25) * seconds * SECOND },
      system_cpu_usage: 2 * seconds * SECOND,
      online_cpus: 2,
    },
    memory_stats: {
      usage: ((options.memory ?? 150) + 50) * MiB,
      stats: { inactive_file: 50 * MiB },
    },
    networks: {
      eth0: { rx_bytes: options.rx ?? 0, tx_bytes: options.tx ?? 0 },
      "lift-prj": { rx_bytes: 0, tx_bytes: 0 },
    },
  };
}

describe("a sample from two readings", () => {
  const totals = (stats: ContainerStats) => {
    const value = totalsOf(stats);
    if (!value) throw new Error("no totals");
    return value;
  };

  it("gives CPU as a share of the container's limit", () => {
    const before = reading(100);
    const after = reading(115);
    // 0.25 CPUs of a 0.5-CPU limit.
    expect(sampleFrom(totals(before), totals(after), after, 0.5).cpuPct).toBe(50);
    // No limit: a share of the host's 2 CPUs.
    expect(sampleFrom(totals(before), totals(after), after, 0).cpuPct).toBe(12.5);
  });

  it("never says more than 100%", () => {
    const after = reading(115, { cpus: 1 });
    expect(sampleFrom(totals(reading(100, { cpus: 1 })), totals(after), after, 0.5).cpuPct).toBe(
      100,
    );
  });

  it("counts memory as docker stats does, without the page cache", () => {
    expect(memoryMb(reading(1, { memory: 150 }))).toBe(150);
    expect(
      memoryMb({ memory_stats: { usage: 300 * MiB, stats: { total_inactive_file: 100 * MiB } } }),
    ).toBe(200);
    expect(memoryMb({})).toBe(0);
  });

  it("gives network as the KB moved between the readings, over every network", () => {
    const after = reading(115, { rx: 10_240, tx: 4_096 });
    const sample = sampleFrom(totals(reading(100, { rx: 2_048 })), totals(after), after, 0.5);
    expect(sample).toMatchObject({ netRxKb: 8, netTxKb: 4 });
  });

  it("counts from zero when the container restarted and its counters did too", () => {
    const after = reading(10, { rx: 1_024 });
    const sample = sampleFrom(totals(reading(500, { rx: 900_000 })), totals(after), after, 0.5);
    expect(sample).toMatchObject({ cpuPct: 0, netRxKb: 1 });
  });

  it("has no totals without Docker's CPU counters", () => {
    expect(totalsOf({ memory_stats: { usage: 1 } })).toBeNull();
  });
});

describe("the sampler", () => {
  const web = newId("svc");
  const api = newId("svc");

  function setup() {
    const fake = fakeDocker({
      existing: [
        {
          id: "c-web",
          name: "lift-web",
          labels: { "lift.service": web, "lift.deployment": newId("dep") },
          nanoCpus: 0.5e9,
        },
        {
          id: "c-api",
          name: "lift-api",
          labels: { "lift.service": api, "lift.deployment": newId("dep") },
          nanoCpus: 1e9,
        },
        {
          id: "c-stopped",
          name: "lift-old",
          labels: { "lift.service": web, "lift.deployment": newId("dep") },
          state: "exited",
        },
      ],
      stats: {
        "c-web": [reading(100), reading(115, { rx: 3_072 }), reading(130, { rx: 6_144 })],
        "c-api": [reading(100, { cpus: 0.5 }), reading(115, { cpus: 0.5 })],
        "c-stopped": [reading(1)],
      },
    });
    const inspect = vi.spyOn(fake.docker, "inspectContainer");
    const reports: MetricsReport[] = [];
    const reportMetrics = vi.fn(async (report: MetricsReport) => {
      reports.push(report);
      return { accepted: report.samples.length };
    });
    const sampler = createMetricsSampler({ docker: fake.docker, api: { reportMetrics }, log });
    return { fake, inspect, reports, reportMetrics, sampler };
  }

  it("takes a container's first reading as its baseline, then samples each running one", async () => {
    const { sampler, fake } = setup();
    const warn = vi.spyOn(log, "warn");
    expect(await sampler.sample(new Date("2026-12-04T18:00:00.000Z"))).toEqual([]);
    // A baseline is normal, not a failure to read.
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    const samples = await sampler.sample(new Date("2026-12-04T18:00:15.000Z"));
    expect(samples).toEqual([
      {
        serviceId: web,
        ts: "2026-12-04T18:00:15.000Z",
        cpuPct: 50,
        memMb: 150,
        netRxKb: 3,
        netTxKb: 0,
      },
      {
        serviceId: api,
        ts: "2026-12-04T18:00:15.000Z",
        cpuPct: 50,
        memMb: 150,
        netRxKb: 0,
        netTxKb: 0,
      },
    ]);
    expect(fake.calls).not.toContain("stats:c-stopped");
  });

  it("asks Docker for each container's CPU limit once", async () => {
    const { sampler, inspect } = setup();
    await sampler.sample();
    await sampler.sample();
    await sampler.sample();
    expect(inspect).toHaveBeenCalledTimes(2);
  });

  it("forgets a container that's gone, so one that comes back starts a new baseline", async () => {
    const { sampler, fake } = setup();
    await sampler.sample();
    const container = fake.containers.get("c-web");
    if (!container) throw new Error("no c-web");
    container.state = "exited";
    expect((await sampler.sample()).map((sample) => sample.serviceId)).toEqual([api]);
    container.state = "running";
    expect((await sampler.sample()).map((sample) => sample.serviceId)).toEqual([api]);
  });

  it("sends each tick's samples to the API", async () => {
    const { sampler, reports } = setup();
    await sampler.tick();
    expect(reports).toEqual([]);
    await sampler.tick();
    expect(reports).toHaveLength(1);
    expect(reports[0]?.samples.map((sample) => sample.serviceId)).toEqual([web, api]);
  });

  it("drops a tick's samples when the API can't take them, and keeps going", async () => {
    const { sampler, reportMetrics } = setup();
    reportMetrics.mockRejectedValue(new Error("the API didn't answer"));
    await sampler.tick();
    await expect(sampler.tick()).resolves.toBeUndefined();
    reportMetrics.mockResolvedValue({ accepted: 1 });
    await sampler.tick();
    expect(reportMetrics).toHaveBeenCalledTimes(2);
  });

  it("keeps going when Docker can't list the containers", async () => {
    const { sampler, fake } = setup();
    vi.spyOn(fake.docker, "listContainers").mockRejectedValueOnce(new Error("socket gone"));
    await expect(sampler.tick()).resolves.toBeUndefined();
  });

  it("ticks until it's stopped", async () => {
    const { fake, reportMetrics } = setup();
    const sampler = createMetricsSampler({
      docker: fake.docker,
      api: { reportMetrics },
      log,
      intervalMs: 5,
    });
    sampler.start();
    await vi.waitFor(() => expect(reportMetrics).toHaveBeenCalled());
    await sampler.stop();
    const calls = reportMetrics.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(reportMetrics.mock.calls.length).toBe(calls);
  });
});
