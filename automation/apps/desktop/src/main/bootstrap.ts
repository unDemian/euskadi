import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { app, BrowserWindow, Menu, session } from "electron";
import { GENERIC_STARTUP_ERROR_MESSAGE } from "@shared/error-messages";
import { registerIpcHandlers, type BackendServices } from "@main/ipc/handlers";
import { getErrorsJsonPath, getMainLogPath, logger, recordFailure } from "@main/utils/logger";
import { StartupProfiler } from "@main/utils/startup-profiler";
import { getStartupTracePath, traceStartup } from "@main/utils/startup-trace";
import { emitBootstrapComplete } from "@main/utils/startup-events";
import { SettingsService } from "@main/services/settings-service";
import { ExtractionService } from "@main/services/extractors";
import { ImportService } from "@main/services/import-service";
import { PowerShellJsonRpcClient } from "@main/com/powershell-client";
import { ProjectBridge } from "@main/com/project-bridge";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function buildStartupFailureHelp(): string {
  const logPath = getMainLogPath();
  const errorsPath = getErrorsJsonPath();
  const startupTracePath = getStartupTracePath();

  return [
    GENERIC_STARTUP_ERROR_MESSAGE,
    "",
    `Log pornire: ${logPath}`,
    `Erori structurate: ${errorsPath}`,
    `Trasă startup: ${startupTracePath}`
  ].join("\n");
}

async function showStartupFailureWindow(error: unknown): Promise<void> {
  traceStartup("bootstrap.show-startup-failure-window", {
    message: error instanceof Error ? error.message : String(error)
  });
  const title = "Aiskadi AI Automation nu a putut porni";
  const details = buildStartupFailureHelp();
  const paths = getAppPaths();
  const windowIcon = existsSync(paths.appIconPath) ? paths.appIconPath : undefined;

  const window = new BrowserWindow({
    width: 900,
    height: 640,
    minWidth: 760,
    minHeight: 520,
    title,
    icon: windowIcon,
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  if (process.platform !== "darwin") {
    window.removeMenu();
  }

  const html = `
    <!doctype html>
    <html lang="ro">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>${escapeHtml(title)}</title>
        <style>
          body { margin: 0; padding: 24px; font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f6f8fa; color: #1f2328; }
          .panel { max-width: 860px; margin: 0 auto; background: #ffffff; border: 1px solid #d0d7de; border-radius: 10px; padding: 20px; box-shadow: 0 1px 2px rgba(31,35,40,0.08); }
          h1 { margin: 0 0 12px; font-size: 20px; }
          p { margin: 0 0 12px; }
          pre { margin: 0; white-space: pre-wrap; word-break: break-word; padding: 12px; background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 8px; }
        </style>
      </head>
      <body>
        <main class="panel">
          <h1>${escapeHtml(title)}</h1>
          <p>Pornirea nu s-a finalizat. Urmează pașii de mai jos și relansează aplicația.</p>
          <pre>${escapeHtml(details)}</pre>
        </main>
      </body>
    </html>
  `;

  await window.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(html)}`);
}

function getAppPaths() {
  const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
  const distRoot = path.resolve(__dirname, "..");
  const bridgeScriptPath = isDev
    ? path.resolve(process.cwd(), "scripts", "powershell", "project-bridge.ps1")
    : path.join(process.resourcesPath, "powershell", "project-bridge.ps1");
  const appIconPath = path.resolve(distRoot, "..", "resources", "icon.png");

  return {
    isDev,
    rendererIndex: path.join(distRoot, "renderer", "index.html"),
    preloadPath: path.join(distRoot, "preload", "index.cjs"),
    bridgeScriptPath,
    appIconPath
  };
}

type AppPaths = ReturnType<typeof getAppPaths>;

function readAppDisplayVersion(): string {
  const fallbackVersion = app.getVersion();
  const packageJsonPath = path.resolve(__dirname, "..", "..", "package.json");

  try {
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as { appVersion?: unknown };
    if (typeof packageJson.appVersion === "string" && packageJson.appVersion.trim().length > 0) {
      return packageJson.appVersion.trim();
    }
  } catch {
    // Keep runtime resilient and fallback to Electron package version.
  }

  return fallbackVersion;
}

const APP_DISPLAY_VERSION = readAppDisplayVersion();

async function loadDatabaseModule(): Promise<typeof import("@main/db/client")> {
  traceStartup("bootstrap.database-module.load.start");
  try {
    const module = await import("@main/db/client");
    traceStartup("bootstrap.database-module.load.end");
    return module;
  } catch (error) {
    traceStartup("bootstrap.database-module.load.failed", error);
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("better-sqlite3")) {
      throw new Error(`Runtime dependency resolution failed for better-sqlite3: ${message}`);
    }
    throw error;
  }
}

function shouldCheckForUpdates(isDev: boolean): { enabled: boolean; reason?: string; updateConfigPath?: string } {
  if (isDev) {
    return { enabled: false, reason: "development runtime" };
  }

  const isPortableRuntime = Boolean(
    process.env.PORTABLE_EXECUTABLE_DIR ||
    process.env.PORTABLE_EXECUTABLE_FILE ||
    process.env.PORTABLE_EXECUTABLE_APP_FILENAME
  );
  if (isPortableRuntime) {
    return { enabled: false, reason: "portable runtime" };
  }

  const updateConfigPath = path.join(process.resourcesPath, "app-update.yml");
  if (!existsSync(updateConfigPath)) {
    return { enabled: false, reason: "missing app-update.yml", updateConfigPath };
  }

  return { enabled: true, updateConfigPath };
}

function createStartupProfiler(): StartupProfiler {
  const profilingPath = path.join(path.dirname(getMainLogPath()), "profiling.json");
  return new StartupProfiler(profilingPath, APP_DISPLAY_VERSION);
}

function configureRendererCodeCache(profiler: StartupProfiler): void {
  const codeCachePath = path.join(app.getPath("userData"), "v8-code-cache");
  profiler.mark("renderer.code-cache.configure.start", { codeCachePath });
  traceStartup("bootstrap.renderer.code-cache.configure.start", { codeCachePath });

  try {
    const maybeSession = session.defaultSession as Electron.Session & {
      setCodeCachePath?: (cachePath: string) => void;
    };

    if (typeof maybeSession.setCodeCachePath !== "function") {
      profiler.mark("renderer.code-cache.configure.unsupported");
      traceStartup("bootstrap.renderer.code-cache.configure.unsupported");
      logger.warn("Renderer code cache path API is unavailable in this Electron runtime");
      return;
    }

    maybeSession.setCodeCachePath(codeCachePath);
    profiler.mark("renderer.code-cache.configure.end", { codeCachePath });
    traceStartup("bootstrap.renderer.code-cache.configure.end", { codeCachePath });
    logger.info("Renderer V8 code cache configured", { codeCachePath });
  } catch (error) {
    profiler.mark("renderer.code-cache.configure.failed", error);
    traceStartup("bootstrap.renderer.code-cache.configure.failed", error);
    logger.warn("Failed to configure renderer V8 code cache path", error);
  }
}

function createMainWindow(paths: AppPaths, profiler: StartupProfiler): BrowserWindow {
  traceStartup("bootstrap.main-window.create.start", {
    isDev: paths.isDev
  });
  profiler.mark("main-window.create.start");
  const windowIcon = existsSync(paths.appIconPath) ? paths.appIconPath : undefined;

  const window = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    title: "Aiskadi AI Automation",
    icon: windowIcon,
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: {
      preload: paths.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  profiler.mark("main-window.created");
  logger.info("Main window created");
  traceStartup("bootstrap.main-window.created");
  if (process.platform !== "darwin") {
    window.removeMenu();
  }

  window.on("unresponsive", () => {
    logger.warn("Main window became unresponsive");
    recordFailure({
      level: "warn",
      source: "browser-window",
      message: "Main window became unresponsive"
    });
  });

  window.on("closed", () => {
    logger.info("Main window closed");
  });

  window.once("ready-to-show", () => {
    profiler.mark("main-window.ready-to-show");
    traceStartup("bootstrap.main-window.ready-to-show");
    if (!window.isDestroyed()) {
      window.show();
    }
  });

  window.once("show", () => {
    profiler.mark("main-window.show");
    traceStartup("bootstrap.main-window.show");
  });

  window.webContents.once("dom-ready", () => {
    profiler.mark("renderer.dom-ready");
    traceStartup("bootstrap.renderer.dom-ready");
  });

  window.webContents.once("did-finish-load", () => {
    profiler.mark("renderer.did-finish-load");
    traceStartup("bootstrap.renderer.did-finish-load");
  });

  window.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    const details = { errorCode, errorDescription, validatedURL, isMainFrame };
    logger.error("Renderer did-fail-load", details);
    recordFailure({
      source: "renderer",
      message: "Renderer did-fail-load",
      details
    });
  });

  window.webContents.on("render-process-gone", (_event, details) => {
    logger.error("Renderer process gone", details);
    recordFailure({
      source: "renderer",
      message: "Renderer process gone",
      details
    });
  });

  profiler.mark("main-window.load.start", { isDev: paths.isDev });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  const loadPromise = paths.isDev && devServerUrl
    ? (async () => {
        logger.info("Loading renderer URL", devServerUrl);
        traceStartup("bootstrap.main-window.load-url.start", {
          url: devServerUrl
        });
        await window.loadURL(devServerUrl);
        traceStartup("bootstrap.main-window.load-url.end");
        window.webContents.openDevTools({ mode: "detach" });
      })()
    : (async () => {
        logger.info("Loading renderer file", paths.rendererIndex);
        traceStartup("bootstrap.main-window.load-file.start", {
          rendererIndex: paths.rendererIndex
        });
        await window.loadFile(paths.rendererIndex);
        traceStartup("bootstrap.main-window.load-file.end");
      })();

  void loadPromise
    .then(() => {
      profiler.mark("main-window.load.end");
      profiler.mark("main-window.loaded");
      logger.info("Main window loaded");
      traceStartup("bootstrap.main-window.loaded");
    })
    .catch((error) => {
      logger.error("Failed to load main window", error);
      recordFailure({
        source: "renderer",
        message: "Failed to load main window",
        details: error
      });
    });

  return window;
}

async function initializeBackend(paths: AppPaths, profiler: StartupProfiler): Promise<BackendServices> {
  traceStartup("bootstrap.backend.init.start");
  profiler.mark("backend.init.start");

  const { AppDatabase } = await loadDatabaseModule();
  profiler.mark("runtime.dependencies.ok");
  profiler.mark("database.module.loaded");
  logger.info("Runtime dependencies OK");

  const userData = app.getPath("userData");
  const dbPath = path.join(userData, "history.db");
  logger.info("Initializing database", { dbPath });

  const db = new AppDatabase(dbPath);
  traceStartup("bootstrap.database.init.start", { dbPath });
  await db.init();
  traceStartup("bootstrap.database.init.end", { dbPath });
  profiler.mark("database.initialized", { dbPath });
  logger.info("Database initialized");

  const settingsService = new SettingsService(db);
  const extractionService = new ExtractionService();
  const rpcClient = new PowerShellJsonRpcClient(paths.bridgeScriptPath);
  rpcClient.on("stderr", (message) => {
    logger.warn(message);
    traceStartup("bootstrap.powershell.stderr", { message });
    recordFailure({
      level: "warn",
      source: "powershell-bridge",
      message: "Bridge stderr",
      details: { message }
    });
  });
  rpcClient.on("exit", (details) => {
    logger.error("PowerShell bridge process exited", details);
    traceStartup("bootstrap.powershell.exit", details);
    recordFailure({
      source: "powershell-bridge",
      message: "Bridge process exited",
      details
    });
  });

  const projectBridge = new ProjectBridge(rpcClient);
  const importService = new ImportService(db, settingsService, extractionService, projectBridge);
  profiler.mark("services.initialized");
  traceStartup("bootstrap.backend.init.end");

  return {
    importService,
    db,
    settingsService
  };
}

async function startAutoUpdateCheck(paths: AppPaths): Promise<void> {
  const updateCheck = shouldCheckForUpdates(paths.isDev);
  if (!updateCheck.enabled) {
    logger.info("Skipping auto-update check", {
      reason: updateCheck.reason,
      updateConfigPath: updateCheck.updateConfigPath
    });
    traceStartup("bootstrap.update-check.skipped", {
      reason: updateCheck.reason,
      updateConfigPath: updateCheck.updateConfigPath
    });
    return;
  }

  try {
    const { autoUpdater } = await import("electron-updater");
    autoUpdater.logger = logger;
    traceStartup("bootstrap.update-check.start");
    autoUpdater.checkForUpdatesAndNotify().catch((error) => {
      logger.warn("Auto-update check failed", error);
      traceStartup("bootstrap.update-check.failed", error);
    });
  } catch (error) {
    logger.warn("Failed to initialize auto-updater module", error);
    traceStartup("bootstrap.update-check.init-failed", error);
  }
}

const startupProfiler = createStartupProfiler();
logger.info("Startup profiling file:", startupProfiler.getFilePath());
traceStartup("bootstrap.module.loaded", {
  mainLogPath: getMainLogPath(),
  errorsJsonPath: getErrorsJsonPath(),
  startupTracePath: getStartupTracePath(),
  profilingPath: startupProfiler.getFilePath()
});
startupProfiler.mark("process.entry", {
  cwd: process.cwd(),
  execPath: process.execPath,
  processUptimeMs: Number((process.uptime() * 1000).toFixed(3)),
  mainLogPath: getMainLogPath(),
  errorsJsonPath: getErrorsJsonPath(),
  profilingPath: startupProfiler.getFilePath()
});

async function bootstrap(profiler: StartupProfiler): Promise<void> {
  traceStartup("bootstrap.start");
  profiler.mark("bootstrap.start", {
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    node: process.versions.node,
    appVersion: APP_DISPLAY_VERSION
  });
  logger.info("Bootstrap start", {
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    node: process.versions.node,
    appVersion: APP_DISPLAY_VERSION
  });
  logger.info("Diagnostics outputs", {
    mainLogPath: getMainLogPath(),
    errorsJsonPath: getErrorsJsonPath(),
    startupTracePath: getStartupTracePath()
  });
  const paths = getAppPaths();
  const bridgeScriptExists = existsSync(paths.bridgeScriptPath);
  const appIconExists = existsSync(paths.appIconPath);
  profiler.mark("paths.resolved", {
    isDev: paths.isDev,
    bridgeScriptPath: paths.bridgeScriptPath,
    bridgeScriptExists,
    appIconPath: paths.appIconPath,
    appIconExists
  });
  logger.info("Resolved startup paths", {
    isDev: paths.isDev,
    bridgeScriptPath: paths.bridgeScriptPath,
    bridgeScriptExists,
    appIconPath: paths.appIconPath,
    appIconExists
  });
  traceStartup("bootstrap.paths.resolved", {
    isDev: paths.isDev,
    bridgeScriptPath: paths.bridgeScriptPath,
    bridgeScriptExists,
    appIconPath: paths.appIconPath,
    appIconExists
  });
  app.once("will-finish-launching", () => {
    traceStartup("bootstrap.app.will-finish-launching");
  });
  app.once("ready", () => {
    traceStartup("bootstrap.app.ready-event");
  });
  profiler.mark("app.whenReady.start");
  traceStartup("bootstrap.app.when-ready.start");
  await app.whenReady();
  traceStartup("bootstrap.app.when-ready.end");
  profiler.mark("app.whenReady.end");
  configureRendererCodeCache(profiler);
  if (process.platform !== "darwin") {
    Menu.setApplicationMenu(null);
  }
  profiler.mark("app.ready");
  logger.info("App ready");
  traceStartup("bootstrap.app.ready");

  let mainWindow: BrowserWindow | null = null;
  let backendServicesPromise: Promise<BackendServices> | null = null;

  const ensureBackendServices = (): Promise<BackendServices> => {
    if (!backendServicesPromise) {
      profiler.mark("backend.wait.start");
      traceStartup("bootstrap.backend.wait.start");
      backendServicesPromise = initializeBackend(paths, profiler)
        .then((services) => {
          profiler.mark("backend.ready");
          traceStartup("bootstrap.backend.ready");
          return services;
        })
        .catch((error) => {
          backendServicesPromise = null;
          throw error;
        });
    }
    return backendServicesPromise;
  };

  registerIpcHandlers({
    getWindow: () => mainWindow,
    getServices: ensureBackendServices,
    onRendererFirstFrame: (details) => {
      profiler.mark("renderer.first-frame", details);
      traceStartup("bootstrap.renderer.first-frame", details);
    }
  });
  profiler.mark("ipc.handlers.registered");
  traceStartup("bootstrap.ipc.handlers.registered");

  const openMainWindow = (): BrowserWindow => {
    const window = createMainWindow(paths, profiler);
    mainWindow = window;
    window.on("closed", () => {
      if (mainWindow === window) {
        mainWindow = null;
      }
    });
    return window;
  };

  openMainWindow();

  app.on("activate", async () => {
    traceStartup("bootstrap.app.activate");
    if (BrowserWindow.getAllWindows().length === 0) {
      openMainWindow();
    }
  });

  app.on("window-all-closed", () => {
    traceStartup("bootstrap.app.window-all-closed", {
      platform: process.platform
    });
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("child-process-gone", (_event, details) => {
    logger.error("Child process gone", details);
    traceStartup("bootstrap.app.child-process-gone", details);
    recordFailure({
      source: "electron-child-process",
      message: "Child process gone",
      details
    });
  });

  profiler.mark("update-check.scheduled");
  traceStartup("bootstrap.update-check.scheduled");
  void startAutoUpdateCheck(paths);
}

process.on("uncaughtExceptionMonitor", (error, origin) => {
  traceStartup("bootstrap.process.uncaughtExceptionMonitor", { origin, error });
  startupProfiler.mark("process.uncaughtExceptionMonitor", {
    origin,
    message: error.message
  });
  startupProfiler.complete("failed", error);
  logger.error("uncaughtExceptionMonitor", { origin, error });
  recordFailure({
    level: "fatal",
    source: "process",
    message: "uncaughtExceptionMonitor",
    details: { origin, error }
  });
});

process.on("unhandledRejection", (reason) => {
  traceStartup("bootstrap.process.unhandledRejection", { reason });
  startupProfiler.mark("process.unhandledRejection", {
    message: reason instanceof Error ? reason.message : String(reason)
  });
  startupProfiler.complete("failed", reason);
  logger.error("unhandledRejection", reason);
  recordFailure({
    level: "fatal",
    source: "process",
    message: "unhandledRejection",
    details: reason
  });
});

bootstrap(startupProfiler)
  .then(() => {
    traceStartup("bootstrap.complete.success");
    startupProfiler.complete("success");
    emitBootstrapComplete();
    traceStartup("bootstrap.complete.event-emitted", { status: "success" });
  })
  .catch((error) => {
    traceStartup("bootstrap.complete.failed", error);
    startupProfiler.mark("bootstrap.failed", {
      message: error instanceof Error ? error.message : String(error)
    });
    startupProfiler.complete("failed", error);
    emitBootstrapComplete();
    traceStartup("bootstrap.complete.event-emitted", { status: "failed" });
    logger.error("Failed to bootstrap app", error);
    recordFailure({
      level: "fatal",
      source: "bootstrap",
      message: "Failed to bootstrap app",
      details: error
    });
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.destroy();
      }
    }
    app.whenReady()
      .then(() => showStartupFailureWindow(error))
      .catch((readyError) => {
        traceStartup("bootstrap.show-failure-window.failed", readyError);
        app.quit();
      });
  });
