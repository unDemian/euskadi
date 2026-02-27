import path from "node:path";
import { app, dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent, type OpenDialogOptions } from "electron";
import { GENERIC_USER_ERROR_MESSAGE } from "@shared/error-messages";
import { historyQuerySchema, runImportRequestSchema, settingsInputSchema } from "@shared/schemas";
import type { AppDiagnosticsPaths, RendererErrorReport } from "@shared/types";
import { IPC_CHANNELS } from "./channels";
import type { ImportService } from "@main/services/import-service";
import type { AppDatabase } from "@main/db/client";
import type { SettingsService } from "@main/services/settings-service";
import { getAuditLogPath, getErrorsJsonPath, getMainLogPath } from "@main/utils/logger";
import { getStartupTracePath } from "@main/utils/startup-trace";
import { logFailureWithContext, toUserFacingError } from "@main/utils/error-handling";

export interface BackendServices {
  importService: ImportService;
  db: AppDatabase;
  settingsService: SettingsService;
}

export interface IpcDependencies {
  getWindow: () => BrowserWindow | null;
  getServices: () => Promise<BackendServices>;
  onRendererFirstFrame?: (details: {
    nowMs?: number;
    timeOriginMs?: number;
  }) => void;
}

let handlersRegistered = false;

function resolveUserMessageForInvokeError(error: unknown): string {
  const text = error instanceof Error
    ? `${error.message}\n${error.stack ?? ""}`
    : String(error);

  const isNativeModuleLoadError = /better_sqlite3\.node|slice is not valid mach-o file|NODE_MODULE_VERSION|was compiled against a different Node\.js version|dlopen\(/i
    .test(text);

  if (!app.isPackaged && isNativeModuleLoadError) {
    return "Dependența nativă SQLite nu poate fi încărcată. Rulează `npm --workspace apps/desktop run rebuild:native` și repornește aplicația.";
  }

  return GENERIC_USER_ERROR_MESSAGE;
}

function openDialog(
  window: BrowserWindow | null,
  options: OpenDialogOptions
) {
  if (window) {
    return dialog.showOpenDialog(window, options);
  }
  return dialog.showOpenDialog(options);
}

function registerSafeHandler<TArgs extends unknown[], TResult>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: TArgs) => Promise<TResult> | TResult
): void {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return await handler(event, ...(args as TArgs));
    } catch (error) {
      throw toUserFacingError(
        {
          source: "ipc",
          message: `IPC invoke failed (${channel})`,
          error,
          details: {
            channel,
            senderFrameUrl: event.senderFrame?.url ?? null,
            senderUrl: event.sender.getURL(),
            args
          }
        },
        resolveUserMessageForInvokeError(error)
      );
    }
  });
}

function normalizeRendererErrorReport(payload: unknown): RendererErrorReport {
  if (!payload || typeof payload !== "object") {
    return {
      source: "renderer",
      message: String(payload)
    };
  }

  const candidate = payload as Partial<RendererErrorReport>;
  return {
    source: typeof candidate.source === "string" && candidate.source.trim() ? candidate.source : "renderer",
    context: typeof candidate.context === "string" && candidate.context.trim() ? candidate.context : undefined,
    message: typeof candidate.message === "string" && candidate.message.trim() ? candidate.message : String(payload),
    stack: typeof candidate.stack === "string" ? candidate.stack : undefined,
    details: candidate.details
  };
}

export function registerIpcHandlers(deps: IpcDependencies): void {
  if (handlersRegistered) {
    return;
  }
  handlersRegistered = true;

  registerSafeHandler(IPC_CHANNELS.selectMppFile, async () => {
    const result = await openDialog(deps.getWindow(), {
      title: "Selectează fișierul Microsoft Project",
      properties: ["openFile"],
      filters: [{ name: "Fișiere Microsoft Project", extensions: ["mpp"] }]
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const selectedPath = result.filePaths[0];
    if (!selectedPath) {
      return null;
    }

    return { path: path.resolve(selectedPath) };
  });

  registerSafeHandler(IPC_CHANNELS.selectSourceFiles, async () => {
    const result = await openDialog(deps.getWindow(), {
      title: "Selectează fișierul sursă",
      properties: ["openFile"],
      filters: [
        {
          name: "Fișiere sursă acceptate",
          extensions: ["pdf", "docx", "json", "xls", "csv", "png", "jpg", "jpeg", "gif", "bmp", "tif", "tiff", "webp"]
        }
      ]
    });

    return {
      paths: result.canceled ? [] : result.filePaths.slice(0, 1).map((filePath) => path.resolve(filePath))
    };
  });

  registerSafeHandler(IPC_CHANNELS.runImport, async (event, payload) => {
    const parsed = runImportRequestSchema.parse(payload);
    const services = await deps.getServices();
    return services.importService.runImport(parsed, (progressEvent) => {
      event.sender.send(IPC_CHANNELS.runImportProgress, progressEvent);
    });
  });

  registerSafeHandler(IPC_CHANNELS.getHistoryRuns, async (_event, payload) => {
    const parsed = historyQuerySchema.parse(payload ?? {});
    const services = await deps.getServices();
    return services.db.getHistoryRuns(parsed.limit);
  });

  registerSafeHandler(IPC_CHANNELS.getRunDetails, async (_event, runId: string) => {
    const services = await deps.getServices();
    return services.db.getRunDetails(runId);
  });

  registerSafeHandler(IPC_CHANNELS.getDiagnosticsPaths, () => {
    const userData = app.getPath("userData");
    const diagnosticsPaths: AppDiagnosticsPaths = {
      mainLogPath: getMainLogPath(),
      errorsJsonPath: getErrorsJsonPath(),
      startupTracePath: getStartupTracePath(),
      auditLogPath: getAuditLogPath(),
      sqlitePath: path.join(userData, "history.db")
    };
    return diagnosticsPaths;
  });

  registerSafeHandler(IPC_CHANNELS.setSettings, async (_event, payload) => {
    const parsed = settingsInputSchema.parse(payload);
    const services = await deps.getServices();
    await services.settingsService.setSettings(parsed);
  });

  registerSafeHandler(IPC_CHANNELS.getSettings, async () => {
    const services = await deps.getServices();
    return services.settingsService.getSettings();
  });

  ipcMain.on(IPC_CHANNELS.reportRendererError, (event, payload) => {
    try {
      const report = normalizeRendererErrorReport(payload);
      logFailureWithContext({
        source: "renderer",
        message: `Renderer error reported (${report.source})`,
        error: {
          name: "RendererError",
          message: report.message,
          stack: report.stack
        },
        details: {
          senderFrameUrl: event.senderFrame?.url ?? null,
          senderUrl: event.sender.getURL(),
          report
        }
      });
    } catch (error) {
      logFailureWithContext({
        source: "ipc",
        level: "warn",
        message: "Failed to record renderer error report",
        error,
        details: { payload }
      });
    }
  });

  ipcMain.on(IPC_CHANNELS.rendererFirstFrame, (_event, payload) => {
    try {
      if (!payload || typeof payload !== "object") {
        deps.onRendererFirstFrame?.({});
        return;
      }

      const candidate = payload as { nowMs?: unknown; timeOriginMs?: unknown };
      deps.onRendererFirstFrame?.({
        nowMs: typeof candidate.nowMs === "number" ? candidate.nowMs : undefined,
        timeOriginMs: typeof candidate.timeOriginMs === "number" ? candidate.timeOriginMs : undefined
      });
    } catch (error) {
      logFailureWithContext({
        source: "ipc",
        level: "warn",
        message: "Failed handling renderer first frame marker",
        error,
        details: { payload }
      });
    }
  });
}
