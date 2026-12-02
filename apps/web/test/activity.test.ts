import type { ProjectEvent } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { describe, expect, it } from "vitest";
import { type ActivityContext, actorName, describeEvent } from "@/lib/activity";

const names = new Map(fixtures.project.services.map((s) => [s.id, s.name]));
const logins = new Map(fixtures.members.map((m) => [m.userId, m.user.login]));
const context: ActivityContext = {
  serviceName: (id) => names.get(id) ?? "a deleted service",
  userLogin: (id) => logins.get(id),
};
const lines = fixtures.events.flatMap((event) => {
  const item = describeEvent(event, context);
  return item ? [{ event, item }] : [];
});
const titles = lines.map(({ item }) => item.title);
const of = <T extends ProjectEvent["type"]>(type: T) =>
  fixtures.events.find((event): event is Extract<ProjectEvent, { type: T }> => event.type === type);

describe("describeEvent", () => {
  it("gives every line of the demo project's history a sentence, and a link where there's a page", () => {
    expect(lines.length).toBeGreaterThan(15);
    for (const { item } of lines) {
      expect(item.title.trim()).not.toBe("");
      if (item.href) expect(item.href).toMatch(/^\/p\/prj_/);
    }
  });

  it("names who did it: a member by login, the assistant, or Lift itself", () => {
    expect(titles).toContain("ama-owusu started a deploy of api");
    expect(titles).toContain("Lift assistant set RAILPACK_NODE_VERSION on web");
    expect(titles).toContain("Lift set DATABASE_URL on web");
    const fromStranger = {
      ...fixtures.events[0],
      actorType: "user",
      actorId: "usr_aaaaaaaaaaaaaaaaaaaaaaaa",
    };
    expect(actorName(fromStranger as ProjectEvent, context)).toBe("A member");
  });

  it("says what a deployment became, with the build's own error when it failed", () => {
    expect(titles).toContain("api is live");
    const failed = lines.find(({ item }) => item.title === "web failed to deploy");
    expect(failed?.item.tone).toBe("failed");
    expect(failed?.item.detail).toContain("Node.js >=20.9.0");
    expect(failed?.item.href).toMatch(/\/deployments\/dep_/);
  });

  it("leaves out deployments that a newer one replaced", () => {
    const superseded = fixtures.events.filter(
      (event) => event.type === "deployment.status_changed" && event.data.status === "superseded",
    );
    expect(superseded.length).toBeGreaterThan(0);
    for (const event of superseded) expect(describeEvent(event, context)).toBeNull();
  });

  it("names variable keys only, which is all an event carries", () => {
    const event = of("variables.changed");
    if (!event) throw new Error("the fixture has a variables.changed event");
    const many = { ...event, data: { ...event.data, keys: ["A", "B", "C", "D", "E"] } };
    // The newest variables.changed in the history is the assistant fixing the Node version.
    expect(describeEvent(many, context)?.title).toBe(
      "Lift assistant set A, B, C and 2 more on web",
    );
  });

  it("tells members joining, databases appearing and the assistant's suggestions apart", () => {
    expect(titles).toContain("kwame-asante joined as editor");
    expect(titles).toContain("ama-owusu added Postgres database main-db");
    expect(titles).toContain("main-db is ready");
    expect(titles).toContain("Lift assistant suggests adding a database");
    expect(titles.some((title) => title.endsWith("from the editor"))).toBe(true);
  });
});
