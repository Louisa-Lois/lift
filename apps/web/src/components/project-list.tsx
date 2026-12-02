import type { ProjectListItem } from "@lift/shared";
import Link from "next/link";
import { LatestDeploy, ProjectMark } from "@/components/project-card";
import { STATUS_STYLES, StatusDot } from "@/components/status-badge";
import { plural } from "@/lib/format";

/** /projects as a list (UI-03): a row per project with its services' statuses and latest deploy. */
export function ProjectList({ projects, now }: { projects: ProjectListItem[]; now?: number }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div
        aria-hidden="true"
        className="hidden grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,20rem)] gap-4 border-b bg-muted/40 px-4 py-2.5 font-medium text-muted-foreground text-xs md:grid"
      >
        <span>Project</span>
        <span>Services</span>
        <span>Latest deploy</span>
      </div>
      <ul className="divide-y">
        {projects.map((project) => (
          <li key={project.id}>
            <Link
              href={`/p/${project.id}`}
              className="grid grid-cols-[minmax(0,1fr)] items-center gap-2 px-4 py-3 outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,20rem)] md:gap-4"
            >
              <span className="flex min-w-0 items-center gap-3">
                <ProjectMark name={project.name} className="size-8 text-xs" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium text-sm">{project.name}</span>
                  <span className="text-muted-foreground text-xs">
                    {plural(project.services.length, "service")} ·{" "}
                    {plural(project.databases.length, "database")}
                  </span>
                </span>
              </span>
              <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-xs">
                {project.services.length === 0 ? (
                  <span className="text-muted-foreground">No services yet</span>
                ) : (
                  project.services.map((service) => (
                    <span key={service.id} className="flex items-center gap-1.5">
                      <StatusDot status={service.status} />
                      {service.name}
                      <span className="sr-only">
                        : {service.status ? STATUS_STYLES[service.status].label : "Not deployed"}
                      </span>
                    </span>
                  ))
                )}
              </span>
              <span className="flex min-w-0 items-center gap-2 text-muted-foreground text-xs">
                <LatestDeploy project={project} now={now} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
