/** Every TanStack Query key, from one place (docs/prd/02-frontend.md, "Talking to the API"). */
export const queryKeys = {
  me: ["me"] as const,
  /** `GET /health`, for the sidebar's status line. */
  health: ["health"] as const,
  projects: ["projects"] as const,
  project: (projectId: string) => ["project", projectId] as const,
  /** Not under `project`: invalidating the project on every event would refetch the feed. */
  activity: (projectId: string) => ["activity", projectId] as const,
  service: (serviceId: string) => ["service", serviceId] as const,
  deployments: (serviceId: string) => ["deployments", serviceId] as const,
  deployment: (deploymentId: string) => ["deployment", deploymentId] as const,
  variables: (serviceId: string) => ["variables", serviceId] as const,
  /** Under `variables`, so invalidating a service's variables refetches these too. */
  revealedVariables: (serviceId: string) => ["variables", serviceId, "revealed"] as const,
  databases: (projectId: string) => ["databases", projectId] as const,
  domains: (serviceId: string) => ["domains", serviceId] as const,
  /** A service's metrics over one window (BE-13). */
  metrics: (serviceId: string, window: string) => ["metrics", serviceId, window] as const,
  usage: (projectId: string) => ["usage", projectId] as const,
  tokens: ["tokens"] as const,
  members: (projectId: string) => ["members", projectId] as const,
  plan: (planId: string) => ["plan", planId] as const,
  diagnosis: (deploymentId: string) => ["diagnosis", deploymentId] as const,
  /** Your newest Ask Lift conversation in a project. */
  agentConversation: (projectId: string) => ["agent-conversation", projectId] as const,
  editorTree: (serviceId: string) => ["editor", "tree", serviceId] as const,
  editorChanges: (serviceId: string) => ["editor", "changes", serviceId] as const,
  githubRepos: (query: string) => ["github", "repos", query] as const,
  githubBranches: (owner: string, repo: string) => ["github", "branches", owner, repo] as const,
};
