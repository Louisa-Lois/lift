"use client";

import type { Service } from "@lift/shared";
import { BoxIcon, ExternalLinkIcon, GitBranchIcon, RocketIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CpuSparkline } from "@/components/metrics/cpu-sparkline";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/format";
import { useDeploy } from "@/lib/hooks/use-deployments";
import { showProblem } from "@/lib/problems";
import { cn } from "@/lib/utils";

/**
 * A service on the project canvas (FE-06): name, latest status, repo and branch, when it last
 * deployed, and its address once live. The whole card opens the service panel; Deploy and the
 * address work on their own. `data-canvas-node` is where the canvas's lines attach.
 */
export function ServiceCard({
  service,
  selected,
  canDeploy,
  now = Date.now(),
}: {
  service: Service;
  selected: boolean;
  canDeploy: boolean;
  now?: number;
}) {
  const router = useRouter();
  const deploy = useDeploy();
  const latest = service.latestDeployment;
  const host = new URL(service.url).host;

  async function deployNow() {
    try {
      const deployment = await deploy.mutateAsync(service.id);
      router.push(`/p/${deployment.projectId}/deployments/${deployment.id}`);
    } catch (error) {
      showProblem(error);
    }
  }

  return (
    <div
      data-canvas-node={service.id}
      data-selected={selected || undefined}
      data-status={latest?.status}
      className={cn(
        "orbit-node pebble relative flex flex-col gap-3 p-4",
        selected && "is-selected",
      )}
    >
      <div className="flex items-start gap-3">
        <span className="node-mark" data-status={latest?.status} aria-hidden="true">
          <BoxIcon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {/* Stretched over the card, so a click anywhere opens the panel. */}
          <Link
            href={`/p/${service.projectId}?service=${service.id}&tab=deployments`}
            scroll={false}
            className="zone-display truncate text-lg after:absolute after:inset-0 after:rounded-[1.6rem] focus-visible:underline focus-visible:outline-none"
          >
            {service.name}
          </Link>
          <span className="flex min-w-0 items-center gap-1 text-muted-foreground text-xs">
            <GitBranchIcon className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {service.repo.owner}/{service.repo.name} · {service.repo.branch}
            </span>
          </span>
        </div>
        {latest ? (
          <StatusBadge status={latest.status} className="shrink-0" />
        ) : (
          <Badge variant="outline" className="shrink-0 font-normal text-muted-foreground">
            Not deployed
          </Badge>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 text-xs">
        <div className="flex min-w-0 flex-col gap-0.5">
          {service.activeDeploymentId ? (
            <a
              href={service.url}
              target="_blank"
              rel="noreferrer"
              className="relative z-10 flex min-w-0 items-center gap-1 font-mono text-foreground hover:underline"
            >
              <span className="truncate">{host}</span>
              <ExternalLinkIcon className="size-3 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <span className="truncate font-mono text-muted-foreground" title="Live after a deploy">
              {host}
            </span>
          )}
          <span className="text-muted-foreground">
            {latest?.status === "active"
              ? `Live · deployed ${timeAgo(latest.createdAt, now)}`
              : latest
                ? `Last deploy ${timeAgo(latest.createdAt, now)}`
                : "Never deployed"}
          </span>
          {service.activeDeploymentId ? <CpuSparkline serviceId={service.id} /> : null}
        </div>
        {canDeploy ? (
          <Button
            variant="outline"
            size="sm"
            onClick={deployNow}
            disabled={deploy.isPending}
            className="relative z-10 shrink-0"
            aria-label={`Deploy ${service.name}`}
          >
            <RocketIcon aria-hidden="true" />
            {deploy.isPending ? "Deploying…" : "Deploy"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
