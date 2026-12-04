import type { ReactNode } from "react";
import { Pup, type PupPose } from "@/components/brand/pup";
import { cn } from "@/lib/utils";

/** What a list or page shows when there is nothing in it yet, with an optional call to action. */
export function EmptyState({
  icon,
  pup,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  /** The mascot in a pose that fits, shown instead of the icon. */
  pup?: PupPose;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed bg-card/40 px-6 py-14 text-center",
        className,
      )}
    >
      {pup ? (
        <Pup pose={pup} className="w-28" />
      ) : icon ? (
        <div className="text-muted-foreground">{icon}</div>
      ) : null}
      <h2 className="font-heading font-semibold text-lg">{title}</h2>
      {description ? <p className="max-w-sm text-muted-foreground">{description}</p> : null}
      {action}
    </div>
  );
}
