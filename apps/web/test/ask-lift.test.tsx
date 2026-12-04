import {
  type ChatAction,
  type ChatStreamEvent,
  LiftApiError,
  type SendAgentMessageBody,
} from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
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
  api: {
    chat: { conversation: vi.fn(), send: vi.fn(), approve: vi.fn(), reject: vi.fn() },
    projects: { get: vi.fn() },
  },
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
  vi.mocked(api.projects.get).mockResolvedValue({ ...fixtures.project, role: "owner" });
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
          actions: [],
          createdAt: "2026-12-04T05:00:00Z",
        },
        {
          id: "msg_bbbbbbbbbbbbbbbbbbbbbbbb" as never,
          role: "assistant",
          text: "Yes, web is active.",
          tools: [
            { id: "toolu_9", tool: "get_runtime_logs", summary: "Read web's logs", status: "done" },
          ],
          actions: [],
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

describe("Ask Lift's proposals", () => {
  const CARD: ChatAction = {
    actionId: "act_aaaaaaaaaaaaaaaaaaaaaaaa" as ChatAction["actionId"],
    tool: "update_settings",
    summary: "Change web's port, then redeploy",
    diff: "port: 3000 → 8080",
    status: "proposed",
    deploymentId: null,
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  };
  async function* proposing(): AsyncGenerator<ChatStreamEvent> {
    yield { event: "text_delta", data: { text: "web listens on 8080. I can change its port." } };
    yield { event: "approval_required", data: CARD };
    yield {
      event: "done",
      data: { sessionId: SESSION as never, messageId: null, outcome: "answered" },
    };
  }
  const card = () => screen.findByRole("region", { name: `Proposal: ${CARD.summary}` });

  async function askAndGetCard() {
    setSend(() => proposing());
    renderPage();
    pressShortcut();
    fireEvent.click(await within(drawer()).findByRole("button", { name: SUGGESTIONS[0] }));
    return card();
  }

  it("shows what Lift proposes, and runs it only when an editor approves", async () => {
    vi.mocked(api.chat.approve).mockResolvedValue({
      ...CARD,
      status: "completed",
      detail: "Settings changed. Deploying 3f9c2a1.",
      deploymentId: "dep_bbbbbbbbbbbbbbbbbbbbbbbb" as ChatAction["deploymentId"],
    });
    const region = await askAndGetCard();
    expect(within(region).getByText("port: 3000 → 8080")).toBeTruthy();
    expect(api.chat.approve).not.toHaveBeenCalled();
    fireEvent.click(await within(region).findByRole("button", { name: "Approve" }));
    expect(await within(region).findByText(/Settings changed\. Deploying 3f9c2a1\./)).toBeTruthy();
    expect(api.chat.approve).toHaveBeenCalledWith(CARD.actionId);
    expect(
      within(region).getByRole("link", { name: "Open the deployment" }).getAttribute("href"),
    ).toBe(`/p/${PROJECT}/deployments/dep_bbbbbbbbbbbbbbbbbbbbbbbb`);
    expect(within(region).queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("does nothing when rejected", async () => {
    vi.mocked(api.chat.reject).mockResolvedValue({ ...CARD, status: "rejected" });
    const region = await askAndGetCard();
    fireEvent.click(await within(region).findByRole("button", { name: "Reject" }));
    expect(await within(region).findByText("Rejected. Nothing changed.")).toBeTruthy();
    expect(api.chat.approve).not.toHaveBeenCalled();
  });

  it("shows viewers the proposal, without Approve", async () => {
    vi.mocked(api.projects.get).mockResolvedValue({ ...fixtures.project, role: "viewer" });
    const region = await askAndGetCard();
    expect(await within(region).findByText("Only an editor can approve this.")).toBeTruthy();
    expect(within(region).queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("says so when the proposal expired before it was approved", async () => {
    vi.mocked(api.chat.approve).mockRejectedValue(
      new LiftApiError({
        type: "about:blank",
        title: "Conflict",
        status: 409,
        detail: "This proposal expired. Ask Lift again if you still want it.",
        code: "conflict",
      }),
    );
    const region = await askAndGetCard();
    fireEvent.click(await within(region).findByRole("button", { name: "Approve" }));
    expect(
      await within(region).findByText("Expired. Ask again if you still want it."),
    ).toBeTruthy();
  });

  it("shows a saved conversation's cards as they stand", async () => {
    vi.mocked(api.chat.conversation).mockResolvedValue({
      sessionId: SESSION as never,
      messages: [
        {
          id: "msg_cccccccccccccccccccccccc" as never,
          role: "assistant",
          text: "Done earlier.",
          tools: [],
          actions: [{ ...CARD, status: "failed", detail: "web has nothing running to restart." }],
          createdAt: "2026-12-04T05:00:05Z",
        },
      ],
    });
    renderPage();
    pressShortcut();
    const region = await card();
    expect(within(region).getByRole("alert").textContent).toBe(
      "web has nothing running to restart.",
    );
  });
});
