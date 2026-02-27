import { useEffect, useState } from "react";
import { cn } from "@renderer/lib/utils";
import { GENERIC_USER_ERROR_MESSAGE } from "@shared/error-messages";
import { HISTORY_RUN_LIMIT_DEFAULT } from "@shared/schemas";
import type { HistoryRun, HistoryRunDetails } from "@shared/types";

const RUN_DOT_CLASSES: Record<string, string> = {
  completed: "bg-[var(--success)]",
  failed: "bg-[var(--danger)]",
  partial: "bg-[var(--warning)]",
  needs_user_input: "bg-[var(--brand)]",
};

interface Props {
  refreshToken: number;
}

export function HistoryPanel({ refreshToken }: Props) {
  const [runs, setRuns] = useState<HistoryRun[]>([]);
  const [selected, setSelected] = useState<HistoryRunDetails | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);

  async function loadRuns() {
    setLoading(true);
    try {
      const data = await window.app.getHistoryRuns({ limit: HISTORY_RUN_LIMIT_DEFAULT });
      setRuns(data);
      setPanelError(null);
    } catch (error) {
      window.app.reportRendererError({
        source: "renderer.history-panel",
        context: "loadRuns",
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined
      });
      setPanelError(GENERIC_USER_ERROR_MESSAGE);
    } finally {
      setLoading(false);
    }
  }

  async function openRun(runId: string) {
    if (selectedId === runId) {
      setSelected(null);
      setSelectedId(null);
      return;
    }
    setSelectedId(runId);
    try {
      const details = await window.app.getRunDetails(runId);
      setSelected(details);
      setPanelError(null);
    } catch (error) {
      window.app.reportRendererError({
        source: "renderer.history-panel",
        context: "openRun",
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
        details: { runId }
      });
      setPanelError(GENERIC_USER_ERROR_MESSAGE);
      setSelected(null);
      setSelectedId(null);
    }
  }

  useEffect(() => {
    void loadRuns();
  }, [refreshToken]);

  function formatTime(iso: string) {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function basename(path: string) {
    return path.split(/[/\\]/).pop() || path;
  }

  function translateStatus(status: string) {
    const map: Record<string, string> = {
      completed: "finalizat",
      failed: "eșuat",
      partial: "parțial",
      needs_user_input: "necesită confirmare"
    };
    return map[status] ?? status.replace(/_/g, " ");
  }

  const statusColor = (status: string) => {
    if (status === "completed") return "var(--success)";
    if (status === "failed") return "var(--danger)";
    return "var(--warning)";
  };

  return (
    <aside className="flex flex-col overflow-hidden bg-[var(--surface)] border-l border-border">
      <div className="flex items-center justify-between px-4 py-[10px] border-b border-border bg-[var(--surface-alt)]">
        <h2 className="text-[13px] font-semibold text-[var(--text)] m-0">Istoric rulări</h2>
        <button
          type="button"
          className="flex items-center justify-center w-7 h-7 bg-transparent border border-transparent rounded-[4px] text-[var(--text-muted)] cursor-pointer transition-[background,color] duration-100 hover:bg-black/[0.05] hover:text-[var(--text)] disabled:opacity-40 disabled:cursor-not-allowed"
          onClick={loadRuns}
          disabled={loading}
          title="Refresh"
        >
          {loading ? "…" : "↻"}
        </button>
      </div>

      {panelError && (
        <p className="px-4 py-2 text-[12px] text-[var(--danger)]">{panelError}</p>
      )}

      <div className="flex-1 overflow-y-auto flex flex-col">
        {runs.map((run) => (
          <button
            key={run.id}
            type="button"
            className={cn(
              "flex items-center gap-3 px-4 py-[10px] border-b border-[var(--border-subtle)] last:border-0 bg-transparent border-l-0 border-r-0 border-t-0 cursor-pointer text-left w-full transition-colors duration-75",
              selectedId === run.id
                ? "bg-[var(--brand-tint)]"
                : "hover:bg-black/[0.025]"
            )}
            onClick={() => openRun(run.id)}
          >
            <span className={cn("w-[7px] h-[7px] rounded-full flex-shrink-0", RUN_DOT_CLASSES[run.status] ?? "bg-[var(--text-muted)]")} />
            <span className="flex flex-col flex-1 min-w-0 gap-px">
              <span className="text-[12px] text-[var(--text)] whitespace-nowrap overflow-hidden text-ellipsis">{formatTime(run.startedAt)}</span>
              <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap overflow-hidden text-ellipsis font-mono">{basename(run.mppPath)}</span>
            </span>
            <span className="flex flex-col items-end gap-px text-[11px] font-semibold font-mono">
              <span className="text-[var(--success)]">+{run.createdTasks}</span>
              <span className="text-[var(--text-muted)]">−{run.skippedTasks}</span>
            </span>
          </button>
        ))}
      </div>

      {selected && (
        <div className="border-t border-border bg-[var(--surface-alt)] px-4 py-3 flex flex-col gap-2">
          <p className="text-[11.5px] font-semibold text-[var(--text-2)] uppercase tracking-[0.05em] m-0">Detalii rulare</p>
          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <span className="text-[11.5px] text-[var(--text-muted)]">Fișier</span>
            <span className="text-[11.5px] text-[var(--text)] font-mono truncate">{basename(selected.run.mppPath)}</span>

            <span className="text-[11.5px] text-[var(--text-muted)]">Stare</span>
            <span className="text-[11.5px] font-semibold" style={{ color: statusColor(selected.run.status) }}>
              {translateStatus(selected.run.status)}
            </span>

            <span className="text-[11.5px] text-[var(--text-muted)]">Surse</span>
            <span className="text-[11.5px] text-[var(--text)]">{selected.files.length} fișier{selected.files.length !== 1 ? "e" : ""}</span>

            <span className="text-[11.5px] text-[var(--text-muted)]">Scrieri</span>
            <span className="text-[11.5px] text-[var(--text)]">{selected.writeOperations.length} operațiune{selected.writeOperations.length !== 1 ? "i" : ""}</span>

            {selected.run.cloudOcrEnabled && (
              <>
                <span className="text-[11.5px] text-[var(--text-muted)]">OCR</span>
                <span className="text-[11.5px] text-[var(--brand)] font-semibold">Cloud</span>
              </>
            )}

            {selected.run.errorSummary && (
              <>
                <span className="text-[11.5px] text-[var(--text-muted)]">Eroare</span>
                <span className="text-[11.5px] text-[var(--danger)]">{selected.run.errorSummary}</span>
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
