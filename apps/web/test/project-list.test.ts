import type { ProjectListItem } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { describe, expect, it } from "vitest";
import { arrangeProjects, initials, lastActivity } from "@/lib/project-list";

function project(name: string, createdAt: string, deployedAt: string | null): ProjectListItem {
  const base = fixtures.projectListItem;
  return {
    ...base,
    id: `prj_${name.padEnd(24, "x").slice(0, 24)}`,
    name,
    createdAt,
    services: [{ id: base.services[0]?.id ?? "", name: `${name}-web`, status: "active" }],
    databases: [],
    latestDeployment:
      deployedAt && base.latestDeployment
        ? { ...base.latestDeployment, createdAt: deployedAt }
        : null,
  };
}

const shop = project("shop", "2026-11-10T00:00:00Z", "2026-11-18T00:00:00Z");
const blog = project("blog", "2026-11-12T00:00:00Z", null);
const api = project("api", "2026-11-01T00:00:00Z", "2026-11-19T00:00:00Z");
const all = [shop, blog, api];

describe("arrangeProjects", () => {
  it("sorts by recent activity: the newest deploy, or creation for a project never deployed", () => {
    expect(arrangeProjects(all, "", "activity").map((p) => p.name)).toEqual([
      "api",
      "shop",
      "blog",
    ]);
    expect(lastActivity(blog)).toBe(blog.createdAt);
  });

  it("sorts by name, and by newest", () => {
    expect(arrangeProjects(all, "", "name").map((p) => p.name)).toEqual(["api", "blog", "shop"]);
    expect(arrangeProjects(all, "", "newest").map((p) => p.name)).toEqual(["blog", "shop", "api"]);
  });

  it("searches project, service and database names, ignoring case and spaces", () => {
    expect(arrangeProjects(all, "  SHOP ", "name").map((p) => p.name)).toEqual(["shop"]);
    expect(arrangeProjects(all, "blog-web", "name").map((p) => p.name)).toEqual(["blog"]);
    const withDatabase = { ...api, databases: fixtures.projectListItem.databases };
    expect(arrangeProjects([withDatabase, shop], "main-db", "name")).toEqual([withDatabase]);
    expect(arrangeProjects(all, "nothing", "name")).toEqual([]);
  });

  it("doesn't reorder the list it was given", () => {
    const given = [...all];
    arrangeProjects(given, "", "name");
    expect(given).toEqual(all);
  });
});

describe("initials", () => {
  it("takes two words' first letters, or a single word's first two", () => {
    expect(initials("Demo shop")).toBe("DS");
    expect(initials("portfolio")).toBe("PO");
    expect(initials("  a  ")).toBe("A");
  });
});
