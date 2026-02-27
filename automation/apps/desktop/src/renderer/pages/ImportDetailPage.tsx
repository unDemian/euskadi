import { useEffect, useMemo, useState } from "react";
import { cn } from "@renderer/lib/utils";
import type { HistoryRunDetails, RunProgressEvent } from "@shared/types";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
import { Card } from "@renderer/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";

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

const STATUS_LABELS: Record<string, string> = {
  completed: "finalizat",
  failed: "eșuat",
  partial: "parțial",
  needs_user_input: "necesită confirmare"
};

const ACTION_LABELS: Record<string, string> = {
  create: "Nou",
  update: "Actualizat",
  skip: "Omis",
  error: "Eroare"
};

const ACTION_PILL_CLASSES: Record<string, string> = {
  create: "bg-[var(--success-bg)] text-[var(--success)]",
  update: "bg-[var(--info-bg)] text-[var(--brand)]",
  skip: "bg-[var(--surface-alt)] text-[var(--text-muted)]",
  error: "bg-[var(--danger-bg)] text-[var(--danger)]",
};

const STATUS_BADGE_CLASSES: Record<string, string> = {
  completed: "bg-[var(--success-bg)] text-[var(--success)] border border-[rgba(16,124,16,0.20)]",
  failed: "bg-[var(--danger-bg)] text-[var(--danger)] border border-[rgba(196,43,28,0.20)]",
  partial: "bg-[var(--warning-bg)] text-[var(--warning)] border border-[rgba(193,156,0,0.20)]",
  needs_user_input: "bg-[var(--info-bg)] text-[var(--brand)] border border-[var(--brand-tint-2)]",
};

const STAT_CARD_CONFIG: Record<string, { topBar: string; valueColor: string }> = {
  created: { topBar: "before:bg-[var(--success)]", valueColor: "text-[var(--success)]" },
  updated: { topBar: "before:bg-[var(--brand)]", valueColor: "text-[var(--brand)]" },
  skipped: { topBar: "before:bg-[var(--text-muted)]", valueColor: "text-[var(--text-muted)]" },
  error: { topBar: "before:bg-[var(--danger)]", valueColor: "text-[var(--danger)]" },
};

function mppBasename(path: string): string {
  return path.split(/[/\\]/).pop() ?? path;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("ro-RO", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

interface Props {
  mppPath: string;
  runId: string;
  onBack: () => void;
}

export function ImportDetailPage({ mppPath, runId, onBack }: Props) {
  const projectName = mppBasename(mppPath);
  const [details, setDetails] = useState<HistoryRunDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [logExpanded, setLogExpanded] = useState<Record<FlowGroupKey, boolean>>({
    pregatire: false,
    executie: false
  });

  useEffect(() => {
    void loadDetails();
  }, [runId]);

  async function loadDetails() {
    setLoading(true);
    setError(null);
    try {
      const data = await window.app.getRunDetails(runId);
      setDetails(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  const updatedCount = useMemo(() => {
    if (!details) return 0;
    return details.writeOperations.filter((op) => op.action === "update").length;
  }, [details]);

  const createdCount = useMemo(() => {
    if (!details) return 0;
    return details.writeOperations.filter((op) => op.action === "create").length;
  }, [details]);

  const skippedCount = useMemo(() => {
    if (!details) return 0;
    return details.writeOperations.filter((op) => op.action === "skip").length;
  }, [details]);

  const errorCount = useMemo(() => {
    if (!details) return 0;
    return details.writeOperations.filter((op) => op.action === "error").length;
  }, [details]);

  const pageHeaderCls = "flex items-start justify-between gap-4 py-[14px] px-6 pb-3 bg-white border-b border-border shadow-[0_1px_3px_rgba(0,0,0,0.05)] flex-shrink-0 relative z-[1] before:content-[''] before:absolute before:left-0 before:top-0 before:bottom-0 before:w-[3px] before:bg-[var(--brand)]";
  const breadcrumbLinkCls = "text-[12px] text-[var(--brand)] bg-transparent border-none cursor-pointer p-0 transition-opacity hover:opacity-80 hover:underline";
  const breadcrumbSepCls = "text-[12px] text-[var(--text-muted)]";

  if (loading) {
    return (
      <div className="flex flex-col h-full overflow-hidden">
        <div className={pageHeaderCls}>
          <div className="flex flex-col gap-[2px] min-w-0">
            <nav className="flex items-center gap-1 mb-[2px]">
              <button type="button" className={breadcrumbLinkCls} onClick={onBack}>Proiecte</button>
              <span className={breadcrumbSepCls}>/</span>
              <button type="button" className={breadcrumbLinkCls} onClick={onBack}>{projectName}</button>
              <span className={breadcrumbSepCls}>/</span>
            </nav>
            <h1 className="text-[18px] font-semibold text-[var(--text)] leading-[1.2] m-0 tracking-[-0.01em]">Import</h1>
          </div>
        </div>
        <div className="flex items-center justify-center gap-[10px] py-12 px-6 text-[var(--text-muted)] text-[13px]">
          <div className="w-4 h-4 border-2 border-border border-t-[var(--brand)] rounded-full animate-spin" />
          <span>Se încarcă detaliile…</span>
        </div>
      </div>
    );
  }

  if (error || !details) {
    return (
      <div className="flex flex-col h-full overflow-hidden">
        <div className={pageHeaderCls}>
          <div className="flex flex-col gap-[2px] min-w-0">
            <nav className="flex items-center gap-1 mb-[2px]">
              <button type="button" className={breadcrumbLinkCls} onClick={onBack}>{projectName}</button>
              <span className={breadcrumbSepCls}>/</span>
            </nav>
            <h1 className="text-[18px] font-semibold text-[var(--text)] leading-[1.2] m-0 tracking-[-0.01em]">Import</h1>
          </div>
        </div>
        <div className="page-body flex-1 overflow-y-auto p-5 px-6 flex flex-col gap-5">
          <Alert variant="destructive">
            <AlertDescription>{error ?? "Nu s-au putut încărca detaliile."}</AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  const { run, writeOperations } = details;
  const sourceFiles = details.files;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Page header */}
      <div className={pageHeaderCls}>
        <div className="flex flex-col gap-[2px] min-w-0">
          <nav className="flex items-center gap-1 mb-[2px]">
            <button type="button" className={breadcrumbLinkCls} onClick={onBack}>Proiecte</button>
            <span className={breadcrumbSepCls}>/</span>
            <button type="button" className={breadcrumbLinkCls} onClick={onBack}>{projectName}</button>
            <span className={breadcrumbSepCls}>/</span>
          </nav>
          <h1 className="text-[18px] font-semibold text-[var(--text)] leading-[1.2] m-0 tracking-[-0.01em]">Import {formatDate(run.startedAt)}</h1>
          {sourceFiles.length > 0 && (
            <p className="text-[12.5px] text-[var(--text-2)] m-0 leading-[1.4]">
              {sourceFiles.map((f) => mppBasename(f.path)).join(", ")}
            </p>
          )}
        </div>
        <div className={cn(
          "inline-flex items-center h-[28px] px-3 rounded-[4px] text-[12.5px] font-semibold flex-shrink-0 self-center",
          STATUS_BADGE_CLASSES[run.status] ?? "bg-[var(--surface-alt)] text-[var(--text-2)] border border-border"
        )}>
          {STATUS_LABELS[run.status] ?? run.status}
        </div>
      </div>

      <div className="page-body flex-1 overflow-y-auto p-5 px-6 flex flex-col gap-5">

        {/* Stat cards */}
        <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(120px,1fr))]">
          {[
            { key: "created", value: `+${createdCount}`, label: "Sarcini noi" },
            { key: "updated", value: `~${updatedCount}`, label: "Actualizate" },
            { key: "skipped", value: `−${skippedCount}`, label: "Omise" },
            ...(errorCount > 0 ? [{ key: "error", value: String(errorCount), label: "Erori" }] : []),
          ].map(({ key, value, label }) => {
            const cfg = STAT_CARD_CONFIG[key];
            return (
              <div
                key={key}
                className={cn(
                  "bg-white border border-border rounded-md p-[16px_18px] flex flex-col gap-1 shadow-[var(--shadow-2)] relative overflow-hidden",
                  "before:content-[''] before:absolute before:top-0 before:left-0 before:right-0 before:h-[3px]",
                  cfg?.topBar
                )}
              >
                <span className={cn("text-[28px] font-bold leading-none tracking-[-0.02em]", cfg?.valueColor)}>{value}</span>
                <span className="text-[12px] text-[var(--text-2)] font-medium">{label}</span>
              </div>
            );
          })}
        </div>

        {/* Flux analiză */}
        <div className="flex flex-col gap-[10px]">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[14px] font-semibold text-[var(--text)] m-0 tracking-[-0.01em]">Flux analiză</h3>
          </div>
          <div className="bg-white border border-border rounded-md overflow-hidden shadow-[var(--shadow-1)]">
            <div className="overflow-y-auto">
              {FLOW_GROUPS.map((group) => {
                const isOpen = logExpanded[group.key];
                return (
                  <div key={group.key} className="border-b border-[var(--border-subtle)] last:border-0">
                    <button
                      type="button"
                      className="flex items-center gap-[10px] px-[14px] py-[10px] bg-transparent border-none cursor-pointer w-full text-left transition-colors duration-75 hover:bg-black/[0.025]"
                      onClick={() => setLogExpanded((c) => ({ ...c, [group.key]: !c[group.key] }))}
                    >
                      <span className="text-[12.5px] font-semibold text-[var(--text)] flex-1">{group.label}</span>
                      <span className="text-[11.5px] text-[var(--text-muted)]">{isOpen ? "▲ ascunde" : "▼ arată"}</span>
                    </button>
                    {isOpen && (
                      <div className="bg-[#FAFAFA] border-t border-[var(--border-subtle)]">
                        <div className="px-[14px] py-[10px] text-[12px] text-[var(--text-muted)] italic">Jurnalul de progres nu este disponibil în istoricul salvat.</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Operațiuni scriere */}
        {writeOperations.length > 0 && (
          <div className="flex flex-col gap-[10px]">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[14px] font-semibold text-[var(--text)] m-0 tracking-[-0.01em]">Operațiuni scriere</h3>
              <span className="text-[12px] text-[var(--text-muted)] font-mono">{writeOperations.length} operațiuni</span>
            </div>
            <Card className="overflow-hidden shadow-sm">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead className="w-[110px] font-semibold text-[11.5px] uppercase tracking-widest text-muted-foreground">Acțiune</TableHead>
                    <TableHead className="font-semibold text-[11.5px] uppercase tracking-widest text-muted-foreground">ID candidat</TableHead>
                    <TableHead className="font-semibold text-[11.5px] uppercase tracking-widest text-muted-foreground">Mesaj</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {writeOperations.map((op, idx) => (
                    <TableRow key={`${op.candidateId}-${idx}`}>
                      <TableCell>
                        <span className={cn(
                          "inline-flex items-center h-5 px-2 rounded-full text-[11px] font-semibold whitespace-nowrap",
                          ACTION_PILL_CLASSES[op.action] ?? "bg-[var(--surface-alt)] text-[var(--text-muted)]"
                        )}>
                          {ACTION_LABELS[op.action] ?? op.action}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-[11.5px] text-[var(--text-2)]">{op.candidateId}</TableCell>
                      <TableCell className="text-[var(--text)] leading-[1.45]">{op.result ?? op.error ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </div>
        )}

        {/* Error summary */}
        {run.errorSummary && (
          <div>
            <Alert variant="destructive">
              <AlertDescription>{run.errorSummary}</AlertDescription>
            </Alert>
          </div>
        )}

      </div>
    </div>
  );
}
