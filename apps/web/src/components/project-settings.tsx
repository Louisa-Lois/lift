"use client";

import { isLiftApiError } from "@lift/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHero } from "@/components/brand/page-hero";
import "@/components/brand/brand.css";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { FormField, fieldAria } from "@/components/form-field";
import { MembersSection } from "@/components/members-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjectEvents } from "@/lib/hooks/use-project-events";
import { useDeleteProject, useProject, useRenameProject } from "@/lib/hooks/use-projects";
import { showProblem } from "@/lib/problems";
import { cn } from "@/lib/utils";

function Panel({
  id,
  title,
  description,
  children,
  danger = false,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "shape-pebble flex flex-col gap-4 border bg-card p-6 text-card-foreground sm:p-7",
        danger && "border-destructive/50",
      )}
    >
      <div className="flex flex-col gap-1">
        <h2 id={id} className="font-heading font-semibold text-xl">
          {title}
        </h2>
        {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

function RenameForm({ projectId, name }: { projectId: string; name: string }) {
  const rename = useRenameProject(projectId);
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string>();
  useEffect(() => setValue(name), [name]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const next = value.trim();
    if (!next) return setError("Give the project a name.");
    if (next.length > 64) return setError("Keep it to 64 characters or fewer.");
    setError(undefined);
    rename.mutate(next, {
      onSuccess: () => toast.success("Project renamed"),
      onError: (problem) =>
        showProblem(problem, (field, message) => {
          if (field !== "name") return false;
          setError(message);
          return true;
        }),
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <div className="min-w-56 flex-1">
        <FormField id="project-name" label="Project name" error={error}>
          <Input
            id="project-name"
            value={value}
            maxLength={64}
            onChange={(event) => setValue(event.target.value)}
            {...fieldAria("project-name", error, false)}
          />
        </FormField>
      </div>
      <Button type="submit" disabled={rename.isPending || value.trim() === name}>
        {rename.isPending ? "Saving…" : "Save name"}
      </Button>
    </form>
  );
}

/** `/p/[projectId]/settings` (FE-11, UI-03): the project's name, its members, and deleting it. */
export function ProjectSettings({ projectId }: { projectId: string }) {
  useProjectEvents(projectId);
  const router = useRouter();
  const project = useProject(projectId);
  const remove = useDeleteProject(projectId);

  if (project.isPending) {
    return (
      <div className="flex max-w-3xl flex-col gap-6">
        <Skeleton className="h-36 w-full rounded-3xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  }
  if (project.isError) {
    return (
      <EmptyState
        pup="confused"
        className="max-w-3xl"
        title={
          isLiftApiError(project.error) && project.error.status === 404
            ? "This project doesn't exist, or you aren't a member"
            : "Lift couldn't load this project"
        }
      />
    );
  }

  const { name, role } = project.data;
  const isOwner = role === "owner";
  const canEdit = role !== "viewer";

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHero
        kicker={
          <Link href={`/p/${projectId}`} className="hover:underline">
            {name}
          </Link>
        }
        title="Settings"
        pup="building"
        description={<p>The project's name, who works on it, and deleting it.</p>}
      />

      <Panel
        id="general-heading"
        title="General"
        description={canEdit ? undefined : "Viewers can't rename the project."}
      >
        {canEdit ? (
          <RenameForm projectId={projectId} name={name} />
        ) : (
          <p className="font-medium">{name}</p>
        )}
      </Panel>

      <div className="shape-pebble border bg-card p-6 text-card-foreground sm:p-7">
        <MembersSection projectId={projectId} isOwner={isOwner} />
      </div>

      {isOwner ? (
        <Panel
          id="danger-heading"
          title="Delete this project"
          description="Stops every service, deletes its databases and their data, and removes it for every member. This can't be undone."
          danger
        >
          <ConfirmDialog
            trigger={
              <Button variant="destructive" className="self-start">
                Delete project
              </Button>
            }
            title={`Delete ${name}?`}
            description="Every service stops and every database is deleted, with its data. Type the project's name to confirm."
            confirmLabel="Delete project"
            pendingLabel="Deleting…"
            destructive
            confirmPhrase={name}
            onConfirm={async () => {
              try {
                await remove.mutateAsync();
                toast.success(`${name} was deleted`);
                router.push("/projects");
              } catch (problem) {
                showProblem(problem);
                throw problem;
              }
            }}
          />
        </Panel>
      ) : null}
    </div>
  );
}
