import type { ForgeConfig } from '@electron-forge/shared-types';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { MakerZIP } from '@electron-forge/maker-zip';
import { MakerDMG } from '@electron-forge/maker-dmg';
import { MakerDeb } from '@electron-forge/maker-deb';
import { MakerRpm } from '@electron-forge/maker-rpm';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseVersion } from '@electron/fuses';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
// What not to ship (#2243). Pure predicates, tested by
// tests/scripts/package-prune.test.ts — a packaging filter that over-prunes
// fails only in a packaged build, which is the slowest feedback loop here.
import { makeCopyFilter, isTypesOnlyPackage } from './scripts/lib/package-prune.mjs';
import { forgeFuseSettings } from './scripts/lib/electron-fuses.mjs';
import { resolveSigningPolicy, forgeSigningConfig, adhocResignArgs } from './scripts/lib/signing-policy.mjs';
import { buildAudioTap } from './scripts/lib/audio-tap-build.mjs';
import { LINUX_EXECUTABLE_NAME } from './scripts/lib/packaged-app.mjs';

// @electron-forge/plugin-vite bundles the main process and ships NO node_modules
// in the package. That's fine for everything Rollup can bundle — but a few deps
// it CAN'T (native `.node` binaries, dynamic `require()`s) get externalized and
// then have nowhere to resolve at runtime. The packaged app died at first use of
// each: "cannot find @duckdb/node-bindings" (DuckDB's native binary), then
// "cannot find @mixmark-io/domino" (turndown's DOM impl, required eagerly so it
// crashed at launch). Rather than chase them one by one, we ship the *transitive
// closure* of the known unbundleable roots. The packaged-app e2e (tests/e2e)
// opens a real project and so fails loudly if this list ever goes stale again. #
//
// `afterPrune` runs after the plugin strips node_modules, so the copies survive.
//
// Roots = the bundle's external `require()`s that aren't Node built-ins, minus
// `canvas` (not installed; linkedom intentionally falls back to a shim). The
// DuckDB platform binary is an *optional* dep of @duckdb/node-bindings (not in
// its `dependencies`), so it's named explicitly.
const EXTERNAL_DEP_ROOTS = [
  '@duckdb/node-bindings',
  `@duckdb/node-bindings-${process.platform}-${process.arch}`,
  '@mixmark-io/domino',
  'encoding', // node-fetch's optional charset path → require('encoding') → iconv-lite
  // Headless chart export (#831). Externalized in vite.main.config (large ESM
  // trees that break the single-file main bundle), so their runtime closure
  // must be shipped for `require('vega')` / `require('vega-lite')` to resolve.
  'vega',
  'vega-lite',
  // Anki .apkg writer (#853). sql.js reads its `sql-wasm.wasm` from disk, so
  // the package (incl. the .wasm) must ship for `import('sql.js')` to resolve.
  'sql.js',
  // Local embeddings (#834). onnxruntime-web is externalized in vite.main.config
  // (it loads its ORT `.wasm` from disk), so its closure — incl. the `.wasm` —
  // must ship for the bundled `embed-worker.cjs` to `import('onnxruntime-web')`.
  'onnxruntime-web',
];

/** BFS the `dependencies` graph from each root; skips absent optionals. */
function depClosure(roots: string[]): Set<string> {
  const root = process.cwd();
  const seen = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const name = queue.shift() as string;
    if (seen.has(name)) continue;
    // `@types/*` is `.d.ts` and nothing else — compile-time only, and 2.7 MB of
    // it was shipping. It reaches this walk because some upstream packages
    // declare type packages in `dependencies` rather than `devDependencies`.
    if (isTypesOnlyPackage(name)) continue;
    const pkgJson = path.join(root, 'node_modules', name, 'package.json');
    if (!fs.existsSync(pkgJson)) continue; // optional/peer not installed
    seen.add(name);
    const pkg = JSON.parse(fs.readFileSync(pkgJson, 'utf-8')) as { dependencies?: Record<string, string> };
    queue.push(...Object.keys(pkg.dependencies ?? {}));
  }
  return seen;
}

function copyExternalDeps(buildPath: string): void {
  const root = process.cwd();
  const closure = depClosure(EXTERNAL_DEP_ROOTS);
  // The required roots must resolve — a missing native binding is a broken
  // build, not an optional we can shrug off.
  for (const required of ['@duckdb/node-bindings', `@duckdb/node-bindings-${process.platform}-${process.arch}`, '@mixmark-io/domino']) {
    if (!closure.has(required)) {
      throw new Error(`[forge] required external dep not installed: ${required}`);
    }
  }
  for (const dep of closure) {
    fs.mkdirSync(path.dirname(path.join(buildPath, 'node_modules', dep)), { recursive: true });
    const from = path.join(root, 'node_modules', dep);
    fs.cpSync(
      from,
      path.join(buildPath, 'node_modules', dep),
      {
        recursive: true,
        dereference: true,
        // Source maps, type declarations, upstream test suites and prose (#2243).
        // The ZIP this ends up in is the Squirrel.Mac auto-update payload, and
        // Squirrel has no delta mechanism — every byte here is downloaded by
        // every user on every point release. Licences are kept deliberately;
        // see scripts/lib/package-prune.mjs.
        // `dep` enables the package-scoped rules too — the three ONNX Runtime
        // WASM builds that never run (#2293): 66 MB unpacked, 16 MB off the
        // DMG. Which build IS live is a runtime capability decision, verified
        // by an instrumented run rather than read off the source, and
        // `tests/e2e/embeddings.spec.ts` keeps it true in the packaged app.
        filter: makeCopyFilter(from, { statSync: fs.statSync, packageName: dep }),
      },
    );
  }
}

// Stage the headless CLI (#1437) into the packaged app next to `main.cjs`, so it
// resolves the same shipped `node_modules` (the native roots `copyExternalDeps`
// stages) — `cli.js` is self-contained JS otherwise (vite.cli.config.ts). At
// runtime it's launched via the app's own Electron binary under
// ELECTRON_RUN_AS_NODE (the "Install minerva Command" action writes the shim),
// so no separate `node` ships.
//
// We build cli.js HERE rather than in a `generateAssets` hook: that runs before
// the Vite plugin, which then empties `.vite/build` and deletes it. By afterPrune
// the plugin's builds are done, and `vite.cli.config`'s `emptyOutDir:false` keeps
// `main.cjs` intact. The build runs against the repo's node_modules (unaffected by
// the app prune), and afterPrune is before signing, so the addition is signed.
// Built-in plugins' views (#2828), built the same way and for the same reason
// as cli.js above: their own Vite build, into
// `node_modules/.cache/minerva/core-plugins/<id>/` (outside `.vite/`, which the
// Vite plugin deletes), copied in here to `.vite/core-plugins/` so they land
// inside the signed app.asar and are served from it at `minerva-plugin://<id>/`
// (src/main/plugins/frame-files.ts).
// `pnpm` is a `.cmd` shim on Windows, which Node only spawns through a shell
// (CVE-2024-27980); the arguments below are fixed literals (#2180).
const SHELL_FOR_PNPM = process.platform === 'win32';

function copyCorePluginViews(buildPath: string): void {
  execFileSync('pnpm', ['core-plugins:build'], { stdio: 'inherit', shell: SHELL_FOR_PNPM });
  const src = path.join(process.cwd(), 'node_modules', '.cache', 'minerva', 'core-plugins');
  if (!fs.existsSync(src)) throw new Error(`[forge] core-plugins:build did not produce ${src}`);
  fs.cpSync(src, path.join(buildPath, '.vite', 'core-plugins'), { recursive: true });
}

function copyCliBundle(buildPath: string): void {
  execFileSync('pnpm', ['cli:build'], { stdio: 'inherit', shell: SHELL_FOR_PNPM });
  const src = path.join(process.cwd(), '.vite', 'build', 'cli.js');
  if (!fs.existsSync(src)) {
    throw new Error('[forge] cli:build did not produce .vite/build/cli.js');
  }
  const destDir = path.join(buildPath, '.vite', 'build');
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(src, path.join(destDir, 'cli.js'));
}

// macOS code signing + notarization (#661/#662) — gated behind an explicit
// release flag. The policy lives in `scripts/lib/signing-policy.mjs`; read its
// header before changing this. In short:
//
//   - Nothing signs unless MINERVA_RELEASE=1 (`pnpm build:release`, and
//     release.yml's signed build step). Apple credentials in the shell are NOT
//     enough — they used to be, which made every `pnpm build:e2e` / `package`
//     on the maintainer's machine notarize under their Developer ID.
//   - With the flag set, missing or incomplete credentials throw here, so a
//     "release" build can never come out quietly unsigned.
//   - Credentials present without the flag print one line saying signing was
//     skipped and how to turn it on.
//
// Credentials are read from the environment and never committed:
//   APPLE_API_KEY     — path to the AuthKey_XXXX.p8 file
//   APPLE_API_KEY_ID  — the key's Key ID (10 chars)
//   APPLE_API_ISSUER  — the App Store Connect Issuer ID (UUID)
// The Developer ID Application identity is auto-detected from the login keychain;
// set OSX_SIGN_IDENTITY to disambiguate (or, alone, to sign without notarizing).
//
// Windows (#2183) signs with Azure Trusted Signing under the same flag:
//   AZURE_TENANT_ID / AZURE_CLIENT_ID / AZURE_CLIENT_SECRET — the dlib's login
//   TRUSTED_SIGNING_DLIB     — path to Azure.CodeSigning.Dlib.dll (x64)
//   TRUSTED_SIGNING_METADATA — path to the account/profile metadata.json
// The result goes to the packager (the app's exe and dlls) AND the Squirrel
// maker (Setup.exe, Update.exe) as `windowsSign`; both are needed.
const signingDecision = resolveSigningPolicy({ platform: process.platform, env: process.env });
if (signingDecision.message) console.log(signingDecision.message);
const signing = forgeSigningConfig(signingDecision, {
  entitlements: path.resolve(process.cwd(), 'build', 'entitlements.mac.plist'),
  exists: fs.existsSync,
});
const windowsSign = signing.windowsSign ? { windowsSign: signing.windowsSign } : {};

/**
 * What a Linux package says about itself (#2182), shared by the deb and rpm
 * makers. `bin` is the binary's name in the package (`executableName`), and
 * the desktop entry the installers write launches it with the icon below.
 */
function linuxPackageOptions() {
  return {
    bin: LINUX_EXECUTABLE_NAME,
    productName: 'Minerva',
    genericName: 'Knowledge Base',
    description: 'A markdown IDE for knowledge bases backed by an RDF graph',
    homepage: 'https://github.com/dgriffith/ide-for-thought',
    icon: path.resolve(process.cwd(), 'assets', 'minerva-1024.png'),
    categories: ['Office' as const],
    maintainer: 'Dave Griffith',
  };
}

const config: ForgeConfig = {
  packagerConfig: {
    name: 'Minerva',
    // Pack the app into `app.asar` (#2366). This is what lets the fuses below
    // mean anything: `OnlyLoadAppFromAsar` refuses to boot from a loose
    // `Resources/app/` directory (which is what the packager emits when this is
    // unset), and `EnableEmbeddedAsarIntegrityValidation` checks the archive
    // against the header hash packager writes into Info.plist
    // (`ElectronAsarIntegrity`) — so the code that runs is the code that was
    // signed, not whatever a local process later dropped next to it.
    //
    // Native code can't be dlopen()ed out of an archive, so the DuckDB binding
    // (`duckdb.node` + the shared library it links by rpath: `libduckdb.dylib`,
    // `libduckdb.so` on Linux, `duckdb.dll` on Windows, #2185) is unpacked to
    // `app.asar.unpacked/`; Electron redirects the `.node` require there
    // itself, and the OS loader finds the library beside it. Everything else loads from inside the archive — including
    // `cli.js` under ELECTRON_RUN_AS_NODE, the `embed-worker.cjs` worker thread
    // and the ORT / sql.js `.wasm` reads — which the packaged e2e specs
    // (smoke + embeddings) and the CLI shim check in #2366 exercise.
    asar: {
      unpack: '**/*.{node,dylib,so,dll}',
    },
    // Linux names its binary `minerva` (#2182): the deb and rpm makers look for
    // package.json's `name`, and a command on Linux is lower-case. macOS keeps
    // `Minerva.app/Contents/MacOS/Minerva` and Windows `Minerva.exe`.
    // scripts/lib/packaged-app.mjs is where every reader finds it.
    ...(process.platform === 'linux' ? { executableName: LINUX_EXECUTABLE_NAME } : {}),
    // Hardened runtime + entitlements + notarization — both undefined unless
    // the release flag is set (see signing-policy.mjs above).
    osxSign: signing.osxSign,
    osxNotarize: signing.osxNotarize,
    // Trusted Signing on Windows (#2183) — absent unless the release flag is set.
    ...windowsSign,
    // App icon (#805). Base path without extension — electron-packager picks
    // `.icns` on macOS and `.ico` on Windows. Linux has no embedded app icon,
    // so the window/taskbar icon is set at runtime from resources/icons.
    icon: path.resolve(process.cwd(), 'assets', 'Minerva'),
    // macOS shows these strings in its permission prompts. Without the mic
    // one, the hardened-runtime app is denied the mic outright (dictation,
    // recordings). The audio-capture one is the "System Audio Recording
    // Only" prompt for the meeting-recording helper (#2731), which macOS
    // charges to Minerva as the process that started it; without it the tap
    // records silence.
    extendInfo: {
      NSMicrophoneUsageDescription:
        'Minerva uses the microphone for voice dictation and audio recordings. Audio stays on your computer and is transcribed locally.',
      NSAudioCaptureUsageDescription:
        'Minerva records the sound your Mac plays — the other side of a call — into meeting recordings in your notes. It stays on your computer.',
    },
    // Stage `resources/python/minerva_kernel.py` (and anything else
    // we drop under `resources/`) next to the main bundle in the
    // packaged app, so process.resourcesPath finds it (#241).
    extraResource: ['resources'],
    afterPrune: [
      // @electron/packager 20 (forge 8) dropped callback hooks: a hook takes
      // `{ buildPath, … }` and a throw fails the package step.
      ({ buildPath }) => {
        copyExternalDeps(buildPath);
        copyCliBundle(buildPath);
        copyCorePluginViews(buildPath);
      },
    ],
  },
  // One maker per artifact release.yml actually builds and ships, scoped to
  // its platform (#1636): a maker declared for a target no job builds implies
  // a release that doesn't exist.
  //  - macOS arm64 (deliberate single-arch today, #962): the DMG people
  //    download, and the ZIP that is the Squirrel.Mac update payload.
  //  - Linux x64 (#2182): a .deb and an .rpm, unsigned — Linux has no
  //    Gatekeeper equivalent, and a distro signs its own repositories, not a
  //    downloaded package. No auto-update: update.electronjs.org serves macOS
  //    and Windows only, so a Linux user upgrades by installing the next one
  //    (#2184). The binary is `minerva` (`executableName` above).
  //  - Windows x64 (#2181): a Squirrel.Windows installer (`… Setup.exe`)
  //    plus the `-full.nupkg` and `RELEASES` that update.electronjs.org
  //    serves as the Windows update feed (#2184), the way the ZIP is for
  //    macOS. A per-user install, no admin prompt; the app makes its own
  //    shortcuts when the installer launches it (squirrel-events.ts). No MSI.
  //    Unsigned until #2183, so SmartScreen warns on first run.
  makers: [
    new MakerZIP({}, ['darwin']),
    new MakerDMG({ icon: path.resolve(process.cwd(), 'assets', 'Minerva.icns') }),
    // bubblewrap: the compute kernel's OS sandbox on Linux (#2186). A packaged
    // build refuses compute without it, so the package asks for it.
    new MakerDeb({ options: { ...linuxPackageOptions(), depends: ['bubblewrap'] } }, ['linux']),
    new MakerRpm({ options: { ...linuxPackageOptions(), license: 'MIT', requires: ['bubblewrap'] } }, ['linux']),
    new MakerSquirrel({
      authors: 'Dave Griffith',
      description: 'A markdown IDE for knowledge bases backed by an RDF graph',
      setupIcon: path.resolve(process.cwd(), 'assets', 'Minerva.ico'),
      noMsi: true,
      // Setup.exe and Update.exe are signed by the maker, not the packager (#2183).
      ...windowsSign,
    }, ['win32']),
  ],
  plugins: [
    // Electron fuses (#2366): bits baked into the Electron binary while
    // packaging (before signing), which no env var or CLI switch can undo at
    // runtime. The policy — every fuse, with the reason for its value — is
    // scripts/lib/electron-fuses.mjs; tests/architecture/electron-fuses.test.ts
    // pins it, and scripts/check-electron-fuses.mjs reads it back off the built
    // .app in ci.yml's e2e job and release.yml.
    //
    // Headline: RunAsNode stays ENABLED because the `minerva` CLI shim
    // (src/main/cli-install.ts) runs this binary with ELECTRON_RUN_AS_NODE=1 —
    // it is the CLI and the MCP server. The NODE_OPTIONS / --inspect doors are
    // shut, and app code loads only from the integrity-checked `app.asar`.
    //
    // `strictlyRequireAllFuses` makes the plugin refuse to package unless the
    // policy sets every fuse @electron/fuses knows — possible since fuses 2.x
    // (plugin-fuses 8) names the ninth, WasmTrapHandlers, which 1.x couldn't
    // write. The read-back stays: it checks the built binary, and fails on a
    // fuse the policy does not name even if this library doesn't know it yet.
    new FusesPlugin({
      version: FuseVersion.V1,
      strictlyRequireAllFuses: true,
      ...forgeFuseSettings(),
    }),
    new VitePlugin({
      build: [
        {
          entry: 'src/main/main.ts',
          config: 'vite.main.config.mts',
          target: 'main',
        },
        {
          entry: 'src/preload/preload.ts',
          config: 'vite.preload.config.mts',
          target: 'preload',
        },
        {
          // The plugin worker host's preload (#2830): forwards one port into
          // Minerva's host page, exposes nothing. `worker-host-preload.cjs`.
          entry: 'src/preload/worker-host-preload.ts',
          config: 'vite.preload.config.mts',
          target: 'preload',
        },
        {
          // Off-thread embedder (#834). Emitted as `embed-worker.cjs` beside
          // `main.cjs` so it shares the externalized node_modules; spawned by
          // embedder-service.ts via `new Worker(__dirname/embed-worker.cjs)`.
          entry: 'src/main/embeddings/embed-worker.ts',
          config: 'vite.main.config.mts',
          target: 'main',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.mts',
        },
      ],
    }),
  ],
  hooks: {
    // The meeting-recording helper (#2731): compiled from Swift into
    // `resources/bin/`, which `extraResource` ships. Before `pnpm dev` and
    // every package, for the arch being built; a no-op when it's current.
    generateAssets: (_forgeConfig, platform, arch) => {
      buildAudioTap({ root: process.cwd(), platform, arch });
      return Promise.resolve();
    },
    // An unsigned build is re-signed ad-hoc so the signature it carries is a
    // valid one; otherwise macOS privacy grants never apply to it (see
    // `adhocResignArgs`). Before the makers run, so the ZIP and DMG carry it.
    // A release build signs for real in the packager and this does nothing.
    postPackage: (_forgeConfig, { platform, outputPaths }) => {
      for (const out of outputPaths) {
        for (const name of fs.readdirSync(out).filter((n) => n.endsWith('.app'))) {
          const run = adhocResignArgs(signingDecision, { platform, appPath: path.join(out, name) });
          if (!run) continue;
          execFileSync('codesign', run.sign, { stdio: 'inherit' });
          execFileSync('codesign', run.verify, { stdio: 'inherit' });
        }
      }
      return Promise.resolve();
    },
    // Forge signs + notarizes + staples the .app during the package step, but the
    // DMG maker wraps that app WITHOUT stapling the .dmg itself. An un-stapled DMG
    // still works online (Gatekeeper checks notarization on mount) but fails to
    // open offline. Notarize + staple each produced DMG here so the wrapper is
    // self-contained. Runs only when the signing policy chose sign-and-notarize —
    // i.e. MINERVA_RELEASE=1 with full creds. Creds alone never reach here.
    postMake: (_forgeConfig, makeResults) => {
      const notarize = signing.osxNotarize;
      if (!notarize) return makeResults;
      const dmgs = makeResults.flatMap((r) => r.artifacts).filter((a) => a.endsWith('.dmg'));
      for (const dmg of dmgs) {
        execFileSync(
          'xcrun',
          [
            'notarytool', 'submit', dmg,
            '--key', notarize.appleApiKey,
            '--key-id', notarize.appleApiKeyId,
            '--issuer', notarize.appleApiIssuer,
            '--wait',
          ],
          { stdio: 'inherit' },
        );
        execFileSync('xcrun', ['stapler', 'staple', dmg], { stdio: 'inherit' });
      }
      return makeResults;
    },
  },
};

export default config;
