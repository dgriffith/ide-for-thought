# The architecture ratchets

`tests/architecture/` holds the tests that check the **shape of the codebase**
rather than the behavior of any feature: import cycles, file sizes, config
loading, store ownership, CI workflow hygiene, whether a doc still matches the
code it describes. They run inside `pnpm test` like everything else, which is
the whole point — a detector that runs where someone is already looking fails
in front of a human, and one that runs on a schedule fails into a log
(`out-of-band-checks-notify.test.ts` is that lesson, ratcheted).

**Read the entry for the test that failed before you edit the test.** Almost
all of these are *budgets, not verdicts*: a committed baseline that may only
shrink, so the failure message is "you added a new one", not "this is
forbidden". Adding yourself to a baseline list is sometimes the right answer —
it is never the answer that needs no reason in the diff.

The **inventory** ratchets — a doc or list must name every X — end their
failure message with a `──── paste into … ────` block holding the missing entry
in the target's exact format, `<placeholders>` marking the prose only you can
write (#2381, via `tests/helpers/paste-stub.ts`). They most often fire after a
merge race between two PRs that each added an entry (#2348), where the fix
should be a paste. A new inventory ratchet should do the same.

CLAUDE.md documents about a dozen of these in the convention sections that
motivated them, and those sections carry the *why* at length. This file is the
complete inventory: one entry per test, what it enforces, what makes it fire,
what to do about it. `architecture-ratchets-doc.test.ts` keeps the two sides in
step — a new test in `tests/architecture/` with no entry here fails, and an
entry here naming a test that no longer exists fails too (#2262).

Written up as of 2026-10-13; 57 tests as of #3096.

---

## Layering and module structure

### `no-cycles.test.ts`

**No import cycle anywhere in `src/`** (#1847). Layer *directions* are eslint's
job (`shared ↛ main/renderer/preload`, `main ↛ renderer`, `renderer ↛ main`,
`cli ↛ renderer`); cycles are the orthogonal property, and nothing checked them
until this landed — a cycle *within* a layer (`llm/a → llm/b → llm/a`) passed
lint, `tsc` and the whole suite. It matters because the codebase leans on
acyclicity deliberately and says so in comments (`graph/indexers.ts` imports
`./state` and "never from `./index`, to keep the package acyclic";
`history/index.ts` spells out its one-way chain). Uses `dependency-cruiser`, not
a regex over import lines — it resolves tsconfig paths, extensionless imports,
`.svelte` files and type-only imports, because a cycle detector that silently
misses edges is worse than none, since it reads as a guarantee. **When it
fires:** it prints the chain that closes the cycle. Break the thinnest edge —
usually one import that shouldn't exist.

### `no-package-cycles.test.ts`

**No two-way dependency between `src/main/<package>` directories** (#2238).
The notch above `no-cycles`: collapse the module graph to packages and look for
mutual dependence. `graph ↔ notebase` was a real two-way package dependency
that `no-cycles` passed on, correctly — the three edges pointed at three
different files, so no *module* imported itself back. `KNOWN_PACKAGE_CYCLES` may
only shrink, and its entries are findings rather than noise: every one has a
thinner direction of one or two imports, so what a cycle reports is usually a
single misplaced module, not two subsystems grown together. Loose files directly
under `src/main/` are excluded — the composition root wires every package by
definition. **When it fires:** three ways out, in preference order — move a leaf
utility to `src/shared/` (which is lint-enforced pure, no Node builtins);
inject the collaborator instead of importing it; or move the file that is filed
under the wrong package. A cycle may also be *kept* deliberately
(`notebase ↔ sources` is), but the entry then needs a reason, not just a name.
See CLAUDE.md, *`graph/` does not import `notebase/`*.

### `graph-store-encapsulation.test.ts`

**The mutable rdflib `IndexedFormula` stays inside `src/main/graph/`** (#2234).
No module outside the package may name `GraphState` or reach `.store` on it.
Inside `graph/`, the indexers and query layer use `store` directly and that is
fine — a package working with its own data structure isn't a layering violation,
and the write guard at the `store.add`/`store.removeMatches` chokepoint already
covers every one of those writes. **When it fires:** put the operation *in*
`graph/` and export it, the way `materializeTypeClasses` was (it had been
writing the graph's internal store from `src/main/types/`). The one shape the
test honestly cannot catch is a bare `IndexedFormula` passed across the
boundary — lexically indistinguishable from the private scratch `$rdf.graph()`
that `sources/import-zotero-rdf.ts` legitimately builds.

### `project-state-registered.test.ts`

**Per-project state lives in a `createProjectStore` slot, not a module-level
`Map` keyed by `rootPath`** (#2240). A store self-registers, so
`disposeAllProjectStores` tears it down on the last window close without
`project-context.ts` naming your subsystem; a hand-rolled map opts out silently.
This is not a tidiness rule — `graph/health-checks.ts` had four, and
`lastResultsByProject` had no `.delete` anywhere, so closing a thoughtbase left
its whole inspection list resident and reopening served last session's findings.
A wrong answer, not just a leak. `KNOWN_UNREGISTERED` may only shrink; its
entries are torn down by an explicit call today, which is precisely the
arrangement that let the health-check maps go unnoticed. **When it fires:** use
`createProjectStore<T>({ dispose })`. Two details worth copying: a read must not
allocate a slot (`store.get(ctx)?.x ?? []`, not create-on-demand), and check
`store.get(ctx) === state` before firing a change event, since `dispose`
detaches state deliberately.

---

### `plugin-source-boundary.test.ts`

**A built-in plugin's view reaches only what an installed plugin could**
(#2828). Source in `plugins/<id>/` may import its own folder,
`/@minerva/plugin-api.js` (the API Minerva serves, never bundled), pure
modules from `src/shared/`, and npm packages — never `src/renderer/`,
`src/main/`, another plugin's folder, Node or Electron. A built-in plugin that
borrowed the app's stores would prove nothing about the API. **When it
fires:** reach it through the plugin API instead; if the API can't do it, that
is a gap to close in the API (`src/shared/plugins/api.ts`), for every plugin.

### `plugin-api-abi.test.ts`

**The plugin API package is exactly what `src/shared/plugins/api.ts` makes**
(#2826). `plugin-api/` — the runtime served to plugin frames at
`/@minerva/plugin-api.js`, its `.d.ts`, and `abi.json` — is generated from the
table the broker enforces, so the package plugins import can't drift from
what the host checks. It also fails when api.ts is malformed (a method that is
neither `<area>.<name>` nor a fork's `<slug>:<name>`, or one missing its
params or result), when the snapshot's version isn't `PLUGIN_API_VERSION`, or
when `plugin-protocol.ts` stops serving the generated file. **When it fires:**
run `node scripts/build-plugin-api.mjs` and read the diff. The script refuses
a breaking change without a major bump and an addition without a minor one
(those rules are tested in `tests/scripts/plugin-api-gen.test.ts`); bump the
version in api.ts, don't edit the generated files.

## Renderer data flow and UI

### `store-ownership.test.ts`

**Every `api.<domain>` with a mutating method has an owner under `stores/` or
`lib/app/`** (#1852) — the positive half of the renderer data-flow rule, whose
negative half is the eslint `no-restricted-syntax` denylist. A mutation may not
land only in `App.svelte`. This is the gap #1834 fell through: four mutating
channels shipped with no store, and the panel polled a timer instead of
listening for a change event. **When it fires:** add the store, don't add an
exception. Note what it *can't* tell you — it doesn't distinguish a real store
from a passthrough (that's the next test), and it says nothing about whether a
mutating channel ships a change event, which is a main-side question.

### `store-state-ownership.test.ts`

**Names every store that calls `api.*` but owns no `$state`/`$derived` of its
own** (#2051). `store-ownership` checks a mutation *has* an owner; this checks
the owner *owns something*. Two real stores proved the gap wasn't hypothetical —
`publish.svelte.ts` and `review.svelte.ts` are pure forwards whose own doc
comments say "Thin passthroughs", and they satisfy #1852 completely. It does not
ban the shape: a pure passthrough is legitimate when the calling component does
its own read-refresh, which is what every entry in the baseline relies on.
**When it fires:** either give the store the reactive state its callers are
hand-rolling, or add the entry with the reason — the baseline is a budget, and
each entry's string is the rationale a reviewer re-checks before a seventh one
lands.

### `ui-dialog-adoption.test.ts`

**A new `*Dialog.svelte` adopts the shared `ui/Dialog.svelte` shell** (#2047) —
backdrop, escape-to-close, focus trap, instead of hand-rolling each. #1888
introduced the shell and migrated 18 of 32 dialogs; unlike every comparable
migration in this repo it shipped with no fitness function, so the two shapes
could drift apart indefinitely rather than the holdout count shrinking toward
zero. `UNMIGRATED_BASELINE` names each holdout individually so a reviewer
re-affirms it rather than watching a count grow. A third assertion fails on
*stale* entries, so a migrated dialog has to be removed from the list. **When it
fires:** import `ui/Dialog.svelte`. If the dialog genuinely needs a custom
shell, add it with a reason.

### `html-sinks.test.ts`

**Every renderer `{@html …}` sink is a reviewed one** (#2563). `{@html}`
injects a string as markup, so anything a note, source, model or library wrote
reaching it is renderer XSS — and the renderer holds `window.api`. The test
keeps a `REVIEWED_SINKS` map of file → expression → why that input is safe
(DOMPurify, markdown-it `html: false`, or static), skipping comments. It fails
on a sink not in the map — including an existing one switched to a different
expression — and on a map entry whose sink is gone. `ComputeDraftCard`'s
safety-flag messages were the unsanitized one; they render as text now.
**When it fires:** render text instead, or route the input through
`sanitizeNoteHtml` / `sanitizeComputeOutputHtml`, then add the entry with its
reason.

### `argument-map-read-only.test.ts`

**The `:::argument` embed is a view of the graph and never mutates it** (#907) —
its files may call exactly `api.graph.query` and nothing else on the `api.*`
surface, and no method the data-flow rule classifies as a mutation. Reuses the
same lexical `api.<domain>.<method>(` scanner as the data-flow coverage tests
(`tests/helpers/renderer-api-surface.ts`) so "mutation" can't come to mean
something different here than elsewhere. **When it fires:** the embed is trying
to write. That's the acceptance criterion it was built against; route it
through a store and a proposal like any other write.

### `scoped-css-duplication.test.ts`

**No new byte-identical CSS rule body copied across component `<style>`
blocks** (#2101). Svelte scopes a component's styles to that component, so a
shared class name carries no CSS with it and each file restates the rule —
`CollectionsTree.svelte` and `ReadingQueueSection.svelte` had carried an
identical ~40-line `.coll-row` block. Only *byte-identical* bodies (selector and
declarations) count: two components that happen to both have a `.field` with
different CSS is not a bug. Baselines go down as well as up — centralizing a
shape asks you to lower its number so the win doesn't become headroom for the
next copy-paste. Lexical, not a CSS parser; a rule nested in `@media` folds the
condition into the "selector", which under-matches rather than false-failing.
**When it fires:** promote the shape to `global.css` (leaving genuinely
per-instance one-liners local), or make the copies diverge on purpose.

### `export-live-block-parity.test.ts`

**Everything the preview renders live has an export answer** (#2515, epic
#2508). Views, query blocks, mermaid, argument maps and saved cell outputs had
all exported as their raw source for as long as they'd existed, and hidden
fences were published verbatim, because nothing connected the preview's
live-rendering list to the export pipeline.

**Live-block kinds** (fences, `:::` directives, lone-link cards) are one list
since #2624: `LIVE_BLOCKS` in `src/shared/live-blocks.ts`, each kind with its
syntax and how an export answers it (`window`: drawn by the window with the
preview's own components; `main`: a main-process transform). Every side keeps
its half in a map typed by kind, so a kind without both halves **doesn't
compile**:
- the preview's fence renderers, directive rules and card pass;
- the window's `WINDOW_RENDERERS`;
- main's `MAIN_TRANSFORMS`.

The test checks those maps stay typed by kind, that every window kind is
extracted by its own syntax, and that every main kind's transform works (a
probe per kind).

For the rest of the preview's live rendering (the hidden-fence rule, the
query-block types, the markdown plugins `createPreviewMarkdown` installs, and
the `hydrate*` passes `Preview.svelte` runs), it reads the inventories out of
the source. Each must be classified in `PARITY` as one of:
- a **handler**, whose `holds()` checks the export side for real;
- a **gap**, naming its open issue;
- a **decision**, saying why the export deliberately differs (a flashcard
  shows its answer; local media becomes a link).

Stale entries fail too.

**When it fires:**
- **A new live-block kind:** register it in `LIVE_BLOCKS`, and the compiler
  names each half it still needs. A new main kind also needs a probe in the
  test.
- **A new plugin, query type or hydration pass shipped preview-only:** render
  it for exports, or classify it as a gap with an issue or a decision with a
  reason. Don't just add it to `PARITY` to go green.

### `command-registry.test.ts`

**Commands come from one registry** (#2625, epic #2622):
`src/shared/commands.ts`. Each command is declared once, with its id, title,
category and key. Depending on where it's used, it also declares palette
enablement, a menu label, tooltip and gate, or a CodeMirror `editor.key`.
Every surface places commands by id and runs them from one
`Record<CommandId, …>` in `app/command-keymap.ts`:

- the menu bar, with `command(id)`, sent as `menu:command`;
- the palette;
- the window keymap's `KEYMAP` rows in `keymap/handle-keydown.ts`;
- the editor's CodeMirror keymap, plus the formatting items of its
  right-click menu, through `EDITOR_COMMANDS`.

The types hold most of this. The test holds the rest: no argument-free
`send()` in `menu.ts`; every command with a `menu` shape placed somewhere;
every keymap row's command declaring a key; and **no two commands sharing a
key**. It compares menu, window and editor keys in one namespace, so
`Mod-k` and `CmdOrCtrl+K` count as the same key. Five clashes predated the
registry; #2758 cleared them, so `KNOWN_KEY_CLASHES` is empty and stays so.

**When it fires:**
- a bare `send()` → declare the command and place it with `command(id)`;
- an unplaced `menu` entry → place it, or drop the entry;
- a new clash → pick a free key.

### `extension-points-declared.test.ts`

**A new seam must be declared in the extension-point catalog** (#2621, epic
#2616). `src/shared/extensions/points.ts` is what the docs page, the graph and
the agents' tools are built from. A seam left out of it is a way to extend
Minerva that nobody can find without reading the source. The test scans `src/`
for two shapes:

- **Registries:** an exported `register*` that writes a module-level `Map`.
  It must be named by a point's contract or `registries`.
- **`.minerva/` children the code reads**, in the thoughtbase or the home
  directory. Each must be a point's `location`, or be listed in `NOT_A_SEAM`
  with its reason (the graph, the indexes, transcripts, settings files, the
  user's sources and assets).

`KNOWN_UNDECLARED` is shrink-only and starts empty. The test also fails on a
stale exemption.

**When it fires:**
- For a new contribution folder or registry, declare its point. A seam only
  built-ins use is declared as `rung: 'source'`. Then regenerate
  `docs/extension-points.md`.
- For new app state, add it to `NOT_A_SEAM` with the reason.

### `panel-registries.test.ts`

**Panel shells iterate their registry** (#2626, epic #2622). The left
sidebar's panels are `sidebar/panels.ts` (the Notes tree is
`sidebar/NotesPanel.svelte`), the right sidebar's are
`right-sidebar/panels.ts`, and the Settings dialog's sections are
`settings/sections.ts`. Each entry carries id, label, icon or
sub, group, component and `props(host)`, typed against the component. A
section that binds dialog state goes through a small adapter in `settings/`.
The shells used to name every panel twice: once in a table, once in an
`{#if active === '…'}` chain. The test fails on any comparison of the shell's
active id to a literal. **When it fires:** add the panel to its registry, and
give it an adapter if it needs a `bind:`.

### `view-layout-registry.test.ts`

**View layouts have one registry** (#2623, epic #2622):
`src/shared/objects/view-layouts.ts`. A layout used to be named in seven places
that had to agree by hand: two union types, a tab type, two components' local
unions, the embed parser's set and Save as note's name record. The test fails
on any line outside the registry that lists three or more layout ids, whether
as a union, an array, a set or a record keyed by them. It also fails on
dispatch: comparing a layout (`shown`, anything named `…layout`) against an id,
as `TypeView`'s `{#if}` chain and the export flags used to. What a layout *is*
belongs on its shared entry (`dated`, `grouped`). How it's *drawn* (component,
row order, Columns picker, row-menu move, export height) belongs on its entry
in `type-view/layout-renderers.ts`, an exhaustive `Record` and the one other
file allowed to name the ids. It also
requires every view-spec field to be classified as common or owned by a layout
(`specFields`), and every owned field to be real. **When it fires:** derive the
list (`ViewLayout`, `VIEW_LAYOUTS`, `layoutsFor`, `isViewLayout`, `layoutDef`)
instead of writing it out, and move a per-layout branch onto the layout's
registry entry. For a new spec field, add it to `COMMON_SPEC_FIELDS`
or to the `specFields` of the layout that reads it.

---

## Documentation parity

### `config-roots-doc.test.ts`

**`docs/config-roots.md` names every `userData/` config path built in
`src/main`** (#1853) — the original worked example of a doc checked against the
code, and the model for the two below. It covers root 1 only, because
`getPath('userData')` is the one machine-checkable spelling; `~/.minerva/` and
`<thoughtbase>/.minerva/` are still hand-maintained and can still drift. It
checks *presence*, not accuracy: a row whose description is wrong still passes,
because naming the file was the part actually being forgotten. **When it
fires:** add the row, and if the file holds a secret list it under "Secrets, at
a glance" too. A companion assertion fails on a call site written in a shape the
regex can't read, so an unreadable path can't quietly become an undocumented
one.

### `claude-md-accuracy.test.ts`

**Six CLAUDE.md claims checked against the code they describe** (#2257, #2258,
epic #2268): that the `pnpm lint` description matches whether `scripts/lint.mjs`
actually runs its checks in parallel; that every concrete repo path named in
CLAUDE.md, `docs/development.md` or this file exists on disk; that the dialogs
section points at the module where `showPrompt`/`showConfirm` are defined and
lists their real parameters; that the documented SPARQL prefix list equals
`STANDARD_PREFIXES`; that the integrity-query code block matches
`UNREVIEWED_LLM_WRITES_QUERY` modulo the `PREFIX` lines; and that the IPC-channel
recipe names every file a channel addition must touch — including the
`ChannelMap` entry and the two snapshots the old five-step version omitted
(#2258), backed by a check that `ipcMain.handle` still has exactly one call site,
which is what makes the `ChannelMap` step compile-blocking rather than advisory.
All six were wrong or incomplete
when the test was written, and the lint one is the epic's own worked example of
how fast this drifts: a PR titled *"docs: fix dev-doc lint-description drift"*
was obsoleted **49 minutes after merging** by a same-day change to the exact
thing it had just described, and stayed wrong for seven weeks in two documents.
**When it fires:** the code moved and a sentence didn't. Fix the sentence — or,
if the code regressed, fix the code; each assertion's message says which
direction it expects.

### `architecture-ratchets-doc.test.ts`

**This file has an entry for every test in `tests/architecture/`, and no entry
for a test that doesn't exist** (#2262). Bidirectional on purpose: forward, so a
new ratchet ships its own "what to do when this fires"; backward, so a deleted
or renamed test doesn't leave instructions pointing at nothing. **When it
fires:** add the section, keeping the `` ### `name.test.ts` `` heading shape the
test parses.

### `docs-parity.test.ts`

**Hand-maintained counts in the docs match the code that owns them** (#2255,
#2261) — typed link types, stock skills, user-manual pages, the Analysis menu's
size, the Settings dialog's tabs. Nine findings of the 2026-09-20 doc review
were this one shape: a document restates a number some file already owns
authoritatively, then drifts. `src/shared/link-types.ts` opens with *"To add a
new link type, add an entry here. Everything else derives from this list"* —
everything except the README, which said 11 against 12. "Nearly 50 skills"
against 56; `authoring-skills.md`'s "the Analysis menu has 20" against 29; and
`website/docs/_content/settings.html` carried **four different counts of the
same thing** against a real 16. Every assertion computes the expected value from
`src/` and scrapes the actual one out of literal prose, and each scrape is
asserted to have matched *before* its value is compared — a parity test that
derives both sides from one place passes vacuously and forever. **When it
fires:** update the number in the document; if the sentence was reworded so the
scrape stopped matching, fix the pattern in the same PR rather than deleting the
assertion, or the count silently stops being checked.

### `cli-docs-parity.test.ts`

**`docs/cli.md` and the CLI's own `--help` name every command the dispatch
table runs** (#2263), plus every tool the MCP server exposes. Three places have
to agree — the `switch (args.command)` in `src/cli/run.ts` (what runs), the
`HELP` string above it (what `--help` prints), and the doc (what a reader is
told) — and two of the three are hand-maintained prose about the first. Both had
drifted: `grep` and `eval` were implemented and missing from the doc's command
table, the MCP tool list named 7 of 8, and the doc still called MCP "the
forthcoming MCP subcommand" forty lines after documenting it as shipped (a
separate assertion now fails on that phrasing). It checks that each command is
*named*, not that what is said about it is true. **When it fires:** add the row
to `docs/cli.md` and the line to `HELP`. An anchor test fails loudly if the
shapes it parses stop being found, so a refactor of the dispatch can't quietly
switch the check off.

### `docs-url.test.ts`

**Help → Documentation points at the user manual, and the Command Palette is a
real menu item** (#2254, #2256). `DOCS_URL` pointed at the repository's
*developer* docs folder — a GitHub file listing of `releasing.md`,
`packaging.md` and friends — while the actual 118-page manual built from
`website/docs/` had no route from the app at all. It was wrong because it was
written down **nowhere**: no second copy existed for anyone to keep the first in
step with. So the URL is recorded in `docs/releasing.md` beside the deploy-script
row and the two copies check each other, and further assertions pin it under the
host that serves the built site and confirm the manual it names is the one this
repo builds. The Command Palette half checks the item is in the template, on the
accelerator the renderer actually binds, and dispatches a channel rather than
doing work inline (#2233). **When it fires:** change both copies of the URL, or
add the menu item back. What it cannot do is confirm the site is *up* — that
needs a network call, which doesn't belong in a unit suite.

### `authoring-types-doc.test.ts`

**`docs/authoring-types.md` names every key, property type and prefix the type
format actually supports** (#2265). The `.md`-with-frontmatter object-type
format had no documentation outside its parser: `externalClass:` — the #2036 key
that makes `type: claim` answer a query about `thought:Claim` — appeared in zero
files under `docs/` or `website/docs/`. Five inventories, each read from its own
authority: the frontmatter keys `types/parse.ts` reads, the per-property keys,
`PROPERTY_TYPES`, `STANDARD_PREFIXES`, and the stock type files. The prefix list
is the load-bearing one — it's the closed set a CURIE can resolve against, and
the one thing a type author cannot discover by experiment, because an
unrecognized prefix fails **silently**. **When it fires:** document the new key
or prefix in the same PR that adds it.

### `thought-ontology-doc.test.ts`

**`docs/thought-ontology.md` names every class, property and individual the
thought ontology declares, and names nothing it doesn't** (#2264).
`ontology-thought.ttl` was the best-commented artifact in the repository and the
least discoverable — 92 classes and 104 properties, every one carrying an
`rdfs:comment`, with not one inbound prose reference. Bidirectional, and the
sibling division is deliberate: `ontology-terms.test.ts` scans `src/` and asks
whether the code names an undeclared term; this scans one doc and asks both
directions, because a confident document describing an ontology that has moved
on is the other failure mode. Direction 2 checks presence, not accuracy — the
alternative would duplicate the Turtle byte for byte or be unfalsifiable.
**When it fires:** add a class to the overview, or fix the CURIE you invented in
prose. It covers `ontology-thought.ttl` only; `ontology.ttl` has no prose
overview yet.

### `mcp-servers-doc.test.ts`

**The MCP Servers settings page names every transport and every connection
status the code actually has** (#2259). The page documents Minerva as an MCP
*client* — consuming third-party servers — and two of the things it tells a
reader are facts the code already owns: the configurable transports
(`shared/mcp-servers.ts`) and the connection states a row can show
(`McpServersSettings.svelte`). A new transport or a sixth status would ship
with the page still listing the old set, and nothing would say so; the page
would simply be wrong, confidently, in the one place a confused reader goes.
Further assertions keep it *reachable* (named on the settings page, listed in
`_nav.json`) and keep the cross-link to `connecting-mcp.html`, which is the
confusion it exists to fix — before #2259 the only page mentioning MCP
described the opposite direction, Minerva as a *server*. **When it fires:** add
the transport or status to the page. Presence and spelling, not accuracy — a
status whose description is wrong still passes, because naming every state is
the part that drifts.

### `ontology-terms.test.ts`

**Every `thought:X` / `minerva:X` named anywhere in `src/` is declared in
`ontology.ttl` or `ontology-thought.ttl`** (#2230) — prose, skill bodies and
`THOUGHT('x')` call sites included. Both files are parsed, which matters beyond
tidiness: `describe_graph_schema` hands them to the LLM verbatim and tells it
the contents are authoritative before it writes SPARQL, and nothing checked that
claim until this test — `ontology.ttl` had been shipping *unparseable* (a stray
`;x`) for an unknown length of time, with ~17 load-bearing predicates
undeclared. **When it fires:** add the term to the ontology in the same PR.

It also fails when one term is **declared twice with contradictory meanings**
(#2345) — two different `rdfs:range`s, domains, labels or comments for a single
IRI. `thought:archivedAt` was a source's archival-copy PATH (`xsd:string`) in
one declaration and a conversation's archival TIMESTAMP (`xsd:dateTime`) in
another, both live, both written by real code. That is worse than an undeclared
term: the schema handed to the LLM as authoritative asserts two incompatible
things, so a `FILTER(?archivedAt > "…"^^xsd:dateTime)` silently drops or admits
rows depending on which side wrote them. **When that half fires:** one of the
two meanings needs its own predicate — renaming the side with fewer writers is
usually right.

What it does **not** check: the reverse direction (a declared term nothing uses
is normal for vocabulary authored by hand), or whether a term's
`rdfs:domain`/`rdfs:range` match how the code *uses* it — only that the ontology
does not contradict itself.

---

## Size, coverage and anti-pattern budgets

### `file-size-budgets.test.ts`

**A committed `path → line count` map for every `src/` file over 600 lines,
failing when a listed file grows** (#1854). Deliberately not a "no file over N
lines" rule — the point is the derivative. A 1,178-line file that stays 1,178
lines is not today's problem; one that reaches 1,300 is. Shrinking also fails,
asking you to lower the number (or drop the entry once under 600) so reclaimed
space doesn't quietly become headroom. **When it fires** you have exactly two
moves, and picking between them is the whole value of the check: extract a seam
if what you added doesn't belong in that file, or raise the number in the same
PR and say so in the diff. Some files grow by construction — the four IPC-surface
files gain a line per channel — and raising those is routine.

### `posix-relative-paths.test.ts`

**Project-relative paths are `/`-separated on every OS** (#2989). `path.relative`
and slicing a root off an absolute path speak the platform separator, so on
Windows they say `notes\a.md` — and Minerva stores, compares and emits
relative paths as POSIX (graph IRIs, the search index, history keys, publish
plans and their `private/**` exclusions). The first Windows run (#2180) found
private notes in an export plan this way.

**When it fires:** `src/main` gained a bare `path.relative(` or a
`.slice(root.length + 1)` outside the `ALLOWED` files. Produce the path with
`projectRelative(root, abs)` (`src/main/path-containment.ts`). Only a native
relative path that is never stored or emitted — an `isUnder`-style check, or
one already made `/`-separated — belongs in `ALLOWED`, with its reason.

### `pattern-ratchets.test.ts`

**Per-file counts of seven known-bad shapes, which may go down and may not go
up** (#1848): `catch { return [] | null | … }` swallows, `.catch(() => …)`
swallows, `withRootPathOr(null, …)`, `withRootPathOr(false, …)` boolean
overloads, `withRootPathOr(undefined, …)`, in-band `error?` on an otherwise
normal payload, and a raw `writeFile*` of JSON (#2369) — a store a crash can
leave truncated, where `writeJsonFileAtomic` / `writeJsonFileAtomicSync` in
`config/json-file.ts` would not. That last one counts a call whose own argument
list holds `JSON.stringify(` or a `'….json'` literal, which is what keeps
exports (pre-rendered contents) and `notebaseFs.` note writes out of it. Written because prose doesn't fail a build and it showed:
CLAUDE.md's migration backlog moved by one item in three weeks while brand-new
code introduced two fresh instances of the very shapes it names. Nothing here
claims every listed site is wrong — several are deliberate. Lexical scanning, so
it *undercounts* (a `console.warn` before the empty return isn't matched, nor a
swallow written across an intermediate variable); the blind spots are listed in
the file's own header rather than discovered later. **When it fires:** write the
code the way CLAUDE.md's *IPC error handling* section describes — throw, or
return a discriminated union — rather than raising the budget; for the JSON-write
count, route the store through the atomic writer (its `{ indent,
trailingNewline }` options keep an existing file byte-identical).

### `coverage-floor-enrollment.test.ts`

**Every directory directly under `src/main/` is matched by some threshold key in
`vitest.config.mts`** (#2239). CLAUDE.md's LLM/Graph review checklist asks
whether a new module is covered by a threshold; that was a good question with no
way to answer it, and the answer was *no* for fifteen subsystems — including a
2,977-line hand-rolled MCP protocol implementation with a full OAuth 2.1 flow —
all sitting under the 45%-lines global backstop, which is a net against
wholesale collapse and not a per-area gate. A low bar on purpose, and the header
is precise about what it does *not* check: calibration (a floor of `lines: 1`
passes) and nested subtrees. **When it fires:**
add an entry, measured — 3-5 points below the real number for a larger tree,
8-10 for a single-file one where one new file swings the aggregate.

**Loose `src/main/*.ts` modules of 150+ lines need an exact per-file key**
(#2368). The directory rule left them invisible: `menu.ts` (985 lines) sat at
36% lines and `window-manager.ts` at 61% under the 45% backstop alone. Below
150 lines the loose files are re-exports, the `ipc.ts` orchestrator and small
shims, where a per-file floor is noise; 150 rather than 200 is what caught
`maintenance-commands.ts` (0% until #2407 tested it directly and gave it a
floor). A `KNOWN_UNENROLLED` list holds the files over the line with no floor,
each with a reason — today only `main.ts` (the Electron entry, guarded
structurally by `startup-window-not-gated.test.ts`). It may
only shrink: a listed file that gains a floor, drops under the line or is
deleted fails until the entry is removed. **When it fires:** measure the file
and add a `'src/main/<file>.ts'` entry ~8-10 below its numbers; listing it
instead needs a reason in the diff.

It also pins that **CI evaluates the floors before the merge, not after**
(#2359, #2432): `ci.yml`'s `coverage` job must run `pnpm coverage` with no
`if:` on the step or the job, and `coverage` must be a required context in
`.github/rulesets/main.json`. #2359 had moved coverage to main-only pushes;
#2432 then merged green, dropped a file under its floor and left main red for
three commits, which blocks releases (#2371). A parallel job on a public repo
costs no minutes and roughly nothing on the critical path, so the post-merge
trade-off is gone. **When that fires:** remove the `if:` that skips an event,
restore the step, or re-add `coverage` to `required_status_checks` (and
re-apply the ruleset).

---

## Test-suite hygiene

### `test-isolation.test.ts`

**`isolate: false` stays off** (#2248). Vitest prints "at least ~14.01s faster
with isolate: false" at the end of every local run; it is an inviting suggestion
and it is wrong for this suite, which is genuinely filesystem- and
process-stateful (chokidar watchers, DuckDB handles, Python kernels, a real temp
project per test, module-level `createProjectStore` singletons living for a
worker's lifetime). Dropping isolation leaks all of that between files and
produces order-dependent failures nobody can attribute — the worst flake to
inherit for ~14 seconds of a ~9-minute run. Not a claim the settings are optimal
forever: a claim that turning isolation off is a decision, not a speed-up.
**When it fires:** you changed the setting. Bring the analysis, and update this
test in the same PR — that is what it's for.

### `waitfor-must-be-awaited.test.ts`

**Coverage for the `waitFor(...)`-must-be-awaited eslint rule** (#1947). An
unawaited `waitFor(() => expect(...))` lets the test function return — and be
marked passed — before the assertion ever observes the state it waits for.
`expect.assertions(n)` was tried and rejected: `waitFor` invokes its callback
once per retry tick, so an exact count is flaky by construction (measured: 7
ticks for a condition resolving after 30ms on a 5ms interval), and
`expect.hasAssertions()` misses the bug entirely because the first synchronous
check ticks the counter even when the call is never awaited. The fix is a
`no-restricted-syntax` rule; this test **extracts that real rule config** out of
`eslint.config.mjs` and runs it against fixtures, so a future edit weakening the
selector fails here rather than silently reopening the hole. **When it fires:**
either you weakened the rule, or the config's shape changed and the extractor
can't find the `tests/**/*.ts` block.

### `graph-tests-use-temp-project-fixture.test.ts`

**No file in `tests/main/graph/` hand-rolls `mkdtempSync`** (#1902) instead of
`useGraphProject()` / `makeGraphProject()` / `useTempDir()` from
`tests/helpers/temp-project.ts`. 51 of 56 files carried the same
`mkdtempSync → projectContext → initGraph → afterEach rm` boilerplate; that got
fixed in one pass, and this is what stops it drifting back one file at a time.
Six benchmarks and `tutorial-thoughtbase-staleness.test.ts` are exempt with
stated reasons — the fixture's per-test lifecycle genuinely doesn't fit them.
The list may only shrink. **When it fires:** convert the new test to the
fixture. Adding an entry is not the intended way to change this file.

### `llm-tests-use-temp-project-fixture.test.ts`

**The same, for `tests/main/llm/`** (#1996) — the largest directory still
hand-rolling the pattern when #1902 landed. `EXEMPT` is empty today: every file
that needed a temp dir fit one of the three fixture shapes. **When it fires:**
same answer as the sibling. If a file genuinely can't fit (mirroring the
bench/`beforeAll` exceptions documented there), add it with a one-line reason.

### `e2e-launch-hygiene.test.ts`

**Every e2e spec boots Minerva through `tests/e2e/helpers/launch.ts`** (#1928).
`smoke.spec.ts` called `electron.launch` with no `--user-data-dir`, so it ran
against the developer's real Electron profile — writing `Preferences` and
`Session Storage` on the way out, and turning its own "a fresh launch yields the
Open Thoughtbase shell" premise into a race against session restore that it
happened to win. Eight sibling launch sites got it right; the ninth was
invisible, green in CI (empty profile) and green locally (the assertion lands
before restore completes). *A convention that eight of nine call sites follow is
not a convention, it's a coincidence.* `launchMinerva` makes `userDataDir`
required so omitting it is a type error; this closes the other route, where a
new spec reaches for `electron.launch` and never learns the helper exists.
It also holds the teardown half (#2458): every spec that launches Minerva
closes it with `closeMinerva` (a bare `app.close()` has no timeout and hung a
CI job's worker teardown), imports `test` from `tests/e2e/helpers/test.ts`
(whose fixture kills whatever a timed-out test left running), and calls the
`MINERVA_E2E` hooks through the bounded `seedProposal` / `ingestSource`.
And it holds HOME isolation (#2466): the credential-scrubbed env still carried
the real `HOME`, so a local run read the developer's `~/.minerva/` — user
skills, menu config, and `mcp-servers.json`, whose servers the app spawned
(an `npx github:…` download per launch on the maintainer's machine). Every
launch gets `minervaEnv(isolatedHome(userDataDir), …)`, and no spec may build
an env from `scrubbedEnv()` directly.
And it holds AppKit's window restoration off: both launch paths pass
`APPKIT_LAUNCH_ARGS` (`-ApplePersistenceIgnoreState YES`, argument domain only).
Without it, an earlier killed launch of the same bundle can make macOS show its
"reopen windows?" crash prompt — a modal on the main thread before Electron is
ready, which nobody on a runner answers. Three launches in one CI run hung
there (#2866's e2e).
**When it fires:** use the helper — `launchMinerva`, or `minervaEnv(home, …)`
with a temp HOME for a process a spec spawns itself (`cli-packaged.spec.ts`).

### `embedding-model-gate.test.ts`

**Under CI, the embedding model files the fetch script promises are actually on
disk and hash-correct** (#1925). Four test files gate on
`haveModel = fs.existsSync(...)` and skip when the `.onnx` weights are missing —
right for an offline dev checkout, but skip is silent, and nothing distinguished
"chose not to run this" from "should have run this and something broke". Seven
tests were silently skipping in CI because `fetch:model` was wired to
`predev`/`prebuild` only; it is now `pretest`/`precoverage` too, and this is the
backstop against that regressing. (The header also records that the original
review's count of 12 was wrong and the true number is 7 — `wordpiece.test.ts`
gates on a committed `tokenizer.json`, so it was never actually skipping.) Off
CI it only checks the four gate sites still exist and still gate on
`haveModel`. **When it fires in CI:** the `pretest` hook stopped firing or the
fetch script started failing soft.

---

## Startup and runtime cost

### `startup-window-not-gated.test.ts`

**No `await` runs before `createWindow()` in `main.ts`** (#2223).
`registerSkillsAtStartup()` used to sit there — ~50ms of stock-skill parsing in
front of the one step that produces something for the user to look at, behind a
comment ("before any menu is built") that was true of the *menu*, which is built
after. Structural rather than a boot-timing assertion on purpose: "how many ms
did startup take" on a loaded dev box measures the box, while "no `await` before
`createWindow`" is a property of the file that holds identically on every
machine — and it catches the general case, so the next subsystem that wants to
load something at startup gets stopped whether or not it is skills. The other
half of the original comment is asserted too: skills must still be registered
before `buildMenu`, or the Learning / Research / Analysis menus come up empty.
**When it fires:** move the work after `createWindow`, or behind a lazy load.

### `lazy-boot-modules.test.ts`

**The expensive modules stay off the boot path** (#2335) — `@duckdb/node-api`,
`@comunica/query-sparql-rdfjs`, and the three vendor LLM SDKs. `main.ts` pulls
its whole dependency graph at module scope, and the heaviest single edge was a
native binding reached for a `before-quit` handler: `libduckdb.dylib` is 107MB
packaged and a cold import measures 2,896ms, ahead of `@comunica` at 732ms and
`openai`/`@google/genai`/`@anthropic-ai/sdk` at 242/164/132ms. Warm they are a
few milliseconds each, so this is a first-launch and post-reboot cost — the
launch a new user judges the app on — paid by every user regardless of what they
did next.

Two shapes, checked differently. **A dedicated loader:** DuckDB and Comunica are
reached through `await import(pkg)` in exactly one module, so the check is "no
other module has a value import" *plus* "that module's own import really is
dynamic" — otherwise exempting the loader by path would be a hole. **A lazily
reached module:** each LLM provider imports its SDK statically, which is fine
only because nothing statically imports the provider — `llm/provider/index.ts`
uses `await import('./openai')` — so the assertion is on the edge *into* the
provider, not out of it. Checking "only `openai.ts` imports openai" would pass
while `provider/index.ts` dragged all three into the entry chunk.

A source-level check because the property that matters is about the built bundle
and building takes minutes; what *can* be checked cheaply is the cause. Vite
follows static value imports into the entry chunk, `import type` is erased
before the bundler sees it, and `await import()` becomes a separate chunk. **A
ratchet on the cause, not an assertion about the artifact** — the header says so
rather than implying it proves more. It strips comments before scanning, because
`duckdb-lazy.ts`'s own header draws the dependency chain it exists to break and
the first version read that prose as a real import (#2248 hit the same shape).
**When it fires:** make it `import type`, or route it through the loader.

---

## Release, CI and workflows

### `node-version.test.ts`

**`.nvmrc` names an even (LTS) major, at or above the `engines` floor, and every
workflow resolves its runtime from it** (#2252). Node ships LTS on even majors
only; odd ones are *Current*, never promoted, EOL about six months after
release. Not a detail: #2252 proposed bumping `.nvmrc` to 25 to close a
local/CI skew, and Node 25 reached end-of-life on 2026-06-01 — the bump would
have put every build and release on a dead runtime. Also pins that the pre-push
hook's skew check *warns* rather than blocks: a hook that blocks a push over an
advisory is a hook people disable, and the lint gate goes with it. **When it
fires:** pick the next even LTS line (26, from 2026-10-28), and update
`engines` and the workflows together.

### `prepush-hook.test.ts`

**The pre-push hook's related-tests run stays opt-in, and the bypasses still
bypass** (#2380). `PREPUSH_TESTS=1 git push` runs `vitest related --run` on the
pushed files alongside lint; with the variable unset the hook must do exactly
what it did before (lint only, plus one tip line), and `SKIP_HOOKS=1` must
return before anything runs — including before reading git's stdin. The test
*executes* the hook under `sh` and, where installed, `dash`, with `pnpm` /
`node` / `vitest` stubbed on `PATH` to record what was called, so it pins
behaviour rather than wording; a static scan for bash-isms backs up shells not
on the machine. It also pins the concurrent mode's exit handling: either a lint
or a test failure fails the push, and both are reported. **When it fires:** if
the default path now runs something new, that is the regression the issue was
worried about — make it opt-in. If you only restructured the hook, keep the
stubs' contract (`node scripts/prepush-related-tests.mjs <remote>` with the ref
list on stdin) or update the test alongside it. The file selection itself is
unit-tested in `tests/scripts/prepush-changed-files.test.ts`.

### `lockfile-gate.test.ts`

**Every conditionally-installing CI job verifies the lockfile first, with no
`if:`, and the five `node_modules` cache keys stay byte-identical** (#2244,
#2247). `pnpm install --frozen-lockfile` is the only thing asserting
`pnpm-lock.yaml` still matches `package.json`, and it sat behind
`if: cache-hit != 'true'` while the cache key hashed the lockfile but not the
manifest — so editing a version range without regenerating the lockfile left the
key unchanged, skipped the install, and reported green against dependencies that
don't match. Fixed with a `--lockfile-only` verify step (~0.4s), *not* by adding
`package.json` to the cache key, which busts `node_modules` on every version
bump and still only checks on the miss path. The second half fails nothing when
it breaks — the workflows just quietly stop sharing a warm cache, invisible
until someone reads the timings. **When it fires:** you gave an installing job a
cache; it now owes a verify step.

### `traqula-single-version.test.ts`

**Every `@traqula/*` package resolves to one version in `pnpm-lock.yaml`, and
shacl-engine's `@comunica/query-sparql-rdfjs-lite` is the app's
`@comunica/query-sparql-rdfjs` version** (#3096). Two Comunica engines run in
main — the graph query path's, and the one inside `shacl-engine` that runs
every `sh:sparql` inspection constraint — and each pins a line of the traqula
SPARQL parser packages, which share one `@traqula/core` by identity. With two
lines in the lockfile the hoisted linker hoists the newer and nests a private
`core` under every package of the older, and that parser then rejects every
query ("Redundant input, expecting EOF but found: PREFIX"). Dependabot's
Comunica 5.5.1 bump did exactly that: `shacl-engine` declares the lite engine
at `^5.2.3`, so it stayed on 5.4.1 / traqula 1.4.0 while the app moved to
1.5.0, and every SHACL inspection with a SPARQL constraint — `contradiction`
among them — found nothing, with the error only in the log. The
`pnpm-workspace.yaml` overrides tie the lite engine and
`@comunica/utils-bindings-factory` to the app's own Comunica spec so a bump
moves them together; the test is what fails when something pulls the lines
apart anyway. Reads the lockfile, so it is offline. **When it fires:** run
`pnpm update '@traqula/*' --depth 100 --lockfile-only` to collapse the lines
when every dependent's range allows it; if one pins the old line, add an
override for that edge beside the Comunica ones, with a reason.

It also holds each workflow's `concurrency:` choice (#2247): every workflow
declares a group and an explicit `cancel-in-progress`, `bench.yml` never
cancels, and `ci.yml` cancels **PR runs only** (#2352) — `true` there cancelled
25 of 40 main runs, leaving commits with no verdict. **When that fires:** you
made main runs cancellable again; key the expression on
`github.event_name == 'pull_request'`.

### `workflow-permissions.test.ts`

**Every workflow declares `permissions:`, the workflow scope is
`contents: read`, and any write is granted on the job that writes** (#2251).
`ci.yml` and `bench.yml` used to declare nothing, so their token scope came from
a repository settings page — which says least-privilege today (checked, not
assumed) but is not somewhere an invariant can live. `release.yml` declared
`contents: write` at workflow scope: equivalent with one job, silently wrong at
two, since a notarization reporter or a Linux/Windows builder would inherit
repository write for no reason. Also rejects the `permissions: write-all`
shorthand — one innocuous-looking word that grants every scope there is. The
one non-default read, `actions: read` for the release CI gate (#2371), is
pinned to `release.yml`'s `ci-verdict` job alone; `quality-dashboard.yml`'s
`dashboard` job (#2389) is named too, with `issues: write` for the one
dashboard issue and `actions: read` for run listings and e2e job logs.
**When it fires:** put the write on the job.

### `branch-ruleset.test.ts`

**main's committed ruleset (`.github/rulesets/main.json`) agrees with the CI it
requires** (#2353). Required status checks are matched by *name*, and GitHub
never validates that the name exists — so the realistic failure is a renamed
job in `ci.yml`: the old context never reports again, sits at "Expected —
waiting for status", and blocks every PR in the repository. Offline: it reads
the file and the workflow, never the API. Asserts every required context is a
`ci.yml` job id or `name:`, pinned to the GitHub Actions app (15368); every
`ci.yml` job — all of them run on `pull_request` — is required or sits in the
commented `NOT_REQUIRED` list (today: `x64-smoke`, #2387), and any job in that
list is `continue-on-error` — non-required AND unable to turn main's run red,
which release.yml's #2371 gate would read as a failed commit; strict ("require up to date") is on; deletion and
force-push are forbidden; and no bypass actor has a mode other than
`pull_request`, so an override is always a visible PR merge and never a silent
push. Drift in the *live* settings is the other half, checked by
`pnpm check:ruleset` (`scripts/check-branch-ruleset.mjs`), which needs the
network and so is not in this test. **When it fires:** you renamed or added a
CI job — update `required_status_checks` in `main.json` in the same PR and
re-apply it (`gh api --method PUT repos/{owner}/{repo}/rulesets/<id> --input
.github/rulesets/main.json`), or exempt the job in `NOT_REQUIRED` with a reason.

### `actions-sha-pinned.test.ts`

**Every `uses:` across every workflow is a 40-character commit SHA with a
version comment, and one action resolves to one SHA everywhere** (#2250).
`actions/checkout@v7` is a *mutable* reference — the tag can be moved, reverted
or repointed upstream and the next run executes different code with no diff here
to show it. The trailing `# v7.0.1` comment is load-bearing, not decoration:
without it a diff is forty hex characters and nobody can tell a version from a
reverted one by eye, and it is the form `.github/dependabot.yml` reads and
rewrites. Uniform across all three workflows rather than only the one holding
Apple signing material, because partial pinning makes a reader work out whether
an unpinned `uses:` was an exemption or an oversight. **When it fires:** resolve
the SHA with `gh api repos/<owner>/<repo>/git/ref/tags/<tag> --jq .object.sha`
(one more hop through `git/tags/<sha>` for an annotated tag), and update all
three workflows together — five of the eight actions appear in all three, so a
partial upgrade is the realistic drift.

### `release-tag-gate.test.ts`

**The release tag is `v` + `package.json`'s version, exactly, prerelease suffix
included** (#2245) — and `release.yml` asserts it **before** the build. Two
systems read the two values: `release.yml` builds from the *tag* and derives the
GitHub pre-release flag from it, while `update.electronjs.org` compares the
running app's *`version`*. When they disagree nothing looks wrong — the build is
signed, notarized, stapled, verified, smoke-booted, drafted and published, and
the updater never offers it to anyone. Green at every checkpoint, delivered to
nobody. The local check in `tag-release.mjs` was not enough: `git tag -a v2.0.3
&& git push` never runs it, and the workflow's `tags: ['v*']` trigger doesn't
care how a tag was made. This test pins both that the gate runs before the build
(a signed notarized build of the wrong version costs ~15 minutes and must not be
published) and that the tag arrives through `env:` rather than interpolated into
`run:`. It also pins the **main-CI gate** (#2371): the `ci-verdict` job runs
`check-release-ci.mjs --wait "$GITHUB_SHA"` on tag pushes, `build-macos`
`needs:` it, the SHA never arrives via `${{ }}` in `run:`, and there is no
`continue-on-error` or skip flag. **When it fires:** the tag and the manifest
disagree, or someone moved or softened a gate.

### `release-signing-flag.test.ts`

**Only an explicit release flag signs and notarizes — never credentials in the
environment.** `forge.config.ts` used to sign whenever the App Store Connect
key vars (or `OSX_SIGN_IDENTITY`) were set; the maintainer's shell exports
them, so every `pnpm build:e2e` / `pnpm package` / `pnpm build` on that machine
— agents' test builds included — ran `notarytool submit` under the maintainer's
Developer ID. The rule is `scripts/lib/signing-policy.mjs` (unit-tested in
`tests/scripts/signing-policy.test.ts`): sign only with `MINERVA_RELEASE=1`,
and with the flag set, missing or incomplete credentials are an error. This
test pins the wiring: `forge.config.ts` reads no Apple env var itself (the
policy is the only route), loading it with fake creds and no flag yields no
`osxSign`/`osxNotarize`, and with the flag and no creds it refuses to load;
`release.yml`'s one flag-setting step is its `HAS_SIGNING`-gated
`pnpm build:release`, before the identically-gated `codesign --verify`, with
the unsigned `pnpm build` on the complementary condition and no later step
repackaging; `ci.yml` and `bench.yml` never mention the flag; and no
`package.json` script but `build:release` sets it or chains into it.
**When it fires:** something reintroduced a second route to signing, or a
workflow/script started setting the flag. Route it through `build:release` in
the one signed release step, or don't sign.

### `electron-fuses.test.ts`

**The packaged app's Electron fuses are a written-down decision, and the built
binary is checked against it** (#2366). Fuses are bits in the Electron binary
that no env var or flag can undo at runtime, and they fail silently both ways:
a door left open produces no error, and a door shut that something needed
(`RunAsNode` *is* the `minerva` CLI and MCP server, via `cli-install.ts`'s
`ELECTRON_RUN_AS_NODE=1` shim) only breaks for the user who runs that thing.
The policy — every fuse, with its reason — is `scripts/lib/electron-fuses.mjs`.
This test pins each value (restated in the test, so changing one means changing
both), checks `forge.config.ts` feeds that policy to `FusesPlugin` and packs an
`asar` (the two asar fuses are meaningless or fatal without one), unit-tests the
read-back comparison, and asserts `ci.yml`'s e2e job and `release.yml` run
`scripts/check-electron-fuses.mjs` against the **built** app — release before
the smoke boot. It also fails if `cli-install.ts` stops using
`ELECTRON_RUN_AS_NODE`, because then `RunAsNode` has no reason to stay open.
**When it fires:** you changed a fuse — update both lists and say why in the
policy entry — or an Electron upgrade added a fuse and the read-back names it:
decide it rather than inheriting the default.

### `bench-ungated-entries-tracked.test.ts`

**Every `gate: false` entry in `tests/main/bench-baseline.json` carries an
`issue` number and a `reason`** (#2358). `gate: false` — measure, never fail —
is the one baseline state that fails nothing when it is forgotten: #2211 added
six ungated entries with a sentence in `_comment` saying "turn gating on in the
PR that fixes each", the fixes landed, and nobody armed them until #2331 while
the scheduled gate stayed red on stale state for four Mondays. The offline half
lives here; whether the linked issue is still **open** needs the network, so
`bench.yml` runs `scripts/check-bench-ungated.mjs` after the gate and fails on a
CLOSED link (a closed issue means nobody owns the ungated bench), which reaches
the existing failure-notify step. The rule is also exercised against injected
fixtures, since the committed file may have no ungated entries at all. **When it
fires:** add `"issue": <n>, "reason": "..."` naming the issue that will arm the
bench — or arm it now (drop `gate: false`, re-bless on CI). `bench-check.mjs
--update` preserves both fields across a re-bless.

### `bench-fixture-reach.test.ts`

**Every `*.bench.ts` calls `assertFixtureReaches`** (`tests/helpers/bench-fixture.ts`)
in its setup (#2383). A bench reports a time, and a time cannot say what it
measured: #2211's `note-${i}.md` seeding understated the save path's link-index
cost by ~5x, and #2330 found `health-checks.bench.ts` had never reached the
staleness check (nothing passed the 30-day filter). #2383 found a third — the
same bench never wired `findOrphanedAssets`, so the unreferenced-image scan
never ran. Each bench now asserts, after seeding, what its fixture reaches: a
count from a `_…ForTests` counter (`_derivationCountsForTests`,
`_n3MirrorCountsForTests`) or an observable effect (rows a query returns,
inspection types a sweep reports). A failed assertion throws from the bench's
top-level setup, which fails `pnpm bench`, the scheduled gate, and its
notify step. The test checks the call exists, not that it is a good one — that
judgement stays in review. **When it fires:** add an assertion to the new bench
stating what its fixture must reach. Assert on the fixture, not on performance
behavior: "the query matched 50 notes", not "the mirror was not rebuilt" — a
regression should show up as a number in the gate, not as a setup crash.

### `out-of-band-checks-notify.test.ts`

Three checks under one filename, all about a signal nobody would otherwise
hear. **A workflow with an `on.schedule` trigger has a step that runs on
`failure()`** (#2242); **neither audit step is `continue-on-error`, and the
full-tree one runs `scripts/check-audit.mjs` rather than a bare `pnpm audit`**
(#2249 — `audit:all` used to be `continue-on-error: true` beside a comment
planning to remove it "once the full tree is clean", which nothing could ever
report, because the step was green whether the tree improved or regressed);
and **`build-help-corpus.mjs` still keys on content hashes**, with `ci.yml`'s
cache key covering the same inputs (#2246). The
scheduled-workflow half exists because `bench.yml`'s regression gate exited
non-zero on **seven consecutive scheduled runs** while a real 3-3.8× save-path
regression shipped; GitHub's only built-in signal is an email to the workflow
file's last committer. CI detected the regression seven weeks before a human
did — the defect was in the notification path, not the gate. Deliberately not
extended to `on.push`/`on.pull_request`, which fail visibly by construction;
that asymmetry is the whole point. The corpus half guards a different silence:
an mtime-based skip check reports a cache hit and rebuilds anyway (`checkout`
stamps every source file with the checkout time), so the corpus stays correct
and the cache just quietly stops paying. **When it fires:** add the
`if: failure()` notify step — one issue updated weekly, not one per run — or
re-sync the cache key with the hashed input set. `quality-dashboard.yml`
(#2389) is the second scheduled workflow and is pinned by name the same way
`bench.yml` is: its failure step files an issue via `github-script`, and its
job holds `issues: write`.

### `e2e-flake-budget.test.ts`

**The e2e flake budget is wired up, and set in one place** (#2379).
`scripts/e2e-flake-report.mjs` fails the e2e job when more than `FLAKE_BUDGET`
(1, in `scripts/lib/e2e-flake-budget.mjs`, with the measurement behind it)
tests needed a retry in one run. This pins the wiring any of which can be
removed silently: `ci.yml`'s e2e job runs the report with `if: always()` and no
`continue-on-error` (the #1946 state, where the budget was a log line), with no
`--max-flaky` flag (a second copy of the policy to drift); the file it reads is
the one Playwright's `json` reporter writes (rename one side and the report
exits 0 on "nothing to analyze" forever); CI `retries` stay ≥ 1; and
`failOnFlakyTests` / `--fail-on-flaky-tests` stay off — a budget of 0 in
disguise, which defeats the retries that absorb Electron-boot hiccups (#1097).
It also pins what makes a counted flake diagnosable (#2458): `navigationTimeout`
is set and below the test timeout, CI keeps `retain-on-first-failure` traces,
and the report artifact uploads `test-results/`, where those traces land.
**When it fires:** restore the wiring, or change the budget in
`e2e-flake-budget.mjs` — with new flake history in the PR, since the number is
a measurement, not a preference.

---

## Configuration, IPC and logging

### `webcontents-deny-by-default.test.ts`

**Every webContents and session starts deny-by-default** (#2559). Since
#2985 the display-media request handler is pinned to `security.ts` the same
way as the permission handlers.
`security.ts`'s `installGlobalWebContentsGuards` hooks `web-contents-created`
(no window-open, no `will-navigate`, no `<webview>` attach) and
`session-created` (every permission denied; `installPermissions` narrows the
default session afterwards). Before it, guards were installed per construction
site, and two windows had none — the privileged-site login partition
auto-approved mic, camera, location and notifications for any page. The test
pins that `main.ts` installs the hook before `app.whenReady()`, that permission
handlers, those two listeners and any `action: 'allow'` window-open decision
exist only in `security.ts`, that `webviewTag` / `nodeIntegrationInSubFrames`
are never enabled, and that the `new BrowserWindow(` sites are a known list.
**When it fires:** a new window site — decide whether the default posture is
right and add it to `KNOWN_WINDOW_SITES` with why, or opt it in through
`security.ts` (`installNavigationGuards` for an app window,
`allowHttpsBrowsing` for a partition that browses the web). A permission
handler or allowing open-handler elsewhere — move it into `security.ts`.

### `config-loader-usage.test.ts`

**No new hand-rolled disk-read + `JSON.parse` config reader** (#1913). JSON
config loads through `loadConfigFile` / `loadConfigFileSync`
(`src/main/config/config-store.ts`), which gives one consistent behavior:
missing file → defaults silently; corrupt or unreadable file → surfaced via
`reportConfigError` rather than swallowed, then defaults; per-field coercion
through the shared `as*` decoders. The ratchet exists because
`config-roots-doc.test.ts` only checks *where* a config lives, not *how* it's
read, so six hand-rolled readers stayed invisible. `readRawProjectConfig` is a
deliberate exception: it must **throw** on a corrupt file so a patch is never
merged onto a silently-emptied one, which is incompatible with
`loadConfigFile`'s never-throw contract. **When it fires:** migrate to the
helper, or state the exception the way that one does.

### `ipc-registrar-coverage.test.ts`

**A new `src/main/ipc/register-*.ts` ships with a main-process test** (#1854),
making CLAUDE.md's LLM/Graph review-checklist item executable rather than
rhetorical. Pre-existing untested registrars sit in `KNOWN_UNTESTED`, which may
only shrink. This is the class of gap that let the `CONVERSATION_SEND` hole in
(#1612). **When it fires:** write `tests/main/ipc/register-<domain>.test.ts`.
Note the neighbouring obligations a channel addition also carries — the
`ChannelMap` entry, and the two snapshots (`preload-bridge`, `registration`) —
which are spelled out in CLAUDE.md under *IPC Pattern* (#2258).

### `privileged-ipc-confirm.test.ts`

**A renderer compromise is not code execution** (#2568). Any IPC handler that
can end in code running on the user's machine (granting compute consent,
saving or probing a Python interpreter, adding or changing a stdio MCP
server's command, opening a launchable file) must be in `PRIVILEGED_CHANNELS`
(`src/main/ipc/privileged-channels.ts`) and ask main's own native dialog,
`confirmNative` (`src/main/native-confirm.ts`), directly or through a helper
that does. A compromised renderer can call any channel and click through any
dialog the renderer draws, but it can't answer a `dialog.showMessageBox`. The
test finds handlers by the sinks they reach (`spawn`, `execFile`, `openPath`,
`grantConsent`, `addServer`, `runComputeCell`, …). A handler reaching one that
is neither privileged nor in `EXEMPT` with a reason fails by name. The
exemptions cover code that already passed a privileged gate: `COMPUTE_RUN_CELL`
and the conversation draft runner check recorded consent, and MCP
connect/enable run only commands that a confirmed add/update stored. Exemptions
may only shrink. **When it fires:** gate the handler with `confirmNative` and
list it in `PRIVILEGED_CHANNELS`. If it really can't run anything new, add it
to `EXEMPT` and say why.

## Beyond this directory: security regressions and scanners (#2570)

Two security detectors sit outside `tests/architecture/`, so they have no
`###` entries above, but they're the same shape and they fail the same way.

- **`tests/security/findings-coverage.test.ts`** holds
  `tests/security/findings.ts`, which maps every High and Medium finding of the
  2026-10-02 review (H1–H3, M1–M6) to the tests that fail if its fix regresses.
  When the attack travels inside a shared thoughtbase, the finding also names a
  `tests/helpers/hostile-thoughtbase.ts` fixture that reproduces it, and one of
  its tests has to use that fixture (`writeLocalHtmlLureThoughtbase` for H1,
  `writeClippedScriptSourceThoughtbase` for M2, and so on). Otherwise
  `fixture: null` says why. **When it fires:** a fixture or a test that drives
  it was renamed or deleted, and the message names the finding. Put it back, or
  point the entry at its replacement. A new finding from a later review gets
  an entry here with its fixture.
- **ci.yml's `security scan (advisory)` job** runs Electronegativity and
  Semgrep (`p/electron-desktop-app`, `p/typescript`, `r/javascript.electron`,
  plus the custom rules in `.semgrep/minerva.yml`: an IPC listener with no
  sender check, `markdown-it` with `html: true` and no sanitizer, and a child
  process spawned with main's whole `process.env`). It compares both reports
  with `build/security-scan-baseline.json`, where each accepted finding is
  keyed `tool:check:file` and carries the reason it's safe. The rule tests in
  `.semgrep/minerva.ts` have to keep passing too (`semgrep --test`). **When it
  warns:** a new finding is a `::warning` and a job-summary row. Fix it, or
  baseline it with a reason. The job is `continue-on-error`, and it's exempted
  in `branch-ruleset.test.ts` until the baseline settles. Then promote it to a
  required check. Run it locally with `uvx semgrep scan --config
  .semgrep/minerva.yml src/main`. Note the registry has no `p/electron` pack;
  the Electron rules live under the two names above.
