"use client";

import type { MetricsWindow } from "@lift/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";

/** The worker samples every 15 seconds, so the charts ask again as often. */
export const METRICS_REFRESH_MS = 15_000;

/** A service's CPU, memory and network per minute (BE-13), refreshed as new samples arrive. */
export function useServiceMetrics(
  serviceId: string,
  window: MetricsWindow = "1h",
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.metrics(serviceId, window),
    queryFn: () => api.services.metrics(serviceId, { window }),
    refetchInterval: METRICS_REFRESH_MS,
    enabled: options.enabled ?? true,
  });
}

/** A project's usage over the last 7 days, with its illustrative cost (PRD 01). */
export function useProjectUsage(projectId: string) {
  return useQuery({
    queryKey: queryKeys.usage(projectId),
    queryFn: () => api.projects.usage(projectId),
    refetchInterval: 60_000,
  });
}
