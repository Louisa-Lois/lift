"use client";

import { AI_EDIT_LIMITS } from "@lift/shared";
import { useEffect, useEffectEvent, useRef } from "react";
import { toast } from "sonner";
import { cursorCss } from "@/lib/editor-files";
import type { AiEditRequest } from "./ai-edit";
import { type LiveFile, type LiveFileState, openLiveFile } from "./live-file";
import { monaco } from "./monaco";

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
}: MonacoPaneProps) {
  const host = useRef<HTMLDivElement>(null);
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
    const instance = monaco.editor.create(host.current, {
      model: null,
      theme: "vs-dark",
      automaticLayout: true,
      readOnly: true,
      minimap: { enabled: false },
      fontSize: 13,
      lineHeight: 20,
      padding: { top: 16 },
      scrollBeyondLastLine: false,
      renderWhitespace: "selection",
    });
    editor.current = instance;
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
    return () => {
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

  return <div ref={host} className="lift-editor absolute inset-0" />;
}
