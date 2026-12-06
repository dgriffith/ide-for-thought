/**
 * @vitest-environment happy-dom
 *
 * The network toggle's platform line (#2186, #2187): Linux says the sandbox
 * removes loopback too; Windows says there is no OS sandbox yet; macOS says
 * nothing extra. The platform flags are mocked per test file, since the
 * component reads them at module load.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/svelte';

const flags = vi.hoisted(() => ({ IS_MAC: false, IS_WINDOWS: false, IS_LINUX: true, HAS_EMOJI_PANEL: false }));
vi.mock('../../../src/renderer/lib/utils/platform', () => flags);
vi.mock('../../../src/renderer/lib/stores/compute-languages.svelte', () => ({ computeLanguagesStore: { isRunnable: () => true } }));
vi.mock('../../../src/renderer/lib/ipc/client', () => ({
  api: {
    compute: {
      getPythonSettings: vi.fn(async () => ({ pythonPath: '', allowNetwork: false, cellTimeoutSeconds: 0 })),
      probePython: vi.fn(async () => ({ ok: true, version: '3.12', path: '/usr/bin/python3' })),
      browsePython: vi.fn(), setPythonSettings: vi.fn(async () => undefined), restartPythonKernel: vi.fn(),
      listConsent: vi.fn(async () => []), revokeConsent: vi.fn(), revealAuditLog: vi.fn(),
    },
  },
}));

import ComputeSettings from '../../../src/renderer/lib/components/ComputeSettings.svelte';

afterEach(() => { cleanup(); flags.IS_MAC = false; flags.IS_WINDOWS = false; flags.IS_LINUX = true; });

describe('the network toggle says what the OS sandbox does here', () => {
  it('Linux: bubblewrap removes the network, localhost included', async () => {
    const { findByTestId } = render(ComputeSettings, {});
    expect((await findByTestId('sandbox-note')).textContent).toMatch(/bubblewrap.*localhost/s);
  });

  it('Windows: no OS-level sandbox yet, the guard is in-process', async () => {
    flags.IS_LINUX = false; flags.IS_WINDOWS = true;
    const { findByTestId } = render(ComputeSettings, {});
    expect((await findByTestId('sandbox-note')).textContent).toMatch(/no OS-level sandbox.*inside the Python process/s);
  });

  it('macOS: nothing extra — Seatbelt matches the hint as written', async () => {
    flags.IS_LINUX = false; flags.IS_MAC = true;
    const { queryByTestId, findByText } = render(ComputeSettings, {});
    await findByText(/Allow network access for Python cells/);
    expect(queryByTestId('sandbox-note')).toBeNull();
  });
});
