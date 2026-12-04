"use client";

import {
  ArrowUpIcon,
  CheckIcon,
  CircleAlertIcon,
  LoaderCircleIcon,
  SparklesIcon,
  SquareIcon,
  SquarePenIcon,
} from "lucide-react";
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
import { cn } from "@/lib/utils";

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
      {projectId ? <AskLiftDrawer open={isOpen} onOpenChange={setOpen} chat={chat} /> : null}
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
      <SparklesIcon aria-hidden="true" />
      {label}
      {question ? null : (
        <kbd className="ml-1 hidden rounded border bg-muted px-1 font-mono text-[0.7rem] text-muted-foreground sm:inline">
          {shortcut}
        </kbd>
      )}
    </Button>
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

function Entry({ entry }: { entry: ChatEntry }) {
  if (entry.role === "user") {
    return (
      <div className="ml-10 self-end rounded-2xl rounded-br-md bg-primary px-3 py-2 text-primary-foreground">
        <p className="whitespace-pre-wrap break-words">{entry.text}</p>
      </div>
    );
  }
  return (
    <article aria-label="Lift's answer" aria-busy={entry.streaming} className="flex flex-col gap-2">
      {entry.tools.length > 0 ? (
        <ul aria-label="What Lift looked at" className="flex flex-col gap-1">
          {entry.tools.map((tool) => (
            <ToolChip key={tool.id} tool={tool} />
          ))}
        </ul>
      ) : null}
      {entry.text ? <AnswerText text={entry.text} /> : null}
      {entry.streaming && !entry.text ? (
        <p className="flex items-center gap-2 text-muted-foreground">
          <SparklesIcon aria-hidden="true" className="size-4 animate-pulse" />
          Lift is looking into it…
        </p>
      ) : null}
      {entry.outcome === "stopped" ? (
        <p className="text-muted-foreground text-xs italic">{entry.detail ?? "Stopped."}</p>
      ) : null}
      {entry.outcome === "failed" ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs"
        >
          {entry.detail ?? "Lift couldn't answer this time. Try again."}
        </p>
      ) : null}
    </article>
  );
}

function AskLiftDrawer({
  open,
  onOpenChange,
  chat,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chat: AskLiftChat;
}) {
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
        className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          input.current?.focus();
        }}
      >
        <SheetHeader className="gap-1 border-b p-4 pr-12">
          <div className="flex items-center gap-2">
            <SparklesIcon aria-hidden="true" className="size-4 text-primary" />
            <SheetTitle>Ask Lift</SheetTitle>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto h-7 px-2 text-xs"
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
          <SheetDescription>
            Questions about this project, answered from its status, logs and code. Lift can look,
            but it can't change anything.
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
                    <Button
                      variant="outline"
                      className="h-auto w-full justify-start whitespace-normal py-2 text-left"
                      onClick={() => send(suggestion)}
                    >
                      {suggestion}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            entries.map((entry) => <Entry key={entry.key} entry={entry} />)
          )}
        </div>
        <p aria-live="polite" className="sr-only">
          {busy ? "Lift is looking into it." : last?.role === "assistant" ? "Lift answered." : ""}
        </p>

        <form
          className="flex flex-col gap-2 border-t p-4"
          onSubmit={(event) => {
            event.preventDefault();
            send(draft);
          }}
        >
          <div className="flex items-end gap-2">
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
              className={cn(
                "min-h-16 w-full flex-1 resize-none rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30",
              )}
            />
            {busy ? (
              <Button type="button" variant="outline" size="icon" onClick={chat.stop}>
                <SquareIcon aria-hidden="true" />
                <span className="sr-only">Stop</span>
              </Button>
            ) : (
              <Button type="submit" size="icon" disabled={draft.trim() === ""}>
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
