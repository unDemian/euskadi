import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type StartupStatus = "running" | "success" | "failed";

interface StartupStage {
  name: string;
  at: string;
  elapsedMs: number;
  deltaMs: number;
  details?: unknown;
}

interface StartupRunRecord {
  id: string;
  startedAt: string;
  completedAt: string | null;
  status: StartupStatus;
  pid: number;
  process: {
    platform: string;
    arch: string;
    electron: string;
    node: string;
    appVersion: string;
  };
  stages: StartupStage[];
  totalMs: number | null;
  error?: {
    name: string;
    message: string;
    stack?: string;
  };
}

interface ProfilingStore {
  version: 1;
  updatedAt: string;
  runs: StartupRunRecord[];
}

const MAX_RUNS = 200;

function toJsonSafe(value: unknown): unknown {
  const seen = new WeakSet<object>();
  try {
    return JSON.parse(
      JSON.stringify(value, (_key, current) => {
        if (current instanceof Error) {
          return {
            name: current.name,
            message: current.message,
            stack: current.stack
          };
        }

        if (typeof current === "bigint") {
          return current.toString();
        }

        if (typeof current === "object" && current !== null) {
          if (seen.has(current)) {
            return "[Circular]";
          }
          seen.add(current);
        }

        return current;
      })
    );
  } catch {
    return String(value);
  }
}

function readStore(filePath: string): ProfilingStore {
  if (!existsSync(filePath)) {
    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      runs: []
    };
  }

  try {
    const raw = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as ProfilingStore;
    if (parsed.version !== 1 || !Array.isArray(parsed.runs)) {
      throw new Error("Invalid profiling schema");
    }
    return parsed;
  } catch {
    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      runs: []
    };
  }
}

function msSince(startNs: bigint): number {
  const elapsedNs = process.hrtime.bigint() - startNs;
  return Number(elapsedNs) / 1_000_000;
}

function toErrorRecord(error: unknown): { name: string; message: string; stack?: string } {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack
    };
  }

  return {
    name: "Error",
    message: String(error)
  };
}

export class StartupProfiler {
  private readonly path: string;
  private readonly startedAtNs: bigint;
  private lastElapsedMs = 0;
  private readonly run: StartupRunRecord;
  private done = false;

  constructor(filePath: string, appVersion: string) {
    this.path = filePath;
    this.startedAtNs = process.hrtime.bigint();
    this.run = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      startedAt: new Date().toISOString(),
      completedAt: null,
      status: "running",
      pid: process.pid,
      process: {
        platform: process.platform,
        arch: process.arch,
        electron: process.versions.electron,
        node: process.versions.node,
        appVersion
      },
      stages: [],
      totalMs: null
    };
  }

  getFilePath(): string {
    return this.path;
  }

  mark(stageName: string, details?: unknown): void {
    if (this.done) {
      return;
    }

    const elapsedMs = msSince(this.startedAtNs);
    const deltaMs = elapsedMs - this.lastElapsedMs;
    this.lastElapsedMs = elapsedMs;

    this.run.stages.push({
      name: stageName,
      at: new Date().toISOString(),
      elapsedMs: Number(elapsedMs.toFixed(3)),
      deltaMs: Number(deltaMs.toFixed(3)),
      details: details === undefined ? undefined : toJsonSafe(details)
    });
  }

  complete(status: Extract<StartupStatus, "success" | "failed">, error?: unknown): void {
    if (this.done) {
      return;
    }
    this.done = true;

    this.run.status = status;
    this.run.completedAt = new Date().toISOString();
    this.run.totalMs = Number(msSince(this.startedAtNs).toFixed(3));
    if (status === "failed" && error !== undefined) {
      this.run.error = toErrorRecord(error);
    }

    try {
      mkdirSync(path.dirname(this.path), { recursive: true });
      const store = readStore(this.path);
      store.runs.push(this.run);
      if (store.runs.length > MAX_RUNS) {
        store.runs = store.runs.slice(store.runs.length - MAX_RUNS);
      }
      store.updatedAt = new Date().toISOString();
      writeFileSync(this.path, JSON.stringify(store, null, 2), "utf8");
    } catch {
      // Never throw during shutdown/error handling.
    }
  }
}
