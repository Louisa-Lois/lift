"use client";

import {
  BracesIcon,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  DatabaseIcon,
  FileCode2Icon,
  FileIcon,
  FileTextIcon,
  FileX2Icon,
  FolderIcon,
  FolderOpenIcon,
  ImageIcon,
  KeyRoundIcon,
  MoreHorizontalIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fileName, fileProblem, type Person, presenceVar, type TreeNode } from "@/lib/editor-files";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

/** A file's icon and its colour from the kit, by its extension. */
export function FileTypeIcon({ path, className }: { path: string; className?: string }) {
  const name = fileName(path).toLowerCase();
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  const [Icon, colour] = name.startsWith(".env")
    ? ([KeyRoundIcon, "text-(--status-building)"] as const)
    : ["js", "jsx", "ts", "tsx", "mjs", "cjs", "py", "go", "rb", "java", "rs"].includes(ext)
      ? ([FileCode2Icon, "text-primary"] as const)
      : ["json", "yaml", "yml", "toml"].includes(ext)
        ? ([BracesIcon, "text-(--status-deploying)"] as const)
        : ["md", "txt", "mdx"].includes(ext)
          ? ([FileTextIcon, "text-muted-foreground"] as const)
          : ["sql", "prisma"].includes(ext)
            ? ([DatabaseIcon, "text-(--status-active)"] as const)
            : ["png", "jpg", "jpeg", "gif", "svg", "ico", "webp"].includes(ext)
              ? ([ImageIcon, "text-(--status-queued)"] as const)
              : ([FileIcon, "text-muted-foreground"] as const);
  return <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", colour, className)} />;
}

/** Small faces for who has a file open. */
function PeopleDots({ people }: { people: Person[] }) {
  if (people.length === 0) return null;
  return (
    <span
      className="ml-auto flex shrink-0 -space-x-1"
      aria-hidden="true"
      title={`Open by ${people.map((p) => p.user.name).join(", ")}`}
    >
      {people.slice(0, 3).map(({ user }) => (
        <span
          key={user.id}
          title={user.name}
          className="size-2 rounded-full ring-1 ring-background"
          style={{ background: presenceVar(user.color) }}
        />
      ))}
    </span>
  );
}

function flatten(nodes: TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) => (node.children ? flatten(node.children) : [node]));
}

/**
 * The service's files, from its root directory (FE-13, UI-03): filter them, see the open ones at
 * the top, which files changed and who's in which. Folders open and close; a file opens in a tab.
 * Files the editor can't open stay listed, dimmed, with the reason as their title.
 */
export function FileTree({
  nodes,
  active,
  onOpen,
  openFiles = [],
  onClose,
  changed = new Set(),
  peopleByPath = {},
  footer,
}: {
  nodes: TreeNode[];
  active: string | null;
  onOpen: (path: string) => void;
  openFiles?: string[];
  onClose?: (path: string) => void;
  changed?: ReadonlySet<string>;
  /** Everyone else in each open file. */
  peopleByPath?: Record<string, Person[]>;
  footer?: ReactNode;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [filter, setFilter] = useState("");
  const toggle = (path: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  const query = filter.trim().toLowerCase();
  const matches = useMemo(
    () => (query ? flatten(nodes).filter((node) => node.path.toLowerCase().includes(query)) : []),
    [nodes, query],
  );
  // A folder shows a dot when anything inside it changed.
  const changedFolders = useMemo(() => {
    const folders = new Set<string>();
    for (const path of changed) {
      const parts = path.split("/");
      for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
    }
    return folders;
  }, [changed]);

  function fileRow(node: TreeNode, indent: number, showPath = false) {
    const problem = node.file ? fileProblem(node.file) : null;
    const title =
      problem === "binary"
        ? "Can't edit binary files"
        : problem === "too-large"
          ? `Too large to edit here (${formatBytes(node.file?.size ?? 0)})`
          : node.path;
    return (
      <li key={node.path}>
        <button
          type="button"
          title={title}
          aria-current={active === node.path ? "true" : undefined}
          onClick={() => onOpen(node.path)}
          style={{ paddingLeft: `${indent}rem` }}
          className={cn(
            "group flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left hover:bg-muted",
            active === node.path && "bg-primary/12 text-foreground",
            problem && "text-muted-foreground",
          )}
        >
          {problem ? (
            <FileX2Icon aria-hidden="true" className="size-3.5 shrink-0" />
          ) : (
            <FileTypeIcon path={node.path} />
          )}
          <span className="min-w-0 truncate">
            {node.name}
            {showPath && node.path.includes("/") ? (
              <span className="ml-1.5 text-muted-foreground">
                {node.path.slice(0, node.path.lastIndexOf("/"))}
              </span>
            ) : null}
          </span>
          <PeopleDots people={peopleByPath[node.path] ?? []} />
          {changed.has(node.path) ? (
            <span
              aria-hidden="true"
              title="Changed since the last commit"
              className={cn(
                "size-1.5 shrink-0 rounded-full bg-(--status-building)",
                !peopleByPath[node.path]?.length && "ml-auto",
              )}
            />
          ) : null}
        </button>
      </li>
    );
  }

  function render(list: TreeNode[], depth: number): ReactNode {
    return list.map((node) => {
      if (!node.children) return fileRow(node, 1.4 + depth * 0.75);
      const expanded = open.has(node.path);
      return (
        <li key={node.path}>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => toggle(node.path)}
            style={{ paddingLeft: `${0.5 + depth * 0.75}rem` }}
            className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ChevronRightIcon
              aria-hidden="true"
              className={cn("size-3.5 shrink-0 transition-transform", expanded && "rotate-90")}
            />
            {expanded ? (
              <FolderOpenIcon aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
            ) : (
              <FolderIcon aria-hidden="true" className="size-3.5 shrink-0" />
            )}
            <span className="truncate">{node.name}</span>
            {changedFolders.has(node.path) ? (
              <span
                aria-hidden="true"
                className="ml-auto size-1.5 shrink-0 rounded-full bg-(--status-building) opacity-60"
              />
            ) : null}
          </button>
          {expanded ? <ul>{render(node.children, depth + 1)}</ul> : null}
        </li>
      );
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col font-mono text-xs">
      {openFiles.length > 0 ? (
        <section aria-labelledby="open-editors" className="border-b py-2">
          <h2
            id="open-editors"
            className="px-3 pb-1 font-sans font-medium text-[0.7rem] text-muted-foreground"
          >
            Open editors
          </h2>
          <ul className="px-1">
            {openFiles.map((path) => (
              <li key={path} className="group flex items-center">
                <button
                  type="button"
                  onClick={() => onOpen(path)}
                  aria-current={active === path ? "true" : undefined}
                  className={cn(
                    "flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left hover:bg-muted",
                    active === path && "text-foreground",
                    active !== path && "text-muted-foreground",
                  )}
                >
                  <FileTypeIcon path={path} />
                  <span className="truncate">{fileName(path)}</span>
                  {changed.has(path) ? (
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full bg-(--status-building)"
                    />
                  ) : null}
                </button>
                {onClose ? (
                  <button
                    type="button"
                    aria-label={`Close ${fileName(path)}`}
                    onClick={() => onClose(path)}
                    className="mr-1 rounded p-1 text-muted-foreground opacity-0 hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <XIcon className="size-3" aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex items-center gap-1 px-2 pt-2 pb-1">
        <div className="relative min-w-0 flex-1">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Filter files"
            aria-label="Filter files"
            className="h-7 w-full rounded-md border bg-background pr-2 pl-6 font-sans text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          />
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Collapse all folders"
          title="Collapse all folders"
          onClick={() => setOpen(new Set())}
        >
          <ChevronsDownUpIcon aria-hidden="true" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-xs" aria-label="More file actions">
              <MoreHorizontalIcon aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="zone-ground w-60">
            <DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
              Creating, renaming and deleting files needs the API, which doesn't have it yet. Edit
              files here, or change them on GitHub.
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled>New file</DropdownMenuItem>
            <DropdownMenuItem disabled>Rename</DropdownMenuItem>
            <DropdownMenuItem disabled>Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-2">
        {query ? (
          matches.length > 0 ? (
            <ul>{matches.map((node) => fileRow(node, 0.5, true))}</ul>
          ) : (
            <p className="px-2 py-3 font-sans text-muted-foreground">No files match “{filter}”.</p>
          )
        ) : (
          <ul>{render(nodes, 0)}</ul>
        )}
      </div>
      {footer}
    </div>
  );
}
