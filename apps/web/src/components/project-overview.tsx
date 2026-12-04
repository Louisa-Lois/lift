"use client";

import type { ProjectDetail } from "@lift/shared";
import { isLiftApiError } from "@lift/shared";
import { GaugeIcon, PlusIcon, SettingsIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { ActivityFeed } from "@/components/activity-feed";
import { AskLiftButton } from "@/components/ask-lift/ask-lift";
import { Pup, type PupPose } from "@/components/brand/pup";
import { DatabasesSection } from "@/components/databases-section";
import { EmptyState } from "@/components/empty-state";
import { LiveDot, MissionStat } from "@/components/orbit/orbit-pieces";
import { OrbitScreen } from "@/components/orbit/orbit-screen";
import { ProjectCanvas } from "@/components/project-canvas";
import { ProjectMark } from "@/components/project-card";
import { ServicePanel } from "@/components/service-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { timeAgo } from "@/lib/format";
import { useProjectEvents } from "@/lib/hooks/use-project-events";
import { useProject } from "@/lib/hooks/use-projects";

const ROLES = { owner: null, editor: "Editor", viewer: "Viewer" } as const;

/** The pup that fits the project's health: something broke, something's on its way, all live. */
function healthOf(services: ProjectDetail["services"]): { pose: PupPose; live: number } {
  const statuses = services.map((service) => service.latestDeployment?.status);
  const live = services.filter((service) => service.activeDeploymentId).length;
  if (statuses.includes("failed")) return { pose: "failed", live };
  if (statuses.some((status) => status === "building")) return { pose: "building", live };
  if (statuses.some((status) => status === "deploying" || status === "queued")) {
    return { pose: "running", live };
  }
  if (live > 0 && live === services.length) return { pose: "success", live };
  return { pose: "standing", live };
}

/**
 * /p/[projectId]: the project canvas (FE-06) with its services and databases, and the project's
 * activity beside it (UI-03), both kept live by the project's event stream; the service panel
 * opens over them. An empty project invites a deploy from GitHub.
 */
export function ProjectOverview({ projectId }: { projectId: string }) {
  useProjectEvents(projectId);
  const project = useProject(projectId);

  if (project.isPending) {
    return (
      <OrbitScreen>
        <div role="status" aria-label="Loading project" className="flex flex-col gap-6">
          <Skeleton className="h-36 rounded-[1.75rem]" />
          <Skeleton className="h-72 rounded-[1.75rem]" />
        </div>
      </OrbitScreen>
    );
  }
  if (project.isError) {
    const missing = isLiftApiError(project.error) && project.error.status === 404;
    return (
      <EmptyState
        pup="confused"
        title={missing ? "Project not found" : "Couldn't load this project"}
        description={
          missing
            ? "It doesn't exist, or you aren't a member of it."
            : "Check your connection and try again."
        }
        action={
          missing ? (
            <Button asChild variant="outline">
              <Link href="/projects">Back to projects</Link>
            </Button>
          ) : (
            <Button variant="outline" onClick={() => void project.refetch()}>
              Try again
            </Button>
          )
        }
      />
    );
  }

  const { name, role, services, databases } = project.data;
  const canDeploy = role !== "viewer";
  const newService = `/new?project=${encodeURIComponent(projectId)}`;
  const lastDeploy = services
    .flatMap((service) => (service.latestDeployment ? [service.latestDeployment.createdAt] : []))
    .sort()
    .at(-1);
  const health = healthOf(services);
  return (
    <OrbitScreen>
      <header className="pebble mission-hero grid gap-5 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 items-center gap-4">
          <ProjectMark name={name} className="mission-planet size-16 text-base" />
          <div className="flex min-w-0 flex-col gap-1">
            <Link
              href="/projects"
              className="zone-label w-fit font-semibold text-[0.68rem] text-muted-foreground hover:text-foreground"
            >
              Projects
            </Link>
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="zone-display truncate text-3xl sm:text-4xl">{name}</h1>
              {ROLES[role] ? (
                <Badge variant="outline" className="font-normal text-muted-foreground">
                  {ROLES[role]}
                </Badge>
              ) : null}
            </div>
            {health.live > 0 ? (
              <LiveDot label={`${health.live} of ${services.length} live`} />
            ) : null}
          </div>
        </div>
        <Pup
          pose={health.pose}
          className="mission-pup hidden w-24 shrink-0 md:row-span-2 md:inline-block"
        />
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <dl className="flex gap-8">
            <MissionStat label="Services">{services.length}</MissionStat>
            <MissionStat label="Databases">{databases.length}</MissionStat>
            <MissionStat label="Last deploy">{lastDeploy ? timeAgo(lastDeploy) : "—"}</MissionStat>
          </dl>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <AskLiftButton />
            <Button asChild variant="outline">
              <Link href={`/p/${projectId}/usage`}>
                <GaugeIcon aria-hidden="true" />
                Usage
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/p/${projectId}/settings`}>
                <SettingsIcon aria-hidden="true" />
                Settings
              </Link>
            </Button>
            {canDeploy && services.length > 0 ? (
              <Button asChild>
                <Link href={newService}>
                  <PlusIcon aria-hidden="true" />
                  New service
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </header>
      {/* The activity sits beside the canvas where there's room for both, and below it elsewhere. */}
      <div className="grid gap-6 min-[1400px]:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {services.length === 0 ? (
            <EmptyState
              pup="sleeping"
              className="pebble border-solid"
              title={canDeploy ? "Deploy from GitHub" : "No services yet"}
              description={
                canDeploy
                  ? "Pick a repo. Lift builds it and runs it at its own address."
                  : "An editor or the owner can deploy the first service."
              }
              action={
                canDeploy ? (
                  <Button asChild size="lg">
                    <Link href={newService}>Deploy from GitHub</Link>
                  </Button>
                ) : null
              }
            />
          ) : (
            // useSearchParams (the selected card) needs a Suspense boundary in the App Router.
            <Suspense fallback={<Skeleton className="h-72 rounded-xl" />}>
              <ProjectCanvas project={project.data} canDeploy={canDeploy} />
            </Suspense>
          )}
          {services.length === 0 && databases.length > 0 ? (
            <DatabasesSection projectId={projectId} databases={databases} canEdit={canDeploy} />
          ) : null}
        </div>
        <aside className="pebble mission-log min-w-0 p-5 min-[1400px]:sticky min-[1400px]:top-8 min-[1400px]:max-h-[calc(100dvh-4rem)] min-[1400px]:self-start min-[1400px]:overflow-y-auto">
          <ActivityFeed project={project.data} />
        </aside>
      </div>
      {/* useSearchParams needs a Suspense boundary in the App Router. */}
      <Suspense fallback={null}>
        <ServicePanel services={services} canEdit={canDeploy} />
      </Suspense>
    </OrbitScreen>
  );
}
