import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LaunchSteps, LiveDot, MissionStat } from "@/components/orbit/orbit-pieces";
import { Timeline } from "@/components/timeline";

// Orbit's pieces (UI-03): the launch steps, the live pulse, mission stats and the timeline.

afterEach(() => cleanup());

const step = (name: string) =>
  screen.getByText(name, { selector: ".zone-label" }).closest("li") as HTMLElement;

describe("Orbit's pieces", () => {
  it("marks the step a deployment is on, and the ones before it as done", () => {
    render(<LaunchSteps status="deploying" reached={["queued", "building", "deploying"]} />);
    expect(step("Queued").dataset.state).toBe("done");
    expect(step("Building").dataset.state).toBe("done");
    expect(step("Deploying").getAttribute("aria-current")).toBe("step");
    expect(step("Live").dataset.state).toBe("next");
  });

  it("stops a failure on the step it happened in, and says so", () => {
    render(<LaunchSteps status="failed" reached={["queued", "building", "failed"]} />);
    expect(step("Building").dataset.state).toBe("failed");
    expect(step("Building").textContent).toContain("(failed here)");
    expect(step("Deploying").dataset.state).toBe("next");
  });

  it("marks steps a rollback never went through as skipped, not done", () => {
    render(<LaunchSteps status="active" reached={["deploying", "active"]} />);
    expect(step("Queued").dataset.state).toBe("skipped");
    expect(step("Building").dataset.state).toBe("skipped");
    expect(step("Building").textContent).toContain("(skipped)");
    expect(step("Deploying").dataset.state).toBe("done");
    expect(step("Live").dataset.state).toBe("done");
  });

  it("shows every step done once it's live", () => {
    render(<LaunchSteps status="active" />);
    for (const name of ["Queued", "Building", "Deploying", "Live"]) {
      expect(step(name).dataset.state).toBe("done");
    }
  });

  it("says LIVE in words and gives each stat a label", () => {
    render(
      <>
        <LiveDot label="2 of 2 live" />
        <dl>
          <MissionStat label="Services">2</MissionStat>
        </dl>
      </>,
    );
    expect(screen.getByText("2 of 2 live")).toBeTruthy();
    expect(screen.getByRole("term").textContent).toBe("Services");
    expect(screen.getByRole("definition").textContent).toBe("2");
  });

  it("shows how long each step of the timeline took", () => {
    render(
      <Timeline
        steps={[
          {
            id: "dpe_aaaaaaaaaaaaaaaaaaaaaaaa",
            status: "queued",
            message: null,
            at: "2026-12-01T10:00:00.000Z",
          },
          {
            id: "dpe_bbbbbbbbbbbbbbbbbbbbbbbb",
            status: "building",
            message: null,
            at: "2026-12-01T10:00:05.000Z",
          },
        ]}
      />,
    );
    expect(screen.getByText("+5s")).toBeTruthy();
  });
});
