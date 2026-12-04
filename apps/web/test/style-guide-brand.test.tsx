import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MascotGallery, ZoneVoices } from "@/components/marketing/style-guide-brand";

// The style guide's brand sections (UI-03): each zone's voice names its font in brackets, and
// every pose of the pup is shown with alt text.

afterEach(() => cleanup());

describe("the style guide's brand sections", () => {
  it("names each zone's font in brackets", () => {
    render(<ZoneVoices />);
    expect(screen.getByText("(Bricolage Grotesque · ExtraBold 800 · tight)")).toBeTruthy();
    expect(screen.getByText("(Space Grotesk · Medium 500 · roomy line-height)")).toBeTruthy();
    expect(screen.getByText("(Bricolage Grotesque · Medium 500 · slightly loose)")).toBeTruthy();
    expect(screen.getByText("(Space Grotesk · Bold 700 · tight, labels in capitals)")).toBeTruthy();
  });

  it("shows all thirteen poses of the pup", () => {
    render(<MascotGallery />);
    expect(screen.getAllByRole("img", { name: /^The pup,/ })).toHaveLength(13);
  });
});
