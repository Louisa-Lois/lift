"use client";

import type { ChatAction } from "@lift/shared";
import {
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  LoaderCircleIcon,
  ShieldCheckIcon,
  SquareIcon,
  SquarePenIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnswerText } from "@/components/ask-lift/answer-text";
import { AiMark } from "@/components/atmosphere/ai-mark";
import { Sky } from "@/components/atmosphere/sky";
import { Pup, type PupPose } from "@/components/brand/pup";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { type AskLiftChat, type ChatEntry, useAskLift } from "@/lib/hooks/use-ask-lift";
import { useProject } from "@/lib/hooks/use-projects";
import { cn } from "@/lib/utils";
import "./ask-lift.css";

/** What the drawer offers before the first question (PRD 02's suggested prompts, read-only ones). */
export const SUGGESTIONS = [
  "Why did my last deploy fail?",
  "Is everything healthy right now?",
  "Show errors from the last hour",
  "What changed in this project today?",
];

interface AskLiftContextValue {
  /** True on a project's pages, where there's a project to ask about. */
  available: boolean;
  /** Opens the drawer, and asks `question` if there is one. */
  open: (question?: string) => void;
}

const AskLiftContext = createContext<AskLiftContextValue>({ available: false, open: () => {} });

export const useAskLiftDrawer = () => useContext(AskLiftContext);

/** "⌘J" on a Mac, "Ctrl+J" elsewhere; ⌘ until the browser says otherwise, so the server agrees. */
function useShortcutLabel() {
  const [label, setLabel] = useState("⌘J");
  useEffect(() => {
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) setLabel("Ctrl+J");
  }, []);
  return label;
}

/**
 * Ask Lift on every project page (AI-08, read-only): the drawer, ⌘J or Ctrl+J to open and close
 * it, and `useAskLiftDrawer().open()` for buttons such as "Ask Lift why". The conversation lives
 * here, so it stays while you move between the project's pages.
 */
export function AskLiftProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const projectId = /^\/p\/([^/]+)/.exec(pathname)?.[1] ?? null;
  const [isOpen, setOpen] = useState(false);
  // Nothing is fetched until the drawer has opened once.
  const [opened, setOpened] = useState(false);
  const chat = useAskLift(projectId, opened);
  const { ask } = chat;

  useEffect(() => {
    if (isOpen) setOpened(true);
  }, [isOpen]);

  // Leaving the project closes the drawer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the project changes
  useEffect(() => setOpen(false), [projectId]);

  useEffect(() => {
    if (!projectId) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [projectId]);

  const open = useCallback(
    (question?: string) => {
      setOpen(true);
      if (question) void ask(question);
    },
    [ask],
  );
  const value = useMemo(() => ({ available: projectId !== null, open }), [projectId, open]);

  return (
    <AskLiftContext.Provider value={value}>
      {children}
      {projectId ? (
        <>
          <AskLiftDrawer projectId={projectId} open={isOpen} onOpenChange={setOpen} chat={chat} />
          {isOpen ? null : <AskLiftFloat onOpen={() => setOpen(true)} />}
        </>
      ) : null}
    </AskLiftContext.Provider>
  );
}

/** Opens Ask Lift: on its own, or with a question ("Ask Lift why"). Only on project pages. */
export function AskLiftButton({
  question,
  label = "Ask Lift",
  variant = "outline",
}: {
  question?: string;
  label?: string;
  variant?: "outline" | "default" | "secondary";
}) {
  const { available, open } = useAskLiftDrawer();
  const shortcut = useShortcutLabel();
  if (!available) return null;
  return (
    <Button variant={variant} onClick={() => open(question)}>
      <AiMark className="size-4" />
      {label}
      {question ? null : (
        <kbd className="ml-1 hidden rounded border bg-muted px-1 font-mono text-[0.7rem] text-muted-foreground sm:inline">
          {shortcut}
        </kbd>
      )}
    </Button>
  );
}

/**
 * Ask Lift's own button, bottom right on every project page (UI-03): the pup peeks over it, and
 * hops when you point at it. The page's own Ask Lift buttons still work; this one is always in
 * reach.
 */
function AskLiftFloat({ onOpen }: { onOpen: () => void }) {
  const shortcut = useShortcutLabel();
  return (
    <div className="ask-float zone-atmosphere">
      <Pup pose="standing" className="ask-float-pup" />
      <button type="button" className="ask-float-button" onClick={onOpen}>
        <AiMark className="size-4" twinkle />
        <span>Ask Lift</span>
        <kbd className="hidden sm:inline">{shortcut}</kbd>
      </button>
    </div>
  );
}

/** What Lift looked at for an answer: open while it works, folded once it's answered. */
function ToolTrail({ tools, streaming }: { tools: ChatEntry["tools"]; streaming: boolean }) {
  const [open, setOpen] = useState(true);
  // Fold the trail away once the answer is in, unless someone opened it again.
  useEffect(() => {
    if (!streaming) setOpen(false);
  }, [streaming]);
  const done = tools.filter((tool) => tool.status === "done").length;
  return (
    <div className="tool-trail" data-open={open || undefined}>
      <button
        type="button"
        className="tool-trail-toggle"
        aria-expanded={open}
        onClick={() => setOpen((now) => !now)}
      >
        <AiMark className="size-3.5" twinkle={streaming} />
        {streaming
          ? "Looking into it"
          : `Looked at ${tools.length === 1 ? "1 thing" : `${tools.length} things`}`}
        {streaming ? null : <span className="sr-only"> ({done} done)</span>}
        <ChevronDownIcon aria-hidden="true" className="tool-trail-chevron size-3.5" />
      </button>
      <ul aria-label="What Lift looked at" className="tool-trail-list">
        {tools.map((tool) => (
          <ToolChip key={tool.id} tool={tool} />
        ))}
      </ul>
    </div>
  );
}

function ToolChip({ tool }: { tool: ChatEntry["tools"][number] }) {
  return (
    <li className="flex items-center gap-2 text-muted-foreground text-xs">
      {tool.status === "running" ? (
        <LoaderCircleIcon aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
      ) : tool.status === "done" ? (
        <CheckIcon aria-hidden="true" className="size-3.5 shrink-0 text-(--status-active)" />
      ) : (
        <CircleAlertIcon aria-hidden="true" className="size-3.5 shrink-0 text-destructive" />
      )}
      <span>
        {tool.summary}
        {tool.status === "failed" ? <span className="sr-only"> (failed)</span> : null}
      </span>
    </li>
  );
}

/**
 * One of Lift's proposals (AI-08): what it would do, and for an editor, Approve and Reject. It runs
 * only when approved, as the person who approved it, and the card then says what came of it.
 */
function ActionCard({
  card,
  projectId,
  canApprove,
  onDecide,
}: {
  card: ChatAction;
  projectId: string;
  canApprove: boolean;
  onDecide: (card: ChatAction, approve: boolean) => void;
}) {
  const expiresAt = new Date(card.expiresAt);
  const status =
    card.status === "proposed" && Date.now() >= expiresAt.getTime() ? "expired" : card.status;
  const until = expiresAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <section
      aria-label={`Proposal: ${card.summary}`}
      className="proposal-card flex flex-col gap-2.5 p-3.5"
      data-status={status}
    >
      <div className="flex items-start gap-2">
        <ShieldCheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="font-medium text-muted-foreground text-xs">Lift proposes</span>
          <p className="font-medium">{card.summary}</p>
          {card.diff ? (
            <pre className="proposal-diff whitespace-pre-wrap font-mono text-xs [font-variant-ligatures:none]">
              {card.diff}
            </pre>
          ) : null}
        </div>
      </div>
      {status === "proposed" ? (
        canApprove ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" className="rounded-full" onClick={() => onDecide(card, true)}>
              Approve
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="rounded-full"
              onClick={() => onDecide(card, false)}
            >
              Reject
            </Button>
            <span className="text-muted-foreground text-xs">Waits for you until {until}.</span>
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">Only an editor can approve this.</p>
        )
      ) : status === "approved" ? (
        <p className="flex items-center gap-2 text-muted-foreground text-xs">
          <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
          Approved, running…
        </p>
      ) : status === "completed" ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <CheckIcon aria-hidden="true" className="size-3.5 text-(--status-active)" />
          {card.detail ?? "Done."}
          {card.deploymentId ? (
            <Link
              href={`/p/${projectId}/deployments/${card.deploymentId}`}
              className="font-medium text-primary underline underline-offset-4"
            >
              Open the deployment
            </Link>
          ) : null}
        </p>
      ) : status === "failed" ? (
        <p role="alert" className="ask-failed">
          {card.detail ?? "It didn't work. Try it from the dashboard."}
        </p>
      ) : status === "rejected" ? (
        <p className="text-muted-foreground text-xs">Rejected. Nothing changed.</p>
      ) : (
        <p className="text-muted-foreground text-xs">Expired. Ask again if you still want it.</p>
      )}
      {status === "proposed" && card.detail ? (
        <p role="alert" className="text-destructive text-xs">
          {card.detail}
        </p>
      ) : null}
    </section>
  );
}

function Entry({
  entry,
  projectId,
  canApprove,
  onDecide,
}: {
  entry: ChatEntry;
  projectId: string;
  canApprove: boolean;
  onDecide: (card: ChatAction, approve: boolean) => void;
}) {
  if (entry.role === "user") {
    return (
      <div className="ask-question ml-10 self-end">
        <p className="whitespace-pre-wrap break-words">{entry.text}</p>
      </div>
    );
  }
  const answered = !entry.streaming && entry.text !== "" && entry.outcome !== "failed";
  return (
    <article
      aria-label="Lift's answer"
      aria-busy={entry.streaming}
      className="ask-answer flex gap-2.5"
    >
      <span className="ask-avatar" aria-hidden="true">
        <AiMark className="size-4" twinkle={entry.streaming} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {entry.tools.length > 0 ? (
          <ToolTrail tools={entry.tools} streaming={entry.streaming} />
        ) : null}
        {entry.text ? (
          <div className={cn("ask-answer-text", entry.streaming && "is-streaming")}>
            <AnswerText text={entry.text} />
          </div>
        ) : null}
        {entry.actions.map((card) => (
          <ActionCard
            key={card.actionId}
            card={card}
            projectId={projectId}
            canApprove={canApprove}
            onDecide={onDecide}
          />
        ))}
        {entry.streaming && !entry.text ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            Lift is looking into it
            <span className="thinking-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </p>
        ) : null}
        {entry.outcome === "stopped" ? (
          <p className="text-muted-foreground text-xs italic">{entry.detail ?? "Stopped."}</p>
        ) : null}
        {entry.outcome === "failed" ? (
          <p role="alert" className="ask-failed">
            {entry.detail ?? "Lift couldn't answer this time. Try again."}
          </p>
        ) : null}
        {answered ? (
          <div className="-ml-1.5 flex">
            <CopyButton value={entry.text} label="Copy the answer" />
          </div>
        ) : null}
      </div>
    </article>
  );
}

/** The pup in the drawer's header, in the pose that fits what Lift is doing. */
function poseFor(chat: AskLiftChat): PupPose {
  const last = chat.entries.at(-1);
  if (chat.busy) return "thinking";
  if (last?.outcome === "failed") return "confused";
  if (last?.role === "assistant") return "success";
  return "standing";
}

function AskLiftDrawer({
  projectId,
  open,
  onOpenChange,
  chat,
}: {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chat: AskLiftChat;
}) {
  // Editors and owners may approve Lift's proposals; viewers see them, and that they can't.
  const project = useProject(projectId);
  const canApprove = project.data !== undefined && project.data.role !== "viewer";
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const shortcut = useShortcutLabel();
  const { entries, busy, loading, loadError } = chat;
  const last = entries.at(-1);

  // Follow the answer as it grows.
  useEffect(() => {
    const element = scroller.current;
    if (element && entries.length > 0) element.scrollTop = element.scrollHeight;
  }, [entries]);

  function send(question: string) {
    if (busy || question.trim() === "") return;
    void chat.ask(question);
    setDraft("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(draft);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="ask-drawer zone-atmosphere gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          input.current?.focus();
        }}
      >
        <SheetHeader className="ask-header gap-3 p-4 pr-12">
          <Sky />
          <div className="flex items-end gap-3">
            <Pup pose={poseFor(chat)} className="ask-header-pup w-16 shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col gap-1 pb-1">
              <SheetTitle className="zone-display text-2xl">Ask Lift</SheetTitle>
              <span className="look-only">
                <ShieldCheckIcon aria-hidden="true" className="size-3" />
                Asks before changing
              </span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="h-7 rounded-full px-2.5 text-xs"
              onClick={() => {
                chat.startOver();
                input.current?.focus();
              }}
              disabled={entries.length === 0 && !busy}
            >
              <SquarePenIcon aria-hidden="true" />
              New conversation
            </Button>
          </div>
          <SheetDescription className="text-foreground/80">
            Questions about this project, answered from its status, logs and code. Lift changes
            something only when an editor approves it.
          </SheetDescription>
        </SheetHeader>

        <div ref={scroller} className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
          {loading ? (
            <div
              role="status"
              aria-label="Loading the conversation"
              className="flex flex-col gap-2"
            >
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ) : entries.length === 0 ? (
            <div className="flex flex-col gap-3">
              {loadError ? (
                <p className="text-muted-foreground text-xs">
                  Your earlier conversation didn't load; new questions still work.
                </p>
              ) : null}
              <p className="text-muted-foreground">Try asking:</p>
              <ul className="flex flex-col gap-2">
                {SUGGESTIONS.map((suggestion) => (
                  <li key={suggestion}>
                    <button
                      type="button"
                      className="ask-suggestion"
                      onClick={() => send(suggestion)}
                    >
                      <AiMark className="size-3.5" />
                      {suggestion}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            entries.map((entry) => (
              <Entry
                key={entry.key}
                entry={entry}
                projectId={projectId}
                canApprove={canApprove}
                onDecide={(card, approve) => void chat.decide(card, approve)}
              />
            ))
          )}
        </div>
        <p aria-live="polite" className="sr-only">
          {busy ? "Lift is looking into it." : last?.role === "assistant" ? "Lift answered." : ""}
        </p>

        <form
          className="ask-composer flex flex-col gap-2 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            send(draft);
          }}
        >
          <div className="ask-box flex items-end gap-2">
            <label htmlFor="ask-lift-question" className="sr-only">
              Your question
            </label>
            <textarea
              id="ask-lift-question"
              ref={input}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              rows={2}
              maxLength={4000}
              placeholder="Ask about this project…"
              className="min-h-12 w-full flex-1 resize-none bg-transparent px-1 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
            />
            {busy ? (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="rounded-full"
                onClick={chat.stop}
              >
                <SquareIcon aria-hidden="true" />
                <span className="sr-only">Stop</span>
              </Button>
            ) : (
              <Button
                type="submit"
                size="icon"
                className="rounded-full"
                disabled={draft.trim() === ""}
              >
                <ArrowUpIcon aria-hidden="true" />
                <span className="sr-only">Ask</span>
              </Button>
            )}
          </div>
          <p className="text-muted-foreground text-xs">
            Enter to ask, Shift+Enter for a new line.
            <span className="hidden sm:inline"> {shortcut} opens and closes this.</span>
          </p>
        </form>
      </SheetContent>
    </Sheet>
  );
}
