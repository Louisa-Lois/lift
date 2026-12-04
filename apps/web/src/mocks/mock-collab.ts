import { COLLAB_TEXT_NAME, presenceColor } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import type { MonacoBinding } from "y-monaco";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";
import { draftText } from "./editor-samples";

/**
 * The editor's mock collaboration mode (docs/prd/02-frontend.md, "Mocks, so you never wait"): no
 * collab server, so each file's document is seeded here with the demo's live draft, and a pretend
 * teammate shares it through a second in-memory Y.Doc on the same page. They move their cursor
 * around, and in server.js they type now and then, so presence, cursors, follow mode and the
 * typing indicator all have something real to show. Only ever loaded with NEXT_PUBLIC_USE_MOCKS=1.
 */

const teammate = (user: (typeof fixtures.users)["editor"]) => ({
  id: user.id,
  name: user.name ?? user.login,
  color: presenceColor(user.id),
  avatarUrl: user.avatarUrl,
});

/** Who joins which file, and whether they type. */
const VISITORS: Record<string, { user: ReturnType<typeof teammate>; types: boolean }[]> = {
  "server.js": [{ user: teammate(fixtures.users.editor), types: true }],
  "src/routes/orders.js": [{ user: teammate(fixtures.users.viewer), types: false }],
};

const NOTE = "// Kwame: we could cache this for a minute";

export function startMockSession({
  doc,
  text,
  path,
  awareness,
  bind,
}: {
  doc: Y.Doc;
  text: Y.Text;
  path: string;
  /** Your side's awareness, which the binding and the people list read. */
  awareness: Awareness;
  /** Creates the Monaco binding once the text is in place. */
  bind: () => MonacoBinding;
}): { dispose(): void } {
  if (text.length === 0) text.insert(0, draftText(path));
  bind();

  const timers: number[] = [];
  const cleanups: (() => void)[] = [];

  for (const [index, visitor] of (VISITORS[path] ?? []).entries()) {
    const peerDoc = new Y.Doc();
    Y.applyUpdate(peerDoc, Y.encodeStateAsUpdate(doc));
    // Keep the two documents in step, without echoing an update back where it came from.
    const toPeer = (update: Uint8Array, origin: unknown) => {
      if (origin !== peerDoc) Y.applyUpdate(peerDoc, update, doc);
    };
    const toYou = (update: Uint8Array, origin: unknown) => {
      if (origin !== doc) Y.applyUpdate(doc, update, peerDoc);
    };
    doc.on("update", toPeer);
    peerDoc.on("update", toYou);

    const peerAwareness = new Awareness(peerDoc);
    const forward = ({ added, updated, removed }: Record<string, number[]>) => {
      const changed = [...(added ?? []), ...(updated ?? []), ...(removed ?? [])];
      applyAwarenessUpdate(awareness, encodeAwarenessUpdate(peerAwareness, changed), "mock");
    };
    peerAwareness.on("update", forward);
    peerAwareness.setLocalState({ user: visitor.user });

    const body = peerDoc.getText(COLLAB_TEXT_NAME);
    const placeCursor = (offset: number, length = 0) => {
      const at = Math.max(0, Math.min(offset, body.length));
      peerAwareness.setLocalStateField("selection", {
        anchor: Y.createRelativePositionFromTypeIndex(body, at),
        head: Y.createRelativePositionFromTypeIndex(body, Math.min(at + length, body.length)),
      });
    };

    // Wander between lines, then (for the typer) write a note and take it out again.
    let step = 0;
    const lineStarts = () => {
      const starts = [0];
      const s = body.toString();
      for (let i = 0; i < s.length; i++) if (s[i] === "\n") starts.push(i + 1);
      return starts;
    };
    const tick = () => {
      step++;
      const starts = lineStarts();
      const line = starts[(step * 5 + index * 3) % Math.max(starts.length - 1, 1)] ?? 0;
      if (!visitor.types || step % 3 !== 0) {
        placeCursor(line + 2, step % 2 === 0 ? 6 : 0);
        return;
      }
      const anchor = body.toString().indexOf('app.use("/orders"');
      const at = anchor >= 0 ? anchor : line;
      const existing = body.toString().indexOf(NOTE);
      if (existing >= 0) {
        peerDoc.transact(() => body.delete(existing, NOTE.length + 1));
        placeCursor(existing);
        return;
      }
      let typed = 0;
      peerAwareness.setLocalStateField("typingAt", Date.now());
      const type = window.setInterval(() => {
        if (typed > NOTE.length) {
          window.clearInterval(type);
          peerAwareness.setLocalStateField("typingAt", null);
          return;
        }
        const chunk = typed === NOTE.length ? "\n" : (NOTE[typed] ?? "");
        peerDoc.transact(() => body.insert(at + typed, chunk));
        typed++;
        placeCursor(at + typed);
        peerAwareness.setLocalStateField("typingAt", Date.now());
      }, 55);
      timers.push(type);
    };
    timers.push(window.setTimeout(() => placeCursor(lineStarts()[3 + index] ?? 0), 600));
    timers.push(window.setInterval(tick, 3200 + index * 900));

    cleanups.push(() => {
      doc.off("update", toPeer);
      peerDoc.off("update", toYou);
      peerAwareness.off("update", forward);
      peerAwareness.setLocalState(null);
      applyAwarenessUpdate(
        awareness,
        encodeAwarenessUpdate(peerAwareness, [peerDoc.clientID]),
        "mock",
      );
      peerAwareness.destroy();
      peerDoc.destroy();
    });
  }

  return {
    dispose() {
      for (const timer of timers) {
        window.clearInterval(timer);
        window.clearTimeout(timer);
      }
      for (const cleanup of cleanups) cleanup();
    },
  };
}
