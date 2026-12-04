"use client";

import type { CursorPage, Domain, Service } from "@lift/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";

/** A service's domains (BE-22): the generated one first, then custom ones. */
export function useDomains(serviceId: string) {
  return useQuery({
    queryKey: queryKeys.domains(serviceId),
    queryFn: () => api.domains.list(serviceId),
  });
}

/**
 * What someone types or pastes, as the hostname the API wants: a URL's host, lowercase, without
 * a trailing dot or slash.
 */
export function cleanHostname(input: string): string {
  const trimmed = input.trim().toLowerCase();
  const withoutScheme = trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  return withoutScheme.split(/[/?#]/)[0]?.replace(/\.$/, "") ?? "";
}

/** Adds a custom domain; it's pending until its DNS is verified. */
export function useAddDomain(serviceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (hostname: string) => api.domains.create(serviceId, { hostname }),
    onSuccess: (domain) => {
      queryClient.setQueryData<CursorPage<Domain>>(queryKeys.domains(serviceId), (page) =>
        page ? { ...page, data: [...page.data, domain] } : page,
      );
    },
  });
}

/**
 * Checks a domain's DNS. Once it points at the service, it's active, and the running app may be
 * starting again with it: the service and its deployments are fetched again.
 */
export function useVerifyDomain(service: Pick<Service, "id" | "projectId">) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (domainId: string) => api.domains.verify(domainId),
    onSuccess: (domain) => {
      queryClient.setQueryData<CursorPage<Domain>>(queryKeys.domains(service.id), (page) =>
        page
          ? { ...page, data: page.data.map((row) => (row.id === domain.id ? domain : row)) }
          : page,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.deployments(service.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.service(service.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.project(service.projectId) });
    },
  });
}

/** Removes a custom domain; an active one stops answering once the app has restarted without it. */
export function useRemoveDomain(service: Pick<Service, "id" | "projectId">) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (domainId: string) => api.domains.delete(domainId),
    onSuccess: (_result, domainId) => {
      queryClient.setQueryData<CursorPage<Domain>>(queryKeys.domains(service.id), (page) =>
        page ? { ...page, data: page.data.filter((row) => row.id !== domainId) } : page,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.deployments(service.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.project(service.projectId) });
    },
  });
}
