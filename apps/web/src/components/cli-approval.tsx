"use client";

import { isLiftApiError, StartCliLoginResponse } from "@lift/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import "@/components/brand/brand.css";
import { Pup } from "@/components/brand/pup";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { useCliLoginDecision } from "@/lib/hooks/use-cli-login";

const CliLoginCode = StartCliLoginResponse.shape.code;

/** The page's one column: the question and every outcome share its width. */
function Column({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6 py-4 md:py-10">{children}</div>
  );
}

/** The code, one character per tile, so it's easy to check against the terminal. */
function CodeTiles({ code }: { code: string }) {
  const chars = Array.from(code, (char, position) => ({ char, position }));
  return (
    <div className="flex flex-col items-center gap-2">
      <p className="text-muted-foreground text-xs">Login code</p>
      <span className="sr-only">{code}</span>
      <div aria-hidden="true" className="flex items-center justify-center gap-1 sm:gap-1.5">
        {chars.map(({ char, position }) =>
          char === "-" ? (
            <span
              key={position}
              className="w-3 text-center font-mono text-2xl text-muted-foreground"
            >
              –
            </span>
          ) : (
            <span
              key={position}
              className="grid h-12 w-[min(2.5rem,8.5vw)] place-items-center rounded-lg border-2 border-primary/50 bg-background font-mono font-semibold text-xl sm:h-14 sm:w-10 sm:text-2xl"
            >
              {char}
            </span>
          ),
        )}
      </div>
    </div>
  );
}

/**
 * /cli-auth?code=… (FE-11): where `lift login` sends you to let that CLI sign in as you. The code
 * is shown large, so you can check it against your terminal before you approve.
 */
export function CliApproval() {
  const code = useSearchParams().get("code")?.trim() ?? "";
  const decision = useCliLoginDecision();

  if (!CliLoginCode.safeParse(code).success) {
    return (
      <Column>
        <EmptyState
          pup="confused"
          title="This link has no login code"
          description="Run lift login again, and open the link it gives you."
        />
      </Column>
    );
  }

  if (decision.isSuccess) {
    return (
      <Column>
        {decision.data.status === "approved" ? (
          <EmptyState
            pup="success"
            title="The CLI is signed in"
            description="You can close this tab and go back to your terminal."
          />
        ) : (
          <EmptyState pup="sleeping" title="Denied" description="The CLI won't be signed in." />
        )}
      </Column>
    );
  }

  // The code is unknown, expired or already decided: nothing left to do here.
  const error = decision.error;
  if (isLiftApiError(error) && (error.status === 404 || error.status === 409)) {
    return (
      <Column>
        <EmptyState pup="failed" title="This code can't be used" description={error.detail} />
      </Column>
    );
  }
  const failure = error
    ? isLiftApiError(error)
      ? error.detail
      : "Lift didn't answer. Check your connection and try again."
    : null;

  return (
    <div className="mx-auto flex w-full max-w-[44rem] flex-col items-center py-2 md:py-6">
      <div className="page-hero shape-blob-round relative w-full overflow-hidden border px-6 py-12 sm:px-16 md:px-24 md:py-16">
        <div aria-hidden="true" className="page-hero-stars" />
        <div className="relative mx-auto flex max-w-[24rem] flex-col items-center gap-5 text-center">
          <Pup pose="looking" className="w-28" />
          <div className="flex flex-col gap-2">
            <p className="zone-label font-mono text-primary text-xs">lift login</p>
            <h1 className="zone-display text-3xl sm:text-4xl">Sign in to the lift CLI?</h1>
            <p className="text-muted-foreground text-sm">
              Approve only if you just ran <code className="font-mono">lift login</code> and this
              code matches the one in your terminal.
            </p>
          </div>
          <CodeTiles code={code} />
          {failure ? (
            <p role="alert" className="w-full rounded-2xl border bg-card p-4 text-sm">
              {failure}
            </p>
          ) : null}
          <div className="flex w-full flex-col gap-3 sm:flex-row">
            <Button
              size="lg"
              className="h-11 w-full rounded-full sm:w-auto sm:flex-1"
              disabled={decision.isPending}
              onClick={() => decision.mutate({ code, approve: true })}
            >
              Approve
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="h-11 w-full rounded-full sm:w-auto sm:flex-1"
              disabled={decision.isPending}
              onClick={() => decision.mutate({ code, approve: false })}
            >
              Deny
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            The CLI gets a token with full access to your account. You can revoke it in{" "}
            <Link href="/account/tokens" className="text-foreground underline underline-offset-4">
              API tokens
            </Link>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
