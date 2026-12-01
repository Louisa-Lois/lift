import { describe, expect, it } from "vitest";
import { createLogLineDecoder, dockerTimestamp } from "../src/docker";

/** One frame of Docker's multiplexed log stream: type (1 stdout, 2 stderr), 3 zero bytes, size. */
function frame(type: 1 | 2, text: string): Buffer {
  const body = Buffer.from(text);
  const head = Buffer.alloc(8);
  head[0] = type;
  head.writeUInt32BE(body.length, 4);
  return Buffer.concat([head, body]);
}

const STREAM = Buffer.concat([
  frame(1, "2026-12-01T10:00:00.123456789Z ▲ Next.js 16.4.6\n"),
  frame(1, "2026-12-01T10:00:01.000000001Z GET / 200 in 12ms\r\n"),
  frame(2, "2026-12-01T10:00:02.5Z \u001b[31mError: boom\u001b[39m\n"),
  frame(1, "2026-12-01T10:00:03Z no newline at the end"),
]);

const EXPECTED = [
  { ts: "2026-12-01T10:00:00.123Z", stream: "stdout", line: "▲ Next.js 16.4.6" },
  { ts: "2026-12-01T10:00:01.000Z", stream: "stdout", line: "GET / 200 in 12ms" },
  { ts: "2026-12-01T10:00:02.500Z", stream: "stderr", line: "\u001b[31mError: boom\u001b[39m" },
  { ts: "2026-12-01T10:00:03.000Z", stream: "stdout", line: "no newline at the end" },
];

describe("the log line decoder", () => {
  it("turns frames into timestamped lines, wherever the chunks split them", () => {
    for (const size of [1, 2, 7, 8, 9, 13, 64, STREAM.length]) {
      const decoder = createLogLineDecoder();
      const lines = [];
      for (let start = 0; start < STREAM.length; start += size) {
        lines.push(...decoder.push(STREAM.subarray(start, start + size)));
      }
      expect(lines, `chunks of ${size} bytes`).toEqual(EXPECTED);
    }
  });

  it("keeps every line of a frame that holds several", () => {
    const decoder = createLogLineDecoder();
    const lines = decoder.push(
      frame(1, "2026-12-01T10:00:00Z first\n2026-12-01T10:00:00.2Z second\n"),
    );
    expect(lines.map((line) => line.line)).toEqual(["first", "second"]);
  });

  it("times a line without a timestamp by the previous one", () => {
    const decoder = createLogLineDecoder();
    const lines = decoder.push(
      Buffer.concat([frame(1, "2026-12-01T10:00:00Z a\n"), frame(1, "b\n")]),
    );
    expect(lines).toEqual([
      { ts: "2026-12-01T10:00:00.000Z", stream: "stdout", line: "a" },
      { ts: "2026-12-01T10:00:00.000Z", stream: "stdout", line: "b" },
    ]);
  });
});

describe("dockerTimestamp", () => {
  it("reads Docker's nanosecond timestamps as ISO times in milliseconds", () => {
    expect(dockerTimestamp("2026-12-01T10:00:00.123456789Z")).toBe("2026-12-01T10:00:00.123Z");
    expect(dockerTimestamp("2026-12-01T10:00:00Z")).toBe("2026-12-01T10:00:00.000Z");
    expect(dockerTimestamp("2026-12-01T11:00:00.9+01:00")).toBe("2026-12-01T10:00:00.900Z");
    expect(dockerTimestamp("not a time")).toBeNull();
  });
});
