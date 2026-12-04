import { BoxIcon, DatabaseIcon } from "lucide-react";
import { Pup } from "@/components/brand/pup";
import { LaunchSteps, LiveDot, MissionStat } from "@/components/orbit/orbit-pieces";
import { Space } from "@/components/orbit/space";
import { StatusBadge } from "@/components/status-badge";

/** A piece's name, then its type in brackets, as the rest of the style guide names fonts. */
function Caption({ name, type }: { name: string; type: string }) {
  return (
    <figcaption className="flex flex-wrap items-baseline gap-x-2 font-mono text-muted-foreground text-xs">
      <span className="text-foreground">{name}</span>
      <span>({type})</span>
    </figcaption>
  );
}

/**
 * Orbit's pieces (UI-03), live on the style guide: space, the live pulse, mission stats, the
 * launch steps, status badges in capitals and the nodes of the star map, in Nebula or Void with
 * the page's light or dark.
 */
export function OrbitKit() {
  return (
    <div className="zone-orbit relative flex flex-col gap-6 overflow-hidden rounded-[2rem] p-6 sm:p-8">
      <Space />
      <div className="relative z-1 grid gap-6 md:grid-cols-2">
        <figure className="pebble flex flex-col gap-4 p-5">
          <Caption name="Headline" type="Space Grotesk · Bold 700 · tight" />
          <p className="zone-display text-4xl">Live, and in orbit.</p>
          <Caption name="Label" type="Inter · Bold 700 · capitals, wide tracking" />
          <p className="zone-label font-bold text-xs">Mission log</p>
        </figure>
        <figure className="pebble flex flex-col gap-4 p-5">
          <Caption name="LiveDot · StatusBadge" type="Inter · Bold 700 · capitals" />
          <div className="flex flex-wrap items-center gap-3">
            <LiveDot />
            <StatusBadge status="building" />
            <StatusBadge status="active" />
            <StatusBadge status="failed" />
          </div>
          <Caption
            name="MissionStat"
            type="label in Inter capitals · value in Space Grotesk Bold"
          />
          <dl className="flex gap-8">
            <MissionStat label="Services">2</MissionStat>
            <MissionStat label="Took">1m 08s</MissionStat>
          </dl>
        </figure>
        <figure className="pebble flex flex-col gap-4 p-5 md:col-span-2">
          <Caption name="LaunchSteps" type="Inter · SemiBold 600 · capitals" />
          <div className="flex flex-wrap gap-x-10 gap-y-4">
            <LaunchSteps status="building" reached={["queued", "building"]} />
            <LaunchSteps status="active" />
            <LaunchSteps status="failed" reached={["queued", "building"]} />
          </div>
        </figure>
        <figure className="pebble flex flex-col gap-4 p-5 md:col-span-2">
          <Caption name="Star-map nodes" type="name in Space Grotesk Bold · details in Inter" />
          <div className="flex flex-wrap items-center gap-6">
            <span className="flex items-center gap-3">
              <span className="node-mark" data-status="active" aria-hidden="true">
                <BoxIcon className="size-5" />
              </span>
              <span className="zone-display text-lg">web</span>
            </span>
            <span className="flex items-center gap-3">
              <span className="node-mark" data-status="building" aria-hidden="true">
                <BoxIcon className="size-5" />
              </span>
              <span className="zone-display text-lg">api</span>
            </span>
            <span className="flex items-center gap-3">
              <span className="node-mark node-mark--db" aria-hidden="true">
                <DatabaseIcon className="size-5" />
              </span>
              <span className="zone-display text-lg">main-db</span>
            </span>
            <Pup pose="success" className="ml-auto w-20" />
          </div>
        </figure>
      </div>
    </div>
  );
}
