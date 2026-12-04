import * as fixtures from "@lift/shared/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectSettings } from "@/components/project-settings";
import { api } from "@/lib/api";

// Project settings (FE-11, UI-03): rename, members, and delete for the owner.

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("@/lib/hooks/use-project-events", () => ({ useProjectEvents: () => undefined }));
vi.mock("@/lib/api", () => ({
  api: {
    projects: { get: vi.fn(), update: vi.fn(), delete: vi.fn(), list: vi.fn() },
    members: { list: vi.fn() },
  },
}));

const project = fixtures.project;

function renderSettings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ProjectSettings projectId={project.id} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.members.list).mockResolvedValue(fixtures.page(fixtures.members));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("project settings", () => {
  it("renames the project", async () => {
    vi.mocked(api.projects.get).mockResolvedValue({ ...project, role: "owner" } as never);
    vi.mocked(api.projects.update).mockResolvedValue({ ...project, name: "Shop" } as never);
    renderSettings();
    const input = await screen.findByLabelText("Project name");
    fireEvent.change(input, { target: { value: " Shop " } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() =>
      expect(api.projects.update).toHaveBeenCalledWith(project.id, { name: "Shop" }),
    );
  });

  it("lets only the owner delete, after typing the name", async () => {
    vi.mocked(api.projects.get).mockResolvedValue({ ...project, role: "owner" } as never);
    vi.mocked(api.projects.delete).mockResolvedValue(undefined);
    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Delete project" }));
    const confirm = screen.getAllByRole("button", { name: "Delete project" }).at(-1);
    expect(confirm).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByRole("textbox", { name: /type/i }), {
      target: { value: project.name },
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Delete project" }).at(-1) as Element);
    await waitFor(() => expect(api.projects.delete).toHaveBeenCalledWith(project.id));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/projects"));
  });

  it("shows viewers the name without a form or a delete button", async () => {
    vi.mocked(api.projects.get).mockResolvedValue({ ...project, role: "viewer" } as never);
    renderSettings();
    expect(await screen.findByText("Viewers can't rename the project.")).toBeTruthy();
    expect(screen.queryByLabelText("Project name")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete project" })).toBeNull();
  });
});
