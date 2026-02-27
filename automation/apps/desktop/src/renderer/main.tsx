import React, { Suspense } from "react";
import { createRoot } from "react-dom/client";
import { GENERIC_USER_ERROR_MESSAGE } from "@shared/error-messages";
import "./styles/app.css";

const App = React.lazy(() => import("./App"));

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reportRendererError(input: {
  source: string;
  context?: string;
  error: unknown;
  details?: unknown;
}): void {
  try {
    window.app.reportRendererError({
      source: input.source,
      context: input.context,
      message: toErrorMessage(input.error),
      stack: input.error instanceof Error ? input.error.stack : undefined,
      details: input.details
    });
  } catch {
    // Never throw from renderer error reporting.
  }
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  public override state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    reportRendererError({
      source: "renderer.error-boundary",
      context: "root-render",
      error,
      details: {
        componentStack: errorInfo.componentStack
      }
    });
  }

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex items-center justify-center w-full h-full bg-[var(--bg)]" role="alert" aria-live="assertive">
          <div className="flex flex-col items-center gap-3">
            <span className="text-[12px] text-[var(--text-2)]">{GENERIC_USER_ERROR_MESSAGE}</span>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const globalWindow = window as Window & { __aiskadiErrorHooksRegistered?: boolean };
if (!globalWindow.__aiskadiErrorHooksRegistered) {
  globalWindow.__aiskadiErrorHooksRegistered = true;

  window.addEventListener("error", (event) => {
    reportRendererError({
      source: "renderer.window-error",
      context: `${event.filename || "unknown-file"}:${event.lineno}:${event.colno}`,
      error: event.error ?? event.message
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    reportRendererError({
      source: "renderer.unhandled-rejection",
      context: "window.unhandledrejection",
      error: event.reason
    });
  });
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <Suspense
        fallback={(
          <div className="flex items-center justify-center w-full h-full bg-[var(--bg)]" role="status" aria-live="polite">
            <div className="flex flex-col items-center gap-3">
              <div
                className="w-4 h-4 border-2 border-border border-t-[var(--brand)] rounded-full animate-spin"
                aria-hidden="true"
              />
              <span className="text-[12px] text-[var(--text-2)]">Se inițializează aplicația…</span>
            </div>
          </div>
        )}
      >
        <App />
      </Suspense>
    </RootErrorBoundary>
  </React.StrictMode>
);

window.requestAnimationFrame(() => {
  window.requestAnimationFrame(() => {
    try {
      window.app.markRendererFirstFrame({
        nowMs: Number(performance.now().toFixed(3)),
        timeOriginMs: Number(performance.timeOrigin.toFixed(3))
      });
    } catch (error) {
      reportRendererError({
        source: "renderer.first-frame-marker",
        context: "markRendererFirstFrame",
        error
      });
    }
  });
});
