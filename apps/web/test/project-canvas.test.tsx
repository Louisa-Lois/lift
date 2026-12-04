import type { ProjectDetail } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectCanvas } from "@/components/project-canvas";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useSearchParams: () => search,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => `/p/${fixtures.project.id}`,
}));
vi.mock("@/lib/api", () => ({
  api: { deployments: { create: vi.fn() }, databases: { create: vi.fn(), delete: vi.fn() } },
}));

const { web, api } = fixtures.services;

/** The demo shop with both services active, unless a test says otherwise. */
function shop(overrides: Partial<ProjectDetail> = {}): ProjectDetail {
  const active = (service: typeof web) => ({
    ...service,
    latestDeployment: service.latestDeployment
      ? { ...service.latestDeployment, status: "active" as const }
      : null,
  });
  return { ...fixtures.project, services: [active(web), active(api)], ...overrides };
}

function wrap(children: ReactNode) {
  const queryClient = new QueryClient();
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  search = new URLSearchParams();
});
afterEach(cleanup);

describe("the project canvas", () => {
  it("shows the services first, then the databases", () => {
    render(wrap(<ProjectCanvas project={shop()} canDeploy />));
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Services", "Databases"]);
    expect(screen.getByRole("link", { name: "web" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "api" })).toBeTruthy();
    expect(screen.getByText(fixtures.database.name)).toBeTruthy();
  });

  it("draws a line from each service to the database it uses, and counts them", () => {
    const { container } = render(wrap(<ProjectCanvas project={shop()} canDeploy />));
    const lines = [...container.querySelectorAll("[data-connection]")].map((line) =>
      line.getAttribute("data-connection"),
    );
    expect(lines.sort()).toEqual(
      [`${web.id}:${fixtures.database.id}`, `${api.id}:${fixtures.database.id}`].sort(),
    );
    expect(screen.getByText("Used by 2 services")).toBeTruthy();
  });

  it("draws no line for a service that doesn't use the database", () => {
    const project = shop({ connections: fixtures.project.connections.slice(0, 1) });
    const { container } = render(wrap(<ProjectCanvas project={project} canDeploy />));
    expect(container.querySelectorAll("[data-connection]")).toHaveLength(1);
    expect(screen.getByText("Used by 1 service")).toBeTruthy();
  });

  it("moves the line of a service that's deploying", () => {
    const project = shop();
    const [first, second] = project.services;
    if (!first?.latestDeployment || !second) throw new Error("fixture changed");
    const building = {
      ...first,
      latestDeployment: { ...first.latestDeployment, status: "building" as const },
    };
    const { container } = render(
      wrap(<ProjectCanvas project={{ ...project, services: [building, second] }} canDeploy />),
    );
    const line = container.querySelector(`[data-connection^="${first.id}:"]`);
    expect(line?.getAttribute("stroke-dasharray")).toBe("6 6");
    const still = container.querySelector(`[data-connection^="${second.id}:"]`);
    expect(still?.getAttribute("stroke-dasharray")).toBeNull();
  });

  it("opens the service panel from a card, and marks the open one", () => {
    search = new URLSearchParams({ service: api.id });
    const { container } = render(wrap(<ProjectCanvas project={shop()} canDeploy />));
    expect(screen.getByRole("link", { name: "web" }).getAttribute("href")).toBe(
      `/p/${fixtures.project.id}?service=${web.id}&tab=deployments`,
    );
    const selected = [...container.querySelectorAll("[data-selected]")].map((card) =>
      card.getAttribute("data-canvas-node"),
    );
    expect(selected).toEqual([api.id]);
  });

  it("gives viewers no Deploy and no Add Postgres", () => {
    render(
      wrap(<ProjectCanvas project={shop({ databases: [], connections: [] })} canDeploy={false} />),
    );
    expect(screen.queryByRole("button", { name: /^Deploy / })).toBeNull();
    expect(screen.queryByRole("button", { name: /Add Postgres/ })).toBeNull();
    const card = screen.getByRole("link", { name: "web" }).closest("[data-canvas-node]");
    expect(within(card as HTMLElement).getByText(/Live for|Last deploy/)).toBeTruthy();
  });

  it("tells screen readers when a service's status changes", () => {
    const project = shop();
    const { rerender, container } = render(wrap(<ProjectCanvas project={project} canDeploy />));
    const live = container.querySelector("[aria-live]");
    expect(live?.textContent).toBe("");
    const [first, second] = project.services;
    if (!first?.latestDeployment || !second) throw new Error("fixture changed");
    const failed = {
      ...first,
      latestDeployment: { ...first.latestDeployment, status: "failed" as const },
    };
    rerender(
      wrap(<ProjectCanvas project={{ ...project, services: [failed, second] }} canDeploy />),
    );
    expect(live?.textContent).toBe("web is now Failed");
  });
});
