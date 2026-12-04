"use client";

import { isLiftApiError } from "@lift/shared";
import { CheckIcon, LockIcon, SlidersHorizontalIcon, SparklesIcon, XIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AiMark } from "@/components/atmosphere/ai-mark";
import { JourneySteps, ThinkingPup } from "@/components/atmosphere/ai-pieces";
import { AtmoScreen } from "@/components/atmosphere/atmo-screen";
import { Pup } from "@/components/brand/pup";
import { NewServiceForm } from "@/components/new-service-form";
import { type PickedRepo, RepoMark, RepoPicker } from "@/components/repo-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCreatePlan } from "@/lib/hooks/use-plans";

/** What the planner reads (PRD 03, "Onboarding planner"): files by usefulness, lockfiles by name. */
const PLAN_CHECKS = [
  "The file tree, and which lockfile it has",
  "package.json and any other manifests",
  ".env.example, for the variables",
  "Framework configs and the README",
  "Database schemas, such as Prisma or Drizzle",
];

/** Seconds since `since`, ticking while it's set. */
function useElapsed(since: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  return since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
}

/**
 * /new (FE-04, FE-14), in the Atmosphere (UI-03): pick a repo, then choose how to set it up.
 * "Continue with AI" asks the assistant for a plan, which takes up to half a minute; the wait is
 * its own moment, with the thinking pup and what Lift checks, and it can be cancelled. Then the
 * plan's review opens. `?project=` preselects the project, and the review adds the service there.
 */
export function NewServiceFlow() {
  const router = useRouter();
  const projectId = useSearchParams().get("project");
  const [repo, setRepo] = useState<PickedRepo | null>(null);
  const [manual, setManual] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const createPlan = useCreatePlan();
  // A plan that arrives after Cancel is dropped, not opened.
  const attempt = useRef(0);
  // Focus follows the step: into the planning moment when it starts, back to the button on Cancel.
  const planningRef = useRef<HTMLElement>(null);
  const aiButton = useRef<HTMLButtonElement>(null);
  const [focusAfterCancel, setFocusAfterCancel] = useState(false);
  const planning = createPlan.isPending;
  const elapsed = useElapsed(planning ? startedAt : null);

  function planWithAi(picked: PickedRepo) {
    const mine = ++attempt.current;
    setStartedAt(Date.now());
    createPlan.mutate(
      {
        owner: picked.owner,
        repo: picked.name,
        ...(picked.defaultBranch ? { branch: picked.defaultBranch } : {}),
      },
      {
        onSuccess: (plan) => {
          if (mine !== attempt.current) return;
          router.push(
            `/new/plan/${plan.id}${projectId ? `?project=${encodeURIComponent(projectId)}` : ""}`,
          );
        },
      },
    );
  }

  function cancel() {
    attempt.current++;
    createPlan.reset();
    setFocusAfterCancel(true);
  }

  useEffect(() => {
    if (planning) planningRef.current?.focus();
  }, [planning]);
  useEffect(() => {
    if (focusAfterCancel && !planning) {
      aiButton.current?.focus();
      setFocusAfterCancel(false);
    }
  }, [focusAfterCancel, planning]);

  const step = repo === null ? 0 : planning ? 1 : 0;

  return (
    <AtmoScreen className="mx-auto w-full max-w-4xl">
      <header className="flex items-end gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <JourneySteps current={step} />
          <div className="flex flex-col gap-1.5">
            <h1 className="zone-display text-4xl sm:text-5xl">Deploy from GitHub</h1>
            <p className="max-w-xl text-lg text-muted-foreground">
              {repo === null
                ? "Pick the repo to deploy. Lift reads it, plans it, and shows you everything before anything runs."
                : manual
                  ? "Check the settings, then create the service. Lift deploys it right away."
                  : planning
                    ? "Lift is planning it now."
                    : "How should Lift set it up?"}
            </p>
          </div>
        </div>
        {planning ? null : (
          <Pup
            pose={repo === null ? "looking" : "standing"}
            className="hidden w-28 shrink-0 sm:inline-block md:w-32"
          />
        )}
      </header>

      {repo === null ? (
        <RepoPicker
          onPick={(picked) => {
            setRepo(picked);
            setManual(false);
          }}
        />
      ) : (
        <>
          <div className="atmo-card flex items-center gap-3 px-4 py-3">
            <RepoMark name={repo.name} />
            <span className="min-w-0 flex-1 truncate">
              <span className="text-muted-foreground">{repo.owner}/</span>
              <span className="font-medium">{repo.name}</span>
              {repo.defaultBranch ? (
                <span className="ml-2 font-mono text-muted-foreground text-xs">
                  {repo.defaultBranch}
                </span>
              ) : null}
            </span>
            {repo.private ? (
              <Badge variant="outline" className="gap-1 font-normal text-muted-foreground">
                <LockIcon aria-hidden="true" />
                Private
              </Badge>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              disabled={planning}
              onClick={() => {
                createPlan.reset();
                setRepo(null);
              }}
            >
              Change repo
            </Button>
          </div>

          {manual ? (
            <div className="atmo-card p-5 sm:p-6">
              <NewServiceForm
                repo={repo}
                defaultProjectId={projectId}
                onCreated={(service) =>
                  router.push(
                    service.latestDeployment
                      ? `/p/${service.projectId}/deployments/${service.latestDeployment.id}`
                      : `/p/${service.projectId}`,
                  )
                }
              />
            </div>
          ) : planning ? (
            <section
              ref={planningRef}
              tabIndex={-1}
              aria-label="Lift is planning"
              className="atmo-card flex flex-col items-center gap-6 px-6 py-10 outline-none"
            >
              <ThinkingPup
                title={`Lift is reading ${repo.name}`}
                detail="This usually takes 20 to 30 seconds. Nothing runs until you approve the plan."
                checks={PLAN_CHECKS}
              />
              <div className="flex items-center gap-4">
                <span className="font-mono text-muted-foreground text-sm tabular-nums">
                  <span className="sr-only">Time so far: </span>
                  {elapsed}s
                </span>
                <Button variant="outline" onClick={cancel}>
                  <XIcon aria-hidden="true" />
                  Cancel
                </Button>
              </div>
            </section>
          ) : (
            <div className="grid gap-4 md:grid-cols-[1.35fr_1fr]">
              <section aria-labelledby="choice-ai" className="ai-choice flex flex-col gap-4 p-6">
                <div className="flex items-center gap-2">
                  <AiMark className="size-6" twinkle />
                  <h2 id="choice-ai" className="zone-display text-2xl">
                    Continue with AI
                  </h2>
                  <Badge className="ml-auto">Recommended</Badge>
                </div>
                <ul className="flex flex-col gap-2 text-sm">
                  {[
                    "Reads your code to find how it builds, starts and listens",
                    "Plans the service, any database and the variables it needs",
                    "Shows you every setting, with its reasons, before anything runs",
                  ].map((line) => (
                    <li key={line} className="flex gap-2">
                      <CheckIcon
                        className="mt-0.5 size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      {line}
                    </li>
                  ))}
                </ul>
                {createPlan.isError ? (
                  <div className="flex items-center gap-3">
                    <Pup pose="confused" className="w-16 shrink-0" />
                    <p role="alert" className="text-destructive text-sm">
                      {isLiftApiError(createPlan.error)
                        ? createPlan.error.detail
                        : "The assistant couldn't be reached. Check your connection and try again."}{" "}
                      You can still configure it manually.
                    </p>
                  </div>
                ) : null}
                <Button
                  ref={aiButton}
                  size="lg"
                  className="mt-auto w-fit"
                  onClick={() => planWithAi(repo)}
                >
                  {createPlan.isError ? null : <SparklesIcon aria-hidden="true" />}
                  {createPlan.isError ? "Try again" : "Continue with AI"}
                </Button>
              </section>
              <section
                aria-labelledby="choice-manual"
                className="atmo-card flex flex-col gap-3 p-6"
              >
                <div className="flex items-center gap-2">
                  <SlidersHorizontalIcon
                    className="size-5 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <h2 id="choice-manual" className="zone-display text-xl">
                    Configure manually
                  </h2>
                </div>
                <p className="text-muted-foreground text-sm">
                  Choose the project, branch, folder and port yourself. Good when you already know
                  exactly how it runs.
                </p>
                <Button variant="outline" className="mt-auto w-fit" onClick={() => setManual(true)}>
                  Configure manually
                </Button>
              </section>
            </div>
          )}
        </>
      )}
    </AtmoScreen>
  );
}
