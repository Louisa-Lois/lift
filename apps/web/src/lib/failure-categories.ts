import type { FailureCategory } from "@lift/shared";

/** Each failure category in words: the diagnosis card and the project's activity feed. */
export const CATEGORY: Record<FailureCategory, string> = {
  missing_env_var: "Missing variable",
  wrong_port: "Wrong port",
  wrong_start_command: "Wrong start command",
  wrong_build_command: "Wrong build command",
  node_version: "Node version",
  python_version: "Python version",
  missing_dependency: "Missing dependency",
  lockfile_mismatch: "Lockfile mismatch",
  healthcheck_timeout: "Health check timeout",
  out_of_memory: "Out of memory",
  code_error: "Code error",
  unknown: "Unclear",
};
