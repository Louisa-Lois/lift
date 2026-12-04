"use client";

import type { ProjectDetail } from "@lift/shared";
import {
  BanIcon,
  BoxIcon,
  CircleCheckIcon,
  CircleXIcon,
  DatabaseIcon,
  GitCommitHorizontalIcon,
  HammerIcon,
  KeyRoundIcon,
  LoaderIcon,
  type LucideIcon,
  PencilIcon,
  RocketIcon,
  RotateCwIcon,
  SettingsIcon,
  SparklesIcon,
  StethoscopeIcon,
  Trash2Icon,
  UserIcon,
  UserMinusIcon,
  UserPlusIcon,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AiMark } from "@/components/atmosphere/ai-mark";
import { PulseDot } from "@/components/pulse-dot";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { type ActivityIcon, type ActivityTone, describeEvent } from "@/lib/activity";
import { timeAgo } from "@/lib/format";
import { useMembers } from "@/lib/hooks/use-members";
import { useNow } from "@/lib/hooks/use-now";
import { useProjectActivity } from "@/lib/hooks/use-project-activity";
import { cn } from "@/lib/utils";

const ICONS: Record<ActivityIcon, LucideIcon> = {
  deploy: RocketIcon,
  building: HammerIcon,
  starting: LoaderIcon,
  live: CircleCheckIcon,
  failed: CircleXIcon,
  canceled: BanIcon,
  service: BoxIcon,
  settings: SettingsIcon,
  deleted: Trash2Icon,
  restarted: RotateCwIcon,
  database: DatabaseIcon,
  variables: KeyRoundIcon,
  project: PencilIcon,
  joined: UserPlusIcon,
  left: UserMinusIcon,
  member: UserIcon,
  assistant: SparklesIcon,
  diagnosis: StethoscopeIcon,
  commit: GitCommitHorizontalIcon,
};

/** Lines shown before "Show more": enough to see what's going on without a wall of history. */
const FIRST = 10;

/** Each tone's ring and colour, from the theme's status colours and the primary. */
const TONES: Record<ActivityTone, string> = {
  success: "border-status-active/40 bg-status-active/10 text-status-active",
  failed: "border-status-failed/40 bg-status-failed/10 text-status-failed",
  progress: "border-status-building/40 bg-status-building/10 text-status-building",
  assistant: "border-primary/40 bg-primary/10 text-primary",
  neutral: "border-border bg-muted text-muted-foreground",
};

/**
 * The project's activity feed (docs/prd/02-frontend.md, the canvas's activity rail): who deployed
 * what, what went live or failed, what the assistant did, newest first. The page's event stream
 * puts each new event at the top as it happens.
 */
export function ActivityFeed({ project }: { project: ProjectDetail }) {
  const activity = useProjectActivity(project.id);
  const members = useMembers(project.id);
  const now = useNow(true, 30_000);
  const [limit, setLimit] = useState(FIRST);
  const items = useMemo(() => {
    const names = new Map(project.services.map((service) => [service.id, service.name]));
    const logins = new Map(
      (members.data?.data ?? []).map((member) => [member.userId, member.user.login]),
    );
    const context = {
      serviceName: (serviceId: string) => names.get(serviceId) ?? "a deleted service",
      userLogin: (userId: string) => logins.get(userId),
    };
    return (activity.data?.data ?? []).flatMap((event) => {
      const item = describeEvent(event, context);
      return item ? [{ event, item }] : [];
    });
  }, [activity.data, members.data, project.services]);

  return (
    <section aria-labelledby="activity-heading" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h2
          id="activity-heading"
          className="zone-label font-semibold text-muted-foreground text-xs"
        >
          Mission log
        </h2>
        <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
          <PulseDot />
          Live
        </span>
      </div>
      {activity.isPending ? (
        <div role="status" aria-label="Loading activity" className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-12 rounded-lg" />
          ))}
        </div>
      ) : activity.isError ? (
        <div className="flex flex-col items-start gap-2 text-muted-foreground text-sm">
          <p>Couldn't load the activity.</p>
          <Button variant="outline" size="sm" onClick={() => void activity.refetch()}>
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nothing yet. Deploys, fixes and changes show up here as they happen.
        </p>
      ) : (
        <ol aria-label="Recent activity" className="flex flex-col">
          {items.slice(0, limit).map(({ event, item }, index, shown) => {
            const Icon = ICONS[item.icon];
            return (
              <li
                key={event.id}
                className="relative flex gap-3 pb-4 last:pb-0 motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:animate-in"
              >
                {index < shown.length - 1 ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-8 bottom-0 left-3.5 w-px bg-border"
                  />
                ) : null}
                <span
                  aria-hidden="true"
                  className={cn(
                    "relative flex size-7 shrink-0 items-center justify-center rounded-full border",
                    TONES[item.tone],
                  )}
                >
                  <Icon
                    className={cn(
                      "size-3.5",
                      item.icon === "starting" && "motion-safe:animate-spin",
                    )}
                  />
                  {event.actorType === "agent" ? (
                    <span className="absolute -top-1.5 -right-1.5 rounded-full bg-card p-px">
                      <AiMark className="size-3.5" />
                    </span>
                  ) : null}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
                  <p className="text-sm leading-snug">
                    {item.href ? (
                      <Link href={item.href} scroll={false} className="hover:underline">
                        {item.title}
                      </Link>
                    ) : (
                      item.title
                    )}
                  </p>
                  {item.detail ? (
                    <p
                      className="truncate font-mono text-muted-foreground text-xs"
                      title={item.detail}
                    >
                      {item.detail}
                    </p>
                  ) : null}
                  <time dateTime={event.createdAt} className="text-muted-foreground text-xs">
                    {timeAgo(event.createdAt, now)}
                  </time>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {items.length > limit ? (
        <Button
          variant="ghost"
          size="sm"
          className="w-fit text-muted-foreground"
          onClick={() => setLimit(items.length)}
        >
          Show {items.length - limit} more
        </Button>
      ) : null}
    </section>
  );
}
