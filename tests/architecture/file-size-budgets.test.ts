/**
 * @vitest-environment node
 *
 * Ratcheted file-size budgets (#1854, epic #1855).
 *
 * Every large module in this codebase got large the same way: gradually, with
 * each addition individually reasonable. `graph/queries.ts` reached ~1,200
 * lines exactly as `indexers.ts` and the old `ipc.ts` did before it — nobody
 * ever added 600 lines, everyone added 30.
 *
 * This is deliberately NOT a blanket "no file over N lines" rule. That rule
 * produces artificial splits and a wave of `eslint-disable`, and it would fail
 * on 28 files today for no actionable reason. The point is the derivative, not
 * the absolute: a 1,178-line file that stays 1,178 lines is not today's
 * problem; one that reaches 1,300 is, and the moment to notice is the PR that
 * does it rather than the next architecture review.
 *
 * A budget is not a verdict on the file. Several of these are long because
 * they are honest catalogs — `shared/channels.ts` is a list of channel names,
 * and splitting it would make it worse. The claim is only that growing one
 * should be a line in a diff.
 *
 * ── When this fails ─────────────────────────────────────────────────────────
 * Two options, and picking between them is the entire value of the check:
 *
 *   1. Extract a seam. If the addition doesn't belong in the same file as the
 *      rest, this is the moment that's easiest to see.
 *   2. Raise the number in the same PR. Sometimes the file really is the right
 *      home and the seam doesn't exist yet. Saying so in the diff is fine —
 *      the check is asking the question, not forbidding the answer.
 *
 * Also noted in CLAUDE.md → Conventions → File-size budgets.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pasteStub } from '../helpers/paste-stub';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Only files above this earn a budget. Below it, size is nobody's business —
 * a 400-line file growing to 450 is just a file being edited.
 */
const THRESHOLD = 600;

/**
 * Baseline generated from the tree at #1854, not hand-typed: every `.ts` /
 * `.svelte` file under `src/` measuring more than THRESHOLD lines, with the
 * count it had that day.
 *
 * Sorted largest-first so the shape of the problem is readable at a glance.
 * Numbers here may go DOWN freely (lower the entry, or delete it once the file
 * drops under THRESHOLD) and may go UP only on purpose.
 */
/**
 * #2233 raised the four IPC-contract files (`channels.ts`, `ipc-contract.ts`,
 * `preload.ts`, `client.ts`) by 41 lines between them and lowered `menu.ts` by
 * 68. That direction is the intended one: the growth is five commands
 * acquiring the channel/contract/preload/client entries they should always
 * have had, in the files this header already calls honest catalogs, paid for by
 * taking the same commands out of a menu file that was executing them inline.
 */
const BUDGETS: Record<string, number> = { // +16: each day named from its content and each event by what it shows, described by its full date from the page's hidden list (WCAG 2.5.3, #2790); +4: `month` read by value and the page-turn effect keyed on the page number, so a graph refresh doesn't close the day list (#2742 follow-up); +6: #2704's export branch (`{#if exportMode}` → CalendarExportGrid) and its doc paragraph, merged with this; +40 past the 600 threshold (#2703): reschedule's wiring — the drag action, the choose-a-day mode on the grid's Enter/Escape/click, the move bar, the event menu's hooks, ⌘Z, and their styles. The logic lives beside it in calendar/ (event-drag.ts, reschedule-controller.svelte.ts, reschedule.ts, CalendarMoveBar.svelte); what's left is template and CSS that has to sit on the grid's own elements.
  // +1 for #2256: toggleCommandPalette on the ipc-wiring ctx.
  'src/renderer/App.svelte': 1883, // +9: the Mindmap view mode, a note as an editable map (#2965); -10: the per-note graph retired onto the graph tab's focus (#3056); +2: plugin app ops (open, reveal, run) (#2827); +17: plugin views in the palette and their tab, showing a sidebar's panel needs App's sidebar refs (#2640); +16: plugin command ops wiring (#2643); +5: plugin command keys and menu items (#2879); +3: a query view tab mounts with its source and saves its query (#2945); +2: the saved-query-as-view picker and its handler (#2948); +10: the whole-graph tab (#2958)
  // +32 for #2210 §3b: the shared wiki-link index and the comment explaining
  // why one index is safe for all three resolvers. Net code is SHORTER (two
  // duplicated file-array builds removed); the growth is the reasoning, which
  // is the part a reader needs to not re-split them.
  // +2 for #2210 §3c: `revision` threaded to `hydrateVegaBlocks` so a chart's
  // backing query is keyed per graph revision rather than re-run per render
  // tick, plus the comment saying why the argument is there.
  'src/renderer/lib/components/Preview.svelte': 1391, // +3: graph:mindmap and the :::mindmap block (#2966); +9: plugins' live blocks — resolved by name at render, hydrated, and re-rendered with Python's effect when a plugin is switched (#2641); +7: park live embeds before the {@html} swap, so a plugin frame in one isn't unloaded (hydrated-block-cache wrinkle 5); +3: the noteActions prop threaded to embedded views (#2774); +1: the card pass comes from the live-block registry (#2624); +6: the column is held by padding so a wide object view can break out, and the room it may take is observed (#2709) — the observer is preview/embed-resize.ts; // −45: a wiki-link's hover is the shared NoteHoverPreview, which owns its delay, grace and broken-link state (#2710); +9: charts take the theme's palette, and re-theme on a theme switch (#2522); +17: the onApplyEdit prop and installing the resize controller (#2666) — the controller itself is preview/embed-resize.ts; +4: re-draw remote images when the policy changes (#1332); +10: re-render when Python is turned on or off, so its cells gain or lose their ▶ (#2822)
  'src/renderer/lib/components/SourceDetail.svelte': 1346,
  'src/renderer/lib/components/SourcesPanel.svelte': 788, // −1: the due-date dialog's eyebrow became a subtitle (#3108);
  // Three changes stacked here: #2218 (PythonSettings doc + type), #2222
  // (sources.queueCounts signature + its why-comment) and #2220 (searchInNotes
  // returns a union, +1 export). 1360 is the three together, measured.
  // +2 for #2256: the onCommandPalette signature and its why-comment. #2268
  // predicted this: the IPC-surface files are budgeted and grow one line per
  // channel by construction, so a bump here is the expected remedy, not a
  // smell.
  'src/renderer/lib/ipc/client.ts': 1475, // +4: app.armSystemAudioLoopback and its doc (#2985); +3: supportsSystemAudio says why not, its type import (#2985); +2: conversations.branch (#2970); +5: onWait, cancel by conversation (#2969); +2: graph:mindmap and the :::mindmap block (#2966); -8: the per-note graph retired onto the graph tab's focus (#3056); +2: export:image, a graph saved as PNG / SVG (#2961); +2: the plugins' inspection checks (#2642); +2: the thoughtbase's (#2874); +1: a save's history cause (#2828); +7: plugins.runCommand (#2643); +5: plugins:approveCode (#2833); +2: menu:pluginCommand (#2879); +3: mcpServers:addRemote / updateRemote (#2891); +2: app.supportsSystemAudio (#2731); +6: app.start/stopSystemAudio + onSystemAudio (#2731); +9: queryViews.rows and its type imports (#2944); +1: expandNode takes the tags option (#2957); +2: graph.whole (#2958)
  'src/renderer/lib/stores/conversations.svelte.ts': 1452, // +12: a forking skill's tab opens on its fork, then its join (#2974); +37: Ask in parallel — the composer's message as several branches, run as the tab's turn (#2974); +6: a fork branch's drafts, questions and confirms shown in its parent's tab (#2973); +56: fork cards — the subscription's hooks, opening a branch in a tab live and settling it when the fork says, cards dropped with their tab (#2972); +33: branches — fork a tab under its parent and run its first turn, a parent's branches closed with it, a branch's outcome refreshed after each turn (#2970); +28: turns per conversation — chunks routed by id, the waiting state, Stop by id, a background reply named when it finishes (#2969); +4: carry a skill's user-turn material through open + /clear (#2438); +39: mcp_call confirmation card state, beside ask_user's (#2439); +26: turn start/settle screen-reader announcements (#2374); +28: conversation titles — rename, the titleChanged subscription, keepKnownTitle for the post-send reload race; +2: typing during a reply (#1744) — /clear refuses mid-turn, a restored message keeps the draft; +11: turnStartedAt for the turn-status clock (set at the three turn starts, cleared at the three settles); +2: approve comments name the broadcast that really happens (#2541); +4: clear / dismiss a drafted extension's card with its turn and tab (#2652)
  'src/renderer/lib/components/Editor.svelte': 871, // +4: Record Audio / Transcribe Recording context-menu wiring (#2428); +6: replaceRangeIfUnchanged for a plugin command (#2643); +7: Convert to View on a right-click inside a query list or table (#2947)
  'src/renderer/lib/stores/editor.svelte.ts': 1007, // +4: openGraph narrowed to a folder (#3109); +2: the Mindmap view mode, a note as an editable map (#2965); -21: the per-note graph retired onto the graph tab's focus (#3056); +1: type-view tabs carry a graph's edges and outside notes (#2960); +1: type-view tabs carry a kanban card order (#2922); +14: openPluginView, one tab per plugin global view, beside openNeighborhood (#2640); +1: DEFAULT_VIEW_LAYOUT from the view-layout registry (#2623); +1: type-view tabs carry a timeline range (#2607); +2: type-view tabs carry a kanban column order and Show empty columns (#2614); +1: type-view tabs carry a kanban groupBy (#2601); +1: type-view tabs carry a map style (#2665); +5: type-view tabs keyed by type + folder (#2531); +23: rescopeTypeView — widen a folder-scoped view, merging into an open one (#2532); +17: folder renames move scoped view tabs, beside applyRenameTransitions (#2535); +7: openQueryView, and openTypeView carrying a source (#2945); +34: openGraph / setGraphState for the whole-graph tab (#2958)
    'src/renderer/lib/components/right-sidebar/PropertiesPanel.svelte': 1150, // −96: declared-field + chip widgets extracted for the bulk editor (#2431); +8 (#2491): a committed edit fills the type's body placeholders in the same change; +75 (#2612): the Link attendees action (button, confirm, re-plan) — the instance fetch + matchers live in link-name-matchers.svelte.ts; +3 (#2635): a type no catalog defines gets UnknownTypeHead, which holds the hint
  // +29 for #2254/#2256: the DOCS_URL rationale (why Help pointed at the
  // repo's dev-docs folder and how the parity test keeps it honest) and the
  // Command Palette item, whose comment explains that adding the item IS the
  // documentation fix — Keyboard Shortcuts derives from this template.
  'src/main/menu.ts': 853, // +1: the Install 'minerva' Command item on Windows too (#1440); // +1: View ▸ Mindmap (#2965); +5: File → New Audio Recording (#2428); −174: menu commands moved onto the command registry (#2625); +8: a Saved Queries section per plugin (#2633); +6: plugin themes in View → Theme (#2787); +3: Python's kernel items only while the built-in Python plugin is on (#2822); +4: the menu bar's plugin commands (#2879); +3: Developer Tools on F12 off macOS, where its own key is Ingest URL's (#2986); +9: the update items in Help off macOS, shared with the app menu (#2184); +1: Open Saved Query as View… in Saved Queries (#2948); +1: View ▸ Graph of the Thoughtbase (#2958)
  'src/renderer/lib/components/sidebar/NotesPanel.svelte': 635, // the Notes tree, extracted from Sidebar.svelte (982 → 360) when the left sidebar became a panel registry (#2626)
  'src/renderer/lib/app/refactor-ops.svelte.ts': 654, // −270: the tag and property actions moved to note-action-ops.svelte.ts (#2783), which the sidebar and every view share
  // Raised again in #2208: the staleness check became two queries (sort a
  // two-variable projection, then fetch details for the survivors) plus the
  // GROUP BY/MIN that stops a note with two dc:modified values being reported
  // twice. Most of the addition is the comment explaining why the FASTER
  // shape — drop ORDER BY, keep LIMIT — is the wrong one.
  //
  // Raised twice in epic #2241 (826 → 865 in #2238, → 924 in #2240) and then
  // paid back in #2288, which moved `Inspection` to `shared/inspections.ts`
  // and took the seam both raises had pointed at: the per-project state now
  // lives in `graph/health-check-state.ts`. The type move was what unblocked
  // it — a state module importing `Inspection` from here while this imported
  // the state from there is a genuine cycle, and `no-cycles.test.ts` follows
  // type-only imports. Below 826 now, so the two raises are more than repaid.
  'src/main/graph/inspection-checks.ts': 614, // −10: unsupported claims and contradictions became SHACL shapes, parsed on first use (#2642); the checks + their registry, split out of health-checks.ts (836 → 234) when checks became a registry (#2627)
  'src/renderer/lib/components/ExportDialog.svelte': 720, // −1: no dialog eyebrow (#3108); // +9: the PDF style profile picker, remembered per thoughtbase; its field is PdfProfileField.svelte (#2429)
  'src/renderer/lib/components/ProposalsPanel.svelte': 638, // +12: announce approve/reject outcomes (#2374); +2: bare-key guard (#2377); +5: a plugin proposal's review, from proposals/plugin-review.ts (#2890); +5: the thoughtbase-guide marker, open by default (#2837)
  'src/renderer/lib/components/QueryPanel.svelte': 777, // +7: CM content a11y attrs + AA placeholder (#2375); +11: Open as view, beside the results (#2948)
  // +17 (#2491): the property card's "Also fills {{name}} in the note's body" line, its helper and style.
  'src/renderer/lib/components/conversations/DraftCards.svelte': 789, // +8: a fork branch's drafts — left out of the transcript's stack, shown under the branch's row (#2973); +6: the thoughtbase-guide marker, open by default (#2837)
  // +1 for #2256: the MENU_COMMAND_PALETTE channel / its MENU_COMMANDS entry.
  'src/shared/types.ts': 610, // -21: the per-note graph retired onto the graph tab's focus (#3056); +4: a saved type-view tab's graph edges and outside notes (#2960); over the threshold on day one (#2945): a query view tab's saved source, one line. The file is the shared catch-all for IPC-facing types; splitting it is its own change.; +5: neighbourhood tag nodes, the tags option, the edge kind doc (#2957); +21: WholeGraphNode / WholeGraphResult and the saved graph tab state (#2958)
  'src/shared/ipc-contract.ts': 792, // +1: app:armSystemAudioLoopback (#2985); +1: app:supportsSystemAudio's type import (#2985); +1: conversation:branch (#2970); +2: conversation:wait and its type import (#2969); +2: graph:mindmap and the :::mindmap block (#2966); -5: the per-note graph retired onto the graph tab's focus (#3056); +2: export:image, a graph saved as PNG / SVG (#2961); +2: the plugins' inspection checks (#2642); +2: the thoughtbase's (#2874); +1: a save's history cause (#2828); +1: plugins:runCommand (#2643); −4: the export group's type imported, not re-declared (#2648); +1: plugins:approveCode (#2833); +2: menu:pluginCommand (#2879); +2: mcpServers:addRemote / updateRemote (#2891); +1: app:supportsSystemAudio (#2731); +4: app:start/stopSystemAudio + the app:systemAudio event (#2731); +3: queryViews:rows and its type import (#2944); +2: graph:whole (#2958)
  // +1 for #2256: the MENU_COMMAND_PALETTE channel / its MENU_COMMANDS entry.
  'src/shared/channels.ts': 778, // +2: app:armSystemAudioLoopback (#2985); +2: conversation:branch (#2970); +2: conversation:wait (#2969); +2: graph:mindmap and the :::mindmap block (#2966); -5: the per-note graph retired onto the graph tab's focus (#3056); +2: export:image, a graph saved as PNG / SVG (#2961); +1: the plugins' inspection checks (#2642); +1: the thoughtbase's (#2874); +2: plugin session events (#2827); +2: PLUGINS_RUN_COMMAND (#2643); +2: plugins:approveCode (#2833); +2: menu:pluginCommand (#2879); +3: mcpServers:addRemote / updateRemote (#2891); +2: APP_SUPPORTS_SYSTEM_AUDIO and its comment (#2731); +4: APP_START/STOP_SYSTEM_AUDIO + APP_SYSTEM_AUDIO (#2731); +2: QUERY_VIEW_ROWS (#2944); +2: graph:whole (#2958)
  // +5 (#2494): both typed-note creation paths read the type's effective (inherited) template.
  'src/renderer/lib/app/note-ops.ts': 707, // +15: saveViewAsNote — "Save as note" writes a note with a live object-view embed (#2507)
  'src/renderer/lib/editor/formatting.ts': 668,
  // #2227: listTables went from a 2N per-table loop to a bounded column sweep
  // + batched, mtime-keyed count cache. Raised rather than extracted — the new
  // helpers read `TablesState`'s private maps, so a seam would mean exporting
  // `getState` and handing the module's internals to another file.
  // +4 for #2335: the DuckDB binding is reached through `main/duckdb-lazy.ts`
  // instead of a static import, so the 107MB native module leaves the
  // pre-window boot path. The extra lines are the lazy resolution and the
  // comment saying why the import looks indirect.
  'src/main/sources/tables.ts': 892, // +1: projectRelative import, CSV paths /-separated on Windows (#2989)
  // #2220 (601 → 633): the search callback grew a match cap, a generation
  // guard that drops superseded responses, and a truncation-aware status line.
  // Raised rather than extracted on purpose — all 32 lines are the one
  // `runSearch` closure plus the two constants it reads, and pulling a
  // three-field search controller into its own module to save 30 lines would
  // put the debounce, the generation counter and the rendering of their result
  // in two files. The seam worth taking here, if this file grows again, is the
  // ~250-line `<style>` block, not the logic.
  'src/renderer/lib/components/FindInNotesDialog.svelte': 633,
  // +1 for #2256: onCommandPalette passthrough.
  'src/preload/preload.ts': 675, // +1: app.armSystemAudioLoopback (#2985); +2: conversations.branch (#2970); +2: conversations.onWait and its type import (#2969); +2: graph:mindmap and the :::mindmap block (#2966); -4: the per-note graph retired onto the graph tab's focus (#3056); +1: export:image, a graph saved as PNG / SVG (#2961); +1: the plugins' inspection checks (#2642); +1: the thoughtbase's (#2874); +1: plugin session events (#2827); +2: plugins.runCommand (#2643); +1: plugins:approveCode (#2833); +1: menu:pluginCommand (#2879); +2: mcpServers:addRemote / updateRemote (#2891); +1: app.supportsSystemAudio (#2731); +3: app.start/stopSystemAudio + onSystemAudio, the tap helper (#2731); +4: queryViews.rows and its type import (#2944); +1: graph.whole (#2958)
  'src/main/ipc/register-conversation-drafts.ts': 579, // +2: approved drafts broadcast their moves + rewrites (#2541)
  // New entry in #2218, which took this file from 538 over the threshold.
  // The seam this check asks about was taken first: the deadline POLICY —
  // which cell to arm, when to disarm, when to escalate from interrupt to
  // kill — is `compute/cell-deadline.ts`, testable with fake timers and no
  // subprocess. What stayed here is the transport wiring it needs (the
  // pending-cell fields, the host adapter, the `done`/`exit` bookkeeping),
  // which has nowhere else to be, plus the `isDead` correction. Roughly
  // half the growth is comment: the head-of-queue rule and the `proc.killed`
  // trap are both things the next reader will otherwise rediscover the
  // expensive way.
  'src/main/compute/python-kernel.ts': 638, // +11: the kernel logs which OS sandbox it got, keeps it on its state, and under bubblewrap asks for and sends interrupts over stdin (#2186); #2555 shrank it; +env allowlist (#2560)
};

/** Source files this applies to: authored `.ts` / `.svelte` under `src/`. */
function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      // `.d.ts` files are hand-written ambient declarations for untyped deps,
      // not code with a design in it.
      else if (/\.(ts|svelte)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full);
    }
  };
  walk(path.join(ROOT, 'src'));
  return out;
}

/**
 * `wc -l` semantics for a newline-terminated file, and one more than `wc -l`
 * for a file without a trailing newline (which is the count a human reading
 * the file in an editor would give). Whichever it is, it has to be the SAME
 * function that generated the baseline, or every entry is off by one.
 */
function lineCount(text: string): number {
  if (text === '') return 0;
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines.length;
}

/**
 * Measured sizes for everything the budget map should cover: files currently
 * over THRESHOLD, plus every budgeted file even if it has since dropped below
 * — so a file that shrank reports its real new number instead of vanishing.
 */
function measured(): Record<string, number> {
  const sizes: Record<string, number> = {};
  for (const file of sourceFiles()) {
    const relative = path.relative(ROOT, file).split(path.sep).join('/');
    const count = lineCount(fs.readFileSync(file, 'utf-8'));
    if (count > THRESHOLD || relative in BUDGETS) sizes[relative] = count;
  }
  return sizes;
}

describe('file-size budgets (#1854)', () => {
  it('the scan still finds files — an empty walk would pass vacuously', () => {
    // A budget map compared against nothing agrees with nothing. Floors here
    // rather than an exact count, so ordinary churn doesn't flap.
    expect(sourceFiles().length).toBeGreaterThan(500);
    expect(sourceFiles().some((f) => f.endsWith('.svelte'))).toBe(true);
    expect(Object.keys(measured()).length).toBeGreaterThan(20);
  });

  it('no budgeted file grows', () => {
    const sizes = measured();
    const grown: string[] = [];
    const fresh: string[] = [];
    // Paste-ready BUDGETS lines (#2381).
    const grownLines: string[] = [];
    const freshLines: string[] = [];

    for (const [file, count] of Object.entries(sizes)) {
      const budget = BUDGETS[file];
      if (budget === undefined) {
        fresh.push(`  + ${file}: ${count} lines (no budget)`);
        freshLines.push(`  '${file}': ${count}, // <#issue: why this is one file>`);
      } else if (count > budget) {
        grown.push(`  + ${file}: ${budget} → ${count} (+${count - budget})`);
        grownLines.push(`  '${file}': ${count}, // +${count - budget}: <what grew> (#<issue>)`);
      }
    }

    if (grown.length > 0) {
      expect.fail(
        `File-size budget exceeded — the count went UP.\n\n${grown.join('\n')}\n\n` +
        'Two ways forward, and choosing is the point of this check: extract a seam (if the ' +
        'addition does not belong in the same file as the rest, now is when that is easiest to ' +
        'see), or raise the number in BUDGETS in this same PR because the file really is the ' +
        'right home. Both are fine. Neither happening silently is the goal.' +
        pasteStub('BUDGETS in this file, replacing each line if you are raising rather than extracting (append to any existing comment)', grownLines),
      );
    }

    if (fresh.length > 0) {
      expect.fail(
        `New file(s) over the ${THRESHOLD}-line threshold:\n\n${fresh.join('\n')}\n\n` +
        'Landing over the threshold on day one is the one case worth a second look, since ' +
        'nothing forced it to be one file. If it should be, add it to BUDGETS in this file at ' +
        'its current size and the ratchet takes over from there.' +
        pasteStub('BUDGETS in this file', freshLines),
      );
    }
  });

  it('a file that shrinks has its budget lowered', () => {
    const sizes = measured();
    const shrunk: string[] = [];
    const gone: string[] = [];
    const shrunkLines: string[] = [];

    for (const [file, budget] of Object.entries(BUDGETS)) {
      const count = sizes[file];
      if (count === undefined) gone.push(`  − ${file} (was ${budget}, no longer in src/)`);
      else if (count < budget) {
        shrunk.push(`  − ${file}: ${budget} → ${count} (−${budget - count})`);
        if (count >= THRESHOLD) shrunkLines.push(`  '${file}': ${count},`);
      }
    }

    if (shrunk.length > 0) {
      expect.fail(
        `File(s) got smaller — nice.\n\n${shrunk.join('\n')}\n\n` +
        `Lower the number in BUDGETS so the ratchet holds the new ground, or delete the entry ` +
        `outright if the file is now under ${THRESHOLD} lines. Otherwise the reclaimed space ` +
        'quietly becomes headroom for the next addition.' +
        (shrunkLines.length > 0
          ? pasteStub('BUDGETS in this file, replacing each line (keep any trailing comment)', shrunkLines)
          : ''),
      );
    }

    if (gone.length > 0) {
      expect.fail(
        `BUDGETS names file(s) that are not in src/ any more:\n\n${gone.join('\n')}\n\n` +
        'Moved or deleted? Either way, update the path or drop the entry so the map keeps ' +
        'describing the tree.',
      );
    }
  });
});
