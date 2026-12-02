import type { ProjectListItem } from "@lift/shared";

export type ProjectSort = "activity" | "name" | "newest";

/** When a project last changed: its newest deployment, or its creation. */
export const lastActivity = (project: ProjectListItem) =>
  project.latestDeployment?.createdAt ?? project.createdAt;

/** Whether a project, one of its services or one of its databases has the search in its name. */
function matches(project: ProjectListItem, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  const names = [
    project.name,
    ...project.services.map((service) => service.name),
    ...project.databases.map((database) => database.name),
  ];
  return names.some((name) => name.toLowerCase().includes(needle));
}

/** /projects' search and sort (UI-03): the projects to show, in order. */
export function arrangeProjects(
  projects: ProjectListItem[],
  search: string,
  sort: ProjectSort,
): ProjectListItem[] {
  const found = projects.filter((project) => matches(project, search));
  return found.sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name);
    if (sort === "newest") return b.createdAt.localeCompare(a.createdAt);
    return lastActivity(b).localeCompare(lastActivity(a));
  });
}

/** Up to two initials for a project's mark: "Demo shop" is DS. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0]?.[0]}${words[1]?.[0]}` : name.trim().slice(0, 2);
  return letters.toUpperCase();
}
