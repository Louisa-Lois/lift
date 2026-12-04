"use client";

import { SearchIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fileName } from "@/lib/editor-files";
import { cn } from "@/lib/utils";
import { FileTypeIcon } from "./file-tree";

/** ⌘ on a Mac, Ctrl elsewhere. */
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = MAC ? "⌘" : "Ctrl+";

/** Every letter of the query, in order, somewhere in the text: the usual "fuzzy" match. */
function score(text: string, query: string): number | null {
  if (!query) return 0;
  const haystack = text.toLowerCase();
  let position = -1;
  let gaps = 0;
  for (const char of query.toLowerCase()) {
    const next = haystack.indexOf(char, position + 1);
    if (next === -1) return null;
    gaps += next - position - 1;
    position = next;
  }
  // Prefer matches in the file's name, then tighter ones.
  return gaps - (fileName(haystack).includes(query.toLowerCase()) ? 1000 : 0);
}

interface Item {
  id: string;
  label: string;
  detail?: string;
  icon?: ReactNode;
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}

/** A searchable list in a dialog: arrows move, Enter runs, Escape closes. */
function Palette({
  open,
  onOpenChange,
  title,
  placeholder,
  items,
  empty,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  placeholder: string;
  items: Item[];
  empty: string;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const shown = useMemo(
    () =>
      items
        .map((item) => ({ item, rank: score(`${item.detail ?? ""}/${item.label}`, query.trim()) }))
        .filter((entry): entry is { item: Item; rank: number } => entry.rank !== null)
        .sort((a, b) => a.rank - b.rank)
        .slice(0, 50)
        .map((entry) => entry.item),
    [items, query],
  );
  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
    }
  }, [open]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  function run(item: Item | undefined) {
    if (!item || item.disabled) return;
    onOpenChange(false);
    item.run();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="zone-ground top-[18%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{placeholder}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 border-b px-4">
          <SearchIcon className="size-4 text-muted-foreground" aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setIndex((i) => Math.min(i + 1, shown.length - 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                run(shown[index]);
              }
            }}
            placeholder={placeholder}
            aria-label={title}
            aria-controls="palette-list"
            aria-activedescendant={shown[index] ? `palette-${shown[index]?.id}` : undefined}
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div
          ref={list}
          id="palette-list"
          role="listbox"
          aria-label={title}
          className="max-h-80 overflow-y-auto p-1.5"
        >
          {shown.length === 0 ? (
            <p className="px-3 py-6 text-center text-muted-foreground text-sm">{empty}</p>
          ) : (
            shown.map((item, i) => (
              <div
                key={item.id}
                id={`palette-${item.id}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === index}
                aria-disabled={item.disabled || undefined}
                data-index={i}
                onMouseMove={() => setIndex(i)}
                onClick={() => run(item)}
                onKeyDown={() => undefined}
                className={cn(
                  "flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm",
                  i === index && "bg-primary/12",
                  item.disabled && "cursor-not-allowed opacity-50",
                )}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
                {item.detail ? (
                  <span className="truncate font-mono text-muted-foreground text-xs">
                    {item.detail}
                  </span>
                ) : null}
                {item.shortcut ? (
                  <kbd className="ml-auto shrink-0 rounded border bg-muted px-1.5 font-mono text-[0.65rem] text-muted-foreground">
                    {item.shortcut}
                  </kbd>
                ) : null}
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** ⌘P: go to any file by typing part of its name. */
export function QuickOpen({
  open,
  onOpenChange,
  paths,
  onOpen,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paths: string[];
  onOpen: (path: string) => void;
}) {
  const items = useMemo(
    () =>
      paths.map((path) => ({
        id: path.replace(/[^a-z0-9]/gi, "-"),
        label: fileName(path),
        detail: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined,
        icon: <FileTypeIcon path={path} />,
        run: () => onOpen(path),
      })),
    [paths, onOpen],
  );
  return (
    <Palette
      open={open}
      onOpenChange={onOpenChange}
      title="Go to file"
      placeholder="Type a file's name"
      items={items}
      empty="No files match."
    />
  );
}

export interface Command {
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}

/** ⇧⌘P: every action in the editor, searchable. */
export function CommandMenu({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: Command[];
}) {
  return (
    <Palette
      open={open}
      onOpenChange={onOpenChange}
      title="Commands"
      placeholder="Type a command"
      items={commands}
      empty="No commands match."
    />
  );
}

const SHORTCUTS: [string, string][] = [
  [`${MOD}P`, "Go to file"],
  [`⇧${MOD}P`, "All commands"],
  [`${MOD}I`, "Edit with AI (on the selection)"],
  [`${MOD}F`, "Find in the file"],
  // Monaco's own keys: ⌥⌘F on a Mac (⌘H hides the browser there), Ctrl+H elsewhere.
  [MAC ? "⌥⌘F" : "Ctrl+H", "Find and replace"],
  [`${MOD}/`, "Comment or uncomment the line"],
  [`${MOD}Z`, "Undo"],
  [`⇧${MOD}Z`, "Redo"],
  ["Alt+↑ / ↓", "Move the line up or down"],
  [`${MOD}D`, "Select the next match"],
  ["?", "These shortcuts"],
  ["Esc", "Stop following someone"],
];

/** "?": every keyboard shortcut in one place. */
export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="zone-ground sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Everything in the editor works from the keyboard.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
          {SHORTCUTS.map(([keys, action]) => (
            <div key={keys} className="contents">
              <dt>
                <kbd className="rounded-md border bg-muted px-2 py-0.5 font-mono text-xs">
                  {keys}
                </kbd>
              </dt>
              <dd className="text-muted-foreground">{action}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
