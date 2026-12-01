/**
 * What "Edit with AI" hands from the Monaco pane to its dialog: the selected code, the code around
 * it for context, and a way to write the accepted suggestion back where the selection was.
 */
export interface AiEditRequest {
  path: string;
  selection: string;
  before: string;
  after: string;
  /**
   * Replaces the selection with `replacement` in the shared document, as one undo step, when that
   * code is still exactly what was selected. "changed" when someone edited it in the meantime.
   */
  apply(replacement: string): "applied" | "changed";
  /** Lets go of the selection's highlight, when the dialog closes without applying. */
  release(): void;
}
