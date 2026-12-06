/**
 * Direct handler tests for the six smallest IPC registrars (#1840).
 *
 * `tags`, `sites`, `git`, `views`, `clipper` and `app` are each under 50 lines
 * and were all in `KNOWN_UNTESTED`. They share a file because they share a
 * harness and none of them justifies its own: what's interesting about them is
 * mostly the project-scoping decision each handler makes, which is exactly what
 * CLAUDE.md's #1631 rules are about and exactly what nothing was checking.
 *
 * Each `describe` drives the real `register*()` with its domain module mocked,
 * and the project-scoping helpers reproduced (not stubbed away) so a handler
 * that swaps `withRootPath` for `withRootPathOr` — or drops the guard — fails
 * here rather than shipping.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const ROOT = '/vault';
type Handler = (event: unknown, ...args: unknown[]) => unknown;

/** What `rootPathFromEvent` reports; `null` models "no project open". */
let openProject: string | null = ROOT;

const { handlers, listeners, h } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  listeners: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  h: {
    // graph (tags)
    listTags: vi.fn(), notesByTag: vi.fn(), notesByTagPrefix: vi.fn(),
    sourcesByTag: vi.fn(), allTags: vi.fn(),
    // tag merge (#2430)
    previewTagMerge: vi.fn(), mergeTag: vi.fn(),
    persistIndexes: vi.fn(), broadcastRewritten: vi.fn(), broadcastSourcesChanged: vi.fn(),
    // privileged sites
    listSites: vi.fn(), addSite: vi.fn(), removeSite: vi.fn(),
    logoutSite: vi.fn(), openLoginWindow: vi.fn(),
    // git
    getStatus: vi.fn(), commitAll: vi.fn(),
    // clipper
    getClipperConfig: vi.fn(), setClipperEnabled: vi.fn(), regenerateClipperSecret: vi.fn(),
    getClipperInfo: vi.fn(), applyClipperConfigChange: vi.fn(),
    // menu (app)
    getMenuShortcuts: vi.fn(), setMenuThemeMode: vi.fn(), setMenuEditorState: vi.fn(),
    fromWebContents: vi.fn(),
    // system-audio tap (#2731)
    tapStart: vi.fn(), tapStop: vi.fn(),
    // system-audio support override (#2985); null = the real rule for this host
    systemAudioSupport: null as null | ((platform: string, release: string) => unknown),
  },
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: Handler) => { handlers.set(channel, fn); },
    on: (channel: string, fn: Handler) => { listeners.set(channel, fn); },
  },
  app: { getName: () => 'Minerva', getVersion: () => '2.0.0-test', getSystemLocale: () => 'en-DE' },
  BrowserWindow: { fromWebContents: (...a: unknown[]) => h.fromWebContents(...a) },
}));

// The real project-scoping semantics, not a stub: `withRootPath` throws with no
// project, `withRootPathOr` answers its fallback. A registrar that picks the
// wrong one is the bug class these tests exist to catch.
vi.mock('../../../src/main/ipc/helpers', () => ({
  rootPathFromEvent: () => openProject,
  withRootPath:
    <A extends unknown[], R>(fn: (rootPath: string, ...a: A) => R) =>
      (_e: unknown, ...args: A): R => {
        if (!openProject) throw new Error('No project open');
        return fn(openProject, ...args);
      },
  withRootPathOr:
    <A extends unknown[], R>(fallback: R, fn: (rootPath: string, ...a: A) => R) =>
      (_e: unknown, ...args: A): R => (openProject ? fn(openProject, ...args) : fallback),
  persistIndexes: (...a: unknown[]) => h.persistIndexes(...a),
  broadcastRewritten: (...a: unknown[]) => h.broadcastRewritten(...a),
  broadcastSourcesChanged: (...a: unknown[]) => h.broadcastSourcesChanged(...a),
  hooks: { marker: 'write-pipeline-hooks' },
}));
vi.mock('../../../src/main/tags/merge-tags', () => ({
  previewTagMerge: (...a: unknown[]) => h.previewTagMerge(...a),
  mergeTag: (...a: unknown[]) => h.mergeTag(...a),
}));

vi.mock('../../../src/main/graph/index', () => ({
  listTags: h.listTags, notesByTag: h.notesByTag, notesByTagPrefix: h.notesByTagPrefix,
  sourcesByTag: h.sourcesByTag, allTags: h.allTags,
}));
vi.mock('../../../src/main/project-context-types', () => ({
  projectContext: (rootPath: string) => ({ rootPath }),
}));
vi.mock('../../../src/main/privileged-sites', () => ({
  listSites: h.listSites, addSite: h.addSite, removeSite: h.removeSite,
  logoutSite: h.logoutSite, openLoginWindow: h.openLoginWindow,
}));
vi.mock('../../../src/main/git/index', () => ({ getStatus: h.getStatus, commitAll: h.commitAll }));
vi.mock('../../../src/main/clipper/clipper-config', () => ({
  getClipperConfig: h.getClipperConfig,
  setClipperEnabled: h.setClipperEnabled,
  regenerateClipperSecret: h.regenerateClipperSecret,
}));
vi.mock('../../../src/main/clipper/lifecycle', () => ({ getClipperInfo: h.getClipperInfo }));
vi.mock('../../../src/main/window-manager', () => ({ applyClipperConfigChange: h.applyClipperConfigChange }));
vi.mock('../../../src/main/system-audio-tap', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/system-audio-tap')>();
  return {
    ...real,
    createSystemAudioTaps: () => ({ start: h.tapStart, stop: h.tapStop }),
    systemAudioSupport: (platform: string, release: string) => (h.systemAudioSupport ?? real.systemAudioSupport)(platform, release),
  };
});
vi.mock('../../../src/main/menu', () => ({
  getMenuShortcuts: h.getMenuShortcuts,
  setMenuThemeMode: h.setMenuThemeMode,
  setMenuEditorState: h.setMenuEditorState,
}));

import { Channels } from '../../../src/shared/channels';
import { takeSystemAudioLoopbackArm, frameKey, _clearSystemAudioLoopbackArmsForTests } from '../../../src/main/system-audio-loopback';
import { registerTags } from '../../../src/main/ipc/register-tags';
import { registerSites } from '../../../src/main/ipc/register-sites';
import { registerGit } from '../../../src/main/ipc/register-git';
import { registerClipper } from '../../../src/main/ipc/register-clipper';
import { registerApp } from '../../../src/main/ipc/register-app';

registerTags();
registerSites();
registerGit();
registerClipper();
registerApp();

const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args);
const send = (channel: string, event: unknown, ...args: unknown[]) => listeners.get(channel)!(event, ...args);

beforeEach(() => {
  openProject = ROOT;
  vi.clearAllMocks();
});

describe('register-tags (#1840)', () => {
  const cases: Array<[string, unknown[], keyof typeof h]> = [
    [Channels.TAGS_LIST, [], 'listTags'],
    [Channels.TAGS_NOTES_BY_TAG, ['x'], 'notesByTag'],
    [Channels.TAGS_NOTES_BY_TAG_PREFIX, ['x/'], 'notesByTagPrefix'],
    [Channels.TAGS_SOURCES_BY_TAG, ['x'], 'sourcesByTag'],
    [Channels.TAGS_ALL_NAMES, [], 'allTags'],
  ];

  it.each(cases)('%s answers with an empty list and no graph read when no project is open', (channel, args, fn) => {
    // Every handler here is `withRootPathOr([])`, and that is the right call:
    // "no project" and "a project with no tags" both render as an empty panel,
    // so the fallback isn't an error wearing a value's clothes (#1631 rule 2).
    openProject = null;
    expect(call(channel, ...args)).toEqual([]);
    expect(h[fn]).not.toHaveBeenCalled();
  });

  it('scopes each read to the open project', () => {
    h.listTags.mockReturnValue([{ tag: 'a', noteCount: 1, sourceCount: 0 }]);
    expect(call(Channels.TAGS_LIST)).toEqual([{ tag: 'a', noteCount: 1, sourceCount: 0 }]);
    expect(h.listTags).toHaveBeenCalledWith({ rootPath: ROOT });

    call(Channels.TAGS_NOTES_BY_TAG_PREFIX, 'area/');
    expect(h.notesByTagPrefix).toHaveBeenCalledWith({ rootPath: ROOT }, 'area/');
  });
});

describe('register-tags — merge / rename (#2430)', () => {
  it.each([Channels.TAGS_MERGE_PREVIEW, Channels.TAGS_MERGE])(
    '%s throws with no project open rather than answering "nothing to merge"',
    (channel) => {
      openProject = null;
      expect(() => call(channel, 'ml', 'machine-learning')).toThrow(/No project open/);
      expect(h.previewTagMerge).not.toHaveBeenCalled();
      expect(h.mergeTag).not.toHaveBeenCalled();
    },
  );

  it('previews against the open project, writing nothing', async () => {
    const preview = { notes: 2, sources: 1, sourcesBodyOnly: 0, nestedTags: ['ml/nlp'], isRename: false };
    h.previewTagMerge.mockResolvedValue(preview);
    await expect(call(Channels.TAGS_MERGE_PREVIEW, 'ml', 'machine-learning')).resolves.toEqual(preview);
    expect(h.previewTagMerge).toHaveBeenCalledWith(ROOT, 'ml', 'machine-learning');
    expect(h.persistIndexes).not.toHaveBeenCalled();
    expect(h.broadcastRewritten).not.toHaveBeenCalled();
  });

  it('merges through the shared write hooks, then broadcasts the rewritten notes and persists once', async () => {
    const order: string[] = [];
    h.mergeTag.mockImplementation(() => { order.push('merge'); return Promise.resolve({ notePaths: ['a.md', 'b.md'], sourceIds: ['s1'], errors: [] }); });
    h.broadcastRewritten.mockImplementation(() => { order.push('rewritten'); });
    h.broadcastSourcesChanged.mockImplementation(() => { order.push('sources'); });
    h.persistIndexes.mockImplementation(() => { order.push('persist'); return Promise.resolve(); });

    const result = await call(Channels.TAGS_MERGE, 'ml', 'machine-learning');
    expect(result).toEqual({ notePaths: ['a.md', 'b.md'], sourceIds: ['s1'], errors: [] });
    expect(h.mergeTag).toHaveBeenCalledWith(ROOT, 'ml', 'machine-learning', { marker: 'write-pipeline-hooks' });
    expect(h.broadcastRewritten).toHaveBeenCalledWith(ROOT, ['a.md', 'b.md']);
    expect(h.broadcastSourcesChanged).toHaveBeenCalledWith(ROOT);
    expect(order).toEqual(['merge', 'rewritten', 'sources', 'persist']);
  });

  it('announces no source change when no source changed', async () => {
    h.mergeTag.mockResolvedValue({ notePaths: ['a.md'], sourceIds: [], errors: [] });
    h.persistIndexes.mockResolvedValue(undefined);
    await call(Channels.TAGS_MERGE, 'ml', 'machine-learning');
    expect(h.broadcastSourcesChanged).not.toHaveBeenCalled();
  });

  it('broadcasts nothing when the merge itself throws (an invalid name)', async () => {
    h.mergeTag.mockRejectedValue(new Error('"bad name" is not a valid tag name.'));
    await expect(call(Channels.TAGS_MERGE, 'ml', 'bad name')).rejects.toThrow(/not a valid tag name/);
    expect(h.broadcastRewritten).not.toHaveBeenCalled();
    expect(h.persistIndexes).not.toHaveBeenCalled();
  });
});

describe('register-sites (#1840)', () => {
  it('needs no project — privileged logins are per-machine', () => {
    // Deliberately unscoped: these persist to userData, not to a thoughtbase.
    openProject = null;
    h.listSites.mockReturnValue([{ id: 's1', domain: 'example.com' }]);
    expect(call(Channels.SITES_LIST)).toEqual([{ id: 's1', domain: 'example.com' }]);
  });

  it('passes the domain and optional label through to the store', () => {
    call(Channels.SITES_ADD, 'example.com', 'Example');
    expect(h.addSite).toHaveBeenCalledWith('example.com', 'Example');
    call(Channels.SITES_ADD, 'bare.com');
    expect(h.addSite).toHaveBeenLastCalledWith('bare.com', undefined);
  });

  it('delegates remove and logout by id', () => {
    call(Channels.SITES_REMOVE, 's1');
    expect(h.removeSite).toHaveBeenCalledWith('s1');
    call(Channels.SITES_LOGOUT, 's1');
    expect(h.logoutSite).toHaveBeenCalledWith('s1');
  });

  it('awaits the login window and resolves with nothing', async () => {
    h.openLoginWindow.mockResolvedValue('ignored');
    await expect(call(Channels.SITES_LOGIN, 's1')).resolves.toBeUndefined();
    expect(h.openLoginWindow).toHaveBeenCalledWith('s1');
  });
});

describe('register-git (#1840)', () => {
  it('reports "not a repo" rather than throwing when no project is open', () => {
    // A legitimate project-less answer: with nothing open there is nothing
    // under version control, which is what the status bar renders anyway.
    openProject = null;
    // The fallback is a plain value while the success path is a promise — the
    // handler's own type says `GitStatus | Promise<GitStatus>`. Electron wraps
    // either at the IPC boundary; a direct call sees the difference.
    expect(call(Channels.GIT_STATUS)).toEqual({ isRepo: false, branch: null, files: [] });
    expect(h.getStatus).not.toHaveBeenCalled();
  });

  it('delegates status to the git module for the open project', async () => {
    h.getStatus.mockResolvedValue({ isRepo: true, branch: 'main', files: [] });
    await expect(call(Channels.GIT_STATUS)).resolves.toMatchObject({ branch: 'main' });
    expect(h.getStatus).toHaveBeenCalledWith(ROOT);
  });

  it('throws on commit with no project — a write, not a query', () => {
    openProject = null;
    expect(() => call(Channels.GIT_COMMIT, 'msg')).toThrow('No project open');
    expect(h.commitAll).not.toHaveBeenCalled();
  });

  it('returns exactly the sha of the commit it made — no vestigial success flag (#2364)', async () => {
    h.commitAll.mockResolvedValue('abc1234');
    await expect(call(Channels.GIT_COMMIT, 'msg')).resolves.toEqual({ sha: 'abc1234' });
    expect(h.commitAll).toHaveBeenCalledWith(ROOT, 'msg');
  });

  it('rejects when the commit fails, rather than reporting a flag', async () => {
    h.commitAll.mockRejectedValue(new Error('nothing to commit'));
    await expect(call(Channels.GIT_COMMIT, 'msg')).rejects.toThrow('nothing to commit');
  });
});


describe('register-clipper (#1840)', () => {
  beforeEach(() => {
    h.getClipperConfig.mockResolvedValue({ enabled: true, secret: 'sec' });
    h.getClipperInfo.mockReturnValue({ port: 4321 });
  });

  it('reports a pairing code only when the server is actually running', async () => {
    await expect(call(Channels.CLIPPER_GET_STATE)).resolves.toMatchObject({
      enabled: true, running: true, port: 4321,
    });
    const running = await call(Channels.CLIPPER_GET_STATE) as { pairingCode: string | null };
    expect(running.pairingCode).toBeTruthy();

    // Enabled in config but not listening: a code the browser can't reach
    // would be worse than none, so it's null.
    h.getClipperInfo.mockReturnValue(null);
    await expect(call(Channels.CLIPPER_GET_STATE)).resolves.toMatchObject({
      running: false, port: null, pairingCode: null,
    });
  });

  it('withholds the pairing code when there is no secret yet', async () => {
    h.getClipperConfig.mockResolvedValue({ enabled: true, secret: '' });
    await expect(call(Channels.CLIPPER_GET_STATE)).resolves.toMatchObject({ pairingCode: null });
  });

  it('applies the lifecycle change before reporting the new state', async () => {
    const order: string[] = [];
    h.setClipperEnabled.mockImplementation(async () => { order.push('persist'); });
    h.applyClipperConfigChange.mockImplementation(async () => { order.push('apply'); });
    h.getClipperConfig.mockImplementation(async () => { order.push('read'); return { enabled: true, secret: 's' }; });

    await call(Channels.CLIPPER_SET_ENABLED, true);

    // Reading state before starting/stopping the server would report the old
    // `running` value — the flip the user just asked for, missing.
    expect(order).toEqual(['persist', 'apply', 'read']);
  });

  it('rotates the secret, restarts, and answers with the fresh state', async () => {
    await call(Channels.CLIPPER_REGENERATE_SECRET);
    expect(h.regenerateClipperSecret).toHaveBeenCalled();
    expect(h.applyClipperConfigChange).toHaveBeenCalled();
    expect(h.getClipperConfig).toHaveBeenCalled();
  });
});

describe('register-app (#1840)', () => {
  it('reports build metadata, falling back when the build-time defines are absent', () => {
    // `__APP_COMMIT__` / `__BUILD_DATE__` are injected by vite's `define`; in a
    // test (and in `pnpm dev`) they don't exist, and the About dialog should
    // say "unknown" rather than crashing on a ReferenceError.
    const info = call(Channels.APP_GET_INFO) as Record<string, string>;
    expect(info).toMatchObject({ name: 'Minerva', version: '2.0.0-test', commit: 'unknown', buildDate: 'unknown' });
    expect(info.node).toBe(process.versions.node);
  });

  it('exposes the menu shortcut reference', () => {
    h.getMenuShortcuts.mockReturnValue([{ label: 'Save', accelerator: 'CmdOrCtrl+S' }]);
    expect(call(Channels.APP_GET_SHORTCUTS)).toEqual([{ label: 'Save', accelerator: 'CmdOrCtrl+S' }]);
  });

  it('answers the OS locale with its region, for the Calendar week start (#2702)', () => {
    expect(call(Channels.APP_GET_SYSTEM_LOCALE)).toBe('en-DE');
  });

  it('answers whether this OS can record system audio, for meeting recordings (#2731), with the reason when not (#2985)', () => {
    // The rule itself is system-audio-tap's systemAudioSupport; here, only
    // that the channel answers it for the running platform.
    const support = call(Channels.APP_SUPPORTS_SYSTEM_AUDIO) as { supported: boolean; reason?: string };
    expect(typeof support.supported).toBe('boolean');
    if (!support.supported) expect(support.reason).toMatch(/system audio/i);
  });

  describe('the system-audio tap (#2731)', () => {
    function sender(id: number) {
      const once = new Map<string, () => void>();
      return { id, once: (ev: string, fn: () => void) => { once.set(ev, fn); }, fire: (ev: string) => once.get(ev)?.() };
    }

    it('starts a tap for the asking window and sends its PCM only there', async () => {
      const sent: unknown[][] = [];
      const win = { isDestroyed: () => false, webContents: { send: (...a: unknown[]) => sent.push(a) } };
      h.fromWebContents.mockReturnValue(win);
      h.tapStart.mockResolvedValue({ sampleRate: 48000, channels: 2 });
      const s = sender(3);
      await expect(handlers.get(Channels.APP_START_SYSTEM_AUDIO)!({ sender: s })).resolves.toEqual({ sampleRate: 48000, channels: 2 });
      const [owner, send] = h.tapStart.mock.calls[0] as [number, (c: Uint8Array) => void];
      expect(owner).toBe(3);
      const chunk = new Uint8Array(8);
      send(chunk);
      expect(sent).toEqual([[Channels.APP_SYSTEM_AUDIO, chunk]]);
    });

    it('stops on request, and when the window goes', async () => {
      h.fromWebContents.mockReturnValue({ isDestroyed: () => false, webContents: { send: () => {} } });
      h.tapStart.mockResolvedValue({ sampleRate: 48000, channels: 2 });
      const s = sender(4);
      await handlers.get(Channels.APP_START_SYSTEM_AUDIO)!({ sender: s });
      s.fire('destroyed');
      expect(h.tapStop).toHaveBeenCalledWith(4);
      h.tapStop.mockClear();
      await handlers.get(Channels.APP_STOP_SYSTEM_AUDIO)!({ sender: sender(5) });
      expect(h.tapStop).toHaveBeenCalledWith(5);
    });

    it('refuses a sender with no window', () => {
      h.fromWebContents.mockReturnValue(null);
      expect(() => handlers.get(Channels.APP_START_SYSTEM_AUDIO)!({ sender: sender(6) })).toThrow(/No window/);
    });
  });

  describe('arming loopback for a Windows meeting recording (#2985)', () => {
    afterEach(() => { h.systemAudioSupport = null; _clearSystemAudioLoopbackArmsForTests(); });

    it('arms the asking frame where loopback is the capture path', () => {
      h.systemAudioSupport = () => ({ supported: true, via: 'loopback' });
      handlers.get(Channels.APP_ARM_SYSTEM_AUDIO_LOOPBACK)!({ sender: { id: 1 }, senderFrame: { processId: 7, routingId: 8 } });
      expect(takeSystemAudioLoopbackArm(frameKey({ processId: 7, routingId: 8 }))).toBe(true);
    });

    it("refuses where system audio isn't loopback, so the arm can't widen getDisplayMedia elsewhere", () => {
      h.systemAudioSupport = () => ({ supported: true, via: 'tap' });
      expect(() => handlers.get(Channels.APP_ARM_SYSTEM_AUDIO_LOOPBACK)!({ sender: { id: 1 }, senderFrame: { processId: 7, routingId: 9 } })).toThrow(/loopback/);
      expect(takeSystemAudioLoopbackArm(frameKey({ processId: 7, routingId: 9 }))).toBe(false);
    });

    it('refuses a request with no frame', () => {
      h.systemAudioSupport = () => ({ supported: true, via: 'loopback' });
      expect(() => handlers.get(Channels.APP_ARM_SYSTEM_AUDIO_LOOPBACK)!({ sender: { id: 1 }, senderFrame: null })).toThrow(/No frame/);
    });
  });

  it('records the theme the renderer reports, for the native View menu', () => {
    send(Channels.MENU_REPORT_THEME, {}, 'dark');
    expect(h.setMenuThemeMode).toHaveBeenCalledWith('dark');
  });

  it('scopes reported editor state to the reporting window', () => {
    h.fromWebContents.mockReturnValue({ id: 7 });
    send(Channels.MENU_REPORT_EDITOR_STATE, { sender: 'wc' }, { hasNote: true });
    expect(h.setMenuEditorState).toHaveBeenCalledWith(7, { hasNote: true });
  });

  it('ignores state from a window that has already gone', () => {
    // The report can arrive after the window closed; a null lookup must not
    // become `setMenuEditorState(undefined, …)` on some other window's menu.
    h.fromWebContents.mockReturnValue(null);
    send(Channels.MENU_REPORT_EDITOR_STATE, { sender: 'wc' }, { hasNote: true });
    expect(h.setMenuEditorState).not.toHaveBeenCalled();
  });
});
