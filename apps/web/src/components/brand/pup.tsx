import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { PUP_RIG } from "./pup-rig";
import "./pup.css";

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

const RIG_DIR = "/brand/mascot/rig";

/** A layer's place over the pose, from its [left, top, width, height] in %. */
function placed([left, top, width, height]: [number, number, number, number]): CSSProperties {
  return { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` };
}

/** A steady number from a string, so two pups on one page don't blink and wag in step. */
function seed(text: string): number {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return hash;
}

/**
 * The pup in one of its poses, alive: it breathes, blinks, wags its tail, and the marks around it
 * (sparkles, Zzz, the tick or cross) move. Each pose is the original art cut into layers by
 * scripts/rig-pup.py, so at rest it looks exactly like the drawing. For anyone who prefers reduced
 * motion it's the plain drawing, and the moving layers (lazy, and not displayed) are never fetched;
 * `still` gives the plain drawing everywhere.
 *
 * Decorative unless you give it `alt`: the words around it should already say what it shows.
 */
export function Pup({
  pose,
  alt = "",
  className,
  on,
  still = false,
}: {
  pose: PupPose;
  alt?: string;
  className?: string;
  /** Sets data-on, for scenes that show one pose at a time. */
  on?: boolean;
  /** The plain drawing, with no movement. */
  still?: boolean;
}) {
  const [width, height] = PUP_SIZES[pose];

  if (still) {
    return (
      // biome-ignore lint/performance/noImgElement: small static WebP from public/brand
      <img
        src={`/brand/mascot/pup-${pose}.webp`}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        data-on={on || undefined}
        className={cn("pup h-auto select-none", className)}
      />
    );
  }

  const rig = PUP_RIG[pose];
  const offset = seed(`${pose}${className ?? ""}`);
  const style = {
    "--pup-offset": `-${offset % 5000}ms`,
    "--pup-blink-every": `${3.6 + (offset % 9) * 0.35}s`,
  } as CSSProperties;
  const layer = (part: string) => `${RIG_DIR}/pup-${pose}-${part}.webp`;

  return (
    <span
      className={cn("pup select-none", className)}
      data-pose={pose}
      data-motion={rig.motion}
      data-wag={rig.wag}
      data-on={on || undefined}
      style={style}
    >
      <span className="pup-body">
        {/* biome-ignore lint/performance/noImgElement: the tail, a small static WebP */}
        <img
          src={layer("tail")}
          alt=""
          aria-hidden
          loading="lazy"
          className="pup-layer pup-tail"
          style={{
            ...placed(rig.tail.box),
            transformOrigin: `${rig.tail.origin[0]}% ${rig.tail.origin[1]}%`,
          }}
        />
        {/* With reduced motion, the base is the plain drawing and the moving layers stay unloaded. */}
        <picture>
          <source
            media="(prefers-reduced-motion: reduce)"
            srcSet={`/brand/mascot/pup-${pose}.webp`}
          />
          <img
            src={layer("body")}
            alt={alt}
            width={width}
            height={height}
            loading="lazy"
            className="pup-base"
          />
        </picture>
        {rig.lids.map((lid, index) => (
          // biome-ignore lint/performance/noImgElement: an eyelid, a tiny static WebP
          <img
            // biome-ignore lint/suspicious/noArrayIndexKey: a pose's eyelids never reorder
            key={index}
            src={layer(`lid${index}`)}
            alt=""
            aria-hidden
            loading="lazy"
            className="pup-layer pup-lid"
            style={placed(lid.box)}
          />
        ))}
      </span>
      {rig.fx.map((fx, index) => (
        // biome-ignore lint/performance/noImgElement: a mark around the pup, a small static WebP
        <img
          // biome-ignore lint/suspicious/noArrayIndexKey: a pose's marks never reorder
          key={index}
          src={layer(`fx${index}`)}
          alt=""
          aria-hidden
          loading="lazy"
          className="pup-layer pup-fx"
          data-fx={fx.kind}
          style={{ ...placed(fx.box), "--pup-i": index } as CSSProperties}
        />
      ))}
    </span>
  );
}
