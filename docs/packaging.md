# Packaging Minerva as a Standalone App

Everything is already wired in `forge.config.ts` — `electron-forge` builds
the .app bundle, stages `resources/` (so the bundled `minerva_kernel.py`
and Python helper library ride along), and runs the configured makers
for DMG + ZIP output. There are two commands, producing different
artifacts:

| Command | Output | When to use |
|---|---|---|
| `pnpm package` | `out/Minerva-<platform>-<arch>/Minerva.app` | Fastest path. Produces a runnable `.app` bundle and nothing else. |
| `pnpm build` | `out/Minerva-<platform>-<arch>/Minerva.app` + `out/make/...` (DMG, ZIP) | Use when you want a shippable artifact to hand around. |
| `pnpm build:release` | Same as `pnpm build`, **signed + notarized** | A local release build. Sets `MINERVA_RELEASE=1`; fails if the Apple creds are missing. |

`pnpm build` is `electron-forge make` under the hood — it runs the
package step first, then invokes every configured maker.

## Quick start

```bash
pnpm build
open out/Minerva-darwin-arm64/Minerva.app          # first launch
# .app then lives at out/Minerva-darwin-arm64/Minerva.app
# DMG lands at out/make/dmg/arm64/Minerva-<version>-arm64.dmg
```

## Caveats worth knowing before you double-click

### 1. Gatekeeper (macOS)

**Release builds from CI are signed + notarized** (`osxSign` / `osxNotarize`
in `forge.config.ts`, wired into `release.yml` — #841/#959), so a DMG from a
published Release opens without a Gatekeeper prompt.

Signing is **opt-in by flag, not by credentials**: only `pnpm build:release`
(`MINERVA_RELEASE=1`) signs and notarizes, and it needs a Developer ID cert in
your keychain plus `APPLE_API_KEY` / `APPLE_API_KEY_ID` / `APPLE_API_ISSUER` —
it fails rather than build unsigned without them. `pnpm build`, `pnpm package`
and `pnpm build:e2e` are always unsigned, even with those vars exported (see
[`releasing.md`](./releasing.md#signing-is-opt-in-minerva_release)). An unsigned
build is re-signed **ad-hoc** after packaging (a `postPackage` hook, policy in
`scripts/lib/signing-policy.mjs`'s `adhocResignArgs`). That isn't a release
identity: it only makes the build's signature valid, which macOS needs before
a privacy grant (microphone, Screen & System Audio Recording) applies to it.
Without it, switching Minerva on in System Settings did nothing (#2731). To
test a permission prompt, launch the `.app` from Finder, not a terminal: an app
started from a terminal has its permissions charged to the terminal. It
still isn't notarized, so its first launch on another Mac will throw:

> "Minerva" cannot be opened because the developer cannot be verified.

**Workaround for an unsigned local build:** right-click the `.app` → **Open** →
confirm in the dialog. Subsequent launches don't prompt.

To cut a real signed release, follow [`releasing.md`](./releasing.md).

### 2. Python interpreter resolution

The packaged app spawns whatever `python3` resolves on the launching
process's `$PATH`. Electron on macOS often inherits a **stripped PATH**
when launched from Finder — so `python3` may resolve to system Python,
which doesn't have `pandas` / `numpy` / etc. installed.

If the demo cells `import pandas`, you have two options:

- **In-app:** Settings → Python Interpreter → point at a venv that has
  the libs you need. Persisted per-machine in userData.
- **Env var:** set `MINERVA_PYTHON=/path/to/venv/bin/python` in the
  shell or LaunchAgent that starts the app. The kernel resolver
  picks it up.

The demo `notes/mandolin-history/data/` Python cells need at minimum
`pandas` (for `minerva.sql()` → DataFrame).

### 3. First-run state

Packaged Minerva uses `app.getPath('userData')` for settings — so a
freshly-installed copy starts blank: no API key, no recent project,
no window state. Plan to:

- Set the Anthropic API key in Settings (for the conversational pane).
- Open the thoughtbase folder once via File → Open. Subsequent launches
  remember it.

### 4. Architecture

Forge builds for the current architecture by default — `arm64` on
Apple Silicon, `x64` on Intel. For a build that runs on either:

```bash
pnpm package -- --arch=universal
# or
pnpm build -- --arch=universal
```

This produces a universal binary at the cost of ~2× the .app size.

The meeting-recording helper (#2731, `native/audio-tap/main.swift`) is
compiled by forge's `generateAssets` hook for the arch being built, two slices
joined with `lipo` for `universal`, into `resources/bin/` (gitignored). That
needs the Xcode command-line tools, which every macOS runner and any Mac with
`git` already has. The hook skips the compile while the source and arch are
unchanged (`scripts/lib/audio-tap-build.mjs`).

Releases ship arm64 only (#962). An **x64** build is exercised anyway, as an
early warning: `ci.yml`'s `x64-smoke` job packages natively on a
`macos-15-intel` runner on every push to `main` (and on PRs labelled
`x64-smoke`), checks that every native binary in the bundle is `x86_64`, and
runs the packaged smoke boot. It is non-blocking (`continue-on-error`, not a
required check) — a red X on a main commit there means x64 broke, not that
main did. An arm64 build can't be tested on an Intel runner "under Rosetta":
Rosetta translates x86_64 → arm64 only.

### 5. Linux and Windows

**Linux (#2182)** — `pnpm build` on Linux makes an x64 `.deb` and `.rpm`
(`MakerDeb` / `MakerRpm`, scoped to `linux`); both declare a dependency on
`bubblewrap`, the compute kernel's OS sandbox on Linux (#2186,
`docs/architecture/compute-sandbox.md`) — a packaged build refuses to run
Python cells without `bwrap`. The rpm maker needs `rpmbuild`
(`sudo apt-get install rpm` on Ubuntu), and as of 2026-12 it needs Ubuntu
24.04's rpm: 26.04's lays the build tree out as `BUILD/<name>-<ver>-build/`,
where electron-installer-redhat 4.0.0's `cp -r usr/*` finds nothing — so
`ci.yml`'s `e2e-linux` and `release.yml`'s `build-linux` both pin
`runs-on: ubuntu-24.04` rather than `ubuntu-latest`. The packaged binary is `minerva`
(`executableName`), beside a `resources/` folder; `scripts/lib/packaged-app.mjs`
is where every script and spec finds it. Unsigned — Linux has no Gatekeeper
equivalent — and with no auto-update (update.electronjs.org serves macOS and
Windows only, #2184). Asar integrity is off on Linux, where Electron doesn't
check it (`scripts/lib/electron-fuses.mjs`, #2981). `release.yml`'s
`build-linux` job builds, fuse-checks and smoke-boots it under Xvfb, and
`publish-packages` attaches both packages to the draft release, with
fixed-name copies `Minerva-linux-x64.deb` / `.rpm`.

**Windows (#2181)** — `pnpm build` on Windows makes a Squirrel.Windows
installer (`MakerSquirrel`, no MSI) in `out/make/squirrel.windows/x64/`:
`… Setup.exe`, the `-full.nupkg`, and `RELEASES`. The last two are the update
feed update.electronjs.org serves (#2184), so a release must carry all three.
Setup is a per-user install into `%LOCALAPPDATA%\minerva`, no admin prompt.
The installer runs the app with `--squirrel-install` / `-updated` /
`-uninstall` / `-obsolete`; `src/main/squirrel-events.ts` answers with
`Update.exe --createShortcut` / `--removeShortcut` and quits, before any window
or lock. Asar integrity stays on (its hash is a resource in the exe).
Unsigned until #2183. `build:e2e`'s `NODE_OPTIONS=…` prefix is POSIX shell, so
on Windows run `node scripts/prep.mjs` then `pnpm exec electron-forge package`
with `NODE_OPTIONS` set. `ci.yml`'s `package-windows` job packages, boots,
installs, uses and uninstalls it on every PR; `release.yml`'s `build-windows`
builds it, and `publish-packages` attaches it with a fixed-name copy
`Minerva-win-x64-Setup.exe`.

### 6. Code signing posture (#2565)

Two things a notarized app can grant that malware on the same machine would
love to borrow, and where Minerva stands on each:

- **Running arbitrary code as Minerva.** With Electron's `RunAsNode` fuse on,
  `ELECTRON_RUN_AS_NODE=1 Minerva.app/Contents/MacOS/Minerva -e '…'` runs any
  JS inside a process macOS sees as notarized Minerva, inheriting its
  microphone and Files & Folders permissions. The fuse is **off**. The
  `minerva` CLI (which needed it) runs as `Minerva --minerva-cli -- <args>`,
  which executes only the bundled `cli.js`; an old shim written before the
  change is recognised and still works.
- **Loading unsigned code.** The hardened runtime's library validation only
  loads code signed by Apple or by our team. `osx-sign` signs every Mach-O in
  the bundle — including `app.asar.unpacked/**/*.node` and `*.dylib` — with
  the team identity (checked on the v3.0.0 release: DuckDB's `duckdb.node`
  and `libduckdb.dylib` carry `TeamIdentifier=ZC2MK8M828`), so the
  `disable-library-validation` entitlement is **not** shipped. A new native
  dependency is signed the same way; `release.yml`'s signed smoke boot opens a
  DuckDB project, so one that fails validation stops the release.

What remains, accepted: `allow-jit` and `allow-unsigned-executable-memory`,
which V8 needs under the hardened runtime; and the CLI itself — anything that
can run `minerva` can run its commands (read a thoughtbase it can already
read, file proposals), which is what the CLI is for.

### 7. Windows code signing: Azure Trusted Signing (#2183)

Windows has no notarization; SmartScreen trusts a signature by the reputation
of its certificate, and since 2023 a certificate that starts with reputation is
an EV one — a hardware token, which a CI runner can't hold. Azure Trusted
Signing is Microsoft's answer: the certificate lives in Azure, is minted for
three days at a time from a validated publisher identity, and `signtool` uses
it through a plug-in (`/dlib`) with a metadata file naming the account and
profile (`/dmdf`). No file, no token, nothing in a keychain.

- **The policy is the same one macOS uses**, `scripts/lib/signing-policy.mjs`:
  nothing signs unless `MINERVA_RELEASE=1`; with it, `win32` needs
  `AZURE_TENANT_ID` / `AZURE_CLIENT_ID` / `AZURE_CLIENT_SECRET` (the plug-in's
  login, read by `DefaultAzureCredential`) and `TRUSTED_SIGNING_DLIB` /
  `TRUSTED_SIGNING_METADATA` (two paths), or it throws before packaging.
- **Two signatures, two places.** `forge.config.ts` hands the same
  `windowsSign` to the packager, which signs `Minerva.exe` and every dll, and
  to the Squirrel maker, which signs `Setup.exe` and `Update.exe`. One without
  the other is a SmartScreen warning at install or at launch.
- **Arguments go as an array.** `@electron/windows-sign` tokenizes a
  `signWithParams` string on spaces; a Windows path can have them. It adds
  `/tr`, `/td` and `/fd` itself from `timestampServer` (Microsoft's own
  `timestamp.acs.microsoft.com` — with a three-day certificate, an
  untimestamped signature expires with it) and `hashes`.
- **`release.yml` verifies what it signed**: `Get-AuthenticodeSignature` on
  `Minerva.exe` and `Setup.exe` must say `Valid`, on the same gate as the
  signed build. `tests/scripts/windows-sign-smoke.test.ts` proves the other
  half on every Windows CI run: the bundled `signtool` signs a PE with a
  throwaway self-signed certificate and the signature reads back.
- **Eligibility.** Trusted Signing validates the publisher's identity before
  issuing anything (as of late 2025: US and Canada organizations and
  individuals), and that validation is the slow step — days, not minutes.
  Until the secrets exist the job builds unsigned, as before.

See `docs/releasing.md` → *Signing is opt-in* for the six secrets.

## Demo-prep checklist

If you're packaging right before a demo, run through this once:

- [ ] `pnpm lint && pnpm test` — clean baseline before packaging.
- [ ] `pnpm build` — produce the .app and DMG.
- [ ] Launch via right-click → Open to clear Gatekeeper.
- [ ] Settings → set `ANTHROPIC_API_KEY`.
- [ ] Settings → Python Interpreter → point at your venv with `pandas`.
- [ ] File → Open → pick `~/vaults/demo`.
- [ ] Run **one** Python cell end-to-end so the kernel warms up.
- [ ] Run **one** SPARQL cell so the graph is loaded and warm.
- [ ] Quit. Re-open from `/Applications/Minerva.app`. Verify the
      thoughtbase, API key, and Python interpreter all restored.

## When to use `pnpm dev` instead

If the demo is on a machine where you can keep the repo cloned and you
expect to iterate on the app during prep, `pnpm dev` (Vite + HMR) is
faster and has the same Python kernel wiring. Downsides: the developer
console may pop open visibly during the demo, and `pnpm dev` requires
having node + pnpm + the repo. Packaged `.app` is the right call for a
self-contained demo machine.

## Files involved

- `forge.config.ts` — packager + maker configuration.
- `vite.main.config.mts` / `vite.preload.config.mts` /
  `vite.renderer.config.mts` — per-process bundle configs that the
  VitePlugin invokes during package. `.mts` so Vite's `configLoader: 'native'`
  loads them as ESM (they use `import` syntax) without a CJS-interop warning.
- `vite.cli.config.mts` — self-contained build of the headless `minerva`
  CLI (#1437). `forge.config.ts`'s `afterPrune` (`copyCliBundle`) builds it
  and stages `.vite/build/cli.js` into the app beside `main.js`, so it
  resolves the same shipped `node_modules`. At runtime the app's own binary
  runs it in CLI mode, `Minerva --minerva-cli -- <args>` (`src/main/cli-mode.ts`)
  — no separate `node` ships, and the `RunAsNode` fuse is off (see *Code
  signing posture* below). Users expose it on PATH with **Help → Install 'minerva' Command in
  PATH…** (`src/main/cli-install.ts`), which writes a shim to
  `~/.local/bin/minerva`. macOS/Linux; Windows is a follow-up.
- `native/audio-tap/main.swift` — the meeting recorder's system-audio helper
  (#2731): a Core Audio process tap, PCM on stdout. Built into
  `resources/bin/minerva-audio-tap` (see *Architecture* above) and run by
  `src/main/system-audio-tap.ts`.
- `resources/python/` — bundled Python kernel + `minerva` helper
  library. Staged into `Minerva.app/Contents/Resources/python/` by the
  `extraResource` config.
- `out/` — build output (gitignored). `out/<name>-<platform>-<arch>/`
  contains the .app bundle; `out/make/` contains the maker artifacts.

## Future improvements

These would be nice but aren't blockers for a demo build:

- **Code signing + notarization** (see Gatekeeper section above).
- **Universal-binary script** — `"package:universal": "electron-forge package -- --arch=universal"`.
- **Bundled Python venv** so the app has a guaranteed pandas / numpy /
  matplotlib install regardless of the host machine. Significant
  bundle-size hit (~150 MB+) but eliminates the Python-interpreter
  dance.
- **Squirrel installer for Windows** — auto-update support.
- **MINERVA_PYTHON in Info.plist `LSEnvironment`** so a pinned
  interpreter survives Finder launches.
