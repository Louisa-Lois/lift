import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Landing } from "@/components/marketing/landing/landing";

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

// The landing page (UI-02): no API calls, every button leads to sign-in or sign-up, and every
// image has alt text.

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
