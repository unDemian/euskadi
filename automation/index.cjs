"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/main/index.ts
var import_node_path6 = __toESM(require("path"), 1);
var import_electron2 = require("electron");
var import_electron_updater = require("electron-updater");

// src/main/db/client.ts
var import_node_crypto = require("crypto");
var import_node_fs = require("fs");
var import_node_path = require("path");
var import_better_sqlite3 = __toESM(require("better-sqlite3"), 1);

// src/main/db/migrations.ts
var INITIAL_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  status TEXT NOT NULL,
  mpp_path TEXT NOT NULL,
  cloud_ocr_enabled INTEGER NOT NULL,
  created_tasks INTEGER NOT NULL DEFAULT 0,
  skipped_tasks INTEGER NOT NULL DEFAULT 0,
  error_summary TEXT
);

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  path TEXT NOT NULL,
  ext TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  mime TEXT NOT NULL,
  processing_status TEXT NOT NULL,
  FOREIGN KEY (run_id) REFERENCES runs(id)
);

CREATE TABLE IF NOT EXISTS extraction_events (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  engine TEXT NOT NULL,
  status TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  raw_excerpt TEXT,
  error TEXT,
  FOREIGN KEY (run_id) REFERENCES runs(id),
  FOREIGN KEY (file_id) REFERENCES files(id)
);

CREATE TABLE IF NOT EXISTS task_candidates (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  source_file_id TEXT NOT NULL,
  name TEXT,
  start TEXT,
  finish TEXT,
  resources_json TEXT,
  confidence REAL NOT NULL,
  placement_hint TEXT,
  needs_input INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (run_id) REFERENCES runs(id),
  FOREIGN KEY (source_file_id) REFERENCES files(id)
);

CREATE TABLE IF NOT EXISTS duplicate_checks (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  matched_task_ref TEXT NOT NULL,
  rule TEXT NOT NULL,
  decision TEXT,
  FOREIGN KEY (run_id) REFERENCES runs(id),
  FOREIGN KEY (candidate_id) REFERENCES task_candidates(id)
);

CREATE TABLE IF NOT EXISTS write_operations (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  action TEXT NOT NULL,
  project_task_uid TEXT,
  fields_before_json TEXT,
  fields_after_json TEXT,
  result TEXT NOT NULL,
  error TEXT,
  FOREIGN KEY (run_id) REFERENCES runs(id),
  FOREIGN KEY (candidate_id) REFERENCES task_candidates(id)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

// src/main/db/client.ts
function nowIso() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
var AppDatabase = class {
  db;
  constructor(dbPath) {
    (0, import_node_fs.mkdirSync)((0, import_node_path.dirname)(dbPath), { recursive: true });
    this.db = new import_better_sqlite3.default(dbPath);
    this.db.pragma("foreign_keys = ON");
    this.db.pragma("journal_mode = WAL");
  }
  async init() {
    this.db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
    const versionRow = this.db.prepare("SELECT version FROM schema_migrations WHERE version = ?").get(1);
    if (!versionRow) {
      this.db.exec(INITIAL_MIGRATION_SQL);
      this.run("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)", [1, nowIso()]);
    }
  }
  async createRun(input) {
    const runId = (0, import_node_crypto.randomUUID)();
    this.run(
      `
        INSERT INTO runs (id, started_at, status, mpp_path, cloud_ocr_enabled)
        VALUES (?, ?, ?, ?, ?)
      `,
      [runId, nowIso(), "needs_user_input", input.mppPath, input.cloudOcrEnabled ? 1 : 0]
    );
    return runId;
  }
  async completeRun(input) {
    this.run(
      `
        UPDATE runs
        SET completed_at = ?, status = ?, created_tasks = ?, skipped_tasks = ?, error_summary = ?
        WHERE id = ?
      `,
      [nowIso(), input.status, input.createdTasks, input.skippedTasks, input.errorSummary, input.runId]
    );
  }
  async addFile(input) {
    const id = (0, import_node_crypto.randomUUID)();
    this.run(
      `
        INSERT INTO files (id, run_id, path, ext, size_bytes, sha256, mime, processing_status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [id, input.runId, input.path, input.ext, input.sizeBytes, input.sha256, input.mime, input.processingStatus]
    );
    return id;
  }
  async updateFileStatus(fileId, status) {
    this.run("UPDATE files SET processing_status = ? WHERE id = ?", [status, fileId]);
  }
  async addExtractionEvent(input) {
    this.run(
      `
        INSERT INTO extraction_events (id, run_id, file_id, engine, status, duration_ms, raw_excerpt, error)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [(0, import_node_crypto.randomUUID)(), input.runId, input.fileId, input.engine, input.status, input.durationMs, input.rawExcerpt, input.error]
    );
  }
  async addTaskCandidate(input) {
    this.run(
      `
        INSERT INTO task_candidates (
          id, run_id, source_file_id, name, start, finish, resources_json, confidence, placement_hint, needs_input
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        input.candidate.candidateId,
        input.runId,
        input.candidate.sourceFileId,
        input.candidate.name ?? null,
        input.candidate.start ?? null,
        input.candidate.finish ?? null,
        JSON.stringify(input.candidate.resources ?? []),
        input.candidate.confidence,
        input.candidate.placementHint ?? null,
        input.needsInput ? 1 : 0
      ]
    );
  }
  async addDuplicateCheck(input) {
    this.run(
      `
        INSERT INTO duplicate_checks (id, run_id, candidate_id, matched_task_ref, rule, decision)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
      [(0, import_node_crypto.randomUUID)(), input.runId, input.candidateId, input.matchedTaskRef, input.rule, input.decision]
    );
  }
  async addWriteOperation(input) {
    this.run(
      `
        INSERT INTO write_operations (
          id, run_id, candidate_id, action, project_task_uid, fields_before_json, fields_after_json, result, error
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        (0, import_node_crypto.randomUUID)(),
        input.runId,
        input.candidateId,
        input.action,
        input.projectTaskUid,
        input.fieldsBeforeJson,
        input.fieldsAfterJson,
        input.result,
        input.error
      ]
    );
  }
  async setSetting(key, value) {
    this.run(
      `
        INSERT INTO settings (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
      `,
      [key, JSON.stringify(value), nowIso()]
    );
  }
  async getSettings() {
    const rows = this.all("SELECT key, value_json FROM settings");
    const map = /* @__PURE__ */ new Map();
    for (const row of rows) {
      map.set(String(row.key), JSON.parse(String(row.value_json)));
    }
    return {
      gcpServiceAccountPath: String(map.get("gcpServiceAccountPath") ?? ""),
      gcpProjectId: String(map.get("gcpProjectId") ?? ""),
      gcpLocation: String(map.get("gcpLocation") ?? ""),
      gcpProcessorId: String(map.get("gcpProcessorId") ?? ""),
      credentialsValidatedAt: map.get("credentialsValidatedAt") ?? null
    };
  }
  async getHistoryRuns(limit = 20) {
    const rows = this.all(
      `
        SELECT id, started_at, completed_at, status, mpp_path, cloud_ocr_enabled, created_tasks, skipped_tasks, error_summary
        FROM runs
        ORDER BY started_at DESC
        LIMIT ?
      `,
      [limit]
    );
    return rows.map((row) => ({
      id: String(row.id),
      startedAt: String(row.started_at),
      completedAt: row.completed_at ? String(row.completed_at) : null,
      status: row.status,
      mppPath: String(row.mpp_path),
      cloudOcrEnabled: Number(row.cloud_ocr_enabled) === 1,
      createdTasks: Number(row.created_tasks),
      skippedTasks: Number(row.skipped_tasks),
      errorSummary: row.error_summary ? String(row.error_summary) : null
    }));
  }
  async getRunDetails(runId) {
    const runRow = this.get(
      `
        SELECT id, started_at, completed_at, status, mpp_path, cloud_ocr_enabled, created_tasks, skipped_tasks, error_summary
        FROM runs
        WHERE id = ?
      `,
      [runId]
    );
    if (!runRow) {
      throw new Error(`Run ${runId} not found`);
    }
    const files = this.all("SELECT id, path, ext, size_bytes, sha256, mime, processing_status FROM files WHERE run_id = ? ORDER BY path", [runId]);
    const extractionEvents = this.all("SELECT id, file_id, engine, status, duration_ms, raw_excerpt, error FROM extraction_events WHERE run_id = ?", [runId]);
    const writeOperations = this.all(
      `
        SELECT id, candidate_id, action, project_task_uid, fields_before_json, fields_after_json, result, error
        FROM write_operations
        WHERE run_id = ?
      `,
      [runId]
    );
    return {
      run: {
        id: String(runRow.id),
        startedAt: String(runRow.started_at),
        completedAt: runRow.completed_at ? String(runRow.completed_at) : null,
        status: runRow.status,
        mppPath: String(runRow.mpp_path),
        cloudOcrEnabled: Number(runRow.cloud_ocr_enabled) === 1,
        createdTasks: Number(runRow.created_tasks),
        skippedTasks: Number(runRow.skipped_tasks),
        errorSummary: runRow.error_summary ? String(runRow.error_summary) : null
      },
      files: files.map((row) => ({
        id: String(row.id),
        path: String(row.path),
        ext: String(row.ext),
        sizeBytes: Number(row.size_bytes),
        sha256: String(row.sha256),
        mime: String(row.mime),
        processingStatus: String(row.processing_status)
      })),
      extractionEvents: extractionEvents.map((row) => ({
        id: String(row.id),
        fileId: String(row.file_id),
        engine: row.engine,
        status: row.status,
        durationMs: Number(row.duration_ms),
        rawExcerpt: row.raw_excerpt ? String(row.raw_excerpt) : null,
        error: row.error ? String(row.error) : null
      })),
      writeOperations: writeOperations.map((row) => ({
        id: String(row.id),
        candidateId: String(row.candidate_id),
        action: row.action,
        projectTaskUid: row.project_task_uid ? String(row.project_task_uid) : null,
        fieldsBeforeJson: row.fields_before_json ? String(row.fields_before_json) : null,
        fieldsAfterJson: row.fields_after_json ? String(row.fields_after_json) : null,
        result: String(row.result),
        error: row.error ? String(row.error) : null
      }))
    };
  }
  run(sql, args = []) {
    this.db.prepare(sql).run(...args);
  }
  get(sql, args = []) {
    return this.db.prepare(sql).get(...args);
  }
  all(sql, args = []) {
    return this.db.prepare(sql).all(...args);
  }
};

// src/main/ipc/handlers.ts
var import_node_path2 = __toESM(require("path"), 1);
var import_electron = require("electron");

// src/shared/schemas.ts
var import_zod = require("zod");
var duplicateResolutionSchema = import_zod.z.object({
  candidateId: import_zod.z.string().min(1),
  decision: import_zod.z.enum(["skip", "create_anyway"])
});
var missingFieldResolutionSchema = import_zod.z.object({
  candidateId: import_zod.z.string().min(1),
  name: import_zod.z.string().min(1),
  start: import_zod.z.string().min(1),
  finish: import_zod.z.string().min(1),
  resources: import_zod.z.array(import_zod.z.string())
});
var runImportRequestSchema = import_zod.z.object({
  mppPath: import_zod.z.string().min(1),
  sourcePaths: import_zod.z.array(import_zod.z.string().min(1)).min(1),
  cloudOcrEnabled: import_zod.z.boolean(),
  duplicateResolutions: import_zod.z.array(duplicateResolutionSchema).optional(),
  missingFieldResolutions: import_zod.z.array(missingFieldResolutionSchema).optional()
});
var settingsInputSchema = import_zod.z.object({
  gcpServiceAccountPath: import_zod.z.string().min(1),
  gcpProjectId: import_zod.z.string().min(1),
  gcpLocation: import_zod.z.string().min(1),
  gcpProcessorId: import_zod.z.string().min(1)
});
var historyQuerySchema = import_zod.z.object({
  limit: import_zod.z.number().int().min(1).max(100).default(20)
});

// src/main/ipc/channels.ts
var IPC_CHANNELS = {
  selectMppFile: "app:selectMppFile",
  selectSourceFiles: "app:selectSourceFiles",
  runImport: "app:runImport",
  getHistoryRuns: "app:getHistoryRuns",
  getRunDetails: "app:getRunDetails",
  setSettings: "app:setSettings",
  getSettings: "app:getSettings"
};

// src/main/ipc/handlers.ts
function registerIpcHandlers(deps) {
  import_electron.ipcMain.handle(IPC_CHANNELS.selectMppFile, async () => {
    const result = await import_electron.dialog.showOpenDialog(deps.window, {
      title: "Select Microsoft Project File",
      properties: ["openFile"],
      filters: [{ name: "Microsoft Project", extensions: ["mpp"] }]
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    const selectedPath = result.filePaths[0];
    if (!selectedPath) {
      return null;
    }
    return { path: import_node_path2.default.resolve(selectedPath) };
  });
  import_electron.ipcMain.handle(IPC_CHANNELS.selectSourceFiles, async () => {
    const result = await import_electron.dialog.showOpenDialog(deps.window, {
      title: "Select Source Files",
      properties: ["openFile", "multiSelections"],
      filters: [
        {
          name: "Supported",
          extensions: ["xls", "xlsx", "pdf", "doc", "docx", "txt", "png", "jpg", "jpeg", "tif", "tiff", "bmp"]
        }
      ]
    });
    return {
      paths: result.canceled ? [] : result.filePaths.map((filePath) => import_node_path2.default.resolve(filePath))
    };
  });
  import_electron.ipcMain.handle(IPC_CHANNELS.runImport, async (_event, payload) => {
    const parsed = runImportRequestSchema.parse(payload);
    return deps.importService.runImport(parsed);
  });
  import_electron.ipcMain.handle(IPC_CHANNELS.getHistoryRuns, async (_event, payload) => {
    const parsed = historyQuerySchema.parse(payload ?? {});
    return deps.db.getHistoryRuns(parsed.limit);
  });
  import_electron.ipcMain.handle(IPC_CHANNELS.getRunDetails, async (_event, runId) => {
    return deps.db.getRunDetails(runId);
  });
  import_electron.ipcMain.handle(IPC_CHANNELS.setSettings, async (_event, payload) => {
    const parsed = settingsInputSchema.parse(payload);
    await deps.settingsService.setSettings(parsed);
  });
  import_electron.ipcMain.handle(IPC_CHANNELS.getSettings, async () => {
    return deps.settingsService.getSettings();
  });
}

// src/main/utils/logger.ts
var import_main = __toESM(require("electron-log/main"), 1);
import_main.default.initialize();
var logger = import_main.default;

// src/main/services/settings-service.ts
var import_node_fs2 = require("fs");
var SettingsService = class {
  constructor(db) {
    this.db = db;
  }
  async getSettings() {
    return this.db.getSettings();
  }
  async setSettings(input) {
    await this.validateServiceAccount(input.gcpServiceAccountPath);
    await this.db.setSetting("gcpServiceAccountPath", input.gcpServiceAccountPath);
    await this.db.setSetting("gcpProjectId", input.gcpProjectId);
    await this.db.setSetting("gcpLocation", input.gcpLocation);
    await this.db.setSetting("gcpProcessorId", input.gcpProcessorId);
    await this.db.setSetting("credentialsValidatedAt", (/* @__PURE__ */ new Date()).toISOString());
  }
  async validateServiceAccount(filePath) {
    const raw = await import_node_fs2.promises.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed.client_email || !parsed.private_key || !parsed.project_id) {
      throw new Error("Invalid GCP service account file: required fields missing");
    }
  }
};

// src/main/services/extractors.ts
var import_node_child_process = require("child_process");
var import_node_fs3 = require("fs");
var import_node_path3 = __toESM(require("path"), 1);
var XLSX = __toESM(require("xlsx"), 1);
var import_pdf_parse = __toESM(require("pdf-parse"), 1);
var import_mammoth = __toESM(require("mammoth"), 1);
var import_documentai = require("@google-cloud/documentai");
var OCR_IMAGE_EXTS = /* @__PURE__ */ new Set([".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".gif"]);
var OCR_DOC_EXTS = /* @__PURE__ */ new Set([".pdf", ".doc", ".docx"]);
function nowMs() {
  return Date.now();
}
var ExtractionService = class {
  async extract(filePath, mimeType, cloudOcrEnabled, settings) {
    const attempts = [];
    const nativeAttempt = await this.runAttempt("native", () => this.extractNative(filePath));
    attempts.push(nativeAttempt);
    if (nativeAttempt.status === "success" && nativeAttempt.text.trim().length >= 40) {
      return { text: nativeAttempt.text, attempts };
    }
    const ext = import_node_path3.default.extname(filePath).toLowerCase();
    const ocrEligible = OCR_IMAGE_EXTS.has(ext) || OCR_DOC_EXTS.has(ext) || mimeType.startsWith("image/");
    if (cloudOcrEnabled && ocrEligible) {
      const cloudAttempt = await this.runAttempt("gdocai", () => this.extractGoogleDocumentAI(filePath, mimeType, settings));
      attempts.push(cloudAttempt);
      if (cloudAttempt.status === "success" && cloudAttempt.text.trim().length > 0) {
        return { text: cloudAttempt.text, attempts };
      }
    }
    if (ocrEligible) {
      const localAttempt = await this.runAttempt("tesseract", () => this.extractWithTesseract(filePath));
      attempts.push(localAttempt);
      if (localAttempt.status === "success") {
        return { text: localAttempt.text, attempts };
      }
    }
    return { text: nativeAttempt.text, attempts };
  }
  async runAttempt(engine, worker) {
    const started = nowMs();
    try {
      const text = await worker();
      return {
        engine,
        status: "success",
        durationMs: nowMs() - started,
        text,
        error: null
      };
    } catch (error) {
      return {
        engine,
        status: "failed",
        durationMs: nowMs() - started,
        text: "",
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
  async extractNative(filePath) {
    const ext = import_node_path3.default.extname(filePath).toLowerCase();
    if (ext === ".txt") {
      return import_node_fs3.promises.readFile(filePath, "utf8");
    }
    if (ext === ".xls" || ext === ".xlsx") {
      const workbook = XLSX.readFile(filePath, { cellDates: true });
      const output = [];
      for (const sheetName of workbook.SheetNames) {
        const ws = workbook.Sheets[sheetName];
        if (!ws) {
          continue;
        }
        const rows = XLSX.utils.sheet_to_json(ws, { raw: false });
        for (const row of rows) {
          output.push(Object.values(row).map((value) => String(value ?? "")).join(" | "));
        }
      }
      return output.join("\n");
    }
    if (ext === ".pdf") {
      const buffer = await import_node_fs3.promises.readFile(filePath);
      const parsed = await (0, import_pdf_parse.default)(buffer);
      return parsed.text;
    }
    if (ext === ".docx") {
      const result = await import_mammoth.default.extractRawText({ path: filePath });
      return result.value;
    }
    return "";
  }
  async extractGoogleDocumentAI(filePath, mimeType, settings) {
    if (!settings.gcpServiceAccountPath || !settings.gcpProjectId || !settings.gcpLocation || !settings.gcpProcessorId) {
      throw new Error("Cloud OCR settings are incomplete");
    }
    const client = new import_documentai.DocumentProcessorServiceClient({
      keyFilename: settings.gcpServiceAccountPath
    });
    const processorName = `projects/${settings.gcpProjectId}/locations/${settings.gcpLocation}/processors/${settings.gcpProcessorId}`;
    const buffer = await import_node_fs3.promises.readFile(filePath);
    const [result] = await client.processDocument({
      name: processorName,
      rawDocument: {
        content: buffer.toString("base64"),
        mimeType
      }
    });
    return result.document?.text ?? "";
  }
  async extractWithTesseract(filePath) {
    const tesseractPath = this.resolveTesseractPath();
    return new Promise((resolve, reject) => {
      const child = (0, import_node_child_process.spawn)(tesseractPath, [filePath, "stdout", "-l", "eng"]);
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += String(chunk);
      });
      child.stderr.on("data", (chunk) => {
        stderr += String(chunk);
      });
      child.on("error", reject);
      child.on("close", (code) => {
        if (code === 0) {
          resolve(stdout);
          return;
        }
        reject(new Error(stderr || `tesseract exited with ${code}`));
      });
    });
  }
  resolveTesseractPath() {
    if (process.env.TESSERACT_PATH) {
      return process.env.TESSERACT_PATH;
    }
    if (process.platform === "win32") {
      return import_node_path3.default.join(process.resourcesPath, "tesseract", "tesseract.exe");
    }
    return "tesseract";
  }
};

// src/main/utils/file-metadata.ts
var import_node_crypto2 = require("crypto");
var import_node_path4 = require("path");
var import_node_fs4 = require("fs");
var import_mime_types = __toESM(require("mime-types"), 1);
async function getFileMetadata(filePath) {
  const stat = await import_node_fs4.promises.stat(filePath);
  const raw = await import_node_fs4.promises.readFile(filePath);
  const ext = (0, import_node_path4.extname)(filePath).toLowerCase();
  return {
    path: filePath,
    ext,
    sizeBytes: stat.size,
    sha256: (0, import_node_crypto2.createHash)("sha256").update(raw).digest("hex"),
    mime: import_mime_types.default.lookup(filePath) || "application/octet-stream"
  };
}

// src/main/services/duplicate-service.ts
function normalizeName(name) {
  return name.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function parseDate(value) {
  if (!value) {
    return null;
  }
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}
function dateOverlap(aStart, aFinish, bStart, bFinish) {
  const aS = parseDate(aStart);
  const aF = parseDate(aFinish);
  const bS = parseDate(bStart);
  const bF = parseDate(bFinish);
  if (aS === null || aF === null || bS === null || bF === null) {
    return true;
  }
  return aS <= bF && bS <= aF;
}
function evaluateDuplicates(input) {
  const resolutionsByCandidate = new Map(
    (input.resolutions ?? []).map((resolution) => [resolution.candidateId, resolution.decision])
  );
  const prompts = [];
  const checks = [];
  const accepted = [];
  let skippedCount = 0;
  for (const candidate of input.candidates) {
    if (!candidate.name) {
      accepted.push(candidate);
      continue;
    }
    const normalizedCandidate = normalizeName(candidate.name);
    const duplicateAgainstExisting = input.existingTasks.find((task) => {
      if (!task.name) {
        return false;
      }
      if (normalizeName(task.name) !== normalizedCandidate) {
        return false;
      }
      return dateOverlap(candidate.start, candidate.finish, task.start, task.finish);
    });
    const duplicateAgainstBatch = accepted.find((task) => {
      if (!task.name) {
        return false;
      }
      return normalizeName(task.name) === normalizedCandidate && dateOverlap(candidate.start, candidate.finish, task.start, task.finish);
    });
    const matched = duplicateAgainstExisting ?? duplicateAgainstBatch;
    if (!matched) {
      accepted.push(candidate);
      continue;
    }
    const matchedRef = "uid" in matched ? matched.uid : matched.candidateId;
    const matchedName = matched.name ?? "Unnamed Task";
    const decision = resolutionsByCandidate.get(candidate.candidateId) ?? null;
    checks.push({
      candidateId: candidate.candidateId,
      matchedTaskRef: matchedRef,
      decision
    });
    if (!decision) {
      prompts.push({
        candidateId: candidate.candidateId,
        candidateName: candidate.name,
        matchedTaskRef: matchedName,
        reason: "Name and date overlap with existing or in-batch task"
      });
      continue;
    }
    if (decision === "skip") {
      skippedCount += 1;
      continue;
    }
    accepted.push(candidate);
  }
  return {
    prompts,
    checks,
    accepted,
    skippedCount
  };
}

// src/main/services/placement-service.ts
var FALLBACK_SUMMARY_UID = "__IMPORTED_TASKS__";
function normalizeTokens(input) {
  return new Set(
    input.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((token) => token.length > 1)
  );
}
function scoreSimilarity(a, b) {
  const aTokens = normalizeTokens(a);
  const bTokens = normalizeTokens(b);
  if (aTokens.size === 0 || bTokens.size === 0) {
    return 0;
  }
  let overlap = 0;
  for (const token of aTokens) {
    if (bTokens.has(token)) {
      overlap += 1;
    }
  }
  return overlap / Math.max(aTokens.size, bTokens.size);
}
function buildPlacementPlan(candidates, summaryTasks) {
  const plan = [];
  for (const candidate of candidates) {
    const hint = candidate.placementHint || candidate.name || "";
    let bestUid = FALLBACK_SUMMARY_UID;
    let bestScore = 0;
    for (const summary of summaryTasks) {
      const score = scoreSimilarity(hint, summary.name);
      if (score > bestScore) {
        bestUid = summary.uid;
        bestScore = score;
      }
    }
    if (bestScore < 0.35) {
      bestUid = FALLBACK_SUMMARY_UID;
    }
    plan.push({
      candidateId: candidate.candidateId,
      parentSummaryUid: bestUid
    });
  }
  return plan;
}

// src/main/services/task-normalizer.ts
var import_node_crypto3 = require("crypto");
var import_node_path5 = __toESM(require("path"), 1);
var DATE_PATTERN = /\d{4}-\d{2}-\d{2}/;
function toIsoDate(input) {
  if (!input) {
    return void 0;
  }
  const match = input.match(DATE_PATTERN);
  if (!match) {
    return void 0;
  }
  const date = new Date(match[0]);
  if (Number.isNaN(date.getTime())) {
    return void 0;
  }
  return date.toISOString().slice(0, 10);
}
function parseResources(input) {
  if (!input) {
    return [];
  }
  return input.split(/[,/;]/).map((item) => item.trim()).filter(Boolean);
}
function parseLine(line) {
  const parts = line.split(/\||\t|;/).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) {
    return {};
  }
  if (parts.length === 1) {
    return { name: parts[0] };
  }
  const [name, startRaw, finishRaw, resourcesRaw] = parts;
  const start = toIsoDate(startRaw);
  const finish = toIsoDate(finishRaw);
  const resources = parseResources(resourcesRaw);
  return {
    name,
    start,
    finish,
    resources
  };
}
function normalizeTaskCandidates(text, sourceFileId, sourcePath) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0).slice(0, 300);
  const placementHint = import_node_path5.default.basename(sourcePath, import_node_path5.default.extname(sourcePath)).replace(/[_-]+/g, " ");
  return lines.map((line) => {
    const parsed = parseLine(line);
    let confidence = 0.45;
    if (parsed.name) {
      confidence += 0.2;
    }
    if (parsed.start && parsed.finish) {
      confidence += 0.2;
    }
    if (parsed.resources && parsed.resources.length > 0) {
      confidence += 0.15;
    }
    return {
      candidateId: (0, import_node_crypto3.randomUUID)(),
      sourceFileId,
      name: parsed.name,
      start: parsed.start,
      finish: parsed.finish,
      resources: parsed.resources,
      confidence: Math.min(confidence, 0.98),
      placementHint
    };
  });
}

// src/main/services/import-service.ts
function findMissingFields(candidate) {
  const missing = [];
  if (!candidate.name) missing.push("name");
  if (!candidate.start) missing.push("start");
  if (!candidate.finish) missing.push("finish");
  if (!candidate.resources || candidate.resources.length === 0) missing.push("resources");
  return missing;
}
function applyMissingResolutions(candidates, resolutions) {
  const map = new Map((resolutions ?? []).map((resolution) => [resolution.candidateId, resolution]));
  const prompts = [];
  const patched = [];
  for (const candidate of candidates) {
    const missing = findMissingFields(candidate);
    if (missing.length === 0) {
      patched.push(candidate);
      continue;
    }
    const resolution = map.get(candidate.candidateId);
    if (!resolution) {
      prompts.push({
        candidateId: candidate.candidateId,
        candidateName: candidate.name,
        missingFields: missing
      });
      patched.push(candidate);
      continue;
    }
    patched.push({
      ...candidate,
      name: resolution.name,
      start: resolution.start,
      finish: resolution.finish,
      resources: resolution.resources
    });
  }
  return {
    prompts,
    candidates: patched
  };
}
var ImportService = class {
  constructor(db, settingsService, extractionService, projectBridge) {
    this.db = db;
    this.settingsService = settingsService;
    this.extractionService = extractionService;
    this.projectBridge = projectBridge;
  }
  async runImport(input) {
    const runId = await this.db.createRun({
      mppPath: input.mppPath,
      cloudOcrEnabled: input.cloudOcrEnabled
    });
    let createdTasks = 0;
    let skippedTasks = 0;
    const errors = [];
    try {
      const health = await this.projectBridge.healthPing();
      if (!health.ok) {
        throw new Error(health.message ?? "Microsoft Project COM is unavailable");
      }
      const settings = await this.settingsService.getSettings();
      const allCandidates = [];
      for (const sourcePath of input.sourcePaths) {
        const metadata = await getFileMetadata(sourcePath);
        const fileId = await this.db.addFile({
          runId,
          ...metadata,
          processingStatus: "processing"
        });
        const outcome = await this.extractionService.extract(
          sourcePath,
          metadata.mime,
          input.cloudOcrEnabled,
          settings
        );
        for (const attempt of outcome.attempts) {
          await this.db.addExtractionEvent({
            runId,
            fileId,
            engine: attempt.engine,
            status: attempt.status,
            durationMs: attempt.durationMs,
            rawExcerpt: attempt.text.slice(0, 2e3) || null,
            error: attempt.error
          });
        }
        const normalized = normalizeTaskCandidates(outcome.text, fileId, sourcePath);
        for (const candidate of normalized) {
          allCandidates.push(candidate);
        }
        await this.db.updateFileStatus(fileId, normalized.length > 0 ? "processed" : "empty");
      }
      if (allCandidates.length === 0) {
        await this.db.completeRun({
          runId,
          status: "partial",
          createdTasks: 0,
          skippedTasks: 0,
          errorSummary: "No task candidates extracted"
        });
        return {
          runId,
          status: "partial",
          createdTasks: 0,
          skippedTasks: 0,
          errors: [{ code: "NO_CANDIDATES", message: "No task candidates extracted from selected files" }]
        };
      }
      const missingEvaluation = applyMissingResolutions(allCandidates, input.missingFieldResolutions);
      for (const candidate of missingEvaluation.candidates) {
        await this.db.addTaskCandidate({
          runId,
          candidate,
          needsInput: findMissingFields(candidate).length > 0
        });
      }
      await this.projectBridge.open(input.mppPath);
      const structure = await this.projectBridge.scanStructure();
      const duplicateEvaluation = evaluateDuplicates({
        candidates: missingEvaluation.candidates,
        existingTasks: structure.existingTasks,
        resolutions: input.duplicateResolutions
      });
      for (const check of duplicateEvaluation.checks) {
        await this.db.addDuplicateCheck({
          runId,
          candidateId: check.candidateId,
          matchedTaskRef: check.matchedTaskRef,
          rule: "name+date_overlap",
          decision: check.decision
        });
      }
      if (missingEvaluation.prompts.length > 0 || duplicateEvaluation.prompts.length > 0) {
        skippedTasks = duplicateEvaluation.skippedCount;
        await this.projectBridge.abort();
        await this.db.completeRun({
          runId,
          status: "needs_user_input",
          createdTasks: 0,
          skippedTasks,
          errorSummary: null
        });
        return {
          runId,
          status: "needs_user_input",
          createdTasks: 0,
          skippedTasks,
          duplicatePrompts: duplicateEvaluation.prompts,
          missingFieldPrompts: missingEvaluation.prompts,
          errors: []
        };
      }
      const placementPlan = buildPlacementPlan(duplicateEvaluation.accepted, structure.summaryTasks);
      const writeResults = await this.projectBridge.applyImport(duplicateEvaluation.accepted, placementPlan);
      for (const result of writeResults) {
        if (result.action === "create") {
          createdTasks += 1;
        } else if (result.action === "skip") {
          skippedTasks += 1;
        } else {
          errors.push({ code: "WRITE_ERROR", message: result.message, candidateId: result.candidateId });
        }
        await this.db.addWriteOperation({
          runId,
          candidateId: result.candidateId,
          action: result.action,
          projectTaskUid: result.projectTaskUid ?? null,
          fieldsBeforeJson: null,
          fieldsAfterJson: null,
          result: result.message,
          error: result.action === "error" ? result.message : null
        });
      }
      await this.projectBridge.saveAndClose();
      const status = errors.length === 0 ? "completed" : "partial";
      await this.db.completeRun({
        runId,
        status,
        createdTasks,
        skippedTasks,
        errorSummary: errors.length > 0 ? `${errors.length} task write errors` : null
      });
      return {
        runId,
        status,
        createdTasks,
        skippedTasks,
        errors
      };
    } catch (error) {
      logger.error("Import run failed", error);
      await this.projectBridge.abort().catch(() => void 0);
      const message = error instanceof Error ? error.message : String(error);
      errors.push({ code: "IMPORT_FAILED", message });
      await this.db.completeRun({
        runId,
        status: "failed",
        createdTasks,
        skippedTasks,
        errorSummary: message
      });
      return {
        runId,
        status: "failed",
        createdTasks,
        skippedTasks,
        errors
      };
    }
  }
};

// src/main/com/powershell-client.ts
var import_node_child_process2 = require("child_process");
var import_node_events = require("events");
var PowerShellJsonRpcClient = class extends import_node_events.EventEmitter {
  constructor(scriptPath) {
    super();
    this.scriptPath = scriptPath;
  }
  process = null;
  requestId = 0;
  pending = /* @__PURE__ */ new Map();
  stdoutBuffer = "";
  start() {
    if (process.platform !== "win32") {
      return;
    }
    this.process = (0, import_node_child_process2.spawn)("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", this.scriptPath], {
      stdio: "pipe"
    });
    this.process.stdout.on("data", (chunk) => {
      this.stdoutBuffer += String(chunk);
      this.consumeStdout();
    });
    this.process.stderr.on("data", (chunk) => {
      this.emit("stderr", String(chunk));
    });
    this.process.on("exit", (code) => {
      for (const [id, pending] of this.pending) {
        pending.reject(new Error(`PowerShell bridge exited before response for request ${id}; exit code ${code}`));
      }
      this.pending.clear();
      this.process = null;
    });
  }
  stop() {
    if (!this.process) {
      return;
    }
    this.process.kill();
    this.process = null;
  }
  async request(method, params) {
    if (process.platform !== "win32") {
      return {
        id: -1,
        ok: false,
        code: "COM_NOT_AVAILABLE",
        message: "Microsoft Project COM automation is only available on Windows"
      };
    }
    if (!this.process) {
      this.start();
    }
    if (!this.process) {
      throw new Error("Failed to initialize PowerShell bridge process");
    }
    const id = ++this.requestId;
    const payload = { id, method, params };
    const responsePromise = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.process.stdin.write(`${JSON.stringify(payload)}
`);
    return responsePromise;
  }
  consumeStdout() {
    const lines = this.stdoutBuffer.split(/\r?\n/);
    this.stdoutBuffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }
      let response;
      try {
        response = JSON.parse(line);
      } catch {
        this.emit("stderr", `Invalid JSON from PowerShell bridge: ${line}`);
        continue;
      }
      const pending = this.pending.get(response.id);
      if (!pending) {
        continue;
      }
      this.pending.delete(response.id);
      pending.resolve(response);
    }
  }
};

// src/main/com/project-bridge.ts
var ProjectBridge = class {
  constructor(client) {
    this.client = client;
  }
  async healthPing() {
    const response = await this.client.request("health.ping");
    return {
      ok: response.ok,
      message: response.message
    };
  }
  async open(mppPath) {
    const response = await this.client.request("project.open", { mppPath });
    this.throwIfError(response, "project.open failed");
  }
  async scanStructure() {
    const response = await this.client.request("project.scanStructure");
    this.throwIfError(response, "project.scanStructure failed");
    return response.data;
  }
  async applyImport(tasks, placementPlan) {
    const response = await this.client.request("project.applyImport", {
      tasks,
      placementPlan
    });
    this.throwIfError(response, "project.applyImport failed");
    return response.data;
  }
  async saveAndClose() {
    const response = await this.client.request("project.saveAndClose");
    this.throwIfError(response, "project.saveAndClose failed");
  }
  async abort() {
    await this.client.request("project.abort");
  }
  throwIfError(response, fallback) {
    if (response.ok) {
      return;
    }
    const code = response.code ? `[${response.code}] ` : "";
    const message = response.message ?? fallback;
    throw new Error(`${code}${message}`);
  }
};

// src/main/index.ts
function getAppPaths() {
  const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
  const distRoot = import_node_path6.default.resolve(__dirname, "..");
  return {
    isDev,
    rendererIndex: import_node_path6.default.join(distRoot, "renderer", "index.html"),
    preloadPath: import_node_path6.default.join(distRoot, "preload", "index.cjs"),
    bridgeScriptPath: import_node_path6.default.resolve(process.cwd(), "scripts", "powershell", "project-bridge.ps1")
  };
}
async function createMainWindow(importService, db, settingsService) {
  const paths = getAppPaths();
  const window = new import_electron2.BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: "MPP Importer",
    webPreferences: {
      preload: paths.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  registerIpcHandlers({
    window,
    importService,
    db,
    settingsService
  });
  if (paths.isDev && process.env.VITE_DEV_SERVER_URL) {
    await window.loadURL(process.env.VITE_DEV_SERVER_URL);
    window.webContents.openDevTools({ mode: "detach" });
  } else {
    await window.loadFile(paths.rendererIndex);
  }
}
async function bootstrap() {
  await import_electron2.app.whenReady();
  const userData = import_electron2.app.getPath("userData");
  const dbPath = import_node_path6.default.join(userData, "history.db");
  const db = new AppDatabase(dbPath);
  await db.init();
  const settingsService = new SettingsService(db);
  const extractionService = new ExtractionService();
  const rpcClient = new PowerShellJsonRpcClient(getAppPaths().bridgeScriptPath);
  rpcClient.on("stderr", (message) => logger.warn(message));
  const projectBridge = new ProjectBridge(rpcClient);
  const importService = new ImportService(db, settingsService, extractionService, projectBridge);
  await createMainWindow(importService, db, settingsService);
  import_electron2.app.on("activate", async () => {
    if (import_electron2.BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow(importService, db, settingsService);
    }
  });
  import_electron2.app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      import_electron2.app.quit();
    }
  });
  if (!getAppPaths().isDev) {
    import_electron_updater.autoUpdater.logger = logger;
    import_electron_updater.autoUpdater.checkForUpdatesAndNotify().catch((error) => {
      logger.warn("Auto-update check failed", error);
    });
  }
}
bootstrap().catch((error) => {
  logger.error("Failed to bootstrap app", error);
  import_electron2.app.quit();
});
//# sourceMappingURL=index.cjs.map