"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

/**
 * The 3D rocket, loaded only once the page is idle and only where WebGL works, so it never holds
 * up the first paint. Until then, and on browsers without WebGL, the page shows its 2D rocket.
 */
export const RocketCanvas = dynamic(() => import("./rocket-canvas"), { ssr: false });

export function useThreeReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let gl: RenderingContext | null = null;
    try {
      const canvas = document.createElement("canvas");
      gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    } catch {
      gl = null;
    }
    if (!gl) return;
    const idle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(() => setReady(true), { timeout: 1500 })
        : window.setTimeout(() => setReady(true), 400);
    return () => {
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, []);
  return ready;
}
