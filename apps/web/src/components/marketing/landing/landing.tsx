"use client";

import {
  BotIcon,
  BoxesIcon,
  DatabaseIcon,
  GitBranchIcon,
  GlobeIcon,
  HistoryIcon,
  KeyRoundIcon,
  MessageSquareIcon,
  MousePointer2Icon,
  ScrollTextIcon,
  ShieldCheckIcon,
  TerminalIcon,
  UsersIcon,
  WandSparklesIcon,
} from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { type Phase, Rocket } from "@/components/login/ascent-scene";
import "@/components/login/login.css";
import { FlyingPup } from "@/components/mascot/flying-pup";
import { SOURCE_URL } from "@/lib/links";
import { cn } from "@/lib/utils";
import { AtmosphereClouds, EarthLimb, GroundHills, OrbitSky } from "./landing-art";
import "./landing.css";
import { DiagnosisMock, EditorMock, LogsMock } from "./product-mocks";

type Zone = Phase | "general";

const ZONES: { id: Phase; label: string }[] = [
  { id: "ground", label: "Ground" },
  { id: "atmosphere", label: "Atmosphere" },
  { id: "orbit", label: "Orbit" },
];

const TEAM = [
  "Abdul Hakim Aremeyaw",
  "David Adom Buah",
  "Esbert Efua Tawiah Borden",
  "Lyse Claudia Irera",
  "Louisa-Lois Elikem Adjoka",
];

/** Which part of the story is in the middle of the screen. */
function useZoneInView() {
  const [zone, setZone] = useState<Zone>("ground");
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const sections = document.querySelectorAll<HTMLElement>("[data-zone]");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setZone(entry.target.getAttribute("data-zone") as Zone);
        }
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  }, []);
  return zone;
}

function Wordmark() {
  return (
    <>
      {/* biome-ignore lint/performance/noImgElement: static SVGs from public/brand */}
      <img
        src="/brand/lift-wordmark-dark.svg"
        alt="Lift"
        width={101}
        height={40}
        className="hidden h-8 w-auto dark:block"
      />
      {/* biome-ignore lint/performance/noImgElement: static SVGs from public/brand */}
      <img
        src="/brand/lift-wordmark-light.svg"
        alt="Lift"
        width={101}
        height={40}
        className="block h-8 w-auto dark:hidden"
      />
    </>
  );
}

function Nav({ zone }: { zone: Zone }) {
  return (
    <header
      className={cn(
        "sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md transition-colors duration-700",
        zone !== "general" && `zone-${zone}`,
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 md:gap-8 md:px-8">
        <Link href="/" aria-label="Lift home" className="shrink-0">
          <Wordmark />
        </Link>
        <nav aria-label="Zones" className="hidden gap-1 rounded-full bg-muted p-1 md:flex">
          {ZONES.map((z) => (
            <a
              key={z.id}
              href={`#${z.id}`}
              aria-current={zone === z.id ? "location" : undefined}
              className={cn(
                "rounded-full px-4 py-1.5 font-medium text-sm transition-colors",
                zone === z.id
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {z.label}
            </a>
          ))}
        </nav>
        <div className="hidden gap-5 text-muted-foreground text-sm lg:flex">
          <a href="#how" className="hover:text-foreground">
            How it works
          </a>
          <a href="#works-with" className="hover:text-foreground">
            Works with
          </a>
          <a href="#security" className="hover:text-foreground">
            Security
          </a>
        </div>
        <div className="ml-auto flex items-center gap-2 md:gap-4">
          <Link href="/login" className="font-medium text-sm hover:underline">
            Sign in
          </Link>
          <Link
            href="/signup"
            className="rounded-full bg-primary px-4 py-2 font-medium text-primary-foreground text-sm transition-colors hover:bg-primary/85"
          >
            Get started
          </Link>
        </div>
      </div>
    </header>
  );
}

function Feature({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border bg-card/90 p-5 text-card-foreground backdrop-blur">
      <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground [&_svg]:size-4.5">
        {icon}
      </span>
      <h3 className="font-heading font-semibold">{title}</h3>
      <p className="text-muted-foreground text-sm leading-relaxed">{children}</p>
    </div>
  );
}

function ZoneHeading({
  kicker,
  title,
  children,
}: {
  kicker: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex max-w-xl flex-col gap-3">
      <p className="font-mono text-primary text-xs">{kicker}</p>
      <h2
        className="text-4xl leading-tight md:text-5xl"
        style={{ fontFamily: "var(--zone-display-font)", fontWeight: "var(--heading-weight)" }}
      >
        {title}
      </h2>
      <p className="text-lg text-muted-foreground leading-relaxed">{children}</p>
    </div>
  );
}

/** Lift-off: true once the hero's launch pad has started to scroll away. */
function useLaunched() {
  const [launched, setLaunched] = useState(false);
  useEffect(() => {
    const onScroll = () => setLaunched(window.scrollY > window.innerHeight * 0.2);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return launched;
}

/** The rocket rides down the right of the story while the world scrolls past it. */
function RocketRail({ zone, launched }: { zone: Zone; launched: boolean }) {
  const flying = launched && zone !== "general";
  return (
    <div aria-hidden="true" className="landing-rail">
      <div
        className="landing-stage ascent"
        data-phase={flying ? (zone === "orbit" ? "orbit" : "atmosphere") : "ground"}
      >
        <div className="ascent-crew">
          <div className="ascent-rocket">
            <div className="ascent-exhaust" />
            <Rocket />
            <div className="ascent-rider" data-on={flying || undefined}>
              <FlyingPup mode={zone === "orbit" ? "float" : "wind"} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Landing() {
  const zone = useZoneInView();
  const launched = useLaunched();

  return (
    <div
      className="landing min-h-dvh bg-background text-foreground"
      data-launched={launched || undefined}
    >
      <Nav zone={zone} />

      <main>
        <div className="landing-story relative">
          <RocketRail zone={zone} launched={launched} />

          {/* ── Ground: the hero and the editor ─────────────────────────────── */}
          <section
            id="ground"
            data-zone="ground"
            className="zone-ground landing-band landing-band--ground"
          >
            <div className="landing-hero">
              <GroundHills />
              <div className="landing-pad" aria-hidden="true">
                <span className="ascent-pad-top" />
                <span className="ascent-pad-tower" />
              </div>
              <div className="landing-hero-rocket" aria-hidden="true">
                <Rocket />
              </div>
              {/* biome-ignore lint/performance/noImgElement: small static WebP from public/brand */}
              <img
                src="/brand/mascot/pup-standing.webp"
                alt="Lift's mascot, a pup in an astronaut helmet, waiting by the rocket"
                width={240}
                height={248}
                className="landing-hero-pup"
              />
              <div className="landing-content relative z-10 flex flex-col gap-6 pt-16 md:pt-28">
                <p className="font-mono text-sm">Paste a repo. Lift does the rest.</p>
                <h1
                  className="max-w-2xl text-5xl leading-[1.02] sm:text-6xl md:text-7xl"
                  style={{ fontFamily: "var(--font-expressive)", fontWeight: 800 }}
                >
                  Ground to Orbit.
                </h1>
                <p className="max-w-xl text-lg leading-relaxed md:text-xl">
                  Connect a GitHub repo. The AI plans the deployment, and your app is live at its
                  own HTTPS address, with live logs, a database in one click, and a team that can
                  edit it together.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Link
                    href="/login"
                    className="rounded-full bg-primary px-6 py-3 font-medium text-primary-foreground transition-colors hover:bg-primary/85"
                  >
                    Deploy from GitHub
                  </Link>
                  <a
                    href="#how"
                    className="rounded-full border border-foreground/30 bg-background/30 px-6 py-3 font-medium backdrop-blur hover:bg-background/50"
                  >
                    How it works
                  </a>
                </div>
              </div>
            </div>

            <div className="landing-content flex flex-col gap-10 py-24">
              <ZoneHeading kicker="On the Ground · the live editor" title="Build it together.">
                Open your service's code in the browser and edit with your team in real time. When
                it's right, one button commits to GitHub and deploys it.
              </ZoneHeading>
              <EditorMock />
              <div className="grid gap-4 sm:grid-cols-2">
                <Feature icon={<UsersIcon />} title="Edit together">
                  Several people in one file, each with their own named cursor.
                </Feature>
                <Feature icon={<MousePointer2Icon />} title="See who's where">
                  Avatars and cursors in each person's colour, live.
                </Feature>
                <Feature icon={<GitBranchIcon />} title="Commit & deploy">
                  Your changes go to GitHub and straight into a new deployment.
                </Feature>
                <Feature icon={<TerminalIcon />} title="Or from your terminal">
                  <code className="font-mono">lift up</code> deploys from the folder you're in.
                </Feature>
              </div>
            </div>
          </section>

          {/* ── Atmosphere: the AI ───────────────────────────────────────────── */}
          <section
            id="atmosphere"
            data-zone="atmosphere"
            className="zone-atmosphere landing-band landing-band--atmosphere"
          >
            <AtmosphereClouds />
            <div className="landing-content relative flex flex-col gap-10 py-28">
              <div aria-hidden="true" className="landing-phone-flyer md:hidden">
                <FlyingPup mode="wind" />
              </div>
              <ZoneHeading kicker="In the Atmosphere · the AI" title="An AI that flies with you.">
                It reads your repo and plans the deployment, fixes builds that fail, and answers
                questions in plain words. It always asks before it changes anything.
              </ZoneHeading>
              <DiagnosisMock />
              <div className="grid gap-4 sm:grid-cols-2">
                <Feature icon={<WandSparklesIcon />} title="Plans the deploy">
                  Services, ports, databases and variables, worked out from your code.
                </Feature>
                <Feature icon={<BotIcon />} title="Fixes failed builds">
                  It reads the log, finds the cause and proposes a fix, up to three tries.
                </Feature>
                <Feature icon={<MessageSquareIcon />} title="Answers questions">
                  "Why did my last deploy fail?" gets an answer with the evidence.
                </Feature>
                <Feature icon={<ShieldCheckIcon />} title="Asks first">
                  Every change waits for your Approve.
                </Feature>
              </div>
            </div>
          </section>

          {/* ── Orbit: live ──────────────────────────────────────────────────── */}
          <section
            id="orbit"
            data-zone="orbit"
            className="zone-orbit landing-band landing-band--orbit"
          >
            <OrbitSky />
            <EarthLimb />
            <div className="landing-content relative flex flex-col gap-10 pt-48 pb-28">
              <div
                aria-hidden="true"
                className="landing-phone-flyer landing-phone-flyer--orbit md:hidden"
              >
                <FlyingPup mode="float" />
              </div>
              <ZoneHeading kicker="In Orbit · live" title="Live, and in orbit.">
                Your app at its own HTTPS address, with logs as they happen, one-click rollback, and
                a database when you need one.
              </ZoneHeading>
              <LogsMock />
              <div className="grid gap-4 sm:grid-cols-2">
                <Feature icon={<GlobeIcon />} title="Its own address">
                  HTTPS from the moment it's live.
                </Feature>
                <Feature icon={<ScrollTextIcon />} title="Live logs">
                  Build and runtime logs, streamed and searchable.
                </Feature>
                <Feature icon={<HistoryIcon />} title="One-click rollback">
                  Plus redeploy, cancel and restart.
                </Feature>
                <Feature icon={<DatabaseIcon />} title="Postgres or Redis">
                  One click, and DATABASE_URL is set for you.
                </Feature>
              </div>
            </div>
          </section>
        </div>

        {/* ── The same in every theme from here down ────────────────────────── */}
        <div data-zone="general">
          <section id="how" className="landing-content flex flex-col gap-10 py-24">
            <ZoneHeading kicker="How it works" title="Three steps to live.">
              From a repo to a running app, without writing a single config file.
            </ZoneHeading>
            <ol className="grid gap-4 md:grid-cols-3">
              {[
                ["Paste a repo", "Pick one of your GitHub repos, or paste its URL."],
                [
                  "The AI plans it",
                  "It reads the code and proposes services, ports, databases and variables. You review and approve.",
                ],
                [
                  "It's live",
                  "Lift builds it and runs it at its own HTTPS address, with live logs.",
                ],
              ].map(([title, body], i) => (
                <li
                  key={title}
                  className="flex flex-col gap-3 rounded-2xl border bg-card p-6 text-card-foreground"
                >
                  <span className="grid size-10 place-items-center rounded-full bg-primary font-heading font-semibold text-primary-foreground">
                    {i + 1}
                  </span>
                  <h3 className="font-heading font-semibold text-lg">{title}</h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{body}</p>
                </li>
              ))}
            </ol>
          </section>

          <section id="works-with" className="landing-content flex flex-col gap-10 border-t py-24">
            <ZoneHeading kicker="Works with" title="What you already use.">
              Lift fits around your tools, not the other way round.
            </ZoneHeading>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Feature icon={<GitBranchIcon />} title="GitHub">
                Pick a repo or paste its URL. Every push can deploy.
              </Feature>
              <div className="flex flex-col gap-2 rounded-2xl border bg-card p-5 font-mono text-card-foreground text-sm leading-7">
                <span className="text-muted-foreground">$ lift link</span>
                <span className="text-muted-foreground">$ lift up</span>
                <span className="text-(--status-active)">✓ live</span>
                <span className="mt-auto font-sans text-muted-foreground text-xs">
                  The lift CLI
                </span>
              </div>
              <Feature icon={<BotIcon />} title="Coding agents">
                Claude Code, Cursor and others can deploy through Lift's MCP server.
              </Feature>
              <Feature icon={<BoxesIcon />} title="Your stack">
                Next.js, Express, FastAPI, Django, Go, static sites, or any Dockerfile.
              </Feature>
            </div>
          </section>

          <section id="security" className="landing-content flex flex-col gap-10 border-t py-24">
            <ZoneHeading kicker="Security" title="Secure by design.">
              The AI can do a lot, so it's built to stay in its lane.
            </ZoneHeading>
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              {[
                [
                  <ShieldCheckIcon key="i" />,
                  "The AI asks first",
                  "Every change it wants to make waits for your approval.",
                ],
                [
                  <BotIcon key="i" />,
                  "It can't be talked round",
                  "Instructions hidden in a repo or a log are treated as data, never obeyed.",
                ],
                [
                  <KeyRoundIcon key="i" />,
                  "Secrets stay secret",
                  "Never logged, and masked until you choose to reveal them.",
                ],
                [
                  <UsersIcon key="i" />,
                  "Roles per project",
                  "Owners, editors and viewers. Viewers can't change anything.",
                ],
              ].map(([icon, title, body]) => (
                <div
                  key={title as string}
                  className="flex flex-col gap-2 border-primary border-t-2 pt-4"
                >
                  <span className="text-primary [&_svg]:size-5">{icon}</span>
                  <h3 className="font-heading font-semibold">{title}</h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{body}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="landing-cta">
            <div className="landing-content flex flex-col items-start gap-6 py-20 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-col gap-3">
                <h2
                  className="text-4xl md:text-5xl"
                  style={{ fontFamily: "var(--font-expressive)", fontWeight: 800 }}
                >
                  Ready for lift-off?
                </h2>
                <p className="text-lg opacity-90">Paste a repo. Lift does the rest.</p>
                <Link
                  href="/signup"
                  className="mt-2 self-start rounded-full bg-(--lift-cloud-white) px-6 py-3 font-medium text-(--lift-deep-space) transition-opacity hover:opacity-90"
                >
                  Get started with GitHub
                </Link>
              </div>
              {/* biome-ignore lint/performance/noImgElement: small static WebP from public/brand */}
              <img
                src="/brand/mascot/pup-success.webp"
                alt="The pup leaping with joy, a green tick beside it"
                width={220}
                height={196}
                className="w-40 md:w-56"
              />
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t bg-card text-card-foreground">
        <div className="landing-content flex flex-col gap-8 py-12 md:flex-row md:justify-between">
          <div className="flex flex-col items-start gap-3">
            <Wordmark />
            <p className="font-mono text-muted-foreground text-xs">Ground to Orbit.</p>
            <p className="text-sm">Ashesi University · Web Technologies 2026</p>
          </div>
          <div className="flex flex-col gap-2">
            <p className="font-medium text-sm">Built by Group 10</p>
            <ul className="flex flex-col gap-1 text-muted-foreground text-sm">
              {TEAM.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-2 text-sm">
            <a
              href={SOURCE_URL}
              className="underline underline-offset-4"
              target="_blank"
              rel="noreferrer"
            >
              Source on GitHub
            </a>
            <Link href="/login" className="underline underline-offset-4">
              Sign in
            </Link>
            <Link href="/signup" className="underline underline-offset-4">
              Create an account
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
