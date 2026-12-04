import { HocuspocusProvider } from "@hocuspocus/provider";
import { COLLAB_TEXT_NAME, type EditorSession, isLiftApiError } from "@lift/shared";
import { MonacoBinding } from "y-monaco";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { api } from "@/lib/api";
import { COLLAB_URL } from "@/lib/collab";
import { type AwarenessState, othersIn, type Person, peopleIn } from "@/lib/editor-files";
import type { monaco } from "./monaco";

export type Connection = "connecting" | "connected" | "disconnected";

/** What a file's tab and the header show; each report changes only the fields it has. */
export interface LiveFileState {
  connection?: Connection;
  /** Why the file can't be edited live: the API or the collab server refused it. */
  error?: string | null;
  readOnly?: boolean;
  /** The file has Windows line endings, which the editor can't keep yet: it opens read-only. */
  crlf?: boolean;
  people?: Person[];
  /** The file has been connected at least once: losing the connection now means "Reconnecting". */
  everConnected?: boolean;
  /** The server has sent the document and who has it open; false again once the connection drops. */
  synced?: boolean;
}

export interface LiveFile {
  readonly model: monaco.editor.ITextModel;
  readOnly: boolean;
  /** Where the cursor and scroll were, kept while another tab is on screen. */
  viewState: monaco.editor.ICodeEditorViewState | null;
  /** Everyone else's connections to this file, for their cursors. */
  others(): ReturnType<typeof othersIn>;
  /** Where a person's cursor is in this file, for follow mode; null when they aren't here. */
  cursorOf(userId: string): { lineNumber: number; column: number } | null;
  dispose(): void;
}

/** The mock collaboration mode: no collab server, a pretend teammate on the page instead. */
const MOCK_COLLAB = process.env.NEXT_PUBLIC_USE_MOCKS === "1";

function reasonOf(error: unknown): string {
  if (isLiftApiError(error)) return error.fields?.path ?? error.detail ?? error.title;
  return "Lift didn't answer. Check your connection, then open the file again.";
}

/**
 * One file's live document (FE-13): a session from the API, a Hocuspocus provider on the collab
 * server, and y-monaco binding its shared text to a Monaco model. The provider asks for a fresh
 * session on every connection after the first, because a collab token lasts 10 minutes.
 */
export function openLiveFile(options: {
  monaco: typeof monaco;
  serviceId: string;
  path: string;
  editor: monaco.editor.IStandaloneCodeEditor;
  onState: (state: LiveFileState) => void;
  onCursors: () => void;
}): LiveFile {
  const { monaco, serviceId, path, editor, onState, onCursors } = options;
  const doc = new Y.Doc();
  const text = doc.getText(COLLAB_TEXT_NAME);
  const model = monaco.editor.createModel(
    "",
    undefined,
    monaco.Uri.from({ scheme: "lift", path: `/${path}` }),
  );
  let provider: HocuspocusProvider | null = null;
  let binding: MonacoBinding | null = null;
  let awareness: Awareness | null = null;
  let mock: { dispose(): void } | null = null;
  let disposed = false;
  let typingTimer: ReturnType<typeof setTimeout> | undefined;
  const states = (): AwarenessState[] =>
    awareness
      ? [...awareness.getStates()].map(([clientId, state]) => ({ ...state, clientId }))
      : [];

  // Your own edits (the binding is their origin) tell the others you're typing, for 2 seconds.
  doc.on("update", (_update: Uint8Array, origin: unknown) => {
    if (!binding || origin !== binding || !awareness) return;
    awareness.setLocalStateField("typingAt", Date.now());
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => awareness?.setLocalStateField("typingAt", null), 2000);
  });

  const file: LiveFile = {
    model,
    readOnly: true,
    viewState: null,
    others: () => othersIn(states(), doc.clientID),
    cursorOf(userId) {
      for (const state of states()) {
        if (state.clientId === doc.clientID) continue;
        const user = state.user as { id?: string } | undefined;
        const selection = state.selection as { head?: Y.RelativePosition } | undefined;
        if (user?.id !== userId || !selection?.head) continue;
        const absolute = Y.createAbsolutePositionFromRelativePosition(selection.head, doc);
        if (!absolute || absolute.type !== text) continue;
        return model.getPositionAt(absolute.index);
      }
      return null;
    },
    dispose() {
      disposed = true;
      clearTimeout(typingTimer);
      mock?.dispose();
      binding?.destroy();
      provider?.destroy();
      if (!provider) awareness?.destroy();
      model.dispose();
      doc.destroy();
    },
  };

  function connect(session: EditorSession) {
    let first: string | null = session.token;
    provider = new HocuspocusProvider({
      url: COLLAB_URL,
      name: session.documentName,
      document: doc,
      token: async () => {
        const token = first;
        first = null;
        return token ?? (await api.editor.session(serviceId, { path })).token;
      },
      onStatus: ({ status }) =>
        onState({
          connection: status as Connection,
          ...(status === "connected" ? { everConnected: true } : { synced: false }),
        }),
      onSynced: () => {
        onState({ synced: true, people: peopleIn(states(), doc.clientID) });
        // y-monaco keeps offsets in step only with \n line endings; Monaco rewrites \r\n.
        if (!text.toString().includes("\r")) return;
        file.readOnly = true;
        onState({ crlf: true, readOnly: true });
      },
      onAuthenticationFailed: () =>
        onState({
          connection: "disconnected",
          error: "The live editor refused this file. Close it and open it again.",
        }),
      // Not the states this callback gets: the provider spreads each state over its clientId, so
      // a state from another browser could claim to be yours. `states()` keeps the real one.
      onAwarenessChange: () => {
        onState({ people: peopleIn(states(), doc.clientID) });
        onCursors();
      },
    });
    provider.setAwarenessField("user", session.user);
    awareness = provider.awareness;
    binding = new MonacoBinding(text, model, new Set([editor]), provider.awareness);
    file.readOnly = session.readOnly;
    onState({ readOnly: session.readOnly });
  }

  /** Mock mode: the same session from the API's mocks, and a local document with a teammate. */
  async function connectMock(session: EditorSession) {
    const { startMockSession } = await import("@/mocks/mock-collab");
    if (disposed) return;
    awareness = new Awareness(doc);
    awareness.setLocalStateField("user", session.user);
    awareness.on("change", () => {
      onState({ people: peopleIn(states(), doc.clientID) });
      onCursors();
    });
    mock = startMockSession({
      doc,
      text,
      path,
      awareness,
      bind: () => {
        binding = new MonacoBinding(text, model, new Set([editor]), awareness);
        return binding;
      },
    });
    file.readOnly = session.readOnly;
    onState({
      readOnly: session.readOnly,
      connection: "connected",
      everConnected: true,
      synced: true,
      people: peopleIn(states(), doc.clientID),
    });
  }

  onState({ connection: "connecting", error: null });
  api.editor.session(serviceId, { path }).then(
    (session) => {
      if (disposed) return;
      if (MOCK_COLLAB) void connectMock(session);
      else connect(session);
    },
    (error: unknown) => {
      if (!disposed) onState({ connection: "disconnected", error: reasonOf(error) });
    },
  );
  return file;
}
