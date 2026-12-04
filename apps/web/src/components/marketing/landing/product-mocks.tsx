/**
 * Small drawings of Lift's own screens for the landing page, built from the theme so they take
 * each zone's colours. They stand in for screenshots; each has a label for screen readers.
 */

const CODE: { indent: number; parts: [string, string][] }[] = [
  {
    indent: 0,
    parts: [
      ["import", "keyword"],
      [" express ", "plain"],
      ["from", "keyword"],
      [' "express";', "string"],
    ],
  },
  {
    indent: 0,
    parts: [
      ["const", "keyword"],
      [" app = express();", "plain"],
    ],
  },
  { indent: 0, parts: [["", "plain"]] },
  {
    indent: 0,
    parts: [
      ["app.get(", "plain"],
      ['"/"', "string"],
      [", (req, res) => {", "plain"],
    ],
  },
  {
    indent: 1,
    parts: [
      ["res.send(", "plain"],
      ['"Hello from Lift"', "string"],
      [");", "plain"],
    ],
  },
  { indent: 0, parts: [["});", "plain"]] },
  { indent: 0, parts: [["", "plain"]] },
  {
    indent: 0,
    parts: [
      ["app.listen(process.env.", "plain"],
      ["PORT", "keyword"],
      [");", "plain"],
    ],
  },
];

const TONE: Record<string, string> = {
  keyword: "text-primary",
  string: "text-(--log-runtime)",
  plain: "text-card-foreground",
};

export function EditorMock() {
  return (
    <figure
      aria-label="The live editor: a file tree, the code, and two teammates' named cursors"
      className="overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-xl"
    >
      <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5 text-xs">
        <span className="font-medium">web · main</span>
        <div className="flex items-center gap-2">
          <span className="flex -space-x-1.5">
            <span className="size-5 rounded-full border-2 border-card bg-(--presence-1)" />
            <span className="size-5 rounded-full border-2 border-card bg-(--presence-3)" />
          </span>
          <span className="rounded-full bg-primary px-2.5 py-1 font-medium text-primary-foreground">
            Commit &amp; deploy
          </span>
        </div>
      </div>
      <div className="grid grid-cols-[7.5rem_minmax(0,1fr)]">
        <ul className="flex flex-col gap-1 border-r px-3 py-3 font-mono text-[0.7rem] text-muted-foreground">
          <li>▾ src</li>
          <li className="rounded bg-muted px-1.5 text-card-foreground">server.ts</li>
          <li className="pl-1.5">routes.ts</li>
          <li>package.json</li>
          <li>Dockerfile</li>
        </ul>
        <pre className="overflow-hidden px-4 py-3 font-mono text-[0.72rem] leading-6">
          {CODE.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing, never reordered
            <div key={i} className="relative" style={{ paddingLeft: `${line.indent * 1.25}rem` }}>
              {line.parts.map(([text, tone], j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing, never reordered
                <span key={j} className={TONE[tone]}>
                  {text}
                </span>
              ))}
              {i === 4 ? <Cursor colour="--presence-1" name="Ama" /> : null}
              {i === 7 ? <Cursor colour="--presence-3" name="Kofi" /> : null}
            </div>
          ))}
        </pre>
      </div>
    </figure>
  );
}

function Cursor({ colour, name }: { colour: string; name: string }) {
  return (
    <span
      className="relative ml-0.5 inline-block h-4 w-0.5 align-middle"
      style={{ background: `var(${colour})` }}
    >
      <span
        className="absolute -top-5 left-0 whitespace-nowrap rounded border-2 bg-card px-1 font-sans text-[0.6rem] text-card-foreground"
        style={{ borderColor: `var(${colour})` }}
      >
        {name}
      </span>
    </span>
  );
}

export function DiagnosisMock() {
  return (
    <figure
      aria-label="An AI diagnosis of a failed deploy, with the log lines it found and a fix to approve"
      className="flex flex-col gap-3 rounded-2xl border bg-card p-5 text-card-foreground shadow-xl"
    >
      <div className="flex items-center gap-2 text-xs">
        <span className="size-2 rounded-full bg-(--status-failed)" />
        <span className="font-medium">Build failed</span>
        <span className="text-muted-foreground">· attempt 1 of 3</span>
      </div>
      <p className="font-medium">What went wrong</p>
      <p className="text-muted-foreground text-sm">
        The build can't find <code className="font-mono">express</code>: it's imported in server.ts
        but missing from package.json.
      </p>
      <div className="rounded-lg bg-muted p-3 font-mono text-[0.7rem] leading-5">
        <div className="text-muted-foreground">#12 RUN npm run build</div>
        <div className="rounded bg-(--status-failed)/20 px-1">
          Error: Cannot find module &apos;express&apos;
        </div>
        <div className="text-muted-foreground">#12 ERROR: exit code 1</div>
      </div>
      <div className="rounded-lg border p-3 font-mono text-[0.7rem] leading-5">
        <div className="text-muted-foreground">package.json</div>
        <div className="text-(--status-active)">+ &quot;express&quot;: &quot;^5.1.0&quot;</div>
      </div>
      <div className="flex gap-2">
        <span className="rounded-full bg-primary px-3 py-1.5 font-medium text-primary-foreground text-xs">
          Approve fix
        </span>
        <span className="rounded-full border px-3 py-1.5 font-medium text-xs">Reject</span>
      </div>
    </figure>
  );
}

const LOGS: [string, string][] = [
  ["12:04:31", "Cloning repo at a1b2c3d"],
  ["12:04:38", "Building image with BuildKit"],
  ["12:05:02", "Image pushed"],
  ["12:05:05", "Starting container web-1"],
  ["12:05:07", "Listening on port 8080"],
  ["12:05:08", "Health check passed"],
];

export function LogsMock() {
  return (
    <figure
      aria-label="A deployment going live: its status, address and streaming logs"
      className="overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-(--status-active)" />
          <span className="font-medium">Active</span>
          <span className="font-mono text-muted-foreground">a1b2c3d</span>
        </div>
        <span className="font-mono text-primary">web-shop.apps.example</span>
        <span className="rounded-full border px-2.5 py-1">Roll back</span>
      </div>
      <div className="flex flex-col gap-0.5 px-4 py-3 font-mono text-[0.7rem] leading-5">
        {LOGS.map(([time, line]) => (
          <div key={time} className="flex gap-3">
            <span className="text-muted-foreground">{time}</span>
            <span>{line}</span>
          </div>
        ))}
        <div className="flex gap-3">
          <span className="text-muted-foreground">12:05:09</span>
          <span className="text-(--status-active)">✓ Live at its own HTTPS address</span>
        </div>
      </div>
    </figure>
  );
}
