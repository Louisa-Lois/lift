"use client";

import type { DeploymentStatus } from "@lift/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDownIcon, ChevronUpIcon, ExternalLinkIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Pup } from "@/components/brand/pup";
import { LogViewer } from "@/components/log-viewer";
import { Button } from "@/components/ui/button";
import { useDeployment } from "@/lib/hooks/use-deployments";
import { useLogStream } from "@/lib/hooks/use-log-stream";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

const STEPS = ["Committed", "Building", "Deploying", "Live"] as const;

/** How far along the lift-off is: 0 committed … 3 live. */
function stepOf(status: DeploymentStatus | undefined): number {
  switch (status) {
    case "building":
      return 1;
    case "deploying":
      return 2;
    case "active":
      return 3;
    default:
      return 0;
  }
}

/**
 * After "Commit & deploy" (UI-03): the lift-off, along the bottom of the editor. Four steps,
 * Committed → Building → Deploying → Live, with the rocket climbing them, and the build log
 * streaming underneath, so nobody has to leave the editor to watch it. It ends on Live, with a
 * link to the site, or on the failure, with a link to the deployment's diagnosis.
 */
export function Liftoff({
  projectId,
  deploymentId,
  liveUrl,
  onClose,
}: {
  projectId: string;
  deploymentId: string;
  liveUrl?: string;
  onClose: () => void;
}) {
  const deployment = useDeployment(deploymentId);
  const log = useLogStream(deploymentId);
  const [showLog, setShowLog] = useState(true);
  const status = log.endStatus ?? deployment.data?.status;
  const failed = status === "failed" || status === "canceled";
  const step = stepOf(status);
  const live = status === "active";
  const serviceId = deployment.data?.serviceId;
  const queryClient = useQueryClient();

  // Each step it reaches, the status bar and the service's deployments catch up with it.
  useEffect(() => {
    if (!serviceId || !status) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.deployments(serviceId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.deployment(deploymentId) });
  }, [queryClient, serviceId, status, deploymentId]);

  return (
    <section aria-label="Deployment" className="ground-panel shrink-0 border-t">
      <div className="flex items-center gap-4 px-4 py-3">
        <Pup
          pose={live ? "success" : failed ? "failed" : step === 0 ? "running" : "building"}
          className="w-12 shrink-0"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="font-heading font-medium text-sm" role="status">
            {live
              ? "Live. Your commit is deployed."
              : failed
                ? status === "canceled"
                  ? "The deployment was cancelled."
                  : "The deployment failed."
                : `${STEPS[step]}…`}
          </p>
          <ol className="relative flex items-center gap-1" aria-label="Lift-off progress">
            {STEPS.map((label, index) => {
              const done = index < step || live;
              const current = index === step && !live && !failed;
              return (
                <li key={label} className="flex flex-1 items-center gap-1">
                  <span
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-full border-2 font-mono text-[0.6rem]",
                      done && "border-(--status-active) bg-(--status-active) text-background",
                      current && "border-primary text-primary",
                      failed && index === step && "border-(--status-failed) text-(--status-failed)",
                      !done && !current && !(failed && index === step) && "text-muted-foreground",
                    )}
                    aria-hidden="true"
                  >
                    {done ? "✓" : failed && index === step ? "!" : index + 1}
                  </span>
                  <span
                    className={cn(
                      "truncate text-xs",
                      done || current ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {label}
                    <span className="sr-only">
                      {done ? ", done" : current ? ", in progress" : ""}
                    </span>
                  </span>
                  {index < STEPS.length - 1 ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-0.5 flex-1 rounded-full",
                        done ? "bg-(--status-active)" : "bg-border",
                      )}
                    />
                  ) : null}
                </li>
              );
            })}
            {/* The rocket climbs along the steps */}
            {/* biome-ignore lint/performance/noImgElement: a static SVG from public/brand */}
            <img
              src="/brand/lift-mark.svg"
              alt=""
              width={86}
              height={212}
              aria-hidden="true"
              className="ground-climb pointer-events-none absolute -top-5 h-5 w-auto rotate-90"
              style={{
                left: `calc(${(Math.min(step, 3) / 3) * 100}% - ${step === 3 ? 1.5 : 0}rem)`,
              }}
            />
          </ol>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {live && liveUrl ? (
            <Button asChild size="sm" className="rounded-full">
              <a href={liveUrl} target="_blank" rel="noreferrer">
                Open site
                <ExternalLinkIcon aria-hidden="true" />
              </a>
            </Button>
          ) : null}
          <Button asChild variant="outline" size="sm" className="rounded-full">
            <Link href={`/p/${projectId}/deployments/${deploymentId}`}>
              {failed ? "See what went wrong" : "Deployment"}
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={showLog ? "Hide the build log" : "Show the build log"}
            aria-expanded={showLog}
            onClick={() => setShowLog((open) => !open)}
          >
            {showLog ? (
              <ChevronDownIcon aria-hidden="true" />
            ) : (
              <ChevronUpIcon aria-hidden="true" />
            )}
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <XIcon aria-hidden="true" />
          </Button>
        </div>
      </div>
      {showLog ? (
        <div className="px-4 pb-3">
          <LogViewer
            lines={log.lines}
            state={log.state}
            className="h-44 min-h-0 rounded-xl"
            emptyText="The build log starts in a moment."
          />
        </div>
      ) : null}
    </section>
  );
}
