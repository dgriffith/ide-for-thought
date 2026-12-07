/**
 * @vitest-environment node
 *
 * The signing policy (`scripts/lib/signing-policy.mjs`): a packaged build signs
 * and notarizes only when MINERVA_RELEASE is set, and a release build with
 * missing credentials is an error rather than a quiet unsigned artifact.
 *
 * Every env here is a fake literal — nothing reads the real process.env.
 */
import { describe, it, expect } from 'vitest';
import {
  resolveSigningPolicy,
  forgeSigningConfig,
  adhocResignArgs,
  RELEASE_FLAG,
  NOTARIZE_VARS,
  IDENTITY_VAR,
  WINDOWS_AUTH_VARS,
  WINDOWS_SIGNING_VARS,
  WINDOWS_TIMESTAMP_SERVER,
} from '../../scripts/lib/signing-policy.mjs';

const CREDS = {
  APPLE_API_KEY: '/tmp/fake/AuthKey_FAKE.p8',
  APPLE_API_KEY_ID: 'FAKEKEYID1',
  APPLE_API_ISSUER: '00000000-0000-0000-0000-000000000000',
};
const IDENTITY = 'Developer ID Application: Fake Person (FAKE123456)';
const darwin = (env: Record<string, string | undefined>) =>
  resolveSigningPolicy({ platform: 'darwin', env });

describe('the flag is the one name', () => {
  it('is MINERVA_RELEASE', () => {
    expect(RELEASE_FLAG).toBe('MINERVA_RELEASE');
    expect([...NOTARIZE_VARS]).toEqual(['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']);
    expect(IDENTITY_VAR).toBe('OSX_SIGN_IDENTITY');
  });
});

describe('credentials without the flag never sign', () => {
  it('full notarize creds, no flag → skip, and says so', () => {
    const d = darwin({ ...CREDS });
    expect(d.action).toBe('skip');
    expect(d.message).toMatch(/UNSIGNED/);
    expect(d.message).toContain('MINERVA_RELEASE');
    expect(d.message).toContain('pnpm build:release');
  });

  it('OSX_SIGN_IDENTITY alone, no flag → skip, and says so', () => {
    const d = darwin({ [IDENTITY_VAR]: IDENTITY });
    expect(d.action).toBe('skip');
    expect(d.message).toMatch(/skip|UNSIGNED/i);
  });

  it('partial creds, no flag → skip (not an error: nothing was asked for)', () => {
    expect(darwin({ APPLE_API_KEY: CREDS.APPLE_API_KEY }).action).toBe('skip');
  });

  it.each(['', '0', 'false', 'FALSE'])('flag=%j counts as off', (v) => {
    expect(darwin({ ...CREDS, [RELEASE_FLAG]: v }).action).toBe('skip');
  });

  it('no creds, no flag → skip silently (a normal dev/CI build)', () => {
    const d = darwin({});
    expect(d).toEqual({ action: 'skip', message: undefined });
  });

  it('non-darwin with creds and no flag → skip silently', () => {
    const d = resolveSigningPolicy({ platform: 'linux', env: { ...CREDS } });
    expect(d).toEqual({ action: 'skip', message: undefined });
  });
});

describe('the flag with credentials signs', () => {
  it.each(['1', 'true', 'TRUE', ' 1 '])('flag=%j + full creds → sign-and-notarize', (v) => {
    const d = darwin({ ...CREDS, [RELEASE_FLAG]: v });
    expect(d.action).toBe('sign-and-notarize');
    if (d.action !== 'sign-and-notarize') return;
    expect(d.notarize).toEqual({
      appleApiKey: CREDS.APPLE_API_KEY,
      appleApiKeyId: CREDS.APPLE_API_KEY_ID,
      appleApiIssuer: CREDS.APPLE_API_ISSUER,
    });
    expect(d.identity).toBeUndefined(); // keychain auto-detect, as before
  });

  it('flag + full creds + OSX_SIGN_IDENTITY → sign-and-notarize with that identity', () => {
    const d = darwin({ ...CREDS, [IDENTITY_VAR]: IDENTITY, [RELEASE_FLAG]: '1' });
    expect(d.action).toBe('sign-and-notarize');
    expect(d.action === 'sign-and-notarize' && d.identity).toBe(IDENTITY);
  });

  it('flag + OSX_SIGN_IDENTITY only → sign without notarizing, and warns', () => {
    const d = darwin({ [IDENTITY_VAR]: IDENTITY, [RELEASE_FLAG]: '1' });
    expect(d.action).toBe('sign');
    expect(d.action === 'sign' && d.identity).toBe(IDENTITY);
    expect(d.message).toMatch(/NOT notarizing/);
  });
});

describe('the flag without credentials fails loudly', () => {
  it('flag + nothing → error', () => {
    const d = darwin({ [RELEASE_FLAG]: '1' });
    expect(d.action).toBe('error');
    expect(d.message).toMatch(/no signing credentials/);
  });

  it('flag + blank creds → error (blank is absent)', () => {
    const d = darwin({ APPLE_API_KEY: '', APPLE_API_KEY_ID: ' ', APPLE_API_ISSUER: '', [RELEASE_FLAG]: '1' });
    expect(d.action).toBe('error');
  });

  it.each(NOTARIZE_VARS.map((k) => [k]))('flag + creds missing %s → error naming it', (missing) => {
    const env: Record<string, string | undefined> = { ...CREDS, [RELEASE_FLAG]: '1' };
    delete env[missing];
    const d = darwin(env);
    expect(d.action).toBe('error');
    expect(d.message).toContain(`missing ${missing}`);
  });

  it('flag + incomplete creds is an error even with OSX_SIGN_IDENTITY (half a notarize config is a mistake)', () => {
    const d = darwin({ APPLE_API_KEY: CREDS.APPLE_API_KEY, [IDENTITY_VAR]: IDENTITY, [RELEASE_FLAG]: '1' });
    expect(d.action).toBe('error');
  });

  it('flag on a non-darwin platform → error, not a quiet unsigned "release"', () => {
    const d = resolveSigningPolicy({ platform: 'linux', env: { ...CREDS, [RELEASE_FLAG]: '1' } });
    expect(d.action).toBe('error');
    expect(d.message).toContain('linux');
  });

  it('an unrecognised flag value → error rather than a guess', () => {
    const d = darwin({ ...CREDS, [RELEASE_FLAG]: 'yes' });
    expect(d.action).toBe('error');
    expect(d.message).toMatch(/not a recognised value/);
  });
});

describe('forgeSigningConfig', () => {
  const entitlements = '/fake/build/entitlements.mac.plist';

  it('skip → no osxSign, no osxNotarize', () => {
    expect(forgeSigningConfig(darwin({ ...CREDS }), { entitlements })).toEqual({
      osxSign: undefined,
      osxNotarize: undefined,
    });
  });

  it('sign-and-notarize → both set, entitlements wired, identity only when given', () => {
    const c = forgeSigningConfig(darwin({ ...CREDS, [RELEASE_FLAG]: '1' }), { entitlements });
    expect(c.osxSign?.optionsForFile()).toEqual({ entitlements });
    expect(c.osxSign).not.toHaveProperty('identity');
    expect(c.osxNotarize?.appleApiKeyId).toBe(CREDS.APPLE_API_KEY_ID);

    const withId = forgeSigningConfig(
      darwin({ ...CREDS, [IDENTITY_VAR]: IDENTITY, [RELEASE_FLAG]: '1' }),
      { entitlements },
    );
    expect(withId.osxSign?.identity).toBe(IDENTITY);
  });

  it('sign → osxSign with identity, no osxNotarize', () => {
    const c = forgeSigningConfig(darwin({ [IDENTITY_VAR]: IDENTITY, [RELEASE_FLAG]: '1' }), { entitlements });
    expect(c.osxSign?.identity).toBe(IDENTITY);
    expect(c.osxNotarize).toBeUndefined();
  });

  it('error → throws the policy message', () => {
    expect(() => forgeSigningConfig(darwin({ [RELEASE_FLAG]: '1' }), { entitlements })).toThrow(
      /MINERVA_RELEASE is set but no signing credentials/,
    );
  });
});

describe('adhocResignArgs (#2731)', () => {
  const appPath = '/fake/out/Minerva-darwin-arm64/Minerva.app';

  it('an unsigned macOS build is re-signed ad-hoc, then verified strictly', () => {
    for (const env of [{}, { ...CREDS }]) {
      expect(adhocResignArgs(darwin(env), { platform: 'darwin', appPath })).toEqual({
        sign: ['--force', '--deep', '--sign', '-', appPath],
        verify: ['--verify', '--deep', '--strict', appPath],
      });
    }
  });

  it('a release build is left to the packager\'s real signature', () => {
    for (const env of [{ ...CREDS, [RELEASE_FLAG]: '1' }, { [IDENTITY_VAR]: IDENTITY, [RELEASE_FLAG]: '1' }]) {
      expect(adhocResignArgs(darwin(env), { platform: 'darwin', appPath })).toBeNull();
    }
  });

  it('never signs with an identity, and does nothing off macOS', () => {
    const run = adhocResignArgs(darwin({ ...CREDS, [IDENTITY_VAR]: IDENTITY }), { platform: 'darwin', appPath });
    expect(run?.sign.join(' ')).not.toContain(IDENTITY);
    expect(adhocResignArgs(resolveSigningPolicy({ platform: 'linux', env: {} }), { platform: 'linux', appPath })).toBeNull();
  });
});

// ── Windows: Azure Trusted Signing (#2183) ───────────────────────────────────

const WIN_CREDS = {
  AZURE_TENANT_ID: '00000000-0000-0000-0000-000000000001',
  AZURE_CLIENT_ID: '00000000-0000-0000-0000-000000000002',
  AZURE_CLIENT_SECRET: 'fake-secret',
  TRUSTED_SIGNING_DLIB: 'D:\\a\\_temp\\trusted-signing\\client\\bin\\x64\\Azure.CodeSigning.Dlib.dll',
  TRUSTED_SIGNING_METADATA: 'D:\\a\\_temp\\trusted-signing\\metadata.json',
};
const win32 = (env: Record<string, string | undefined>) => resolveSigningPolicy({ platform: 'win32', env });

describe('Windows signs with Trusted Signing, under the same flag (#2183)', () => {
  it('names the variables', () => {
    expect([...WINDOWS_AUTH_VARS]).toEqual(['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET']);
    expect([...WINDOWS_SIGNING_VARS]).toEqual(['TRUSTED_SIGNING_DLIB', 'TRUSTED_SIGNING_METADATA']);
    expect(WINDOWS_TIMESTAMP_SERVER).toBe('http://timestamp.acs.microsoft.com');
  });

  it('credentials without the flag never sign, and say so', () => {
    const d = win32({ ...WIN_CREDS });
    expect(d.action).toBe('skip');
    expect(d.message).toMatch(/Trusted Signing credentials found/);
    expect(d.message).toContain('pnpm build:release');
    expect(win32({})).toEqual({ action: 'skip', message: undefined });
  });

  it('flag + everything → sign-windows, carrying the two paths', () => {
    const d = win32({ ...WIN_CREDS, [RELEASE_FLAG]: '1' });
    expect(d).toMatchObject({ action: 'sign-windows', dlib: WIN_CREDS.TRUSTED_SIGNING_DLIB, metadata: WIN_CREDS.TRUSTED_SIGNING_METADATA });
    expect(d.message).toMatch(/Trusted Signing/);
  });

  it('flag + anything missing → error naming exactly what is missing, never a quiet unsigned release', () => {
    const none = win32({ [RELEASE_FLAG]: '1' });
    expect(none.action).toBe('error');
    for (const k of [...WINDOWS_AUTH_VARS, ...WINDOWS_SIGNING_VARS]) expect(none.message).toContain(k);
    const partial = win32({ ...WIN_CREDS, AZURE_CLIENT_SECRET: '', [RELEASE_FLAG]: '1' });
    expect(partial.action).toBe('error');
    expect(partial.message).toMatch(/missing AZURE_CLIENT_SECRET\b/);
    expect(partial.message).not.toMatch(/missing [^.]*AZURE_TENANT_ID/);
  });

  it('Apple credentials mean nothing on Windows, and Trusted Signing ones nothing on macOS', () => {
    expect(win32({ ...CREDS, [RELEASE_FLAG]: '1' }).action).toBe('error');
    expect(darwin({ ...WIN_CREDS, [RELEASE_FLAG]: '1' }).action).toBe('error');
    expect(darwin({ ...WIN_CREDS }).message).toBeUndefined(); // not even the "found but ignored" line
  });

  it('Linux with the flag is still an error: nothing signs there', () => {
    const d = resolveSigningPolicy({ platform: 'linux', env: { ...WIN_CREDS, [RELEASE_FLAG]: '1' } });
    expect(d.action).toBe('error');
  });
});

describe('forgeSigningConfig for Windows (#2183)', () => {
  const entitlements = '/fake/build/entitlements.mac.plist';
  const signed = win32({ ...WIN_CREDS, [RELEASE_FLAG]: '1' });

  it('sign-windows → windowsSign for the packager and the Squirrel maker: dlib + metadata as an argument ARRAY, timestamped, sha256, verbose', () => {
    const c = forgeSigningConfig(signed, { entitlements });
    expect(c.osxSign).toBeUndefined();
    expect(c.osxNotarize).toBeUndefined();
    expect(c.windowsSign).toEqual({
      signWithParams: ['/dlib', WIN_CREDS.TRUSTED_SIGNING_DLIB, '/dmdf', WIN_CREDS.TRUSTED_SIGNING_METADATA],
      timestampServer: 'http://timestamp.acs.microsoft.com',
      hashes: ['sha256'],
      debug: true,
    });
  });

  it('a dlib or metadata path that is not there throws at config load, naming the variable', () => {
    const exists = (p: string) => p !== WIN_CREDS.TRUSTED_SIGNING_METADATA;
    expect(() => forgeSigningConfig(signed, { entitlements, exists })).toThrow(/TRUSTED_SIGNING_METADATA.*metadata\.json/);
    expect(() => forgeSigningConfig(signed, { entitlements, exists: () => true })).not.toThrow();
  });

  it('a macOS decision carries no windowsSign; skip carries neither', () => {
    expect(forgeSigningConfig(darwin({ ...CREDS, [RELEASE_FLAG]: '1' }), { entitlements }).windowsSign).toBeUndefined();
    expect(forgeSigningConfig(win32({ ...WIN_CREDS }), { entitlements }).windowsSign).toBeUndefined();
  });
});
