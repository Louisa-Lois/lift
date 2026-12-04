import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PUP_SIZES, Pup, type PupPose } from "@/components/brand/pup";
import { PUP_RIG } from "@/components/brand/pup-rig";

afterEach(() => cleanup());

describe("Pup", () => {
  it("is cut into a body, a tail, eyelids and marks, and only the body is announced", () => {
    const { container } = render(<Pup pose="standing" alt="The pup, standing" className="w-28" />);
    const pup = container.querySelector(".pup");
    expect(pup?.getAttribute("data-motion")).toBe("idle");
    expect(pup?.classList.contains("w-28")).toBe(true);
    // One image with a name; the moving layers are hidden from screen readers
    expect(screen.getAllByRole("img", { name: "The pup, standing" })).toHaveLength(1);
    expect(container.querySelector(".pup-base")?.getAttribute("src")).toBe(
      "/brand/mascot/rig/pup-standing-body.webp",
    );
    expect(container.querySelector(".pup-tail")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelectorAll(".pup-lid")).toHaveLength(1);
    expect(container.querySelector(".pup-fx")?.getAttribute("data-fx")).toBe("twinkle");
  });

  it("holds still as the plain drawing when asked", () => {
    const { container } = render(<Pup pose="sleeping" still />);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "/brand/mascot/pup-sleeping.webp",
    );
  });

  it("has a rig for every pose, the same size as its drawing", () => {
    for (const pose of Object.keys(PUP_SIZES) as PupPose[]) {
      expect(PUP_RIG[pose].size).toEqual(PUP_SIZES[pose]);
    }
  });
});
