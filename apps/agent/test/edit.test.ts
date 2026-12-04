import { AI_EDIT_LIMITS, EditSuggestion, Problem } from "@lift/shared";
import { afterAll, describe, expect, it } from "vitest";
import { matchTrailingNewline } from "../src/editor/edit";
import { buildServer } from "../src/server";
import { answer, fakeModel, memoryBudget, TEST_PROMPTS } from "./helpers/fakes";

const TOKEN = `lift_svc_${"a".repeat(32)}`;
const USER = "usr_aaaaaaaaaaaaaaaaaaaaaaaa";
const ENV = {
  LOG_LEVEL: "silent" as const,
  AGENT_SERVICE_TOKEN: TOKEN,
  AGENT_DAILY_TOKEN_BUDGET: 300_000,
};
const auth = { authorization: `Bearer ${TOKEN}`, "x-lift-user": USER };
const BODY = {
  path: "app/page.tsx",
  instruction: "Make the heading say Hello from Lift",
  selection: "  <h1>Hello world</h1>\n",
  before: "export default function Page() {\n  return (\n",
  after: "  );\n}\n",
};

const apps: ReturnType<typeof buildServer>[] = [];
afterAll(async () => {
  for (const app of apps) await app.close();
});

function serve(script: Parameters<typeof fakeModel>[0], options: { model?: boolean } = {}) {
  const fake = fakeModel(script);
  const budget = memoryBudget();
  const app = buildServer(ENV, {
    prompts: TEST_PROMPTS,
    budget,
    model: options.model === false ? null : fake.model,
    repoFor: null,
  });
  apps.push(app);
  return { app, budget, requests: fake.requests };
}

const edit = (
  app: ReturnType<typeof buildServer>,
  payload: object = BODY,
  headers: Record<string, string> = auth,
) => app.inject({ method: "POST", url: "/edits", headers, payload });

describe("POST /edits", () => {
  it("rewrites the selection, reading the code as data, with the editor prompt", async () => {
    const { app, requests } = serve([
      answer({ replacement: "  <h1>Hello from Lift</h1>\n", summary: "Changed the heading." }),
    ]);
    const response = await edit(app);
    expect(response.statusCode, response.body).toBe(200);
    expect(EditSuggestion.parse(response.json())).toEqual({
      replacement: "  <h1>Hello from Lift</h1>\n",
      summary: "Changed the heading.",
    });
    const [request] = requests;
    expect(request?.job).toBe("edit");
    expect(request?.system).toBe(TEST_PROMPTS.editor.text);
    const message = request?.turns[0]?.content ?? "";
    expect(message).toContain(BODY.instruction);
    // The file's code is wrapped as untrusted, the selection and its context alike.
    expect(message).toContain('<untrusted source="file:app/page.tsx (selected)">');
    expect(message).toContain('<untrusted source="file:app/page.tsx (before)">');
    expect(message).toContain('<untrusted source="file:app/page.tsx (after)">');
  });

  it("won't send a selection that holds a secret, and never calls the model", async () => {
    const { app, requests } = serve([]);
    const response = await edit(app, {
      ...BODY,
      // A fake key, built at runtime like the other tests' tokens, so the secret scan stays quiet.
      selection: `const stripe = new Stripe("sk_live_${"a".repeat(16)}");\n`,
    });
    expect(response.statusCode).toBe(400);
    expect(Problem.parse(response.json())).toMatchObject({ code: "validation_failed" });
    expect(Problem.parse(response.json()).detail).toMatch(/secret/i);
    expect(requests).toHaveLength(0);
  });

  it("refuses an answer that would write a hidden value into the file", async () => {
    const { app } = serve([
      answer({ replacement: 'const key = "[REDACTED]";\n', summary: "Inlined the key." }),
    ]);
    const response = await edit(app, { ...BODY, selection: "const key = process.env.KEY;\n" });
    expect(response.statusCode).toBe(503);
    expect(Problem.parse(response.json()).detail).toMatch(/hid/);
  });

  it("says so when the assistant changed nothing, with its reason", async () => {
    const { app } = serve([
      answer({ replacement: BODY.selection, summary: "There's no heading to change here." }),
    ]);
    const response = await edit(app);
    expect(response.statusCode).toBe(503);
    expect(Problem.parse(response.json()).detail).toContain("There's no heading to change here.");
  });

  it("refuses an empty answer, and one far longer than the selection", async () => {
    for (const replacement of ["   \n", "x".repeat(BODY.selection.length * 4 + 5_000)]) {
      const { app } = serve([answer({ replacement, summary: "Done." })]);
      expect((await edit(app)).statusCode).toBe(503);
    }
  });

  it("says when today's AI budget is spent, before calling the model", async () => {
    const { app, budget, requests } = serve([]);
    budget.totals.set(`user:${USER}`, 300_000);
    const response = await edit(app);
    expect(response.statusCode).toBe(429);
    expect(Problem.parse(response.json())).toMatchObject({ code: "rate_limited" });
    expect(requests).toHaveLength(0);
  });

  it("checks the request: an instruction, a selection, the size limits", async () => {
    const { app } = serve([]);
    expect((await edit(app, { ...BODY, instruction: "  " })).statusCode).toBe(400);
    expect((await edit(app, { ...BODY, selection: "" })).statusCode).toBe(400);
    const tooLong = "x".repeat(AI_EDIT_LIMITS.selectionChars + 1);
    expect((await edit(app, { ...BODY, selection: tooLong })).statusCode).toBe(400);
    expect((await edit(app, BODY, { authorization: auth.authorization })).statusCode).toBe(400);
  });

  it("answers only the API, and says when there's no model", async () => {
    const { app } = serve([]);
    expect((await edit(app, BODY, {})).statusCode).toBe(401);
    const { app: noModel } = serve([], { model: false });
    expect((await edit(noModel)).statusCode).toBe(503);
  });
});

describe("matchTrailingNewline", () => {
  it("keeps the selection's last line break, or its lack of one", () => {
    expect(matchTrailingNewline("a\n", "b")).toBe("b\n");
    expect(matchTrailingNewline("a", "b\n")).toBe("b");
    expect(matchTrailingNewline("a\n", "b\n")).toBe("b\n");
    expect(matchTrailingNewline("a\r\n", "b")).toBe("b\r\n");
  });
});
