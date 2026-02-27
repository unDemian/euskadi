import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import log from "electron-log/main";
import { resolveDiagnosticsPaths } from "@main/utils/diagnostics-paths";
import { getStartupTracePath, traceStartup } from "@main/utils/startup-trace";

interface FailureRecord {
  timestamp: string;
  level: "warn" | "error" | "fatal";
  source: string;
  message: string;
  details?: unknown;
}

interface FailureStore {
  version: 1;
  updatedAt: string;
  failures: FailureRecord[];
}

const MAX_FAILURES = 500;
const diagnosticsPaths = resolveDiagnosticsPaths();

log.transports.file.resolvePathFn = () => diagnosticsPaths.mainLogPath;
// Async writes avoid blocking startup when diagnostics are on slower disks.
log.transports.file.sync = false;

function makeJsonSafe(value: unknown): unknown {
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

function readFailureStore(filePath: string): FailureStore {
  if (!existsSync(filePath)) {
    return { version: 1, updatedAt: new Date().toISOString(), failures: [] };
  }

  try {
    const content = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(content) as FailureStore;
    if (!Array.isArray(parsed.failures)) {
      return { version: 1, updatedAt: new Date().toISOString(), failures: [] };
    }
    return parsed;
  } catch {
    return { version: 1, updatedAt: new Date().toISOString(), failures: [] };
  }
}

export function recordFailure(input: {
  source: string;
  message: string;
  details?: unknown;
  level?: "warn" | "error" | "fatal";
}): void {
  try {
    mkdirSync(diagnosticsPaths.outputDir, { recursive: true });
    const store = readFailureStore(diagnosticsPaths.errorsJsonPath);

    store.failures.push({
      timestamp: new Date().toISOString(),
      level: input.level ?? "error",
      source: input.source,
      message: input.message,
      details: makeJsonSafe(input.details)
    });

    if (store.failures.length > MAX_FAILURES) {
      store.failures = store.failures.slice(store.failures.length - MAX_FAILURES);
    }

    store.updatedAt = new Date().toISOString();
    writeFileSync(diagnosticsPaths.errorsJsonPath, JSON.stringify(store, null, 2), "utf8");
  } catch {
    // Never throw while recording failures.
  }
}

log.initialize();
log.hooks.push((message) => {
  if (message.level === "warn" || message.level === "error") {
    const first = message.data[0];
    const fallback = message.level === "error" ? "Error log entry" : "Warning log entry";
    const text = typeof first === "string" ? first : fallback;

    recordFailure({
      level: message.level,
      source: `electron-log:${message.variables?.processType ?? "main"}`,
      message: text,
      details: message.data
    });
  }
  return message;
});

log.info("Main log file path:", log.transports.file.getFile().path);
log.info("Structured error file:", diagnosticsPaths.errorsJsonPath);
log.info("Startup trace file:", getStartupTracePath());
log.info("Audit log file:", diagnosticsPaths.auditLogPath);
traceStartup("logger.initialized", {
  mainLogPath: log.transports.file.getFile().path,
  errorsJsonPath: diagnosticsPaths.errorsJsonPath,
  startupTracePath: getStartupTracePath(),
  auditLogPath: diagnosticsPaths.auditLogPath
});

export function getMainLogPath(): string {
  return log.transports.file.getFile().path;
}

export function getErrorsJsonPath(): string {
  return diagnosticsPaths.errorsJsonPath;
}

export function getAuditLogPath(): string {
  return diagnosticsPaths.auditLogPath;
}

export function recordAudit(input: {
  runId?: string;
  phase: string;
  message: string;
  details?: unknown;
}): void {
  try {
    mkdirSync(diagnosticsPaths.outputDir, { recursive: true });
    const payload = {
      timestamp: new Date().toISOString(),
      runId: input.runId ?? null,
      phase: input.phase,
      message: input.message,
      details: makeJsonSafe(input.details)
    };
    appendFileSync(diagnosticsPaths.auditLogPath, `${JSON.stringify(payload)}\n`, "utf8");
  } catch {
    // Never throw while recording audits.
  }
}

export const logger = log;
