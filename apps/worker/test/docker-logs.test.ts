import { describe, expect, it } from "vitest";
import { type ContainerCreateBody, createDocker, type DockerLogLine } from "../src/docker";

// Following a real container's output: Docker's frames and timestamps, not the fake's. Opt-in,
// like the other real-Docker tests (pnpm --filter @lift/worker test:docker). It uses the local
// stack's Redis image only for its shell.
const enabled = process.env.LIFT_DOCKER_TESTS === "1";

describe.skipIf(!enabled)("following a real container's logs", () => {
  it("streams stdout and stderr with Docker's timestamps, and resumes after a time", async () => {
    const docker = createDocker();
    const body = {
      Image: "redis:7-alpine",
      Cmd: ["sh", "-c", "echo one; echo two >&2; sleep 1; echo three; sleep 30"],
      Env: [],
      Labels: {},
      HostConfig: {},
      NetworkingConfig: { EndpointsConfig: {} },
    } as ContainerCreateBody;
    const id = await docker.createContainer(`lift-logs-test-${Date.now()}`, body);
    try {
      await docker.startContainer(id);
      const lines: DockerLogLine[] = [];
      const first = new AbortController();
      for await (const line of docker.followLogs(id, { tail: 100 }, first.signal)) {
        lines.push(line);
        if (lines.length === 3) first.abort();
      }
      expect(lines.map((line) => [line.stream, line.line])).toEqual([
        ["stdout", "one"],
        ["stderr", "two"],
        ["stdout", "three"],
      ]);
      for (const line of lines) expect(Date.now() - Date.parse(line.ts)).toBeLessThan(60_000);

      // Just after "two": only the line printed a second later comes back.
      const since = Date.parse(lines[1]?.ts ?? "") + 1;
      const later: string[] = [];
      const second = new AbortController();
      setTimeout(() => second.abort(), 1_500);
      for await (const line of docker.followLogs(id, { sinceMs: since }, second.signal)) {
        later.push(line.line);
      }
      expect(later).toEqual(["three"]);
    } finally {
      await docker.removeContainer(id);
    }
  }, 30_000);
});
