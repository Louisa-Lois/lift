"use client";

import { useFrame } from "@react-three/fiber";
import { type RefObject, useMemo, useRef } from "react";
import * as THREE from "three";

/**
 * Lift's rocket in 3D, modelled from the logo mark: a lathed body that runs Nebula Purple at the
 * nose to Coral Kiss at the base, three swept fins, a porthole, a nozzle, and a flame with an
 * exhaust trail that only burns in flight. Colours come from the brand kit's CSS variables, so
 * nothing here is hard-coded. Nose up, centred on the origin, about 4 units tall.
 */

export interface RocketMotion {
  /** 0 on the pad, 1 at full burn. */
  flame: number;
  /** Extra shake, 0 to 1: the wind in the Atmosphere. */
  shake: number;
  /** Slow roll around its own axis, in radians a second. */
  spin: number;
}

export type KitColours = Record<string, THREE.Color>;

const KIT = [
  "nebula-purple",
  "coral-kiss",
  "deep-violet",
  "shadow-grey",
  "frost",
  "sky-wash",
  "tangerine-tide",
  "sunlit-amber",
  "starlight-gold",
  "cloud-white",
  "moonlit-lilac",
] as const;

/** Reads the kit colours from theme.css once, in the browser. */
export function readKitColours(): KitColours {
  const style = getComputedStyle(document.documentElement);
  const colours: KitColours = {};
  for (const name of KIT) {
    const value = style.getPropertyValue(`--lift-${name}`).trim();
    // An unset variable reads as empty; a mid grey stands in so the model still draws.
    colours[name] = value ? new THREE.Color(value) : new THREE.Color(0.5, 0.5, 0.5);
  }
  return colours;
}

function bodyGeometry(top: THREE.Color, bottom: THREE.Color) {
  const profile = [
    [0, 2.2],
    [0.16, 2.02],
    [0.36, 1.7],
    [0.52, 1.3],
    [0.62, 0.85],
    [0.66, 0.35],
    [0.66, -0.9],
    [0.6, -1.35],
    [0.48, -1.55],
    [0, -1.56],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const geometry = new THREE.LatheGeometry(profile, 72);
  const position = geometry.getAttribute("position");
  const colours = new Float32Array(position.count * 3);
  const colour = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const t = THREE.MathUtils.clamp((2.2 - position.getY(i)) / 3.76, 0, 1);
    colour.copy(top).lerp(bottom, t);
    colours.set([colour.r, colour.g, colour.b], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function finGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.1);
  shape.bezierCurveTo(0.35, -0.2, 0.7, -0.55, 0.78, -1.15);
  shape.lineTo(0.8, -1.72);
  shape.quadraticCurveTo(0.45, -1.45, 0, -1.3);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geometry.translate(0, 0, -0.035);
  return geometry;
}

function flameGeometry(length: number, width: number) {
  const points: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    // A teardrop: widest just below the nozzle, tapering to a point.
    const r = width * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (1 - t) ** 0.6;
    points.push(new THREE.Vector2(Math.max(r, 0.0001), -t * length));
  }
  return new THREE.LatheGeometry(points, 40);
}

const EXHAUST = 140;

export function RocketModel({
  colours,
  motion,
  still = false,
  groupRef,
}: {
  colours: KitColours;
  motion: RefObject<RocketMotion>;
  /** Reduced motion: no flicker, shake or roll. */
  still?: boolean;
  groupRef?: RefObject<THREE.Group | null>;
}) {
  const inner = useRef<THREE.Group>(null);
  const flameOuter = useRef<THREE.Mesh>(null);
  const flameInner = useRef<THREE.Mesh>(null);
  const light = useRef<THREE.PointLight>(null);
  const exhaust = useRef<THREE.Points>(null);
  const burn = useRef(0);

  const geometries = useMemo(
    () => ({
      body: bodyGeometry(
        colours["nebula-purple"] as THREE.Color,
        colours["coral-kiss"] as THREE.Color,
      ),
      fin: finGeometry(),
      flameOuter: flameGeometry(1.9, 0.42),
      flameInner: flameGeometry(1.1, 0.22),
    }),
    [colours],
  );

  const exhaustData = useMemo(() => {
    const positions = new Float32Array(EXHAUST * 3);
    const life = new Float32Array(EXHAUST);
    for (let i = 0; i < EXHAUST; i++) life[i] = Math.random();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return { geometry, positions, life };
  }, []);

  useFrame((state, delta) => {
    const m = motion.current;
    if (!m) return;
    const dt = Math.min(delta, 0.05);
    burn.current = THREE.MathUtils.damp(burn.current, m.flame, 4, dt);
    const b = burn.current;
    const t = state.clock.elapsedTime;

    if (inner.current) {
      const shake = still ? 0 : m.shake * 0.04;
      inner.current.position.x = Math.sin(t * 37) * shake;
      inner.current.rotation.z = Math.sin(t * 23) * shake * 0.6;
      if (!still) inner.current.rotation.y += m.spin * dt;
    }
    const flicker = still ? 1 : 1 + Math.sin(t * 41) * 0.06 + Math.sin(t * 67) * 0.04;
    for (const mesh of [flameOuter.current, flameInner.current]) {
      if (!mesh) continue;
      mesh.visible = b > 0.02;
      mesh.scale.set(0.6 + b * 0.4, Math.max(0.001, b * flicker), 0.6 + b * 0.4);
    }
    if (light.current) light.current.intensity = b * 14 * flicker;

    const points = exhaust.current;
    if (points) {
      points.visible = b > 0.05 && !still;
      const { positions, life } = exhaustData;
      for (let i = 0; i < EXHAUST; i++) {
        life[i] = (life[i] as number) + dt * (0.9 + (i % 7) * 0.06);
        if ((life[i] as number) > 1) life[i] = (life[i] as number) - 1;
        const l = life[i] as number;
        const spread = 0.12 + l * 0.55;
        const angle = i * 2.399;
        positions[i * 3] = Math.cos(angle) * spread * ((i % 5) / 5);
        positions[i * 3 + 1] = -1.85 - l * 2.6 * b;
        positions[i * 3 + 2] = Math.sin(angle) * spread * ((i % 5) / 5);
      }
      (points.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    }
  });

  const amber = colours["sunlit-amber"] as THREE.Color;
  const tangerine = colours["tangerine-tide"] as THREE.Color;

  return (
    <group ref={groupRef}>
      <group ref={inner}>
        <mesh geometry={geometries.body} castShadow>
          <meshStandardMaterial vertexColors roughness={0.32} metalness={0.18} />
        </mesh>

        {/* Porthole: a ring and a glass disc */}
        <group position={[0, 0.55, 0.655]}>
          <mesh>
            <torusGeometry args={[0.2, 0.045, 16, 48]} />
            <meshStandardMaterial color={colours.frost} roughness={0.25} metalness={0.6} />
          </mesh>
          <mesh position={[0, 0, -0.01]}>
            <circleGeometry args={[0.19, 40]} />
            <meshStandardMaterial
              color={colours["sky-wash"]}
              emissive={colours["moonlit-lilac"]}
              emissiveIntensity={0.25}
              roughness={0.05}
              metalness={0.3}
            />
          </mesh>
        </group>

        {/* Three swept fins */}
        {[0, 1, 2].map((i) => (
          <group key={i} rotation={[0, (i * Math.PI * 2) / 3 + Math.PI / 6, 0]}>
            <mesh geometry={geometries.fin} position={[0.5, -0.05, 0]}>
              <meshStandardMaterial
                color={colours["deep-violet"]}
                roughness={0.4}
                metalness={0.15}
              />
            </mesh>
          </group>
        ))}

        {/* Nozzle */}
        <mesh position={[0, -1.68, 0]}>
          <cylinderGeometry args={[0.3, 0.42, 0.26, 40, 1, true]} />
          <meshStandardMaterial
            color={colours["shadow-grey"]}
            roughness={0.35}
            metalness={0.7}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Flame and exhaust */}
        <group position={[0, -1.8, 0]}>
          <mesh ref={flameOuter} geometry={geometries.flameOuter}>
            <meshBasicMaterial
              color={tangerine}
              transparent
              opacity={0.85}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
          <mesh ref={flameInner} geometry={geometries.flameInner}>
            <meshBasicMaterial
              color={amber}
              transparent
              opacity={0.95}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
          <pointLight ref={light} color={tangerine} distance={6} decay={2} intensity={0} />
        </group>
        <points ref={exhaust} geometry={exhaustData.geometry}>
          <pointsMaterial
            color={amber}
            size={0.09}
            sizeAttenuation
            transparent
            opacity={0.55}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </points>
      </group>
    </group>
  );
}

/** Soft studio light that suits both light and dark pages. */
export function RocketLights({ colours }: { colours: KitColours }) {
  return (
    <>
      <ambientLight intensity={0.75} color={colours.frost} />
      <directionalLight position={[-4, 6, 6]} intensity={2.2} color={colours["cloud-white"]} />
      <directionalLight position={[5, -2, -4]} intensity={1.4} color={colours["coral-kiss"]} />
      <directionalLight position={[3, 3, 5]} intensity={0.6} color={colours["moonlit-lilac"]} />
    </>
  );
}
