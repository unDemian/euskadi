# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository Structure

npm workspace monorepo with a single app:
- **`automation/apps/desktop/`** — Electron 37 + React 19 + TypeScript desktop app (Aiskadi)
- **`automation/`** — workspace root with shared scripts

All work happens inside `automation/apps/desktop/`. Run commands from there or use workspace scripts from `automation/`.

## Commands

All commands can be run from `automation/` (workspace root) or `automation/apps/desktop/` (directly).

```bash
# Development
npm run dev            # Vite dev server + tsup watch + Electron (all concurrently)

# Build
npm run build          # Compile main (tsup) + preload (tsup) + renderer (vite) → dist/

# Packaging
npm run pack:win:installer          # NSIS installer (primary target)
npm run pack:win:installer:signed   # Code-signed NSIS build
npm run pack:win:installer:update   # NSIS with auto-update metadata
npm run pack:win:portable           # Portable build

# Type checking
npm run typecheck

# Linting & formatting (Rust-based, fast)
npm run lint           # oxlint
npm run format         # oxfmt

# Testing
npm run test           # vitest run (one-shot)
npm run test:watch     # vitest (watch mode)
```

## Architecture

### Process Separation

**Main process** (`src/main/`) — Node.js + Electron APIs:
- `index.ts` → startup trace → dynamic import `bootstrap.ts`
- `bootstrap.ts` — initializes services, DB, IPC handlers, BrowserWindow
- Services: `ImportService`, `ExtractionService`, `ProjectBridge` (COM to MS Project via PowerShell), `SettingsService`
- `db/client.ts` — `better-sqlite3` synchronous SQLite at `%APPDATA%\Aiskadi`
- `db/migrations.ts` — schema defined in `INITIAL_MIGRATION_SQL`

**Preload** (`src/preload/index.ts`) — `contextBridge` security boundary:
- Exposes `window.app` API to renderer (typed as `AppBridge`)
- All IPC channels defined in `src/main/ipc/channels.ts`

**Renderer** (`src/renderer/`) — React 19 UI, no direct Node access:
- `App.tsx` — shell (header/ribbon/sidebar/footer), routes to 3 pages
- `ProjectsPage.tsx`, `ProjectDetailPage.tsx`, `ImportDetailPage.tsx`
- Communicates exclusively via `window.app.*` (IPC)

**Shared** (`src/shared/`) — used by both main and renderer:
- `types.ts` — all shared TypeScript types
- `schemas.ts` — Zod 4 validation schemas
- `error-messages.ts` — Romanian (ro-RO) user-facing strings

### IPC Pattern

```
Renderer: window.app.runImport(request)
  → preload: ipcRenderer.invoke('app:runImport', request)
  → main handler: calls ImportService, emits progress events
  → progress: webContents.send('app:runImportProgress', event)
  → return: RunImportResult
```

All handlers wrapped in error-safe wrapper that converts exceptions to user-facing messages. Progress is streamed via `send` (not invoke) during long-running imports.

### Build Tools

- **Renderer**: Vite 7 + Tailwind CSS 4 (`@tailwindcss/vite` plugin) — outputs to `dist/renderer/`
- **Main + Preload**: tsup (esbuild-based, CJS output) — outputs to `dist/main/` and `dist/preload/`
- **Packaging**: electron-builder with `electron-builder.yml` — NSIS for Windows, ASAR bundle with native modules unpacked

### Path Aliases

```typescript
@renderer/   → src/renderer/
@main/       → src/main/
@shared/     → src/shared/
```

Aliases defined in `vite.config.ts` (renderer) and `tsconfig.json` (type resolution).

## Design System

Microsoft Office 2024 / Fluent 2 aesthetic. Key tokens:

- **Brand**: `var(--brand)` = `#0F6CBD`, shadcn primary = `oklch(0.4480 0.1543 250.3)`
- **Hover tint**: `var(--accent)` = `oklch(0.9575 0.0124 250.3)` (light blue)
- **Font**: Segoe UI Variable (Windows native), falls back to system-ui
- **Radius**: 4px
- **Status**: success `#107C10`, warning `#C19C00`, danger `#C42B1C`
- **CSS**: `src/renderer/styles/app.css`
- **shadcn style**: `new-york`, components in `src/renderer/components/ui/`

## Key Conventions

- **Language**: All UI labels in Romanian (ro-RO). Error messages in `src/shared/error-messages.ts`.
- **Frameless window**: Sidebar uses `-webkit-app-region: drag` for dragging.
- **App version**: Defined in `package.json` as `appVersion` field (e.g. `2026.02.26.1`), exposed as `__APP_VERSION__` via Vite define.
- **Tests**: Live in `src/tests/`, use `vitest`, `environment: "node"`. No UI tests.
- **Native modules**: `better-sqlite3` is a native addon — rebuild required when switching Electron versions or Node ABI. IPC handlers detect load failures and prompt the user to rebuild.
