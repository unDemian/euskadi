import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import type {
  ExtractionEvent,
  HistoryFileRecord,
  HistoryRun,
  HistoryRunDetails,
  RunStatus,
  Settings,
  TaskCandidate,
  WriteOperation
} from "@shared/types";
import { INITIAL_MIGRATION_SQL } from "./migrations";

function nowIso(): string {
  return new Date().toISOString();
}

type SqlArg = string | number | null;

export class AppDatabase {
  private readonly db: Database.Database;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("foreign_keys = ON");
    this.db.pragma("journal_mode = WAL");
  }

  async init(): Promise<void> {
    this.db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");

    const versionRow = this.db
      .prepare("SELECT version FROM schema_migrations WHERE version = ?")
      .get(1) as { version: number } | undefined;

    if (!versionRow) {
      this.db.exec(INITIAL_MIGRATION_SQL);
      this.run("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)", [1, nowIso()]);
    }
  }

  async createRun(input: { mppPath: string; cloudOcrEnabled: boolean }): Promise<string> {
    const runId = randomUUID();
    this.run(
      `
        INSERT INTO runs (id, started_at, status, mpp_path, cloud_ocr_enabled)
        VALUES (?, ?, ?, ?, ?)
      `,
      [runId, nowIso(), "needs_user_input", input.mppPath, input.cloudOcrEnabled ? 1 : 0]
    );

    return runId;
  }

  async completeRun(input: {
    runId: string;
    status: RunStatus;
    createdTasks: number;
    skippedTasks: number;
    errorSummary: string | null;
  }): Promise<void> {
    this.run(
      `
        UPDATE runs
        SET completed_at = ?, status = ?, created_tasks = ?, skipped_tasks = ?, error_summary = ?
        WHERE id = ?
      `,
      [nowIso(), input.status, input.createdTasks, input.skippedTasks, input.errorSummary, input.runId]
    );
  }

  async addFile(input: {
    runId: string;
    path: string;
    ext: string;
    sizeBytes: number;
    sha256: string;
    mime: string;
    processingStatus: string;
  }): Promise<string> {
    const id = randomUUID();
    this.run(
      `
        INSERT INTO files (id, run_id, path, ext, size_bytes, sha256, mime, processing_status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [id, input.runId, input.path, input.ext, input.sizeBytes, input.sha256, input.mime, input.processingStatus]
    );

    return id;
  }

  async updateFileStatus(fileId: string, status: string): Promise<void> {
    this.run("UPDATE files SET processing_status = ? WHERE id = ?", [status, fileId]);
  }

  async addExtractionEvent(input: Omit<ExtractionEvent, "id"> & { runId: string }): Promise<void> {
    this.run(
      `
        INSERT INTO extraction_events (id, run_id, file_id, engine, status, duration_ms, raw_excerpt, error)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [randomUUID(), input.runId, input.fileId, input.engine, input.status, input.durationMs, input.rawExcerpt, input.error]
    );
  }

  async addTaskCandidate(input: { runId: string; candidate: TaskCandidate; needsInput: boolean }): Promise<void> {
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

  async addDuplicateCheck(input: {
    runId: string;
    candidateId: string;
    matchedTaskRef: string;
    rule: string;
    decision: string | null;
  }): Promise<void> {
    this.run(
      `
        INSERT INTO duplicate_checks (id, run_id, candidate_id, matched_task_ref, rule, decision)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
      [randomUUID(), input.runId, input.candidateId, input.matchedTaskRef, input.rule, input.decision]
    );
  }

  async addWriteOperation(input: Omit<WriteOperation, "id"> & { runId: string }): Promise<void> {
    this.run(
      `
        INSERT INTO write_operations (
          id, run_id, candidate_id, action, project_task_uid, fields_before_json, fields_after_json, result, error
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        randomUUID(),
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

  async setSetting(key: string, value: unknown): Promise<void> {
    this.run(
      `
        INSERT INTO settings (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
      `,
      [key, JSON.stringify(value), nowIso()]
    );
  }

  async getSettings(): Promise<Settings> {
    const rows = this.all<{ key: string; value_json: string }>("SELECT key, value_json FROM settings");
    const map = new Map<string, unknown>();
    for (const row of rows) {
      map.set(String(row.key), JSON.parse(String(row.value_json)));
    }

    return {
      gcpServiceAccountPath: String(map.get("gcpServiceAccountPath") ?? ""),
      gcpProjectId: String(map.get("gcpProjectId") ?? ""),
      gcpLocation: String(map.get("gcpLocation") ?? ""),
      gcpProcessorId: String(map.get("gcpProcessorId") ?? ""),
      credentialsValidatedAt: (map.get("credentialsValidatedAt") as string | null | undefined) ?? null
    };
  }

  async getHistoryRuns(limit = 20): Promise<HistoryRun[]> {
    const rows = this.all<{
      id: string;
      started_at: string;
      completed_at: string | null;
      status: RunStatus;
      mpp_path: string;
      cloud_ocr_enabled: number;
      created_tasks: number;
      skipped_tasks: number;
      error_summary: string | null;
    }>(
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

  async getRunDetails(runId: string): Promise<HistoryRunDetails> {
    const runRow = this.get<{
      id: string;
      started_at: string;
      completed_at: string | null;
      status: RunStatus;
      mpp_path: string;
      cloud_ocr_enabled: number;
      created_tasks: number;
      skipped_tasks: number;
      error_summary: string | null;
    }>(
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

    const files = this.all<{
      id: string;
      path: string;
      ext: string;
      size_bytes: number;
      sha256: string;
      mime: string;
      processing_status: string;
    }>("SELECT id, path, ext, size_bytes, sha256, mime, processing_status FROM files WHERE run_id = ? ORDER BY path", [runId]);

    const extractionEvents = this.all<{
      id: string;
      file_id: string;
      engine: ExtractionEvent["engine"];
      status: ExtractionEvent["status"];
      duration_ms: number;
      raw_excerpt: string | null;
      error: string | null;
    }>("SELECT id, file_id, engine, status, duration_ms, raw_excerpt, error FROM extraction_events WHERE run_id = ?", [runId]);

    const writeOperations = this.all<{
      id: string;
      candidate_id: string;
      action: WriteOperation["action"];
      project_task_uid: string | null;
      fields_before_json: string | null;
      fields_after_json: string | null;
      result: string;
      error: string | null;
    }>(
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
      })) as HistoryFileRecord[],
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

  private run(sql: string, args: SqlArg[] = []): void {
    this.db.prepare(sql).run(...args);
  }

  private get<T>(sql: string, args: SqlArg[] = []): T | undefined {
    return this.db.prepare(sql).get(...args) as T | undefined;
  }

  private all<T>(sql: string, args: SqlArg[] = []): T[] {
    return this.db.prepare(sql).all(...args) as T[];
  }
}
