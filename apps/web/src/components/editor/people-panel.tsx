"use client";

import { EyeIcon, EyeOffIcon } from "lucide-react";
import { Pup } from "@/components/brand/pup";
import { Button } from "@/components/ui/button";
import { fileName, type Person, presenceVar } from "@/lib/editor-files";
import { cn } from "@/lib/utils";

/** One person in the editor, with the files they have open. */
export interface PersonHere extends Person {
  files: string[];
}

/**
 * Who's in the editor (UI-03): each person's colour, the files they have open, whether they're
 * typing, and Follow, which keeps their cursor on your screen as they move around.
 */
export function PeoplePanel({
  people,
  following,
  onFollow,
}: {
  people: PersonHere[];
  following: string | null;
  onFollow: (userId: string | null) => void;
}) {
  const others = people.filter((person) => !person.self);
  return (
    <section aria-label="People" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {others.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
          <Pup pose="looking" className="w-20" />
          <p className="font-heading font-medium text-sm">Just you for now</p>
          <p className="text-muted-foreground text-xs">
            Teammates show here when they open a file you have open.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-1 p-2">
          {people.map((person) => {
            const isFollowed = following === person.user.id;
            return (
              <li
                key={person.user.id}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl p-2",
                  isFollowed && "bg-primary/10",
                )}
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full font-semibold text-background text-xs",
                    person.typing && "ground-typing",
                  )}
                  style={{ background: presenceVar(person.user.color) }}
                  aria-hidden="true"
                >
                  {person.user.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium text-sm">
                    {person.user.name}
                    {person.self ? <span className="text-muted-foreground"> (you)</span> : null}
                  </span>
                  <span className="truncate font-mono text-[0.7rem] text-muted-foreground">
                    {person.typing ? "Typing in " : "In "}
                    {person.files.map(fileName).join(", ")}
                  </span>
                </div>
                {person.self ? null : (
                  <Button
                    variant={isFollowed ? "secondary" : "ghost"}
                    size="sm"
                    aria-pressed={isFollowed}
                    onClick={() => onFollow(isFollowed ? null : person.user.id)}
                  >
                    {isFollowed ? (
                      <EyeOffIcon aria-hidden="true" />
                    ) : (
                      <EyeIcon aria-hidden="true" />
                    )}
                    {isFollowed ? "Stop" : "Follow"}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
