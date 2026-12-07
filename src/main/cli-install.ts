/**
 * "Install `minerva` Command in PATH" (#1437, #1440, epic #1145 — Substrate).
 *
 * The packaged app bundles the headless CLI at `<app>/.vite/build/cli.js`
 * (forge.config `copyCliBundle`). This writes a small launcher that runs the
 * app's own binary in CLI mode — `<Minerva> --minerva-cli -- "$@"`
 * (cli-mode.ts) — so `minerva query …` / `minerva mcp …` work with no separate
 * Node and no dev checkout. Where it goes and what it says is `cli-shim.ts`:
 * `~/.local/bin/minerva` on macOS, `%LOCALAPPDATA%\Minerva\bin\minerva.cmd`
 * on Windows.
 *
 * It used to run the binary as plain Node (`ELECTRON_RUN_AS_NODE`), which kept
 * the `RunAsNode` fuse on and let anything run arbitrary JS as Minerva. CLI
 * mode runs only the bundled CLI, so the fuse is off (#2565). A shim written
 * before that still works: main recognises its shape (cli-mode.ts).
 *
 * The bin folder is user-writable (no admin prompt); if it isn't on PATH we say
 * how to add it, and always surface the absolute path for MCP clients (e.g.
 * Claude Desktop) that launch from a bare environment.
 */
import { app, dialog, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cliShimFor, installedShimDetail, isOnPath, writeCliShim } from './cli-shim';

/** Where the bundled CLI is — checked to exist before installing. */
export function bundledCliJs(): string {
  return path.join(app.getAppPath(), '.vite', 'build', 'cli.js');
}

/** Write the launcher and report where it went (with a PATH hint). */
export async function installMinervaCommand(): Promise<void> {
  const cliJs = bundledCliJs();
  if (!fs.existsSync(cliJs)) {
    await dialog.showMessageBox({
      type: 'error',
      message: 'Minerva CLI not found in this build',
      detail: `Expected the bundled CLI at:\n  ${cliJs}\n\nThe “minerva” command is only available in a packaged build of Minerva.`,
    });
    return;
  }
  const shim = cliShimFor({ platform: process.platform, electronBinary: process.execPath, homeDir: os.homedir(), env: process.env });
  try {
    writeCliShim(shim);
  } catch (err) {
    await dialog.showMessageBox({
      type: 'error',
      message: 'Could not install the minerva command',
      detail: `Writing ${shim.shimPath} failed:\n${err instanceof Error ? err.message : String(err)}`,
    });
    return;
  }
  const reveal = process.platform === 'darwin' ? 'Reveal in Finder' : process.platform === 'win32' ? 'Show in Explorer' : 'Show in Folder';
  const { response } = await dialog.showMessageBox({
    type: 'info',
    message: 'minerva command installed',
    detail: installedShimDetail(shim, process.platform, isOnPath(shim.binDir, process.env.PATH, process.platform)),
    buttons: ['OK', reveal],
    defaultId: 0,
    cancelId: 0,
  });
  if (response === 1) shell.showItemInFolder(shim.shimPath);
}
