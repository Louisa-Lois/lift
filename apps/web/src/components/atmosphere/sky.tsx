"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import "./atmosphere.css";

/**
 * One cloud: overlapping puffs lit from above, so it has a bright crown, a soft shaded belly and
 * blurred edges rather than a flat outline. The gradients and blur are per cloud (useId), so two
 * skies on one page don't share or break each other's definitions.
 */
function CloudShape({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 320 140" className={className} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}-lit`} cx="45%" cy="25%" r="80%">
          <stop offset="0" style={{ stopColor: "var(--sky-cloud-top)" }} />
          <stop offset="0.6" style={{ stopColor: "var(--sky-cloud-mid)" }} />
          <stop offset="1" style={{ stopColor: "var(--sky-cloud-belly)" }} />
        </radialGradient>
        <filter id={`${id}-soft`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
      </defs>
      <g filter={`url(#${id}-soft)`}>
        {/* A faint shadow underneath first, then the puffs */}
        <ellipse cx="164" cy="112" rx="132" ry="16" style={{ fill: "var(--sky-cloud-shadow)" }} />
        <g style={{ fill: `url(#${id}-lit)` }}>
          <circle cx="92" cy="86" r="38" />
          <circle cx="146" cy="62" r="52" />
          <circle cx="208" cy="72" r="44" />
          <circle cx="252" cy="92" r="30" />
          <rect x="54" y="84" width="230" height="30" rx="15" />
        </g>
        {/* Light catching the top of the puffs */}
        <g style={{ fill: "var(--sky-cloud-top)", opacity: 0.7 }}>
          <ellipse cx="140" cy="34" rx="30" ry="12" />
          <ellipse cx="206" cy="46" rx="20" ry="8" />
        </g>
      </g>
    </svg>
  );
}

const CLOUDS = [
  // left %, top %, width rem, depth (0 far … 2 near), drift seconds, start offset
  { left: 4, top: 10, width: 13, depth: 0, drift: 120, delay: -10 },
  { left: 62, top: 6, width: 17, depth: 1, drift: 90, delay: -40 },
  { left: 34, top: 30, width: 10, depth: 0, drift: 140, delay: -70 },
  { left: 80, top: 38, width: 12, depth: 2, drift: 70, delay: -20 },
  { left: 12, top: 62, width: 15, depth: 1, drift: 100, delay: -55 },
  { left: 70, top: 76, width: 11, depth: 0, drift: 130, delay: -5 },
] as const;

/**
 * The Atmosphere's sky (UI-03): a gradient from high blue down to the zone's own background, with
 * clouds drifting past at three depths. In dark mode it's Twilight: the sky deepens to indigo, the
 * clouds dim and a few stars come out. Decoration only, behind the content, and still for anyone
 * who prefers reduced motion.
 */
export function Sky({ className, dense = false }: { className?: string; dense?: boolean }) {
  const clouds = dense ? CLOUDS : CLOUDS.slice(0, 4);
  return (
    <div className={cn("sky", className)} aria-hidden="true">
      <div className="sky-sun" />
      <div className="sky-stars" />
      {clouds.map((cloud) => (
        <div
          key={`${cloud.left}-${cloud.top}`}
          className="sky-cloud"
          data-depth={cloud.depth}
          style={{
            left: `${cloud.left}%`,
            top: `${cloud.top}%`,
            width: `${cloud.width}rem`,
            animationDuration: `${cloud.drift}s`,
            animationDelay: `${cloud.delay}s`,
          }}
        >
          <CloudShape className="h-auto w-full" />
        </div>
      ))}
    </div>
  );
}
