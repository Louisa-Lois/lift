import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Space } from "./space";

/** A screen in Orbit (UI-03): Nebula or Void, with space behind the whole content area. */
export function OrbitScreen({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("zone-orbit orbit-screen flex flex-col gap-6", className)}>
      <Space />
      {children}
    </div>
  );
}
