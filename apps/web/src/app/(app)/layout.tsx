import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { AskLiftProvider } from "@/components/ask-lift/ask-lift";
import { AuthGuard } from "@/components/auth-guard";

// Every signed-in screen: /projects, /new, /p/… (the landing page and /login sit outside).
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell>
      <AuthGuard>
        <AskLiftProvider>{children}</AskLiftProvider>
      </AuthGuard>
    </AppShell>
  );
}
