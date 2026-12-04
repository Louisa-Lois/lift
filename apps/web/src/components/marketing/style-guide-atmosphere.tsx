"use client";

import { AiMark } from "@/components/atmosphere/ai-mark";
import {
  AiBadge,
  ConfidenceMeter,
  JourneySteps,
  ThinkingPup,
  Why,
} from "@/components/atmosphere/ai-pieces";
import { Sky } from "@/components/atmosphere/sky";
import { Pup } from "@/components/brand/pup";

/**
 * The Atmosphere's pieces (UI-03), live on the style guide: the sky, the AI mark and everything
 * the AI screens share, in Day or Twilight with the page's light or dark.
 */
export function AtmosphereKit() {
  return (
    <div className="zone-atmosphere relative flex flex-col gap-8 overflow-hidden rounded-[2rem] p-6 sm:p-8">
      <Sky dense />
      <div className="relative z-1 flex flex-col gap-8">
        <div className="grid gap-6 md:grid-cols-2">
          <figure className="atmo-card flex flex-col gap-3 p-5">
            <figcaption className="font-mono text-muted-foreground text-xs">AiMark</figcaption>
            <div className="flex items-end gap-4">
              <AiMark className="size-6" />
              <AiMark className="size-10" twinkle />
              <AiMark className="size-14" twinkle />
            </div>
            <p className="text-muted-foreground text-sm">
              Wherever Lift's AI speaks, decides or acts. Electric Cyan into Twilight Violet by day,
              Moonlit Lilac at twilight.
            </p>
          </figure>
          <figure className="atmo-card flex flex-col gap-3 p-5">
            <figcaption className="font-mono text-muted-foreground text-xs">
              AiBadge · Why · ConfidenceMeter
            </figcaption>
            <div className="flex flex-wrap items-center gap-3">
              <AiBadge />
              <AiBadge>Lift fills this</AiBadge>
              <Why about="this example">Hover or focus to read Lift's reasoning.</Why>
            </div>
            <div className="flex flex-wrap gap-6">
              <ConfidenceMeter confidence="high" />
              <ConfidenceMeter confidence="medium" />
              <ConfidenceMeter confidence="low" />
            </div>
          </figure>
        </div>
        <figure className="atmo-card flex flex-col gap-3 p-5">
          <figcaption className="font-mono text-muted-foreground text-xs">JourneySteps</figcaption>
          <JourneySteps current={2} />
        </figure>
        <div className="grid items-end gap-6 md:grid-cols-[auto_1fr]">
          <Pup pose="standing" className="w-24 justify-self-center" />
          <figure className="speech-cloud flex flex-col gap-2 p-5">
            <figcaption className="font-mono text-muted-foreground text-xs">
              speech-cloud
            </figcaption>
            <p>The pup says what Lift's AI found: a plan's summary, or the answer to a question.</p>
          </figure>
        </div>
        <figure className="atmo-card flex flex-col items-center gap-3 p-6">
          <figcaption className="self-start font-mono text-muted-foreground text-xs">
            ThinkingPup
          </figcaption>
          <ThinkingPup
            title="Lift is reading your repo"
            detail="While the AI works: what it checks, one at a time."
            checks={["Reading package.json", "Finding the start command", "Looking for a database"]}
          />
        </figure>
      </div>
    </div>
  );
}
