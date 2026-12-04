import { describe, expect, it } from "vitest";
import { lineChanges } from "@/components/editor/line-diff";

describe("the gutter's line diff", () => {
  it("finds nothing in an unchanged file", () => {
    expect(lineChanges("a\nb\nc", "a\nb\nc")).toEqual({
      added: [],
      modified: [],
      removedAfter: [],
      plus: 0,
      minus: 0,
    });
  });

  it("marks added lines", () => {
    const changes = lineChanges("a\nb\nc", "a\nb\nnew\nc");
    expect(changes?.added).toEqual([3]);
    expect(changes?.plus).toBe(1);
  });

  it("marks a changed line as modified, not removed and added", () => {
    const changes = lineChanges("a\nb\nc", "a\nB\nc");
    expect(changes?.modified).toEqual([2]);
    expect(changes?.added).toEqual([]);
    expect(changes?.removedAfter).toEqual([]);
  });

  it("marks where lines were removed", () => {
    const changes = lineChanges("a\nb\nc\nd", "a\nd");
    expect(changes?.removedAfter).toEqual([1]);
    expect(changes?.minus).toBe(2);
  });
});
