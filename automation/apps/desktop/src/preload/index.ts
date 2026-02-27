import { contextBridge, ipcRenderer } from "electron";
import { GENERIC_USER_ERROR_MESSAGE } from "@shared/error-messages";
import type {
  AppDiagnosticsPaths,
  HistoryRun,
  HistoryRunDetails,
  RendererErrorReport,
  RunProgressEvent,
  RunImportRequest,
  RunImportResult,
  Settings,
  SettingsInput
} from "@shared/types";
import { IPC_CHANNELS } from "@main/ipc/channels";

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reportInvokeFailure(channel: string, error: unknown): void {
  const payload: RendererErrorReport = {
    source: "preload.invoke",
    context: channel,
    message: toErrorMessage(error),
    stack: error instanceof Error ? error.stack : undefined
  };

  try {
    ipcRenderer.send(IPC_CHANNELS.reportRendererError, payload);
  } catch {
    // Never throw from preload error reporting.
  }
}

async function invokeSafely<TResult>(channel: string, ...args: unknown[]): Promise<TResult> {
  try {
    return (await ipcRenderer.invoke(channel, ...args)) as TResult;
  } catch (error) {
    reportInvokeFailure(channel, error);
    throw new Error(GENERIC_USER_ERROR_MESSAGE);
  }
}

const api = {
  selectMppFile: async (): Promise<{ path: string } | null> => invokeSafely(IPC_CHANNELS.selectMppFile),
  selectSourceFiles: async (): Promise<{ paths: string[] }> => invokeSafely(IPC_CHANNELS.selectSourceFiles),
  runImport: async (input: RunImportRequest): Promise<RunImportResult> => invokeSafely(IPC_CHANNELS.runImport, input),
  onRunImportProgress: (listener: (event: RunProgressEvent) => void): (() => void) => {
    const handler = (_event: unknown, payload: RunProgressEvent) => {
      listener(payload);
    };

    ipcRenderer.on(IPC_CHANNELS.runImportProgress, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.runImportProgress, handler);
    };
  },
  getHistoryRuns: async (query?: { limit?: number }): Promise<HistoryRun[]> =>
    invokeSafely(IPC_CHANNELS.getHistoryRuns, query),
  getRunDetails: async (runId: string): Promise<HistoryRunDetails> => invokeSafely(IPC_CHANNELS.getRunDetails, runId),
  getDiagnosticsPaths: async (): Promise<AppDiagnosticsPaths> => invokeSafely(IPC_CHANNELS.getDiagnosticsPaths),
  setSettings: async (input: SettingsInput): Promise<void> => invokeSafely(IPC_CHANNELS.setSettings, input),
  getSettings: async (): Promise<Settings> => invokeSafely(IPC_CHANNELS.getSettings),
  reportRendererError: (payload: RendererErrorReport): void => {
    try {
      ipcRenderer.send(IPC_CHANNELS.reportRendererError, payload);
    } catch {
      // Never throw from preload error reporting.
    }
  },
  markRendererFirstFrame: (payload: { nowMs?: number; timeOriginMs?: number }): void => {
    ipcRenderer.send(IPC_CHANNELS.rendererFirstFrame, payload);
  }
};

contextBridge.exposeInMainWorld("app", api);
