"use client";

import type { Deployment } from "@lift/shared";
import { GitBranchIcon, UsersIcon } from "lucide-react";
import { STATUS_STYLES, StatusDot } from "@/components/status-badge";
import { cn } from "@/lib/utils";
import type { Connection } from "./live-file";
import type { CursorInfo } from "./monaco-pane";

const LANGUAGES: Record<string, string> = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  json: "JSON",
  markdown: "Markdown",
  css: "CSS",
  html: "HTML",
  python: "Python",
  sql: "SQL",
  yaml: "YAML",
  dockerfile: "Dockerfile",
  shell: "Shell",
  plaintext: "Plain text",
};

const CONNECTION_LABEL: Record<Connection, string> = {
  connecting: "Connecting…",
  connected: "Live",
  disconnected: "Reconnecting…",
};

/**
 * The bar along the bottom of the editor (UI-03): branch and commit, where the cursor is, the
 * file's language, indentation and line endings, how many people are here, the connection, and
 * the service's latest deployment with a link to the live site.
 */
export function EditorStatusBar({
  branch,
  sha,
  cursor,
  people,
  connection,
  deployment,
  liveUrl,
  onOpenDeploy,
}: {
  branch?: string;
  sha?: string;
  cursor: CursorInfo | null;
  people: number;
  connection?: Connection;
  deployment?: Deployment;
  liveUrl?: string;
  onOpenDeploy?: () => void;
}) {
  const item = "flex shrink-0 items-center gap-1.5 px-2";
  return (
    <footer className="ground-bar flex h-7 shrink-0 items-center overflow-x-auto border-t font-mono text-[0.7rem] text-muted-foreground">
      {branch ? (
        <span className={item} title={sha ? `Branch ${branch} at ${sha}` : `Branch ${branch}`}>
          <GitBranchIcon className="size-3" aria-hidden="true" />
          <span className="text-foreground">{branch}</span>
          {sha ? <span>{sha.slice(0, 7)}</span> : null}
        </span>
      ) : null}
      {connection ? (
        <span className={item}>
          <span
            className={cn(
              "size-1.5 rounded-full",
              connection === "connected"
                ? "bg-(--status-active)"
                : "animate-pulse bg-(--status-building)",
            )}
          />
          {CONNECTION_LABEL[connection]}
        </span>
      ) : null}
      {deployment ? (
        <button
          type="button"
          onClick={onOpenDeploy}
          className={cn(item, "rounded hover:bg-muted hover:text-foreground")}
          title="The latest deployment"
        >
          <StatusDot status={deployment.status} />
          {STATUS_STYLES[deployment.status].label}
          <span>{deployment.commitSha.slice(0, 7)}</span>
        </button>
      ) : null}
      {liveUrl ? (
        <a
          href={liveUrl}
          target="_blank"
          rel="noreferrer"
          className={cn(item, "rounded hover:bg-muted hover:text-foreground")}
        >
          {new URL(liveUrl).host}
        </a>
      ) : null}

      <span className="ml-auto" />
      {people > 0 ? (
        <span className={item}>
          <UsersIcon className="size-3" aria-hidden="true" />
          {people === 1 ? "Just you" : `${people} here`}
        </span>
      ) : null}
      {cursor ? (
        <>
          <span className={item}>
            Ln {cursor.line}, Col {cursor.column}
            {cursor.selected > 0 ? ` (${cursor.selected} selected)` : ""}
          </span>
          <span className={item}>
            {cursor.insertSpaces ? "Spaces" : "Tab size"}: {cursor.tabSize}
          </span>
          <span className={item}>{cursor.eol}</span>
          <span className={item}>{LANGUAGES[cursor.language] ?? cursor.language}</span>
        </>
      ) : null}
    </footer>
  );
}
