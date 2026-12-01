"use client";

import type { LogEntry, Service } from "@lift/shared";
import { DownloadIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { LogViewer } from "@/components/log-viewer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/lib/hooks/use-github";
import { RUNTIME_LINES, useServiceLogSearch, useServiceLogs } from "@/lib/hooks/use-service-logs";

/** One line per log line, its time first: what Copy and Download give you. */
export function logText(lines: readonly LogEntry[]): string {
  return lines.map((line) => `${line.ts} ${line.line}`).join("\n");
}

function matches(count: number): string {
  if (count === 0) return "No matches";
  if (count >= RUNTIME_LINES) return `The newest ${RUNTIME_LINES} matches`;
  return count === 1 ? "1 match" : `${count} matches`;
}

/**
 * The service panel's Logs tab (FE-09): what the running app prints, live, with search over the
 * last 20,000 lines (BE-12), Copy and Download .log. Searching shows the matches instead of the
 * live tail; clearing the box goes back to it.
 */
export function ServiceLogs({ service }: { service: Service }) {
  const [typed, setTyped] = useState("");
  const query = useDebouncedValue(typed.trim(), 300);
  const live = useServiceLogs(service.id);
  const search = useServiceLogSearch(service.id, query);
  const searching = query !== "";
  const lines = searching ? (search.data?.data ?? []) : live.lines;

  function download() {
    const url = URL.createObjectURL(new Blob([`${logText(lines)}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${service.name}-runtime.log`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <div className="relative flex-1">
          <SearchIcon
            className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-2.5 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="Search the last 20,000 lines"
            aria-label="Search the logs"
            className="pl-8"
          />
        </div>
        <CopyButton value={() => logText(lines)} label="Copy these lines" />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={download}
          disabled={lines.length === 0}
          aria-label="Download as a .log file"
        >
          <DownloadIcon />
        </Button>
      </div>
      <p className="min-h-4 text-muted-foreground text-xs" aria-live="polite">
        {searching
          ? search.isPending
            ? "Searching…"
            : search.isError
              ? "The search didn't work. Try again."
              : matches(lines.length)
          : live.state === "live"
            ? "Live: lines appear as the app prints them."
            : null}
      </p>
      <LogViewer
        lines={lines}
        state={searching ? (search.isPending ? "connecting" : "ended") : live.state}
        emptyText={
          searching
            ? `No line contains “${query}”.`
            : "Nothing yet. What the app prints shows up here while it runs."
        }
      />
    </div>
  );
}
