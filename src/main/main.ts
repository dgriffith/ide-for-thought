import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Channels } from '../shared/channels';
import { broadcast } from './ipc/broadcast';
import { registerIpcHandlers } from './ipc';
import { resolveDisplayName } from './project-config';
import { buildMenu, rebuildMenu, clearMenuEditorState } from './menu';
import { createWindow, openProjectInWindow, setMenuRebuilder, setMenuStateCleaner, windowsForProject } from './window-manager';
import { appIconPath } from './app-icon';
import { loadSession } from './session';
import { registerBuiltinExecutors } from './compute/executors';
import { registerBuiltinExporters } from './publish';
import { installCsp, installGlobalWebContentsGuards, installPermissions, rendererCsp } from './security';
import { installAppProtocol, registerAppScheme } from './app-protocol';
import { installPluginProtocol } from './plugin-protocol';
import { setCorePluginViewsDir } from './plugins/frame-files';
import { APP_ORIGIN } from './app-protocol-paths';
import { devServerOrigin, rendererRoot } from './renderer-entry';
import { registerLegacyStorageMigration } from './legacy-storage-migration';
import { flushAllProjects } from './project-context';
import { shutdownAllKernels } from './compute/python-kernel';
import { shutdownAllMcpClients } from './mcp-client';
import { connectAllEnabledServers } from './mcp-servers/registry';
import { sweepStaleRpcSockets } from './compute/rpc-server';
import { stopClipperServer } from './clipper/lifecycle';
import { disposeSharedEmbedder } from './embeddings/shared-embedder';
import { registerSkillsAtStartup } from './skills/register';
import { activePluginsDir, enablePlugins } from './plugins/registry';
import { startPluginsWatcher } from './plugins-apply';
import { startCorePlugins } from './core-plugins';
import { installPluginIngestors } from './plugin-ingestors';
import { installPluginExporters } from './plugin-exporters';
import { installPluginInspections } from './plugin-inspections';
import { initAutoUpdate, setUpdateStateListener } from './auto-update';
import { installE2EHooks } from './e2e-hooks';
import { logger } from '../shared/logger';
import { cliModeArgs, runCliMode } from './cli-mode';
import { handleSecondInstance } from './single-instance';
import { handleSquirrelEvent, squirrelEvent } from './squirrel-events';
import { refreshInstalledCliShim } from './cli-shim';

// `minerva` CLI (#2565): the shim runs this binary with `--minerva-cli`. In
// that mode the app never starts — the bundled CLI runs and exits — so it is
// decided before anything else here. See cli-mode.ts.
const cliArgs = cliModeArgs(process.argv, process.env);
// The Windows installer and updater launch the app to run their hooks (#2181):
// shortcuts made or removed, then quit, with no window, lock or userData.
// See squirrel-events.ts.
const squirrel = cliArgs ? null : squirrelEvent(process.argv, process.platform);
if (cliArgs) runCliMode(cliArgs);
else if (squirrel) {
  // An update puts the exe in a new app-<version> folder: a `minerva` launcher
  // installed on PATH follows it (#1440), before the shortcuts are redone.
  if (squirrel === 'updated') refreshInstalledCliShim();
  handleSquirrelEvent(squirrel, { exePath: process.execPath, quit: () => app.quit() });
}
else startApp();

function startApp(): void {
  app.setName('Minerva');

  // One Minerva per profile (#2982): a second launch hands its argv to this
  // one and quits. After setName (the name decides the userData path the lock
  // lives in) and before anything touches userData. Packaged builds only — see
  // single-instance.ts.
  if (app.isPackaged && !app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  // Electron emits this only once the app is ready.
  app.on('second-instance', (_event, argv, cwd) => {
    handleSecondInstance(argv, cwd, {
      windows: () => BrowserWindow.getAllWindows(),
      focused: () => BrowserWindow.getFocusedWindow(),
      windowsForProject,
      createWindow: () => createWindow(),
      openProject: (win, rootPath) => {
        win.webContents.once('did-finish-load', async () => {
          await openProjectInWindow(win, rootPath);
          broadcast(win, Channels.PROJECT_OPENED, { rootPath, name: resolveDisplayName(rootPath) });
        });
      },
    });
  });

  // e2e test seams (#998) — no-op unless MINERVA_E2E=1 (set by the Playwright job).
  installE2EHooks();

  // Boot-trace: stderr-tagged so the e2e smoke test (#394) can recover them
  // from the captured main-process stream when launch hangs on CI (#518).
  // In normal runs these are a few lines and harmless; on a hang they tell
  // us which step never returned — and the elapsed-ms makes them a cheap
  // startup profile (which phase owns the time).
  const BOOT_T0 = Date.now();
  function boot(label: string): void {
    logger('entrypoint').error(`boot +${Date.now() - BOOT_T0}ms: ${label}`);
  }

  boot('main module loaded');

  // Every webContents and session Electron creates from here on starts
  // deny-by-default (#2559) — registered before any window can exist.
  installGlobalWebContentsGuards();

  // The renderer's `app://` scheme must be declared privileged before the app
  // is ready (#2564).
  registerAppScheme();

  void app.whenReady().then(async () => {
    boot('app ready');
    // Sweep RPC sockets an earlier process left behind without cleaning up
    // (#1933) — a hard kill or crash bypasses every in-process close() path.
    // Synchronous and cheap (one tmpdir listing); fine to do inline at startup.
    sweepStaleRpcSockets();
    // Break the menu.ts <-> window-manager.ts import cycle (#986): window-manager
    // triggers menu rebuilds through this injected callback rather than importing
    // `rebuildMenu` directly. Registered before any window is created so the
    // focus/project-change rebuild triggers are wired from the first window.
    setMenuRebuilder(rebuildMenu);
    setMenuStateCleaner(clearMenuEditorState);
    // macOS dev dock icon (#805). A packaged .app gets its icon from the bundle
    // (packagerConfig.icon); an unpackaged `electron-forge start` shows the stock
    // Electron icon unless we set the dock icon here.
    if (process.platform === 'darwin' && !app.isPackaged) {
      app.dock?.setIcon(appIconPath());
    }
    installCsp();
    installPermissions();
    // Serve the renderer bundle at app://minerva/ (#2564). Under `pnpm dev`
    // the window loads the Vite server instead; serving the bundle too is
    // harmless.
    installAppProtocol(rendererRoot(), rendererCsp());
    // Plugin frames (#2824), embeddable by the renderer's origin only.
    const dev = devServerOrigin();
    installPluginProtocol([APP_ORIGIN, ...(dev ? [new URL(dev).origin] : [])]);
    // Built-in plugins' views (#2828): built by `pnpm core-plugins:build` into
    // node_modules/.cache (the Forge Vite plugin deletes `.vite/` under
    // `pnpm dev`), and copied into app.asar's `.vite/` when packaged.
    setCorePluginViewsDir(app.isPackaged
      ? path.join(app.getAppPath(), '.vite', 'core-plugins')
      : path.join(app.getAppPath(), 'node_modules', '.cache', 'minerva', 'core-plugins'));
    registerLegacyStorageMigration();
    boot('csp installed');
    registerIpcHandlers();
    boot('ipc handlers registered');

    // Configured MCP servers (#2031): best-effort, non-interactive connect for
    // every enabled server. Fire-and-forget like `runBackfill` — a slow
    // subprocess spawn or unreachable remote server must never delay first
    // paint. Non-interactive means a server needing OAuth with no valid stored
    // token just lands on 'needs-auth' rather than popping a browser at startup.
    void connectAllEnabledServers().catch((err) => logger('mcp-servers').warn('startup connect failed:', err));
    registerBuiltinExecutors();
    boot('executors registered');
    registerBuiltinExporters();
    boot('exporters registered');

    // In-app auto-update via the hosted update.electronjs.org feed (#662).
    // No-ops in dev (unpackaged); only a signed packaged build polls + applies.
    // Rebuild the menu on state changes so the "Restart to Install Update" item
    // appears once a build is staged (#963).
    setUpdateStateListener(() => rebuildMenu());
    initAutoUpdate();
    boot('auto-update initialized');

    // Load + register skill files (#625). The MENU depends on this — the dynamic
    // Learning/Research/Analysis menus are built from the tool registry — but the
    // WINDOW does not, and used to wait on it anyway (#2223). Started here and
    // awaited below, after the windows exist: the renderer fetches and parses its
    // entry chunk in its own process while main parses ~56 stock skill files,
    // instead of after. Measured at ~50ms of skill parsing that no longer sits in
    // front of `new BrowserWindow`.
    //
    // Nothing regresses on the menu side: a window is only *shown* on its first
    // paint signal (`showWhenReady`), which lands hundreds of ms after the
    // `buildMenu` below — so no window is ever on screen without its full menu.
    // Failure to load a skill is isolated per-file inside the loader; a total
    // failure here shouldn't block startup.
    // Installed plugins (#2633): configuration only — the folder is read on the
    // skill and type catalogs' first loads, never in front of the window.
    enablePlugins({ appVersion: app.getVersion() });
    // Core plugins that are on (#2820), wired up synchronously so a handler a
    // window may call exists before the window does.
    startCorePlugins();
    // Plugins' file types, export formats and code inspections join their
    // registries (#2647, #2648, #2831), read per use.
    installPluginIngestors();
    installPluginExporters();
    installPluginInspections();
    // An outside change to ~/.minerva/plugins/ applies without a restart (#2634).
    startPluginsWatcher(activePluginsDir());
    const skillsRegistered = registerSkillsAtStartup()
      .catch((err) => logger('skills').warn('startup load failed:', err));

    const session = loadSession().filter((s) => {
      try { return fs.statSync(s.rootPath).isDirectory(); } catch { return false; }
    });
    boot(`session loaded (entries=${session.length})`);

    if (session.length > 0) {
      for (const state of session) {
        const win = createWindow({ x: state.x, y: state.y, width: state.width, height: state.height });
        win.webContents.once('did-finish-load', async () => {
          boot(`renderer loaded — opening project ${path.basename(state.rootPath)}`);
          await openProjectInWindow(win, state.rootPath);
          boot(`project indexed ${path.basename(state.rootPath)}`);
          broadcast(win, Channels.PROJECT_OPENED, {
            rootPath: state.rootPath,
            name: resolveDisplayName(state.rootPath),
          });
        });
      }
    } else {
      createWindow();
    }
    boot('window(s) created');

    // Wired before the await below, not after: this is the macOS "clicked the
    // dock icon with no windows open" handler, and the startup path no longer
    // runs to completion synchronously.
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });

    await skillsRegistered;
    boot('skills registered');
    // One call, not one per window: the menu is application-wide
    // (`Menu.setApplicationMenu`), so building it inside the restore loop was
    // rebuilding the same template N times.
    buildMenu();
    boot('menu built');
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  // graph.ttl is a cold snapshot (#348). releaseProject persists per-project
  // when a window closes; this catches Cmd+Q where windows close concurrently
  // and we want the snapshot on disk before the process exits. Re-emits the
  // before-quit event after the flush so Electron's normal teardown still
  // runs.
  let isFlushingForQuit = false;
  app.on('before-quit', (event) => {
    if (isFlushingForQuit) return;
    event.preventDefault();
    isFlushingForQuit = true;
    Promise.allSettled([
      flushAllProjects(),
      shutdownAllKernels(),
      shutdownAllMcpClients(),
      stopClipperServer(),
      disposeSharedEmbedder(),
    ])
      .catch((err) => logger('quit').warn('shutdown failed:', err))
      .finally(() => app.quit());
  });
}
