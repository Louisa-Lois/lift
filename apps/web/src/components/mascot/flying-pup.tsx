import "./mascot.css";

/**
 * The pup holding on to the rocket, drawn as a vector so it can move. `mode="wind"` is the
 * climb through the Atmosphere: the wind streams its ears, tail and legs down and it hangs on,
 * grinning. `mode="float"` is Orbit: no air, so everything drifts gently. The paws (the top of
 * the drawing) are where it grips; place them against the rocket's side. Every colour is a
 * brand-kit variable. Decoration only.
 */
export function FlyingPup({ mode, className }: { mode: "wind" | "float"; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 280"
      className={["flying-pup", className].filter(Boolean).join(" ")}
      data-mode={mode}
    >
      {/* Speed lines, only in the wind */}
      <g className="flying-pup-wind">
        <path d="M18 40V110" />
        <path d="M34 150V230" />
        <path d="M196 70V150" />
        <path d="M184 190V262" />
      </g>

      <g className="flying-pup-body">
        {/* Tail */}
        <path
          className="flying-pup-tail"
          d="M118 196C124 214 112 228 122 246C128 256 120 266 126 274"
          fill="none"
          style={{ stroke: "var(--lift-shadow-grey)", strokeWidth: 11, strokeLinecap: "round" }}
        />
        {/* Back legs */}
        <g className="flying-pup-leg flying-pup-leg--left">
          <path
            d="M88 186C84 204 80 222 76 238"
            style={{ stroke: "var(--lift-shadow-grey)", strokeWidth: 25, strokeLinecap: "round" }}
          />
          <path
            d="M88 186C84 204 80 222 76 238"
            style={{ stroke: "var(--lift-linen-beige)", strokeWidth: 19, strokeLinecap: "round" }}
          />
        </g>
        <g className="flying-pup-leg flying-pup-leg--right">
          <path
            d="M112 188C118 206 124 222 132 236"
            style={{ stroke: "var(--lift-shadow-grey)", strokeWidth: 25, strokeLinecap: "round" }}
          />
          <path
            d="M112 188C118 206 124 222 132 236"
            style={{ stroke: "var(--lift-linen-beige)", strokeWidth: 19, strokeLinecap: "round" }}
          />
        </g>
        {/* Body */}
        <ellipse
          cx="100"
          cy="164"
          rx="32"
          ry="38"
          style={{
            fill: "var(--lift-linen-beige)",
            stroke: "var(--lift-shadow-grey)",
            strokeWidth: 3,
          }}
        />
        <ellipse
          cx="100"
          cy="172"
          rx="18"
          ry="22"
          style={{ fill: "var(--lift-cloud-white)", opacity: 0.7 }}
        />
        {/* Collar */}
        <rect
          x="70"
          y="122"
          width="60"
          height="14"
          rx="7"
          style={{ fill: "var(--lift-shadow-grey)" }}
        />
        <circle
          cx="100"
          cy="132"
          r="7"
          style={{
            fill: "var(--lift-vivid-indigo)",
            stroke: "var(--lift-moonlit-lilac)",
            strokeWidth: 2,
          }}
        />

        {/* The helmet's glass, behind the head */}
        <circle
          cx="100"
          cy="84"
          r="50"
          style={{ fill: "var(--lift-sky-wash)", fillOpacity: 0.3 }}
        />
        {/* Head */}
        <ellipse
          cx="100"
          cy="86"
          rx="30"
          ry="29"
          style={{
            fill: "var(--lift-linen-beige)",
            stroke: "var(--lift-shadow-grey)",
            strokeWidth: 3,
          }}
        />
        {/* Ears */}
        <path
          className="flying-pup-ear flying-pup-ear--left"
          d="M86 60C64 56 52 84 56 114C58 130 72 134 78 120C84 104 90 80 86 60Z"
          style={{ fill: "var(--lift-shadow-grey)" }}
        />
        <path
          className="flying-pup-ear flying-pup-ear--right"
          d="M114 60C136 56 148 84 144 114C142 130 128 134 122 120C116 104 110 80 114 60Z"
          style={{ fill: "var(--lift-shadow-grey)" }}
        />
        <ellipse cx="100" cy="99" rx="14" ry="10" style={{ fill: "var(--lift-cloud-white)" }} />
        {/* Face: squinting with joy, mouth open to the wind */}
        <g
          className="flying-pup-face"
          style={{
            fill: "none",
            stroke: "var(--lift-deep-space)",
            strokeWidth: 3.2,
            strokeLinecap: "round",
          }}
        >
          <path className="flying-pup-eye" d="M83 82Q88 76 93 82" />
          <path className="flying-pup-eye" d="M107 82Q112 76 117 82" />
        </g>
        <ellipse cx="100" cy="93" rx="5" ry="3.6" style={{ fill: "var(--lift-deep-space)" }} />
        <path
          className="flying-pup-mouth"
          d="M92 101Q100 114 108 101Z"
          style={{ fill: "var(--lift-deep-space)" }}
        />
        <path
          className="flying-pup-tongue"
          d="M97 106Q100 118 104 106Z"
          style={{ fill: "var(--lift-coral-kiss)" }}
        />
        <circle cx="80" cy="94" r="4.5" style={{ fill: "var(--lift-rosy-brown)", opacity: 0.6 }} />
        <circle cx="120" cy="94" r="4.5" style={{ fill: "var(--lift-rosy-brown)", opacity: 0.6 }} />

        {/* The helmet, bigger than the pup's head */}
        <circle
          cx="100"
          cy="84"
          r="50"
          fill="none"
          style={{ stroke: "var(--lift-moonlit-lilac)", strokeWidth: 4 }}
        />
        <path
          d="M64 64A42 42 0 0 1 92 38"
          fill="none"
          style={{
            stroke: "var(--lift-cloud-white)",
            strokeWidth: 6,
            strokeLinecap: "round",
            opacity: 0.85,
          }}
        />
        <circle cx="132" cy="58" r="4" style={{ fill: "var(--lift-cloud-white)", opacity: 0.8 }} />
      </g>

      {/* Front legs, gripping: drawn last so the paws sit on top */}
      <g className="flying-pup-arms">
        <path
          d="M66 132C58 100 56 60 62 26"
          style={{
            stroke: "var(--lift-shadow-grey)",
            strokeWidth: 24,
            strokeLinecap: "round",
            fill: "none",
          }}
        />
        <path
          d="M66 132C58 100 56 60 62 26"
          style={{
            stroke: "var(--lift-linen-beige)",
            strokeWidth: 18,
            strokeLinecap: "round",
            fill: "none",
          }}
        />
        <path
          d="M134 132C142 100 150 64 156 30"
          style={{
            stroke: "var(--lift-shadow-grey)",
            strokeWidth: 24,
            strokeLinecap: "round",
            fill: "none",
          }}
        />
        <path
          d="M134 132C142 100 150 64 156 30"
          style={{
            stroke: "var(--lift-linen-beige)",
            strokeWidth: 18,
            strokeLinecap: "round",
            fill: "none",
          }}
        />
        <ellipse
          cx="62"
          cy="22"
          rx="14"
          ry="11"
          style={{
            fill: "var(--lift-linen-beige)",
            stroke: "var(--lift-shadow-grey)",
            strokeWidth: 3,
          }}
        />
        <ellipse
          cx="156"
          cy="26"
          rx="14"
          ry="11"
          style={{
            fill: "var(--lift-linen-beige)",
            stroke: "var(--lift-shadow-grey)",
            strokeWidth: 3,
          }}
        />
        <path
          d="M56 16V24M62 14V23M68 16V24"
          style={{ stroke: "var(--lift-shadow-grey)", strokeWidth: 2, strokeLinecap: "round" }}
        />
        <path
          d="M150 20V28M156 18V27M162 20V28"
          style={{ stroke: "var(--lift-shadow-grey)", strokeWidth: 2, strokeLinecap: "round" }}
        />
      </g>
    </svg>
  );
}
