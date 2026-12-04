"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AscentScene, PHASES, type Phase } from "@/components/login/ascent-scene";
import "@/components/login/login.css";
import { LoginMessage } from "@/components/login-message";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { safeNext } from "@/lib/auth";
import { useMe } from "@/lib/hooks/use-me";
import { cn } from "@/lib/utils";

const STEP_MS = 7000;

const STEPS: Record<Phase, { label: string; line: string }> = {
  ground: { label: "Ground", line: "On the Ground, your team edits the code together, live." },
  atmosphere: {
    label: "Atmosphere",
    line: "In the Atmosphere, the AI plans your deploy and fixes failed builds.",
  },
  orbit: {
    label: "Orbit",
    line: "In Orbit, your app is live at its own address, with logs and rollback.",
  },
};

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(query.matches);
    const onChange = () => setReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

/** Climbs Ground → Atmosphere → Orbit, then fades back down to the Ground and starts again. */
function useAscent(paused: boolean) {
  const [phase, setPhase] = useState<Phase>("ground");
  const [resetting, setResetting] = useState(false);
  const phaseRef = useRef<Phase>("ground");
  const timers = useRef<number[]>([]);

  const goTo = useCallback((target: Phase) => {
    for (const t of timers.current) window.clearTimeout(t);
    timers.current = [];
    const current = phaseRef.current;
    phaseRef.current = target;
    if (PHASES.indexOf(target) >= PHASES.indexOf(current)) {
      setPhase(target);
      return;
    }
    // Going back down: fade out, jump, fade in, rather than falling through the sky.
    setResetting(true);
    timers.current.push(
      window.setTimeout(() => setPhase(target), 700),
      window.setTimeout(() => setResetting(false), 760),
    );
  }, []);

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      const index = PHASES.indexOf(phaseRef.current);
      goTo(PHASES[(index + 1) % PHASES.length] ?? "ground");
    }, STEP_MS);
    return () => window.clearInterval(id);
  }, [paused, goTo]);

  useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t);
    },
    [],
  );

  return { phase, resetting, goTo };
}

function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-5" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

export function LoginScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const next = safeNext(params.get("next"));
  const error = params.get("error");
  const { data: me } = useMe();

  const reducedMotion = usePrefersReducedMotion();
  const [userPaused, setUserPaused] = useState(false);
  const paused = userPaused || reducedMotion;
  const { phase, resetting, goTo } = useAscent(paused);

  // Already signed in: go where you were heading.
  useEffect(() => {
    if (me) router.replace(next ?? "/projects");
  }, [me, next, router]);

  return (
    <main className={cn("relative min-h-dvh overflow-hidden", `zone-${phase}`)}>
      <AscentScene phase={phase} resetting={resetting} />

      <div className="relative z-10 flex min-h-dvh items-start px-4 py-6 md:items-center md:px-[6vw] md:py-10">
        <div
          className="login-blob flex w-full max-w-[38rem] flex-col gap-7 bg-card px-8 py-10 text-card-foreground shadow-2xl sm:px-12 md:px-20 md:py-24"
          data-phase={phase}
        >
          <div className="flex flex-col gap-2">
            <h1 className="self-start" aria-label="Lift">
              {/* biome-ignore lint/performance/noImgElement: static SVGs from public/brand */}
              <img
                src="/brand/lift-wordmark-dark.svg"
                alt=""
                width={101}
                height={40}
                className="hidden h-9 w-auto dark:block"
              />
              {/* biome-ignore lint/performance/noImgElement: static SVGs from public/brand */}
              <img
                src="/brand/lift-wordmark-light.svg"
                alt=""
                width={101}
                height={40}
                className="block h-9 w-auto dark:hidden"
              />
            </h1>
            <p className="font-mono text-muted-foreground text-xs">Ground to Orbit.</p>
          </div>

          <p
            className="text-3xl leading-tight sm:text-4xl"
            style={{ fontFamily: "var(--zone-display-font)" }}
          >
            <span className="font-normal">Hello there,</span>
            <br />
            <span className="font-bold">welcome aboard.</span>
          </p>

          <p className="min-h-[3em] max-w-sm text-muted-foreground">{STEPS[phase].line}</p>

          {error ? <LoginMessage error={error} login={params.get("login")} /> : null}

          <Button asChild size="lg" className="h-12 self-start rounded-full px-6 text-base">
            <a href={api.urls.githubSignIn(next)}>
              <GitHubMark />
              Continue with GitHub
            </a>
          </Button>

          <nav aria-label="Lift's three zones" className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUserPaused((p) => !p)}
              aria-label={paused ? "Play the lift-off" : "Pause the lift-off"}
              disabled={reducedMotion}
              className="grid size-8 place-items-center rounded-full border border-border text-muted-foreground text-xs hover:text-foreground disabled:opacity-50"
            >
              {paused ? "▶" : "❚❚"}
            </button>
            {PHASES.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={p === phase}
                onClick={() => {
                  setUserPaused(true);
                  goTo(p);
                }}
                className={cn(
                  "rounded-full px-3 py-1.5 font-medium text-xs transition-colors",
                  p === phase
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {STEPS[p].label}
              </button>
            ))}
          </nav>
        </div>
      </div>
    </main>
  );
}
