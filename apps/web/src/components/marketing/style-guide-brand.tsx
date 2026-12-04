"use client";

import { useRef, useState } from "react";
import "@/components/brand/brand.css";
import { PUP_SIZES, Pup, type PupPose } from "@/components/brand/pup";
import { RocketCanvas, useThreeReady } from "@/components/three/lazy-rocket";
import type { RocketPlacement } from "@/components/three/rocket-canvas";
import type { RocketMotion } from "@/components/three/rocket-model";
import { cn } from "@/lib/utils";

/** The style guide's brand pieces (UI-03): its hero, the zone voices, the mascot and the rocket. */

function SpinningRocket({ flame = 0.8, className }: { flame?: number; className?: string }) {
  const ready = useThreeReady();
  const [shown, setShown] = useState(false);
  const motion = useRef<RocketMotion>({ flame, shake: 0, spin: 0.6 });
  const placement = useRef<RocketPlacement>({
    x: 0.5,
    y: 0.42,
    size: 0.62,
    roll: 0.18,
    opacity: 1,
  });
  return (
    <div aria-hidden="true" className={cn("relative", className)}>
      {/* The logo mark stands in until the 3D rocket is up */}
      {/* biome-ignore lint/performance/noImgElement: a static SVG from public/brand */}
      <img
        src="/brand/lift-mark.svg"
        alt=""
        width={86}
        height={212}
        className={cn(
          "absolute top-[11%] left-1/2 h-[62%] w-auto -translate-x-1/2 transition-opacity duration-500",
          shown && "opacity-0",
        )}
      />
      {ready ? (
        <RocketCanvas motion={motion} placement={placement} onReady={() => setShown(true)} />
      ) : null}
    </div>
  );
}

export function StyleGuideHero({ mode }: { mode: "light" | "dark" }) {
  return (
    <header className="page-hero shape-blob-wide relative overflow-hidden border">
      <div aria-hidden="true" className="page-hero-stars" />
      <div className="relative grid items-center gap-6 px-6 py-10 sm:px-12 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex max-w-2xl flex-col gap-3">
          <p className="zone-label font-mono text-primary text-xs">Lift brand system · {mode}</p>
          <h1 className="zone-display text-5xl sm:text-6xl">Ground to Orbit.</h1>
          <p className="text-base text-muted-foreground leading-relaxed sm:text-lg">
            Every colour, font, shape and character Lift is built from, read live from{" "}
            <code className="font-mono text-foreground text-sm">src/styles/theme.css</code>. Pick a
            zone and a mode at the top; light comes first.
          </p>
          <div className="flex items-end gap-2 pt-2">
            <Pup pose="standing" className="w-14" />
            <Pup pose="flying" className="w-16" />
            <Pup pose="stargazing" className="w-14" />
          </div>
        </div>
        <SpinningRocket className="mx-auto h-72 w-56" />
      </div>
    </header>
  );
}

const VOICES: {
  zone: string;
  className: string;
  sample: string;
  label: string;
  font: string;
}[] = [
  {
    zone: "General",
    className: "",
    sample: "Build something. Make it fly.",
    label: "Landing page",
    font: "Bricolage Grotesque · ExtraBold 800 · tight",
  },
  {
    zone: "Ground",
    className: "zone-ground",
    sample: "Your project, saved automatically",
    label: "Live editor",
    font: "Space Grotesk · Medium 500 · roomy line-height",
  },
  {
    zone: "Atmosphere",
    className: "zone-atmosphere",
    sample: "Agent is thinking…",
    label: "Plan review",
    font: "Bricolage Grotesque · Medium 500 · slightly loose",
  },
  {
    zone: "Orbit",
    className: "zone-orbit",
    sample: "Deployment active",
    label: "Deployment status",
    font: "Space Grotesk · Bold 700 · tight, labels in capitals",
  },
];

/** Each zone's headline and label, set in that zone's own type, with the font named in brackets. */
export function ZoneVoices() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[repeat(2,minmax(0,1fr))]">
      {VOICES.map((voice) => (
        <div
          key={voice.zone}
          className={cn(
            "shape-pebble flex min-w-0 flex-col gap-3 border bg-background p-6 text-foreground",
            voice.className,
          )}
        >
          <p className="zone-label font-mono text-primary text-xs">
            {voice.zone} · {voice.label}
          </p>
          <p className="zone-display text-3xl sm:text-4xl">{voice.sample}</p>
          <p className="font-mono text-muted-foreground text-xs">({voice.font})</p>
          <p className="text-muted-foreground text-sm">
            Body stays Inter in every zone{" "}
            <span className="font-mono text-xs">(Inter · Regular 400)</span>, and code stays{" "}
            <code className="font-mono text-foreground">JetBrains Mono</code>{" "}
            <span className="font-mono text-xs">(JetBrains Mono · 450)</span>.
          </p>
        </div>
      ))}
    </div>
  );
}

const POSE_NOTES: Record<PupPose, string> = {
  standing: "Waiting on the Ground; sign-in, landing hero",
  flying: "Holding on in the Atmosphere's wind",
  stargazing: "Floating in Orbit; projects header",
  looking: "Checking something; CLI approval",
  alert: "Heads up; API tokens",
  building: "Working on it; project settings, first project",
  thinking: "The AI planning",
  running: "On its way; deploying",
  success: "Live; it worked",
  failed: "Something broke",
  confused: "Nothing matches, or a bad link",
  sleeping: "Nothing here yet",
  back: "Walking away; cancelled",
};

/** Every pose, with where it's used. */
export function MascotGallery() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {(Object.keys(POSE_NOTES) as PupPose[]).map((pose) => (
        <figure
          key={pose}
          className="shape-pebble flex flex-col items-center gap-2 border bg-card p-4 text-center text-card-foreground"
        >
          <div className="flex h-28 items-end justify-center">
            <Pup pose={pose} alt={`The pup, ${pose}`} className="max-h-28 w-auto" />
          </div>
          <figcaption className="flex flex-col gap-0.5">
            <span className="font-mono text-xs">pup-{pose}</span>
            <span className="text-muted-foreground text-xs">{POSE_NOTES[pose]}</span>
            <span className="font-mono text-[0.65rem] text-muted-foreground">
              {PUP_SIZES[pose][0]}×{PUP_SIZES[pose][1]}
            </span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

/** The wordmark in its versions, and the 3D rocket built from the mark. */
export function LogoAndRocket() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[repeat(2,minmax(0,1fr))]">
      <div className="shape-pebble flex flex-col gap-4 border bg-card p-6 text-card-foreground">
        <div className="grid grid-cols-2 gap-3">
          <div className="grid place-items-center rounded-2xl bg-(--lift-deep-space) p-5">
            {/* biome-ignore lint/performance/noImgElement: a static SVG from public/brand */}
            <img
              src="/brand/lift-wordmark-dark.svg"
              alt="Lift wordmark for dark backgrounds"
              width={101}
              height={40}
              className="h-10 w-auto"
            />
          </div>
          <div className="grid place-items-center rounded-2xl bg-(--lift-frost) p-5">
            {/* biome-ignore lint/performance/noImgElement: a static SVG from public/brand */}
            <img
              src="/brand/lift-wordmark-light.svg"
              alt="Lift wordmark for light backgrounds"
              width={101}
              height={40}
              className="h-10 w-auto"
            />
          </div>
        </div>
        <p className="text-muted-foreground text-sm">
          The I is the rocket. Its body runs Nebula Purple to Coral Kiss, its flame Tangerine Tide
          to Sunlit Amber. "Ground to Orbit." sits under it in{" "}
          <span className="font-mono">JetBrains Mono</span>.
        </p>
      </div>
      <div className="shape-pebble flex flex-col gap-3 border bg-card p-6 text-card-foreground">
        <SpinningRocket className="mx-auto h-64 w-48" flame={1} />
        <p className="text-muted-foreground text-sm">
          The same rocket in 3D (three.js, React Three Fiber): a lathed body, three swept fins, a
          porthole and a nozzle, with a flame that burns only in flight. Its colours are read from
          the kit's variables, so it changes only when the kit does. It loads after the page is
          idle, and only where WebGL works.
        </p>
      </div>
    </div>
  );
}
