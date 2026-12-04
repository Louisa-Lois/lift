"use client";

import type { Service } from "@lift/shared";
import {
  BoxIcon,
  CodeIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RestartServiceButton } from "@/components/deployment-actions";
import { MetricsTab } from "@/components/metrics/metrics-tab";
import { LiveDot } from "@/components/orbit/orbit-pieces";
import { Space } from "@/components/orbit/space";
import { ServiceDeployments } from "@/components/service-deployments";
import { ServiceLogs } from "@/components/service-logs";
import { ServiceSettingsTab } from "@/components/service-settings-tab";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VariablesTab } from "@/components/variables-tab";
import { timeAgo } from "@/lib/format";

const TABS = ["deployments", "variables", "logs", "metrics", "settings"] as const;
type Tab = (typeof TABS)[number];

/**
 * The service panel (docs/prd/02-frontend.md): a sheet over the project page that keeps the URL in
 * sync (`?service=&tab=`), so it can be shared. Deployments, Variables, Logs (what the running app
 * prints, FE-09), Metrics (CPU, memory and network, BE-13) and Settings (autofix); FE-06 brings the
 * canvas under it.
 */
export function ServicePanel({ services, canEdit }: { services: Service[]; canEdit: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const service = services.find((candidate) => candidate.id === params.get("service")) ?? null;
  const requested = params.get("tab");
  const tab: Tab = TABS.find((name) => name === requested) ?? "deployments";

  function go(next: { service: string | null; tab: Tab | null }) {
    const query = new URLSearchParams(params);
    for (const [name, value] of Object.entries(next)) {
      if (value === null) query.delete(name);
      else query.set(name, value);
    }
    const search = query.toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  }

  return (
    <Sheet
      open={service !== null}
      onOpenChange={(open) => {
        if (!open) go({ service: null, tab: null });
      }}
    >
      <SheetContent
        side="right"
        className="service-sheet zone-orbit overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-3xl"
      >
        {service ? (
          <>
            <SheetHeader className="service-sheet-header shrink-0 gap-2 pr-12">
              <Space planet={false} />
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className="node-mark"
                  data-status={service.latestDeployment?.status}
                  aria-hidden="true"
                >
                  <BoxIcon className="size-5" />
                </span>
                <SheetTitle className="zone-display truncate text-3xl">{service.name}</SheetTitle>
                {service.latestDeployment ? (
                  <StatusBadge status={service.latestDeployment.status} />
                ) : null}
                {canEdit && service.activeDeploymentId ? (
                  <RestartServiceButton serviceId={service.id} serviceName={service.name} />
                ) : null}
                <Button variant="ghost" size="sm" asChild>
                  <Link href={`/p/${service.projectId}/services/${service.id}/editor`}>
                    <CodeIcon aria-hidden="true" />
                    Open editor
                  </Link>
                </Button>
              </div>
              <SheetDescription asChild>
                {service.activeDeploymentId ? (
                  <a
                    href={service.url}
                    target="_blank"
                    rel="noreferrer"
                    className="live-link flex w-fit items-center gap-1.5 font-mono text-sm"
                  >
                    <LiveDot label="" />
                    {new URL(service.url).host}
                    <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="font-mono text-xs">{new URL(service.url).host}</span>
                )}
              </SheetDescription>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
                <span className="flex min-w-0 items-center gap-1">
                  <GitBranchIcon className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {service.repo.owner}/{service.repo.name} · {service.repo.branch}
                  </span>
                </span>
                {service.latestDeployment ? (
                  <span className="flex items-center gap-1">
                    <GitCommitHorizontalIcon className="size-3 shrink-0" aria-hidden="true" />
                    <span className="font-mono text-foreground">
                      {service.latestDeployment.commitSha.slice(0, 7)}
                    </span>
                    · deployed {timeAgo(service.latestDeployment.createdAt)}
                  </span>
                ) : (
                  <span>Not deployed yet</span>
                )}
              </p>
            </SheetHeader>
            <Tabs
              value={tab}
              onValueChange={(value) => go({ service: service.id, tab: value as Tab })}
              className="px-4 pb-6"
            >
              <TabsList className="orbit-tabs">
                <TabsTrigger value="deployments">Deployments</TabsTrigger>
                <TabsTrigger value="variables">Variables</TabsTrigger>
                <TabsTrigger value="logs">Logs</TabsTrigger>
                <TabsTrigger value="metrics">Metrics</TabsTrigger>
                <TabsTrigger value="settings">Settings</TabsTrigger>
              </TabsList>
              <TabsContent value="deployments" className="pebble mt-3 overflow-hidden">
                <ServiceDeployments service={service} canEdit={canEdit} />
              </TabsContent>
              <TabsContent value="variables" className="mt-3">
                <VariablesTab
                  service={service}
                  canEdit={canEdit}
                  onDeployed={() => go({ service: service.id, tab: "deployments" })}
                />
              </TabsContent>
              <TabsContent value="logs" className="mt-3">
                <ServiceLogs service={service} />
              </TabsContent>
              <TabsContent value="metrics" className="mt-3">
                <MetricsTab service={service} />
              </TabsContent>
              <TabsContent value="settings" className="mt-3">
                <ServiceSettingsTab service={service} canEdit={canEdit} />
              </TabsContent>
            </Tabs>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
