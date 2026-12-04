import { Cloud, Fern, Flowers, Leaf, stars } from "@/components/login/ascent-scene";

/** The landing page's backdrops, one per zone. Decoration only; every colour is a kit variable. */

const fill = (name: string) => ({ fill: `var(--lift-${name})` });

export function GroundHills() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1600 900"
      preserveAspectRatio="xMidYMax slice"
      className="landing-art"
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
      <Leaf x={40} y={900} rotate={-24} size={1.5} colour="moss-green" />
      <Leaf x={120} y={910} rotate={8} size={1.15} colour="stormy-teal" rib="frosted-mint" />
      <Fern x={210} y={905} rotate={18} size={1.1} colour="pistachio" />
      <Leaf x={-10} y={860} rotate={-52} size={1.2} colour="dark-green" rib="pistachio" />
      <Flowers x={300} y={905} size={1.1} />
      <Leaf x={1560} y={910} rotate={22} size={1.6} colour="moss-green" />
      <Fern x={1410} y={905} rotate={-20} size={1.15} colour="pistachio" />
      <Leaf x={1620} y={860} rotate={56} size={1.3} colour="dark-green" rib="pistachio" />
    </svg>
  );
}

export function AtmosphereClouds() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1600 1400"
      preserveAspectRatio="xMidYMid slice"
      className="landing-art"
    >
      <Cloud x={160} y={220} size={1.2} colour="rosy-brown" opacity={0.3} />
      <Cloud x={1380} y={300} size={1} colour="dawn-lavender" opacity={0.3} />
      <Cloud x={980} y={560} size={1.6} colour="sky-blue" opacity={0.25} />
      <Cloud x={300} y={760} size={1.4} colour="iced-denim" opacity={0.35} />
      <Cloud x={1450} y={900} size={1.2} colour="atmospheric-blue" opacity={0.45} />
      <Cloud x={700} y={1150} size={1.8} colour="atmospheric-blue" opacity={0.35} />
      <Cloud x={120} y={1260} size={1.3} colour="iced-denim" opacity={0.3} />
    </svg>
  );
}

const ORBIT_STARS = stars(260, 31, 1400);

export function OrbitSky() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1600 1400"
      preserveAspectRatio="xMidYMid slice"
      className="landing-art"
    >
      <g className="landing-nebula">
        <ellipse cx="380" cy="520" rx="420" ry="200" style={fill("tangerine-tide")} />
        <ellipse cx="1200" cy="980" rx="460" ry="220" style={fill("coral-kiss")} />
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
      <g transform="translate(1420 560)">
        <circle r="80" style={fill("twilight-violet")} />
        <ellipse
          rx="150"
          ry="30"
          transform="rotate(-18)"
          fill="none"
          style={{ stroke: "var(--lift-moonlit-lilac)", strokeWidth: 9, opacity: 0.8 }}
        />
      </g>
      <circle cx="180" cy="1180" r="34" style={fill("tangerine-tide")} />
    </svg>
  );
}

/** Leaving Earth: the planet's curved edge at the top of Orbit, glowing where the air ends. */
export function EarthLimb() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1600 320"
      preserveAspectRatio="none"
      className="landing-limb"
    >
      <defs>
        <linearGradient id="landing-earth" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--lift-deep-azure)" }} />
          <stop offset="1" style={{ stopColor: "var(--lift-prussian-blue)" }} />
        </linearGradient>
      </defs>
      <path d="M0 0H1600V30Q800 470 0 30Z" fill="url(#landing-earth)" />
      <path
        d="M0 30Q800 470 1600 30"
        fill="none"
        style={{ stroke: "var(--lift-electric-cyan)", strokeWidth: 6, opacity: 0.9 }}
      />
      <path
        d="M0 44Q800 492 1600 44"
        fill="none"
        style={{ stroke: "var(--lift-sky-blue)", strokeWidth: 18, opacity: 0.18 }}
      />
    </svg>
  );
}
