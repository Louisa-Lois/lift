"use client";

import type { ProjectConnection } from "@lift/shared";
import { useLayoutEffect, useRef, useState } from "react";

interface Line {
  key: string;
  d: string;
  live: boolean;
  /** The service is up, so the link is in use. */
  up: boolean;
}

/** One curve from a service's card to a database's: side by side, edge to edge; stacked, bottom to top. */
function curve(from: DOMRect, to: DOMRect, box: DOMRect): string {
  if (to.left >= from.right) {
    const [x1, y1] = [from.right - box.left, from.top + from.height / 2 - box.top];
    const [x2, y2] = [to.left - box.left, to.top + to.height / 2 - box.top];
    const bend = Math.max(40, (x2 - x1) / 2);
    return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
  }
  const [x1, y1] = [from.left + from.width / 2 - box.left, from.bottom - box.top];
  const [x2, y2] = [to.left + to.width / 2 - box.left, to.top - box.top];
  const bend = Math.max(24, (y2 - y1) / 2);
  return `M ${x1} ${y1} C ${x1} ${y1 + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}`;
}

/**
 * The project canvas's lines (FE-06): one from each service to each database whose connection
 * string it gets. They're measured from the cards (`data-canvas-node`) and drawn again whenever
 * anything resizes. A line whose service is building or deploying moves, unless the person asked
 * for less motion. It draws over its parent element, which holds the cards.
 */
export function CanvasLines({
  connections,
  live,
  running = "",
}: {
  connections: ProjectConnection[];
  /** The services with a deployment under way, as a stable string of IDs. */
  live: string;
  /** The services that are up, as a stable string of IDs: their links carry a satellite. */
  running?: string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [still, setStill] = useState(false);

  useLayoutEffect(() => {
    // The parent, through the SVG's own ref: React attaches a parent's ref only after its
    // children's layout effects have run, so a ref passed down would still be empty here.
    const root = svg.current?.parentElement;
    if (!root) return;
    setStill(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
    const moving = new Set(live.split(",").filter(Boolean));
    const up = new Set(running.split(",").filter(Boolean));
    const measure = () => {
      const box = root.getBoundingClientRect();
      const rect = (id: string) =>
        root.querySelector<HTMLElement>(`[data-canvas-node="${id}"]`)?.getBoundingClientRect();
      const next = connections.flatMap((link) => {
        const from = rect(link.serviceId);
        const to = rect(link.databaseId);
        if (!from || !to) return [];
        return [
          {
            key: `${link.serviceId}:${link.databaseId}`,
            d: curve(from, to, box),
            live: moving.has(link.serviceId),
            up: up.has(link.serviceId),
          },
        ];
      });
      setLines((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    for (const node of root.querySelectorAll("[data-canvas-node]")) observer.observe(node);
    return () => observer.disconnect();
  }, [connections, live, running]);

  return (
    <svg
      ref={svg}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
    >
      {lines.map((line) => (
        <g key={line.key}>
          <path
            data-connection={line.key}
            d={line.d}
            fill="none"
            stroke="currentColor"
            strokeWidth={line.live ? 2 : 1.5}
            strokeLinecap="round"
            strokeDasharray={line.live ? "6 6" : undefined}
            className={line.live ? "orbit-path is-live" : "orbit-path"}
          >
            {line.live && !still ? (
              <animate
                attributeName="stroke-dashoffset"
                from="24"
                to="0"
                dur="1s"
                repeatCount="indefinite"
              />
            ) : null}
          </path>
          {/* A small satellite travelling the path: the connection is in use */}
          {still || !(line.up || line.live) ? null : (
            <circle r={line.live ? 4 : 3} className="orbit-sat">
              <animateMotion
                dur={line.live ? "2.4s" : "6s"}
                repeatCount="indefinite"
                path={line.d}
              />
            </circle>
          )}
        </g>
      ))}
    </svg>
  );
}
