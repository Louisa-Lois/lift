import { type ChatStreamEvent, LiftApiError, type SendAgentMessageBody } from "@lift/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskLiftButton, AskLiftProvider, SUGGESTIONS } from "@/components/ask-lift/ask-lift";
import { api } from "@/lib/api";

const PROJECT = "prj_kf3tlubgk74n6lhgima0mllk";
const SESSION = "ags_aaaaaaaaaaaaaaaaaaaaaaaa";
const location = vi.hoisted(() => ({ pathname: "/p/prj_kf3tlubgk74n6lhgima0mllk" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/api", () => ({
  api: { chat: { conversation: vi.fn(), send: vi.fn() } },
}));

type Send = (
  projectId: string,
  body: SendAgentMessageBody,
  options: { signal?: AbortSignal },
) => AsyncGenerator<ChatStreamEvent>;

/** An answer like the API streams it: two chips, the text in two parts, then done. */
async function* answer(): AsyncGenerator<ChatStreamEvent> {
  const chip = {
    id: "toolu_1",
    tool: "get_build_logs",
    summary: "Read the build log of web's deploy 3f9c2a1",
  };
  yield { event: "tool_call", data: { ...chip, status: "running" } };
  yield { event: "tool_call", data: { ...chip, status: "done" } };
  yield { event: "text_delta", data: { text: "The build used Node 18; " } };
  yield { event: "text_delta", data: { text: "set `RAILPACK_NODE_VERSION` to `22`." } };
  yield {
    event: "done",
    data: { sessionId: SESSION as never, messageId: null, outcome: "answered" },
  };
}

function setSend(send: Send) {
  vi.mocked(api.chat.send).mockImplementation(send as never);
}

function renderPage(button = <AskLiftButton />) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AskLiftProvider>{button}</AskLiftProvider>
    </QueryClientProvider>,
  );
}

const pressShortcut = () => fireEvent.keyDown(window, { key: "j", metaKey: true });
const drawer = () => screen.getByRole("dialog", { name: "Ask Lift" });

beforeEach(() => {
  location.pathname = `/p/${PROJECT}`;
  vi.mocked(api.chat.conversation).mockResolvedValue({ sessionId: null, messages: [] });
  setSend(() => answer());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Ask Lift", () => {
  it("opens with ⌘J on a project page, and answers a suggested question as it streams", async () => {
    renderPage();
    // Nothing is fetched until the drawer opens.
    expect(api.chat.conversation).not.toHaveBeenCalled();
    pressShortcut();
    const panel = drawer();
    fireEvent.click(await within(panel).findByRole("button", { name: SUGGESTIONS[0] }));

    expect(
      await within(panel).findByText("Read the build log of web's deploy 3f9c2a1"),
    ).toBeTruthy();
    expect(await within(panel).findByText("RAILPACK_NODE_VERSION")).toBeTruthy();
    expect(within(panel).getByText(/The build used Node 18;/)).toBeTruthy();
    expect(vi.mocked(api.chat.send).mock.calls[0]?.slice(0, 2)).toEqual([
      PROJECT,
      { text: SUGGESTIONS[0] },
    ]);
    expect(api.chat.conversation).toHaveBeenCalledWith(PROJECT);
    await waitFor(() => expect(within(panel).getByText("Lift answered.")).toBeTruthy());
  });

  it("continues the conversation, and New conversation starts a fresh one", async () => {
    renderPage();
    pressShortcut();
    const panel = drawer();
    const box = within(panel).getByLabelText("Your question");
    fireEvent.change(box, { target: { value: "Why did it fail?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await within(panel).findByText("RAILPACK_NODE_VERSION");

    fireEvent.change(box, { target: { value: "And api?" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(api.chat.send).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.chat.send).mock.calls[1]?.[1]).toEqual({
      sessionId: SESSION,
      text: "And api?",
    });
    await waitFor(() =>
      expect(within(panel).getAllByText("RAILPACK_NODE_VERSION")).toHaveLength(2),
    );

    fireEvent.click(within(panel).getByRole("button", { name: "New conversation" }));
    fireEvent.click(await within(panel).findByRole("button", { name: SUGGESTIONS[1] }));
    await waitFor(() => expect(api.chat.send).toHaveBeenCalledTimes(3));
    expect(vi.mocked(api.chat.send).mock.calls[2]?.[1]).toEqual({ text: SUGGESTIONS[1] });
  });

  it("shows your saved conversation when it opens", async () => {
    vi.mocked(api.chat.conversation).mockResolvedValue({
      sessionId: SESSION as never,
      messages: [
        {
          id: "msg_aaaaaaaaaaaaaaaaaaaaaaaa" as never,
          role: "user",
          text: "Is web up?",
          tools: [],
          createdAt: "2026-12-04T05:00:00Z",
        },
        {
          id: "msg_bbbbbbbbbbbbbbbbbbbbbbbb" as never,
          role: "assistant",
          text: "Yes, web is active.",
          tools: [
            { id: "toolu_9", tool: "get_runtime_logs", summary: "Read web's logs", status: "done" },
          ],
          createdAt: "2026-12-04T05:00:05Z",
        },
      ],
    });
    renderPage();
    pressShortcut();
    const panel = drawer();
    expect(await within(panel).findByText("Yes, web is active.")).toBeTruthy();
    expect(within(panel).getByText("Read web's logs")).toBeTruthy();
    const box = within(panel).getByLabelText("Your question");
    fireEvent.change(box, { target: { value: "And api?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(api.chat.send).toHaveBeenCalled());
    expect(vi.mocked(api.chat.send).mock.calls[0]?.[1]).toEqual({
      sessionId: SESSION,
      text: "And api?",
    });
  });

  it("stops an answer part-way, keeping what it said", async () => {
    setSend(async function* (_project, _body, { signal }) {
      yield { event: "text_delta", data: { text: "Looking at web" } };
      await new Promise((_, reject) =>
        signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))),
      );
    });
    renderPage();
    pressShortcut();
    const panel = drawer();
    fireEvent.click(await within(panel).findByRole("button", { name: SUGGESTIONS[0] }));
    await within(panel).findByText("Looking at web");
    fireEvent.click(within(panel).getByRole("button", { name: "Stop" }));
    expect(await within(panel).findByText("Stopped.")).toBeTruthy();
    expect(within(panel).getByText("Looking at web")).toBeTruthy();
    const signal = vi.mocked(api.chat.send).mock.calls[0]?.[2]?.signal;
    expect(signal?.aborted).toBe(true);
    expect(within(panel).getByRole("button", { name: "Ask" })).toBeTruthy();
  });

  it("says why when Lift can't answer", async () => {
    setSend(async function* () {
      yield* [];
      throw new LiftApiError({
        type: "about:blank",
        title: "Too many requests",
        status: 429,
        detail: "You've used today's AI budget. It resets at midnight UTC.",
        code: "rate_limited",
      });
    });
    renderPage();
    pressShortcut();
    fireEvent.click(await within(drawer()).findByRole("button", { name: SUGGESTIONS[0] }));
    expect((await within(drawer()).findByRole("alert")).textContent).toBe(
      "You've used today's AI budget. It resets at midnight UTC.",
    );
  });

  it("asks straight away from an Ask Lift why button", async () => {
    renderPage(
      <AskLiftButton label="Ask Lift why" question="Why did web's deploy 3f9c2a1 fail?" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ask Lift why" }));
    expect(await within(drawer()).findByText("Why did web's deploy 3f9c2a1 fail?")).toBeTruthy();
    expect(vi.mocked(api.chat.send).mock.calls[0]?.[1]).toEqual({
      text: "Why did web's deploy 3f9c2a1 fail?",
    });
  });

  it("isn't offered outside a project", () => {
    location.pathname = "/projects";
    renderPage();
    expect(screen.queryByRole("button", { name: /Ask Lift/ })).toBeNull();
    pressShortcut();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
