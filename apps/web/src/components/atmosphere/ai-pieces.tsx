"use client";

import type { PlanConfidence } from "@lift/shared";
import { useEffect, useState } from "react";
import { Pup, type PupPose } from "@/components/brand/pup";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import "./atmosphere.css";
import { AiMark } from "./ai-mark";

const CONFIDENCE: Record<PlanConfidence, { filled: number; label: string; meaning: string }> = {
  high: {
    filled: 3,
    label: "High confidence",
    meaning: "Lift found everything it needed in the repo. Check it over, then launch.",
  },
  medium: {
    filled: 2,
    label: "Medium confidence",
    meaning: "Some settings are Lift's best guess. Look closely at anything marked as a guess.",
  },
  low: {
    filled: 1,
    label: "Low confidence",
    meaning: "Lift couldn't tell much from the repo. Check every setting before you launch.",
  },
};

/**
 * How sure Lift's AI is about a plan (UI-03): three bars that fill, its name, and what it means
 * for you, in words. Never colour alone.
 */
export function ConfidenceMeter({
  confidence,
  showMeaning = false,
  className,
}: {
  confidence: PlanConfidence;
  showMeaning?: boolean;
  className?: string;
}) {
  const level = CONFIDENCE[confidence];
  return (
    <div className={cn("flex flex-col gap-1.5", className)} data-confidence={confidence}>
      <div className="flex items-center gap-2">
        <span className="confidence-bars" aria-hidden="true">
          {[1, 2, 3].map((bar) => (
            <span key={bar} data-on={bar <= level.filled || undefined} />
          ))}
        </span>
        <span className="font-medium text-sm">{level.label}</span>
      </div>
      {showMeaning ? <p className="text-muted-foreground text-xs">{level.meaning}</p> : null}
    </div>
  );
}

/**
 * "Why?": Lift's reasoning for one decision, on hover or keyboard focus (PRD 02: "hovering a field
 * shows the assistant's one-line rationale").
 */
export function Why({ children, about }: { children: string; about: string }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="why-chip" aria-label={`Why Lift chose ${about}`}>
            <AiMark className="size-3" />
            Why?
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-72 text-left leading-snug">
          {children}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Marks something Lift's AI made or did: a variable, a deployment, a change in the feed. */
export function AiBadge({
  children = "By Lift",
  className,
}: {
  children?: string;
  className?: string;
}) {
  return (
    <span className={cn("ai-badge", className)}>
      <AiMark className="size-3" />
      {children}
    </span>
  );
}

/**
 * Lift at work (UI-03): the thinking pup, a line about what it's doing, and, while it waits, the
 * things it checks, one highlighted at a time. The checks are what Lift looks at, not a live
 * report: the API answers once, at the end, so nothing here claims a step is done.
 */
export function ThinkingPup({
  title,
  detail,
  checks,
  pose = "thinking",
  className,
}: {
  title: string;
  detail?: string;
  checks?: string[];
  pose?: PupPose;
  className?: string;
}) {
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    if (!checks || checks.length < 2) return;
    const timer = window.setInterval(
      () => setCurrent((index) => (index + 1) % checks.length),
      2200,
    );
    return () => window.clearInterval(timer);
  }, [checks]);

  return (
    <div className={cn("flex flex-col items-center gap-4 text-center", className)}>
      <Pup pose={pose} className="w-36 sm:w-44" />
      <div className="flex flex-col gap-1">
        <p className="zone-display text-2xl" role="status">
          {title}
          <span className="thinking-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </p>
        {detail ? <p className="text-muted-foreground">{detail}</p> : null}
      </div>
      {checks ? (
        <ul className="checks" aria-label="What Lift checks">
          {checks.map((check, index) => (
            <li key={check} data-current={index === current || undefined}>
              <AiMark className="size-3.5" twinkle={index === current} />
              {check}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The journey from a repo to a live app, for the screens on the way (UI-03). */
export const JOURNEY = ["Pick a repo", "Lift plans it", "You review", "Lift-off"] as const;

export function JourneySteps({ current }: { current: 0 | 1 | 2 | 3 }) {
  return (
    <ol className="journey" aria-label="Deploying from GitHub">
      {JOURNEY.map((step, index) => (
        <li
          key={step}
          data-state={index < current ? "done" : index === current ? "current" : "next"}
          aria-current={index === current ? "step" : undefined}
        >
          <span className="journey-dot" aria-hidden="true">
            {index < current ? "✓" : index + 1}
          </span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}
