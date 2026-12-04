import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import { PageHero } from "@/components/brand/page-hero";
import { NewTokenDialog } from "@/components/new-token-dialog";
import { TokenTable } from "@/components/token-table";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "API tokens · Lift" };

/** /account/tokens (FE-11): create a personal token, see it once, revoke it. */
export default function TokensPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHero
        kicker="Account"
        title="API tokens"
        pup="alert"
        description={
          <p>
            A personal token signs in the lift CLI, the MCP server or a script as you. Keep it
            secret, and revoke any you no longer use.
          </p>
        }
        actions={
          <NewTokenDialog
            trigger={
              <Button size="lg" className="rounded-full">
                <PlusIcon aria-hidden="true" />
                New token
              </Button>
            }
          />
        }
      />
      <TokenTable />
    </div>
  );
}
