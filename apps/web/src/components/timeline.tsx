import type { DeploymentTimelineEntry } from "@lift/shared";
import { STATUS_STYLES } from "@/components/status-badge";
import { clockTime, formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * A deployment's steps, oldest first: each status with its time, how long the step before it took,
 * and the worker's message.
 */
export function Timeline({ steps }: { steps: DeploymentTimelineEntry[] }) {
  return (
    <ol aria-label="Timeline" className="timeline flex flex-col gap-3">
      {steps.map((step, index) => {
        const style = STATUS_STYLES[step.status];
        const previous = steps[index - 1];
        const took = previous ? Date.parse(step.at) - Date.parse(previous.at) : null;
        return (
          <li key={step.id} className="relative flex gap-3">
            <span
              aria-hidden="true"
              className={cn("timeline-dot mt-1 size-3 shrink-0 rounded-full", style.dot)}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex items-baseline gap-2">
                <span className="font-medium">{style.label}</span>
                <time dateTime={step.at} className="text-muted-foreground text-xs">
                  {clockTime(step.at)}
                </time>
                {took !== null && took > 0 ? (
                  <span className="ml-auto font-mono text-muted-foreground text-xs">
                    +{formatDuration(took)}
                  </span>
                ) : null}
              </div>
              {step.message ? (
                <p className="break-words text-muted-foreground text-xs">{step.message}</p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
