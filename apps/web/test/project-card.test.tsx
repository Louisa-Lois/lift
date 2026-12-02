import type { ProjectListItem } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProjectCard } from "@/components/project-card";
import { STATUS_STYLES } from "@/components/status-badge";

afterEach(cleanup);

const now = Date.parse("2026-11-19T12:00:00Z");
const project = fixtures.projectListItem;

describe("ProjectCard", () => {
  it("names each service's status in text, so colour is never the only signal", () => {
    render(<ProjectCard project={project} now={now} />);
    const list = screen.getByRole("list", { name: "Services and databases" });
    for (const service of project.services) {
      const row = within(list).getByText(service.name).closest("li");
      const label = service.status ? STATUS_STYLES[service.status].label : "Not deployed";
      expect(row?.textContent).toContain(label);
    }
    expect(screen.getByRole("link").getAttribute("href")).toBe(`/p/${fixtures.project.id}`);
  });

  it("counts the services and databases, and lists each database with its type", () => {
    render(<ProjectCard project={project} now={now} />);
    expect(screen.getByText("2 services · 1 database")).toBeTruthy();
    const row = screen.getByText(fixtures.database.name).closest("li");
    expect(row?.textContent).toContain("Postgres");
  });

  it("shows the commit the project last deployed, and when", () => {
    const latest = project.latestDeployment;
    if (!latest) throw new Error("the fixture has a latest deployment");
    render(<ProjectCard project={project} now={now} />);
    const footer = screen.getByRole("article").querySelector("footer");
    expect(footer?.textContent).toContain(latest.commitSha.slice(0, 7));
    expect(footer?.textContent).toContain(latest.commitMessage?.split("\n")[0] ?? "");
    expect(footer?.textContent).toContain("ago");
  });

  it("lists four services, then says how many more there are", () => {
    const many: ProjectListItem = {
      ...project,
      services: ["web", "api", "worker", "cron", "admin", "docs"].map((name, index) => ({
        id: `svc_${String(index).padStart(24, "0")}`,
        name,
        status: "active" as const,
      })),
    };
    render(<ProjectCard project={many} now={now} />);
    expect(screen.queryByText("admin")).toBeNull();
    expect(screen.getByText("and 2 more")).toBeTruthy();
  });

  it("says when a project has nothing yet", () => {
    render(
      <ProjectCard
        project={{
          ...project,
          services: [],
          databases: [],
          lastDeployedAt: null,
          latestDeployment: null,
        }}
        now={now}
      />,
    );
    expect(screen.getByText("No services yet")).toBeTruthy();
    expect(screen.getByText("Not deployed yet")).toBeTruthy();
    expect(screen.getByText("0 services · 0 databases")).toBeTruthy();
  });

  it("shows your role on projects you don't own", () => {
    render(<ProjectCard project={{ ...project, role: "viewer" }} now={now} />);
    expect(screen.getByText("Viewer")).toBeTruthy();
  });
});
