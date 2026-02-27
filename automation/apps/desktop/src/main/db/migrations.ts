export const INITIAL_MIGRATION_SQL = `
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
