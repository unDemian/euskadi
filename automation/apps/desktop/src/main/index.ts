import { initializeStartupTrace, traceStartup } from "@main/utils/startup-trace";
import { onBootstrapComplete } from "@main/utils/startup-events";
import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import path from "node:path";

function getProcessStartedAtMs(): number {
  return Date.now() - process.uptime() * 1000;
}

function probePortableExtractionTiming(processStartedAtMs: number): void {
  const portableExecutableFile = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!portableExecutableFile) {
    return;
  }

  try {
    const cwdStats = statSync(process.cwd());
    const cwdCreatedAtMs = Number.isFinite(cwdStats.birthtimeMs) ? cwdStats.birthtimeMs : cwdStats.ctimeMs;

    traceStartup("entry.portable.extract-timing", {
      cwd: process.cwd(),
      cwdBase: path.basename(process.cwd()),
      cwdCreatedAt: new Date(cwdCreatedAtMs).toISOString(),
      processStartedAt: new Date(processStartedAtMs).toISOString(),
      cwdCreatedToProcessStartMs: Number((processStartedAtMs - cwdCreatedAtMs).toFixed(3)),
      portableExecutableFile
    });
  } catch (error) {
    traceStartup("entry.portable.extract-timing.failed", {
      cwd: process.cwd(),
      message: error instanceof Error ? error.message : String(error),
      portableExecutableFile
    });
  }
}

function probeParentLaunchDelay(): void {
  if (process.platform !== "win32" || process.ppid <= 0) {
    return;
  }

  const processStartedAtMs = getProcessStartedAtMs();
  const command = `$p = Get-Process -Id ${process.ppid} -ErrorAction Stop; [Console]::Out.Write($p.Id.ToString() + "|" + $p.ProcessName + "|" + $p.StartTime.ToUniversalTime().ToString("o"))`;

  execFile(
    "powershell.exe",
    ["-NoProfile", "-Command", command],
    { windowsHide: true, timeout: 2500, maxBuffer: 64 * 1024 },
    (error, stdout, stderr) => {
      if (error) {
        traceStartup("entry.parent-process.probe-failed", {
          ppid: process.ppid,
          message: error.message,
          stderr: stderr.trim() || null
        });
        return;
      }

      const raw = stdout.trim();
      const [parentPidRaw, parentName, parentStartIso] = raw.split("|");
      const parentPid = Number(parentPidRaw);
      const parentStartMs = parentStartIso ? Date.parse(parentStartIso) : Number.NaN;

      if (!Number.isFinite(parentPid) || !parentName || !Number.isFinite(parentStartMs)) {
        traceStartup("entry.parent-process.probe-invalid", {
          ppid: process.ppid,
          raw
        });
        return;
      }

      traceStartup("entry.parent-process.detected", {
        parentPid,
        parentName,
        parentStartedAt: new Date(parentStartMs).toISOString(),
        processStartedAt: new Date(processStartedAtMs).toISOString(),
        parentToProcessStartMs: Number((processStartedAtMs - parentStartMs).toFixed(3)),
        portableExecutableFile: process.env.PORTABLE_EXECUTABLE_FILE ?? null
      });
    }
  );
}

function scheduleDeferredStartupDiagnostics(processStartedAtMs: number): void {
  setImmediate(() => {
    traceStartup("entry.diagnostics.deferred.start");
    probePortableExtractionTiming(processStartedAtMs);
    probeParentLaunchDelay();
    traceStartup("entry.diagnostics.deferred.end");
  });
}

const startupTracePath = initializeStartupTrace();
const processStartedAtMs = getProcessStartedAtMs();
traceStartup("entry.start", {
  startupTracePath,
  versions: process.versions,
  processStartedAt: new Date(processStartedAtMs).toISOString(),
  processUptimeMs: Number((process.uptime() * 1000).toFixed(3)),
  ppid: process.ppid,
  portableExecutableFile: process.env.PORTABLE_EXECUTABLE_FILE ?? null
});

process.on("uncaughtExceptionMonitor", (error, origin) => {
  traceStartup("entry.uncaughtExceptionMonitor", {
    origin,
    error
  });
});

process.on("unhandledRejection", (reason) => {
  traceStartup("entry.unhandledRejection", {
    reason
  });
});

process.on("warning", (warning) => {
  traceStartup("entry.warning", warning);
});

process.once("beforeExit", (code) => {
  traceStartup("entry.beforeExit", { code });
});

process.once("exit", (code) => {
  traceStartup("entry.exit", { code });
});

onBootstrapComplete(() => {
  traceStartup("entry.bootstrap.complete-event");
  scheduleDeferredStartupDiagnostics(processStartedAtMs);
});

void import("./bootstrap")
  .then(() => {
    traceStartup("entry.bootstrap-import.success");
  })
  .catch((error) => {
    traceStartup("entry.bootstrap-import.failed", error);
    try {
      process.stderr.write(
        `[startup] Failed to load bootstrap. Trace: ${startupTracePath}\n` +
          `${error instanceof Error ? `${error.stack ?? error.message}\n` : `${String(error)}\n`}`
      );
    } catch {
      // Ignore stderr failures.
    }
    setTimeout(() => process.exit(1), 25);
  });
