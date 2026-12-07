/**
 * The `minerva` launcher the app installs on PATH (#1437, #1440): where it
 * goes and what it says per platform, the PATH check, the dialog's detail, and
 * the rewrite the Squirrel update hook does.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cliShimFor, installedShimDetail, isOnPath, refreshCliShim, writeCliShim } from '../../src/main/cli-shim';

const WIN = { platform: 'win32' as const, electronBinary: 'C:\\Users\\ada\\AppData\\Local\\Minerva\\app-4.0.1\\Minerva.exe', homeDir: 'C:\\Users\\ada', env: { LOCALAPPDATA: 'C:\\Users\\ada\\AppData\\Local' } };
const MAC = { platform: 'darwin' as const, electronBinary: "/Applications/Ada's Minerva.app/Contents/MacOS/Minerva", homeDir: '/Users/ada', env: {} };

describe('cliShimFor', () => {
  it('Windows: minerva.cmd under %LOCALAPPDATA%\\Minerva\\bin, CRLF, the exe quoted, CLI mode, arguments passed as typed', () => {
    const s = cliShimFor(WIN);
    expect(s.binDir).toBe('C:\\Users\\ada\\AppData\\Local\\Minerva\\bin');
    expect(s.shimPath).toBe('C:\\Users\\ada\\AppData\\Local\\Minerva\\bin\\minerva.cmd');
    expect(s.mode).toBeUndefined();
    expect(s.text.startsWith('@echo off\r\n')).toBe(true);
    expect(s.text).toContain('"C:\\Users\\ada\\AppData\\Local\\Minerva\\app-4.0.1\\Minerva.exe" --minerva-cli -- %*\r\n');
    expect(s.text).not.toContain('ELECTRON_RUN_AS_NODE');
  });

  it('Windows: a % in the exe path is escaped for cmd; no LOCALAPPDATA falls back under the home folder', () => {
    const s = cliShimFor({ ...WIN, electronBinary: 'C:\\Users\\100%\\Minerva.exe', env: {} });
    expect(s.text).toContain('"C:\\Users\\100%%\\Minerva.exe" --minerva-cli');
    expect(s.binDir).toBe('C:\\Users\\ada\\AppData\\Local\\Minerva\\bin');
  });

  it('POSIX: ~/.local/bin/minerva, an sh exec with the path single-quoted, mode 755', () => {
    const s = cliShimFor(MAC);
    expect(s.shimPath).toBe('/Users/ada/.local/bin/minerva');
    expect(s.mode).toBe(0o755);
    expect(s.text.startsWith('#!/bin/sh\n')).toBe(true);
    expect(s.text).toContain(`exec '/Applications/Ada'\\''s Minerva.app/Contents/MacOS/Minerva' --minerva-cli -- "$@"\n`);
  });
});

describe('isOnPath', () => {
  it('Windows compares case-insensitively, ignoring a trailing separator, on ;', () => {
    expect(isOnPath('C:\\Users\\ada\\AppData\\Local\\Minerva\\bin', 'C:\\Windows;c:\\users\\ada\\appdata\\local\\minerva\\bin\\', 'win32')).toBe(true);
    expect(isOnPath('C:\\Users\\ada\\AppData\\Local\\Minerva\\bin', 'C:\\Windows;C:\\Users\\ada', 'win32')).toBe(false);
  });
  it('POSIX compares exactly, on :', () => {
    expect(isOnPath('/Users/ada/.local/bin', '/usr/bin:/Users/ada/.local/bin/', 'darwin')).toBe(true);
    expect(isOnPath('/Users/ada/.local/bin', '/usr/bin:/Users/Ada/.local/bin', 'darwin')).toBe(false);
    expect(isOnPath('/Users/ada/.local/bin', undefined, 'darwin')).toBe(false);
  });
});

describe('installedShimDetail', () => {
  it('names the shim, says how to reach it per platform, and gives MCP clients the full path', () => {
    const win = installedShimDetail(cliShimFor(WIN), 'win32', false);
    expect(win).toContain('C:\\Users\\ada\\AppData\\Local\\Minerva\\bin\\minerva.cmd');
    expect(win).toContain("[Environment]::SetEnvironmentVariable('Path'");
    expect(win).not.toContain('setx'); // setx truncates a long PATH
    const mac = installedShimDetail(cliShimFor(MAC), 'darwin', false);
    expect(mac).toContain('export PATH="$HOME/.local/bin:$PATH"');
    expect(installedShimDetail(cliShimFor(MAC), 'darwin', true)).toContain('It’s on your PATH');
  });
});

describe('writeCliShim / refreshCliShim (this host)', () => {
  let dir: string;
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  const target = (exe: string) => ({ platform: process.platform, electronBinary: exe, homeDir: dir, env: { LOCALAPPDATA: dir } });

  it('refresh is a no-op with no shim installed, and rewrites one that is to the new binary', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minerva-cli-shim-'));
    expect(refreshCliShim(target('/old/Minerva'))).toBe(false);
    const shim = cliShimFor(target('/old/Minerva'));
    expect(fs.existsSync(shim.shimPath)).toBe(false);
    writeCliShim(shim);
    expect(fs.readFileSync(shim.shimPath, 'utf-8')).toContain('/old/Minerva');
    if (shim.mode !== undefined) expect(fs.statSync(shim.shimPath).mode & 0o777).toBe(0o755);
    expect(refreshCliShim(target('/new/Minerva'))).toBe(true);
    const text = fs.readFileSync(shim.shimPath, 'utf-8');
    expect(text).toContain('/new/Minerva');
    expect(text).not.toContain('/old/Minerva');
  });
});
