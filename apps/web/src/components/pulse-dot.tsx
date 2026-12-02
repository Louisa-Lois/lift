import { cn } from "@/lib/utils";

const TONES = {
  active: "bg-status-active",
  failed: "bg-status-failed",
  neutral: "bg-muted-foreground/50",
} as const;

/** A status dot with a ring that pulses outwards, for things that are live. Still for reduced motion. */
export function PulseDot({
  tone = "active",
  pulse = true,
  className,
}: {
  tone?: keyof typeof TONES;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={cn("relative flex size-2 shrink-0", className)}>
      {pulse ? (
        <span
          className={cn(
            "absolute inline-flex size-full rounded-full opacity-60 motion-safe:animate-ping",
            TONES[tone],
          )}
        />
      ) : null}
      <span className={cn("relative inline-flex size-2 rounded-full", TONES[tone])} />
    </span>
  );
}
