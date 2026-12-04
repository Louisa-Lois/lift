import type { ReactNode } from "react";

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;
const ORDERED = /^\s*\d+[.)]\s+/;
const INLINE = /`([^`\n]+)`|\*\*([^*\n]+)\*\*/g;

/** `code` and **bold** within a line. Everything else stays text, which React escapes. */
function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(text.slice(last, index));
    parts.push(
      match[1] !== undefined ? (
        <code
          key={index}
          className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] [font-variant-ligatures:none]"
        >
          {match[1]}
        </code>
      ) : (
        <strong key={index} className="font-semibold">
          {match[2]}
        </strong>
      ),
    );
    last = index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

type Block =
  | { kind: "text"; lines: string[] }
  | { kind: "list"; ordered: boolean; items: string[] };

/** Paragraphs, and runs of "- " or "1. " lines as lists: the little Markdown the prompt allows. */
function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  for (const paragraph of text.split(/\n{2,}/)) {
    let current: Block | null = null;
    for (const line of paragraph.split("\n")) {
      if (line.trim() === "") continue;
      if (BULLET.test(line)) {
        const ordered = ORDERED.test(line);
        if (current?.kind !== "list" || current.ordered !== ordered) {
          current = { kind: "list", ordered, items: [] };
          blocks.push(current);
        }
        current.items.push(line.replace(BULLET, ""));
      } else {
        if (current?.kind !== "text") {
          current = { kind: "text", lines: [] };
          blocks.push(current);
        }
        current.lines.push(line);
      }
    }
  }
  return blocks;
}

/**
 * Lift's answer, formatted without any HTML from the model: paragraphs, lists, `code` and
 * **bold**. Anything else, tags included, shows as the text it is.
 */
export function AnswerText({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 leading-relaxed">
      {blocksOf(text).map((block, b) => {
        if (block.kind === "list") {
          const items = block.items.map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines of one answer, rebuilt from its text
            <li key={i}>{inline(item)}</li>
          ));
          return block.ordered ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: blocks of one answer, rebuilt from its text
            <ol key={b} className="flex list-decimal flex-col gap-1 pl-5">
              {items}
            </ol>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: blocks of one answer, rebuilt from its text
            <ul key={b} className="flex list-disc flex-col gap-1 pl-5">
              {items}
            </ul>
          );
        }
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks of one answer, rebuilt from its text
          <p key={b}>
            {block.lines.map((line, l) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines of one answer, rebuilt from its text
              <span key={l}>
                {l > 0 ? <br /> : null}
                {inline(line)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
