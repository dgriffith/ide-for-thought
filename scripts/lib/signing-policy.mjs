/**
 * macOS signing + notarization policy for packaged builds — the one statement
 * of it.
 *
 * Signing and notarization happen ONLY when the release flag is set:
 *
 *   MINERVA_RELEASE=1
 *
 * `pnpm build:release` sets it; `release.yml`'s signed build step runs that
 * script. Nothing else does.
 *
 * Credentials alone never sign. They used to: `forge.config.ts` signed whenever
 * the App Store Connect key vars (or `OSX_SIGN_IDENTITY`) were in the
 * environment, and the maintainer's shell exports them, so every
 * `pnpm build:e2e` / `pnpm package` / `pnpm build` on that machine signed and
 * ran `notarytool submit` under the maintainer's Apple Developer identity —
 * including agents' throwaway test builds. What a build does must depend on
 * what was asked for, not on what happens to be exported in the shell.
 *
 * The flag is also fail-loud in the other direction: a release build whose
 * credentials are missing or incomplete is an ERROR, not a quiet unsigned
 * artifact. An unsigned build can't be auto-updated (Squirrel.Mac rejects it),
 * so "release" and "unsigned" never go together.
 *
 * **Windows signs with Azure Trusted Signing (#2183)**, the same flag, the same
 * rule. Microsoft's `signtool` loads the Trusted Signing dlib (`/dlib`) and a
 * metadata file naming the account and certificate profile (`/dmdf`); the dlib
 * authenticates with DefaultAzureCredential, which reads `AZURE_TENANT_ID`,
 * `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` from the environment. Forge
 * passes the result as `windowsSign` to the packager (the app's own exe and
 * dlls) and to the Squirrel maker (Setup.exe and Update.exe). No certificate
 * file, no hardware token, nothing in a keychain: the certificate lives in
 * Azure and is minted for three days at a time, which is why timestamping is
 * not optional. Linux stays unsigned by convention.
 *
 * Plain `.mjs` (typed by the sibling `.d.mts`) for the same reason as
 * `electron-fuses.mjs`: forge's loader imports it untranspiled.
 * `tests/scripts/signing-policy.test.ts` covers every branch;
 * `tests/architecture/release-signing-flag.test.ts` pins who sets the flag.
 */

/** The one name. Documented in CLAUDE.md, docs/releasing.md, docs/packaging.md. */
export const RELEASE_FLAG = 'MINERVA_RELEASE';

/** The App Store Connect API-key triple `notarytool` needs, in one place. */
export const NOTARIZE_VARS = Object.freeze(['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']);

/** Forces a specific Developer ID identity (and permits sign-without-notarize). */
export const IDENTITY_VAR = 'OSX_SIGN_IDENTITY';

/** What DefaultAzureCredential reads to authenticate the Trusted Signing dlib (#2183). */
export const WINDOWS_AUTH_VARS = Object.freeze(['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET']);

/** Where signtool finds the Trusted Signing dlib and the account/profile metadata file. */
export const WINDOWS_SIGNING_VARS = Object.freeze(['TRUSTED_SIGNING_DLIB', 'TRUSTED_SIGNING_METADATA']);

/** Trusted Signing's own RFC 3161 server; its certificates last three days, so every signature is timestamped. */
export const WINDOWS_TIMESTAMP_SERVER = 'http://timestamp.acs.microsoft.com';

const ON = new Set(['1', 'true']);
const OFF = new Set(['', '0', 'false']);

/** @param {string | undefined} v */
const present = (v) => typeof v === 'string' && v.trim() !== '';

/**
 * Decide what a packaging run does about signing.
 *
 * @param {{ platform: string; env: Record<string, string | undefined> }} input
 * @returns {import('./signing-policy.d.mts').SigningDecision}
 */
export function resolveSigningPolicy({ platform, env }) {
  const raw = (env[RELEASE_FLAG] ?? '').trim().toLowerCase();
  const presentNotarize = NOTARIZE_VARS.filter((k) => present(env[k]));
  const identity = present(env[IDENTITY_VAR]) ? /** @type {string} */ (env[IDENTITY_VAR]) : undefined;
  const anyCreds = presentNotarize.length > 0 || identity !== undefined;
  const windowsVars = [...WINDOWS_AUTH_VARS, ...WINDOWS_SIGNING_VARS];
  const presentWindows = windowsVars.filter((k) => present(env[k]));

  if (!ON.has(raw) && !OFF.has(raw)) {
    return {
      action: 'error',
      message:
        `[signing] ${RELEASE_FLAG}=${JSON.stringify(env[RELEASE_FLAG])} is not a recognised value. ` +
        `Use ${RELEASE_FLAG}=1 for a signed release build, or unset it.`,
    };
  }

  if (!ON.has(raw)) {
    return {
      action: 'skip',
      message:
        platform === 'darwin' && anyCreds
          ? `[signing] Apple signing credentials found but ${RELEASE_FLAG} is not set — ` +
            `building UNSIGNED and not notarizing. For a signed release build run \`pnpm build:release\`.`
          : platform === 'win32' && presentWindows.length > 0
            ? `[signing] Trusted Signing credentials found but ${RELEASE_FLAG} is not set — ` +
              `building UNSIGNED. For a signed release build run \`pnpm build:release\`.`
            : undefined,
    };
  }

  // Release flag set from here on: sign, or fail. Never a quiet unsigned build.
  if (platform === 'win32') {
    const missing = windowsVars.filter((k) => !present(env[k]));
    if (missing.length > 0) {
      return {
        action: 'error',
        message:
          `[signing] ${RELEASE_FLAG} is set but the Windows signing credentials are incomplete — ` +
          `missing ${missing.join(', ')}. Set all of ${windowsVars.join(', ')} (Azure Trusted Signing, #2183).`,
      };
    }
    return {
      action: 'sign-windows',
      dlib: /** @type {string} */ (env.TRUSTED_SIGNING_DLIB),
      metadata: /** @type {string} */ (env.TRUSTED_SIGNING_METADATA),
      message: `[signing] ${RELEASE_FLAG} set — signing with Azure Trusted Signing.`,
    };
  }
  if (platform !== 'darwin') {
    return {
      action: 'error',
      message:
        `[signing] ${RELEASE_FLAG} is set but this is ${platform}; only macOS signing is ` +
        `configured. Refusing to produce an unsigned "release" build.`,
    };
  }

  if (presentNotarize.length > 0 && presentNotarize.length < NOTARIZE_VARS.length) {
    const missing = NOTARIZE_VARS.filter((k) => !present(env[k]));
    return {
      action: 'error',
      message:
        `[signing] ${RELEASE_FLAG} is set but the notarization credentials are incomplete — ` +
        `missing ${missing.join(', ')}. Set all of ${NOTARIZE_VARS.join(', ')}.`,
    };
  }

  if (presentNotarize.length === NOTARIZE_VARS.length) {
    return {
      action: 'sign-and-notarize',
      identity,
      notarize: {
        appleApiKey: /** @type {string} */ (env.APPLE_API_KEY),
        appleApiKeyId: /** @type {string} */ (env.APPLE_API_KEY_ID),
        appleApiIssuer: /** @type {string} */ (env.APPLE_API_ISSUER),
      },
      message: `[signing] ${RELEASE_FLAG} set — signing${identity ? ` as "${identity}"` : ''} and notarizing.`,
    };
  }

  if (identity !== undefined) {
    return {
      action: 'sign',
      identity,
      message:
        `[signing] ${RELEASE_FLAG} set with ${IDENTITY_VAR} only — signing as "${identity}" but NOT ` +
        `notarizing (no ${NOTARIZE_VARS.join(' / ')}). Gatekeeper will still warn on this build.`,
    };
  }

  return {
    action: 'error',
    message:
      `[signing] ${RELEASE_FLAG} is set but no signing credentials were found. Set ` +
      `${NOTARIZE_VARS.join(', ')} (sign + notarize), or ${IDENTITY_VAR} (sign only).`,
  };
}

/**
 * Map a decision onto electron-packager's `osxSign` / `osxNotarize` options,
 * or its `windowsSign` (also handed to the Squirrel maker). Throws on an
 * `error` decision — that is the fail-loud path: forge aborts before packaging
 * anything — and, given `exists`, on a Trusted Signing file that isn't there,
 * which signtool would otherwise report per file, minutes in.
 *
 * @param {import('./signing-policy.d.mts').SigningDecision} decision
 * @param {{ entitlements: string; exists?: (p: string) => boolean }} opts
 */
export function forgeSigningConfig(decision, { entitlements, exists }) {
  if (decision.action === 'error') throw new Error(decision.message);
  if (decision.action === 'skip') return { osxSign: undefined, osxNotarize: undefined, windowsSign: undefined };
  if (decision.action === 'sign-windows') {
    for (const [name, p] of [['TRUSTED_SIGNING_DLIB', decision.dlib], ['TRUSTED_SIGNING_METADATA', decision.metadata]]) {
      if (exists && !exists(p)) throw new Error(`[signing] ${name} names a file that doesn't exist: ${p}`);
    }
    return {
      osxSign: undefined,
      osxNotarize: undefined,
      // An array, not a string: @electron/windows-sign would re-tokenize a
      // string on spaces, and a Windows path can have them. It adds /tr, /td
      // and /fd itself from timestampServer and hashes.
      windowsSign: {
        signWithParams: ['/dlib', decision.dlib, '/dmdf', decision.metadata],
        timestampServer: WINDOWS_TIMESTAMP_SERVER,
        hashes: ['sha256'],
        debug: true,
      },
    };
  }
  return {
    windowsSign: undefined,
    // @electron/osx-sign applies the hardened runtime and signs nested
    // binaries (the DuckDB .node, dylibs); entitlements come from the plist.
    // No identity → auto-detected Developer ID Application cert.
    osxSign: {
      optionsForFile: () => ({ entitlements }),
      ...(decision.identity ? { identity: decision.identity } : {}),
    },
    osxNotarize: decision.action === 'sign-and-notarize' ? { ...decision.notarize } : undefined,
  };
}

/**
 * The `codesign` runs that give an UNSIGNED macOS build a valid ad-hoc
 * signature, or null when the policy signs for real (or off macOS).
 *
 * Electron ships ad-hoc signed, and packaging then edits Info.plist (name,
 * bundle id, the asar integrity hash), so an unsigned `.app` came out with a
 * signature `codesign --verify` rejects ("invalid Info.plist") under Electron's
 * own identifier, `com.github.Electron`. macOS ties privacy grants to the
 * code's identity, so on that build a permission switched on in System
 * Settings never applied: found hardware-testing meeting recordings (#2731),
 * where enabling Screen & System Audio Recording and relaunching still
 * recorded nothing. Re-signing ad-hoc fixed it.
 *
 * Ad-hoc is not a release identity: no Developer ID, no keychain, nothing
 * notarized, and Gatekeeper still warns on another machine. It only makes the
 * signature the build carries a true one. `--deep` signs the nested helpers
 * and frameworks; the bundle's identifier comes from its Info.plist.
 *
 * @param {import('./signing-policy.d.mts').SigningDecision} decision
 * @param {{ platform: string; appPath: string }} target
 * @returns {{ sign: string[]; verify: string[] } | null}
 */
export function adhocResignArgs(decision, { platform, appPath }) {
  if (decision.action !== 'skip' || platform !== 'darwin') return null;
  return {
    sign: ['--force', '--deep', '--sign', '-', appPath],
    verify: ['--verify', '--deep', '--strict', appPath],
  };
}
