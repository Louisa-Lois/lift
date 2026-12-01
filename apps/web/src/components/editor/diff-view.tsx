"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { monaco } from "./monaco";

export interface DiffViewProps {
  /** The file the code comes from: its extension picks the highlighting. */
  path: string;
  original: string;
  modified: string;
  /** Called as the person edits the modified side. */
  onChange?: (value: string) => void;
}

let diffs = 0;

/**
 * Monaco's diff editor (the DiffView in docs/prd/02-frontend.md): the original on the left, read
 * only, and the proposal on the right, which can still be edited. Side by side when there's room,
 * inline when there isn't. Browser only: load it through lazy-diff-view.tsx.
 */
export default function DiffView({ path, original, modified, onChange }: DiffViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const changed = useEffectEvent((value: string) => onChange?.(value));

  useEffect(() => {
    if (!host.current) return;
    diffs += 1;
    const uri = (side: string) =>
      monaco.Uri.from({ scheme: "inmemory", path: `/diff-${diffs}/${side}/${path}` });
    const left = monaco.editor.createModel(original, undefined, uri("original"));
    const right = monaco.editor.createModel(modified, undefined, uri("modified"));
    const diff = monaco.editor.createDiffEditor(host.current, {
      theme: "vs-dark",
      automaticLayout: true,
      originalEditable: false,
      readOnly: false,
      renderSideBySide: true,
      useInlineViewWhenSpaceIsLimited: true,
      renderOverviewRuler: false,
      minimap: { enabled: false },
      fontSize: 13,
      lineHeight: 20,
      scrollBeyondLastLine: false,
    });
    diff.setModel({ original: left, modified: right });
    const listener = right.onDidChangeContent(() => changed(right.getValue()));
    return () => {
      listener.dispose();
      diff.dispose();
      left.dispose();
      right.dispose();
    };
  }, [path, original, modified]);

  return <div ref={host} className="lift-editor absolute inset-0" />;
}
