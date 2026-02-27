# Windows Startup Performance Analysis

**Total time: process start → first frame: ~2,867ms (~2.9s)**

## Breakdown by phase

| Phase | Time | % | Root cause |
|---|---|---|---|
| **Renderer load** | **1,666ms** | **58%** | Single monolithic JS bundle, no code splitting |
| First frame render | 347ms | 12% | React initialization after DOM ready |
| Entry → Logger init | 300ms | 10% | PowerShell parent-process probe runs synchronously |
| Pre-entry (process start) | 212ms | 7% | Portable EXE extracts to `%TEMP%` every launch; Defender scans it |
| Window creation | 152ms | 5% | Normal Electron BrowserWindow overhead |
| app.whenReady | 132ms | 5% | Normal Electron init |

---

## #1 — Renderer bundle (1,666ms) ← fix this first

The renderer is a **single 200KB monolithic JS bundle** — no code splitting, no lazy imports, no V8 bytecode cache. On every cold launch, Chromium must fully parse and JIT-compile it from scratch.

**Fixes:**
- Enable Vite code splitting (`manualChunks` in `vite.config.ts`) to split React, vendor libs, and app code
- Add V8 bytecode cache via `session.defaultSession.setCodeCachePath()` in `bootstrap.ts`
- Audit renderer `main.tsx` for synchronous heavy work on load (data fetching, heavy hooks, etc.)
- Use `show: false` window + `ready-to-show` event to avoid blank flicker while loading

---

## #2 — PowerShell probe (300ms blocked in early startup)

`startup-trace.log` shows `entry.parent-process.probe-failed` — the app fires a `powershell.exe` child process synchronously at entry to probe the parent PID, and it **fails every time**. This blocks the main thread for ~300ms before logging even initializes.

```
entry.start         08.138Z
logger.initialized  08.439Z   ← 301ms gap, PowerShell is why
```

**Fix:** Move `probePortableExtractionTiming` / parent-process probe to a `setImmediate` or `setTimeout(0)` after bootstrap completes. It's diagnostic data — it doesn't need to block startup.

---

## #3 — No V8 bytecode cache

Every launch pays full JS parse + compile cost. Electron exposes `session.defaultSession.setCodeCachePath()` for renderer cache, and the main process can use the `v8-compile-cache` npm package.

**Fix in `bootstrap.ts`:**
```ts
session.defaultSession.setCodeCachePath(
  path.join(app.getPath('userData'), 'v8-cache')
);
```

---

## Prioritized fixes

1. **Vite code splitting + V8 code cache** → targets the 1,666ms renderer bottleneck (biggest win)
2. **Make PowerShell probe non-blocking** → recovers ~300ms from early bootstrap
3. **Show splash/loading state** → perceived performance improvement while fixes land
