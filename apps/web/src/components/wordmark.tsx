import { cn } from "@/lib/utils";

/**
 * Lift's wordmark from Louisa's brand kit (public/brand, UI-01): the white-letter version on dark
 * backgrounds and the Deep Space one in light mode. Its text alternative is "Lift", so a link or
 * heading around it reads "Lift". Set the height with `className`; the width follows the 101:40
 * shape.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <>
      {/* biome-ignore lint/performance/noImgElement: a static SVG from public/, no optimisation needed */}
      <img
        src="/brand/lift-wordmark-dark.svg"
        alt=""
        width={101}
        height={40}
        className={cn("hidden w-auto dark:block", className)}
      />
      {/* biome-ignore lint/performance/noImgElement: a static SVG from public/, no optimisation needed */}
      <img
        src="/brand/lift-wordmark-light.svg"
        alt=""
        width={101}
        height={40}
        className={cn("block w-auto dark:hidden", className)}
      />
      <span className="sr-only">Lift</span>
    </>
  );
}
