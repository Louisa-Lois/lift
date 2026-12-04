"use client";

import type { MetricsWindow, Service } from "@lift/shared";
import { ActivityIcon } from "lucide-react";
import { useState } from "react";
import { kilobytes, megabytes, percent } from "@/components/metrics/format";
import { MetricChart } from "@/components/metrics/metric-chart";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useServiceMetrics } from "@/lib/hooks/use-metrics";
import { cn } from "@/lib/utils";

const RANGES: { value: MetricsWindow; label: string; summary: string; ms: number }[] = [
  { value: "1h", label: "1 hour", summary: "the last hour", ms: 60 * 60 * 1000 },
  { value: "6h", label: "6 hours", summary: "the last 6 hours", ms: 6 * 60 * 60 * 1000 },
  { value: "24h", label: "24 hours", summary: "the last 24 hours", ms: 24 * 60 * 60 * 1000 },
];

/**
 * The service panel's Metrics tab (docs/prd/02-frontend.md): CPU, memory and network over the last
 * hour, 6 hours or day, from what the worker samples every 15 seconds (BE-13), one point a minute.
 */
export function MetricsTab({ service }: { service: Service }) {
  const [range, setRange] = useState<MetricsWindow>("1h");
  const metrics = useServiceMetrics(service.id, range);
  const chosen =
    RANGES.find((option) => option.value === range) ?? (RANGES[0] as (typeof RANGES)[0]);
  const to = metrics.dataUpdatedAt || Date.now();
  const from = to - chosen.ms;
  const points = metrics.data?.points ?? [];
  const shared = { points, from, to, windowLabel: chosen.summary };

  return (
    <section aria-label="Metrics" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground text-xs">Sampled every 15 seconds, a point a minute.</p>
        <fieldset className="flex gap-1 rounded-full bg-muted p-1">
          <legend className="sr-only">Time range</legend>
          {RANGES.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={option.value === range}
              onClick={() => setRange(option.value)}
              className={cn(
                "rounded-full px-3 py-1 font-medium text-xs transition-colors",
                option.value === range
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </fieldset>
      </div>

      {metrics.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-52 rounded-[1.4rem]" />
          <Skeleton className="h-52 rounded-[1.4rem]" />
        </div>
      ) : metrics.isError ? (
        <div role="alert" className="pebble flex flex-col items-start gap-2 p-4 text-sm">
          The metrics didn't load.
          <Button size="sm" variant="outline" onClick={() => metrics.refetch()}>
            Try again
          </Button>
        </div>
      ) : points.length === 0 ? (
        <div className="pebble flex flex-col items-center gap-2 px-6 py-10 text-center">
          <ActivityIcon className="size-6 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium">No samples in {chosen.summary}</p>
          <p className="max-w-sm text-muted-foreground text-sm">
            {service.activeDeploymentId
              ? "Lift reads the running app every 15 seconds; the first point shows within a minute."
              : "Metrics start once the service is running."}
          </p>
        </div>
      ) : (
        <>
          <MetricChart
            {...shared}
            title="CPU"
            detail={`Share of its ${service.cpu} vCPU limit`}
            lines={[{ key: "cpuPct", label: "CPU", color: "var(--chart-1)" }]}
            format={percent}
            floor={1}
          />
          <MetricChart
            {...shared}
            title="Memory"
            detail={`In use, of its ${service.memoryMb} MB`}
            lines={[{ key: "memMb", label: "Memory", color: "var(--chart-2)" }]}
            format={megabytes}
            limit={service.memoryMb}
          />
          <MetricChart
            {...shared}
            title="Network"
            detail="Moved each minute"
            lines={[
              { key: "netRxKb", label: "In", color: "var(--chart-3)" },
              { key: "netTxKb", label: "Out", color: "var(--chart-4)" },
            ]}
            format={kilobytes}
            floor={1}
          />
        </>
      )}
    </section>
  );
}
