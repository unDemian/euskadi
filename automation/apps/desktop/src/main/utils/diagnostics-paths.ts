import { accessSync, constants, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export interface DiagnosticsPaths {
  outputDir: string;
  mainLogPath: string;
  errorsJsonPath: string;
  startupTracePath: string;
  auditLogPath: string;
}

function isWritableDirectory(dirPath: string): boolean {
  try {
    mkdirSync(dirPath, { recursive: true });
    accessSync(dirPath, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveExecutableDir(): string {
  if (process.platform === "win32" && process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  return path.dirname(process.execPath);
}

function isUncPath(targetPath: string): boolean {
  return targetPath.startsWith("\\\\");
}

function resolveWindowsOutputDir(): string {
  const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
  const executableDir = resolveExecutableDir();
  const candidates = [
    path.join(localAppData, "Aiskadi"),
    path.join(localAppData, "MPP Importer"),
    !isUncPath(executableDir) ? executableDir : null
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of new Set(candidates)) {
    if (isWritableDirectory(candidate)) {
      return candidate;
    }
  }

  return path.join(localAppData, "Aiskadi");
}

function resolveDefaultOutputDir(): string {
  const executableDir = resolveExecutableDir();
  if (isWritableDirectory(executableDir)) {
    return executableDir;
  }

  const homeFallback = path.join(os.homedir(), ".aiskadi");
  if (isWritableDirectory(homeFallback)) {
    return homeFallback;
  }

  return process.cwd();
}

export function resolveDiagnosticsPaths(): DiagnosticsPaths {
  const outputDir = process.platform === "win32" ? resolveWindowsOutputDir() : resolveDefaultOutputDir();

  return {
    outputDir,
    mainLogPath: path.join(outputDir, "main.log"),
    errorsJsonPath: path.join(outputDir, "errors.json"),
    startupTracePath: path.join(outputDir, "startup-trace.log"),
    auditLogPath: path.join(outputDir, "audit.log")
  };
}
