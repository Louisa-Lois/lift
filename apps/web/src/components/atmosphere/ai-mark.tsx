"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import "./atmosphere.css";

const STAR =
  "M12 1C12.9 7.6 16.4 11.1 23 12C16.4 12.9 12.9 16.4 12 23C11.1 16.4 7.6 12.9 1 12C7.6 11.1 11.1 7.6 12 1Z";

/**
 * Lift's AI mark (UI-03): a sparkle in the Atmosphere's colours, Electric Cyan into Moonlit Lilac,
 * with a small companion star. It marks every place where Lift's AI speaks, decides or acts, so
 * people can always tell the AI's work from their own. `twinkle` makes the small star glint.
 */
export function AiMark({
  className,
  twinkle = false,
  label,
}: {
  className?: string;
  twinkle?: boolean;
  /** Give it a name when nothing next to it says "Lift's AI". */
  label?: string;
}) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 28 28"
      className={cn("ai-mark shrink-0", twinkle && "ai-mark--twinkle", className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: "var(--ai-mark-from)" }} />
          <stop offset="1" style={{ stopColor: "var(--ai-mark-to)" }} />
        </linearGradient>
      </defs>
      <path d={STAR} transform="translate(0 4)" style={{ fill: `url(#${id}-g)` }} />
      <path
        d={STAR}
        className="ai-mark-small"
        transform="translate(18 0) scale(0.42)"
        style={{ fill: `url(#${id}-g)` }}
      />
    </svg>
  );
}
