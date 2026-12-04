"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRightIcon,
  BookOpenIcon,
  ChevronsUpDownIcon,
  FolderGit2Icon,
  KeyRoundIcon,
  LayoutGridIcon,
  LogOutIcon,
  type LucideIcon,
  MenuIcon,
  PlugIcon,
  PlusIcon,
  TerminalIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { NewProjectDialog } from "@/components/new-project-dialog";
import { PulseDot } from "@/components/pulse-dot";
import { STATUS_STYLES, StatusDot } from "@/components/status-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Wordmark } from "@/components/wordmark";
import { api } from "@/lib/api";
import { useApiHealth } from "@/lib/hooks/use-api-health";
import { useMe } from "@/lib/hooks/use-me";
import { useProject } from "@/lib/hooks/use-projects";
import { CLI_DOCS_URL, MCP_DOCS_URL, SOURCE_URL } from "@/lib/links";
import { cn } from "@/lib/utils";

/**
 * The frame around every signed-in screen (UI-03): a sidebar with the navigation, the project
 * you're in and its services, the docs, Lift's status and your account, which becomes a drawer
 * on phones. `wide` keeps a slim top bar and gives the page the whole window, for the editor.
 */
export function AppShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  if (wide) {
    return (
      <div className="flex h-dvh flex-col">
        <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
          <div className="flex h-14 items-center gap-6 px-6">
            <Link href="/projects" className="shrink-0">
              <Wordmark className="h-8" />
            </Link>
            <nav aria-label="Main" className="flex items-center gap-4 text-muted-foreground">
              <Link href="/projects" className="transition-colors hover:text-foreground">
                Projects
              </Link>
            </nav>
            <div className="ml-auto">
              <UserMenu compact />
            </div>
          </div>
        </header>
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
      </div>
    );
  }
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 border-sidebar-border border-r bg-sidebar text-sidebar-foreground lg:block">
        <Sidebar />
      </aside>
      <div className="shell-content flex min-w-0 flex-1 flex-col">
        <MobileBar />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}

/** Below `lg`: a bar with the menu button, which opens the sidebar as a drawer. */
function MobileBar() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur lg:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Open the menu">
            <MenuIcon aria-hidden="true" />
          </Button>
        </SheetTrigger>
        <SheetContent
          side="left"
          className="gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground data-[side=left]:w-72 data-[side=left]:sm:max-w-72"
        >
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">
            Lift's navigation and your account.
          </SheetDescription>
          <Sidebar onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
      <Link href="/projects" className="shrink-0">
        <Wordmark className="h-7" />
      </Link>
      <div className="ml-auto">
        <UserMenu compact />
      </div>
    </header>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const projectId = /^\/p\/([^/]+)/.exec(pathname)?.[1] ?? null;
  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto px-3 py-4">
      <Link href="/projects" onClick={onNavigate} className="w-fit px-2">
        <Wordmark className="h-8" />
      </Link>
      <NewProjectDialog
        trigger={
          <Button className="w-full justify-start">
            <PlusIcon aria-hidden="true" />
            New project
          </Button>
        }
        onCreated={(project) => {
          onNavigate?.();
          router.push(`/p/${project.id}`);
        }}
      />
      <nav aria-label="Main" className="flex flex-col gap-0.5">
        <NavLink
          href="/projects"
          icon={LayoutGridIcon}
          active={pathname === "/projects"}
          onNavigate={onNavigate}
        >
          Projects
        </NavLink>
        {projectId ? (
          <ProjectNav projectId={projectId} pathname={pathname} onNavigate={onNavigate} />
        ) : null}
        <NavLink
          href="/new"
          icon={FolderGit2Icon}
          active={pathname.startsWith("/new")}
          onNavigate={onNavigate}
        >
          Deploy from GitHub
        </NavLink>
        <NavLink
          href="/account/tokens"
          icon={KeyRoundIcon}
          active={pathname.startsWith("/account")}
          onNavigate={onNavigate}
        >
          API tokens
        </NavLink>
      </nav>
      <div className="flex flex-col gap-0.5">
        <p className="px-2 pb-1 font-medium text-sidebar-foreground/60 text-xs">Resources</p>
        <NavLink href={CLI_DOCS_URL} icon={TerminalIcon} external>
          CLI
        </NavLink>
        <NavLink href={MCP_DOCS_URL} icon={PlugIcon} external>
          MCP server
        </NavLink>
        <NavLink href={SOURCE_URL} icon={BookOpenIcon} external>
          Source code
        </NavLink>
      </div>
      <div className="mt-auto flex flex-col gap-3">
        <ApiStatus />
        <UserMenu />
      </div>
    </div>
  );
}

function NavLink({
  href,
  icon: Icon,
  active = false,
  external = false,
  onNavigate,
  children,
}: {
  href: string;
  icon: LucideIcon;
  active?: boolean;
  external?: boolean;
  onNavigate?: () => void;
  children: ReactNode;
}) {
  const className = cn(
    "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
    active
      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
      : "text-sidebar-foreground/80",
  );
  if (external) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={className}>
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1">{children}</span>
        <ArrowUpRightIcon className="size-3.5 text-sidebar-foreground/50" aria-hidden="true" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={className}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {children}
    </Link>
  );
}

/** The project you're in, under Projects, with a live status dot per service. */
function ProjectNav({
  projectId,
  pathname,
  onNavigate,
}: {
  projectId: string;
  pathname: string;
  onNavigate?: () => void;
}) {
  // The same query as the page, so this costs no extra request and updates with it.
  const project = useProject(projectId);
  if (!project.data) return null;
  const { name, services } = project.data;
  const here = pathname === `/p/${projectId}`;
  return (
    <div className="ml-4 flex flex-col gap-0.5 border-sidebar-border border-l py-0.5 pl-2">
      <Link
        href={`/p/${projectId}`}
        onClick={onNavigate}
        aria-current={here ? "page" : undefined}
        className={cn(
          "truncate rounded-md px-2 py-1 text-sm outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
          here
            ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
            : "text-sidebar-foreground/80",
        )}
      >
        {name}
      </Link>
      {services.map((service) => {
        const status = service.latestDeployment?.status ?? null;
        return (
          <Link
            key={service.id}
            href={`/p/${projectId}?service=${service.id}&tab=deployments`}
            scroll={false}
            onClick={onNavigate}
            className="flex items-center gap-2 rounded-md px-2 py-1 text-sidebar-foreground/70 text-xs outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <StatusDot status={status} />
            <span className="truncate">{service.name}</span>
            <span className="sr-only">
              : {status ? STATUS_STYLES[status].label : "Not deployed"}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

/** Whether Lift's API answers its health check, from the browser, once a minute. */
function ApiStatus() {
  const health = useApiHealth();
  const ok = health.data?.status === "ok";
  return (
    <div className="flex items-center gap-2 px-2 text-sidebar-foreground/70 text-xs">
      <PulseDot tone={health.isPending ? "neutral" : ok ? "active" : "failed"} pulse={ok} />
      <span role="status">
        {health.isPending
          ? "Checking Lift's status…"
          : ok
            ? "All systems operational"
            : "Lift's API isn't answering"}
      </span>
    </div>
  );
}

function UserMenu({ compact = false }: { compact?: boolean }) {
  const { data: me, isPending } = useMe();
  const queryClient = useQueryClient();
  const router = useRouter();
  if (isPending) {
    return compact ? (
      <Skeleton className="size-8 rounded-full" />
    ) : (
      <Skeleton className="h-12 w-full rounded-lg" />
    );
  }
  if (!me) return null;

  async function signOut() {
    // Leave even if the API is unreachable: the next request signs you out anyway.
    await api.logout().catch(() => undefined);
    queryClient.clear();
    router.replace("/login");
  }

  const avatar = (
    <Avatar className="size-8">
      <AvatarImage src={me.avatarUrl} alt="" />
      <AvatarFallback>{me.login.slice(0, 2).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Account"
        className={
          compact
            ? "rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            : "flex w-full items-center gap-2.5 rounded-lg border border-sidebar-border px-2 py-1.5 text-left outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        }
      >
        {avatar}
        {compact ? null : (
          <>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium text-sm">{me.name ?? me.login}</span>
              <span className="truncate text-sidebar-foreground/60 text-xs">@{me.login}</span>
            </span>
            <ChevronsUpDownIcon
              className="size-4 shrink-0 text-sidebar-foreground/50"
              aria-hidden="true"
            />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={compact ? "end" : "start"}
        side={compact ? "bottom" : "top"}
        className="min-w-56"
      >
        <DropdownMenuLabel className="font-normal">
          <div className="font-medium text-foreground">{me.name ?? me.login}</div>
          <div className="text-muted-foreground text-xs">@{me.login}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account/tokens">
            <KeyRoundIcon />
            API tokens
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={signOut}>
          <LogOutIcon />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
