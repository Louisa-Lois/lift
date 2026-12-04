"use client";

import { isLiftApiError, type ProjectEvent } from "@lift/shared";
import { useQueries } from "@tanstack/react-query";
import {
  ChevronRightIcon,
  EyeIcon,
  GitBranchIcon,
  KeyboardIcon,
  LockIcon,
  MoreHorizontalIcon,
  SparklesIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Pup, type PupPose } from "@/components/brand/pup";
import { RocketGlyph } from "@/components/brand/rocket-glyph";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { buildFileTree, fileName, fileProblem, type Person } from "@/lib/editor-files";
import { useDeployments } from "@/lib/hooks/use-deployments";
import { useEditorChanges, useEditorTree } from "@/lib/hooks/use-editor";
import { useMe } from "@/lib/hooks/use-me";
import { useMembers } from "@/lib/hooks/use-members";
import { useProjectEvents } from "@/lib/hooks/use-project-events";
import { useProject } from "@/lib/hooks/use-projects";
import { cn } from "@/lib/utils";
import type { AiEditRequest } from "./ai-edit";
import { AiEditDialog } from "./ai-edit-dialog";
import { ChangesRail } from "./changes-rail";
import { CommitDialog } from "./commit-dialog";
import { type Command, CommandMenu, MOD, QuickOpen, ShortcutsDialog } from "./editor-palettes";
import { EditorSettingsMenu, useEditorSettings } from "./editor-settings";
import { EditorStatusBar } from "./editor-statusbar";
import { EditorTabs } from "./editor-tabs";
import { FileTree } from "./file-tree";
import "./ground.css";
import { LazyMonacoPane } from "./lazy-monaco-pane";
import { Liftoff } from "./liftoff";
import type { Connection, LiveFileState } from "./live-file";
import type { CursorInfo } from "./monaco-pane";
import { PeoplePanel, type PersonHere } from "./people-panel";
import { PresenceAvatars } from "./presence-avatars";

const CONNECTION: Record<Connection, { label: string; dot: string }> = {
  connecting: { label: "Connecting…", dot: "bg-status-building animate-pulse" },
  connected: { label: "Connected", dot: "bg-status-active" },
  disconnected: { label: "Reconnecting…", dot: "bg-status-building animate-pulse" },
};

const PLACEHOLDER = {
  binary: {
    pup: "confused" as PupPose,
    title: "Can't edit binary files",
    description: "Images, fonts, archives and other binary files open on GitHub.",
  },
  "too-large": {
    pup: "alert" as PupPose,
    title: "Too large to edit here",
    description: "The editor opens text files up to 512 KB.",
  },
};

const TREE_WIDTH = { min: 180, max: 420, start: 248 };

/** The files you opened most recently in this service, remembered in this browser. */
function useRecentFiles(serviceId: string) {
  const key = `lift.editor.recent.${serviceId}`;
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    try {
      setRecent(JSON.parse(window.localStorage.getItem(key) ?? "[]") as string[]);
    } catch {
      setRecent([]);
    }
  }, [key]);
  const remember = useCallback(
    (path: string) =>
      setRecent((current) => {
        const next = [path, ...current.filter((p) => p !== path)].slice(0, 5);
        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // Not remembered; nothing else depends on it.
        }
        return next;
      }),
    [key],
  );
  return [recent, remember] as const;
}

/** An overlay over the code: the pup, what's going on, and what to do. */
function Overlay({
  pup,
  title,
  description,
  children,
}: {
  pup: PupPose;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-background p-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <Pup pose={pup} className="w-28" />
        <h2 className="font-heading font-medium text-lg">{title}</h2>
        <p className="text-muted-foreground text-sm">{description}</p>
        {children}
      </div>
    </div>
  );
}

/**
 * The live editor (FE-13, UI-03), in the Ground zone: the service's files, a tab per open file,
 * and Monaco on each file's live document, which everyone with the file open edits together. A
 * breadcrumb and the branch up top; the tree with a filter and the open files on the left; the
 * changes and the people on the right, with follow mode; a status bar along the bottom; ⌘P, ⇧⌘P
 * and "?" for the keyboard. Viewers read along. Editors commit and deploy, and watch it lift off
 * without leaving. Phones get a note instead: the editor needs a larger screen.
 */
export function EditorScreen({ projectId, serviceId }: { projectId: string; serviceId: string }) {
  const project = useProject(projectId);
  const tree = useEditorTree(serviceId);
  const service = project.data?.services.find((candidate) => candidate.id === serviceId);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [states, setStates] = useState<Record<string, LiveFileState>>({});
  const [rail, setRail] = useState<"changes" | "people" | null>(null);
  const [commitOpen, setCommitOpen] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [deploymentId, setDeploymentId] = useState<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [commands, setCommands] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [following, setFollowing] = useState<string | null>(null);
  const [cursor, setCursor] = useState<CursorInfo | null>(null);
  const [stats, setStats] = useState<Record<string, { plus: number; minus: number }>>({});
  const [treeWidth, setTreeWidth] = useState(TREE_WIDTH.start);
  const [settings, updateSettings] = useEditorSettings();
  const [recent, remember] = useRecentFiles(serviceId);
  // "Edit with AI": the toolbar button bumps the signal; the pane answers with the selection.
  const [aiSignal, setAiSignal] = useState(0);
  const [aiRequest, setAiRequest] = useState<AiEditRequest | null>(null);
  const router = useRouter();
  const me = useMe();
  const members = useMembers(projectId);
  const changes = useEditorChanges(serviceId);
  const deployments = useDeployments(service ? serviceId : "");
  const changed = useMemo(
    () => new Set((changes.data?.data ?? []).map((change) => change.path)),
    [changes.data],
  );

  // Someone else's commit: their files are no longer changes (the cache sees to that); say so.
  useProjectEvents(projectId, (event: ProjectEvent) => {
    if (event.type !== "editor.committed" || event.data.serviceId !== serviceId) return;
    if (event.actorId === me.data?.id) return;
    const author = members.data?.data.find((member) => member.userId === event.actorId)?.user;
    const count = event.data.paths.length;
    toast(
      `${author?.name ?? author?.login ?? "Someone"} committed ${count === 1 ? fileName(event.data.paths[0] ?? "") : `${count} files`}`,
      {
        description: event.data.message.split("\n", 1)[0],
        ...(event.data.deploymentId
          ? {
              action: {
                label: "Open deployment",
                onClick: () =>
                  router.push(`/p/${projectId}/deployments/${event.data.deploymentId}`),
              },
            }
          : {}),
      },
    );
  });

  const files = useMemo(
    () => new Map((tree.data?.files ?? []).map((file) => [file.path, file])),
    [tree.data],
  );
  // Recent files that are still in the tree: a deleted or renamed one would open blank.
  const knownRecent = useMemo(() => recent.filter((path) => files.has(path)), [recent, files]);
  const nodes = useMemo(
    () => (tree.data && service ? buildFileTree(tree.data.files, service.rootDir) : []),
    [tree.data, service],
  );
  const editable = useMemo(
    () =>
      tabs.filter((path) => {
        const file = files.get(path);
        return file !== undefined && fileProblem(file) === null;
      }),
    [tabs, files],
  );

  // What GitHub has for each open file, for the gutter's change marks.
  const repo = service?.repo;
  const bases = useQueries({
    queries: editable.map((path) => ({
      queryKey: ["github-file", repo?.owner, repo?.name, tree.data?.sha, path],
      queryFn: () =>
        api.github.contents(repo?.owner ?? "", repo?.name ?? "", path, { ref: tree.data?.sha }),
      enabled: Boolean(repo && tree.data),
      staleTime: Number.POSITIVE_INFINITY,
      retry: false,
    })),
  });
  const baseKey = bases.map((query) => query.data?.sha ?? "").join(",") + editable.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: rebuilt when the base files change, not on every render
  const baseTexts = useMemo(() => {
    const texts: Record<string, string> = {};
    bases.forEach((query, index) => {
      const path = editable[index];
      if (path && query.data) texts[path] = query.data.content;
    });
    return texts;
  }, [baseKey]);

  // Everyone else in each open file, and everyone in the editor across the files you have open.
  const peopleByPath = useMemo(() => {
    const byPath: Record<string, Person[]> = {};
    for (const [path, state] of Object.entries(states)) {
      byPath[path] = (state.people ?? []).filter((person) => !person.self);
    }
    return byPath;
  }, [states]);
  const everyone = useMemo(() => {
    const byId = new Map<string, PersonHere>();
    for (const [path, state] of Object.entries(states)) {
      for (const person of state.people ?? []) {
        const entry = byId.get(person.user.id);
        if (entry) {
          entry.files.push(path);
          entry.typing ||= person.typing;
        } else byId.set(person.user.id, { ...person, files: [path] });
      }
    }
    return [...byId.values()].sort((a, b) => Number(b.self) - Number(a.self));
  }, [states]);

  // "Kofi opened server.js" / "Kofi left server.js": only for files that stay open and connected,
  // so opening or closing a tab of your own never announces anyone.
  const known = useRef<Map<string, Map<string, string>>>(new Map());
  useEffect(() => {
    const now = new Map<string, Map<string, string>>();
    for (const [path, state] of Object.entries(states)) {
      if (state.connection !== "connected" || !state.people) continue;
      now.set(
        path,
        new Map(state.people.filter((p) => !p.self).map((p) => [p.user.id, p.user.name])),
      );
    }
    const before = known.current;
    known.current = now;
    for (const [path, people] of now) {
      const had = before.get(path);
      if (!had) continue;
      const file = fileName(path);
      for (const [id, name] of people) {
        if (!had.has(id)) toast(`${name} opened ${file}`, { duration: 2500 });
      }
      for (const [id, name] of had) {
        if (!people.has(id)) toast(`${name} left ${file}`, { duration: 2500 });
      }
    }
  }, [states]);
  // Stop following someone who left.
  useEffect(() => {
    if (following && !everyone.some((person) => person.user.id === following)) setFollowing(null);
  }, [everyone, following]);

  const open = useCallback(
    (path: string) => {
      setTabs((current) => (current.includes(path) ? current : [...current, path]));
      setActive(path);
      remember(path);
    },
    [remember],
  );

  function close(path: string) {
    const index = tabs.indexOf(path);
    const rest = tabs.filter((tab) => tab !== path);
    setTabs(rest);
    setStates(({ [path]: _, ...others }) => others);
    if (active === path) setActive(rest[Math.min(index, rest.length - 1)] ?? null);
  }

  const onFileState = useCallback((path: string, state: LiveFileState) => {
    setStates((current) => ({ ...current, [path]: { ...current[path], ...state } }));
  }, []);
  const onDiffStats = useCallback((path: string, next: { plus: number; minus: number }) => {
    setStats((current) =>
      current[path]?.plus === next.plus && current[path]?.minus === next.minus
        ? current
        : { ...current, [path]: next },
    );
  }, []);

  const activeFile = active ? files.get(active) : undefined;
  const problem = activeFile ? fileProblem(activeFile) : null;
  const state = active ? states[active] : undefined;
  const canEdit = project.data !== undefined && project.data.role !== "viewer";
  const readOnly = !canEdit || state?.readOnly === true;
  const followedName = everyone.find((person) => person.user.id === following)?.user.name;
  const allPaths = useMemo(
    () => (tree.data?.files ?? []).filter((file) => !fileProblem(file)).map((file) => file.path),
    [tree.data],
  );

  function startCommit() {
    setLaunching(true);
    setTimeout(() => setLaunching(false), 900);
    setCommitOpen(true);
  }

  const commandList: Command[] = [
    { id: "go-to-file", label: "Go to file…", shortcut: `${MOD}P`, run: () => setQuickOpen(true) },
    {
      id: "commit",
      label: "Commit & deploy",
      disabled: !canEdit || changed.size === 0,
      run: startCommit,
    },
    {
      id: "ai",
      label: "Edit with AI",
      shortcut: `${MOD}I`,
      disabled: !canEdit || !active || readOnly || problem !== null,
      run: () => setAiSignal((count) => count + 1),
    },
    { id: "changes", label: "Show changes", run: () => setRail("changes") },
    { id: "people", label: "Show who's here", run: () => setRail("people") },
    ...everyone
      .filter((person) => !person.self)
      .map((person) => ({
        id: `follow-${person.user.id}`,
        label: `Follow ${person.user.name}`,
        run: () => setFollowing(person.user.id),
      })),
    {
      id: "wrap",
      label: settings.wordWrap ? "Turn word wrap off" : "Turn word wrap on",
      run: () => updateSettings({ wordWrap: !settings.wordWrap }),
    },
    {
      id: "minimap",
      label: settings.minimap ? "Hide the minimap" : "Show the minimap",
      run: () => updateSettings({ minimap: !settings.minimap }),
    },
    ...(service?.url
      ? [
          {
            id: "live",
            label: "Open the live site",
            run: () => window.open(service.url, "_blank", "noopener,noreferrer"),
          },
        ]
      : []),
    {
      id: "deployments",
      label: "Open deployments",
      run: () => router.push(`/p/${projectId}?service=${serviceId}&tab=deployments`),
    },
    { id: "shortcuts", label: "Keyboard shortcuts", shortcut: "?", run: () => setShortcuts(true) },
  ];

  // ⌘P, ⇧⌘P and "?" from anywhere outside the code (Monaco handles its own), Esc stops following.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const mod = event.metaKey || event.ctrlKey;
      const target = event.target as HTMLElement | null;
      const typing =
        target?.closest("input, textarea, [contenteditable='true'], .monaco-editor") !== null;
      if (mod && event.key.toLowerCase() === "p") {
        event.preventDefault();
        if (event.shiftKey) setCommands(true);
        else setQuickOpen(true);
      } else if (event.key === "?" && !typing) {
        event.preventDefault();
        setShortcuts(true);
      } else if (event.key === "Escape" && following) {
        setFollowing(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [following]);

  // Drag the tree's edge to resize it.
  function startResize(event: React.PointerEvent) {
    const startX = event.clientX;
    const startWidth = treeWidth;
    const move = (e: PointerEvent) =>
      setTreeWidth(
        Math.min(TREE_WIDTH.max, Math.max(TREE_WIDTH.min, startWidth + e.clientX - startX)),
      );
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  if (project.isError || tree.isError) {
    const error = project.error ?? tree.error;
    const missing = isLiftApiError(error) && error.status === 404;
    return (
      <div className="zone-ground flex flex-1 items-center justify-center bg-background p-6">
        <div className="flex max-w-md flex-col items-center gap-3 text-center">
          <Pup pose={missing ? "confused" : "failed"} className="w-28" />
          <h2 className="font-heading font-medium text-lg">
            {missing ? "Nothing to edit here" : "Can't open the editor"}
          </h2>
          <p className="text-muted-foreground text-sm">
            {missing
              ? "This service or its branch doesn't exist, or you're not a member of its project."
              : // The API says what went wrong and what to do, such as whose GitHub token GitHub
                // refused. Only a request that got no answer at all is about the connection.
                isLiftApiError(error)
                ? error.detail || error.title
                : "Lift didn't answer. Check your connection, then reload the page."}
          </p>
          <Link href={`/p/${projectId}`} className="text-sm underline underline-offset-4">
            Back to the project
          </Link>
        </div>
      </div>
    );
  }

  const latest = deployments.data?.data[0];
  // Up from the first lost connection until it's back, through every retry in between.
  const reconnecting =
    state?.everConnected === true && state.connection !== "connected" && !state.error;

  return (
    <div className="zone-ground flex min-h-0 flex-1 flex-col bg-background text-foreground">
      <header className="ground-bar flex h-12 shrink-0 items-center gap-3 border-b px-3">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-sm">
          <Link
            href="/projects"
            className="hidden text-muted-foreground hover:text-foreground lg:inline"
          >
            Projects
          </Link>
          <ChevronRightIcon
            className="hidden size-3.5 text-muted-foreground lg:inline"
            aria-hidden="true"
          />
          {project.data ? (
            <Link
              href={`/p/${projectId}`}
              className="hidden truncate text-muted-foreground hover:text-foreground sm:inline"
            >
              {project.data.name}
            </Link>
          ) : null}
          <ChevronRightIcon
            className="hidden size-3.5 text-muted-foreground sm:inline"
            aria-hidden="true"
          />
          {service ? (
            <Link
              href={`/p/${projectId}?service=${serviceId}`}
              aria-label="Back to the service"
              className="truncate hover:underline"
            >
              <h1 className="inline font-heading font-medium">{service.name}</h1>
            </Link>
          ) : (
            <Skeleton className="h-5 w-32" />
          )}
        </nav>
        {service ? (
          <span
            className="hidden shrink-0 items-center gap-1 rounded-full border bg-background px-2 py-0.5 font-mono text-muted-foreground text-xs sm:flex"
            title={tree.data ? `Head commit ${tree.data.sha}` : undefined}
          >
            <GitBranchIcon className="size-3" aria-hidden="true" />
            {service.repo.branch}
            {tree.data ? <span className="opacity-70">· {tree.data.sha.slice(0, 7)}</span> : null}
          </span>
        ) : null}
        {state?.connection === "connected" && !readOnly ? (
          <span className="hidden text-muted-foreground text-xs xl:inline">
            Saved for everyone as you type
          </span>
        ) : null}

        <div className="ml-auto flex items-center gap-2">
          {readOnly && active ? (
            <Badge variant="outline" className="gap-1">
              <LockIcon className="size-3" aria-hidden="true" />
              Read-only
            </Badge>
          ) : null}
          {state?.connection && !problem ? (
            <span className="flex items-center gap-1.5 text-muted-foreground text-xs" role="status">
              <span className={cn("size-2 rounded-full", CONNECTION[state.connection].dot)} />
              {CONNECTION[state.connection].label}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => setRail((current) => (current === "people" ? null : "people"))}
            className="rounded-full focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            aria-label="Who's here"
            title="Who's here"
          >
            <PresenceAvatars people={state?.people ?? []} />
          </button>
          {canEdit && active && !readOnly && !problem ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAiSignal((count) => count + 1)}
              title={`Select code, then ${MOD}I`}
              className="hidden rounded-full md:inline-flex"
            >
              <SparklesIcon aria-hidden="true" />
              Edit with AI
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            aria-pressed={rail === "changes"}
            onClick={() => setRail((current) => (current === "changes" ? null : "changes"))}
            className="hidden rounded-full md:inline-flex"
          >
            Changes ({changed.size})
          </Button>
          <div className="hidden items-center md:flex">
            <EditorSettingsMenu settings={settings} onChange={updateSettings} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="More">
                  <MoreHorizontalIcon aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="zone-ground w-56">
                {service?.url ? (
                  <DropdownMenuItem asChild>
                    <a href={service.url} target="_blank" rel="noreferrer">
                      Open the live site
                    </a>
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem asChild>
                  <Link href={`/p/${projectId}?service=${serviceId}&tab=deployments`}>
                    Deployments
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={`/p/${projectId}?service=${serviceId}&tab=settings`}>
                    Service settings
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setQuickOpen(true)}>
                  Go to file
                  <DropdownMenuShortcut>{MOD}P</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setCommands(true)}>
                  All commands
                  <DropdownMenuShortcut>⇧{MOD}P</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setShortcuts(true)}>
                  <KeyboardIcon aria-hidden="true" />
                  Keyboard shortcuts
                  <DropdownMenuShortcut>?</DropdownMenuShortcut>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {canEdit ? (
            <Button
              size="sm"
              disabled={changed.size === 0}
              onClick={startCommit}
              data-launching={launching || undefined}
              className="hidden rounded-full md:inline-flex"
            >
              <RocketGlyph />
              Commit & deploy
            </Button>
          ) : null}
        </div>
      </header>

      {aiRequest ? (
        <AiEditDialog
          serviceId={serviceId}
          request={aiRequest}
          onClose={() => setAiRequest(null)}
        />
      ) : null}
      {commitOpen ? (
        <CommitDialog
          projectId={projectId}
          serviceId={serviceId}
          changes={changes.data?.data ?? []}
          open
          onOpenChange={setCommitOpen}
          onCommitted={setDeploymentId}
        />
      ) : null}
      <QuickOpen open={quickOpen} onOpenChange={setQuickOpen} paths={allPaths} onOpen={open} />
      <CommandMenu open={commands} onOpenChange={setCommands} commands={commandList} />
      <ShortcutsDialog open={shortcuts} onOpenChange={setShortcuts} />

      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center md:hidden">
        <Pup pose="standing" className="w-28" />
        <p className="font-heading font-medium">Open on a larger screen</p>
        <p className="max-w-xs text-muted-foreground text-sm">
          The editor needs room for the code. Open this page on a computer or a tablet.
        </p>
      </div>

      <div className="hidden min-h-0 flex-1 md:flex">
        <div
          className="ground-panel relative flex shrink-0 flex-col border-r"
          style={{ width: treeWidth }}
        >
          {tree.data ? (
            <nav aria-label="Files" className="flex min-h-0 flex-1 flex-col">
              <FileTree
                nodes={nodes}
                active={active}
                onOpen={open}
                changed={changed}
                peopleByPath={peopleByPath}
                footer={
                  tree.data.truncated ? (
                    <p className="px-3 pb-3 font-sans text-muted-foreground">
                      GitHub listed only part of this repo.
                    </p>
                  ) : null
                }
              />
            </nav>
          ) : (
            <div className="flex flex-col gap-2 p-3" aria-busy="true">
              {Array.from({ length: 10 }, (_, index) => (
                <Skeleton
                  key={String(index)}
                  className="h-4"
                  style={{
                    width: `${55 + ((index * 37) % 40)}%`,
                    marginLeft: `${(index % 3) * 0.75}rem`,
                  }}
                />
              ))}
            </div>
          )}
          {/* Drag to resize the tree; double-click to reset it. Pointer only: its width has sensible bounds. */}
          <div
            aria-hidden="true"
            onPointerDown={startResize}
            onDoubleClick={() => setTreeWidth(TREE_WIDTH.start)}
            className="absolute inset-y-0 -right-1 z-20 w-2 cursor-col-resize hover:bg-primary/20"
          />
        </div>

        <section className="flex min-w-0 flex-1 flex-col">
          {!canEdit && project.data ? (
            <div className="flex items-center gap-2 border-b bg-(--status-queued)/10 px-3 py-1.5 text-xs">
              <EyeIcon className="size-3.5" aria-hidden="true" />
              You're a viewer on this project: you can read along, but not edit or commit.
            </div>
          ) : null}
          {followedName ? (
            <div className="flex items-center gap-2 border-b bg-primary/10 px-3 py-1.5 text-xs">
              <UsersIcon className="size-3.5" aria-hidden="true" />
              Following {followedName}: the editor keeps their cursor in view.
              <button
                type="button"
                onClick={() => setFollowing(null)}
                className="ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-primary/15"
              >
                <XIcon className="size-3" aria-hidden="true" />
                Stop (Esc)
              </button>
            </div>
          ) : null}

          <EditorTabs
            tabs={tabs}
            active={active}
            changed={changed}
            peopleByPath={peopleByPath}
            onSelect={setActive}
            onClose={close}
            onReorder={setTabs}
          />

          <div className="relative min-h-0 flex-1">
            {service ? (
              <LazyMonacoPane
                serviceId={serviceId}
                paths={editable}
                active={problem ? null : active}
                onFileState={onFileState}
                onAskAi={canEdit ? setAiRequest : undefined}
                askAiSignal={aiSignal}
                settings={settings}
                onCursor={setCursor}
                baseTexts={baseTexts}
                onDiffStats={onDiffStats}
                followUserId={following}
                onFollowMove={setActive}
                onQuickOpen={() => setQuickOpen(true)}
                onCommandMenu={() => setCommands(true)}
              />
            ) : null}
            {!active ? (
              <Overlay
                pup="building"
                title="Open a file"
                description="Pick a file on the left. Everyone with the same file open sees each other's changes as they type."
              >
                {knownRecent.length > 0 ? (
                  <ul className="flex w-full flex-col gap-1" aria-label="Recent files">
                    {knownRecent.map((path) => (
                      <li key={path}>
                        <button
                          type="button"
                          onClick={() => open(path)}
                          className="w-full truncate rounded-lg border px-3 py-1.5 text-left font-mono text-xs hover:border-primary/60 hover:bg-primary/5"
                        >
                          {path}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="text-muted-foreground text-xs">
                  Or press <kbd className="rounded border bg-muted px-1 font-mono">{MOD}P</kbd> to
                  find one.
                </p>
              </Overlay>
            ) : problem ? (
              <Overlay {...PLACEHOLDER[problem]} />
            ) : state?.error ? (
              <Overlay pup="failed" title="Can't open this file" description={state.error} />
            ) : null}
            {reconnecting ? (
              <div className="ground-veil absolute inset-0 z-20 flex items-center justify-center">
                <div
                  className="flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 shadow-lg"
                  role="alert"
                >
                  <Pup pose="running" className="w-10" />
                  <div className="text-sm">
                    <p className="font-medium">Reconnecting…</p>
                    <p className="text-muted-foreground text-xs">
                      Your edits are kept and sync when the connection is back.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
          {state?.crlf ? (
            <p className="border-t px-3 py-1.5 text-muted-foreground text-xs">
              This file has Windows line endings, so it opens read-only for now.
            </p>
          ) : null}
          {deploymentId ? (
            <Liftoff
              projectId={projectId}
              deploymentId={deploymentId}
              liveUrl={service?.url}
              onClose={() => setDeploymentId(null)}
            />
          ) : null}
          <EditorStatusBar
            branch={service?.repo.branch}
            sha={tree.data?.sha}
            cursor={active && !problem ? cursor : null}
            people={state?.people?.length ?? 0}
            connection={problem ? undefined : state?.connection}
            deployment={latest}
            liveUrl={service?.url}
            onOpenDeploy={() => latest && router.push(`/p/${projectId}/deployments/${latest.id}`)}
          />
        </section>

        {rail ? (
          <aside
            aria-label={rail === "changes" ? "Changes" : "People"}
            className="ground-panel flex w-72 shrink-0 flex-col border-l"
          >
            <div
              role="tablist"
              aria-label="Side panel"
              className="flex items-center gap-1 border-b p-1.5"
            >
              {(["changes", "people"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={rail === tab}
                  onClick={() => setRail(tab)}
                  className={cn(
                    "rounded-full px-3 py-1 font-medium text-xs",
                    rail === tab
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab === "changes" ? `Changes (${changed.size})` : `People (${everyone.length})`}
                </button>
              ))}
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Close the panel"
                className="ml-auto"
                onClick={() => setRail(null)}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </div>
            {rail === "changes" ? (
              <ChangesRail
                serviceId={serviceId}
                changes={changes.data?.data ?? []}
                active={active}
                canEdit={canEdit}
                onOpen={open}
                stats={stats}
              />
            ) : (
              <PeoplePanel people={everyone} following={following} onFollow={setFollowing} />
            )}
          </aside>
        ) : null}
      </div>
    </div>
  );
}
