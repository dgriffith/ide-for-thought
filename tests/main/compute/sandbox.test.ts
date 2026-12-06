/**
 * Kernel sandbox launch planning (#1329 P1) — pure logic, runs on any platform.
 *
 * The Seatbelt profile's actual OS enforcement is covered by
 * sandbox-integration.test.ts (macOS-only); here we pin the profile text and
 * the platform/fail-closed launch decision, which are host-independent because
 * platform + availability are injected.
 */
import { describe, it, expect } from 'vitest';
import { silenceLogTags } from '../../helpers/quiet-logs';
import {
  buildKernelSandboxProfile,
  planKernelLaunch,
  SANDBOX_EXEC,
  SANDBOX_UNAVAILABLE_ERROR,
  BWRAP,
  LINUX_SANDBOX_UNAVAILABLE_ERROR,
  buildBwrapArgs,
} from '../../../src/main/compute/sandbox';

const PATHS = { projectRoot: '/private/tb', homeDir: '/Users/me' };

silenceLogTags('compute');

describe('buildKernelSandboxProfile (#1329 P1/P2)', () => {
  it('denies IP egress and re-allows loopback when network is off', () => {
    const p = buildKernelSandboxProfile({ allowNetwork: false, ...PATHS });
    expect(p).toContain('(allow default)');
    expect(p).toContain('(deny network-outbound (remote ip "*:*"))');
    expect(p).toContain('(deny network-inbound (local ip "*:*"))');
    expect(p).toContain('(allow network-outbound (remote ip "localhost:*"))');
  });

  it('imposes no network restriction when network is allowed', () => {
    const p = buildKernelSandboxProfile({ allowNetwork: true, ...PATHS });
    expect(p).toContain('(allow default)');
    expect(p).not.toContain('deny network');
  });

  it('denies file writes except the project root + temp (#1329 P2)', () => {
    const p = buildKernelSandboxProfile({ allowNetwork: false, ...PATHS });
    expect(p).toContain('(deny file-write*)');
    expect(p).toContain('(allow file-write* (subpath "/private/tb"))');
    expect(p).toContain('(allow file-write* (subpath "/private/var/folders"))');
    expect(p).toContain('(allow file-write* (subpath "/private/tmp"))');
  });

  it('denies reads of the sensitive home-relative denylist (#1329 P2)', () => {
    const p = buildKernelSandboxProfile({ allowNetwork: false, ...PATHS });
    expect(p).toContain('(deny file-read* (subpath "/Users/me/.ssh"))');
    expect(p).toContain('(deny file-read* (subpath "/Users/me/.aws"))');
    expect(p).toContain('(deny file-read* (subpath "/Users/me/Library/Keychains"))');
  });

  it('write/read containment applies even when network is allowed', () => {
    const p = buildKernelSandboxProfile({ allowNetwork: true, ...PATHS });
    expect(p).toContain('(deny file-write*)');
    expect(p).toContain('(deny file-read* (subpath "/Users/me/.ssh"))');
  });

  it('escapes quotes/backslashes in interpolated paths', () => {
    const p = buildKernelSandboxProfile({ allowNetwork: false, projectRoot: '/tb/a"b\\c', homeDir: '/Users/me' });
    expect(p).toContain('(allow file-write* (subpath "/tb/a\\"b\\\\c"))');
  });
});

describe('planKernelLaunch (#1329 P1)', () => {
  const macOpts = { platform: 'darwin' as const, sandboxAvailable: true, ...PATHS };

  it('wraps the interpreter in sandbox-exec on macOS', () => {
    const launch = planKernelLaunch('/usr/bin/python3', '/k/kernel.py', { allowNetwork: false, ...macOpts });
    expect(launch.command).toBe(SANDBOX_EXEC);
    // sandbox-exec -p <profile> <py> -E -u <script> (#2555)
    expect(launch.args[0]).toBe('-p');
    expect(launch.args[1]).toContain('(deny network-outbound');
    expect(launch.args[1]).toContain('(deny file-write*)');
    expect(launch.args.slice(2)).toEqual(['/usr/bin/python3', '-E', '-u', '/k/kernel.py']);
  });

  it('passes allowNetwork through to the profile it wraps', () => {
    const launch = planKernelLaunch('/py', '/k.py', { allowNetwork: true, ...macOpts });
    expect(launch.args[1]).not.toContain('deny network');
  });

  it('fails closed on macOS when sandbox-exec is unavailable', () => {
    expect(() =>
      planKernelLaunch('/py', '/k.py', { allowNetwork: false, platform: 'darwin', sandboxAvailable: false, ...PATHS }),
    ).toThrow(SANDBOX_UNAVAILABLE_ERROR);
  });

  it('names the boundary it chose', () => {
    expect(planKernelLaunch('/py', '/k.py', { allowNetwork: false, ...macOpts }).sandbox).toBe('seatbelt');
  });

  it('runs the interpreter directly on Windows — no OS sandbox exists for it yet (#2187)', () => {
    const launch = planKernelLaunch('/usr/bin/python3', '/k/kernel.py', { allowNetwork: false, platform: 'win32', ...PATHS });
    expect(launch).toEqual({ command: '/usr/bin/python3', args: ['-E', '-u', '/k/kernel.py'], sandbox: 'none' });
  });
});

describe('planKernelLaunch on Linux — bubblewrap (#2186)', () => {
  const noFs = { isDirectory: () => false, isFile: () => false };
  const linux = { platform: 'linux' as const, linuxSandboxAvailable: true, tmpDirs: ['/tmp'], fsProbe: noFs, ...PATHS };

  it('wraps the interpreter in bwrap: read-only root, writable project + temp (try-bound: a missing root must not stop the kernel), fresh /dev and /proc, no network', () => {
    const launch = planKernelLaunch('/usr/bin/python3', '/k/kernel.py', { allowNetwork: false, ...linux });
    expect(launch.command).toBe(BWRAP);
    expect(launch.sandbox).toBe('bubblewrap');
    expect(launch.args).toEqual([
      '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc',
      '--bind-try', PATHS.projectRoot, PATHS.projectRoot,
      '--bind-try', '/tmp', '/tmp',
      '--unshare-net',
      '--die-with-parent',
      '--',
      '/usr/bin/python3', '-E', '-u', '/k/kernel.py',
    ]);
  });

  it('keeps the network namespace when network is allowed, and the filesystem rules regardless', () => {
    const launch = planKernelLaunch('/py', '/k.py', { allowNetwork: true, ...linux });
    expect(launch.args).not.toContain('--unshare-net');
    expect(launch.args.slice(0, 7)).toEqual(['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc']);
    expect(launch.args).toContain('--die-with-parent');
  });

  it('masks each secret location that exists — a directory with an empty tmpfs, a file with /dev/null — after the writable binds', () => {
    const dirs = new Set([`${PATHS.homeDir}/.ssh`, `${PATHS.homeDir}/.config`, `${PATHS.homeDir}/.local/share/keyrings`]);
    const files = new Set([`${PATHS.homeDir}/.netrc`]);
    const args = buildBwrapArgs({
      allowNetwork: false, projectRoot: PATHS.projectRoot, homeDir: PATHS.homeDir, tmpDirs: ['/tmp'],
      fsProbe: { isDirectory: (p) => dirs.has(p), isFile: (p) => files.has(p) },
    });
    const masks = args.slice(args.indexOf('--die-with-parent') + 1, args.indexOf('--'));
    expect(masks).toEqual([
      '--tmpfs', `${PATHS.homeDir}/.ssh`,
      '--tmpfs', `${PATHS.homeDir}/.config`,
      '--ro-bind', '/dev/null', `${PATHS.homeDir}/.netrc`,
      '--tmpfs', `${PATHS.homeDir}/.local/share/keyrings`,
    ]);
    // Nothing is mounted for a location that isn't there: bwrap would refuse to create it on the read-only root.
    expect(masks).not.toContain(`${PATHS.homeDir}/.aws`);
  });

  it('binds every temp dir it is given, once each', () => {
    const args = buildBwrapArgs({ allowNetwork: true, ...PATHS, tmpDirs: ['/tmp', '/var/tmp'], fsProbe: noFs });
    expect(args.join(' ')).toContain('--bind-try /tmp /tmp --bind-try /var/tmp /var/tmp');
  });

  it('fails closed in a packaged build when bwrap is unavailable', () => {
    expect(() =>
      planKernelLaunch('/py', '/k.py', { allowNetwork: false, ...linux, linuxSandboxAvailable: false, packaged: true }),
    ).toThrow(LINUX_SANDBOX_UNAVAILABLE_ERROR);
  });

  it('runs the interpreter directly in a checkout or CI without bwrap, saying so', () => {
    const launch = planKernelLaunch('/usr/bin/python3', '/k/kernel.py', {
      allowNetwork: false, ...linux, linuxSandboxAvailable: false, packaged: false,
    });
    expect(launch).toEqual({ command: '/usr/bin/python3', args: ['-E', '-u', '/k/kernel.py'], sandbox: 'none' });
  });
});
