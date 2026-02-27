import { useState } from "react";
import { cn } from "@renderer/lib/utils";
import { GENERIC_USER_ERROR_MESSAGE } from "@shared/error-messages";
import type { AppDiagnosticsPaths, RendererErrorReport } from "@shared/types";
import { ProjectsPage } from "./pages/ProjectsPage";
import { ProjectDetailPage } from "./pages/ProjectDetailPage";
import { ImportDetailPage } from "./pages/ImportDetailPage";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@renderer/components/ui/tooltip";

type Route =
  | { page: "projects" }
  | { page: "project"; mppPath: string; autoOpenImport?: boolean }
  | { page: "import"; mppPath: string; runId: string };

function reportUiError(context: string, err: unknown, details?: unknown): void {
  const payload: RendererErrorReport = {
    source: "renderer.app",
    context,
    message: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
    details
  };
  window.app.reportRendererError(payload);
}

export default function App() {
  const [route, setRoute] = useState<Route>({ page: "projects" });
  const [diagnosticsPaths, setDiagnosticsPaths] = useState<AppDiagnosticsPaths | null>(null);

  function navigate(r: Route) {
    setRoute(r);
  }

  async function toggleDiagnosticsPaths() {
    if (diagnosticsPaths) {
      setDiagnosticsPaths(null);
      return;
    }
    try {
      const nextPaths = await window.app.getDiagnosticsPaths();
      setDiagnosticsPaths(nextPaths);
    } catch (err) {
      reportUiError("toggleDiagnosticsPaths", err);
      console.error(GENERIC_USER_ERROR_MESSAGE, err);
    }
  }

  function refreshApp() {
    window.location.reload();
  }

  const isProjectsActive = route.page === "projects";
  const hasProjectContext = route.page !== "projects";
  const currentMppPath = route.page === "projects" ? null : route.mppPath;
  const currentProjectName = currentMppPath ? currentMppPath.split(/[/\\]/).pop() ?? currentMppPath : null;

  function openProjectContext() {
    if (route.page === "import") {
      navigate({ page: "project", mppPath: route.mppPath });
    }
  }

  function openQuickImportFromRibbon() {
    if (route.page === "project") {
      navigate({ page: "project", mppPath: route.mppPath, autoOpenImport: true });
      return;
    }
    if (route.page === "import") {
      navigate({ page: "project", mppPath: route.mppPath, autoOpenImport: true });
    }
  }

  const statusLabel =
    route.page === "projects"
      ? "Proiecte"
      : route.page === "project"
        ? "Proiect activ"
        : "Detalii import";

  return (
    <TooltipProvider delayDuration={600}>
      <div className="app-shell flex flex-col w-full h-full overflow-hidden bg-[var(--bg)]">
        <header className="flex flex-col flex-shrink-0">
          <div className="h-8 flex items-center gap-3 px-3 bg-[linear-gradient(180deg,var(--word-navy-light)_0%,var(--word-navy)_100%)] [-webkit-app-region:drag]">
            <div className="flex items-center gap-[8px] min-w-[150px] [-webkit-app-region:no-drag]">
              <div className="w-[20px] h-[20px] rounded-[3px] bg-white/20 border border-white/25 flex items-center justify-center text-white text-[10px] font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
                A
              </div>
              <span className="text-[11.5px] font-semibold text-white/90">Aiskadi</span>
            </div>
            <div className="flex-1 text-center text-[11px] text-white/78 tracking-[0.01em] truncate">
              {currentProjectName ? `${currentProjectName} - Aiskadi` : "Aiskadi - Automation Workspace"}
            </div>
            <div className="flex items-center gap-1 min-w-[190px] justify-end [-webkit-app-region:no-drag]">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="h-6 px-2 rounded-[3px] border border-transparent text-[10px] font-mono text-white/70 transition-colors hover:bg-white/12 hover:text-white/90"
                    onClick={toggleDiagnosticsPaths}
                  >
                    v{__APP_VERSION__}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="end">
                  <p className="text-xs">{diagnosticsPaths ? "Ascunde căi diagnostice" : "Arată căi diagnostice"}</p>
                </TooltipContent>
              </Tooltip>
              <button
                type="button"
                className="h-6 px-2 rounded-[3px] border border-transparent text-[10px] text-white/70 transition-colors hover:bg-white/12 hover:text-white/92"
                onClick={refreshApp}
              >
                Refresh
              </button>
            </div>
          </div>

          <div className="h-9 flex items-center justify-between px-2 bg-[var(--word-navy)] border-t border-white/10 [-webkit-app-region:no-drag]">
            <nav className="flex items-stretch h-full">
              <button
                type="button"
                className="chrome-tab chrome-tab-file"
                onClick={toggleDiagnosticsPaths}
              >
                Fișier
              </button>
              <button
                type="button"
                className={cn("chrome-tab", isProjectsActive && "chrome-tab-active")}
                onClick={() => navigate({ page: "projects" })}
              >
                Acasă
              </button>
              <button
                type="button"
                className={cn("chrome-tab", !isProjectsActive && "chrome-tab-active", !hasProjectContext && "opacity-45 cursor-not-allowed")}
                disabled={!hasProjectContext}
                onClick={openProjectContext}
              >
                Proiect
              </button>
              <span className="chrome-tab opacity-70 cursor-default">Vizualizare</span>
            </nav>
            <div className="h-7 min-w-[220px] max-w-[340px] px-3 rounded-[14px] border border-white/25 bg-white/12 flex items-center text-[11px] text-white/78 truncate">
              Spune-mi ce vrei sa faci
            </div>
          </div>

          <div className="word-ribbon px-2 py-[6px] flex items-center gap-3 border-b border-[var(--border-subtle)] [-webkit-app-region:no-drag]">
            <div className="word-ribbon-group">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="word-ribbon-command"
                  onClick={() => navigate({ page: "projects" })}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="18" height="14" rx="2" />
                    <line x1="8" y1="21" x2="16" y2="21" />
                    <line x1="12" y1="17" x2="12" y2="21" />
                  </svg>
                  Proiecte
                </button>
                <button
                  type="button"
                  className={cn("word-ribbon-command", !hasProjectContext && "opacity-45 cursor-not-allowed")}
                  disabled={!hasProjectContext}
                  onClick={openQuickImportFromRibbon}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  Import rapid
                </button>
              </div>
              <span className="word-ribbon-group-label">Automatizare</span>
            </div>

            <div className="word-ribbon-group">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className={cn("word-ribbon-command", diagnosticsPaths && "word-ribbon-command-active")}
                  onClick={toggleDiagnosticsPaths}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0A1.65 1.65 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                  Diagnoza
                </button>
                <button
                  type="button"
                  className="word-ribbon-command"
                  onClick={refreshApp}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="23 4 23 10 17 10" />
                    <polyline points="1 20 1 14 7 14" />
                    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                  </svg>
                  Reincarca
                </button>
              </div>
              <span className="word-ribbon-group-label">Aplicatie</span>
            </div>
          </div>
        </header>

        <div className="flex flex-1 overflow-hidden">
          <nav className="office-pane w-[196px] flex-shrink-0 border-r border-border flex flex-col overflow-hidden">
            <div className="h-[34px] flex items-center px-[14px] bg-[var(--surface-alt)] border-b border-[var(--border-subtle)] flex-shrink-0">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">Navigare</span>
            </div>
            <div className="p-[6px_8px] flex flex-col gap-px">
              <button
                type="button"
                className={cn(
                  "flex items-center gap-2 w-full py-[7px] px-[10px] rounded-[4px] text-[13px] border-none cursor-pointer transition-[background,color] duration-100 leading-[1.35] text-left",
                  isProjectsActive
                    ? "bg-[var(--brand-tint)] text-[var(--brand)] font-semibold shadow-[inset_3px_0_0_var(--brand)]"
                    : "bg-transparent text-[var(--text-2)] font-normal hover:bg-black/[0.04] hover:text-[var(--text)]"
                )}
                onClick={() => navigate({ page: "projects" })}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={isProjectsActive ? "opacity-100 stroke-[var(--brand)]" : "opacity-70"}>
                  <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                  <line x1="8" y1="21" x2="16" y2="21" />
                  <line x1="12" y1="17" x2="12" y2="21" />
                </svg>
                Proiecte
              </button>
              {hasProjectContext && (
                <button
                  type="button"
                  className={cn(
                    "flex items-center gap-2 w-full py-[7px] px-[10px] rounded-[4px] text-[13px] border-none cursor-pointer transition-[background,color] duration-100 leading-[1.35] text-left",
                    !isProjectsActive
                      ? "bg-[var(--brand-tint)] text-[var(--brand)] font-semibold shadow-[inset_3px_0_0_var(--brand)]"
                      : "bg-transparent text-[var(--text-2)] font-normal hover:bg-black/[0.04] hover:text-[var(--text)]"
                  )}
                  onClick={openProjectContext}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={!isProjectsActive ? "opacity-100 stroke-[var(--brand)]" : "opacity-70"}>
                    <path d="M3 6h18v12H3z" />
                    <path d="M8 10h8M8 14h5" />
                  </svg>
                  Proiect curent
                </button>
              )}
            </div>

            {diagnosticsPaths && (
              <div className="mt-auto py-[10px] px-[10px] pb-[12px] border-t border-[var(--border-subtle)] overflow-y-auto">
                <div className="mt-[10px] p-[10px] bg-[var(--surface-alt)] border border-border rounded-[4px] flex flex-col gap-[6px]">
                  <div className="text-[11px] font-semibold text-[var(--text-2)] uppercase tracking-[0.05em] mb-[2px]">Cai complete</div>
                  {[
                    { label: "Log principal", value: diagnosticsPaths.mainLogPath },
                    { label: "Erori JSON", value: diagnosticsPaths.errorsJsonPath },
                    { label: "Trasa startup", value: diagnosticsPaths.startupTracePath },
                    { label: "Log audit", value: diagnosticsPaths.auditLogPath },
                    { label: "Baza SQLite", value: diagnosticsPaths.sqlitePath },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex flex-col gap-px">
                      <span className="text-[10.5px] text-[var(--text-muted)] font-medium">{label}</span>
                      <code className="font-mono text-[10px] text-[var(--text-2)] break-all select-text">{value}</code>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </nav>

          <main className="flex-1 flex flex-col overflow-hidden bg-[var(--bg)]">
            {route.page === "projects" && (
              <ProjectsPage
                onOpenProject={(mppPath, autoOpenImport) => navigate({ page: "project", mppPath, autoOpenImport })}
              />
            )}
            {route.page === "project" && (
              <ProjectDetailPage
                mppPath={route.mppPath}
                autoOpenImport={route.autoOpenImport}
                onBack={() => navigate({ page: "projects" })}
                onOpenImport={(runId) => navigate({ page: "import", mppPath: route.mppPath, runId })}
              />
            )}
            {route.page === "import" && (
              <ImportDetailPage
                mppPath={route.mppPath}
                runId={route.runId}
                onBack={() => navigate({ page: "project", mppPath: route.mppPath })}
              />
            )}
          </main>
        </div>

        <footer className="office-statusbar h-[22px] px-[12px] flex items-center justify-between gap-2 flex-shrink-0 border-t border-black/15">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10.5px] font-semibold text-white/75">Aiskadi</span>
            <span className="text-[10.5px] text-white/35">|</span>
            <span className="text-[10.5px] text-white/56 truncate">{statusLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10.5px] text-white/50">{currentProjectName ?? "Niciun proiect selectat"}</span>
            <span className="text-[10.5px] text-white/38">100%</span>
          </div>
        </footer>
      </div>
    </TooltipProvider>
  );
}
