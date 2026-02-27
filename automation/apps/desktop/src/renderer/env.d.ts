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

declare global {
  const __APP_VERSION__: string;

  interface Window {
    app: {
      selectMppFile: () => Promise<{ path: string } | null>;
      selectSourceFiles: () => Promise<{ paths: string[] }>;
      runImport: (input: RunImportRequest) => Promise<RunImportResult>;
      onRunImportProgress: (listener: (event: RunProgressEvent) => void) => (() => void);
      getHistoryRuns: (query?: { limit?: number }) => Promise<HistoryRun[]>;
      getRunDetails: (runId: string) => Promise<HistoryRunDetails>;
      getDiagnosticsPaths: () => Promise<AppDiagnosticsPaths>;
      setSettings: (input: SettingsInput) => Promise<void>;
      getSettings: () => Promise<Settings>;
      reportRendererError: (payload: RendererErrorReport) => void;
      markRendererFirstFrame: (payload: { nowMs?: number; timeOriginMs?: number }) => void;
    };
  }
}

export {};
