import { SESSION_COOKIE } from "@lift/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { cookies } from "next/headers";
import { afterEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/(marketing)/page";
import { Landing } from "@/components/marketing/landing/landing";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));

// jsdom has no matchMedia, which GSAP's ScrollTrigger reads when it loads.
vi.hoisted(() => {
  if (typeof window.matchMedia !== "function") {
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }
});

// The landing page (UI-02): no API calls, every image has alt text, and its buttons lead to sign-in
// or sign-up, or for a signed-in visitor, to the dashboard.

afterEach(() => cleanup());

describe("the landing page", () => {
  it("pitches Lift and sends you to sign in", () => {
    render(<Landing />);
    expect(screen.getByRole("heading", { level: 1, name: "Ground to Orbit." })).toBeTruthy();
    const deploy = screen.getByRole("link", { name: "Deploy from GitHub" });
    expect(deploy.getAttribute("href")).toBe("/login");
    for (const link of screen.getAllByRole("link", { name: /Get started/ })) {
      expect(link.getAttribute("href")).toBe("/signup");
    }
  });

  it("takes a signed-in visitor to the dashboard instead of sign-in and sign-up", () => {
    render(<Landing signedIn />);
    for (const name of ["Sign in", /Get started/, "Create an account"]) {
      expect(screen.queryByRole("link", { name })).toBeNull();
    }
    // The nav's button and the footer's link.
    const dashboard = screen.getAllByRole("link", { name: "Open dashboard" });
    expect(dashboard).toHaveLength(2);
    for (const link of dashboard) expect(link.getAttribute("href")).toBe("/projects");
    // The hero's and the closing call to action start a new project.
    const deploy = screen.getAllByRole("link", { name: "Deploy from GitHub" });
    expect(deploy).toHaveLength(2);
    for (const link of deploy) expect(link.getAttribute("href")).toBe("/new");
  });

  it("tells the story in three zones, then the sections every theme shares", () => {
    render(<Landing />);
    for (const id of ["ground", "atmosphere", "orbit", "how", "works-with", "security"]) {
      expect(document.getElementById(id)).toBeTruthy();
    }
    expect(screen.getByRole("navigation", { name: "Zones" })).toBeTruthy();
  });

  it("names the team and the course in the footer", () => {
    render(<Landing />);
    expect(screen.getByText("Ashesi University · Web Technologies 2026")).toBeTruthy();
    expect(screen.getByText("Louisa-Lois Elikem Adjoka")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Source on GitHub" })).toBeTruthy();
  });

  it("gives every image alt text", () => {
    render(<Landing />);
    // Decorative copies inside aria-hidden layers (the 3D rocket's crew) are skipped by screen readers.
    for (const img of document.querySelectorAll("img")) {
      if (img.closest('[aria-hidden="true"]')) continue;
      expect(img.getAttribute("alt")).toBeTruthy();
    }
  });

  it("makes no API calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<Landing />);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("the home page", () => {
  function withCookies(names: string[]) {
    vi.mocked(cookies).mockResolvedValue({
      has: (name: string) => names.includes(name),
    } as unknown as Awaited<ReturnType<typeof cookies>>);
  }

  it("counts a visitor with a session cookie as signed in", async () => {
    withCookies([SESSION_COOKIE]);
    render(await HomePage());
    expect(screen.getAllByRole("link", { name: "Open dashboard" })).toHaveLength(2);
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("offers sign-in to everyone else", async () => {
    withCookies(["some_other_cookie"]);
    render(await HomePage());
    expect(screen.getAllByRole("link", { name: "Sign in" })).toHaveLength(2);
    expect(screen.queryByRole("link", { name: "Open dashboard" })).toBeNull();
  });
});
