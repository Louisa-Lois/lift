import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AiMark } from "@/components/atmosphere/ai-mark";
import {
  AiBadge,
  ConfidenceMeter,
  JourneySteps,
  ThinkingPup,
} from "@/components/atmosphere/ai-pieces";

// The Atmosphere's shared pieces (UI-03): what Lift's AI looks like wherever it appears.

afterEach(() => cleanup());

describe("the Atmosphere's pieces", () => {
  it("says the confidence in words, and fills one bar per level", () => {
    const { container } = render(<ConfidenceMeter confidence="medium" showMeaning />);
    expect(screen.getByText("Medium confidence")).toBeTruthy();
    expect(screen.getByText(/best guess/)).toBeTruthy();
    expect(container.querySelectorAll(".confidence-bars [data-on]")).toHaveLength(2);
  });

  it("marks the current step of the journey", () => {
    render(<JourneySteps current={2} />);
    const current = screen.getByRole("listitem", { current: "step" });
    expect(current.textContent).toContain("You review");
  });

  it("lists what Lift looks at while it thinks, still, never as if it were progress", () => {
    render(
      <ThinkingPup title="Lift is reading next-hello" checks={["package.json", "The README"]} />,
    );
    expect(screen.getByRole("status").textContent).toContain("Lift is reading next-hello");
    const checks = screen.getByRole("list", { name: "Lift looks at:" });
    expect(checks.querySelectorAll("li")).toHaveLength(2);
    expect(checks.querySelectorAll("[data-current]")).toHaveLength(0);
  });

  it("names the AI mark only when asked, and badges what Lift made", () => {
    const { container } = render(
      <>
        <AiMark />
        <AiMark label="Lift's AI" />
        <AiBadge />
      </>,
    );
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.getByRole("img", { name: "Lift's AI" })).toBeTruthy();
    expect(screen.getByText("By Lift")).toBeTruthy();
    expect(container.querySelectorAll("svg")).toHaveLength(3);
  });
});
