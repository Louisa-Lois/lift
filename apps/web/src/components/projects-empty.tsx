import { BoxIcon, DatabaseIcon, FolderGit2Icon, PlusIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

const TILES = [
  ["repo", FolderGit2Icon],
  ["database", DatabaseIcon],
  ["service", BoxIcon],
  ["new", PlusIcon],
] as const;

/** /projects before the first project: what Lift does, and the two ways to start. */
export function ProjectsEmptyState({ newProject }: { newProject: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] bg-size-[20px_20px] px-6 py-16">
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-10 md:flex-row md:justify-center">
        <div
          aria-hidden="true"
          className="grid shrink-0 grid-cols-2 gap-3 rounded-2xl border bg-card p-4 shadow-sm"
        >
          {TILES.map(([name, Icon]) => (
            <span
              key={name}
              className="flex size-14 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary"
            >
              <Icon className="size-6" />
            </span>
          ))}
        </div>
        <div className="flex flex-col items-center gap-3 text-center md:items-start md:text-left">
          <h2 className="font-heading font-semibold text-xl">Create your first project</h2>
          <p className="max-w-md text-muted-foreground">
            Pick a GitHub repo: Lift plans the build, gives it an HTTPS address and keeps an eye on
            it. Add Postgres or Redis in one click.
          </p>
          <div className="flex flex-wrap justify-center gap-2 md:justify-start">
            <Button asChild>
              <Link href="/new">
                <FolderGit2Icon aria-hidden="true" />
                Deploy from GitHub
              </Link>
            </Button>
            {newProject}
          </div>
        </div>
      </div>
    </div>
  );
}
