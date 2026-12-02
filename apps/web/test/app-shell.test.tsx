import * as fixtures from "@lift/shared/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/app-shell";
import { api } from "@/lib/api";

const location = vi.hoisted(() => ({ pathname: "/projects" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/api", () => ({
  api: {
    me: vi.fn(),
    health: vi.fn(),
    logout: vi.fn(),
    projects: { get: vi.fn(), create: vi.fn() },
  },
}));

function renderShell() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AppShell>
        <p>Page</p>
      </AppShell>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  location.pathname = "/projects";
  vi.mocked(api.me).mockResolvedValue(fixtures.me);
  vi.mocked(api.health).mockResolvedValue({ status: "ok" });
  vi.mocked(api.projects.get).mockResolvedValue(fixtures.project);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the sidebar", () => {
  it("links the main pages and the docs, marks where you are, and says Lift is up", async () => {
    renderShell();
    expect(screen.getByRole("link", { name: "Projects" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(screen.getByRole("link", { name: "Deploy from GitHub" }).getAttribute("href")).toBe(
      "/new",
    );
    expect(screen.getByRole("link", { name: "API tokens" }).getAttribute("href")).toBe(
      "/account/tokens",
    );
    const cli = screen.getByRole("link", { name: /^CLI/ });
    expect(cli.getAttribute("href")).toContain("/apps/cli");
    expect(cli.getAttribute("target")).toBe("_blank");
    expect(await screen.findByText("All systems operational")).toBeTruthy();
    expect((await screen.findAllByRole("button", { name: "Account" })).length).toBeGreaterThan(0);
  });

  it("says so when Lift's API doesn't answer", async () => {
    vi.mocked(api.health).mockRejectedValue(new Error("unreachable"));
    renderShell();
    expect(
      await screen.findByText("Lift's API isn't answering", undefined, { timeout: 5_000 }),
    ).toBeTruthy();
  });

  it("shows the project you're in, with a link and a status for each service", async () => {
    location.pathname = `/p/${fixtures.project.id}`;
    renderShell();
    const project = await screen.findByRole("link", { name: fixtures.project.name });
    expect(project.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Projects" }).getAttribute("aria-current")).toBeNull();
    for (const service of fixtures.project.services) {
      const link = screen.getByRole("link", { name: new RegExp(`^${service.name}: `) });
      expect(link.getAttribute("href")).toBe(
        `/p/${fixtures.project.id}?service=${service.id}&tab=deployments`,
      );
    }
  });
});
