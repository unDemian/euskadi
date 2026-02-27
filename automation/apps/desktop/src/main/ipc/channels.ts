export const IPC_CHANNELS = {
  selectMppFile: "app:selectMppFile",
  selectSourceFiles: "app:selectSourceFiles",
  runImport: "app:runImport",
  runImportProgress: "app:runImportProgress",
  getHistoryRuns: "app:getHistoryRuns",
  getRunDetails: "app:getRunDetails",
  getDiagnosticsPaths: "app:getDiagnosticsPaths",
  setSettings: "app:setSettings",
  getSettings: "app:getSettings",
  rendererFirstFrame: "app:rendererFirstFrame",
  reportRendererError: "app:reportRendererError"
} as const;
