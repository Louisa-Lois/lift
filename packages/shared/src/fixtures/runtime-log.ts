import type { LogEntry } from "../schemas/logs";
import { fixtureIds } from "./ids";

/** [seconds after the start, text] */
type Line = readonly [number, string];

/** Turns lines into runtime entries with Redis Stream IDs (`{ms}-{seq}`) and ISO timestamps. */
function render(startIso: string, lines: readonly Line[]): LogEntry[] {
  const start = Date.parse(startIso);
  return lines.map(([seconds, line], sequence) => {
    const at = start + seconds * 1_000;
    return { id: `${at}-${sequence}`, ts: new Date(at).toISOString(), stream: "runtime", line };
  });
}

/** What the demo shop's running apps printed (BE-12), for the Logs tab in mock mode. */
export const runtimeLogs: Record<string, LogEntry[]> = {
  [fixtureIds.services.web]: render("2026-11-21T09:30:00Z", [
    [0, "  ▲ Next.js 16.4.6"],
    [0, "  - Local:        http://localhost:3000"],
    [0, "  - Network:      http://0.0.0.0:3000"],
    [1, " ✓ Starting..."],
    [2, " ✓ Ready in 412ms"],
    [30, "GET / 200 in 38ms"],
    [45, "GET /_next/static/chunks/main.js 200 in 3ms"],
    [92, "GET / 200 in 11ms"],
    [140, "GET /favicon.ico 404 in 2ms"],
    [301, "GET / 200 in 9ms"],
  ]),
  [fixtureIds.services.api]: render("2026-11-21T09:31:00Z", [
    [0, "> express-postgres@1.0.0 start"],
    [0, "> node server.js"],
    [1, "Connected to Postgres"],
    [1, "Listening on port 3000"],
    [12, "GET /health 200 2ms"],
    [40, "POST /notes 201 18ms"],
    [41, "GET /notes 200 6ms"],
    [
      65,
      '\u001b[31mError: duplicate key value violates unique constraint "notes_title_key"\u001b[39m',
    ],
    [65, "    at Parser.parseErrorMessage (/app/node_modules/pg-protocol/dist/parser.js:283:98)"],
    [66, "POST /notes 409 7ms"],
    [90, "GET /health 200 1ms"],
  ]),
};
