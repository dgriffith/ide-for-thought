/**
 * Linux bubblewrap sandbox — real OS enforcement (#2186).
 *
 * Runs the actual `bwrap` with the kernel's arguments against a real python3
 * and asserts the boundary holds, as sandbox-integration.test.ts does for
 * Seatbelt. Skips off Linux or where bwrap / python3 are absent; under CI on
 * Linux the gate hard-asserts, because a boundary test that quietly vanished
 * would look like a pass. No real network is contacted: inside the namespace
 * `connect` fails before any packet, and loopback probes hit closed ports.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildBwrapArgs, BWRAP, BWRAP_PROBE_ARGS, resolveRealPath } from '../../../src/main/compute/sandbox';

const PY = process.env.MINERVA_PYTHON ?? 'python3';

function bwrapWorks(): boolean {
  return spawnSync(BWRAP, BWRAP_PROBE_ARGS, { stdio: 'ignore', timeout: 5_000 }).status === 0;
}

function canRun(): boolean {
  if (process.platform !== 'linux') return false;
  try {
    execFileSync(PY, ['--version'], { stdio: 'ignore' });
  } catch {
    return false;
  }
  return bwrapWorks();
}

/** Run `python -c snippet` under `args`; return {code, out}. */
function runSandboxed(args: string[], snippet: string): { code: number; out: string } {
  try {
    const out = execFileSync(BWRAP, [...args, PY, '-c', snippet], { encoding: 'utf-8', timeout: 20_000 });
    return { code: 0, out: out.trim() };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? 1, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

const skip = canRun() ? describe : describe.skip;

describe('sandbox-linux-integration environment gate (#2186)', () => {
  it('on Linux CI, bwrap and python3 are there so the boundary tests below ran', () => {
    if (process.platform !== 'linux' || !process.env.CI) {
      expect.soft(true).toBe(true); // elsewhere the suite may skip
      return;
    }
    expect(bwrapWorks(), 'bwrap must run on the Linux CI runner (ci.yml installs bubblewrap)').toBe(true);
    expect(canRun()).toBe(true);
  });
});

skip('kernel bubblewrap sandbox — OS enforcement (#2186)', () => {
  let projectRoot: string;
  let tempHome: string;
  let netOff: string[];
  let netOn: string[];

  beforeAll(() => {
    projectRoot = resolveRealPath(fs.mkdtempSync(path.join(os.tmpdir(), 'minerva-bwrap-project-')));
    tempHome = resolveRealPath(fs.mkdtempSync(path.join(os.tmpdir(), 'minerva-bwrap-home-')));
    fs.mkdirSync(path.join(tempHome, '.ssh'));
    fs.writeFileSync(path.join(tempHome, '.ssh', 'id_test'), 'SECRET');
    fs.writeFileSync(path.join(tempHome, '.netrc'), 'machine x login y password z');
    fs.writeFileSync(path.join(tempHome, 'notes.txt'), 'readable');
    const tmpDirs = [...new Set(['/tmp', resolveRealPath(os.tmpdir())])];
    // The temp home is under the temp dir, so it is inside a writable bind — the
    // masks have to win over that, which is what the read assertions check.
    netOff = buildBwrapArgs({ allowNetwork: false, projectRoot, homeDir: tempHome, tmpDirs });
    netOn = buildBwrapArgs({ allowNetwork: true, projectRoot, homeDir: tempHome, tmpDirs });
  });

  afterAll(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
    fs.rmSync(tempHome, { recursive: true, force: true });
  });

  it('a normal interpreter still works: stdlib imports, stdout, the project on disk', () => {
    const r = runSandboxed(netOff, `import json, sqlite3, os; print(json.dumps({'ok': os.path.isdir(${JSON.stringify(projectRoot)})}))`);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toBe('{"ok": true}');
  });

  it('denies IP egress — and loopback, which the network namespace has no interface for', () => {
    const r = runSandboxed(netOff, [
      'import socket',
      'def probe(host, port):',
      '    s = socket.socket(); s.settimeout(3)',
      '    try:',
      '        s.connect((host, port)); return "connected"',
      '    except OSError as e:',
      '        return type(e).__name__',
      '    finally:',
      '        s.close()',
      'print(probe("1.1.1.1", 80), probe("127.0.0.1", 9))',
    ].join('\n'));
    expect(r.code, r.out).toBe(0);
    const [remote, loop] = r.out.split(' ');
    expect(remote).not.toBe('connected');
    expect(loop).not.toBe('connected');
  });

  it('allows the network when the setting says so (the filesystem rules stay)', () => {
    // No packet is sent: a UDP socket "connects" without traffic, proving the stack is there.
    const r = runSandboxed(netOn, 'import socket; s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(("127.0.0.1", 9)); print("stack ok"); s.close()');
    expect(r.code, r.out).toBe(0);
    expect(r.out).toBe('stack ok');
  });

  it('a child process inherits the boundary', () => {
    const r = runSandboxed(netOff, `import subprocess, sys; print(subprocess.run([sys.executable, '-c', 'import socket\ns=socket.socket(); s.settimeout(3)\ntry:\n    s.connect(("1.1.1.1", 80)); print("connected")\nexcept OSError as e:\n    print(type(e).__name__)'], capture_output=True, text=True).stdout.strip())`);
    expect(r.code, r.out).toBe(0);
    expect(r.out).not.toBe('connected');
  });

  it('writes inside the project and temp succeed; elsewhere the root is read-only', () => {
    const r = runSandboxed(netOff, [
      'import os, tempfile',
      `open(os.path.join(${JSON.stringify(projectRoot)}, "out.txt"), "w").write("x")`,
      'open(os.path.join(tempfile.gettempdir(), "minerva-bwrap-probe.txt"), "w").write("x")',
      'try:',
      '    open("/usr/minerva-bwrap-probe", "w").write("x"); print("wrote outside")',
      'except OSError as e:',
      '    print(type(e).__name__)',
    ].join('\n'));
    expect(r.code, r.out).toBe(0);
    expect(r.out).toMatch(/^(PermissionError|OSError)$/);
    expect(fs.existsSync(path.join(projectRoot, 'out.txt'))).toBe(true);
  });

  it('masks the secret locations: a directory reads empty, a file reads as nothing', () => {
    const r = runSandboxed(netOff, [
      'import os',
      `print(os.listdir(${JSON.stringify(path.join(tempHome, '.ssh'))}))`,
      `print(repr(open(${JSON.stringify(path.join(tempHome, '.netrc'))}).read()))`,
      `print(open(${JSON.stringify(path.join(tempHome, 'notes.txt'))}).read())`,
    ].join('\n'));
    expect(r.code, r.out).toBe(0);
    expect(r.out.split('\n')).toEqual(['[]', "''", 'readable']);
  });

  it('SIGINT reaches the interpreter: bwrap execs it in place, so the spawned pid is python', async () => {
    const proc = spawn(BWRAP, [...netOff, PY, '-u', '-c', 'import time\nprint("ready", flush=True)\ntry:\n    time.sleep(30); print("slept")\nexcept KeyboardInterrupt:\n    print("interrupted")'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    proc.stdout.on('data', (d: Buffer) => { out += d.toString(); if (out.includes('ready')) proc.kill('SIGINT'); });
    const code = await new Promise<number | null>((resolve) => proc.on('close', resolve));
    expect(out).toContain('interrupted');
    expect(code).toBe(0);
  });
});
