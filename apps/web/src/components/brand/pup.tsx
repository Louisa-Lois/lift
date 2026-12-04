import { cn } from "@/lib/utils";

/** The mascot's poses in public/brand/mascot. */
export type PupPose =
  | "alert"
  | "back"
  | "building"
  | "confused"
  | "failed"
  | "flying"
  | "looking"
  | "running"
  | "sleeping"
  | "standing"
  | "stargazing"
  | "success"
  | "thinking";

/** Each pose's size in pixels, so the browser reserves the right shape before it loads. */
export const PUP_SIZES: Record<PupPose, [number, number]> = {
  alert: [410, 442],
  back: [480, 420],
  building: [421, 402],
  confused: [456, 442],
  failed: [424, 403],
  flying: [560, 600],
  looking: [460, 421],
  running: [492, 389],
  sleeping: [439, 381],
  standing: [424, 442],
  stargazing: [467, 425],
  success: [492, 409],
  thinking: [492, 463],
};

/**
 * The pup in one of its poses. Decorative unless you give it `alt`: the words around it should
 * already say what it shows.
 */
export function Pup({
  pose,
  alt = "",
  className,
  on,
}: {
  pose: PupPose;
  alt?: string;
  className?: string;
  /** Sets data-on, for scenes that show one pose at a time. */
  on?: boolean;
}) {
  return (
    // biome-ignore lint/performance/noImgElement: small static WebP from public/brand
    <img
      src={`/brand/mascot/pup-${pose}.webp`}
      alt={alt}
      width={PUP_SIZES[pose][0]}
      height={PUP_SIZES[pose][1]}
      loading="lazy"
      data-on={on || undefined}
      className={cn("h-auto select-none", className)}
    />
  );
}
