import type { ProjectEvent } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityFeed } from "@/components/activity-feed";
import { api } from "@/lib/api";
import { applyProjectEvent } from "@/lib/hooks/use-project-events";

vi.mock("@/lib/api", () => ({
  api: { projects: { events: vi.fn() }, members: { list: vi.fn() } },
}));

function renderFeed() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ActivityFeed project={fixtures.project} />
    </QueryClientProvider>,
  );
  return queryClient;
}

const lines = () =>
  within(screen.getByRole("list", { name: "Recent activity" }))
    .getAllByRole("listitem")
    .map((line) => line.textContent ?? "");

beforeEach(() => {
  vi.mocked(api.projects.events).mockResolvedValue(fixtures.page(fixtures.events));
  vi.mocked(api.members.list).mockResolvedValue(fixtures.page(fixtures.members));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the activity feed", () => {
  it("says who did what, newest first, and links to the deployments", async () => {
    renderFeed();
    await screen.findByRole("list", { name: "Recent activity" });
    expect(lines()[0]).toContain("Lift assistant suggests adding a database");
    fireEvent.click(screen.getByRole("button", { name: /^Show \d+ more$/ }));
    expect(lines().some((line) => line.includes("kwame-asante joined as editor"))).toBe(true);
    const failed = screen.getByRole("link", { name: "web failed to deploy" });
    expect(failed.getAttribute("href")).toMatch(
      new RegExp(`^/p/${fixtures.project.id}/deployments/dep_`),
    );
    expect(screen.getByText("Live")).toBeTruthy();
  });

  it("puts an event from the project's stream at the top as it happens", async () => {
    const queryClient = renderFeed();
    await screen.findByRole("list", { name: "Recent activity" });
    const [editor] = fixtures.members.filter((member) => member.role === "editor");
    const deployment = fixtures.deployments.web[0];
    act(() =>
      applyProjectEvent(queryClient, {
        id: "evt_zzzzzzzzzzzzzzzzzzzzzzzz",
        projectId: fixtures.project.id,
        actorType: "user",
        actorId: editor?.userId ?? null,
        createdAt: new Date().toISOString(),
        type: "deployment.created",
        data: deployment,
      } as ProjectEvent),
    );
    // The cache tells its subscribers asynchronously.
    await waitFor(() => expect(lines()[0]).toContain("kwame-asante started a deploy of web"));
    expect(lines()[0]).toContain("just now");
  });

  it("shows the newest ten lines, and the rest on request", async () => {
    renderFeed();
    await screen.findByRole("list", { name: "Recent activity" });
    expect(lines()).toHaveLength(10);
    const more = screen.getByRole("button", { name: /^Show \d+ more$/ });
    const hidden = Number(more.textContent?.match(/\d+/)?.[0]);
    fireEvent.click(more);
    expect(lines()).toHaveLength(10 + hidden);
    expect(screen.queryByRole("button", { name: /more$/ })).toBeNull();
  });

  it("says so when nothing has happened yet", async () => {
    vi.mocked(api.projects.events).mockResolvedValue(fixtures.page([]));
    renderFeed();
    expect(await screen.findByText(/^Nothing yet\./)).toBeTruthy();
  });
});
