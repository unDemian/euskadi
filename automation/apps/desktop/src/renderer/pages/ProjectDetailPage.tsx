import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@renderer/lib/utils";
import { GENERIC_USER_ERROR_MESSAGE } from "@shared/error-messages";
import { HISTORY_RUN_LIMIT_MAX } from "@shared/schemas";
import type {
  DuplicateDecision,
  DuplicatePrompt,
  DuplicateResolution,
  HistoryRun,
  MissingFieldPrompt,
  MissingFieldResolution,
  RunImportRequest,
  RunImportResult,
  RunProgressEvent
} from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import { Badge } from "@renderer/components/ui/badge";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
import { Card, CardContent, CardHeader } from "@renderer/components/ui/card";

type FlowGroupKey = "pregatire" | "executie";

const FLOW_GROUPS: Array<{ key: FlowGroupKey; label: string; phases: RunProgressEvent["phase"][] }> = [
  {
    key: "pregatire",
    label: "1. Pregătire import",
    phases: [
      "starting",
      "health_check",
      "settings",
      "source_started",
      "source_extracted",
      "source_normalized",
      "source_completed",
      "candidate_summary",
      "duplicate_checked",
      "waiting_user_input"
    ]
  },
  {
    key: "executie",
    label: "2. Scriere în Microsoft Project",
    phases: [
      "project_opened",
      "structure_scanned",
      "placement_built",
      "writing_project",
      "write_progress",
      "saving_project",
      "completed",
      "failed"
    ]
  }
];

const PHASE_LABELS_RO: Record<RunProgressEvent["phase"], string> = {
  starting: "start",
  health_check: "verificare mediu",
  settings: "setări",
  source_started: "citire sursă",
  source_extracted: "extracție",
  source_normalized: "normalizare",
  source_completed: "sursă finalizată",
  candidate_summary: "sumar candidați",
  project_opened: "proiect deschis",
  structure_scanned: "structură citită",
  duplicate_checked: "dubluri verificate",
  waiting_user_input: "așteaptă confirmare",
  placement_built: "plan de plasare",
  writing_project: "scriere în proiect",
  write_progress: "progres scriere",
  saving_project: "salvare proiect",
  completed: "finalizat",
  failed: "eșuat"
};

const STATUS_LABELS: Record<string, string> = {
  completed: "finalizat",
  failed: "eșuat",
  partial: "parțial",
  needs_user_input: "necesită confirmare"
};

const STATUS_PILL_CLASSES: Record<string, string> = {
  completed: "bg-[var(--success-bg)] text-[var(--success)]",
  failed: "bg-[var(--danger-bg)] text-[var(--danger)]",
  partial: "bg-[var(--warning-bg)] text-[var(--warning)]",
  needs_user_input: "bg-[var(--info-bg)] text-[var(--brand)]",
};

const RESULT_CARD: Record<string, { card: string; dot: string }> = {
  completed: { card: "border-[rgba(16,124,16,0.22)] bg-[#FAFFFA]", dot: "bg-[var(--success)]" },
  failed: { card: "border-[rgba(196,43,28,0.22)] bg-[#FFFAFA]", dot: "bg-[var(--danger)]" },
  partial: { card: "border-[rgba(193,156,0,0.22)] bg-[#FFFEF7]", dot: "bg-[var(--warning)]" },
  needs_user_input: { card: "border-[var(--brand-tint-2)] bg-[var(--info-bg)]", dot: "bg-[var(--brand)]" },
};

const RUN_DOT_CLASSES: Record<string, string> = {
  completed: "bg-[var(--success)]",
  failed: "bg-[var(--danger)]",
  partial: "bg-[var(--warning)]",
  needs_user_input: "bg-[var(--brand)]",
};

interface PendingPrompts {
  duplicatePrompts: DuplicatePrompt[];
  missingFieldPrompts: MissingFieldPrompt[];
}

function defaultMissingResolution(prompt: MissingFieldPrompt): MissingFieldResolution {
  const today = new Date().toISOString().slice(0, 10);
  return {
    candidateId: prompt.candidateId,
    name: prompt.candidateName || "Sarcină automatizată AI",
    start: today,
    finish: today,
    resources: []
  };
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

function formatTime(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  return date.toLocaleTimeString([], { hour12: false });
}

interface Props {
  mppPath: string;
  autoOpenImport?: boolean;
  onBack: () => void;
  onOpenImport: (runId: string) => void;
}

export function ProjectDetailPage({ mppPath, autoOpenImport, onBack, onOpenImport }: Props) {
  const [importOpen, setImportOpen] = useState(false);
  const [sourcePaths, setSourcePaths] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RunImportResult | null>(null);
  const [progressEvents, setProgressEvents] = useState<RunProgressEvent[]>([]);
  const [pendingPrompts, setPendingPrompts] = useState<PendingPrompts | null>(null);
  const [duplicateResolutions, setDuplicateResolutions] = useState<Record<string, DuplicateDecision>>({});
  const [missingFieldResolutions, setMissingFieldResolutions] = useState<Record<string, MissingFieldResolution>>({});
  const [expandedFlow, setExpandedFlow] = useState<Record<FlowGroupKey, boolean>>({ pregatire: true, executie: false });
  const progressListRef = useRef<HTMLDivElement | null>(null);

  const [runs, setRuns] = useState<HistoryRun[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0);

  const [currentMppPath, setCurrentMppPath] = useState(mppPath);
  const currentName = mppBasename(currentMppPath);

  const [storedProjects, setStoredProjects] = useState<Array<{ mppPath: string }>>([]);

  function reportPageError(context: string, error: unknown, details?: unknown): void {
    window.app.reportRendererError({
      source: "renderer.project-detail-page",
      context,
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      details
    });
  }

  useEffect(() => {
    try {
      const raw = localStorage.getItem("aiskadi_projects_v1");
      if (raw) setStoredProjects(JSON.parse(raw) as Array<{ mppPath: string }>);
    } catch {
      // ignore
    }
  }, []);

  const canRun = useMemo(
    () => sourcePaths.length > 0 && !running,
    [sourcePaths.length, running]
  );

  const promptCount = pendingPrompts
    ? pendingPrompts.duplicatePrompts.length + pendingPrompts.missingFieldPrompts.length
    : 0;

  const groupedProgress = useMemo(
    () =>
      FLOW_GROUPS.map((group) => {
        const phaseSet = new Set(group.phases);
        const events = progressEvents.filter((e) => phaseSet.has(e.phase));
        return { ...group, events };
      }),
    [progressEvents]
  );

  const lastPhase = progressEvents.length > 0 ? progressEvents[progressEvents.length - 1]?.phase : undefined;

  const projectRuns = useMemo(
    () => runs.filter((r) => r.mppPath === currentMppPath),
    [runs, currentMppPath]
  );

  useEffect(() => {
    if (autoOpenImport) setImportOpen(true);
  }, [autoOpenImport]);

  useEffect(() => {
    void loadHistory();
  }, [historyRefreshToken, currentMppPath]);

  useEffect(() => {
    const unsub = window.app.onRunImportProgress((event) => {
      setProgressEvents((curr) => {
        const next = [...curr, event];
        return next.length > 200 ? next.slice(next.length - 200) : next;
      });
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!progressListRef.current) return;
    progressListRef.current.scrollTop = progressListRef.current.scrollHeight;
  }, [progressEvents.length]);

  async function loadHistory() {
    setHistoryLoading(true);
    try {
      const data = await window.app.getHistoryRuns({ limit: HISTORY_RUN_LIMIT_MAX });
      setRuns(data);
      setError(null);
    } catch (err) {
      reportPageError("loadHistory", err, { mppPath: currentMppPath });
      setError(GENERIC_USER_ERROR_MESSAGE);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function pickSources() {
    try {
      const selected = await window.app.selectSourceFiles();
      setSourcePaths(selected.paths.slice(0, 1));
      setError(null);
    } catch (err) {
      reportPageError("pickSources", err, { mppPath: currentMppPath });
      setError(GENERIC_USER_ERROR_MESSAGE);
    }
  }

  async function changeMppFile() {
    try {
      const selected = await window.app.selectMppFile();
      if (selected) {
        setCurrentMppPath(selected.path);
        setError(null);
      }
    } catch (err) {
      reportPageError("changeMppFile", err, { mppPath: currentMppPath });
      setError(GENERIC_USER_ERROR_MESSAGE);
    }
  }

  async function handleProjectSelect(value: string) {
    if (value === "__browse__") {
      await changeMppFile();
    } else {
      setCurrentMppPath(value);
    }
  }

  async function runImport(payload?: Partial<RunImportRequest>) {
    setProgressEvents([]);
    setRunning(true);
    setError(null);
    setResult(null);

    try {
      const request: RunImportRequest = {
        mppPath: currentMppPath,
        sourcePaths,
        cloudOcrEnabled: true,
        duplicateResolutions: payload?.duplicateResolutions,
        missingFieldResolutions: payload?.missingFieldResolutions
      };

      const next = await window.app.runImport(request);
      setResult(next);

      if (next.status === "needs_user_input") {
        const prompts: PendingPrompts = {
          duplicatePrompts: next.duplicatePrompts ?? [],
          missingFieldPrompts: next.missingFieldPrompts ?? []
        };
        setPendingPrompts(prompts);
        setDuplicateResolutions((curr) => {
          const patch = { ...curr };
          for (const p of prompts.duplicatePrompts) {
            patch[p.candidateId] = patch[p.candidateId] ?? (p.updateTargetUid ? "update_existing" : "skip");
          }
          return patch;
        });
        setMissingFieldResolutions((curr) => {
          const patch = { ...curr };
          for (const p of prompts.missingFieldPrompts) {
            patch[p.candidateId] = patch[p.candidateId] ?? defaultMissingResolution(p);
          }
          return patch;
        });
      } else {
        setPendingPrompts(null);
        setHistoryRefreshToken((v) => v + 1);
        if (next.status === "completed") {
          setTimeout(() => {
            setImportOpen(false);
          }, 3500);
        }
      }
    } catch (err) {
      reportPageError("runImport", err, { mppPath: currentMppPath, sourcePaths });
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  async function resolveAndContinue() {
    if (!pendingPrompts) return;
    const duplicatePayload: DuplicateResolution[] = pendingPrompts.duplicatePrompts.map((p) => ({
      candidateId: p.candidateId,
      decision: duplicateResolutions[p.candidateId] || (p.updateTargetUid ? "update_existing" : "skip")
    }));
    const missingPayload: MissingFieldResolution[] = pendingPrompts.missingFieldPrompts.map(
      (p) => missingFieldResolutions[p.candidateId] || defaultMissingResolution(p)
    );
    await runImport({ duplicateResolutions: duplicatePayload, missingFieldResolutions: missingPayload });
  }

  function openImportSection() {
    setImportOpen(true);
    setSourcePaths([]);
    setResult(null);
    setError(null);
    setProgressEvents([]);
    setPendingPrompts(null);
  }

  const inputCls = "h-[28px] px-[9px] bg-white border border-[var(--border-strong)] rounded-[4px] text-[12.5px] text-[var(--text)] w-full focus:outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-tint)]";
  const selectCls = "h-[28px] px-[9px] bg-white border border-[var(--border-strong)] rounded-[4px] text-[12.5px] text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--brand)] appearance-auto";

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Page header */}
      <div className="flex items-start justify-between gap-4 py-[14px] px-6 pb-3 bg-white border-b border-border shadow-[0_1px_3px_rgba(0,0,0,0.05)] flex-shrink-0 relative z-[1] before:content-[''] before:absolute before:left-0 before:top-0 before:bottom-0 before:w-[3px] before:bg-[var(--brand)]">
        <div className="flex flex-col gap-[2px] min-w-0">
          <nav className="flex items-center gap-1 mb-[2px]">
            <button type="button" className="text-[12px] text-[var(--brand)] bg-transparent border-none cursor-pointer p-0 transition-opacity hover:opacity-80 hover:underline" onClick={onBack}>Proiecte</button>
            <span className="text-[12px] text-[var(--text-muted)]">/</span>
          </nav>
          <h1 className="text-[18px] font-semibold text-[var(--text)] leading-[1.2] m-0 tracking-[-0.01em]">{currentName}</h1>
          <p className="font-mono text-[11px] text-[var(--text-muted)] m-0 overflow-hidden text-ellipsis whitespace-nowrap max-w-[480px]" title={currentMppPath}>{currentMppPath}</p>
        </div>
        <div className="flex gap-2 flex-shrink-0 items-center">
          <Button variant="outline" size="sm" onClick={changeMppFile}>
            Alege alt fișier
          </Button>
          <Button size="sm" onClick={openImportSection}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Import nou
          </Button>
        </div>
      </div>

      <div className="page-body flex-1 overflow-y-auto p-5 px-6 flex flex-col gap-5">

        {/* ── Section A: Import nou (collapsible) ── */}
        {importOpen && (
          <Card className="overflow-hidden shadow-sm border border-border">
            <CardHeader className="py-3 px-4 bg-muted/50 border-b border-border flex-row items-center justify-between space-y-0">
              <span className="text-[13px] font-semibold text-[var(--text)] tracking-[0.01em]">Import cantități</span>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setImportOpen(false)}
                disabled={running}
                className="h-7 w-7 text-muted-foreground"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </Button>
            </CardHeader>
            <CardContent className="p-5">
              <div className="flex flex-col gap-4">

                {/* Pending prompts */}
                {pendingPrompts && (
                  <div className="bg-[#FFF9EC] border border-[rgba(193,156,0,0.28)] rounded-[4px] overflow-hidden">
                    <div className="flex items-center gap-[10px] px-4 py-3 pb-[10px] border-b border-[rgba(193,156,0,0.15)]">
                      <div className="flex items-center justify-center w-[22px] h-[22px] rounded-full bg-[var(--warning-bg)] text-[var(--warning)] text-[12px] font-bold flex-shrink-0 border border-[rgba(193,156,0,0.25)]">!</div>
                      <h3 className="text-[13px] font-semibold text-[var(--text)] m-0 flex-1">Acțiune necesară</h3>
                      <span className="text-[11.5px] text-[var(--warning)] bg-[var(--warning-bg)] px-2 py-px rounded-full font-semibold">
                        {promptCount} element{promptCount !== 1 ? "e" : ""}
                      </span>
                    </div>
                    <div className="px-4 py-3 flex flex-col gap-[10px]">
                      {pendingPrompts.duplicatePrompts.map((prompt) => (
                        <div key={prompt.candidateId} className="flex flex-col gap-2 p-[10px_12px] bg-white border border-border rounded-[4px]">
                          <p className="text-[12.5px] text-[var(--text)] leading-[1.5] m-0">
                            Duplicat: <strong>{prompt.candidateName}</strong> → <strong>{prompt.matchedTaskRef}</strong>
                            {prompt.reason && <><br /><span style={{ fontSize: 11, color: "var(--text-muted)" }}>{prompt.reason}</span></>}
                          </p>
                          <select
                            className={selectCls}
                            value={duplicateResolutions[prompt.candidateId] || "skip"}
                            onChange={(e) => setDuplicateResolutions((v) => ({ ...v, [prompt.candidateId]: e.target.value as DuplicateDecision }))}
                          >
                            {prompt.updateTargetUid && <option value="update_existing">Actualizează task existent</option>}
                            <option value="skip">Omite — nu crea task</option>
                            <option value="create_anyway">Creează oricum</option>
                          </select>
                        </div>
                      ))}
                      {pendingPrompts.missingFieldPrompts.map((prompt) => {
                        const value = missingFieldResolutions[prompt.candidateId] || defaultMissingResolution(prompt);
                        return (
                          <div key={prompt.candidateId} className="flex flex-col gap-2 p-[10px_12px] bg-white border border-border rounded-[4px]">
                            <p className="text-[12.5px] text-[var(--text)] leading-[1.5] m-0">
                              Câmpuri lipsă: <strong>{prompt.candidateName || prompt.candidateId}</strong>{" "}
                              <span className="font-mono text-[11px] bg-[var(--danger-bg)] text-[var(--danger)] px-[6px] py-px rounded-[3px] ml-1">{prompt.missingFields.join(", ")}</span>
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                              <input className={inputCls} value={value.name} placeholder="Numele sarcinii" onChange={(e) => setMissingFieldResolutions((s) => ({ ...s, [prompt.candidateId]: { ...value, name: e.target.value } }))} />
                              <input className={inputCls} value={value.start} placeholder="Început (YYYY-MM-DD)" onChange={(e) => setMissingFieldResolutions((s) => ({ ...s, [prompt.candidateId]: { ...value, start: e.target.value } }))} />
                              <input className={inputCls} value={value.finish} placeholder="Sfârșit (YYYY-MM-DD)" onChange={(e) => setMissingFieldResolutions((s) => ({ ...s, [prompt.candidateId]: { ...value, finish: e.target.value } }))} />
                              <input className={inputCls} value={value.resources.join(", ")} placeholder="Resurse (separate prin virgulă)" onChange={(e) => setMissingFieldResolutions((s) => ({ ...s, [prompt.candidateId]: { ...value, resources: e.target.value.split(",").map((r) => r.trim()).filter(Boolean) } }))} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="px-4 pb-[14px] pt-[10px] flex justify-end">
                      <Button size="sm" onClick={resolveAndContinue} disabled={running}>
                        {running ? "Se procesează…" : "Rezolvă și continuă"}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Error banner */}
                {error && (
                  <Alert variant="destructive" className="py-3">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                {/* Step 00: Target project selector */}
                <div className="flex items-start gap-3">
                  <div className="flex items-center justify-center w-6 h-6 rounded-full bg-[var(--brand-tint)] text-[var(--brand)] text-[11px] font-bold font-mono flex-shrink-0 mt-[2px] tracking-[-0.02em]">00</div>
                  <div className="flex flex-col gap-2 flex-1 min-w-0">
                    <div className="text-[12px] font-semibold text-[var(--text-2)] uppercase tracking-[0.05em]">Proiect Microsoft Project</div>
                    <div className="flex items-center gap-3">
                      <select
                        className={cn(selectCls, "min-w-[180px] max-w-[280px]")}
                        value={currentMppPath}
                        disabled={running}
                        onChange={(e) => { void handleProjectSelect(e.target.value); }}
                      >
                        {storedProjects.map((p) => (
                          <option key={p.mppPath} value={p.mppPath}>{mppBasename(p.mppPath)}</option>
                        ))}
                        <option value="__browse__">Alege alt fișier…</option>
                      </select>
                      <span className="font-mono text-[10.5px] text-[var(--text-muted)] overflow-hidden text-ellipsis whitespace-nowrap max-w-[320px]" title={currentMppPath}>{currentMppPath}</span>
                    </div>
                  </div>
                </div>

                {/* Step 01: Source picker */}
                <div className="flex items-start gap-3">
                  <div className="flex items-center justify-center w-6 h-6 rounded-full bg-[var(--brand-tint)] text-[var(--brand)] text-[11px] font-bold font-mono flex-shrink-0 mt-[2px] tracking-[-0.02em]">01</div>
                  <div className="flex flex-col gap-2 flex-1 min-w-0">
                    <div className="text-[12px] font-semibold text-[var(--text-2)] uppercase tracking-[0.05em]">Date sursă</div>
                    <div className="flex items-center gap-[10px]">
                      <Button variant="outline" size="sm" onClick={pickSources}>
                        Selectează date
                      </Button>
                      <span className={cn(
                        "text-[12.5px] overflow-hidden text-ellipsis whitespace-nowrap max-w-[360px]",
                        sourcePaths.length > 0 ? "text-[var(--text)] font-mono text-[11.5px]" : "text-[var(--text-muted)] italic"
                      )}>
                        {sourcePaths.length > 0 ? sourcePaths.map((f) => f.split(/[/\\]/).pop()).join(", ") : "Niciun fișier selectat"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Run button */}
                <button
                  type="button"
                  className={cn(
                    "flex items-center justify-center gap-2 w-full h-9 mt-1 bg-[var(--brand)] text-white border-none rounded-[4px] text-[13.5px] font-semibold cursor-pointer transition-colors duration-100",
                    "disabled:opacity-45 disabled:cursor-not-allowed",
                    "enabled:hover:bg-[var(--brand-hover)] enabled:active:bg-[var(--brand-pressed)]",
                    running && "opacity-85"
                  )}
                  disabled={!canRun}
                  onClick={() => runImport()}
                >
                  {running ? (
                    <>
                      <div className="w-[15px] h-[15px] border-2 border-white/35 border-t-white rounded-full animate-spin flex-shrink-0" />
                      Analizând și automatizând…
                    </>
                  ) : (
                    <>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="flex-shrink-0">
                        <polygon points="5 3 19 12 5 21 5 3" />
                      </svg>
                      Analizează și automatizează
                    </>
                  )}
                </button>

                {/* Progress log */}
                {(running || progressEvents.length > 0) && (
                  <div className="bg-white border border-border rounded-md overflow-hidden shadow-[var(--shadow-1)]" aria-live="polite">
                    <div className="flex items-center justify-between px-[14px] py-[10px] bg-[var(--surface-alt)] border-b border-border">
                      <span className="text-[12.5px] font-semibold text-[var(--text)]">Flux analiză</span>
                      <span className="text-[11.5px] text-[var(--text-muted)] font-mono">{progressEvents.length} evenimente</span>
                    </div>
                    <div className="overflow-y-auto max-h-[320px]" ref={progressListRef}>
                      {groupedProgress.map((group) => {
                        const isOpen = expandedFlow[group.key];
                        const groupHasEvents = group.events.length > 0;
                        const lastInGroup = groupHasEvents ? group.events[group.events.length - 1] : null;
                        const isTerminal = lastPhase === "completed" || lastPhase === "failed";
                        const isRunning = groupHasEvents && !isTerminal && !!lastInGroup && lastInGroup.phase === lastPhase;
                        const stateClass = groupHasEvents ? (isRunning ? "running" : "done") : "pending";
                        const stateLabel = groupHasEvents ? (isRunning ? "în derulare" : "finalizat") : "în așteptare";
                        const titleColor = stateClass === "running" ? "text-[var(--brand)]" : stateClass === "pending" ? "text-[var(--text-muted)]" : "text-[var(--text)]";
                        const stateColor = stateClass === "running" ? "text-[var(--brand)]" : stateClass === "done" ? "text-[var(--success)]" : "text-[var(--text-muted)]";
                        return (
                          <div key={group.key} className="border-b border-[var(--border-subtle)] last:border-0">
                            <button
                              type="button"
                              className="flex items-center gap-[10px] px-[14px] py-[10px] bg-transparent border-none cursor-pointer w-full text-left transition-colors duration-75 hover:bg-black/[0.025]"
                              onClick={() => setExpandedFlow((c) => ({ ...c, [group.key]: !c[group.key] }))}
                            >
                              <span className={cn("text-[12.5px] font-semibold flex-1", titleColor)}>{group.label}</span>
                              <span className={cn("text-[11.5px]", stateColor)}>{stateLabel}</span>
                              <span className="text-[11.5px] text-[var(--text-muted)] font-mono">{group.events.length} pași</span>
                            </button>
                            {isOpen && (
                              <div className="bg-[#FAFAFA] border-t border-[var(--border-subtle)]">
                                {group.events.length === 0 ? (
                                  <div className="px-[14px] py-[10px] text-[12px] text-[var(--text-muted)] italic">Nu există pași în acest grup.</div>
                                ) : (
                                  group.events.map((event, idx) => (
                                    <div key={`${group.key}-${event.timestamp}-${idx}`} className="grid grid-cols-[75px_130px_1fr] gap-2 px-[14px] py-[5px] border-b border-[var(--border-subtle)] last:border-0 items-baseline">
                                      <span className="font-mono text-[11px] text-[var(--text-muted)]">{formatTime(event.timestamp)}</span>
                                      <span className="text-[11.5px] font-semibold text-[var(--text-2)]">{PHASE_LABELS_RO[event.phase] ?? event.phase}</span>
                                      <span className="text-[12px] text-[var(--text)] leading-[1.45]">{event.message}</span>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Result card */}
                {result && (
                  <div className={cn(
                    "rounded-[4px] border overflow-hidden bg-white",
                    RESULT_CARD[result.status]?.card ?? "border-border"
                  )}>
                    <div className="flex items-center gap-[10px] px-[14px] py-3">
                      <div className={cn("w-2 h-2 rounded-full flex-shrink-0", RESULT_CARD[result.status]?.dot ?? "bg-[var(--text-muted)]")} />
                      <span className="text-[13px] font-semibold text-[var(--text)]">{STATUS_LABELS[result.status] ?? result.status}</span>
                      <div className="flex items-center gap-3 ml-2">
                        <span className="text-[12px] font-semibold text-[var(--success)]">+{result.createdTasks} noi</span>
                        <span className="text-[12px] font-semibold text-[var(--brand)]">~{result.updatedTasks} actualizate</span>
                        <span className="text-[12px] font-semibold text-[var(--text-muted)]">−{result.skippedTasks} omise</span>
                      </div>
                      {result.runId && (
                        <Button
                          variant="ghost"
                          size="sm"
                          style={{ marginLeft: "auto" }}
                          onClick={() => onOpenImport(result.runId)}
                        >
                          Detalii →
                        </Button>
                      )}
                    </div>
                    {result.errors.length > 0 && (
                      <div className="border-t border-border px-[14px] py-[10px] flex flex-col gap-[6px]">
                        {result.errors.map((item, idx) => (
                          <div key={`${item.code}-${idx}`} className="flex items-baseline gap-2">
                            <span className="font-mono text-[11px] text-[var(--danger)] bg-[var(--danger-bg)] px-[6px] py-px rounded-[3px] flex-shrink-0">{item.code}</span>
                            <span className="text-[12px] text-[var(--text-2)] leading-[1.45]">{item.message}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── Section B: Importuri recente ── */}
        <div className="flex flex-col gap-[10px]">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[14px] font-semibold text-[var(--text)] m-0 tracking-[-0.01em]">Importuri recente</h3>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setHistoryRefreshToken((v) => v + 1)}
              disabled={historyLoading}
              title="Reîncarcă"
              className="h-7 w-7"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="23 4 23 10 17 10" />
                <polyline points="1 20 1 14 7 14" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </svg>
            </Button>
          </div>

          {projectRuns.length === 0 ? (
            <div className="text-[13px] text-[var(--text-muted)] py-5 italic">
              {historyLoading ? "Se încarcă…" : "Niciun import efectuat pentru acest proiect."}
            </div>
          ) : (
            <div className="flex flex-col bg-white border border-border rounded-md overflow-hidden shadow-[var(--shadow-1)]">
              {projectRuns.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  className="flex items-center gap-3 px-4 py-[11px] border-b border-[var(--border-subtle)] last:border-0 bg-transparent border-l-0 border-r-0 border-t-0 cursor-pointer text-left w-full transition-colors duration-75 hover:bg-black/[0.025]"
                  onClick={() => onOpenImport(run.id)}
                >
                  <span className={cn("w-[7px] h-[7px] rounded-full flex-shrink-0", RUN_DOT_CLASSES[run.status] ?? "bg-[var(--text-muted)]")} />
                  <span className="text-[12.5px] text-[var(--text)] flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{formatDate(run.startedAt)}</span>
                  <Badge
                    variant="secondary"
                    className={cn(
                      "inline-flex items-center h-5 px-2 rounded-full text-[11.5px] font-semibold border-0",
                      STATUS_PILL_CLASSES[run.status] ?? ""
                    )}
                  >
                    {STATUS_LABELS[run.status] ?? run.status}
                  </Badge>
                  <span className="flex items-center gap-2 text-[12px] font-semibold font-mono">
                    <span className="text-[var(--success)]">+{run.createdTasks}</span>
                    <span className="text-[var(--text-muted)]">−{run.skippedTasks}</span>
                  </span>
                  <svg className="text-[var(--text-muted)] flex-shrink-0" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
