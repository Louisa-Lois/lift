import { FolderGit2Icon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Pup } from "@/components/brand/pup";
import { Button } from "@/components/ui/button";

/** /projects before the first project: what Lift does, and the two ways to start. */
export function ProjectsEmptyState({ newProject }: { newProject: ReactNode }) {
  return (
    <div className="rounded-3xl border border-dashed bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] bg-size-[20px_20px] px-6 py-14">
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-10 md:flex-row md:justify-center">
        <Pup pose="building" className="w-40 shrink-0 md:w-48" />
        <div className="flex flex-col items-center gap-3 text-center md:items-start md:text-left">
          <h2
            className="text-2xl"
            style={{ fontFamily: "var(--zone-display-font)", fontWeight: "var(--heading-weight)" }}
          >
            Ready for your first launch?
          </h2>
          <p className="max-w-md text-muted-foreground">
            Pick a GitHub repo: Lift plans the build, gives it an HTTPS address and keeps an eye on
            it. Add Postgres or Redis in one click.
          </p>
          <div className="flex flex-wrap justify-center gap-2 md:justify-start">
            <Button asChild size="lg" className="rounded-full">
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
