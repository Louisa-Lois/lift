import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Sky } from "./sky";
import "./atmosphere.css";

/**
 * A screen in the Atmosphere (UI-03): the zone's Day or Twilight theme, with the sky drifting
 * behind the whole content area, edge to edge.
 */
export function AtmoScreen({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("zone-atmosphere atmo-screen flex flex-col gap-8", className)}>
      <Sky dense />
      {children}
    </div>
  );
}
