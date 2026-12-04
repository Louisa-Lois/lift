"use client";

import { LayoutGridIcon, ListIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { PageHero } from "@/components/brand/page-hero";
import { EmptyState } from "@/components/empty-state";
import { NewProjectDialog } from "@/components/new-project-dialog";
import { ProjectCard } from "@/components/project-card";
import { ProjectList } from "@/components/project-list";
import { ProjectsEmptyState } from "@/components/projects-empty";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { plural } from "@/lib/format";
import { useNow } from "@/lib/hooks/use-now";
import { useProjects } from "@/lib/hooks/use-projects";
import { arrangeProjects, type ProjectSort } from "@/lib/project-list";

type View = "grid" | "list";
/** Where the grid or list choice is remembered, in this browser only. */
const VIEW_KEY = "lift.projects.view";

function storedView(): View {
  try {
    return window.localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

/**
 * /projects (FE-03, UI-03): your projects as cards or a list, with their counts, search and sort,
 * and "New project", which opens the new project.
 */
export function ProjectsGrid() {
  const router = useRouter();
  const projects = useProjects();
  const now = useNow(true, 60_000);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<ProjectSort>("activity");
  const [view, setView] = useState<View>("grid");
  // Read after the first render, so the server's HTML and the browser's agree.
  useEffect(() => setView(storedView()), []);

  function chooseView(next: View) {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Storage can be off (a private window): the choice just isn't remembered.
    }
  }

  const list = projects.data?.data ?? [];
  const shown = useMemo(() => arrangeProjects(list, search, sort), [list, search, sort]);
  const services = list.reduce((total, project) => total + project.services.length, 0);
  const databases = list.reduce((total, project) => total + project.databases.length, 0);
  const newProject = (trigger: ReactNode) => (
    <NewProjectDialog trigger={trigger} onCreated={(project) => router.push(`/p/${project.id}`)} />
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHero
        kicker="Mission control"
        title="Projects"
        pup="stargazing"
        description={
          list.length > 0 ? (
            <p>
              {plural(list.length, "project")} · {plural(services, "service")} ·{" "}
              {plural(databases, "database")}
            </p>
          ) : (
            <p>Everything you've launched, and how it's flying.</p>
          )
        }
        actions={
          list.length > 0
            ? newProject(
                <Button size="lg" className="rounded-full">
                  <PlusIcon aria-hidden="true" />
                  New project
                </Button>,
              )
            : null
        }
      />
      {projects.isPending ? (
        <div
          role="status"
          aria-label="Loading projects"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {[0, 1, 2].map((card) => (
            <Skeleton key={card} className="h-52 rounded-xl" />
          ))}
        </div>
      ) : projects.isError ? (
        <EmptyState
          pup="failed"
          title="Couldn't load your projects"
          description="Check your connection and try again."
          action={
            <Button variant="outline" onClick={() => void projects.refetch()}>
              Try again
            </Button>
          }
        />
      ) : list.length === 0 ? (
        <ProjectsEmptyState
          newProject={newProject(
            <Button variant="outline">
              <PlusIcon aria-hidden="true" />
              Empty project
            </Button>,
          )}
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative sm:max-w-sm sm:flex-1">
              <SearchIcon
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search projects, services, databases"
                aria-label="Search projects"
                className="pl-8"
              />
            </div>
            <div className="flex items-center gap-2 sm:ml-auto">
              <NativeSelect
                aria-label="Sort projects"
                value={sort}
                onChange={(event) => setSort(event.target.value as ProjectSort)}
              >
                <NativeSelectOption value="activity">Recent activity</NativeSelectOption>
                <NativeSelectOption value="name">Name</NativeSelectOption>
                <NativeSelectOption value="newest">Newest</NativeSelectOption>
              </NativeSelect>
              <fieldset className="flex gap-0.5 rounded-lg border p-0.5">
                <legend className="sr-only">View</legend>
                <Button
                  variant={view === "grid" ? "secondary" : "ghost"}
                  size="icon-sm"
                  aria-label="Grid"
                  aria-pressed={view === "grid"}
                  onClick={() => chooseView("grid")}
                >
                  <LayoutGridIcon aria-hidden="true" />
                </Button>
                <Button
                  variant={view === "list" ? "secondary" : "ghost"}
                  size="icon-sm"
                  aria-label="List"
                  aria-pressed={view === "list"}
                  onClick={() => chooseView("list")}
                >
                  <ListIcon aria-hidden="true" />
                </Button>
              </fieldset>
            </div>
          </div>
          {shown.length === 0 ? (
            <EmptyState
              pup="confused"
              title={`No projects match “${search.trim()}”`}
              description="Search looks at the names of projects, services and databases."
              action={
                <Button variant="outline" onClick={() => setSearch("")}>
                  Clear the search
                </Button>
              }
            />
          ) : view === "grid" ? (
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((project) => (
                <ProjectCard key={project.id} project={project} now={now} />
              ))}
              {newProject(
                <button
                  type="button"
                  className="shape-pebble group flex min-h-48 flex-col items-center justify-center gap-3 border-2 border-dashed bg-card/30 p-6 text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {/* biome-ignore lint/performance/noImgElement: a static SVG from public/brand */}
                  <img
                    src="/brand/lift-mark.svg"
                    alt=""
                    width={86}
                    height={212}
                    className="h-14 w-auto transition-transform duration-500 motion-safe:group-hover:-translate-y-1.5"
                  />
                  <span className="font-heading font-semibold">Launch another project</span>
                </button>,
              )}
            </div>
          ) : (
            <ProjectList projects={shown} now={now} />
          )}
        </>
      )}
    </div>
  );
}
