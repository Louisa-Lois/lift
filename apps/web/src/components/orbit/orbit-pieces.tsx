import type { DeploymentStatus } from "@lift/shared";
import { CheckIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import "./orbit.css";

/** "LIVE", with a satellite circling the dot: something is up and answering right now. */
export function LiveDot({ label = "Live", className }: { label?: string; className?: string }) {
  return (
    <span className={cn("live-dot zone-label", className)}>
      <span className="live-dot-orbit" aria-hidden="true">
        <span className="live-dot-core" />
        <span className="live-dot-sat" />
      </span>
      {label}
    </span>
  );
}

/** One number for mission control: a label in Orbit's capitals, then the value. */
export function MissionStat({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mission-stat", className)}>
      <dt className="zone-label">{label}</dt>
      <dd className="zone-display">{children}</dd>
    </div>
  );
}

const STEPS = ["Queued", "Building", "Deploying", "Live"] as const;
const INDEX: Partial<Record<DeploymentStatus, number>> = {
  queued: 0,
  building: 1,
  deploying: 2,
  active: 3,
  superseded: 3,
};

/**
 * Where a deployment is on its way up (UI-03): Queued → Building → Deploying → Live. `reached`
 * is every status its timeline went through, so a failure or a cancel stops on the step it
 * happened in.
 */
export function LaunchSteps({
  status,
  reached = [],
  className,
}: {
  status: DeploymentStatus;
  reached?: DeploymentStatus[];
  className?: string;
}) {
  const stopped = status === "failed" || status === "canceled";
  const furthest = Math.max(0, ...reached.map((step) => INDEX[step] ?? 0));
  const current = stopped ? furthest : (INDEX[status] ?? 0);
  const live = status === "active" || status === "superseded";
  return (
    <ol className={cn("launch-steps", className)} aria-label="Deployment progress">
      {STEPS.map((step, index) => {
        const state =
          live || index < current
            ? "done"
            : index === current
              ? stopped
                ? status
                : "current"
              : "next";
        return (
          <li key={step} data-state={state} aria-current={state === "current" ? "step" : undefined}>
            <span className="launch-step-dot" aria-hidden="true">
              {state === "done" ? (
                <CheckIcon className="size-3" />
              ) : state === "failed" || state === "canceled" ? (
                <XIcon className="size-3" />
              ) : null}
            </span>
            <span className="zone-label">{step}</span>
            {state === "failed" ? <span className="sr-only"> (failed here)</span> : null}
            {state === "canceled" ? <span className="sr-only"> (canceled here)</span> : null}
          </li>
        );
      })}
    </ol>
  );
}
