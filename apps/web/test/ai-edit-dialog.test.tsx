import { LiftApiError } from "@lift/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiEditRequest } from "@/components/editor/ai-edit";
import { AiEditDialog } from "@/components/editor/ai-edit-dialog";
import { api } from "@/lib/api";

vi.mock("@/lib/api", () => ({ api: { editor: { suggest: vi.fn() } } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
// Monaco can't run in jsdom: the diff view is a pair of text boxes here.
vi.mock("@/components/editor/lazy-diff-view", () => ({
  LazyDiffView: ({
    original,
    modified,
    onChange,
  }: {
    original: string;
    modified: string;
    onChange?: (value: string) => void;
  }) => (
    <div>
      <textarea aria-label="Your code" value={original} readOnly />
      <textarea
        aria-label="Suggestion"
        defaultValue={modified}
        onChange={(event) => onChange?.(event.target.value)}
      />
    </div>
  ),
}));

const SERVICE = "svc_aaaaaaaaaaaaaaaaaaaaaaaa";
const SUGGESTION = {
  replacement: "  <h1>Hello from Lift</h1>\n",
  summary: "Changed the heading's text.",
};

function request(apply: AiEditRequest["apply"] = () => "applied"): AiEditRequest {
  return {
    path: "app/page.tsx",
    selection: "  <h1>Hello world</h1>\n",
    before: "export default function Page() {\n",
    after: "}\n",
    apply: vi.fn(apply),
    release: vi.fn(),
  };
}

function open(edit: AiEditRequest) {
  const onClose = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AiEditDialog serviceId={SERVICE} request={edit} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

async function ask(instruction = "  Make the heading say Hello from Lift  ") {
  fireEvent.change(screen.getByLabelText("What should change?"), {
    target: { value: instruction },
  });
  fireEvent.click(screen.getByRole("button", { name: "Suggest" }));
}

beforeEach(() => {
  vi.mocked(api.editor.suggest).mockReset();
  vi.mocked(toast.success).mockReset();
});
afterEach(cleanup);

describe("Edit with AI", () => {
  it("sends the selection, its context and the instruction, then shows the diff", async () => {
    vi.mocked(api.editor.suggest).mockResolvedValue(SUGGESTION);
    const edit = request();
    open(edit);
    await ask();
    expect(await screen.findByText(SUGGESTION.summary)).toBeTruthy();
    expect(api.editor.suggest).toHaveBeenCalledWith(SERVICE, {
      path: "app/page.tsx",
      instruction: "Make the heading say Hello from Lift",
      selection: edit.selection,
      before: edit.before,
      after: edit.after,
    });
    expect((screen.getByLabelText("Your code") as HTMLTextAreaElement).value).toBe(edit.selection);
    expect((screen.getByLabelText("Suggestion") as HTMLTextAreaElement).value).toBe(
      SUGGESTION.replacement,
    );
  });

  it("applies exactly the suggestion, as edited, when accepted", async () => {
    vi.mocked(api.editor.suggest).mockResolvedValue(SUGGESTION);
    const edit = request();
    const onClose = open(edit);
    await ask();
    fireEvent.change(await screen.findByLabelText("Suggestion"), {
      target: { value: "  <h1>Hello from Lift!</h1>\n" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(edit.apply).toHaveBeenCalledWith("  <h1>Hello from Lift!</h1>\n");
    expect(onClose).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalled();
  });

  it("applies nothing and says so when the code changed while Lift was writing", async () => {
    vi.mocked(api.editor.suggest).mockResolvedValue(SUGGESTION);
    const onClose = open(request(() => "changed"));
    await ask();
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /changed while Lift was writing/,
    );
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Accept" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("shows the assistant's own explanation when it can't help", async () => {
    vi.mocked(api.editor.suggest).mockRejectedValue(
      new LiftApiError({
        type: "about:blank",
        title: "Invalid request",
        status: 400,
        code: "validation_failed",
        detail: "The selection holds something that looks like a secret.",
      }),
    );
    open(request());
    await ask();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The selection holds something that looks like a secret.",
    );
    expect(screen.getByLabelText("What should change?")).toBeTruthy();
  });

  it("waits for an instruction, and lets go of the highlight on Cancel", async () => {
    const edit = request();
    const onClose = open(edit);
    const suggest = screen.getByRole("button", { name: "Suggest" }) as HTMLButtonElement;
    expect(suggest.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(edit.release).toHaveBeenCalled();
    expect(api.editor.suggest).not.toHaveBeenCalled();
  });
});
