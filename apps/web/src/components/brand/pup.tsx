import { cn } from "@/lib/utils";

/** The mascot's poses in public/brand/mascot. */
export type PupPose =
  | "alert"
  | "back"
  | "building"
  | "confused"
  | "failed"
  | "looking"
  | "running"
  | "sleeping"
  | "standing"
  | "stargazing"
  | "success"
  | "thinking";

/**
 * The pup in one of its poses. Decorative unless you give it `alt`: the words around it should
 * already say what it shows.
 */
export function Pup({
  pose,
  alt = "",
  className,
}: {
  pose: PupPose;
  alt?: string;
  className?: string;
}) {
  return (
    // biome-ignore lint/performance/noImgElement: small static WebP from public/brand
    <img
      src={`/brand/mascot/pup-${pose}.webp`}
      alt={alt}
      width={240}
      height={240}
      loading="lazy"
      className={cn("h-auto select-none", className)}
    />
  );
}
