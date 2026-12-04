"use client";

import {
  type DeploymentErrorCode,
  type DeploymentStatus,
  type DeploymentTrigger,
  isLiftApiError,
  rollbackTarget,
} from "@lift/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon, GitCommitHorizontalIcon, RotateCcwIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AskLiftButton } from "@/components/ask-lift/ask-lift";
import { Pup, type PupPose } from "@/components/brand/pup";
import {
  CancelDeploymentButton,
  RedeployButton,
  RollbackDialog,
} from "@/components/deployment-actions";
import { awaitingDiagnosis, DiagnosisCard } from "@/components/diagnosis-card";
import { EmptyState } from "@/components/empty-state";
import { LogViewer } from "@/components/log-viewer";
import { LaunchSteps, LiveDot, MissionStat } from "@/components/orbit/orbit-pieces";
import { OrbitScreen } from "@/components/orbit/orbit-screen";
import { StatusBadge } from "@/components/status-badge";
import { Timeline } from "@/components/timeline";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDuration, timeAgo } from "@/lib/format";
import { useDeployment, useDeployments } from "@/lib/hooks/use-deployments";
import { useDiagnosis } from "@/lib/hooks/use-diagnosis";
import { useLogStream } from "@/lib/hooks/use-log-stream";
import { useNow } from "@/lib/hooks/use-now";
import { useProjectEvents } from "@/lib/hooks/use-project-events";
import { useProject } from "@/lib/hooks/use-projects";
import { useService } from "@/lib/hooks/use-services";
import { queryKeys } from "@/lib/query-keys";

const IN_PROGRESS = new Set<DeploymentStatus>(["queued", "building", "deploying"]);

const TRIGGERS: Record<DeploymentTrigger, string> = {
  push: "Pushed",
  manual: "Deployed",
  rollback: "Rolled back",
  agent: "Deployed by the assistant",
  editor: "Committed in the editor",
  cli: "Deployed from the CLI",
};

/** The pup for each status: on its way, at work, it's live, it broke, it walked away. */
const POSES: Record<DeploymentStatus, PupPose> = {
  queued: "running",
  building: "building",
  deploying: "running",
  active: "success",
  failed: "failed",
  canceled: "back",
  superseded: "looking",
};

const HEADLINES: Record<DeploymentStatus, string> = {
  queued: "Waiting for a builder",
  building: "Building",
  deploying: "Starting up",
  active: "Live",
  failed: "It didn't make it",
  canceled: "Canceled",
  superseded: "Replaced by a newer deploy",
};

const TRIGGER_SHORT: Record<DeploymentTrigger, string> = {
  push: "Push",
  manual: "Manual",
  rollback: "Rollback",
  agent: "Lift's AI",
  editor: "Editor",
  cli: "CLI",
};

const ERRORS: Record<DeploymentErrorCode, string> = {
  clone_failed: "The clone failed",
  build_failed: "The build failed",
  build_timeout: "The build took too long",
  image_missing: "The image is missing",
  healthcheck_failed: "The health check failed",
  crashed: "The app crashed",
  upstream_unavailable: "Lift had a problem",
};

/**
 * /p/[projectId]/deployments/[deploymentId] (FE-05): status, commit, trigger and duration; the
 * live log; the timeline; "Visit" once it's live. The status follows the project stream, and the
 * log's `end` refreshes it too.
 */
export function DeploymentView({
  projectId,
  deploymentId,
}: {
  projectId: string;
  deploymentId: string;
}) {
  useProjectEvents(projectId);
  const queryClient = useQueryClient();
  const project = useProject(projectId);
  const deployment = useDeployment(deploymentId);
  const service = useService(deployment.data?.serviceId ?? null);
  // The service's recent deployments (the list's cache), for the rollback rule and to know if a
  // build is running. The API checks the rule against all of them.
  const siblings = useDeployments(deployment.data?.serviceId ?? "");
  const logs = useLogStream(deploymentId);
  const running = deployment.data ? IN_PROGRESS.has(deployment.data.status) : false;
  const now = useNow(running);
  // FE-16: the diagnosis of a failure, and the line its evidence points at.
  const waitingClock = useNow(deployment.data?.status === "failed", 5_000);
  const waiting = deployment.data
    ? awaitingDiagnosis(deployment.data, service.data?.autofix ?? false, waitingClock)
    : false;
  const diagnosis = useDiagnosis(deploymentId, {
    enabled: deployment.data?.status === "failed",
    waiting,
  });
  const [highlight, setHighlight] = useState<number | null>(null);
  const logSection = useRef<HTMLElement>(null);
  const showLine = (line: number) => {
    setHighlight(line);
    logSection.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  useEffect(() => {
    if (logs.state === "ended") {
      void queryClient.invalidateQueries({ queryKey: queryKeys.deployment(deploymentId) });
    }
  }, [logs.state, deploymentId, queryClient]);

  if (deployment.isPending) {
    return (
      <OrbitScreen>
        <div role="status" aria-label="Loading deployment" className="flex flex-col gap-6">
          <Skeleton className="h-44 rounded-[1.75rem]" />
          <Skeleton className="h-96 rounded-[1.4rem]" />
        </div>
      </OrbitScreen>
    );
  }
  if (deployment.isError) {
    const missing = isLiftApiError(deployment.error) && deployment.error.status === 404;
    return (
      <EmptyState
        pup="confused"
        title={missing ? "Deployment not found" : "Couldn't load this deployment"}
        description={
          missing
            ? "It doesn't exist, or you aren't a member of its project."
            : "Check your connection and try again."
        }
        action={
          <Button asChild variant="outline">
            <Link href={`/p/${projectId}`}>Back to the project</Link>
          </Button>
        }
      />
    );
  }

  const d = deployment.data;
  const repo = service.data?.repo;
  const canEdit = project.data !== undefined && project.data.role !== "viewer";
  const others = siblings.data?.data ?? [];
  // The rule needs the deployment among its siblings; on page 1 it always is unless it's old.
  const rollback = others.some((other) => other.id === d.id) ? rollbackTarget(d, others) : null;
  const buildInProgress = others.some(
    (other) => other.status === "queued" || other.status === "building",
  );
  const sha = d.commitSha.slice(0, 7);
  const started = Date.parse(d.startedAt ?? d.queuedAt);
  const elapsed = formatDuration((d.finishedAt ? Date.parse(d.finishedAt) : now) - started);

  const reached = d.timeline.map((step) => step.status);
  return (
    <OrbitScreen>
      <header className="pebble deploy-hero flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
          <Pup pose={POSES[d.status]} className="w-24 shrink-0 sm:w-28" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <nav
              aria-label="Breadcrumb"
              className="zone-label flex gap-1.5 font-semibold text-[0.68rem] text-muted-foreground"
            >
              <Link href="/projects" className="hover:text-foreground">
                Projects
              </Link>
              <span aria-hidden="true">/</span>
              <Link href={`/p/${projectId}`} className="hover:text-foreground">
                {project.data?.name ?? "Project"}
              </Link>
            </nav>
            <h1 className="zone-display flex flex-wrap items-center gap-3 text-3xl sm:text-4xl">
              {service.data?.name ?? "Deployment"}
              <StatusBadge status={d.status} />
              {d.status === "active" && service.data?.activeDeploymentId === d.id ? (
                <LiveDot />
              ) : null}
            </h1>
            <p className="text-lg">{HEADLINES[d.status]}</p>
            <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-sm">
              <GitCommitHorizontalIcon className="size-4 shrink-0" aria-hidden="true" />
              {repo ? (
                <a
                  href={`https://github.com/${repo.owner}/${repo.name}/commit/${d.commitSha}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono hover:text-foreground"
                >
                  {sha}
                </a>
              ) : (
                <span className="font-mono">{sha}</span>
              )}
              <span className="max-w-md truncate text-foreground">
                {d.commitMessage ?? "No commit message"}
              </span>
              <span>
                · {TRIGGERS[d.trigger]}
                {d.commitAuthor ? ` · ${d.commitAuthor}` : ""} · {timeAgo(d.createdAt)}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {d.status === "failed" ? (
              <AskLiftButton
                label="Ask Lift why"
                question={`Why did ${service.data?.name ?? "this service"}'s deploy ${sha} fail?`}
              />
            ) : null}
            {canEdit && (d.status === "queued" || d.status === "building") ? (
              <CancelDeploymentButton deployment={d} />
            ) : null}
            {canEdit && rollback?.ok && service.data ? (
              <RollbackDialog
                deployment={d}
                serviceName={service.data.name}
                buildInProgress={buildInProgress}
                trigger={
                  <Button variant="outline">
                    <RotateCcwIcon aria-hidden="true" />
                    Rollback
                  </Button>
                }
              />
            ) : null}
            {canEdit && !running ? <RedeployButton deployment={d} /> : null}
            {d.status === "active" && service.data ? (
              <Button asChild>
                <a href={service.data.url} target="_blank" rel="noreferrer">
                  Visit
                  <ExternalLinkIcon aria-hidden="true" />
                </a>
              </Button>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 border-t border-border/50 pt-4">
          <LaunchSteps status={d.status} reached={reached} />
          <dl className="flex gap-8">
            <MissionStat label={running ? "Running for" : "Took"}>{elapsed}</MissionStat>
            <MissionStat label="Trigger">{TRIGGER_SHORT[d.trigger]}</MissionStat>
          </dl>
        </div>
      </header>

      {d.status === "failed" && d.errorCode ? (
        <div role="alert" className="pebble failure-note px-5 py-3 text-sm">
          <span className="font-medium">{ERRORS[d.errorCode]}.</span>{" "}
          {d.errorMessage ?? "The log below has the details."}
        </div>
      ) : null}
      {d.status === "failed" ? (
        <DiagnosisCard
          projectId={projectId}
          diagnosis={diagnosis.data}
          waiting={waiting}
          lines={logs.lines}
          onEvidence={showLine}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <section ref={logSection} aria-label="Logs" className="min-w-0 scroll-mt-4">
          <LogViewer lines={logs.lines} state={logs.state} highlight={highlight} />
        </section>
        <aside className="pebble flex flex-col gap-3 self-start p-5">
          <h2 className="zone-label font-semibold text-muted-foreground text-xs">Timeline</h2>
          <Timeline steps={d.timeline} />
        </aside>
      </div>
    </OrbitScreen>
  );
}
