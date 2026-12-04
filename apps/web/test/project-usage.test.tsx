import type { ProjectUsage } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectUsageView } from "@/components/project-usage";
import { api } from "@/lib/api";

// `/p/[projectId]/usage`: what each service was given while it ran in the last 7 days, and what
// that would cost at illustrative prices (PRD 01 and 02).

vi.mock("@/lib/api", () => ({ api: { projects: { get: vi.fn(), usage: vi.fn() } } }));

const project = fixtures.project;
const [web, apiService] = project.services;

const usage: ProjectUsage = {
  projectId: project.id,
  from: "2026-11-27T18:00:00.000Z",
  to: "2026-12-04T18:00:00.000Z",
  services: [
    {
      serviceId: web?.id ?? "",
      serviceName: "web",
      vcpuHours: 84,
      gbHours: 42,
      estimatedCostUsd: 2.1,
    },
    {
      serviceId: apiService?.id ?? "",
      serviceName: "api",
      vcpuHours: 0.004,
      gbHours: 0.002,
      estimatedCostUsd: 0.0001,
    },
  ],
  total: { vcpuHours: 84.004, gbHours: 42.002, estimatedCostUsd: 2.1001 },
  pricing: { vcpuHourUsd: 0.02, gbHourUsd: 0.01, illustrative: true },
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  render(<ProjectUsageView projectId={project.id} />, { wrapper });
}

afterEach(() => cleanup());

describe("the usage page", () => {
  it("lists each service's hours and cost, with the total, and says the prices are illustrative", async () => {
    vi.mocked(api.projects.get).mockResolvedValue(project);
    vi.mocked(api.projects.usage).mockResolvedValue(usage);
    renderPage();
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual([
      "ServicevCPU-hoursGB-hoursEstimated cost",
      "web84.042.0$2.10",
      "api< 0.1< 0.1< $0.01",
      "Total84.042.0$2.10",
    ]);
    // Each service opens its Metrics tab.
    expect(within(table).getByRole("link", { name: "web" }).getAttribute("href")).toBe(
      `/p/${project.id}?service=${web?.id}&tab=metrics`,
    );
    expect(screen.getByText(/Illustrative prices: \$0\.02 a vCPU-hour/)).toBeTruthy();
    expect(screen.getByText(/Lift doesn't bill anyone/)).toBeTruthy();
  });

  it("says so when the project isn't yours to see", async () => {
    const { LiftApiError } = await import("@lift/shared");
    const missing = new LiftApiError({
      type: "about:blank",
      title: "Not found",
      status: 404,
      detail: "No project.",
      code: "not_found",
    });
    vi.mocked(api.projects.get).mockRejectedValue(missing);
    vi.mocked(api.projects.usage).mockRejectedValue(missing);
    renderPage();
    expect(
      await screen.findByText("This project doesn't exist, or you aren't a member"),
    ).toBeTruthy();
  });
});
