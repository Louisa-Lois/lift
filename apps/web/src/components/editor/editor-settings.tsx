"use client";

import { SlidersHorizontalIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** How you like the editor, remembered in this browser only. */
export interface EditorSettings {
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  stickyScroll: boolean;
}

export const DEFAULT_SETTINGS: EditorSettings = {
  fontSize: 13,
  tabSize: 2,
  wordWrap: false,
  minimap: true,
  stickyScroll: true,
};

const KEY = "lift.editor.settings";

export function useEditorSettings() {
  const [settings, setSettings] = useState<EditorSettings>(DEFAULT_SETTINGS);
  // Read after the first render, so the server's HTML and the browser's agree.
  useEffect(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as unknown;
      if (stored && typeof stored === "object") setSettings({ ...DEFAULT_SETTINGS, ...stored });
    } catch {
      // Storage is off or the value is broken: the defaults stand.
    }
  }, []);
  const update = useCallback((change: Partial<EditorSettings>) => {
    setSettings((current) => {
      const next = { ...current, ...change };
      try {
        window.localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // Not remembered, but still applied.
      }
      return next;
    });
  }, []);
  return [settings, update] as const;
}

/** The editor's settings: font size, tab size, word wrap, minimap and sticky scroll. */
export function EditorSettingsMenu({
  settings,
  onChange,
}: {
  settings: EditorSettings;
  onChange: (change: Partial<EditorSettings>) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Editor settings" title="Editor settings">
          <SlidersHorizontalIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="zone-ground w-56">
        <DropdownMenuLabel>Font size</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={String(settings.fontSize)}
          onValueChange={(value) => onChange({ fontSize: Number(value) })}
        >
          {[12, 13, 14, 16].map((size) => (
            <DropdownMenuRadioItem key={size} value={String(size)}>
              {size} px
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Tab size</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={String(settings.tabSize)}
          onValueChange={(value) => onChange({ tabSize: Number(value) })}
        >
          {[2, 4].map((size) => (
            <DropdownMenuRadioItem key={size} value={String(size)}>
              {size} spaces
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={settings.wordWrap}
          onCheckedChange={(checked) => onChange({ wordWrap: checked === true })}
        >
          Word wrap
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={settings.minimap}
          onCheckedChange={(checked) => onChange({ minimap: checked === true })}
        >
          Minimap
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={settings.stickyScroll}
          onCheckedChange={(checked) => onChange({ stickyScroll: checked === true })}
        >
          Sticky scroll
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
