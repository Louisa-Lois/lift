import { type LogStream, REDIS_STREAMS } from "@lift/shared";
import type { Redis } from "ioredis";
import type { Logger } from "./logger";

/** Longer lines are cut, so one minified bundle can't flood the stream. */
export const MAX_LINE_BYTES = 8 * 1024;
const FLUSH_MS = 100;
const MAX_BATCH = 200;

export interface LogSink {
  /** Queues one line; it reaches Redis within 100 ms. */
  write(stream: LogStream, line: string): void;
  /** Shorthand for the worker's own step lines ("Cloning…", "Image built in…"). */
  system(line: string): void;
  /** Sends everything queued. Call it before every status report, so lines precede the end. */
  flush(): Promise<void>;
}

/** Replaces each secret (a clone token, its Basic-auth form…) with ***, wherever it appears. */
export function scrub(line: string, secrets: readonly string[]): string {
  let clean = line;
  for (const secret of secrets) {
    if (secret.length >= 8) clean = clean.split(secret).join("***");
  }
  return clean;
}

/**
 * The variable values to scrub from a deployment's log, since a build or a crashing app may print
 * them: values of 8 characters or more, except plain words like `production`, which are rarely
 * secrets and would otherwise turn ordinary lines ("Creating an optimized production build") into
 * stars.
 */
export function variableSecrets(values: Iterable<string>): string[] {
  return [...values].filter((value) => value.length >= 8 && /[^A-Za-z]/.test(value));
}

export function capLine(line: string): string {
  if (Buffer.byteLength(line) <= MAX_LINE_BYTES) return line;
  const cut = Buffer.from(line).subarray(0, MAX_LINE_BYTES).toString("utf8").replace(/�$/, "");
  return `${cut} … (cut at 8 KB)`;
}

/** A batched writer to one Redis Stream of log lines. */
export interface StreamSink {
  /** Queues one line; it reaches Redis within 100 ms. `ts` is when it was printed (now by default). */
  write(stream: LogStream, line: string, ts?: string): void;
  /** Sends everything queued. */
  flush(): Promise<void>;
}

/**
 * Writes lines to one stream (fields `ts`, `stream`, `line`, plus any constant `fields`, about
 * `maxLength` entries kept) in batches, in order. Every line is scrubbed of `secrets` and capped at
 * 8 KB first. Redis trouble is logged, never thrown: logs must not fail a build or an app.
 */
export function createStreamSink(
  redis: Redis,
  target: { key: string; maxLength: number },
  options: {
    secrets?: readonly string[];
    log: Logger;
    /** Written with every entry, such as the deployment a runtime line came from. */
    fields?: Record<string, string>;
    /** Added to the warning when Redis fails. */
    context?: Record<string, string>;
  },
): StreamSink {
  const { key, maxLength } = target;
  const secrets = options.secrets ?? [];
  const extra = Object.entries(options.fields ?? {}).flat();
  let queue: { ts: string; stream: LogStream; line: string }[] = [];
  let timer: NodeJS.Timeout | undefined;
  let sending: Promise<void> = Promise.resolve();

  function send(): Promise<void> {
    if (timer) clearTimeout(timer);
    timer = undefined;
    const batch = queue;
    queue = [];
    if (batch.length === 0) return sending;
    // Chained, so batches land in the order they were written.
    sending = sending.then(async () => {
      const pipeline = redis.pipeline();
      for (const entry of batch) {
        pipeline.xadd(
          key,
          "MAXLEN",
          "~",
          String(maxLength),
          "*",
          "ts",
          entry.ts,
          "stream",
          entry.stream,
          "line",
          entry.line,
          ...extra,
        );
      }
      try {
        await pipeline.exec();
      } catch (error) {
        options.log.warn({ err: error, ...options.context }, "couldn't write log lines");
      }
    });
    return sending;
  }

  function write(source: LogStream, line: string, ts = new Date().toISOString()): void {
    queue.push({ ts, stream: source, line: capLine(scrub(line, secrets)) });
    if (queue.length >= MAX_BATCH) void send();
    else timer ??= setTimeout(() => void send(), FLUSH_MS);
  }

  return { write, flush: send };
}

/**
 * A deployment's build and deploy log, `logs:dep:{deploymentId}` (about 5,000 entries kept). The
 * API appends the end marker when the deployment finishes.
 */
export function createLogSink(
  redis: Redis,
  deploymentId: string,
  options: { secrets?: readonly string[]; log: Logger },
): LogSink {
  const stream = REDIS_STREAMS.deploymentLogs;
  const sink = createStreamSink(
    redis,
    { key: stream.key(deploymentId), maxLength: stream.maxLength },
    { secrets: options.secrets, log: options.log, context: { deploymentId } },
  );
  return {
    write: (source, line) => sink.write(source, line),
    system: (line) => sink.write("system", line),
    flush: sink.flush,
  };
}
