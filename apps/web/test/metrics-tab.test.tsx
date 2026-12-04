import type { MetricPoint, Service } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GAP_MS, niceMax, runsOf } from "@/components/metrics/metric-chart";
import { MetricsTab } from "@/components/metrics/metrics-tab";
import { api } from "@/lib/api";

// The service panel's Metrics tab (BE-13): CPU, memory and network per minute, over the last hour,
// 6 hours or day, drawn as plain SVG with a break wherever the service wasn't running.

vi.mock("@/lib/api", () => ({ api: { services: { metrics: vi.fn() } } }));

const service: Service = { ...fixtures.services.api, cpu: 0.5, memoryMb: 512 };
const MINUTE = 60_000;

function point(minutesAgo: number, values: Partial<MetricPoint> = {}): MetricPoint {
  return {
    ts: new Date(Math.floor(Date.now() / MINUTE) * MINUTE - minutesAgo * MINUTE).toISOString(),
    cpuPct: 4,
    memMb: 180,
    netRxKb: 12,
    netTxKb: 30,
    ...values,
  };
}

function renderTab(subject: Service = service) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  render(<MetricsTab service={subject} />, { wrapper });
}

afterEach(() => {
  cleanup();
  vi.mocked(api.services.metrics).mockReset();
});

describe("the Metrics tab", () => {
  it("draws CPU, memory and network, each saying where it is now and at its peak", async () => {
    vi.mocked(api.services.metrics).mockResolvedValue({
      serviceId: service.id,
      window: "1h",
      points: [point(3, { cpuPct: 2 }), point(2, { cpuPct: 12.5, memMb: 210 }), point(1)],
    });
    renderTab();
    const cpu = await screen.findByRole("img", { name: /^CPU, the last hour/ });
    expect(cpu.getAttribute("aria-label")).toBe("CPU, the last hour: CPU now 4.0%, peak 13%");
    expect(screen.getByRole("img", { name: /^Memory/ }).getAttribute("aria-label")).toContain(
      "now 180 MB, peak 210 MB",
    );
    expect(screen.getByRole("img", { name: /^Network/ }).getAttribute("aria-label")).toBe(
      "Network, the last hour: In now 12 KB, peak 12 KB; Out now 30 KB, peak 30 KB",
    );
    expect(screen.getByText("Share of its 0.5 vCPU limit")).toBeTruthy();
    // Memory is drawn against the service's limit while it stays under it.
    expect(screen.getByText("512 MB limit")).toBeTruthy();
    expect(api.services.metrics).toHaveBeenCalledWith(service.id, { window: "1h" });
  });

  it("asks for the range you pick", async () => {
    vi.mocked(api.services.metrics).mockResolvedValue({
      serviceId: service.id,
      window: "1h",
      points: [point(1)],
    });
    renderTab();
    await screen.findByRole("img", { name: /^CPU/ });
    fireEvent.click(screen.getByRole("button", { name: "24 hours" }));
    await waitFor(() =>
      expect(api.services.metrics).toHaveBeenLastCalledWith(service.id, { window: "24h" }),
    );
    expect(screen.getByRole("button", { name: "24 hours" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("explains an empty range, differently for a service that isn't running", async () => {
    vi.mocked(api.services.metrics).mockResolvedValue({
      serviceId: service.id,
      window: "1h",
      points: [],
    });
    renderTab({ ...service, activeDeploymentId: null });
    expect(await screen.findByText("No samples in the last hour")).toBeTruthy();
    expect(screen.getByText("Metrics start once the service is running.")).toBeTruthy();
  });

  it("says when the metrics didn't load, and tries again", async () => {
    vi.mocked(api.services.metrics).mockRejectedValueOnce(new Error("offline"));
    vi.mocked(api.services.metrics).mockResolvedValue({
      serviceId: service.id,
      window: "1h",
      points: [point(1)],
    });
    renderTab();
    expect((await screen.findByRole("alert")).textContent).toContain("didn't load");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("img", { name: /^CPU/ })).toBeTruthy();
  });
});

describe("the chart's drawing", () => {
  it("tops the scale at a round number just above the peak, never below the floor", () => {
    expect(niceMax(28.6)).toBe(30);
    expect(niceMax(244)).toBe(250);
    expect(niceMax(619)).toBe(800);
    expect(niceMax(0.2, 1)).toBe(1);
    expect(niceMax(100)).toBe(100);
  });

  it("breaks the line where the service wasn't running", () => {
    const x = (time: number) => time / MINUTE;
    const y = (value: number) => value;
    const runs = runsOf(
      [
        { t: 0, v: 1 },
        { t: MINUTE, v: 2 },
        { t: MINUTE + GAP_MS + 1, v: 3 },
      ],
      x,
      y,
    );
    expect(runs).toHaveLength(2);
    expect(runs[0]?.line).toBe("M0.0,1.0 L1.0,2.0");
    // A lone point still shows, as a short stroke.
    expect(runs[1]?.line).toMatch(/^M\S+ h3$/);
    expect(runs[1]?.area.endsWith("Z")).toBe(true);
  });
});
