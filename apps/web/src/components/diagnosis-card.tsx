"use client";

import {
  AUTOFIX_ERROR_CODES,
  AUTOFIX_MAX_FIXES,
  type Deployment,
  type Diagnosis,
  type LogEntry,
} from "@lift/shared";
import { CheckIcon, LightbulbIcon } from "lucide-react";
import Link from "next/link";
import { AnsiLine } from "@/components/ansi-line";
import { AiMark } from "@/components/atmosphere/ai-mark";
import { Pup, type PupPose } from "@/components/brand/pup";
import "@/components/atmosphere/atmosphere.css";
import { CATEGORY } from "@/lib/failure-categories";
import { DIAGNOSIS_WAIT_MS } from "@/lib/hooks/use-diagnosis";

/**
 * Whether autofix may still be looking at a failure: the app's own failure (not Lift's), on a
 * service with autofix on, that ended less than three minutes ago.
 */
export function awaitingDiagnosis(deployment: Deployment, autofix: boolean, now: number): boolean {
  if (deployment.status !== "failed" || !autofix || !deployment.errorCode) return false;
  if (!(AUTOFIX_ERROR_CODES as readonly string[]).includes(deployment.errorCode)) return false;
  const finished = deployment.finishedAt ? Date.parse(deployment.finishedAt) : 0;
  return now - finished < DIAGNOSIS_WAIT_MS;
}

/**
 * The AI diagnosis card on a failed deployment (FE-16, docs/prd/02-frontend.md): what went wrong
 * in one sentence, the evidence lines (each jumps to its place in the log), what Lift did (the
 * attempt, the changes, the redeploy) or suggests, and what's left to the user.
 */
export function DiagnosisCard({
  projectId,
  diagnosis,
  waiting,
  lines,
  onEvidence,
}: {
  projectId: string;
  diagnosis: Diagnosis | null | undefined;
  waiting: boolean;
  lines: LogEntry[];
  onEvidence: (line: number) => void;
}) {
  if (!diagnosis) {
    if (!waiting) return null;
    return (
      <section
        aria-label="AI diagnosis"
        className="zone-atmosphere diagnosis-card flex items-center gap-4 px-5 py-4"
      >
        <Pup pose="thinking" className="w-14 shrink-0" />
        <p className="flex items-center gap-2" role="status">
          <AiMark className="size-4" twinkle />
          Lift is looking at this failure…
        </p>
      </section>
    );
  }
  const done = diagnosis.actions.filter((action) => action.status === "completed");
  const proposed = diagnosis.actions.filter((action) => action.status === "proposed");
  const state = STATE[diagnosis.status];
  return (
    <section
      aria-label="AI diagnosis"
      className="zone-atmosphere diagnosis-card flex flex-col gap-4 p-5 sm:flex-row sm:gap-5"
    >
      <Pup pose={state.pose} className="w-16 shrink-0 self-start sm:w-20" />
      <div className="flex min-w-0 flex-1 flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <AiMark className="size-5" />
          <h2 className="zone-display text-xl">What went wrong</h2>
          <span className="ai-badge">{CATEGORY[diagnosis.category]}</span>
          <span className="diagnosis-state" data-status={diagnosis.status}>
            {state.label}
          </span>
        </div>
        <p className="text-base leading-relaxed">{diagnosis.summary}</p>
        {diagnosis.evidence.length > 0 ? (
          <ul aria-label="Evidence" className="evidence">
            {diagnosis.evidence.map((n) => (
              <li key={n}>
                <button type="button" onClick={() => onEvidence(n)} className="evidence-line">
                  <span className="evidence-number">line {n}</span>
                  <span className="min-w-0 truncate">
                    <AnsiLine text={lines[n - 1]?.line ?? ""} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {done.length > 0 ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <p className="font-medium">
                Attempt {diagnosis.attempt} of {AUTOFIX_MAX_FIXES}: what Lift did
              </p>
              <span className="attempts" aria-hidden="true">
                {Array.from({ length: AUTOFIX_MAX_FIXES }, (_, index) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of dots
                    key={index}
                    data-state={
                      index + 1 < diagnosis.attempt
                        ? "used"
                        : index + 1 === diagnosis.attempt
                          ? "current"
                          : undefined
                    }
                  />
                ))}
              </span>
            </div>
            <ul className="flex flex-col gap-1.5">
              {done.map((action) => (
                <li key={`${action.id}-${action.summary}`} className="flex gap-2">
                  <CheckIcon
                    className="mt-0.5 size-4 shrink-0 text-(--status-active)"
                    aria-hidden="true"
                  />
                  <span>
                    {action.summary}
                    {action.deploymentId ? (
                      <>
                        {" · "}
                        <Link
                          href={`/p/${projectId}/deployments/${action.deploymentId}`}
                          className="font-medium text-primary underline underline-offset-4"
                        >
                          Open the new deployment
                        </Link>
                      </>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {proposed.length > 0 ? (
          <div className="suggestions flex flex-col gap-1.5">
            <p className="font-medium">Suggestions Lift didn't apply</p>
            <ul className="flex flex-col gap-1.5">
              {proposed.map((action) => (
                <li key={`${action.id}-${action.summary}`} className="flex gap-2">
                  <LightbulbIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {action.summary}
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground text-xs">
              Change them in the service's settings or Variables, then deploy.
            </p>
          </div>
        ) : null}
        {diagnosis.status === "needs_human" ? (
          <p className="text-muted-foreground">
            Lift didn't change anything. The lines above show where to look; once it's fixed, deploy
            again.
          </p>
        ) : null}
      </div>
    </section>
  );
}

const STATE: Record<Diagnosis["status"], { label: string; pose: PupPose }> = {
  fixed: { label: "Lift made a change and redeployed", pose: "building" },
  proposed: { label: "Lift has suggestions", pose: "thinking" },
  needs_human: { label: "Needs you", pose: "confused" },
};
