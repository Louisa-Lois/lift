"use client";

import { percent } from "@/components/metrics/format";
import { niceMax, runsOf } from "@/components/metrics/metric-chart";
import { useServiceMetrics } from "@/lib/hooks/use-metrics";

const HOUR = 60 * 60 * 1000;

/**
 * A running service's CPU over the last hour, small, for its card on the canvas: a glance that it's
 * alive. Nothing until there are two points.
 */
export function CpuSparkline({ serviceId }: { serviceId: string }) {
  const metrics = useServiceMetrics(serviceId, "1h");
  const points = metrics.data?.points ?? [];
  if (points.length < 2) return null;
  const to = metrics.dataUpdatedAt || Date.now();
  const top = niceMax(Math.max(...points.map((point) => point.cpuPct)) * 1.2, 1);
  const runs = runsOf(
    points.map((point) => ({ t: Date.parse(point.ts), v: point.cpuPct })),
    (time) => ((time - (to - HOUR)) / HOUR) * 600,
    (value) => 140 - (Math.min(value, top) / top) * 140,
  );
  const latest = points.at(-1)?.cpuPct ?? 0;
  return (
    <span className="flex items-center gap-1.5 text-muted-foreground">
      <svg
        viewBox="0 0 600 140"
        preserveAspectRatio="none"
        className="h-4 w-16 overflow-visible"
        aria-hidden="true"
        style={{ color: "var(--chart-1)" }}
      >
        {runs.map((run) => (
          <path
            key={run.line}
            d={run.line}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <span className="tabular-nums">CPU {percent(latest)}</span>
    </span>
  );
}
