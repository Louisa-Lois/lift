"use client";

import { AI_EDIT_LIMITS, type EditSuggestion, isLiftApiError } from "@lift/shared";
import { useMutation } from "@tanstack/react-query";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Pup } from "@/components/brand/pup";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { AiEditRequest } from "./ai-edit";
import { LazyDiffView } from "./lazy-diff-view";

function errorText(error: unknown): string {
  if (isLiftApiError(error)) return error.detail || error.title;
  return "Lift couldn't be reached. Try again.";
}

function linesOf(text: string): string {
  const count = text.replace(/\n$/, "").split("\n").length;
  return count === 1 ? "1 line" : `${count} lines`;
}

/** One-click starting points for the instruction. */
const SUGGESTIONS = [
  "Add a /health route",
  "Read the port from PORT",
  "Handle errors here",
  "Explain this with comments",
];

/**
 * "Edit with AI" in the live editor: describe a change to the selected code, see the assistant's
 * suggestion as a diff (still editable), and accept it into the shared document, where everyone
 * with the file open sees it at once. Nothing changes until Accept.
 */
export function AiEditDialog({
  serviceId,
  request,
  onClose,
}: {
  serviceId: string;
  request: AiEditRequest;
  onClose: () => void;
}) {
  const [instruction, setInstruction] = useState("");
  const [proposal, setProposal] = useState<EditSuggestion | null>(null);
  const [edited, setEdited] = useState("");
  const [stale, setStale] = useState(false);
  const suggest = useMutation({
    mutationFn: () =>
      api.editor.suggest(serviceId, {
        path: request.path,
        instruction: instruction.trim(),
        selection: request.selection,
        before: request.before,
        after: request.after,
      }),
    onSuccess: (suggestion) => {
      setProposal(suggestion);
      setEdited(suggestion.replacement);
    },
  });

  function close() {
    request.release();
    onClose();
  }

  function accept() {
    if (request.apply(edited) === "applied") {
      toast.success("Applied. Everyone with this file open sees the change.");
      onClose();
    } else {
      setStale(true);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <SparklesIcon className="size-4 text-primary" aria-hidden="true" />
            Edit with AI
          </DialogTitle>
          <DialogDescription>
            Lift's assistant rewrites the selected code in{" "}
            <code className="font-mono text-xs">{request.path}</code>. Nothing changes until you
            accept.
          </DialogDescription>
        </DialogHeader>

        {proposal === null ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (instruction.trim() !== "" && !suggest.isPending) suggest.mutate();
            }}
          >
            <Input
              autoFocus
              value={instruction}
              onChange={(event) => setInstruction(event.target.value)}
              maxLength={AI_EDIT_LIMITS.instructionChars}
              disabled={suggest.isPending}
              aria-label="What should change?"
              placeholder="Describe the change, such as “Make the heading say Hello from Lift”"
            />
            <fieldset className="flex flex-wrap gap-1.5">
              <legend className="sr-only">Suggestions</legend>
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  disabled={suggest.isPending}
                  onClick={() => setInstruction(suggestion)}
                  className="rounded-full border bg-muted/50 px-2.5 py-1 text-xs transition-colors hover:border-primary/60 hover:bg-primary/10 disabled:opacity-50"
                >
                  {suggestion}
                </button>
              ))}
            </fieldset>
            <p className="text-muted-foreground text-xs">
              {linesOf(request.selection)} selected. The assistant also reads the code around it.
            </p>
            {suggest.isPending ? (
              <div className="flex items-center gap-3 rounded-xl bg-muted/50 p-3" role="status">
                <Pup pose="thinking" className="w-12" />
                <p className="text-muted-foreground text-sm">
                  Reading your code and writing the change…
                </p>
              </div>
            ) : null}
            {suggest.isError ? (
              <p role="alert" className="text-destructive text-sm">
                {errorText(suggest.error)}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={instruction.trim() === "" || suggest.isPending}>
                {suggest.isPending ? (
                  <>
                    <Loader2Icon className="animate-spin" aria-hidden="true" />
                    Lift is writing…
                  </>
                ) : (
                  "Suggest"
                )}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm">{proposal.summary}</p>
            <div className="relative h-[50vh] min-h-64 overflow-hidden rounded-md border">
              <LazyDiffView
                path={request.path}
                original={request.selection}
                modified={proposal.replacement}
                onChange={setEdited}
              />
            </div>
            <p className="text-muted-foreground text-xs">
              Red is your code as it is, green is the suggestion. You can still edit the suggestion
              before accepting it.
            </p>
            {stale ? (
              <p role="alert" className="text-destructive text-sm">
                The code changed while Lift was writing, so nothing was applied. Close this, select
                the code again and retry.
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setProposal(null);
                  setStale(false);
                }}
              >
                Try again
              </Button>
              <Button type="button" onClick={accept} disabled={stale}>
                Accept
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
