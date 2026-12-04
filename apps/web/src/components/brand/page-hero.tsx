import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Pup, type PupPose } from "./pup";
import "./brand.css";

/**
 * The top of a General screen (UI-03): a soft blob of the brand's night sky with the page's name in
 * the zone's display font, a line about it, its actions, and the pup in a pose that fits, with a
 * small planet orbiting it.
 */
export function PageHero({
  kicker,
  title,
  description,
  actions,
  pup,
  children,
  className,
}: {
  kicker?: ReactNode;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  pup?: PupPose;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("page-hero shape-blob-wide relative overflow-hidden border", className)}>
      <div aria-hidden="true" className="page-hero-stars" />
      <div className="page-hero-body relative flex flex-col gap-5 px-6 py-7 sm:px-10 sm:py-9 md:flex-row md:items-end md:justify-between">
        <div className="flex max-w-2xl flex-col gap-2">
          {kicker ? (
            <div className="zone-label font-mono text-primary text-xs">{kicker}</div>
          ) : null}
          <h1 className="zone-display text-4xl sm:text-5xl">{title}</h1>
          {description ? (
            <div className="text-muted-foreground text-sm leading-relaxed sm:text-base">
              {description}
            </div>
          ) : null}
          {children}
        </div>
        {actions ? <div className="relative z-10 flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {pup ? (
        <div aria-hidden="true" className="page-hero-orbit">
          <span className="page-hero-orbit-ring">
            <span className="page-hero-orbit-path" />
            <span className="page-hero-orbit-planet" />
          </span>
          <Pup pose={pup} className="page-hero-pup" />
        </div>
      ) : null}
    </header>
  );
}
