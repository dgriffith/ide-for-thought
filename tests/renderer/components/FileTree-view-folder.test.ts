/**
 * @vitest-environment happy-dom
 *
 * The folder context menu's "View Folder as ▸" and "Show in Graph" (#3109):
 * the layouts that need no properties, each opening an inline query view over
 * the folder's notes whatever their type; and the whole graph narrowed to the
 * folder. Neither is offered for a note (a note has its own Show in Graph).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, within } from '@testing-library/svelte';
import type { NoteFile } from '../../../src/shared/types';
import { folderViewSource } from '../../../src/shared/views/folder-view';

const h = vi.hoisted(() => ({
  api: {
    notebase: { readFile: vi.fn().mockResolvedValue('') },
    shell: { revealFile: vi.fn(), openInDefault: vi.fn(), openInTerminal: vi.fn() },
    types: { list: vi.fn().mockResolvedValue({ types: [], errors: [] }), noteTypeMap: vi.fn().mockResolvedValue({}) },
  },
  openQueryView: vi.fn(),
  openGraph: vi.fn(),
  pluginOn: vi.fn(() => true),
  files: [] as NoteFile[],
}));
vi.mock('../../../src/renderer/lib/ipc/client', () => ({ api: h.api }));
vi.mock('../../../src/renderer/lib/stores/notebase.svelte', () => ({ getNotebaseStore: () => ({ get files() { return h.files; } }) }));
vi.mock('../../../src/renderer/lib/stores/editor.svelte', () => ({ getEditorStore: () => ({ openQueryView: h.openQueryView, openGraph: h.openGraph }) }));
vi.mock('../../../src/renderer/lib/stores/code-plugins.svelte', () => ({ codePluginsStore: { isOn: (id: string) => h.pluginOn(id) } }));

import FileTree from '../../../src/renderer/lib/components/FileTree.svelte';

const dir = (relativePath: string, children: NoteFile[]): NoteFile => ({ name: relativePath.split('/').pop()!, relativePath, isDirectory: true, children });
const note = (relativePath: string): NoteFile => ({ name: relativePath.split('/').pop()!, relativePath, isDirectory: false });

function setup() {
  h.files = [dir('plain', [note('plain/a.md'), note('plain/b.md')])];
  return render(FileTree, {
    files: h.files, activeFilePath: null, expanded: { plain: true }, selection: new Set<string>(), focusedPath: null, canPaste: false,
    onToggleDir: vi.fn(), onItemClick: vi.fn(), onNewNote: vi.fn(), onNewFolder: vi.fn(), onDelete: vi.fn(), onContextMenuTarget: vi.fn(),
    onRename: vi.fn(), onCut: vi.fn(), onCopy: vi.fn(), onPaste: vi.fn(), onMove: vi.fn(),
  });
}
const row = (c: HTMLElement, path: string) => c.querySelector<HTMLElement>(`[data-relative-path="${path}"]`)!;
const body = (c: HTMLElement) => within(c.ownerDocument.body);

afterEach(() => { cleanup(); h.openQueryView.mockReset(); h.openGraph.mockReset(); h.pluginOn.mockReset().mockReturnValue(true); });

describe('View Folder as ▸ on a folder of untyped notes (#3109)', () => {
  it('offers the layouts that need no properties, and opens the chosen one as a query view over the folder', async () => {
    const { container } = setup();
    await fireEvent.contextMenu(row(container, 'plain'));
    const menu = body(container).getByRole('menu', { name: 'View plain as' });
    expect(within(menu).getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['List', 'Table', 'Gallery']);
    await fireEvent.click(within(menu).getByRole('menuitem', { name: 'Gallery' }));
    expect(h.openQueryView).toHaveBeenCalledWith(folderViewSource('plain'), { layout: 'gallery' });
  });

  it('"Show in Graph" on a folder opens the whole graph narrowed to it', async () => {
    const { container } = setup();
    await fireEvent.contextMenu(row(container, 'plain'));
    await fireEvent.click(body(container).getByRole('button', { name: 'Show in Graph' }));
    expect(h.openGraph).toHaveBeenCalledWith({ folder: 'plain' });
  });

  it('isn\'t offered for a note', async () => {
    const { container } = setup();
    await fireEvent.contextMenu(row(container, 'plain/a.md'));
    expect(body(container).queryByText('View Folder as')).toBeNull();
  });
});
