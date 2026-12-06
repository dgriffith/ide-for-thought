/**
 * OS sandbox for the Python compute kernel (#1329; Phase 1 #1421, Phase 2
 * #1422 — both shipped, and both built here; Linux #2186).
 * `docs/architecture/compute-sandbox.md` is the ADR.
 *
 * On macOS, wraps the kernel spawn in `sandbox-exec` with a Seatbelt profile so the
 * interpreter runs under an OS-enforced boundary, not just the in-process
 * guards. The profile contains **network egress** — denying IP
 * outbound/inbound, re-allowing loopback — and the **filesystem**: writes are
 * confined to the project root plus temp, and reads of well-known secret
 * locations are denied. Phase 3 (allow-list hardening, `mach-lookup`
 * minimization, an XPC helper) is deferred and not built.
 *
 * Two properties make this a real boundary rather than an advisory one:
 *   - Seatbelt policies are **inherited by child processes**, so a `subprocess`
 *     spawned from a cell also can't reach the network. Denying IP egress alone
 *     therefore closes the shell-out escape — no `(deny process-exec*)` needed
 *     (which would break pyenv/venv shim interpreters that re-exec the real
 *     binary, and we run fail-closed so a broken interpreter = no compute).
 *   - The deny filters are **IP-only**, so unix-domain sockets are untouched and
 *     the kernel's RPC channel to main (`MINERVA_IPC_SOCKET`) keeps working with
 *     no special carve-out.
 *
 * On Linux (#2186) the same three guarantees come from bubblewrap (`bwrap`):
 * `--unshare-net` for network egress (a fresh network namespace, so a child
 * process can't reach it either — and unlike Seatbelt it has no loopback), a
 * read-only root with the project and temp bound writable for the filesystem,
 * and the secret denylist masked with empty tmpfs / `/dev/null` mounts. The
 * RPC channel is a unix socket under temp, which stays reachable. See
 * `buildBwrapArgs`.
 *
 * Fail-closed (decided): where the OS sandbox is unavailable, a PACKAGED build
 * refuses compute rather than falling back to unsandboxed — on macOS always
 * (`sandbox-exec` ships with the OS), on Linux when `bwrap` is missing or
 * can't create namespaces (the .deb and .rpm depend on bubblewrap). A checkout
 * or CI without it runs the kernel directly, once-logged. Windows has no OS
 * sandbox yet (#2187): the in-process socket guard and the environment
 * allowlist are the containment, and Settings says so.
 */
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { logger } from '../../shared/logger';
import { isPackagedBuild } from '../bundled-resources';

export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

export const SANDBOX_UNAVAILABLE_ERROR =
  'Compute is unavailable: the macOS sandbox (sandbox-exec) could not be found, ' +
  'and Minerva will not run compute without it.';

export const BWRAP = 'bwrap';

export const LINUX_SANDBOX_UNAVAILABLE_ERROR =
  'Compute is unavailable: the Linux sandbox (bubblewrap, `bwrap`) could not be found or cannot ' +
  'create namespaces here, and Minerva will not run compute without it. Install the bubblewrap package.';

/**
 * Filesystem regions the kernel may WRITE to (#1329 P2), beyond the project
 * root. All macOS-canonical (resolved) paths — Seatbelt matches on the real
 * path, and `/tmp`→`/private/tmp`, `/var`→`/private/var` are symlinks. Covers
 * per-user temp (`/private/var/folders/**`), `/tmp`, and `/dev` (for
 * `/dev/null` and friends).
 */
const TMP_WRITE_SUBPATHS = ['/private/var/folders', '/private/tmp', '/dev'];

/**
 * Home-relative paths whose READS are denied (#1329 P2) — the fixed
 * "well-known secrets" denylist. Blocks the read half of the "exfiltrate a
 * secret" chain even if network were later enabled. Extend here in code, not
 * via config (a deliberate decision — see docs/architecture/compute-sandbox.md).
 */
const HOME_READ_DENYLIST = [
  '.ssh',
  '.aws',
  '.gnupg',
  '.config',
  '.docker',
  '.netrc',
  '.kube',
  'Library/Keychains',
  'Library/Application Support/Google/Chrome',
  'Library/Application Support/Firefox',
  'Library/Application Support/BraveSoftware',
  'Library/Application Support/Microsoft Edge',
  'Library/Safari',
  'Library/Cookies',
];

/** Escape a path for an SBPL double-quoted string literal. */
function sbQuote(p: string): string {
  return p.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Resolve symlinks so a path matches Seatbelt's real-path checks; falls back
 *  to the input if it can't be resolved (e.g. doesn't exist yet). */
export function resolveRealPath(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * Seatbelt (SBPL) profile for the kernel. `(allow default)` keeps Python startup
 * working (dyld, frameworks, site-packages, mach services); we subtract:
 *
 *   - **network** (P1) — IP egress denied unless `allowNetwork`, loopback + unix
 *     sockets left intact.
 *   - **file writes** (P2) — denied outside the project root + temp + `/dev`, so
 *     a cell can't overwrite `~/.bashrc`, plant a launch agent, etc.
 *   - **sensitive reads** (P2) — a fixed denylist of secret locations.
 *
 * All rules are inherited by child processes. `projectRoot` / `homeDir` must be
 * already-resolved (real) paths — see `resolveRealPath`.
 */
export function buildKernelSandboxProfile(opts: {
  allowNetwork: boolean;
  projectRoot: string;
  homeDir: string;
}): string {
  const lines = ['(version 1)', '(allow default)'];

  if (!opts.allowNetwork) {
    lines.push(
      '; Block IP network egress (#1329 P1). Inherited by any child process, so a',
      '; subprocess cannot reach the network either. Loopback stays allowed (not an',
      '; exfiltration risk), and unix-domain sockets are untouched by the IP filters',
      "; so the kernel's RPC channel to main keeps working.",
      '(deny network-outbound (remote ip "*:*"))',
      '(deny network-inbound (local ip "*:*"))',
      '(allow network-outbound (remote ip "localhost:*"))',
    );
  }

  lines.push(
    '; Deny file writes outside the project + temp (#1329 P2). Inherited by',
    '; children, so a subprocess can\'t escape the write boundary either.',
    '(deny file-write*)',
    `(allow file-write* (subpath "${sbQuote(opts.projectRoot)}"))`,
    ...TMP_WRITE_SUBPATHS.map((p) => `(allow file-write* (subpath "${p}"))`),
  );

  lines.push('; Deny reads of well-known secret locations (#1329 P2).');
  for (const rel of HOME_READ_DENYLIST) {
    lines.push(`(deny file-read* (subpath "${sbQuote(`${opts.homeDir}/${rel}`)}"))`);
  }

  lines.push('');
  return lines.join('\n');
}

/** True when the macOS Seatbelt wrapper can be applied on this machine. */
export function isMacSandboxAvailable(): boolean {
  return process.platform === 'darwin' && fs.existsSync(SANDBOX_EXEC);
}

// ── Linux: bubblewrap (#2186) ─────────────────────────────────────────────

/**
 * Home-relative paths whose reads are masked on Linux (#2186): the macOS list's
 * portable half plus where Linux keeps the same things — Firefox profiles,
 * NSS certificates and keys, gnome-keyring and KWallet's stores, Flatpak apps'
 * private data. Chromium-family profiles live under `.config`, already listed.
 */
const LINUX_HOME_READ_DENYLIST = [
  '.ssh',
  '.aws',
  '.gnupg',
  '.config',
  '.docker',
  '.netrc',
  '.kube',
  '.mozilla',
  '.pki',
  '.local/share/keyrings',
  '.local/share/kwalletd',
  '.var/app',
];

/** How a denylist entry is masked depends on what it is; injectable for tests. */
export interface LinuxFsProbe {
  isDirectory(p: string): boolean;
  isFile(p: string): boolean;
}

const realFsProbe: LinuxFsProbe = {
  isDirectory: (p) => fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false,
  isFile: (p) => fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false,
};

/** Where the kernel may write besides the project: `/tmp` and the process's
 *  temp dir (the RPC socket and matplotlib's cache live there), each once. */
export function defaultLinuxTmpDirs(): string[] {
  return [...new Set(['/tmp', resolveRealPath(os.tmpdir())])].filter((d) => fs.existsSync(d));
}

/**
 * The `bwrap` arguments before the command (#2186), mirroring the Seatbelt
 * profile's three rules:
 *
 *   - **filesystem**: the whole root bound read-only, then the project root and
 *     the temp dirs bound writable on top, a fresh `/dev` and `/proc`. Later
 *     mounts stack on earlier ones, so order matters and is tested.
 *   - **secrets**: each denylist entry that exists is masked — a directory by
 *     an empty tmpfs, a file by `/dev/null` (which an unprivileged mount can't
 *     open, `nodev`, so the read is denied — Seatbelt's semantics). Mounted
 *     last, so they hide what the writable binds would otherwise show.
 *   - **network**: `--unshare-net` unless `allowNetwork` — a new network
 *     namespace with no interfaces. Children inherit it. Loopback is gone too
 *     (bwrap can't bring `lo` up), which is stricter than Seatbelt.
 *
 * `--die-with-parent` so a kernel can't outlive main. The binds are `-try`:
 * a project root that isn't on disk (a test's, a just-deleted folder) must
 * not stop the interpreter from starting, as it wouldn't unsandboxed.
 *
 * bwrap stays the PARENT of the interpreter (it sets up the namespaces, then
 * waits), so the spawned pid is bwrap: stdio passes through, but a signal to
 * that pid lands on bwrap, and `SIGINT` ends the sandbox rather than
 * interrupting a cell — measured on CI. The kernel therefore interrupts a
 * cell over stdin under bubblewrap, the way it does on Windows (#2189);
 * stopping the kernel kills bwrap, which takes the interpreter with it.
 */
export function buildBwrapArgs(opts: {
  allowNetwork: boolean;
  projectRoot: string;
  homeDir: string;
  tmpDirs: string[];
  fsProbe?: LinuxFsProbe;
}): string[] {
  const probe = opts.fsProbe ?? realFsProbe;
  const args = ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc'];
  args.push('--bind-try', opts.projectRoot, opts.projectRoot);
  for (const dir of opts.tmpDirs) args.push('--bind-try', dir, dir);
  if (!opts.allowNetwork) args.push('--unshare-net');
  args.push('--die-with-parent');
  for (const rel of LINUX_HOME_READ_DENYLIST) {
    const p = `${opts.homeDir}/${rel}`;
    if (probe.isDirectory(p)) args.push('--tmpfs', p);
    else if (probe.isFile(p)) args.push('--ro-bind', '/dev/null', p);
  }
  args.push('--');
  return args;
}

/** The arguments the availability probe runs `bwrap` with: the real mount
 *  shape and a network namespace, around `/bin/true`. */
export const BWRAP_PROBE_ARGS = ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--unshare-net', '--die-with-parent', '--', '/bin/true'];

let linuxSandboxProbe: boolean | null = null;

/**
 * True when `bwrap` is on PATH and can set up the kernel's mounts and network
 * namespace here — probed once per process with `BWRAP_PROBE_ARGS`, since a
 * present binary can still be refused (user namespaces disabled, a container
 * without the capability).
 */
export function isLinuxSandboxAvailable(): boolean {
  if (process.platform !== 'linux') return false;
  if (linuxSandboxProbe === null) {
    const r = spawnSync(BWRAP, BWRAP_PROBE_ARGS, { stdio: 'ignore', timeout: 5_000 });
    linuxSandboxProbe = r.status === 0;
  }
  return linuxSandboxProbe;
}

export function _resetLinuxSandboxProbeForTests(): void {
  linuxSandboxProbe = null;
}

let warnedUnsandboxed = false;

/**
 * Interpreter flags the kernel always runs with (#2555).
 *
 *  - `-E` ignores every `PYTHON*` environment variable. The thoughtbase root
 *    used to arrive through `PYTHONPATH`, which Python puts AHEAD of the
 *    standard library and searches for `sitecustomize` at startup — so a
 *    shared thoughtbase's `sitecustomize.py` or `json.py` ran before the
 *    kernel's first line, on any cell the user consented to. The kernel
 *    bootstrap now appends the root to `sys.path` itself, after the stdlib
 *    and site-packages.
 *  - `-u` because `-E` also ignores `PYTHONUNBUFFERED`, and the line protocol
 *    on stdout needs every event flushed.
 *
 * Not `-I`: that adds `-P`, which drops the script's own directory —
 * `resources/python`, trusted, where `import minerva` resolves — and `-s`,
 * which drops the user's own site-packages (`pip install --user`). Neither
 * is reachable from a thoughtbase.
 */
export const KERNEL_PYTHON_FLAGS = ['-E', '-u'] as const;

/** Which OS boundary the kernel runs under. `none` is Windows (#2187), or a
 *  development build on a Linux without bubblewrap. */
export type KernelSandbox = 'seatbelt' | 'bubblewrap' | 'none';

export interface KernelLaunch {
  command: string;
  args: string[];
  sandbox: KernelSandbox;
}

/**
 * Decide how to launch the kernel process.
 *
 *  - macOS: `sandbox-exec -p <profile> <py> <script>`, fail-closed — throws
 *    `SANDBOX_UNAVAILABLE_ERROR` if the binary is missing.
 *  - Linux (#2186): `bwrap <args> -- <py> <script>`. Fail-closed in a packaged
 *    build — throws `LINUX_SANDBOX_UNAVAILABLE_ERROR` when `bwrap` is missing
 *    or refused; a checkout / CI runs the interpreter directly, logged once.
 *  - Windows (#2187): the interpreter directly; no OS sandbox exists for it
 *    yet, and Settings says so.
 *
 * `platform`, `sandboxAvailable`, `linuxSandboxAvailable`, `packaged`,
 * `tmpDirs` and `fsProbe` are injectable so the decision is unit-testable off
 * the real host; production passes none and they resolve from the host.
 */
export function planKernelLaunch(
  pythonBin: string,
  scriptPath: string,
  opts: {
    allowNetwork: boolean;
    projectRoot: string;
    homeDir: string;
    platform?: NodeJS.Platform;
    /** macOS: whether `sandbox-exec` is present. */
    sandboxAvailable?: boolean;
    /** Linux: whether `bwrap` is present and works (`isLinuxSandboxAvailable`). */
    linuxSandboxAvailable?: boolean;
    /** Whether this is a packaged build, where the Linux sandbox is required. */
    packaged?: boolean;
    tmpDirs?: string[];
    fsProbe?: LinuxFsProbe;
  },
): KernelLaunch {
  const platform = opts.platform ?? process.platform;
  const direct = (sandbox: KernelSandbox): KernelLaunch => ({ command: pythonBin, args: [...KERNEL_PYTHON_FLAGS, scriptPath], sandbox });

  if (platform === 'darwin') {
    const available = opts.sandboxAvailable ?? isMacSandboxAvailable();
    if (!available) throw new Error(SANDBOX_UNAVAILABLE_ERROR);
    const profile = buildKernelSandboxProfile({
      allowNetwork: opts.allowNetwork,
      projectRoot: opts.projectRoot,
      homeDir: opts.homeDir,
    });
    return { command: SANDBOX_EXEC, args: ['-p', profile, pythonBin, ...KERNEL_PYTHON_FLAGS, scriptPath], sandbox: 'seatbelt' };
  }

  if (platform === 'linux') {
    const available = opts.linuxSandboxAvailable ?? isLinuxSandboxAvailable();
    if (available) {
      const wrap = buildBwrapArgs({
        allowNetwork: opts.allowNetwork,
        projectRoot: opts.projectRoot,
        homeDir: opts.homeDir,
        tmpDirs: opts.tmpDirs ?? defaultLinuxTmpDirs(),
        ...(opts.fsProbe ? { fsProbe: opts.fsProbe } : {}),
      });
      return { command: BWRAP, args: [...wrap, pythonBin, ...KERNEL_PYTHON_FLAGS, scriptPath], sandbox: 'bubblewrap' };
    }
    if (opts.packaged ?? isPackagedBuild()) throw new Error(LINUX_SANDBOX_UNAVAILABLE_ERROR);
    if (!warnedUnsandboxed) {
      warnedUnsandboxed = true;
      logger('compute').warn('bubblewrap (bwrap) is unavailable — running the Python kernel UNSANDBOXED. A packaged build refuses this.');
    }
    return direct('none');
  }

  // Windows (#2187), and anything else: no OS sandbox to apply.
  return direct('none');
}
