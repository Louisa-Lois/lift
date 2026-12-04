"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { type RefObject, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  type KitColours,
  RocketLights,
  RocketModel,
  type RocketMotion,
  readKitColours,
} from "./rocket-model";

/**
 * Where the rocket sits on the canvas: `x` and `y` from 0 to 1 across and down the canvas,
 * `size` as a fraction of the canvas height, `roll` in radians (Math.PI flies nose-down),
 * `opacity` from 0 to 1. Mutated by the page (GSAP, CSS phases) and read every frame.
 */
export interface RocketPlacement {
  x: number;
  y: number;
  size: number;
  roll: number;
  opacity: number;
}

/** Called every frame with the rocket's centre in CSS pixels on the canvas, for HTML that rides along. */
export type FollowRocket = (x: number, y: number, size: number) => void;

const MODEL_HEIGHT = 3.9;

function Stage({
  colours,
  motion,
  placement,
  still,
  onFrame,
}: {
  colours: KitColours;
  motion: RefObject<RocketMotion>;
  placement: RefObject<RocketPlacement>;
  still: boolean;
  onFrame?: RefObject<FollowRocket | null>;
}) {
  const group = useRef<THREE.Group>(null);
  const { camera, size } = useThree();
  const materials = useRef<THREE.Material[]>([]);

  useFrame(() => {
    const p = placement.current;
    const g = group.current;
    if (!p || !g) return;
    const cam = camera as THREE.PerspectiveCamera;
    const viewH = 2 * cam.position.z * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const viewW = viewH * (size.width / size.height);
    const target = new THREE.Vector3((p.x - 0.5) * viewW, (0.5 - p.y) * viewH, 0);
    g.position.lerp(target, 0.25);
    const scale = (p.size * viewH) / MODEL_HEIGHT;
    g.scale.setScalar(THREE.MathUtils.lerp(g.scale.x || scale, scale, 0.25));
    g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, p.roll, 0.12);

    if (materials.current.length === 0) {
      g.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m && !materials.current.includes(m)) materials.current.push(m);
      });
    }
    for (const m of materials.current) {
      if (m.userData.baseOpacity === undefined) m.userData.baseOpacity = m.opacity;
      m.transparent = true;
      m.opacity = Math.min(m.userData.baseOpacity as number, 1) * p.opacity;
    }
    g.visible = p.opacity > 0.01;

    onFrame?.current?.(
      (g.position.x / viewW + 0.5) * size.width,
      (0.5 - g.position.y / viewH) * size.height,
      p.size * size.height,
    );
  });

  return (
    <group ref={group}>
      <RocketModel colours={colours} motion={motion} still={still} />
    </group>
  );
}

/** A transparent WebGL canvas with the rocket in it. Fills its parent. */
export default function RocketCanvas({
  motion,
  placement,
  still = false,
  onFrame,
  onReady,
  className,
}: {
  motion: RefObject<RocketMotion>;
  placement: RefObject<RocketPlacement>;
  still?: boolean;
  onFrame?: RefObject<FollowRocket | null>;
  /** The canvas is up: the page can hide its 2D stand-in. */
  onReady?: () => void;
  className?: string;
}) {
  const colours = useMemo(() => readKitColours(), []);
  return (
    <Canvas
      className={className}
      dpr={[1, 1.75]}
      gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}
      camera={{ position: [0, 0, 14], fov: 30 }}
      style={{ pointerEvents: "none" }}
      aria-hidden="true"
      onCreated={() => requestAnimationFrame(() => onReady?.())}
    >
      <RocketLights colours={colours} />
      <Stage
        colours={colours}
        motion={motion}
        placement={placement}
        still={still}
        onFrame={onFrame}
      />
    </Canvas>
  );
}
