<script lang="ts">
  /**
   * "View Folder as ▸" on a folder's context menu (#3109): every layout that
   * applies to notes with no properties (list, table, gallery), each opening
   * an inline query view over the notes under the folder, typed or not. The
   * typed shortcut beside it is `FolderViewObjectsMenu`; a folder's graph is
   * the whole graph's folder filter (FileTree's "Show in Graph").
   */
  import Icon from './Icon.svelte';
  import { getEditorStore } from '../stores/editor.svelte';
  import { codePluginsStore } from '../stores/code-plugins.svelte';
  import { layoutDef, layoutsFor } from '../../../shared/objects/view-layouts';
  import { folderViewSource } from '../../../shared/views/folder-view';

  interface Props {
    /** Project-relative folder; '' for the whole thoughtbase (the root menu). */
    folder: string;
    /** The view's title and the menu's accessible name — the folder path, or
     *  the thoughtbase's name for the root. */
    label?: string | undefined;
    /** Close the context menu once a view is opened. */
    onDone: () => void;
  }
  let { folder, label, onDone }: Props = $props();

  const editor = getEditorStore();
  // No type, no properties: the layouts whose rules hold anyway, minus a plugin's that is off.
  const layouts = $derived(layoutsFor({ typeId: '', properties: [], catalog: [], pluginOn: (id) => codePluginsStore.isOn(id) }));
</script>

<div class="submenu-item">
  <span class="submenu-trigger" tabindex="0" role="button" aria-haspopup="menu">View Folder as <Icon name="chevronRight" size={10} /></span>
  <div class="submenu" role="menu" aria-label="View {label ?? folder} as">
    {#each layouts as layout (layout)}
      <button role="menuitem" onclick={() => { editor.openQueryView(folderViewSource(folder, label), { layout }); onDone(); }}>{layoutDef(layout).label}</button>
    {/each}
  </div>
</div>

<style>
  /* Matches FileTree's own submenu (its rules are scoped there). */
  .submenu-item { position: relative; }
  .submenu-trigger { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 12px; font-size: 12px; color: var(--text); cursor: default; }
  .submenu-trigger:hover, .submenu-trigger:focus-visible { background: var(--bg-button); outline: none; }
  .submenu { display: none; position: absolute; left: 100%; top: 0; background: var(--bg-sidebar); border: 1px solid var(--border); border-radius: 6px; padding: 4px 0; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3); min-width: 140px; }
  .submenu-item:hover .submenu, .submenu-item:focus-within .submenu { display: block; }
  .submenu button { display: block; width: 100%; padding: 6px 12px; border: none; background: none; color: var(--text); font-size: 12px; text-align: left; cursor: pointer; }
  .submenu button:hover, .submenu button:focus-visible { background: var(--bg-button); outline: none; }
</style>
