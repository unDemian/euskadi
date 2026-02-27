# Aiskadi

Electron desktop AI automation app for Euskadi workflows. Microsoft Project `.mpp` ingestion via COM automation is one supported feature.

## Stack

- Electron + React + TypeScript
- Node.js + npm workspaces
- SQLite (local `better-sqlite3`)
- Google Document AI + local Tesseract fallback
- Oxlint + oxfmt + tsc

## Quick start

```bash
npm install
npm run dev
```

## Windows Packaging Strategy

Primary target is now **NSIS installer** (not portable single EXE).

Why:
- significantly faster startup after install (no self-extraction on each launch)
- updater-friendly artifacts (`latest.yml` + `.blockmap`)
- per-user install path by default (no admin requirement)

Current NSIS behavior:
- assisted installer (wizard)
- per-machine install by default (`%ProgramFiles%\\Aiskadi`)
- allows installation directory selection
- differential update metadata enabled

## Build Commands

Default Windows package (NSIS, unsigned):

```bash
npm --workspace apps/desktop run pack:win:installer
```

Signed NSIS build:

```bash
npm --workspace apps/desktop run pack:win:installer:signed
```

Update-enabled NSIS build (writes updater metadata):

```bash
AISKADI_UPDATE_URL="https://updates.example.com/aiskadi/win" \
npm --workspace apps/desktop run pack:win:installer:update
```

Beta (or custom) channel:

```bash
AISKADI_UPDATE_URL="https://updates.example.com/aiskadi/win" \
AISKADI_UPDATE_CHANNEL="beta" \
npm --workspace apps/desktop run pack:win:installer:update
```

Portable builds remain available, but are slower to launch:

```bash
npm --workspace apps/desktop run pack:win:portable
npm --workspace apps/desktop run pack:win:portable:exe
```

## Release Output

After installer builds, check `apps/desktop/release/` for:
- `Aiskadi Installer.exe` (installer)
- `Aiskadi Installer.exe.blockmap`
- `latest.yml` (or channel yml when using update channels)

For auto-updates, all three must be published together to the update URL.

## Update Flow (End-to-End)

1. Build and publish initial version (example `0.1.2`):

```bash
AISKADI_UPDATE_URL="https://updates.example.com/aiskadi/win" \
npm --workspace apps/desktop run pack:win:installer:update
```

2. Install `Aiskadi Installer.exe` on Windows.
3. Bump app version in `apps/desktop/package.json`.
4. Build/publish again with the **same** `AISKADI_UPDATE_URL`.
5. Restart installed app and let `electron-updater` check for updates.

Notes:
- Keep the same signing identity across releases.
- Production update endpoints should be HTTPS.
- `pack:win:installer` (without `:update`) is suitable for offline/manual distribution.

## Local Update URL for Parallels (Mac host -> Windows VM)

This is useful for testing updater flow locally before publishing.

### 1) Build updater artifacts with local URL

Pick a local URL reachable from Windows VM. For Parallels Shared Network, host IP is typically `10.211.55.2`.

```bash
AISKADI_UPDATE_URL="http://10.211.55.2:8080" \
npm --workspace apps/desktop run pack:win:installer:update
```

### 2) Serve release folder on macOS

```bash
cd apps/desktop/release
python3 -m http.server 8080 --bind 0.0.0.0
```

Keep this running while testing updates.

### 3) Verify from Windows VM

In Windows PowerShell:

```powershell
Invoke-WebRequest http://10.211.55.2:8080/latest.yml
```

If this fails:
- confirm VM network mode (Shared vs Bridged)
- check macOS firewall allows incoming connections for Python
- for Bridged mode, use your Mac LAN IP instead of `10.211.55.2`

### 4) Install and update test

1. Install current `Aiskadi Installer.exe` from `release/`.
2. Bump version, rebuild with same local `AISKADI_UPDATE_URL`.
3. Replace hosted files in `release/` (`Aiskadi Installer.exe`, `.blockmap`, `latest.yml`).
4. Launch installed app and verify update prompt/download.

## Startup Profiling

Main-process startup timing is written to `profiling.json` next to `main.log`. It now includes:
- app readiness timing (`app.whenReady.start/end`)
- first-window milestones (`main-window.created`, `ready-to-show`, renderer `did-finish-load`)
- backend readiness timing (`backend.init.start`, `database.initialized`, `backend.ready`)
- an always-on startup trace (`startup-trace.log`) that begins at process entry, before any BrowserWindow is created

You can summarize the latest run with:

```bash
npm --workspace apps/desktop run profile:startup:report "<path-to-profiling.json>"
```

On Windows portable/runtime builds, logs are written under `%LOCALAPPDATA%\\Aiskadi` when writable.

## Windows requirements

- Windows 10/11 x64
- Microsoft Project Desktop installed (required for `.mpp` automation workflows)
- Optional: Tesseract OCR binaries (if not using bundled resource)

## Notes

- History DB is local-only in MVP.
- Cloud OCR credential is user-provided service account path.
