"use client";

import { AI_EDIT_LIMITS } from "@lift/shared";
import { useEffect, useEffectEvent, useRef } from "react";
import { toast } from "sonner";
import { cursorCss } from "@/lib/editor-files";
import type { AiEditRequest } from "./ai-edit";
import type { EditorSettings } from "./editor-settings";
import { lineChanges } from "./line-diff";
import { type LiveFile, type LiveFileState, openLiveFile } from "./live-file";
import { monaco } from "./monaco";
import { applyLiftTheme } from "./monaco-themes";

const prefersLessMotion = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

/** What the status bar shows about the cursor and the file. */
export interface CursorInfo {
  line: number;
  column: number;
  /** Characters selected. */
  selected: number;
  language: string;
  tabSize: number;
  insertSpaces: boolean;
  eol: "LF" | "CRLF";
}

export interface MonacoPaneProps {
  serviceId: string;
  /** The open files the editor can edit; each gets its own live document. */
  paths: string[];
  /** The one on screen; null shows nothing. */
  active: string | null;
  onFileState: (path: string, state: LiveFileState) => void;
  /** "Edit with AI" (⌘I or Ctrl+I, or the right-click menu): off without it, as for viewers. */
  onAskAi?: (request: AiEditRequest) => void;
  /** Bumped by the toolbar's "Edit with AI" button: asks for the current selection. */
  askAiSignal?: number;
  settings: EditorSettings;
  onCursor?: (info: CursorInfo | null) => void;
  /** What GitHub has for each open file, for the gutter's change marks. */
  baseTexts?: Record<string, string>;
  /** Lines added and removed in a file, against GitHub. */
  onDiffStats?: (path: string, stats: { plus: number; minus: number }) => void;
  /** Follow mode: the person whose cursor the editor keeps on screen. */
  followUserId?: string | null;
  /** The followed person is in another open file: show it. */
  onFollowMove?: (path: string) => void;
  /** ⌘P / Ctrl+P and ⇧⌘P / Ctrl+Shift+P from inside the editor. */
  onQuickOpen?: () => void;
  onCommandMenu?: () => void;
}

/**
 * The Monaco editor with one live document per open file (FE-13). Browser only: load it through
 * lazy-monaco-pane.tsx.
 */
export default function MonacoPane({
  serviceId,
  paths,
  active,
  onFileState,
  onAskAi,
  askAiSignal = 0,
  settings,
  onCursor,
  baseTexts = {},
  onDiffStats,
  followUserId = null,
  onFollowMove,
  onQuickOpen,
  onCommandMenu,
}: MonacoPaneProps) {
  const host = useRef<HTMLDivElement>(null);
  const gutters = useRef(new Map<string, string[]>());
  const diffTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const bases = useRef(baseTexts);
  bases.current = baseTexts;
  const following = useRef(followUserId);
  following.current = followUserId;
  const tabSize = useRef(settings.tabSize);
  tabSize.current = settings.tabSize;
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const files = useRef(new Map<string, LiveFile>());
  const cursors = useRef<HTMLStyleElement | null>(null);
  const activePath = useRef(active);

  /** Puts the active file's model on screen, keeping each file's cursor and scroll. */
  const show = useEffectEvent(() => {
    const instance = editor.current;
    if (!instance) return;
    const file = activePath.current ? files.current.get(activePath.current) : undefined;
    const current = instance.getModel();
    if (current !== (file?.model ?? null)) {
      const previous = [...files.current.values()].find((entry) => entry.model === current);
      if (previous) previous.viewState = instance.saveViewState();
      instance.setModel(file?.model ?? null);
      if (file?.viewState) instance.restoreViewState(file.viewState);
      if (file) instance.focus();
    }
    instance.updateOptions({ readOnly: file ? file.readOnly : true });
  });

  const renderCursors = useEffectEvent(() => {
    if (!cursors.current) return;
    cursors.current.textContent = cursorCss(
      [...files.current.values()].flatMap((file) => file.others()),
    );
    followCursor();
  });

  /** Follow mode: keep the followed person's cursor on screen, switching file if they did. */
  const followCursor = useEffectEvent(() => {
    const userId = following.current;
    const instance = editor.current;
    if (!userId || !instance) return;
    const here = activePath.current ? files.current.get(activePath.current) : undefined;
    const position = here?.cursorOf(userId);
    if (position) {
      instance.revealPositionInCenterIfOutsideViewport(position);
      return;
    }
    for (const [path, file] of files.current) {
      if (path !== activePath.current && file.cursorOf(userId)) {
        onFollowMove?.(path);
        return;
      }
    }
  });

  const quickOpen = useEffectEvent(() => onQuickOpen?.());
  const commandMenu = useEffectEvent(() => onCommandMenu?.());

  const reportCursor = useEffectEvent(() => {
    const instance = editor.current;
    const model = instance?.getModel();
    if (!instance || !model || model.isDisposed()) {
      onCursor?.(null);
      return;
    }
    const position = instance.getPosition();
    const selection = instance.getSelection();
    const options = model.getOptions();
    onCursor?.({
      line: position?.lineNumber ?? 1,
      column: position?.column ?? 1,
      selected: selection ? model.getValueLengthInRange(selection) : 0,
      language: model.getLanguageId(),
      tabSize: options.tabSize,
      insertSpaces: options.insertSpaces,
      eol: model.getEOL() === "\r\n" ? "CRLF" : "LF",
    });
  });

  /** The gutter's change marks for one file, against what GitHub has. */
  const markChanges = useEffectEvent((path: string) => {
    const file = files.current.get(path);
    const base = bases.current[path];
    if (!file || base === undefined || file.model.isDisposed()) return;
    const changes = lineChanges(base, file.model.getValue());
    const old = gutters.current.get(path) ?? [];
    if (!changes) {
      gutters.current.set(path, file.model.deltaDecorations(old, []));
      return;
    }
    const mark = (line: number, kind: "added" | "modified" | "removed") => ({
      range: new monaco.Range(Math.max(line, 1), 1, Math.max(line, 1), 1),
      options: {
        linesDecorationsClassName: `lift-gutter lift-gutter-${kind}`,
        overviewRuler: {
          color: {
            id: `editorOverviewRuler.${kind === "removed" ? "deleted" : kind}Foreground`,
          },
          position: monaco.editor.OverviewRulerLane.Left,
        },
      },
    });
    gutters.current.set(
      path,
      file.model.deltaDecorations(old, [
        ...changes.added.map((line) => mark(line, "added")),
        ...changes.modified.map((line) => mark(line, "modified")),
        ...changes.removedAfter.map((line) => mark(line, "removed")),
      ]),
    );
    onDiffStats?.(path, { plus: changes.plus, minus: changes.minus });
  });
  const scheduleMarks = useEffectEvent((path: string) => {
    clearTimeout(diffTimers.current.get(path));
    diffTimers.current.set(
      path,
      setTimeout(() => markChanges(path), 250),
    );
  });

  /**
   * Hands the selection (the whole file when nothing is selected) to "Edit with AI", with the code
   * around it. A highlight marks it and moves with the text as others type around it, so the
   * accepted suggestion lands where the selection is now, as one undo step.
   */
  const askAi = useEffectEvent(() => {
    const instance = editor.current;
    const model = instance?.getModel();
    const path = activePath.current;
    const file = path ? files.current.get(path) : undefined;
    if (!instance || !model || !path || !file || file.model !== model || !onAskAi) return;
    if (file.readOnly) {
      toast.info("This file is read-only here, so the assistant can't change it.");
      return;
    }
    const selected = instance.getSelection();
    const range = selected && !selected.isEmpty() ? selected : model.getFullModelRange();
    const selection = model.getValueInRange(range);
    if (selection.trim() === "") {
      toast.info("Select the code to change first.");
      return;
    }
    if (selection.length > AI_EDIT_LIMITS.selectionChars) {
      toast.error(
        `Select less code: up to ${AI_EDIT_LIMITS.selectionChars.toLocaleString("en-US")} characters at a time.`,
      );
      return;
    }
    const end = model.getFullModelRange();
    const before = model
      .getValueInRange(new monaco.Range(1, 1, range.startLineNumber, range.startColumn))
      .slice(-AI_EDIT_LIMITS.contextChars);
    const after = model
      .getValueInRange(
        new monaco.Range(range.endLineNumber, range.endColumn, end.endLineNumber, end.endColumn),
      )
      .slice(0, AI_EDIT_LIMITS.contextChars);
    let marks = model.deltaDecorations(
      [],
      [
        {
          range,
          options: {
            className: "lift-ai-pending",
            stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          },
        },
      ],
    );
    const release = () => {
      if (!model.isDisposed() && marks.length > 0) model.deltaDecorations(marks, []);
      marks = [];
    };
    onAskAi({
      path,
      selection,
      before,
      after,
      apply(replacement) {
        const now = !model.isDisposed() && marks[0] ? model.getDecorationRange(marks[0]) : null;
        if (!now || model.getValueInRange(now) !== selection) {
          release();
          return "changed";
        }
        // The binding sends it to everyone with the file open, like typing.
        model.pushStackElement();
        model.pushEditOperations(
          [],
          [{ range: now, text: replacement, forceMoveMarkers: true }],
          () => null,
        );
        model.pushStackElement();
        release();
        return "applied";
      },
      release,
    });
  });

  const report = useEffectEvent((path: string, state: LiveFileState) => {
    onFileState(path, state);
    show();
  });

  useEffect(() => {
    if (!host.current) return;
    applyLiftTheme(monaco, host.current);
    const instance = monaco.editor.create(host.current, {
      model: null,
      theme: "lift-ground",
      automaticLayout: true,
      readOnly: true,
      fontFamily: "var(--font-mono)",
      fontLigatures: true,
      lineHeight: 21,
      padding: { top: 16, bottom: 16 },
      scrollBeyondLastLine: false,
      renderWhitespace: "selection",
      // Smooth scrolling and a gliding caret only for people who haven't asked for less motion.
      smoothScrolling: !prefersLessMotion(),
      cursorBlinking: "smooth",
      cursorSmoothCaretAnimation: prefersLessMotion() ? "off" : "on",
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: "active", indentation: true },
      renderLineHighlight: "all",
      roundedSelection: true,
      fixedOverflowWidgets: true,
    });
    editor.current = instance;
    // The theme follows light and dark mode (Morning and Sunset).
    const hostElement = host.current;
    const modeWatch = new MutationObserver(() => applyLiftTheme(monaco, hostElement));
    modeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    instance.onDidChangeCursorSelection(() => reportCursor());
    instance.onDidChangeModel(() => reportCursor());
    instance.addAction({
      id: "lift.quick-open",
      label: "Go to file…",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyP],
      run: () => quickOpen(),
    });
    instance.addAction({
      id: "lift.command-menu",
      label: "Lift commands…",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyP],
      run: () => commandMenu(),
    });
    instance.addAction({
      id: "lift.edit-with-ai",
      label: "Edit with AI…",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyI],
      contextMenuGroupId: "1_lift",
      contextMenuOrder: 1,
      run: () => askAi(),
    });
    const style = document.createElement("style");
    document.head.append(style);
    cursors.current = style;
    const open = files.current;
    const timers = diffTimers.current;
    return () => {
      modeWatch.disconnect();
      for (const timer of timers.values()) clearTimeout(timer);
      for (const file of open.values()) file.dispose();
      open.clear();
      instance.dispose();
      style.remove();
      editor.current = null;
      cursors.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = editor.current;
    if (!instance) return;
    for (const path of paths) {
      if (files.current.has(path)) continue;
      const file = openLiveFile({
        monaco,
        serviceId,
        path,
        editor: instance,
        onState: (state) => report(path, state),
        onCursors: () => renderCursors(),
      });
      files.current.set(path, file);
      file.model.updateOptions({ tabSize: tabSize.current });
      file.model.onDidChangeContent(() => scheduleMarks(path));
      scheduleMarks(path);
    }
    for (const [path, file] of files.current) {
      if (paths.includes(path)) continue;
      if (instance.getModel() === file.model) instance.setModel(null);
      file.dispose();
      files.current.delete(path);
    }
    renderCursors();
    show();
  }, [paths, serviceId]);

  useEffect(() => {
    activePath.current = active;
    show();
  }, [active]);

  useEffect(() => {
    if (askAiSignal > 0) askAi();
  }, [askAiSignal]);

  // The base texts arrive after the files open: mark the gutters when they do.
  useEffect(() => {
    for (const path of Object.keys(baseTexts)) if (files.current.has(path)) scheduleMarks(path);
  }, [baseTexts]);

  useEffect(() => {
    editor.current?.updateOptions({
      fontSize: settings.fontSize,
      wordWrap: settings.wordWrap ? "on" : "off",
      minimap: { enabled: settings.minimap, renderCharacters: false, scale: 1 },
      stickyScroll: { enabled: settings.stickyScroll },
    });
    for (const file of files.current.values()) {
      if (!file.model.isDisposed()) file.model.updateOptions({ tabSize: settings.tabSize });
    }
    reportCursor();
  }, [settings]);

  useEffect(() => {
    if (followUserId) followCursor();
  }, [followUserId]);

  return <div ref={host} className="lift-editor absolute inset-0" />;
}
