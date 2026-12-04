import type { ProjectListItem } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectsGrid } from "@/components/projects-grid";
import { api } from "@/lib/api";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ api: { projects: { list: vi.fn(), create: vi.fn() } } }));

const shop = fixtures.projectListItem;
const blog: ProjectListItem = {
  ...shop,
  id: "prj_bbbbbbbbbbbbbbbbbbbbbbbb",
  name: "Blog",
  createdAt: "2026-11-17T00:00:00Z",
  services: [{ id: "svc_bbbbbbbbbbbbbbbbbbbbbbbb", name: "site", status: "failed" }],
  databases: [],
  lastDeployedAt: null,
  latestDeployment: null,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ProjectsGrid />
    </QueryClientProvider>,
  );
}

const names = () =>
  screen.getAllByRole("article").map((card) => card.querySelector("h2")?.textContent);

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(api.projects.list).mockResolvedValue(fixtures.page([shop, blog]));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the projects page", () => {
  it("counts everything, and finds a project by one of its services", async () => {
    renderPage();
    expect(await screen.findByText("2 projects · 3 services · 1 database")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search projects"), { target: { value: "site" } });
    expect(names()).toEqual(["Blog"]);
    fireEvent.change(screen.getByLabelText("Search projects"), { target: { value: "nothing" } });
    expect(screen.getByText("No projects match “nothing”")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    expect(names()).toHaveLength(2);
  });

  it("puts recent activity first, and sorts by name on request", async () => {
    renderPage();
    await screen.findAllByRole("article");
    expect(names()).toEqual(["Demo shop", "Blog"]);
    fireEvent.change(screen.getByLabelText("Sort projects"), { target: { value: "name" } });
    expect(names()).toEqual(["Blog", "Demo shop"]);
  });

  it("switches to a list, and remembers it in this browser", async () => {
    renderPage();
    await screen.findAllByRole("article");
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByRole("link", { name: /^Blog/ }).getAttribute("href")).toBe(`/p/${blog.id}`);
    expect(window.localStorage.getItem("lift.projects.view")).toBe("list");

    cleanup();
    renderPage();
    await screen.findByRole("link", { name: /^Blog/ });
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("invites a first deploy when there are no projects yet", async () => {
    vi.mocked(api.projects.list).mockResolvedValue(fixtures.page([]));
    renderPage();
    expect(await screen.findByText("Ready for your first launch?")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Deploy from GitHub" }).getAttribute("href")).toBe(
      "/new",
    );
    expect(screen.getByRole("button", { name: "Empty project" })).toBeTruthy();
    expect(screen.queryByLabelText("Search projects")).toBeNull();
  });
});
