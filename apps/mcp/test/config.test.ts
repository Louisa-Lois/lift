import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

/** A reader that serves one config file, or none. */
function files(content?: string) {
  return (path: string) => {
    if (content === undefined || !path.endsWith("/.lift-test/config.json")) {
      throw Object.assign(new Error("no such file"), { code: "ENOENT" });
    }
    return content;
  };
}

const HOME = { LIFT_CONFIG_DIR: "/home/someone/.lift-test" };

describe("loadConfig", () => {
  it("takes the token and the API URL from the environment first", () => {
    const config = loadConfig(
      { ...HOME, LIFT_TOKEN: "lift_pat_env", LIFT_API_URL: "https://app.example.dev/" },
      files(JSON.stringify({ token: "lift_pat_file", apiUrl: "https://other.dev" })),
    );
    expect(config).toEqual({
      token: "lift_pat_env",
      appUrl: "https://app.example.dev",
      apiUrl: "https://app.example.dev/api/v1",
    });
  });

  it("falls back to the file `lift login` writes", () => {
    const config = loadConfig(
      HOME,
      files(JSON.stringify({ token: "lift_pat_file", apiUrl: "https://app.example.dev/api/v1" })),
    );
    expect(config).toEqual({
      token: "lift_pat_file",
      appUrl: "https://app.example.dev",
      apiUrl: "https://app.example.dev/api/v1",
    });
  });

  it("works with neither, pointing at a local Lift like the CLI does", () => {
    const config = loadConfig(HOME, files());
    expect(config).toEqual({
      token: undefined,
      appUrl: "http://localhost:3000",
      apiUrl: "http://localhost:3000/api/v1",
    });
  });

  it("ignores a config file it can't read as JSON", () => {
    const config = loadConfig({ ...HOME, LIFT_TOKEN: "lift_pat_env" }, files("{ not json"));
    expect(config.token).toBe("lift_pat_env");
    expect(config.appUrl).toBe("http://localhost:3000");
  });
});
