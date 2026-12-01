import type { LogEntry, ServiceLogStreamEvent } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logText, ServiceLogs } from "@/components/service-logs";
import { api } from "@/lib/api";
import { RUNTIME_LINES, useServiceLogs } from "@/lib/hooks/use-service-logs";

vi.mock("@/lib/api", () => ({ api: { services: { logs: vi.fn(), streamLogs: vi.fn() } } }));
// The real viewer is virtualised and draws nothing in jsdom; this one lists what it was given.
vi.mock("@/components/log-viewer", () => ({
  LogViewer: ({
    lines,
    state,
    emptyText,
  }: {
    lines: LogEntry[];
    state: string;
    emptyText?: string;
  }) => (
    <div data-testid="viewer" data-state={state}>
      {lines.length === 0 ? <p>{emptyText}</p> : lines.map((l) => <p key={l.id}>{l.line}</p>)}
    </div>
  ),
}));

const entry = (id: string, line: string): LogEntry => ({
  id,
  ts: "2026-12-01T10:00:00.000Z",
  stream: "runtime",
  line,
});
const event = (id: string, line: string): ServiceLogStreamEvent => ({
  id,
  event: "log",
  data: { ts: "2026-12-01T10:00:01.000Z", stream: "runtime", line },
});

type Step = ServiceLogStreamEvent | Error | "hang";

/** Each call to streamLogs plays the next connection's steps: messages, then a drop or a hang. */
function script(...connections: Step[][]) {
  vi.mocked(api.services.streamLogs).mockImplementation(((
    _id: string,
    options?: { signal?: AbortSignal },
  ) =>
    (async function* () {
      for (const step of connections.shift() ?? []) {
        if (step === "hang") {
          await new Promise((resolve) => options?.signal?.addEventListener("abort", resolve));
          return;
        }
        if (step instanceof Error) throw step;
        yield step;
      }
    })()) as typeof api.services.streamLogs);
}

function renderLogs() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ServiceLogs service={fixtures.services.web} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.services.logs).mockReset();
  vi.mocked(api.services.streamLogs).mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the Logs tab", () => {
  it("shows the newest lines, then what the app prints, live", async () => {
    vi.mocked(api.services.logs).mockResolvedValue({ data: [entry("1-0", "Listening on 3000")] });
    script([event("2-0", "GET / 200 in 4ms"), "hang"]);
    renderLogs();
    expect(await screen.findByText("Listening on 3000")).toBeTruthy();
    expect(await screen.findByText("GET / 200 in 4ms")).toBeTruthy();
    expect(api.services.logs).toHaveBeenCalledWith(fixtures.services.web.id, {
      limit: RUNTIME_LINES,
    });
    // The stream starts after the last line the snapshot gave.
    expect(api.services.streamLogs).toHaveBeenCalledWith(
      fixtures.services.web.id,
      expect.objectContaining({ lastEventId: "1-0" }),
    );
    expect(screen.getByText("Live: lines appear as the app prints them.")).toBeTruthy();
  });

  it("says so while the app hasn't printed anything", async () => {
    vi.mocked(api.services.logs).mockResolvedValue({ data: [] });
    script(["hang"]);
    renderLogs();
    expect(
      await screen.findByText("Nothing yet. What the app prints shows up here while it runs."),
    ).toBeTruthy();
  });

  it("searches, and says how many lines matched", async () => {
    vi.mocked(api.services.logs).mockImplementation(async (_id, params) =>
      params?.q
        ? { data: [entry("5-0", "Error: boom"), entry("6-0", "an error again")] }
        : { data: [entry("1-0", "Listening on 3000")] },
    );
    script(["hang"]);
    renderLogs();
    await screen.findByText("Listening on 3000");
    fireEvent.change(screen.getByLabelText("Search the logs"), { target: { value: " error " } });
    expect(await screen.findByText("2 matches")).toBeTruthy();
    expect(screen.getByText("Error: boom")).toBeTruthy();
    expect(screen.queryByText("Listening on 3000")).toBeNull();
    expect(api.services.logs).toHaveBeenLastCalledWith(fixtures.services.web.id, {
      q: "error",
      limit: RUNTIME_LINES,
    });
  });

  it("says when nothing matches", async () => {
    vi.mocked(api.services.logs).mockResolvedValue({ data: [] });
    script(["hang"]);
    renderLogs();
    fireEvent.change(screen.getByLabelText("Search the logs"), { target: { value: "nope" } });
    expect(await screen.findByText("No matches")).toBeTruthy();
    expect(screen.getByText("No line contains “nope”.")).toBeTruthy();
  });
});

describe("useServiceLogs", () => {
  it("reconnects after a drop, resuming after the last line it holds", async () => {
    vi.useFakeTimers();
    vi.mocked(api.services.logs).mockResolvedValue({ data: [entry("1-0", "a")] });
    script([event("2-0", "b"), new TypeError("network error")], [event("3-0", "c"), "hang"]);
    const { result, unmount } = renderHook(() => useServiceLogs("svc_x"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.state).toBe("reconnecting");
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(api.services.streamLogs).toHaveBeenLastCalledWith(
      "svc_x",
      expect.objectContaining({ lastEventId: "2-0" }),
    );
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(result.current.lines.map((line) => line.line)).toEqual(["a", "b", "c"]);
    // The snapshot is read once; the second connection resumes from the stream.
    expect(api.services.logs).toHaveBeenCalledTimes(1);
    unmount();
  });
});

describe("logText", () => {
  it("gives one line per log line, its time first", () => {
    expect(logText([entry("1-0", "one"), entry("2-0", "two")])).toBe(
      "2026-12-01T10:00:00.000Z one\n2026-12-01T10:00:00.000Z two",
    );
  });
});
