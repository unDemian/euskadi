import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { resolveDiagnosticsPaths } from "@main/utils/diagnostics-paths";

let tracePath = resolveDiagnosticsPaths().startupTracePath;
let initialized = false;
let writeQueue: Promise<void> = Promise.resolve();

function toJsonSafe(value: unknown): string {
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(value, (_key, current) => {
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
    });
  } catch {
    return JSON.stringify(String(value));
  }
}

function appendLine(line: string): void {
  const payload = `${line}\n`;
  writeQueue = writeQueue
    .then(async () => {
      await mkdir(path.dirname(tracePath), { recursive: true });
      await appendFile(tracePath, payload, "utf8");
    })
    .catch(() => {
      // Never throw while tracing startup.
    });
}

export function initializeStartupTrace(): string {
  if (initialized) {
    return tracePath;
  }
  initialized = true;
  appendLine(
    `${new Date().toISOString()} [startup-trace:init] ${toJsonSafe({
      pid: process.pid,
      ppid: process.ppid,
      platform: process.platform,
      arch: process.arch,
      execPath: process.execPath,
      cwd: process.cwd(),
      argv: process.argv
    })}`
  );
  return tracePath;
}

export function traceStartup(stage: string, details?: unknown): void {
  if (!initialized) {
    initializeStartupTrace();
  }

  const payload =
    details === undefined
      ? { stage, pid: process.pid }
      : {
          stage,
          pid: process.pid,
          details
        };

  appendLine(`${new Date().toISOString()} [startup-trace] ${toJsonSafe(payload)}`);
}

export function getStartupTracePath(): string {
  if (!initialized) {
    initializeStartupTrace();
  }
  return tracePath;
}
