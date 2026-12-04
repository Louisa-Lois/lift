"use client";

import { ChevronDownIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fileName, type Person, presenceVar } from "@/lib/editor-files";
import { cn } from "@/lib/utils";
import { FileTypeIcon } from "./file-tree";

/**
 * The open files (FE-13, UI-03): a tab each, with a dot when it changed and the faces of anyone
 * else in it. Drag a tab to move it; middle-click or × closes it; "All open files" lists them when
 * they don't fit. Under the tabs, the active file's path.
 */
export function EditorTabs({
  tabs,
  active,
  changed,
  peopleByPath,
  onSelect,
  onClose,
  onReorder,
}: {
  tabs: string[];
  active: string | null;
  changed: ReadonlySet<string>;
  peopleByPath: Record<string, Person[]>;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
  onReorder: (tabs: string[]) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  // The tab under the pointer, and which half of it: dropping on the right half goes after it, so
  // a tab can move one place right, and reach the last place.
  const [over, setOver] = useState<{ path: string; after: boolean } | null>(null);

  function drop(target: string, after: boolean) {
    if (!dragging || dragging === target) return;
    const rest = tabs.filter((tab) => tab !== dragging);
    rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, dragging);
    if (rest.join("\n") !== tabs.join("\n")) onReorder(rest);
  }

  if (tabs.length === 0) return null;
  const parts = active ? active.split("/") : [];
  const crumbs = parts.map((part, index) => ({
    part,
    path: parts.slice(0, index + 1).join("/"),
    first: index === 0,
    last: index === parts.length - 1,
  }));

  return (
    <div className="ground-bar shrink-0 border-b">
      <div className="flex items-stretch">
        <div role="tablist" aria-label="Open files" className="flex min-w-0 flex-1 overflow-x-auto">
          {tabs.map((path) => {
            const people = peopleByPath[path] ?? [];
            const isActive = path === active;
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions: dragging to reorder is a pointer extra; the tabs work fully by keyboard without it
              <div
                key={path}
                draggable
                onDragStart={(event) => {
                  setDragging(path);
                  event.dataTransfer.effectAllowed = "move";
                  // Firefox starts a drag only once it carries some data.
                  event.dataTransfer.setData("text/plain", path);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  const box = event.currentTarget.getBoundingClientRect();
                  const after = event.clientX > box.left + box.width / 2;
                  setOver((current) =>
                    current?.path === path && current.after === after ? current : { path, after },
                  );
                }}
                onDragLeave={() => setOver((current) => (current?.path === path ? null : current))}
                onDrop={(event) => {
                  event.preventDefault();
                  drop(path, over?.path === path && over.after);
                  setDragging(null);
                  setOver(null);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setOver(null);
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) onClose(path);
                }}
                data-dragging={dragging === path || undefined}
                data-drop-before={
                  (over?.path === path && !over.after && dragging !== path) || undefined
                }
                data-drop-after={
                  (over?.path === path && over.after && dragging !== path) || undefined
                }
                className={cn(
                  "ground-tab group flex shrink-0 items-center gap-1 border-r font-mono text-xs transition-colors",
                  isActive
                    ? "bg-background text-foreground shadow-[inset_0_2px_0_var(--primary)]"
                    : "text-muted-foreground hover:bg-background/60",
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  title={path}
                  onClick={() => onSelect(path)}
                  className="flex items-center gap-1.5 py-2 pr-1 pl-3"
                >
                  <FileTypeIcon path={path} />
                  {fileName(path)}
                  {changed.has(path) ? (
                    <span
                      role="img"
                      aria-label="Changed"
                      className="inline-block size-1.5 rounded-full bg-(--status-building)"
                    />
                  ) : null}
                </button>
                {people.length > 0 ? (
                  <span
                    role="img"
                    aria-label={`Also here: ${people.map((p) => p.user.name).join(", ")}`}
                    className="flex -space-x-1"
                  >
                    {people.slice(0, 3).map(({ user, typing }) => (
                      <span
                        key={user.id}
                        title={`${user.name}${typing ? " is typing" : ""}`}
                        className={cn(
                          "grid size-4 place-items-center rounded-full font-sans font-semibold text-[0.5rem] text-background ring-1 ring-background",
                          typing && "ground-typing",
                        )}
                        style={{ background: presenceVar(user.color) }}
                      >
                        {user.name.slice(0, 1).toUpperCase()}
                      </span>
                    ))}
                  </span>
                ) : null}
                <button
                  type="button"
                  aria-label={`Close ${fileName(path)}`}
                  onClick={() => onClose(path)}
                  className={cn(
                    "mr-1 rounded p-1 hover:bg-muted hover:text-foreground",
                    !isActive && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                  )}
                >
                  <XIcon className="size-3" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
        {tabs.length > 1 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="All open files"
                className="my-auto mr-1 shrink-0"
              >
                <ChevronDownIcon aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="zone-ground font-mono text-xs">
              {tabs.map((path) => (
                <DropdownMenuItem key={path} onSelect={() => onSelect(path)}>
                  <FileTypeIcon path={path} />
                  {path}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {active ? (
        <nav
          aria-label="Path"
          className="flex items-center gap-0.5 overflow-x-auto bg-background px-3 py-1 font-mono text-[0.7rem] text-muted-foreground"
        >
          {crumbs.map((crumb) => (
            <span key={crumb.path} className="flex shrink-0 items-center gap-0.5">
              {crumb.first ? null : <ChevronRightIcon className="size-3" aria-hidden="true" />}
              <span className={cn(crumb.last && "text-foreground")}>{crumb.part}</span>
            </span>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
