"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";

/** Whether Lift's API answers `GET /health`, checked once a minute for the sidebar. */
export function useApiHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: () => api.health(),
    refetchInterval: 60_000,
    retry: 1,
  });
}
