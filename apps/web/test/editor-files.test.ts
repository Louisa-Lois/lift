import { EDITOR_LIMITS } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { describe, expect, it } from "vitest";
import {
  buildFileTree,
  cursorCss,
  fileProblem,
  othersIn,
  peopleIn,
  presenceChanges,
  presenceVar,
  type TreeNode,
} from "@/lib/editor-files";

const ama = fixtures.editorSession.user;
const kwame = { ...ama, id: fixtures.users.editor.id, name: "Kwame Asante", color: "#38bdf8" };
const viewerId = fixtures.users.viewer.id;

const names = (nodes: TreeNode[]): unknown[] =>
  nodes.map((node) => (node.children ? { [node.name]: names(node.children) } : node.name));

describe("the editor's file tree", () => {
  it("lists folders first, then files, by name", () => {
    expect(names(buildFileTree(fixtures.editorTree.files, "."))).toEqual([
      { data: ["seed.sql"] },
      { public: ["favicon.ico", "logo.png"] },
      { src: [{ routes: ["orders.js"] }, "db.js"] },
      ".env.example",
      "package.json",
      "README.md",
      "server.js",
    ]);
  });

  it("starts at the service's root directory, keeping repo paths", () => {
    const tree = buildFileTree(fixtures.editorTree.files, "src");
    expect(names(tree)).toEqual([{ routes: ["orders.js"] }, "db.js"]);
    expect(tree[1]?.path).toBe("src/db.js");
  });

  it("knows which files the editor won't open", () => {
    const [file] = fixtures.editorTree.files;
    if (!file) throw new Error("no fixture file");
    expect(fileProblem({ ...file, binary: true })).toBe("binary");
    expect(fileProblem({ ...file, size: EDITOR_LIMITS.maxTextFileBytes + 1 })).toBe("too-large");
    expect(fileProblem({ ...file, size: EDITOR_LIMITS.maxTextFileBytes })).toBeNull();
  });
});

describe("presence", () => {
  const states = [
    { clientId: 7, user: kwame },
    { clientId: 3, user: ama },
    // Kwame again, in a second browser tab.
    { clientId: 9, user: kwame },
    // Another browser's state is untrusted: these are ignored.
    { clientId: 11, user: { ...kwame, id: viewerId, color: "red; } body { display: none" } },
    { clientId: 12, user: "Mallory" },
    { clientId: 13 },
  ];

  it("lists you first, then everyone else once, ignoring states that aren't valid", () => {
    expect(peopleIn(states, 3)).toEqual([
      { user: ama, self: true },
      { user: kwame, self: false },
    ]);
  });

  it("gives every other connection its own cursor", () => {
    expect(othersIn(states, 3).map((entry) => entry.clientId)).toEqual([7, 9]);
  });

  it("colours each cursor from the kit and flags it with the name, escaped", () => {
    const css = cursorCss([
      { clientId: 7, user: { ...kwame, name: 'Kwame "K" \\ Asante\n} body { display: none' } },
    ]);
    // #38bdf8 is the API's seventh colour, so it paints with the kit's --presence-7.
    expect(css).toContain(
      ".yRemoteSelection-7 { background-color: color-mix(in oklab, var(--presence-7) 28%, transparent); }",
    );
    expect(css).toContain(".yRemoteSelectionHead-7 { border-color: var(--presence-7); }");
    // Cut to 40 characters, quotes and backslashes escaped, the line break gone: still one string.
    expect(css).toContain(
      'content: "Kwame \\"K\\" \\\\ Asante } body { display: non"; background-color: var(--presence-7); }',
    );
  });
});

describe("presence colours", () => {
  it("paints every collaborator with one of the kit's eight presence colours", () => {
    expect(presenceVar("#f87171")).toBe("var(--presence-1)");
    expect(presenceVar("#38bdf8")).toBe("var(--presence-7)");
    // Ten API colours over eight kit colours: the ninth and tenth wrap round.
    expect(presenceVar("#c084fc")).toBe("var(--presence-1)");
    expect(presenceVar("#123456")).toBe("var(--presence-1)");
  });

  it("marks someone who typed in the last moments as typing", () => {
    const people = peopleIn([{ clientId: 7, user: kwame, typingAt: Date.now() }], 3);
    expect(people[0]?.typing).toBe(true);
  });
});

describe("presenceChanges", () => {
  const me = { user: { id: "usr_me", name: "Ama" }, self: true };
  const kofi = { user: { id: "usr_kofi", name: "Kofi" }, self: false };
  const efua = { user: { id: "usr_efua", name: "Efua" }, self: false };
  const file = (people: unknown[], synced = true) => ({ synced, people }) as never;

  it("announces nobody who was already in a file when you opened it", () => {
    // Connected, but the server hasn't said who's there yet: no baseline.
    let step = presenceChanges(new Map(), { "server.js": file([me], false) });
    expect(step.messages).toEqual([]);
    // Synced: Kofi was already there. That's the baseline, not an arrival.
    step = presenceChanges(step.known, { "server.js": file([me, kofi]) });
    expect(step.messages).toEqual([]);
    // Efua opens it after you: that's news. Kofi closes it: so is that.
    step = presenceChanges(step.known, { "server.js": file([me, efua]) });
    expect(step.messages).toEqual(["Efua opened server.js", "Kofi left server.js"]);
  });

  it("starts again after the connection drops", () => {
    let step = presenceChanges(new Map(), { "src/db.js": file([me]) });
    step = presenceChanges(step.known, { "src/db.js": file([me], false) });
    step = presenceChanges(step.known, { "src/db.js": file([me, kofi]) });
    expect(step.messages).toEqual([]);
  });

  it("says nothing when you close a tab", () => {
    const step = presenceChanges(new Map(), { "server.js": file([me, kofi]) });
    expect(presenceChanges(step.known, {}).messages).toEqual([]);
  });
});
