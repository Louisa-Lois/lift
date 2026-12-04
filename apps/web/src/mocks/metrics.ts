import type { MetricPoint, MetricsWindow, ProjectUsage, Service } from "@lift/shared";

const WINDOW_MINUTES: Record<MetricsWindow, number> = { "1h": 60, "6h": 360, "24h": 1440 };
const WEEK_HOURS = 7 * 24;
const PRICING = { vcpuHourUsd: 0.02, gbHourUsd: 0.01 };

/** A number from 0 to 1, the same every time for the same seed. */
function noise(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43_758.5453;
  return x - Math.floor(x);
}

function hash(text: string): number {
  let value = 0;
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(value % 1_000);
}

const round = (value: number) => Math.round(value * 10) / 10;

/**
 * Believable per-minute metrics for a running service, the same for the same minute: a slow swell,
 * the odd burst of requests, and memory that drifts. Made up: there's no worker in mock mode.
 */
export function mockMetrics(
  serviceId: string,
  window: MetricsWindow,
  now: number = Date.now(),
): MetricPoint[] {
  const seed = hash(serviceId);
  const end = Math.floor(now / 60_000) * 60_000;
  const points: MetricPoint[] = [];
  for (let back = WINDOW_MINUTES[window] - 1; back >= 0; back -= 1) {
    const time = end - back * 60_000;
    const minute = time / 60_000;
    const swell = (Math.sin(minute / 37 + seed) + 1) / 2;
    const burst = noise(seed + minute) > 0.9 ? 2 + noise(minute) * 4 : 0;
    points.push({
      ts: new Date(time).toISOString(),
      cpuPct: round(2 + swell * 7 + burst * 4 + noise(seed * 7 + minute) * 1.5),
      memMb: round(120 + (seed % 3) * 45 + swell * 28 + noise(seed + minute * 3) * 5),
      netRxKb: round(18 + swell * 55 + burst * 45 + noise(minute + 11) * 12),
      netTxKb: round(35 + swell * 110 + burst * 90 + noise(minute + 29) * 20),
    });
  }
  return points;
}

/** The demo's usage: every running service ran all week, at its limits. */
export function mockUsage(
  projectId: string,
  services: Service[],
  now: number = Date.now(),
): ProjectUsage {
  const rows = services.map((service) => {
    const hours = service.activeDeploymentId ? WEEK_HOURS : 0;
    const vcpuHours = service.cpu * hours;
    const gbHours = (service.memoryMb / 1024) * hours;
    return {
      serviceId: service.id,
      serviceName: service.name,
      vcpuHours,
      gbHours,
      estimatedCostUsd:
        Math.round((vcpuHours * PRICING.vcpuHourUsd + gbHours * PRICING.gbHourUsd) * 1e4) / 1e4,
    };
  });
  const sum = (key: "vcpuHours" | "gbHours" | "estimatedCostUsd") =>
    Math.round(rows.reduce((total, row) => total + row[key], 0) * 1e4) / 1e4;
  return {
    projectId,
    from: new Date(now - WEEK_HOURS * 3_600_000).toISOString(),
    to: new Date(now).toISOString(),
    services: rows,
    total: {
      vcpuHours: sum("vcpuHours"),
      gbHours: sum("gbHours"),
      estimatedCostUsd: sum("estimatedCostUsd"),
    },
    pricing: { ...PRICING, illustrative: true },
  };
}
