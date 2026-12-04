"use client";

import { isLiftApiError } from "@lift/shared";
import { FolderGit2Icon, PlusIcon, SettingsIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { ActivityFeed } from "@/components/activity-feed";
import { AskLiftButton } from "@/components/ask-lift/ask-lift";
import { DatabasesSection } from "@/components/databases-section";
import { EmptyState } from "@/components/empty-state";
import { ProjectCanvas } from "@/components/project-canvas";
import { ServicePanel } from "@/components/service-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { plural, timeAgo } from "@/lib/format";
import { useProjectEvents } from "@/lib/hooks/use-project-events";
import { useProject } from "@/lib/hooks/use-projects";

const ROLES = { owner: null, editor: "Editor", viewer: "Viewer" } as const;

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
      <div role="status" aria-label="Loading project" className="flex flex-col gap-6">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-40 rounded-lg" />
      </div>
    );
  }
  if (project.isError) {
    const missing = isLiftApiError(project.error) && project.error.status === 404;
    return (
      <EmptyState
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
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            href="/projects"
            className="w-fit text-muted-foreground text-xs hover:text-foreground"
          >
            Projects
          </Link>
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate font-heading font-semibold text-xl">{name}</h1>
            {ROLES[role] ? (
              <Badge variant="outline" className="font-normal text-muted-foreground">
                {ROLES[role]}
              </Badge>
            ) : null}
          </div>
          <p className="text-muted-foreground text-sm">
            {plural(services.length, "service")} · {plural(databases.length, "database")}
            {lastDeploy ? ` · Last deploy ${timeAgo(lastDeploy)}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <AskLiftButton />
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
      {/* The activity sits beside the canvas where there's room for both, and below it elsewhere. */}
      <div className="grid gap-6 min-[1400px]:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {services.length === 0 ? (
            <EmptyState
              icon={<FolderGit2Icon className="size-8" />}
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
        <aside className="min-w-0 border-t pt-6 min-[1400px]:sticky min-[1400px]:top-8 min-[1400px]:max-h-[calc(100dvh-4rem)] min-[1400px]:self-start min-[1400px]:overflow-y-auto min-[1400px]:border-t-0 min-[1400px]:border-l min-[1400px]:pt-0 min-[1400px]:pl-6">
          <ActivityFeed project={project.data} />
        </aside>
      </div>
      {/* useSearchParams needs a Suspense boundary in the App Router. */}
      <Suspense fallback={null}>
        <ServicePanel services={services} canEdit={canDeploy} />
      </Suspense>
    </div>
  );
}
