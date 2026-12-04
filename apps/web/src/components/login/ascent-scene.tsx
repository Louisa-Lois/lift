import { type CSSProperties, useEffect, useId, useRef, useState } from "react";
import { RocketCanvas, useThreeReady } from "@/components/three/lazy-rocket";
import type { RocketPlacement } from "@/components/three/rocket-canvas";
import type { RocketMotion } from "@/components/three/rocket-model";

/**
 * The picture behind the sign-in page: one tall strip of three skies (Ground at the bottom,
 * Atmosphere in the middle, Orbit at the top). The strip slides down as the phase advances, so
 * the rocket and the pup seem to lift off and climb. Every colour comes from the brand kit's
 * --lift-* variables in theme.css. It is decoration only, hidden from screen readers.
 */

export const PHASES = ["ground", "atmosphere", "orbit"] as const;
export type Phase = (typeof PHASES)[number];

const fill = (name: string): CSSProperties => ({ fill: `var(--lift-${name})` });

// A leaf pointing up from (0,0), with its midrib.
export function Leaf({
  x,
  y,
  rotate,
  size,
  colour,
  rib = "dark-green",
}: {
  x: number;
  y: number;
  rotate: number;
  size: number;
  colour: string;
  rib?: string;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${size})`}>
      <path d="M0 0C34-42 38-118 0-178C-38-118-34-42 0 0Z" style={fill(colour)} />
      <path
        d="M0 -4V-168"
        style={{ stroke: `var(--lift-${rib})`, strokeWidth: 3, opacity: 0.45 }}
        fill="none"
      />
    </g>
  );
}

// A fern: a curved stem with small leaves either side.
export function Fern({
  x,
  y,
  rotate,
  size,
  colour,
}: {
  x: number;
  y: number;
  rotate: number;
  size: number;
  colour: string;
}) {
  const leaves = Array.from({ length: 9 }, (_, i) => i);
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${size})`}>
      <path
        d="M0 0Q8-110 -6-230"
        style={{ stroke: `var(--lift-${colour})`, strokeWidth: 4 }}
        fill="none"
      />
      {leaves.map((i) => {
        const ly = -24 - i * 23;
        const s = 1 - i * 0.07;
        return (
          <g key={i}>
            <ellipse
              cx={-16 * s}
              cy={ly}
              rx={16 * s}
              ry={6 * s}
              transform={`rotate(-30 0 ${ly})`}
              style={fill(colour)}
            />
            <ellipse
              cx={16 * s}
              cy={ly - 6}
              rx={16 * s}
              ry={6 * s}
              transform={`rotate(30 0 ${ly - 6})`}
              style={fill(colour)}
            />
          </g>
        );
      })}
    </g>
  );
}

// Flowers: a stalk with small round heads.
export function Flowers({ x, y, size }: { x: number; y: number; size: number }) {
  const heads: [number, number][] = [
    [-30, -120],
    [-8, -150],
    [18, -132],
    [34, -104],
    [-44, -92],
  ];
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      {heads.map(([hx, hy]) => (
        <g key={`${hx}${hy}`}>
          <path
            d={`M0 0Q${hx / 3} ${hy / 2} ${hx} ${hy}`}
            style={{ stroke: "var(--lift-moss-green)", strokeWidth: 2.5 }}
            fill="none"
          />
          <circle cx={hx} cy={hy} r={7} style={fill("sunlit-amber")} />
        </g>
      ))}
    </g>
  );
}

// Stars at fixed places (a small seeded generator, so server and browser draw the same sky).
export function stars(count: number, seed: number, height: number) {
  let s = seed;
  const next = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  return Array.from({ length: count }, (_, i) => ({
    key: i,
    cx: Math.round(next() * 1600),
    cy: Math.round(next() * height),
    r: next() < 0.12 ? 2.6 : 1 + next() * 1.1,
    gold: next() < 0.3,
    twinkle: next() < 0.25,
  }));
}

const ORBIT_STARS = stars(170, 7, 900);
const HIGH_SKY_STARS = stars(40, 19, 260);

export function Cloud({
  x,
  y,
  size,
  colour,
  opacity,
}: {
  x: number;
  y: number;
  size: number;
  colour: string;
  opacity: number;
}) {
  return (
    <g
      transform={`translate(${x} ${y}) scale(${size})`}
      style={{ fill: `var(--ascent-cloud, var(--lift-${colour}))`, opacity }}
    >
      <ellipse cx="0" cy="0" rx="150" ry="34" />
      <ellipse cx="-50" cy="-26" rx="62" ry="44" />
      <ellipse cx="34" cy="-38" rx="74" ry="56" />
      <ellipse cx="104" cy="-14" rx="52" ry="34" />
    </g>
  );
}

function GroundBand() {
  return (
    <div className="ascent-band ascent-band--ground">
      <svg
        aria-hidden="true"
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMax slice"
        className="ascent-art"
      >
        <circle cx="1180" cy="700" r="150" style={{ ...fill("starlight-gold"), opacity: 0.85 }} />
        <circle cx="1180" cy="700" r="230" style={{ ...fill("sunlit-amber"), opacity: 0.18 }} />
        <path
          d="M0 720Q260 610 520 690T1040 660T1600 640V900H0Z"
          style={{ fill: "var(--ascent-hill-far, var(--lift-dusk-rose))" }}
        />
        <path
          d="M0 780Q300 700 620 770T1200 740T1600 760V900H0Z"
          style={{ fill: "var(--ascent-hill-mid, var(--lift-abyssal-teal))" }}
        />
        <path d="M0 840Q400 800 800 840T1600 830V900H0Z" style={fill("dark-green")} />

        {/* Left corner, the way Belissa's leaves frame its card */}
        <Leaf x={40} y={900} rotate={-24} size={1.5} colour="moss-green" />
        <Leaf x={120} y={910} rotate={8} size={1.15} colour="stormy-teal" rib="frosted-mint" />
        <Fern x={210} y={905} rotate={18} size={1.1} colour="pistachio" />
        <Leaf x={-10} y={860} rotate={-52} size={1.2} colour="dark-green" rib="pistachio" />
        <Flowers x={300} y={905} size={1.1} />
        <Leaf x={360} y={915} rotate={36} size={0.9} colour="moss-green" />

        {/* Right corner */}
        <Leaf x={1560} y={910} rotate={22} size={1.6} colour="moss-green" />
        <Leaf x={1480} y={915} rotate={-10} size={1.2} colour="stormy-teal" rib="frosted-mint" />
        <Fern x={1410} y={905} rotate={-20} size={1.15} colour="pistachio" />
        <Leaf x={1620} y={860} rotate={56} size={1.3} colour="dark-green" rib="pistachio" />
        <Flowers x={1340} y={910} size={0.95} />
      </svg>
      <div className="ascent-pad">
        <span className="ascent-pad-top" />
        <span className="ascent-pad-tower" />
      </div>
    </div>
  );
}

function AtmosphereBand() {
  return (
    <div className="ascent-band ascent-band--atmosphere">
      <svg
        aria-hidden="true"
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        className="ascent-art"
      >
        {HIGH_SKY_STARS.map((star) => (
          <circle
            key={star.key}
            cx={star.cx}
            cy={star.cy}
            r={star.r * 0.8}
            style={{ ...fill("frost"), opacity: 0.5 }}
          />
        ))}
        <Cloud x={200} y={240} size={1.1} colour="atmospheric-blue" opacity={0.55} />
        <Cloud x={1300} y={180} size={0.9} colour="iced-denim" opacity={0.45} />
        <Cloud x={980} y={470} size={1.5} colour="sky-blue" opacity={0.3} />
        <Cloud x={420} y={560} size={1.3} colour="iced-denim" opacity={0.35} />
        <Cloud x={1480} y={640} size={1.2} colour="atmospheric-blue" opacity={0.5} />
        <Cloud x={80} y={760} size={1.6} colour="dawn-lavender" opacity={0.25} />
        <Cloud x={760} y={800} size={1.8} colour="rosy-brown" opacity={0.25} />
      </svg>
    </div>
  );
}

function OrbitBand() {
  return (
    <div className="ascent-band ascent-band--orbit">
      <svg
        aria-hidden="true"
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        className="ascent-art"
      >
        <g className="ascent-nebula">
          <ellipse cx="420" cy="260" rx="420" ry="190" style={fill("tangerine-tide")} />
          <ellipse cx="1180" cy="640" rx="460" ry="210" style={fill("coral-kiss")} />
          <ellipse cx="760" cy="420" rx="300" ry="150" style={fill("sunlit-amber")} />
        </g>
        {ORBIT_STARS.map((star) => (
          <circle
            key={star.key}
            cx={star.cx}
            cy={star.cy}
            r={star.r}
            className={star.twinkle ? "ascent-twinkle" : undefined}
            style={{ ...fill(star.gold ? "starlight-gold" : "frost"), opacity: 0.85 }}
          />
        ))}
        <g transform="translate(1390 190)">
          <circle r="96" style={fill("twilight-violet")} />
          <path
            d="M-96 0A96 96 0 0 0 96 0A96 60 0 0 1 -96 0Z"
            style={{ ...fill("deep-violet"), opacity: 0.6 }}
          />
          <ellipse
            rx="170"
            ry="34"
            transform="rotate(-18)"
            fill="none"
            style={{ stroke: "var(--lift-moonlit-lilac)", strokeWidth: 10, opacity: 0.8 }}
          />
        </g>
        <circle cx="260" cy="700" r="38" style={fill("tangerine-tide")} />
        <circle cx="248" cy="690" r="9" style={{ ...fill("rain-boots"), opacity: 0.6 }} />
      </svg>
    </div>
  );
}

// The rocket from the brand mark, drawn here so its flame can grow when it flies.
export function Rocket() {
  // Each rocket has its own gradient ids: one hidden on a phone must not blank out the others.
  const id = useId();
  const body = `${id}-body`;
  const flame = `${id}-flame`;
  return (
    <svg aria-hidden="true" viewBox="166.5 12.1 85.4 212" className="ascent-rocket-art">
      <defs>
        <linearGradient id={body} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--lift-nebula-purple)" }} />
          <stop offset="1" style={{ stopColor: "var(--lift-coral-kiss)" }} />
        </linearGradient>
        <linearGradient id={flame} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--lift-tangerine-tide)" }} />
          <stop offset="1" style={{ stopColor: "var(--lift-sunlit-amber)" }} />
        </linearGradient>
      </defs>
      <path
        className="ascent-flame"
        fill={`url(#${flame})`}
        d="M208.7,217.2C208.0,216.6 203.9,210.0 199.4,202.2C197.8,199.4 196.4,197.0 196.2,196.9C195.0,195.3 190.8,186.6 189.7,183.5C188.2,179.4 188.1,178.8 188.1,174.0C188.1,169.7 188.2,169.2 188.8,167.4C190.2,163.3 191.7,160.8 195.6,156.2C196.7,154.8 198.3,152.9 199.1,151.9C207.5,141.8 208.0,141.2 209.6,141.2C210.5,141.2 210.9,141.4 211.5,142.1C212.5,143.0 218.9,150.5 220.4,152.4C220.9,153.1 222.3,154.8 223.5,156.1C226.0,159.0 228.2,161.9 229.0,163.4C230.7,166.7 231.8,172.7 231.3,176.4C230.4,182.5 226.7,190.5 219.0,203.2C210.8,216.9 209.9,218.1 208.7,217.2Z"
      />
      <path
        fill={`url(#${body})`}
        fillRule="evenodd"
        d="M173.2,156.8C172.9,156.4 172.9,149.5 173.0,123.4C173.0,108.9 173.0,93.9 172.9,90.0C172.5,74.6 173.1,72.4 181.4,59.1C182.4,57.5 183.6,55.6 184.0,54.9C184.4,54.2 185.5,52.5 186.4,51.1C187.2,49.8 188.8,47.2 189.9,45.5C196.7,34.2 206.3,20.2 208.2,18.8C209.0,18.1 210.3,18.2 211.2,19.0C211.8,19.7 219.3,30.8 222.4,35.8C223.4,37.5 224.9,39.8 225.6,40.9C227.4,43.5 229.0,46.1 232.3,51.6C233.8,54.1 236.1,57.8 237.3,59.9C242.3,68.1 244.5,72.2 245.3,75.2L245.8,77.4L245.9,113.2C245.9,133.0 245.8,150.8 245.8,153.0C245.6,157.7 245.5,157.8 243.5,155.5C237.7,148.3 234.5,144.6 230.8,140.4C229.0,138.4 226.2,135.1 224.5,133.2C222.9,131.2 220.5,128.4 219.1,126.9C217.8,125.4 216.4,123.6 216.0,123.0L215.2,121.9L215.2,111.9C215.2,106.4 215.1,101.4 215.0,100.9C214.8,99.8 214.2,99.0 211.8,96.1C209.4,93.3 209.3,93.3 206.7,96.5C203.5,100.4 203.8,99.0 203.8,111.3L203.8,122.0L202.4,123.5C201.2,124.9 197.2,129.5 193.0,134.4C192.0,135.5 190.7,137.0 190.1,137.8C189.4,138.6 187.9,140.4 186.6,141.8C185.4,143.2 184.0,144.7 183.6,145.3C183.2,145.8 182.0,147.2 181.0,148.4C180.0,149.6 178.7,151.1 178.3,151.8C175.1,155.8 173.5,157.4 173.2,156.8Z"
      />
    </svg>
  );
}

/** The 3D rocket for the sign-in scene: on the pad on the Ground, burning in flight. */
function Rocket3D({ phase, onReady }: { phase: Phase; onReady: () => void }) {
  const ready = useThreeReady();
  const reduced = useReducedMotion();
  const motion = useRef<RocketMotion>({ flame: 0, shake: 0, spin: 0 });
  // The canvas is bigger than the rocket's box, to leave room for the flame: see .ascent-rocket-3d.
  const placement = useRef<RocketPlacement>({ x: 0.5, y: 0.346, size: 0.385, roll: 0, opacity: 1 });
  motion.current.flame = phase === "ground" ? 0 : phase === "orbit" ? 0.75 : 1;
  motion.current.shake = phase === "atmosphere" ? 1 : 0;
  motion.current.spin = phase === "orbit" ? 0.35 : phase === "atmosphere" ? 0.15 : 0.08;
  if (!ready) return null;
  return (
    <div className="ascent-rocket-3d">
      <RocketCanvas motion={motion} placement={placement} still={reduced} onReady={onReady} />
    </div>
  );
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);
  return reduced;
}

const POSES: { phase: Phase; src: string }[] = [
  { phase: "ground", src: "/brand/mascot/pup-standing.webp" },
  { phase: "atmosphere", src: "/brand/mascot/pup-flying.webp" },
  { phase: "orbit", src: "/brand/mascot/pup-stargazing.webp" },
];

export function AscentScene({ phase, resetting }: { phase: Phase; resetting: boolean }) {
  const [three, setThree] = useState(false);
  return (
    <div
      className="ascent"
      data-phase={phase}
      data-resetting={resetting || undefined}
      data-3d={three || undefined}
      aria-hidden="true"
    >
      <div className="ascent-strip">
        <OrbitBand />
        <AtmosphereBand />
        <GroundBand />
      </div>
      <div className="ascent-crew">
        <div className="ascent-rocket">
          <div className="ascent-exhaust" />
          <Rocket />
          <Rocket3D phase={phase} onReady={() => setThree(true)} />
        </div>
        {POSES.map((pose) => (
          // biome-ignore lint/performance/noImgElement: small static WebP from public/, decoration only
          <img
            key={pose.phase}
            src={pose.src}
            alt=""
            width={240}
            height={240}
            className={`ascent-pup ascent-pup--${pose.phase}`}
            data-on={pose.phase === phase || undefined}
          />
        ))}
      </div>
    </div>
  );
}
