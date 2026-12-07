/**
 * @vitest-environment node
 *
 * The Windows signing tool chain works on this machine (#2183): the signtool
 * that `@electron/windows-sign` bundles signs a PE with a throwaway
 * self-signed certificate, and Windows reads the signature back. Trusted
 * Signing itself can't run here (it needs the Azure account), so this proves
 * the half that release.yml's `windowsSign` relies on — the library, its
 * signtool, timestamping, the argument plumbing — not the certificate. The
 * release job's "Verify the Authenticode signatures" step covers that half.
 *
 * Windows only: `New-SelfSignedCertificate` and `Get-AuthenticodeSignature`
 * are Windows PowerShell. It reaches DigiCert's timestamp server (the
 * library's default), as the real build reaches Microsoft's.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WIN = process.platform === 'win32';
const ps = (script: string) =>
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf-8', timeout: 120_000 });

describe.skipIf(!WIN)('windows-sign signs a binary on this machine (#2183)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minerva-winsign-'));
  afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('a self-signed certificate signs a copy of an exe; the signature reads back with that subject', async () => {
    const appDir = path.join(dir, 'app');
    fs.mkdirSync(appDir);
    // A small PE that is certainly here. Signing it changes nothing but the copy.
    const sample = path.join(appDir, 'sample.exe');
    fs.copyFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe'), sample);

    const pfx = path.join(dir, 'test.pfx');
    ps(
      `$c = New-SelfSignedCertificate -Type CodeSigningCert -Subject 'CN=Minerva signing smoke test' -CertStoreLocation Cert:\\CurrentUser\\My -NotAfter (Get-Date).AddDays(1); ` +
      `$p = ConvertTo-SecureString 'throwaway' -AsPlainText -Force; ` +
      `Export-PfxCertificate -Cert $c -FilePath '${pfx}' -Password $p | Out-Null; ` +
      `Remove-Item $c.PSPath`,
    );
    expect(fs.existsSync(pfx)).toBe(true);

    const { sign } = await import('@electron/windows-sign');
    await sign({ appDirectory: appDir, certificateFile: pfx, certificatePassword: 'throwaway', hashes: ['sha256' as never] });

    const out = ps(`$s = Get-AuthenticodeSignature '${sample}'; "$($s.Status)|$($s.SignerCertificate.Subject)|$($s.TimeStamperCertificate.Subject)"`).trim();
    const [status, subject, timestamper] = out.split('|');
    // Not trusted (self-signed root), but present, ours, and timestamped.
    expect(status, out).not.toBe('NotSigned');
    expect(subject, out).toContain('CN=Minerva signing smoke test');
    expect(timestamper, out).not.toBe('');
  });
});
