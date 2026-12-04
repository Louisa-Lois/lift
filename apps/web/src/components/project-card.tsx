import type { ProjectListItem } from "@lift/shared";
import { BoxIcon, DatabaseIcon, GitCommitHorizontalIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import "@/components/brand/brand.css";
import { STATUS_STYLES, StatusDot } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { plural, timeAgo } from "@/lib/format";
import { initials } from "@/lib/project-list";
import { cn } from "@/lib/utils";

const ROLE_LABELS = { owner: null, editor: "Editor", viewer: "Viewer" } as const;
const DATABASE_LABELS = { postgres: "Postgres", redis: "Redis" } as const;
/** Services listed on a card before "and N more". */
const SHOWN = 4;

/** Planet colours from the kit: a project always gets the same one, picked from its name. */
const PLANETS: [string, string, string][] = [
  ["nebula-purple", "deep-violet", "moonlit-lilac"],
  ["tangerine-tide", "coral-kiss", "sunlit-amber"],
  ["electric-cyan", "deep-azure", "sky-blue"],
  ["pistachio", "stormy-teal", "frosted-mint"],
  ["coral-kiss", "orchid-dream", "dawn-lavender"],
  ["sunlit-amber", "heat-marker", "starlight-gold"],
];

function planetFor(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return PLANETS[hash % PLANETS.length] ?? PLANETS[0];
}

/** A project's mark on cards and in the list: a small ringed planet with its initials. */
export function ProjectMark({ name, className }: { name: string; className?: string }) {
  const [a, b, ring] = planetFor(name) as [string, string, string];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "planet-mark flex size-10 shrink-0 items-center justify-center font-heading font-semibold text-(--lift-cloud-white) text-xs",
        className,
      )}
      style={
        {
          "--planet-a": `var(--lift-${a})`,
          "--planet-b": `var(--lift-${b})`,
          "--planet-ring": `var(--lift-${ring})`,
        } as CSSProperties
      }
    >
      <span className="relative z-10 drop-shadow-sm">{initials(name)}</span>
    </span>
  );
}

/** The newest deployment's commit and age, or "Not deployed yet". */
export function LatestDeploy({ project, now }: { project: ProjectListItem; now?: number }) {
  const latest = project.latestDeployment;
  if (!latest) return <span>Not deployed yet</span>;
  const message = latest.commitMessage?.split("\n", 1)[0]?.trim();
  return (
    <>
      <GitCommitHorizontalIcon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="shrink-0 font-mono text-foreground">{latest.commitSha.slice(0, 7)}</span>
      <span className="min-w-0 flex-1 truncate">{message || "No commit message"}</span>
      <span className="shrink-0">{timeAgo(latest.createdAt, now)}</span>
    </>
  );
}

/**
 * One project on /projects (UI-03): its mark and counts, each service with its live status, its
 * databases, and the commit it last deployed.
 */
export function ProjectCard({ project, now }: { project: ProjectListItem; now?: number }) {
  const role = ROLE_LABELS[project.role];
  const hidden = project.services.length - SHOWN;
  return (
    <Link
      href={`/p/${project.id}`}
      className="group shape-pebble outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <article className="shape-pebble flex h-full flex-col overflow-hidden border bg-card text-card-foreground shadow-sm transition-all duration-300 group-hover:border-primary/60 group-hover:shadow-xl motion-safe:group-hover:-translate-y-1">
        <header className="flex items-start gap-3 p-5 pb-3">
          <ProjectMark name={project.name} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2 className="truncate font-heading font-semibold text-lg">{project.name}</h2>
            <p className="text-muted-foreground text-xs">
              {plural(project.services.length, "service")} ·{" "}
              {plural(project.databases.length, "database")}
            </p>
          </div>
          {role ? (
            <Badge variant="outline" className="shrink-0 font-normal text-muted-foreground">
              {role}
            </Badge>
          ) : null}
        </header>
        <ul
          aria-label="Services and databases"
          className="flex flex-1 flex-col gap-1.5 px-5 pb-4 text-sm"
        >
          {project.services.length === 0 ? (
            <li className="text-muted-foreground text-xs">No services yet</li>
          ) : null}
          {project.services.slice(0, SHOWN).map((service) => (
            <li key={service.id} className="flex items-center gap-2">
              <BoxIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{service.name}</span>
              <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground text-xs">
                <StatusDot status={service.status} />
                {service.status ? STATUS_STYLES[service.status].label : "Not deployed"}
              </span>
            </li>
          ))}
          {hidden > 0 ? (
            <li className="pl-5.5 text-muted-foreground text-xs">and {hidden} more</li>
          ) : null}
          {project.databases.map((database) => (
            <li key={database.id} className="flex items-center gap-2">
              <DatabaseIcon
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate">{database.name}</span>
              <span className="shrink-0 text-muted-foreground text-xs">
                {DATABASE_LABELS[database.type]}
              </span>
            </li>
          ))}
        </ul>
        <footer className="flex items-center gap-2 border-t bg-muted/40 px-5 py-3 text-muted-foreground text-xs">
          <LatestDeploy project={project} now={now} />
        </footer>
      </article>
    </Link>
  );
}
