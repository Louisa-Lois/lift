import type {
  ContainerCreateBody,
  ContainerDetails,
  ContainerStats,
  ContainerSummary,
  Docker,
  DockerLogLine,
  LogStart,
} from "../../src/docker";

interface FakeContainer {
  id: string;
  name: string;
  labels: Record<string, string>;
  body?: ContainerCreateBody;
  /** `running` unless set. */
  state?: string;
  /** `KEY=value` pairs, as `inspect` shows them. */
  env?: string[];
  /** Its CPU limit, as `inspect` shows it (`HostConfig.NanoCpus`). */
  nanoCpus?: number;
  removed: boolean;
}

export interface FakeDockerSetup {
  images?: string[];
  networks?: string[];
  probeRunning?: boolean;
  /** What a started container does: keep running, exit at once, or get killed for memory. */
  behaviour?: "runs" | "exits" | "oom";
  /** The exit code when it exits (1 by default). */
  exitCode?: number;
  logs?: string[];
  existing?: {
    id: string;
    name: string;
    labels: Record<string, string>;
    state?: string;
    env?: string[];
    nanoCpus?: number;
  }[];
  /** What each container prints when followed; after that it keeps running until aborted. */
  followed?: Record<string, DockerLogLine[]>;
  /** Each container's stats readings, one per call; the last one repeats. */
  stats?: Record<string, ContainerStats[]>;
}

const running = (id: string, name: string): ContainerDetails => ({
  Id: id,
  Name: `/${name}`,
  RestartCount: 0,
  State: { Status: "running", Running: true, Restarting: false, ExitCode: 0, OOMKilled: false },
  NetworkSettings: { Networks: { "lift-edge": { IPAddress: "172.18.0.9" } } },
});

/** An in-memory Docker: records every call in `calls`, in order. */
export function fakeDocker(setup: FakeDockerSetup = {}) {
  const calls: string[] = [];
  /** Containers whose followed logs were let go of, in order. */
  const aborted: string[] = [];
  const networks = new Set(setup.networks ?? ["lift-edge"]);
  const containers = new Map<string, FakeContainer>();
  for (const existing of setup.existing ?? []) {
    containers.set(existing.id, { ...existing, removed: false });
  }
  const find = (idOrName: string) =>
    [...containers.values()].find(
      (container) =>
        !container.removed && (container.id === idOrName || container.name === idOrName),
    );

  const docker = {
    ping: async () => true,
    imageExists: async (image: string) => (setup.images ?? []).includes(image),
    networkExists: async (name: string) => networks.has(name),
    createNetwork: async (name: string, labels: Record<string, string>) => {
      calls.push(`network:${name}:${JSON.stringify(labels)}`);
      networks.add(name);
    },
    connectNetwork: async (network: string, container: string) => {
      calls.push(`connect:${container}:${network}`);
    },
    disconnectNetwork: async (network: string, container: string) => {
      calls.push(`disconnect:${container}:${network}`);
    },
    removeNetwork: async (name: string) => {
      calls.push(`remove-network:${name}`);
      networks.delete(name);
    },
    createContainer: async (name: string, body: ContainerCreateBody) => {
      const id = `new-${containers.size + 1}`;
      containers.set(id, { id, name, labels: body.Labels, body, removed: false });
      calls.push(`create:${name}`);
      return id;
    },
    setRestartPolicy: async (id: string, name: "no" | "unless-stopped") => {
      calls.push(`restart-policy:${id}:${name}`);
    },
    restartContainer: async (id: string) => {
      calls.push(`restart:${id}`);
    },
    startContainer: async (id: string) => {
      calls.push(`start:${id}`);
    },
    inspectContainer: async (idOrName: string): Promise<ContainerDetails | null> => {
      if (idOrName === "lift-probe") {
        return setup.probeRunning === false ? null : running("probe", "lift-probe");
      }
      const container = find(idOrName);
      if (!container) return null;
      if (setup.behaviour === "exits" || setup.behaviour === "oom") {
        const oom = setup.behaviour === "oom";
        return {
          ...running(container.id, container.name),
          State: {
            Status: "exited",
            Running: false,
            Restarting: false,
            ExitCode: oom ? 137 : (setup.exitCode ?? 1),
            OOMKilled: oom,
          },
        };
      }
      return {
        ...running(container.id, container.name),
        Config: { Env: container.env ?? container.body?.Env ?? [] },
        HostConfig: {
          NanoCpus:
            container.nanoCpus ?? (container.body?.HostConfig.NanoCpus as number | undefined) ?? 0,
        },
      };
    },
    listContainers: async (labels: string[]): Promise<ContainerSummary[]> =>
      [...containers.values()]
        .filter((container) => !container.removed)
        .filter((container) =>
          labels.every((label) => {
            const [key = "", value] = label.split("=");
            // `key` alone matches any container that has the label, as Docker's filter does.
            return value === undefined
              ? container.labels[key] !== undefined
              : container.labels[key] === value;
          }),
        )
        .map((container) => ({
          Id: container.id,
          Names: [`/${container.name}`],
          Labels: container.labels,
          State: container.state ?? "running",
        })),
    stopContainer: async (idOrName: string) => {
      calls.push(`stop:${idOrName}`);
    },
    removeContainer: async (idOrName: string) => {
      calls.push(`remove:${idOrName}`);
      const container = find(idOrName);
      if (container) container.removed = true;
    },
    logs: async () => setup.logs ?? [],
    async *followLogs(id: string, from: LogStart, signal: AbortSignal) {
      calls.push(`follow:${id}:${JSON.stringify(from)}`);
      for (const line of setup.followed?.[id] ?? []) yield line;
      // Then the app keeps running, printing nothing, until the follower lets go.
      await new Promise<void>((resolve) => {
        if (signal.aborted) return resolve();
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
      aborted.push(id);
    },
    exec: async () => {
      throw new Error("unit tests pass their own probe");
    },
    containerStats: async (id: string): Promise<ContainerStats | null> => {
      calls.push(`stats:${id}`);
      const readings = setup.stats?.[id];
      if (!find(id) || !readings || readings.length === 0) return null;
      const reading = readings.length > 1 ? readings.shift() : readings[0];
      return reading ?? null;
    },
  } satisfies Docker;

  return { docker, calls, containers, aborted };
}
