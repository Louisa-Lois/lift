import type { monaco } from "./monaco";

/**
 * Monaco in Ground's colours (UI-03): Morning in light mode, Sunset in dark. Every colour is a
 * brand-kit variable, resolved to the hex the browser paints (Monaco only takes hex), and every
 * token colour is at least 4.5:1 on its background: Morning on Linen Beige, Sunset on Aubergine.
 */

let paint: CanvasRenderingContext2D | null | undefined;

/** sRGB 0–255 and alpha 0–1 for any colour the browser understands, oklab() included. */
function srgbOf(computed: string): [number, number, number, number] {
  // A 1×1 canvas converts whatever colour space the browser reports into sRGB pixels.
  if (paint === undefined) {
    paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  }
  if (paint) {
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = computed;
    paint.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 255] = paint.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  }
  // No canvas (tests): read rgb()/rgba() numbers directly.
  const [r = 0, g = 0, b = 0, a = 1] = computed.match(/[\d.]+/g)?.map(Number) ?? [];
  return [r, g, b, a];
}

/**
 * Resolves a CSS colour inside `host`, or mix()'s "colour / percent", to #rrggbb or #rrggbbaa.
 * Chromium reports color-mix() as oklab(), so the opacity is applied here instead, and the colour
 * goes through srgbOf (reading oklab's numbers as RGB made every mixed colour nearly black).
 */
function hexOf(host: HTMLElement, css: string): string {
  const [colour = css, percent] = css.split(" / ");
  const probe = document.createElement("span");
  probe.style.color = colour;
  probe.style.display = "none";
  host.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  const [r, g, b, a] = srgbOf(computed);
  const alpha = percent === undefined ? a : (a * Number(percent)) / 100;
  const hex = (n: number) =>
    Math.round(Math.max(0, Math.min(255, n)))
      .toString(16)
      .padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}${alpha < 1 ? hex(alpha * 255) : ""}`;
}

const kit = (name: string) => `var(--lift-${name})`;
/** A colour at `percent` opacity, for hexOf. */
const mix = (colour: string, percent: number) => `${colour} / ${percent}`;

/** Token colours per mode, by Monarch token type. */
const TOKENS = {
  light: {
    keyword: "claret",
    string: "stormy-teal",
    number: "orchid-dream",
    comment: "twilight-violet",
    type: "deep-azure",
    function: "deep-violet",
    delimiter: "prussian-blue",
    tag: "claret",
    attribute: "stormy-teal",
    regexp: "aged-gold",
    brackets: ["deep-violet", "stormy-teal", "claret"],
  },
  dark: {
    keyword: "heat-marker",
    string: "pistachio",
    number: "moonlit-lilac",
    comment: "rosy-brown",
    type: "electric-cyan",
    function: "sunlit-amber",
    delimiter: "architectural-cream",
    tag: "rain-boots",
    attribute: "sky-blue",
    regexp: "coral-kiss",
    brackets: ["sunlit-amber", "electric-cyan", "coral-kiss"],
  },
} as const;

export const LIFT_THEME = "lift-ground";

/** Defines and applies Lift's Ground theme for the current mode; `host` sits inside .zone-ground. */
export function applyLiftTheme(m: typeof monaco, host: HTMLElement): void {
  const dark = document.documentElement.classList.contains("dark");
  const t = dark ? TOKENS.dark : TOKENS.light;
  const c = (css: string) => hexOf(host, css);
  const k = (name: string) => c(kit(name)).slice(1);
  const rule = (token: string, name: string, fontStyle?: string) => ({
    token,
    foreground: k(name),
    ...(fontStyle ? { fontStyle } : {}),
  });

  m.editor.defineTheme(LIFT_THEME, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "", foreground: c("var(--foreground)").slice(1) },
      rule("keyword", t.keyword, "bold"),
      rule("string", t.string),
      rule("string.escape", t.regexp),
      rule("number", t.number),
      rule("comment", t.comment, "italic"),
      rule("type", t.type),
      rule("type.identifier", t.type),
      rule("identifier.function", t.function),
      rule("delimiter", t.delimiter),
      rule("operator", t.delimiter),
      rule("tag", t.tag),
      rule("metatag", t.tag),
      rule("attribute.name", t.attribute),
      rule("attribute.value", t.string),
      rule("regexp", t.regexp),
      rule("key", t.type),
      rule("variable", t.function),
    ],
    colors: {
      "editor.background": c("var(--background)"),
      "editor.foreground": c("var(--foreground)"),
      "editorLineNumber.foreground": c(mix("var(--muted-foreground)", 70)),
      "editorLineNumber.activeForeground": c("var(--foreground)"),
      "editorCursor.foreground": c("var(--primary)"),
      "editor.selectionBackground": c(mix("var(--primary)", 26)),
      "editor.inactiveSelectionBackground": c(mix("var(--primary)", 14)),
      "editor.lineHighlightBackground": c(mix("var(--foreground)", 5)),
      "editor.lineHighlightBorder": c(mix("var(--foreground)", 0)),
      "editorIndentGuide.background1": c(mix("var(--border)", 80)),
      "editorIndentGuide.activeBackground1": c("var(--border)"),
      "editorWhitespace.foreground": c(mix("var(--muted-foreground)", 35)),
      "editorGutter.background": c("var(--background)"),
      "editorWidget.background": c("var(--card)"),
      "editorWidget.border": c("var(--border)"),
      "editorSuggestWidget.background": c("var(--card)"),
      "editorSuggestWidget.selectedBackground": c(mix("var(--primary)", 18)),
      "editorHoverWidget.background": c("var(--card)"),
      "input.background": c("var(--background)"),
      "input.border": c("var(--border)"),
      focusBorder: c("var(--ring)"),
      "scrollbarSlider.background": c(mix("var(--muted-foreground)", 22)),
      "scrollbarSlider.hoverBackground": c(mix("var(--muted-foreground)", 35)),
      "minimap.background": c("var(--background)"),
      "editorStickyScroll.background": c("var(--card)"),
      "editorStickyScrollHover.background": c("var(--muted)"),
      "editorBracketMatch.background": c(mix("var(--primary)", 18)),
      "editorBracketMatch.border": c(mix("var(--primary)", 60)),
      "editorBracketHighlight.foreground1": c(kit(t.brackets[0])),
      "editorBracketHighlight.foreground2": c(kit(t.brackets[1])),
      "editorBracketHighlight.foreground3": c(kit(t.brackets[2])),
      "editorGutter.addedBackground": c("var(--status-active)"),
      "editorGutter.modifiedBackground": c("var(--status-building)"),
      "editorGutter.deletedBackground": c("var(--status-failed)"),
      "editorOverviewRuler.addedForeground": c("var(--status-active)"),
      "editorOverviewRuler.modifiedForeground": c("var(--status-building)"),
      "editorOverviewRuler.deletedForeground": c("var(--status-failed)"),
      "findMatch.background": c(mix(kit("sunlit-amber"), 45)),
      "editor.findMatchBackground": c(mix(kit("sunlit-amber"), 45)),
      "editor.findMatchHighlightBackground": c(mix(kit("sunlit-amber"), 22)),
    },
  });
  m.editor.setTheme(LIFT_THEME);
}
