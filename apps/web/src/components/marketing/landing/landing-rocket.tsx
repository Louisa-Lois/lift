"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useRef, useState } from "react";
import { Pup } from "@/components/brand/pup";
import { RocketCanvas, useThreeReady } from "@/components/three/lazy-rocket";
import type { FollowRocket, RocketPlacement } from "@/components/three/rocket-canvas";
import type { RocketMotion } from "@/components/three/rocket-model";

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** Where the rocket waits: its tail touches the pad's underside, 34% down the screen (30% on a phone). See --pad-bottom. */
const PAD_BOTTOM = 0.34;
const PAD_BOTTOM_PHONE = 0.3;
const SIZE_DESKTOP = 0.36;
const SIZE_PHONE = 0.24;
/** The model's tail sits 0.464 of its height above its origin once it's flipped nose-down. */
const startY = (size: number, pad = PAD_BOTTOM) => pad + 0.464 * size;

/** Sections are looked up in the document: they live outside this component. */
const byId = (id: string) => document.getElementById(id);

export type CrewPose = "none" | "flying" | "stargazing";

/**
 * The landing page's lift-off (UI-02): a fixed 3D canvas with the rocket, nose-down, launching
 * from the pad under the Ground at the top and flying down the page as you scroll. GSAP
 * ScrollTrigger scrubs its burn, shake, roll and position against each zone's section; the pup
 * rides along as HTML, placed from the rocket's position every frame.
 */
export function LandingRocket({ pose }: { pose: CrewPose }) {
  const ready = useThreeReady();
  const [shown, setShown] = useState(false);
  const scope = useRef<HTMLDivElement>(null);
  const crew = useRef<HTMLDivElement>(null);
  const motion = useRef<RocketMotion>({ flame: 0, shake: 0, spin: 0.08 });
  const placement = useRef<RocketPlacement>({
    x: 0.79,
    y: startY(SIZE_DESKTOP),
    size: SIZE_DESKTOP,
    roll: Math.PI,
    opacity: 1,
  });
  const follow = useRef<FollowRocket | null>((x, y, size) => {
    const el = crew.current;
    if (!el) return;
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    el.style.setProperty("--s", `${size}px`);
  });

  useGSAP(
    () => {
      const p = placement.current;
      const m = motion.current;
      const media = gsap.matchMedia();

      media.add(
        {
          desktop: "(min-width: 768px)",
          phone: "(max-width: 767px)",
          reduce: "(prefers-reduced-motion: reduce)",
        },
        (context) => {
          const { phone, reduce } = context.conditions as Record<string, boolean>;
          const size = phone ? SIZE_PHONE : SIZE_DESKTOP;
          p.size = size;
          p.x = phone ? 0.8 : 0.79;
          p.y = startY(size, phone ? PAD_BOTTOM_PHONE : PAD_BOTTOM);
          p.opacity = 1;
          m.flame = 0;
          m.shake = 0;
          m.spin = 0.08;
          if (reduce) return;

          // Lift-off: the flame lights and the rocket drops away from the pad as the Ground scrolls up.
          gsap
            .timeline({
              scrollTrigger: {
                trigger: byId("ground"),
                start: "top top",
                end: "bottom 60%",
                scrub: 0.8,
              },
            })
            .to(m, { flame: 1, duration: 0.15, ease: "power2.out" }, 0)
            .to(m, { shake: 0.6, duration: 0.3 }, 0)
            .to(p, { y: phone ? 0.75 : 0.62, duration: 0.5, ease: "power1.in" }, 0)
            .to(p, { y: 0.52, x: phone ? 0.8 : 0.77, duration: 0.5, ease: "sine.inOut" }, 0.5)
            .to(m, { spin: 0.35, duration: 1 }, 0);

          if (phone) {
            // On a phone the rocket only launches, then dives out of the way of the text.
            gsap.to(p, {
              y: 1.4,
              opacity: 0,
              scrollTrigger: {
                trigger: byId("atmosphere"),
                start: "top 90%",
                end: "top 30%",
                scrub: 0.8,
              },
            });
            return;
          }

          // Through the Atmosphere: full burn, buffeted by the wind, swaying.
          gsap
            .timeline({
              scrollTrigger: {
                trigger: byId("atmosphere"),
                start: "top bottom",
                end: "bottom top",
                scrub: 1,
              },
            })
            .to(m, { shake: 1, spin: 0.5, duration: 0.2 }, 0)
            .to(p, { x: 0.76, roll: Math.PI - 0.12, duration: 0.5, ease: "sine.inOut" }, 0)
            .to(p, { x: 0.8, roll: Math.PI + 0.1, duration: 0.5, ease: "sine.inOut" }, 0.5);

          // Orbit: out of the air, the burn eases off and it rolls slowly, showing it's round.
          gsap
            .timeline({
              scrollTrigger: {
                trigger: byId("orbit"),
                start: "top 70%",
                end: "bottom bottom",
                scrub: 1,
              },
            })
            .to(m, { shake: 0, flame: 0.5, spin: 0.9, duration: 0.4 }, 0)
            .to(p, { x: 0.78, roll: Math.PI + 0.22, size: size * 0.9, duration: 1 }, 0);

          // Past Orbit it dives off the bottom of the screen.
          gsap.to(p, {
            y: 1.45,
            opacity: 0,
            ease: "power2.in",
            scrollTrigger: {
              trigger: byId("how"),
              start: "top bottom",
              end: "top 25%",
              scrub: 0.8,
            },
          });
        },
      );
      return () => media.revert();
    },
    { scope },
  );

  return (
    <div ref={scope} aria-hidden="true" className="landing-3d" data-shown={shown || undefined}>
      {ready ? (
        <RocketCanvas
          motion={motion}
          placement={placement}
          onFrame={follow}
          onReady={() => setShown(true)}
        />
      ) : null}
      <div ref={crew} className="landing-crew" data-pose={pose}>
        <Pup pose="flying" className="landing-crew-flying" />
        <Pup pose="stargazing" className="landing-crew-stargazing" />
      </div>
    </div>
  );
}
