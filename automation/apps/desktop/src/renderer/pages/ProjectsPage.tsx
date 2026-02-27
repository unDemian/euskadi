import { useEffect, useState } from "react";
import { cn } from "@renderer/lib/utils";
import { GENERIC_USER_ERROR_MESSAGE } from "@shared/error-messages";
import { HISTORY_RUN_LIMIT_MAX } from "@shared/schemas";
import type { HistoryRun } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import { Badge } from "@renderer/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";

interface StoredProject {
  mppPath: string;
  addedAt: string;
}

interface ProjectRow {
  mppPath: string;
  name: string;
  addedAt: string;
  lastRunAt: string | null;
  lastStatus: string | null;
  runCount: number;
}

const STORAGE_KEY = "aiskadi_projects_v1";

function loadStoredProjects(): StoredProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredProject[]) : [];
  } catch {
    return [];
  }
}

function saveStoredProjects(list: StoredProject[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

function mppBasename(path: string): string {
  return path.split(/[/\\]/).pop() ?? path;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("ro-RO", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  });
}

const STATUS_LABELS: Record<string, string> = {
  completed: "finalizat",
  failed: "eșuat",
  partial: "parțial",
  needs_user_input: "confirmare"
};

const STATUS_PILL_CLASSES: Record<string, string> = {
  completed: "bg-[var(--success-bg)] text-[var(--success)]",
  failed: "bg-[var(--danger-bg)] text-[var(--danger)]",
  partial: "bg-[var(--warning-bg)] text-[var(--warning)]",
  needs_user_input: "bg-[var(--info-bg)] text-[var(--brand)]",
};

interface Props {
  onOpenProject: (mppPath: string, autoOpenImport?: boolean) => void;
}

export function ProjectsPage({ onOpenProject }: Props) {
  const [projects, setProjects] = useState<StoredProject[]>([]);
  const [runs, setRuns] = useState<HistoryRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  function reportPageError(context: string, error: unknown, details?: unknown): void {
    window.app.reportRendererError({
      source: "renderer.projects-page",
      context,
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      details
    });
  }

  useEffect(() => {
    const stored = loadStoredProjects();
    setProjects(stored);
    void loadRuns();
  }, []);

  async function loadRuns() {
    setLoading(true);
    try {
      const data = await window.app.getHistoryRuns({ limit: HISTORY_RUN_LIMIT_MAX });
      setRuns(data);
      setPageError(null);
    } catch (error) {
      reportPageError("loadRuns", error);
      setPageError(GENERIC_USER_ERROR_MESSAGE);
    } finally {
      setLoading(false);
    }
  }

  async function addProject() {
    try {
      const selected = await window.app.selectMppFile();
      if (!selected) return;
      const existing = loadStoredProjects();
      if (existing.some((p) => p.mppPath === selected.path)) {
        onOpenProject(selected.path);
        return;
      }
      const updated: StoredProject[] = [
        { mppPath: selected.path, addedAt: new Date().toISOString() },
        ...existing
      ];
      saveStoredProjects(updated);
      setProjects(updated);
      setPageError(null);
    } catch (error) {
      reportPageError("addProject", error);
      setPageError(GENERIC_USER_ERROR_MESSAGE);
    }
  }

  function deleteProject(mppPath: string) {
    const updated = loadStoredProjects().filter((p) => p.mppPath !== mppPath);
    saveStoredProjects(updated);
    setProjects(updated);
  }

  const rows: ProjectRow[] = projects.map((p) => {
    const projectRuns = runs.filter((r) => r.mppPath === p.mppPath);
    const lastRun = projectRuns[0] ?? null;
    return {
      mppPath: p.mppPath,
      name: mppBasename(p.mppPath),
      addedAt: p.addedAt,
      lastRunAt: lastRun?.startedAt ?? null,
      lastStatus: lastRun?.status ?? null,
      runCount: projectRuns.length
    };
  });

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Page header */}
      <div className="flex items-start justify-between gap-4 py-[14px] px-6 pb-3 bg-white border-b border-border shadow-[0_1px_3px_rgba(0,0,0,0.05)] flex-shrink-0 relative z-[1] before:content-[''] before:absolute before:left-0 before:top-0 before:bottom-0 before:w-[3px] before:bg-[var(--brand)]">
        <div className="flex flex-col gap-[2px] min-w-0">
          <h1 className="text-[18px] font-semibold text-[var(--text)] leading-[1.2] m-0 tracking-[-0.01em]">Proiecte</h1>
          <p className="text-[12.5px] text-[var(--text-2)] m-0 leading-[1.4]">Gestionează proiectele Microsoft Project și istoricul importurilor</p>
        </div>
        <div className="flex gap-2 items-center">
          <Button
            variant="outline"
            size="sm"
            disabled={rows.length === 0}
            onClick={() => rows[0] && onOpenProject(rows[0].mppPath, true)}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Import rapid
          </Button>
          <Button size="sm" onClick={addProject}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Proiect nou
          </Button>
        </div>
      </div>

      <div className="page-body flex-1 overflow-y-auto p-5 px-6 flex flex-col gap-4">
        {pageError && (
          <p className="m-0 text-[12px] text-[var(--danger)]">{pageError}</p>
        )}
        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 px-6 text-center">
            <div className="flex items-center justify-center w-16 h-16 bg-[linear-gradient(145deg,var(--surface)_0%,var(--surface-alt)_100%)] border border-border rounded-lg text-[var(--brand)] mb-1 shadow-[var(--shadow-2)] opacity-85">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="7" width="20" height="14" rx="2" />
                <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
                <line x1="12" y1="12" x2="12" y2="16" />
                <line x1="10" y1="14" x2="14" y2="14" />
              </svg>
            </div>
            <p className="text-[15px] font-semibold text-[var(--text)] m-0">Niciun proiect adăugat</p>
            <p className="text-[13px] text-[var(--text-2)] max-w-[320px] leading-[1.55] m-0 mb-1">Selectează un fișier .mpp pentru a începe importul de cantități.</p>
            <Button onClick={addProject}>
              Adaugă primul proiect
            </Button>
          </div>
        ) : (
          <div className="bg-white border border-border rounded-md overflow-hidden shadow-[var(--shadow-1)]">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent bg-[var(--surface-alt)]">
                  <TableHead className="w-auto font-semibold text-[11.5px] uppercase tracking-widest text-muted-foreground">Proiect</TableHead>
                  <TableHead className="w-[200px] font-semibold text-[11.5px] uppercase tracking-widest text-muted-foreground">Ultimul import</TableHead>
                  <TableHead className="w-[100px] font-semibold text-[11.5px] uppercase tracking-widest text-muted-foreground">Importuri</TableHead>
                  <TableHead className="w-[80px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow
                    key={row.mppPath}
                    className="cursor-pointer group"
                    onClick={() => onOpenProject(row.mppPath)}
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onOpenProject(row.mppPath); }}
                  >
                    <TableCell>
                      <div className="flex flex-col gap-[2px] pr-4 min-w-0">
                        <span className="text-[13.5px] font-medium text-[var(--text)] whitespace-nowrap overflow-hidden text-ellipsis">{row.name}</span>
                        <span className="font-mono text-[10.5px] text-[var(--text-muted)] whitespace-nowrap overflow-hidden text-ellipsis">{row.mppPath}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {row.lastRunAt ? (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[12.5px] text-[var(--text-2)]">{formatDate(row.lastRunAt)}</span>
                          {row.lastStatus && (
                            <Badge
                              variant="secondary"
                              className={cn(
                                "inline-flex items-center h-5 px-2 rounded-full text-[11.5px] font-semibold border-0",
                                STATUS_PILL_CLASSES[row.lastStatus] ?? ""
                              )}
                            >
                              {STATUS_LABELS[row.lastStatus] ?? row.lastStatus}
                            </Badge>
                          )}
                        </div>
                      ) : (
                        <span className="text-[13px] text-[var(--text-muted)]">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {row.runCount > 0 ? (
                        <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-[7px] bg-[var(--brand-tint)] text-[var(--brand)] text-[11.5px] font-semibold rounded-full">
                          {row.runCount}
                        </span>
                      ) : (
                        <span className="text-[12.5px] text-[var(--text-muted)]">0</span>
                      )}
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-100">
                        <button
                          type="button"
                          className="inline-flex items-center justify-center w-7 h-7 bg-transparent border border-transparent rounded-[4px] text-[var(--text-muted)] cursor-pointer transition-[background,color,border-color] duration-100 hover:bg-black/[0.06] hover:text-[var(--text)] hover:border-border"
                          title="Import rapid"
                          onClick={() => onOpenProject(row.mppPath, true)}
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="inline-flex items-center justify-center w-7 h-7 bg-transparent border border-transparent rounded-[4px] text-[var(--text-muted)] cursor-pointer transition-[background,color,border-color] duration-100 hover:bg-[var(--danger-dim)] hover:text-[var(--danger)] hover:border-[rgba(196,43,28,0.20)]"
                          title="Șterge proiect"
                          onClick={() => deleteProject(row.mppPath)}
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                            <path d="M10 11v6" />
                            <path d="M14 11v6" />
                            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                          </svg>
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {loading && rows.length === 0 && (
          <div className="flex items-center justify-center gap-[10px] py-12 px-6 text-[var(--text-muted)] text-[13px]">
            <div className="w-4 h-4 border-2 border-border border-t-[var(--brand)] rounded-full animate-spin" />
            <span>Se încarcă datele…</span>
          </div>
        )}
      </div>
    </div>
  );
}
