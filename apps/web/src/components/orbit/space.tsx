import { cn } from "@/lib/utils";
import "./orbit.css";

/**
 * Orbit's space (UI-03): a nebula of the kit's colours, two layers of stars, orbit rings with
 * small moons travelling them, and a ringed planet at the edge. Nebula in light mode (warm, bright
 * clouds of colour), Void in dark mode (the same clouds sunk into deep space). Decoration only,
 * behind the content, and still for anyone who prefers reduced motion.
 */
export function Space({ className, planet = true }: { className?: string; planet?: boolean }) {
  return (
    <div className={cn("space", className)} aria-hidden="true">
      <div className="space-nebula" />
      <div className="space-stars space-stars--far" />
      <div className="space-stars space-stars--near" />
      <div className="space-ring space-ring--a">
        <span className="space-moon" />
      </div>
      <div className="space-ring space-ring--b">
        <span className="space-moon space-moon--small" />
      </div>
      {planet ? (
        <div className="space-planet">
          <span className="space-planet-ring" />
        </div>
      ) : null}
    </div>
  );
}
