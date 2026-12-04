"use client";

import type { MetricPoint } from "@lift/shared";
import { type PointerEvent, useId, useMemo, useState } from "react";

/** The SVG's own units; it stretches to its box, and its strokes don't. */
const WIDTH = 600;
const HEIGHT = 140;
/** Points are a minute apart; further apart than this, the service wasn't running in between. */
export const GAP_MS = 150_000;

export type MetricKey = "cpuPct" | "memMb" | "netRxKb" | "netTxKb";

export interface ChartLine {
  key: MetricKey;
  label: string;
  /** A theme colour, such as `var(--chart-1)`. */
  color: string;
}

/** Round tops for a scale, × 10ⁿ: fine enough that the line fills most of the chart. */
const STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8];

/** The smallest round number at or above `value` (and `floor`): the scale's top. */
export function niceMax(value: number, floor = 1): number {
  const target = Math.max(value, floor, Number.MIN_VALUE);
  const power = 10 ** Math.floor(Math.log10(target));
  for (const step of STEPS) if (step * power >= target - 1e-9) return step * power;
  return 10 * power;
}

/**
 * SVG path data for each run of points close enough in time to join, as a line and the area
 * under it. A run of one point gets a short flat stroke, so it still shows.
 */
export function runsOf(
  points: { t: number; v: number }[],
  x: (t: number) => number,
  y: (v: number) => number,
): { line: string; area: string }[] {
  const runs: { t: number; v: number }[][] = [];
  for (const point of points) {
    const run = runs.at(-1);
    const last = run?.at(-1);
    if (run && last && point.t - last.t <= GAP_MS) run.push(point);
    else runs.push([point]);
  }
  const at = (point: { t: number; v: number }) =>
    `${x(point.t).toFixed(1)},${y(point.v).toFixed(1)}`;
  return runs.map((run) => {
    const first = run[0] as { t: number; v: number };
    const last = run.at(-1) as { t: number; v: number };
    const line = run.map((point, index) => `${index === 0 ? "M" : "L"}${at(point)}`).join(" ");
    const stroke = run.length === 1 ? `${line} h3` : line;
    const end = x(last.t) + (run.length === 1 ? 3 : 0);
    const area = `${stroke} L${end.toFixed(1)},${HEIGHT} L${x(first.t).toFixed(1)},${HEIGHT} Z`;
    return { line: stroke, area };
  });
}

const clock = (time: number) =>
  new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/**
 * One metric over a time window (BE-13): plain SVG, scaled to a round top, with a break where the
 * service wasn't running. Pointing at it reads out that minute. Screen readers get the summary.
 */
export function MetricChart({
  title,
  detail,
  points,
  lines,
  from,
  to,
  format,
  floor = 1,
  limit,
  windowLabel,
}: {
  title: string;
  /** Under the title, such as "of its 0.5 vCPU limit". */
  detail?: string;
  points: MetricPoint[];
  lines: ChartLine[];
  /** The window, in ms since the epoch. */
  from: number;
  to: number;
  format: (value: number) => string;
  /** The least the scale goes up to, so a quiet service isn't drawn as busy. */
  floor?: number;
  /** The service's limit: while the line stays under it, it's the scale's top, so the gap shows headroom. */
  limit?: number;
  /** "the last hour", for the summary. */
  windowLabel: string;
}) {
  const titleId = useId();
  const [hover, setHover] = useState<number | null>(null);
  const times = useMemo(() => points.map((point) => Date.parse(point.ts)), [points]);
  const peakOfAll = Math.max(0, ...lines.flatMap((line) => points.map((point) => point[line.key])));
  const atLimit = limit !== undefined && peakOfAll <= limit;
  const top = atLimit ? limit : niceMax(peakOfAll * 1.1, floor);
  const span = Math.max(1, to - from);
  const x = (time: number) => ((time - from) / span) * WIDTH;
  const y = (value: number) => HEIGHT - (Math.min(value, top) / top) * HEIGHT;
  const latest = points.at(-1);
  const summary = lines
    .map((line) => {
      const peak = Math.max(...points.map((point) => point[line.key]));
      return `${line.label} now ${format(latest?.[line.key] ?? 0)}, peak ${format(peak)}`;
    })
    .join("; ");

  function point(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const time = from + ((event.clientX - box.left) / box.width) * span;
    let nearest: number | null = null;
    for (const [index, at] of times.entries()) {
      if (Math.abs(at - time) > GAP_MS / 2) continue;
      if (nearest === null || Math.abs(at - time) < Math.abs((times[nearest] ?? 0) - time)) {
        nearest = index;
      }
    }
    setHover(nearest);
  }

  const shown = hover === null ? null : points[hover];
  const shownAt = hover === null ? null : (times[hover] ?? null);

  return (
    <figure aria-labelledby={titleId} className="metric-chart pebble flex flex-col gap-2 p-4">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="flex flex-col">
          <span id={titleId} className="font-medium text-sm">
            {title}
          </span>
          {detail ? <span className="text-muted-foreground text-xs">{detail}</span> : null}
        </span>
        <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {lines.map((line) => (
            <span key={line.key} className="flex items-baseline gap-1.5 text-xs">
              <span
                aria-hidden="true"
                className="size-2 translate-y-[-1px] self-center rounded-full"
                style={{ background: line.color }}
              />
              {lines.length > 1 ? (
                <span className="text-muted-foreground">{line.label}</span>
              ) : null}
              <span className="font-mono font-medium text-base tabular-nums">
                {format((shown ?? latest)?.[line.key] ?? 0)}
              </span>
            </span>
          ))}
        </span>
      </figcaption>
      <div
        className="relative h-36 touch-none select-none"
        onPointerMove={point}
        onPointerLeave={() => setHover(null)}
      >
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full overflow-visible"
          role="img"
          aria-label={`${title}, ${windowLabel}: ${summary}`}
        >
          {[0, 0.5, 1].map((share) => (
            <line
              key={share}
              x1={0}
              x2={WIDTH}
              y1={HEIGHT - share * HEIGHT}
              y2={HEIGHT - share * HEIGHT}
              stroke="var(--border)"
              strokeDasharray={share === 0 ? undefined : "4 4"}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {lines.map((line) =>
            runsOf(
              points.map((each, index) => ({ t: times[index] ?? 0, v: each[line.key] })),
              x,
              y,
            ).map((run, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: runs are recomputed whole, in time order
              <g key={`${line.key}-${index}`} style={{ color: line.color }}>
                <path
                  d={run.area}
                  fill="currentColor"
                  fillOpacity={lines.length > 1 ? 0.08 : 0.13}
                />
                <path
                  d={run.line}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            )),
          )}
        </svg>
        <span className="pointer-events-none absolute top-0 left-1 text-[0.65rem] text-muted-foreground tabular-nums">
          {atLimit ? `${format(top)} limit` : format(top)}
        </span>
        {shown && shownAt !== null ? (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-px bg-foreground/40"
              style={{ left: `${(x(shownAt) / WIDTH) * 100}%` }}
            />
            {lines.map((line) => (
              <span
                key={line.key}
                aria-hidden="true"
                className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background"
                style={{
                  left: `${(x(shownAt) / WIDTH) * 100}%`,
                  top: `${(y(shown[line.key]) / HEIGHT) * 100}%`,
                  background: line.color,
                }}
              />
            ))}
            <span className="pointer-events-none absolute top-1 right-1 rounded-md bg-popover px-2 py-1 text-[0.7rem] text-popover-foreground shadow-sm tabular-nums">
              {clock(shownAt)}
            </span>
          </>
        ) : null}
      </div>
      <div
        aria-hidden="true"
        className="flex justify-between text-[0.65rem] text-muted-foreground tabular-nums"
      >
        <span>{clock(from)}</span>
        <span>{clock(from + span / 2)}</span>
        <span>now</span>
      </div>
    </figure>
  );
}
