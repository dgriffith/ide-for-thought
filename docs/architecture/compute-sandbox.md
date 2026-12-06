---
id: adr-compute-sandbox
type: architecture-design
status: draft
title: "ADR: OS sandbox for Python compute"
parent: compute
---

# ADR: OS sandbox for Python compute

**Status:** Accepted, and **Phases 1 and 2 have shipped** — network containment
in [#1421] and filesystem containment in [#1422], both in
`src/main/compute/sandbox.ts`. [#1329], the parent, is closed. Phase 3 (the
hardening list below) is **deferred until one of its triggers fires**, and this
document is its record: [#1423] tracked it, and was closed in favour of this
section. Read the phasing section as a record of what was decided, with the
first two thirds of it describing code rather than a plan.

Scopes [#1329] (Security L1 — "Python compute is full-privilege RCE by design").
macOS-only, matching the ship target. Builds on the defense-in-depth already
shipped under [#1413]: eyes-on-code consent ([#1412]), a real consent boundary in
main ([#1411]), network-off-by-default in the kernel ([#1418]), an execution
audit log ([#1419]), and a static red-flag scan ([#1420]).

This record fixes the mechanism, the policy, the phasing, and the open
decisions so the implementation PRs read as a deliberate plan rather than an
ad-hoc profile.

---

## Context

`src/main/compute/python-kernel.ts` executes arbitrary Python with the user's
full privileges. Everything shipped so far mitigates *how a cell gets to run*
(consent, provenance, audit) and shuts the *common* egress path *from inside the
interpreter* (the network socket guard). None of it is a real capability
boundary: a cell can still `subprocess` out, `ctypes` into libc, read
`~/.ssh/id_rsa`, or overwrite `~/.bashrc`. "Trust this thoughtbase" remains
equivalent to full-user RCE.

The endgame is an **OS-enforced boundary** so the interpreter simply *cannot*
touch the network or the filesystem outside the project, regardless of what the
code does.

## What can — and can't — be sandboxed

The decisive constraint: **only the Python kernel is a separate process.**

| Executor | Where it runs | Sandboxable per-process? |
|----------|---------------|--------------------------|
| **Python** | `python3` child of main (`python-kernel.ts`) | **Yes** |
| **SQL (DuckDB)** | in-process `.node` native addon, in main | No |
| **SPARQL** | in-process JS over the in-memory graph, in main | No |

So **this ADR's sandbox = the Python kernel only.** SQL and SPARQL execute
inside the main Electron process; isolating them would require extracting each
into its own helper process — a much larger, separate effort, explicitly out of
scope here. Their residual risk stays governed by what already exists: DuckDB's
`httpfs` autoload is disabled (`src/main/sources/tables.ts`, no network egress),
and SPARQL is read-only. Local-file read/write via DuckDB core built-ins remains
covered only by the consent gate — a known, accepted residual noted in
`tables.ts`.

## Decision: `sandbox-exec` + a Seatbelt profile

Our packaging is **Developer-ID + hardened runtime, _not_ App Sandbox**
(`build/entitlements.mac.plist` carries no `com.apple.security.app-sandbox`).
That rules some options in and out:

| Option | Granularity | Verdict |
|--------|-------------|---------|
| **`sandbox-exec` wrapping the kernel spawn** | exactly the Python child | **Chosen** |
| macOS **App Sandbox** (whole-app entitlements) | the entire app | Rejected — wrong granularity; wouldn't isolate compute from the rest of the app, and forces an MAS-style file model on everything |
| **XPC helper** with restrictive entitlements | a dedicated helper process | Deferred — Apple's "supported" per-process isolation and the proper long-term answer, but needs a macOS-native helper and a rewrite of the kernel transport |

`sandbox-exec(1)` is officially deprecated but present and functional on every
current macOS — Apple's own Seatbelt (`sandbox_init`) underpins the entire OS,
and mainstream tools (Chromium, various dev tools) rely on the same machinery.
The honest tradeoff: **ship the pragmatic `sandbox-exec` boundary now; treat the
XPC helper as a future hardening (Phase 3) if Apple ever removes the binary or
we pursue MAS distribution.** Because we're macOS-only, there is no
cross-platform tax on this choice.

### Integration point

In `spawnKernel`, wrap the launch:

```
spawn('/usr/bin/sandbox-exec',
  ['-D', `PROJECT=${rootPath}`,
   '-D', `TMPDIR=${tmpdir}`,
   '-f', profilePath,
   '--', pythonBin, kernelScript],
  { env, ... })
```

The profile is **parameterized per spawn** (`-D` params) from:

- `allowNetwork` (the existing per-machine setting) → emit `(allow network*)` or
  `(deny network*)`. The setting stays the single source of truth for network
  posture; the sandbox just makes it an OS boundary instead of an in-process
  guard.
- the **project root** → the one writable filesystem region.
- `TMPDIR` and the interpreter's own caches → writable (Python needs
  `__pycache__`, matplotlib needs a config dir).
- (Phase 3 only) the resolved interpreter **prefix** (`sys.prefix` /
  `sys.exec_prefix`) → for an allow-list read policy.

Loopback and the kernel's own Unix-domain RPC socket (`MINERVA_IPC_SOCKET`) must
stay permitted so the sandbox never severs the kernel's connection to main —
the same carve-out the in-kernel socket guard already makes.

## Policy — phased by breakage risk

A strict allow-list read policy breaks Python startup (dyld, frameworks,
`site-packages`, `mach-lookup` for CoreFoundation/matplotlib) and is
high-maintenance across Homebrew / pyenv / venv interpreters. So the profile is
**denylist-leaning**, and the phases are ordered by how likely each rule is to
break a legitimate cell.

### Phase 1 — network containment (low breakage, highest value)

- `(allow default)` then `(deny network-outbound (remote ip "*:*"))` /
  `(deny network-inbound (local ip "*:*"))`, re-allowing loopback
  (`(remote ip "localhost:*")`) → **turns the in-kernel socket guard from
  bypassable-via-subprocess into a real OS boundary.** Single biggest win.
- **Seatbelt policies are inherited by child processes** (empirically verified:
  a `subprocess` spawned from a sandboxed cell also fails to reach the network).
  So denying IP egress alone **already closes the `subprocess` / shell-out
  escape** — an explicit `(deny process-exec*)` is *not* needed for that, and is
  deliberately omitted from P1 because it would break interpreters that are
  wrapper scripts (pyenv/venv shims re-exec the real binary) under the
  fail-closed policy. Any process-spawn hardening is reconsidered in P2/P3.
- IP-only network filters leave **unix-domain sockets untouched**, so the
  kernel's RPC channel to main (`MINERVA_IPC_SOCKET`) keeps working with no
  special carve-out. Filesystem stays broadly readable/writable (that's P2).

Phase 1 converts the headline hole ("network off is bypassable, just shell out")
into an OS-enforced guarantee inherited by every child process, at minimal
breakage risk. It is the first PR.

### Phase 2 — filesystem containment (medium breakage)

- `(deny file-write*)` except the project root, `TMPDIR`, and interpreter caches
  → blocks overwriting `~/.bashrc`, planting a launch agent, etc.
- `(deny file-read*)` of a sensitive denylist — `~/.ssh`, `~/.aws`, `~/.config`,
  `~/.gnupg`, login keychains, browser profiles → blocks the "read secrets →
  exfiltrate" chain even if network were later enabled.

### Phase 3 — hardening (deferred: higher breakage, larger effort)

- Tighten reads toward an allow-list (interpreter prefix + project only);
  minimize `mach-lookup`. Requires templating the interpreter's `sys.path`; must
  be validated across venv / Homebrew / pyenv.
- Evaluate the **XPC-helper** rearchitecture if `sandbox-exec` deprecation
  becomes real or MAS distribution is pursued.

**Why it waits.** Phases 1 and 2 already give the headline guarantees: no
network unless allowed, no shell-out escape (child processes inherit the
profile), writes only to the project and temp, and the well-known secret
locations unreadable. Phase 3 is diminishing returns at rising maintenance cost
(an allow-list breaks with every interpreter layout; `mach-lookup` minimization
risks CoreFoundation and matplotlib backends).

**What would start it** — either of:

1. **`sandbox-exec` is removed or stops working** in a macOS release. Compute
   then refuses to run (fail-closed, below), and the XPC helper becomes the
   way forward rather than an option.
2. **Mac App Store / App Sandbox distribution is pursued**, which makes
   spawning `sandbox-exec` unavailable.

A security finding that the denylist misses a read worth blocking is a reason
to widen the Phase 2 denylist, not to start Phase 3.

## Robustness & failure modes — **fail-closed** (decided)

`sandbox-exec` can be absent, error on a malformed profile, or (someday) be
removed. On the ship platform the kernel **fails closed**:

- On macOS, if `/usr/bin/sandbox-exec` is missing or the sandboxed spawn fails,
  **compute refuses to run** — the cell returns a clear "compute is unavailable:
  the macOS sandbox could not start" error rather than silently running
  unsandboxed. No boundary → no execution.
- On **Linux** (#2186) the boundary is bubblewrap (`bwrap`, below), and a
  **packaged** build fails closed the same way: `bwrap` missing or refused
  (user namespaces disabled, a container without the capability) → "compute
  is unavailable … install the bubblewrap package". The `.deb` and `.rpm`
  declare the dependency, so a normal install has it. A checkout or CI without
  `bwrap` runs the interpreter directly, with one `[compute]` warning — a
  development convenience, never what a shipped build does.
- On **Windows** (#2187) there is no OS sandbox yet; the interpreter runs
  directly behind the in-process socket guard and the environment allowlist,
  and Settings says so beside the network toggle.
- Rationale: fail-closed is the strongest guarantee. The cost — compute breaking
  on an environment quirk — is bounded because `sandbox-exec` is present on every
  current macOS; the realistic trigger is a future OS removal, at which point
  refusing is the correct conservative behavior until the XPC-helper path (P3)
  lands.

## Linux: bubblewrap (#2186)

The same three rules, from `bwrap` (`buildBwrapArgs` in `sandbox.ts`):

- **Filesystem** — `--ro-bind / /` makes the whole root read-only, then the
  project root and the temp dirs (`/tmp`, `os.tmpdir()`) are bound writable on
  top, with a fresh `--dev /dev` and `--proc /proc`. Mounts stack in order, so
  the writable binds come after the root and the masks after the binds.
- **Secrets** — each `LINUX_HOME_READ_DENYLIST` entry that exists is masked: a
  directory by an empty `--tmpfs`, a file by `--ro-bind /dev/null`. The list is
  the macOS one's portable half plus where Linux keeps the same things
  (`.mozilla`, `.pki`, gnome-keyring's and KWallet's stores, `.var/app`);
  Chromium-family profiles are under `.config`, already listed. Only entries
  that exist are mounted — bwrap can't create a mount point on the read-only
  root — so the probe is injected and tested.
- **Network** — `--unshare-net` unless the setting allows network: a new
  network namespace with no interfaces, inherited by every child. **Loopback is
  gone too**: bwrap can't bring `lo` up in the namespace, so a cell can't reach
  a local service while network is off. Stricter than Seatbelt's
  `localhost:*` carve-out; Settings says so on Linux. The kernel's RPC channel
  is a unix socket under temp, which a network namespace doesn't touch.

Three bwrap facts carry the rest, two of them measured on CI rather than
assumed:

- `--die-with-parent`, so a kernel can't outlive main; and the binds are
  `--bind-try`, so a project root that isn't on disk (a test's, a folder
  deleted mid-session) doesn't stop the interpreter from starting.
- **bwrap stays the parent of the interpreter.** It sets up the namespaces,
  then waits; the spawned pid is bwrap, stdio passes through, but a signal to
  that pid lands on bwrap — a `SIGINT` ended the sandbox ("kernel exited
  (signal SIGINT)") instead of interrupting the cell. So under bubblewrap the
  kernel interrupts a cell **over stdin**, the way it does on Windows
  (#2189): main sets `MINERVA_STDIN_INTERRUPT=1`, and the kernel's reader
  thread raises `SIGINT` inside the interpreter itself. Stopping the kernel kills bwrap, which takes the interpreter with
  it. The integration test pins the parent relationship so a future flag
  can't quietly change which process signals reach.
- **A `/dev/null` bind over a file is unreadable, not empty.** An unprivileged
  mount is `nodev`, so opening the masked file is denied — which is
  Seatbelt's `deny file-read*` semantics, and what the test accepts.

Availability is probed once per process with the real mount shape around
`/bin/true` (`BWRAP_PROBE_ARGS`): a present binary can still be refused.

## Testing

macOS integration tests (skip on non-darwin CI, mirroring
`tests/main/compute/python-library.test.ts`'s `skipIfNoPython`), and their
Linux twin `sandbox-linux-integration.test.ts`, which `ci.yml`'s Linux test
job installs bubblewrap for and whose gate hard-asserts there:

- With `allowNetwork` forced on, network is **still denied at the OS level**
  when the sandbox says so (proves the boundary, not just the in-kernel guard).
- A cell writing outside the project root is **denied**.
- A cell reading a planted sensitive file (Phase 2) is **denied**.
- A normal `import minerva` / pandas cell **still succeeds** under the sandbox
  (guards against an over-tight profile).

## Distribution notes

- Hardened runtime spawning `/usr/bin/sandbox-exec` needs **no new
  entitlements** — it's a plain child exec, and the app is not itself
  App-Sandboxed.
- The one caveat: if MAS / App-Sandbox distribution is ever pursued,
  `sandbox-exec` spawning is restricted and the **XPC-helper path (Phase 3)**
  becomes mandatory. Given Developer-ID-only distribution, this is not a current
  concern.

## Resolved decisions

1. **Fallback policy → fail-closed.** On macOS, refuse compute if the sandbox
   can't be applied (see Robustness above).
2. **Phase 2 write scope → project root + `TMPDIR` + interpreter caches only.**
   No user-configurable extra dir for now.
3. **Phase 2 read denylist → a fixed built-in list** (`~/.ssh`, `~/.aws`,
   `~/.gnupg`, `~/.config`, login keychains, browser profiles). Extend in code
   later if needed; no config surface.

## Child issues

- **P1** ([#1421], shipped) — `sandbox-exec` wrapper + network containment (deny
  IP egress, allow loopback + unix sockets; inherited by child processes) +
  fail-closed on macOS + macOS integration tests.
- **P2** ([#1422], shipped) — filesystem containment (`file-write*` to
  project/tmp only; `file-read*` sensitive denylist).
- **P3** (deferred; [#1423] closed in favour of the Phase 3 section above) —
  allow-list hardening / `mach-lookup` minimization; XPC helper evaluation.

[#1329]: https://github.com/dgriffith/ide-for-thought/issues/1329
[#1411]: https://github.com/dgriffith/ide-for-thought/issues/1411
[#1412]: https://github.com/dgriffith/ide-for-thought/issues/1412
[#1413]: https://github.com/dgriffith/ide-for-thought/issues/1413
[#1418]: https://github.com/dgriffith/ide-for-thought/issues/1418
[#1419]: https://github.com/dgriffith/ide-for-thought/issues/1419
[#1420]: https://github.com/dgriffith/ide-for-thought/issues/1420
[#1423]: https://github.com/dgriffith/ide-for-thought/issues/1423
[#1421]: https://github.com/dgriffith/ide-for-thought/issues/1421
[#1422]: https://github.com/dgriffith/ide-for-thought/issues/1422
