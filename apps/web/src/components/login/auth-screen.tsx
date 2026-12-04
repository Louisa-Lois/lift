"use client";

import { EyeIcon, EyeOffIcon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { AscentScene, PHASES, type Phase } from "@/components/login/ascent-scene";
import "@/components/login/login.css";
import { LoginMessage } from "@/components/login-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

type Mode = "signin" | "signup";

const COPY: Record<
  Mode,
  {
    hello: string;
    welcome: string;
    github: string;
    submit: string;
    switchText: string;
    switchLink: string;
    switchHref: string;
  }
> = {
  signin: {
    hello: "Hello there,",
    welcome: "welcome back.",
    github: "Continue with GitHub",
    submit: "Sign in",
    switchText: "New to Lift?",
    switchLink: "Create an account",
    switchHref: "/signup",
  },
  signup: {
    hello: "Ready for",
    welcome: "lift-off?",
    github: "Sign up with GitHub",
    submit: "Create account",
    switchText: "Already have an account?",
    switchLink: "Sign in",
    switchHref: "/login",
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

// One-colour marks, so every colour on the page stays in the brand kit.
function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4" fill="currentColor">
      <path d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1-3.22 0-5.85-2.67-5.85-5.96S8.78 6.26 12 6.26c1.83 0 3.06.78 3.76 1.45l2.57-2.47C16.68 3.7 14.55 2.75 12 2.75 6.89 2.75 2.75 6.89 2.75 12S6.89 21.25 12 21.25c5.34 0 8.88-3.75 8.88-9.04 0-.61-.07-1.07-.15-1.53Z" />
    </svg>
  );
}

function MicrosoftMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4" fill="currentColor">
      <path d="M3 3h8.5v8.5H3zM12.5 3H21v8.5h-8.5zM3 12.5h8.5V21H3zM12.5 12.5H21V21h-8.5z" />
    </svg>
  );
}

function SoonBadge() {
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-[0.65rem] text-muted-foreground uppercase tracking-wide">
      Soon
    </span>
  );
}

function ProviderButton({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      disabled
      aria-describedby="auth-soon"
      className="h-10 min-w-0 flex-1 justify-center gap-1.5 rounded-full px-2 disabled:opacity-70"
    >
      {icon}
      {children}
      <SoonBadge />
    </Button>
  );
}

function EmailForm({ mode }: { mode: Mode }) {
  const id = useId();
  const [showPassword, setShowPassword] = useState(false);
  return (
    <form
      onSubmit={(event) => event.preventDefault()}
      aria-describedby="auth-soon"
      className="flex flex-col gap-3 text-left"
    >
      <fieldset disabled className="flex flex-col gap-3 disabled:opacity-70">
        {mode === "signup" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-name`}>Name</Label>
            <Input id={`${id}-name`} name="name" autoComplete="name" placeholder="Ama Owusu" />
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-email`}>Email</Label>
          <Input
            id={`${id}-email`}
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor={`${id}-password`}>Password</Label>
            {mode === "signin" ? (
              <span className="text-muted-foreground text-xs">Forgot password?</span>
            ) : null}
          </div>
          <div className="relative">
            <Input
              id={`${id}-password`}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              placeholder={mode === "signin" ? "Your password" : "At least 12 characters"}
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground"
            >
              {showPassword ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
            </button>
          </div>
        </div>
        <Button type="submit" size="lg" variant="secondary" className="h-10 gap-2 rounded-full">
          {COPY[mode].submit}
          <SoonBadge />
        </Button>
      </fieldset>
    </form>
  );
}

/** The sign-in and sign-up pages: a card over the lift-off from Ground to Orbit. */
export function AuthScreen({ mode }: { mode: Mode }) {
  const params = useSearchParams();
  const router = useRouter();
  const next = safeNext(params.get("next"));
  const error = params.get("error");
  const { data: me } = useMe();
  const copy = COPY[mode];

  const reducedMotion = usePrefersReducedMotion();
  const [userPaused, setUserPaused] = useState(false);
  const paused = userPaused || reducedMotion;
  const { phase, resetting, goTo } = useAscent(paused);

  // Already signed in: go where you were heading.
  useEffect(() => {
    if (me) router.replace(next ?? "/projects");
  }, [me, next, router]);

  const switchHref = next ? `${copy.switchHref}?next=${encodeURIComponent(next)}` : copy.switchHref;

  return (
    <main className={cn("relative min-h-dvh overflow-x-hidden", `zone-${phase}`)}>
      <AscentScene phase={phase} resetting={resetting} />

      <div className="relative z-10 flex items-start px-4 pt-6 pb-4 md:min-h-dvh md:items-center md:px-[6vw] md:py-10">
        <div
          className="login-blob flex w-full max-w-[46rem] justify-center bg-card px-6 py-12 text-card-foreground shadow-2xl sm:px-16 md:px-24 md:py-20"
          data-phase={phase}
        >
          <div className="flex w-full max-w-[22rem] flex-col gap-3.5 text-center">
            <div className="flex flex-col items-center gap-1.5">
              <h1 aria-label="Lift">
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
              <p className="zone-label font-mono text-muted-foreground text-xs">Ground to Orbit.</p>
            </div>

            <div className="flex flex-col gap-2">
              <p className="zone-display text-3xl leading-tight sm:text-4xl">
                <span className="font-normal">{copy.hello}</span>
                <br />
                <span className="zone-display-strong">{copy.welcome}</span>
              </p>
              <p className="min-h-[2.6em] text-muted-foreground text-sm">{STEPS[phase].line}</p>
            </div>

            {error ? <LoginMessage error={error} login={params.get("login")} /> : null}

            <div className="flex flex-col gap-2.5">
              <Button asChild size="lg" className="h-11 rounded-full px-6 text-base">
                <a href={api.urls.githubSignIn(next)}>
                  <GitHubMark />
                  {copy.github}
                </a>
              </Button>
              <div className="flex gap-2.5">
                <ProviderButton icon={<GoogleMark />}>Google</ProviderButton>
                <ProviderButton icon={<MicrosoftMark />}>Microsoft</ProviderButton>
              </div>
            </div>

            <div className="flex items-center gap-3 text-muted-foreground text-xs">
              <span className="h-px flex-1 bg-border" />
              or with email
              <span className="h-px flex-1 bg-border" />
            </div>

            <EmailForm mode={mode} />

            <p id="auth-soon" className="text-muted-foreground text-xs leading-relaxed">
              Email, Google and Microsoft are coming soon. Lift deploys from your GitHub repos, so
              GitHub is the way in for now.
            </p>

            <p className="text-sm">
              <span className="text-muted-foreground">{copy.switchText}</span>{" "}
              <Link href={switchHref} className="font-medium underline underline-offset-4">
                {copy.switchLink}
              </Link>
            </p>
          </div>
        </div>
      </div>
      <nav
        aria-label="Lift's three zones"
        className="relative z-20 mx-4 mb-[42vh] flex w-fit flex-wrap items-center gap-1 rounded-full bg-card/80 p-1.5 text-card-foreground shadow-lg backdrop-blur md:fixed md:right-[6vw] md:bottom-6 md:mx-0 md:mb-0"
      >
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
    </main>
  );
}
