export type RunStatus = "completed" | "partial" | "failed" | "needs_user_input";

export type DuplicateDecision = "skip" | "create_anyway" | "update_existing";
export type WriteAction = "create" | "update" | "skip" | "error";

export interface DuplicateResolution {
  candidateId: string;
  decision: DuplicateDecision;
}

export interface MissingFieldResolution {
  candidateId: string;
  name: string;
  start: string;
  finish: string;
  resources: string[];
}

export interface RunImportRequest {
  mppPath: string;
  sourcePaths: string[];
  cloudOcrEnabled: boolean;
  duplicateResolutions?: DuplicateResolution[];
  missingFieldResolutions?: MissingFieldResolution[];
}

export interface TaskCandidate {
  candidateId: string;
  name?: string;
  start?: string;
  finish?: string;
  resources?: string[];
  updateTargetUid?: string;
  sourceFileId: string;
  confidence: number;
  placementHint?: string;
}

export interface DuplicatePrompt {
  candidateId: string;
  candidateName: string;
  matchedTaskRef: string;
  updateTargetUid?: string;
  reason: string;
}

export interface MissingFieldPrompt {
  candidateId: string;
  candidateName?: string;
  missingFields: Array<"name" | "start" | "finish" | "resources">;
}

export interface ImportError {
  code: string;
  message: string;
  candidateId?: string;
  fileId?: string;
}

export interface RunImportResult {
  runId: string;
  status: RunStatus;
  createdTasks: number;
  updatedTasks: number;
  skippedTasks: number;
  duplicatePrompts?: DuplicatePrompt[];
  missingFieldPrompts?: MissingFieldPrompt[];
  writeOperations?: RunWriteOperation[];
  errors: ImportError[];
}

export interface RunWriteOperation {
  candidateId: string;
  action: WriteAction;
  projectTaskUid?: string | null;
  message: string;
}

export type RunProgressPhase =
  | "starting"
  | "health_check"
  | "settings"
  | "source_started"
  | "source_extracted"
  | "source_normalized"
  | "source_completed"
  | "candidate_summary"
  | "project_opened"
  | "structure_scanned"
  | "duplicate_checked"
  | "waiting_user_input"
  | "placement_built"
  | "writing_project"
  | "write_progress"
  | "saving_project"
  | "completed"
  | "failed";

export interface RunProgressEvent {
  runId: string;
  phase: RunProgressPhase;
  message: string;
  timestamp: string;
}

export interface HistoryRun {
  id: string;
  startedAt: string;
  completedAt: string | null;
  status: RunStatus;
  mppPath: string;
  cloudOcrEnabled: boolean;
  createdTasks: number;
  skippedTasks: number;
  errorSummary: string | null;
}

export interface HistoryFileRecord {
  id: string;
  path: string;
  ext: string;
  sizeBytes: number;
  sha256: string;
  mime: string;
  processingStatus: string;
}

export interface ExtractionEvent {
  id: string;
  fileId: string;
  engine: "native" | "gdocai" | "tesseract";
  status: "success" | "failed";
  durationMs: number;
  rawExcerpt: string | null;
  error: string | null;
}

export interface WriteOperation {
  id: string;
  candidateId: string;
  action: WriteAction;
  projectTaskUid: string | null;
  result: string;
  error: string | null;
  fieldsBeforeJson: string | null;
  fieldsAfterJson: string | null;
}

export interface HistoryRunDetails {
  run: HistoryRun;
  files: HistoryFileRecord[];
  extractionEvents: ExtractionEvent[];
  writeOperations: WriteOperation[];
}

export interface Settings {
  gcpServiceAccountPath: string;
  gcpProjectId: string;
  gcpLocation: string;
  gcpProcessorId: string;
  credentialsValidatedAt: string | null;
}

export interface SettingsInput {
  gcpServiceAccountPath: string;
  gcpProjectId: string;
  gcpLocation: string;
  gcpProcessorId: string;
}

export interface AppDiagnosticsPaths {
  mainLogPath: string;
  errorsJsonPath: string;
  startupTracePath: string;
  auditLogPath: string;
  sqlitePath: string;
}

export interface RendererErrorReport {
  source: string;
  context?: string;
  message: string;
  stack?: string;
  details?: unknown;
}

export interface ExistingProjectTask {
  uid: string;
  name: string;
  start?: string;
  finish?: string;
  resources?: string[];
  isSummary?: boolean;
}

export interface SummaryTask {
  uid: string;
  name: string;
}

export interface PlacementPlanItem {
  candidateId: string;
  parentSummaryUid: string;
}
