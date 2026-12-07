/**
 * The `minerva` launcher the app installs on PATH (#1437, #1440) — written
 * here, Electron-free, so the installer, the Squirrel update hook and the
 * packaged e2e spec all produce and run the same file.
 *
 * - **POSIX** (macOS; Linux too, though the `.deb` / `.rpm` already put
 *   `minerva` on PATH): `~/.local/bin/minerva`, an `sh` shim —
 *   `exec '<binary>' --minerva-cli -- "$@"`.
 * - **Windows**: `%LOCALAPPDATA%\Minerva\bin\minerva.cmd` —
 *   `"<binary>" --minerva-cli -- %*`. Squirrel installs every version in its
 *   own `app-<version>` folder under `%LOCALAPPDATA%\Minerva`, so the binary's
 *   path changes on each update: the `--squirrel-updated` hook calls
 *   `refreshInstalledCliShim` (main.ts) and a shim that is there follows the
 *   app. The bin folder sits under that install root, so uninstalling removes
 *   it too. `%*` hands the arguments on as typed, which is what a `.cmd` on
 *   PATH can do (#2980); a caller's own quoting is the caller's.
 *
 * Neither shim runs the binary as Node: CLI mode (#2565) runs only the
 * bundled CLI, which is what let the RunAsNode fuse go off.
 *
 * **Not proven in CI:** a `.cmd` whose stdout is a real console. Electron on
 * Windows is a GUI-subsystem exe, so output to a terminal the user is looking
 * at may not appear, while a pipe (MCP clients, `| jq`, the e2e spec) always
 * works. The Windows smoke test decides whether the shim needs a console
 * bridge (#1440).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLI_MODE_FLAG } from './cli-mode';
import { logger } from '../shared/logger';

export interface CliShimTarget {
  platform: NodeJS.Platform;
  /** The app's own executable, `process.execPath` in the running app. */
  electronBinary: string;
  homeDir: string;
  env: NodeJS.ProcessEnv;
}

export interface CliShim {
  binDir: string;
  shimPath: string;
  text: string;
  /** POSIX file mode; undefined on Windows, where the extension makes it runnable. */
  mode: number | undefined;
}

/** Single-quote a path for /bin/sh, escaping embedded single quotes. */
function shQuote(p: string): string {
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

/** The shim this platform installs for `electronBinary`: where, and what it says. */
export function cliShimFor(t: CliShimTarget): CliShim {
  if (t.platform === 'win32') {
    const local = t.env.LOCALAPPDATA && t.env.LOCALAPPDATA.trim() !== ''
      ? t.env.LOCALAPPDATA
      : path.win32.join(t.homeDir, 'AppData', 'Local');
    const binDir = path.win32.join(local, 'Minerva', 'bin');
    // `%` is the one character cmd expands inside a .cmd; a path can't hold `"`.
    const exe = t.electronBinary.replace(/%/g, '%%');
    const text = [
      '@echo off',
      'rem Minerva CLI launcher, installed by Minerva (#1440). An update rewrites it;',
      'rem if you move the app, re-run "Install \'minerva\' Command in PATH..." from the Help menu.',
      `"${exe}" ${CLI_MODE_FLAG} -- %*`,
      '',
    ].join('\r\n');
    return { binDir, shimPath: path.win32.join(binDir, 'minerva.cmd'), text, mode: undefined };
  }
  const binDir = path.posix.join(t.homeDir, '.local', 'bin');
  const text =
    '#!/bin/sh\n' +
    '# Minerva CLI launcher — installed by Minerva.app (#1437). Re-run\n' +
    '# “Install ‘minerva’ Command in PATH…” from the Help menu if you\n' +
    '# move or reinstall the app.\n' +
    `exec ${shQuote(t.electronBinary)} ${CLI_MODE_FLAG} -- "$@"\n`;
  return { binDir, shimPath: path.posix.join(binDir, 'minerva'), text, mode: 0o755 };
}

/** Write the shim, creating its folder; on POSIX the exec bit is set even if the file pre-existed. */
export function writeCliShim(shim: CliShim): void {
  fs.mkdirSync(shim.binDir, { recursive: true });
  fs.writeFileSync(shim.shimPath, shim.text, shim.mode === undefined ? {} : { mode: shim.mode });
  if (shim.mode !== undefined) fs.chmodSync(shim.shimPath, shim.mode);
}

/** Whether `binDir` is on PATH — case-insensitively, trailing separator ignored, on Windows. */
export function isOnPath(binDir: string, pathEnv: string | undefined, platform: NodeJS.Platform): boolean {
  const win = platform === 'win32';
  const norm = (p: string) => {
    const trimmed = p.replace(win ? /[\\/]+$/ : /\/+$/, '');
    return win ? trimmed.toLowerCase() : trimmed;
  };
  return (pathEnv ?? '').split(win ? ';' : ':').some((e) => e !== '' && norm(e) === norm(binDir));
}

/** The installer dialog's detail: where the shim went, how to reach it, and its full path for MCP clients. */
export function installedShimDetail(shim: CliShim, platform: NodeJS.Platform, onPath: boolean): string {
  const how = onPath
    ? 'It’s on your PATH — open a new terminal and run:\n  minerva --help'
    : platform === 'win32'
      ? `Add ${shim.binDir} to your PATH to run it as “minerva”. In PowerShell:\n` +
        `  [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ';${shim.binDir}', 'User')\n\n` +
        'Then open a new terminal and run “minerva --help”.'
      : `Add ${shim.binDir} to your PATH to run it as “minerva”. In ~/.zshrc (or ~/.bashrc):\n  export PATH="$HOME/.local/bin:$PATH"\n\nThen open a new terminal and run “minerva --help”.`;
  return (
    `Installed the “minerva” command at:\n  ${shim.shimPath}\n\n${how}` +
    `\n\nFor MCP clients that don’t use your shell PATH (e.g. Claude Desktop), point them at the full path:\n  ${shim.shimPath}`
  );
}

/**
 * Rewrite a shim that is already installed so it points at this binary; false
 * when none is. For the `--squirrel-updated` hook: the new version's exe
 * lives in a new `app-<version>` folder, and the shim must follow it.
 */
export function refreshCliShim(t: CliShimTarget): boolean {
  const shim = cliShimFor(t);
  if (!fs.existsSync(shim.shimPath)) return false;
  writeCliShim(shim);
  return true;
}

/** `refreshCliShim` for the running app, logged rather than thrown: an installer hook must not fail over a launcher. */
export function refreshInstalledCliShim(): void {
  try {
    const target = { platform: process.platform, electronBinary: process.execPath, homeDir: os.homedir(), env: process.env };
    if (refreshCliShim(target)) logger('entrypoint').info('minerva launcher updated for', process.execPath);
  } catch (err) {
    logger('entrypoint').warn('could not update the minerva launcher', err);
  }
}
