import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AnswerText } from "@/components/ask-lift/answer-text";

afterEach(cleanup);

describe("Lift's answer text", () => {
  it("keeps paragraphs, turns dash and numbered lines into lists, and formats code and bold", () => {
    const { container } = render(
      <AnswerText
        text={[
          "The build used **Node 18**.",
          "Next.js 16 needs 20.9.",
          "",
          "Two ways to fix it:",
          "- Change `engines` in `package.json`",
          "- Set `RAILPACK_NODE_VERSION` to `22`",
          "",
          "1. Commit",
          "2. Redeploy",
        ].join("\n")}
      />,
    );
    const paragraphs = container.querySelectorAll("p");
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.querySelector("br")).toBeTruthy();
    expect(paragraphs[0]?.querySelector("strong")?.textContent).toBe("Node 18");
    expect(paragraphs[1]?.textContent).toBe("Two ways to fix it:");
    expect([...container.querySelectorAll("ul > li")].map((li) => li.textContent)).toEqual([
      "Change engines in package.json",
      "Set RAILPACK_NODE_VERSION to 22",
    ]);
    expect([...container.querySelectorAll("code")].map((code) => code.textContent)).toContain(
      "RAILPACK_NODE_VERSION",
    );
    expect([...container.querySelectorAll("ol > li")].map((li) => li.textContent)).toEqual([
      "Commit",
      "Redeploy",
    ]);
  });

  it("shows any HTML in the answer as text, never as markup", () => {
    const { container } = render(
      <AnswerText text={'Look: <img src=x onerror="alert(1)"> and <script>alert(2)</script>'} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
  });
});
