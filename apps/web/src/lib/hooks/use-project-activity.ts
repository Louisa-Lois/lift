"use client";

import { useQuery } from "@tanstack/react-query";
import { ACTIVITY_LIMIT } from "@/lib/activity";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";

/**
 * The project's recent activity, newest first (`GET /projects/:id/events`). The page's event
 * stream puts each new event at the top of this list as it happens (applyProjectEvent).
 */
export function useProjectActivity(projectId: string) {
  return useQuery({
    queryKey: queryKeys.activity(projectId),
    queryFn: () => api.projects.events(projectId, { limit: ACTIVITY_LIMIT }),
  });
}
