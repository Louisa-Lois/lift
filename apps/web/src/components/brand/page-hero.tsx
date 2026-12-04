import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Pup, type PupPose } from "./pup";
import "./brand.css";

/**
 * The top of a General screen (UI-03): a band in the brand's night sky with the page's name in
 * the zone's display font, a line about it, its actions, and the pup in a pose that fits.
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
    <header className={cn("page-hero relative overflow-hidden rounded-3xl border", className)}>
      <div aria-hidden="true" className="page-hero-stars" />
      <div className="relative flex flex-col gap-5 px-5 py-6 sm:px-8 sm:py-8 md:flex-row md:items-end md:justify-between">
        <div className="flex max-w-2xl flex-col gap-2 md:pr-40">
          {kicker ? <div className="font-mono text-primary text-xs">{kicker}</div> : null}
          <h1
            className="text-3xl leading-tight sm:text-4xl"
            style={{ fontFamily: "var(--zone-display-font)", fontWeight: "var(--heading-weight)" }}
          >
            {title}
          </h1>
          {description ? (
            <div className="text-muted-foreground text-sm leading-relaxed sm:text-base">
              {description}
            </div>
          ) : null}
          {children}
        </div>
        {actions ? <div className="relative z-10 flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {pup ? <Pup pose={pup} className="page-hero-pup" /> : null}
    </header>
  );
}
