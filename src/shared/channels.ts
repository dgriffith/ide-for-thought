/**
 * IPC channel constants. Naming convention (#1634):
 *
 * - **Shape:** `domain:verbNoun` in camelCase (`notebase:readFile`,
 *   `sources:setReadStatus`). Reads use `get*`/`list*`; the destructive verb is
 *   `delete` (collection-membership removal may use `remove*`, e.g.
 *   `collections:removeSource`). A *suggest → apply* pair keeps a consistent
 *   suffix on both halves: `refactor:autoTagSuggest` / `refactor:autoTagApply`,
 *   `refactor:autoLinkSuggest` / `refactor:autoLinkApply`.
 * - **Namespace invariant:** a channel's `domain` prefix must match the
 *   `window.api.<namespace>` it's exposed under — either exactly, or as its
 *   plural (`conversation:` → `api.conversations`). A few cross-domain groupings
 *   are intentional (`excerpt:` / `ingest:` → `api.sources`, `inspections:` →
 *   `api.graph`, …); those are enumerated + rationalised in
 *   `tests/shared/ipc-naming.test.ts`, which fails CI if a new channel drifts.
 */
export const Channels = {
  // Notebase
  NOTEBASE_OPEN: 'notebase:open',
  NOTEBASE_LIST_FILES: 'notebase:listFiles',
  NOTEBASE_READ_FILE: 'notebase:readFile',
  /** Read an arbitrary file as bytes — used by the Preview's image rule
   *  to inline `![](...)` references as data URLs (#244 image rendering). */
  NOTEBASE_READ_BINARY: 'notebase:readBinary',
  /** Write a binary blob (image / pdf / etc.) under a project-relative
   *  path. Used by the editor's image-upload-on-drop path (#455). */
  NOTEBASE_WRITE_BINARY: 'notebase:writeBinary',
  /** Cached-or-fetched bytes for an external `![](https://…)` image, so notes
   *  with remote images render offline once viewed. */
  IMAGES_CACHE_EXTERNAL: 'images:cacheExternal',
  /** The open thoughtbase's remote-image policy (#1332). */
  IMAGES_REMOTE_POLICY: 'images:remotePolicy',
  IMAGES_ALLOW_REMOTE_HOST: 'images:allowRemoteHost',
  IMAGES_SET_REMOTE_MODE: 'images:setRemoteMode',
  IMAGES_RESET_REMOTE_POLICY: 'images:resetRemotePolicy',
  /** main → renderer: a thoughtbase's remote-image policy changed. */
  IMAGES_REMOTE_POLICY_CHANGED: 'images:remotePolicyChanged',
  /** Cheap existence check — used by the upload path to dedupe
   *  content-hashed assets (#455). */
  NOTEBASE_FILE_EXISTS: 'notebase:fileExists',
  NOTEBASE_WRITE_FILE: 'notebase:writeFile',
  NOTEBASE_CREATE_FILE: 'notebase:createFile',
  NOTEBASE_DELETE_FILE: 'notebase:deleteFile',
  NOTEBASE_CREATE_FOLDER: 'notebase:createFolder',
  NOTEBASE_DELETE_FOLDER: 'notebase:deleteFolder',
  NOTEBASE_RENAME: 'notebase:rename',
  /** Pre-flight count of how many files / link occurrences a merge would touch (#464). */
  NOTEBASE_MERGE_PREVIEW: 'notebase:mergePreview',
  /** Merge source note into target: append body, rewrite incoming links, delete source (#464). */
  NOTEBASE_MERGE: 'notebase:merge',
  NOTEBASE_COPY: 'notebase:copy',
  NOTEBASE_SEARCH_IN_NOTES: 'notebase:searchInNotes',
  NOTEBASE_REPLACE_IN_NOTES: 'notebase:replaceInNotes',

  // Project + window lifecycle (#673)
  NOTEBASE_OPEN_PATH: 'notebase:openPath',
  NOTEBASE_NEW_PROJECT: 'notebase:newProject',
  NOTEBASE_CLOSE: 'notebase:close',
  NOTEBASE_OPEN_IN_NEW_WINDOW: 'notebase:openInNewWindow',
  NOTEBASE_NEW_PROJECT_IN_NEW_WINDOW: 'notebase:newProjectInNewWindow',
  NOTEBASE_OPEN_PATH_IN_NEW_WINDOW: 'notebase:openPathInNewWindow',
  /** Copy the bundled tutorial thoughtbase to a picked dir and open it (#1542). */
  NOTEBASE_INSTALL_TUTORIAL: 'notebase:installTutorial',
  /** Install the tutorial thoughtbase into a fresh window (#1544). */
  NOTEBASE_INSTALL_TUTORIAL_IN_NEW_WINDOW: 'notebase:installTutorialInNewWindow',
  /** Clear the recent-projects list. */
  RECENT_CLEAR: 'recent:clear',
  /** main → renderer: a project finished opening in this window. Payload is
   *  `{ rootPath, name }`. Sent from every open/new path (#673). */
  PROJECT_OPENED: 'project:opened',

  // File watcher events (main → renderer)
  NOTEBASE_FILE_CHANGED: 'notebase:fileChanged',
  NOTEBASE_FILE_CREATED: 'notebase:fileCreated',
  NOTEBASE_FILE_DELETED: 'notebase:fileDeleted',
  /** Emitted by the main process after a note rename completes. Payload is PathTransition[]. */
  NOTEBASE_RENAMED: 'notebase:renamed',
  /** Emitted after link-rewrites touched other notes' content. Payload is string[] (relativePaths). */
  NOTEBASE_REWRITTEN: 'notebase:rewritten',
  /** Per-project new-thoughtbase onboarding dismissal flag. Read on
   *  project open to decide whether to surface the onboarding modal,
   *  written when the user clicks "Don't show again". */
  NOTEBASE_GET_ONBOARDING_DISMISSED: 'notebase:getOnboardingDismissed',
  NOTEBASE_SET_ONBOARDING_DISMISSED: 'notebase:setOnboardingDismissed',
  /** Thoughtbase Properties (#1443): read {displayName, folderName}; set the display name. */
  NOTEBASE_GET_PROPERTIES: 'notebase:getProperties',
  NOTEBASE_SET_DISPLAY_NAME: 'notebase:setDisplayName',
  /** Emitted when indexNote detects a single-heading rename with incoming links (main → renderer). */
  NOTEBASE_HEADING_RENAME_SUGGESTED: 'notebase:headingRenameSuggested',
  /** Renderer-initiated rewrite of `[[path#oldSlug]]` → `[[path#newSlug]]`. */
  NOTEBASE_RENAME_ANCHOR: 'notebase:renameAnchor',
  /** Rename a Source (directory under `.minerva/sources/`) and rewrite `[[cite::id]]`. */
  NOTEBASE_RENAME_SOURCE: 'notebase:renameSource',
  /** Rename an Excerpt (file under `.minerva/excerpts/`) and rewrite `[[quote::id]]`. */
  NOTEBASE_RENAME_EXCERPT: 'notebase:renameExcerpt',

  // Links
  LINKS_OUTGOING: 'links:outgoing',
  LINKS_BACKLINKS: 'links:backlinks',
  /** Coalesced fetch for the active-file link panels — one IPC, one
   *  graph-state round-trip, both directions back together (#351). */
  LINKS_BUNDLE: 'links:bundle',
  /**
   * Per-source aggregation of every citation in a note (#111). Driven
   * by the indexed `thought:cites` / `thought:quotes` edges; counts
   * come from re-scanning the note's content since the graph
   * deduplicates triples.
   */
  LINKS_CITATIONS_FOR_NOTE: 'links:citationsForNote',
  /** Safe-delete pre-flight (#429): given a set of .md paths slated
   *  for deletion, return every inbound edge from outside that set. */
  LINKS_EXTERNAL_INBOUND: 'links:externalInbound',

  // Saved queries
  QUERIES_LIST: 'queries:list',
  QUERIES_SAVE: 'queries:save',
  QUERIES_DELETE: 'queries:delete',
  QUERIES_RENAME: 'queries:rename',
  /** Move a query between scopes (#314). */
  QUERIES_MOVE: 'queries:move',
  /** Re-tag a query's @group (#315). */
  QUERIES_SET_GROUP: 'queries:setGroup',
  /** Apply a new @order across many queries at once (#315 — drag-reorder). */
  QUERIES_SET_ORDER: 'queries:setOrder',

  // Search
  SEARCH_QUERY: 'search:query',

  // Git (stubs)
  GIT_STATUS: 'git:status',
  GIT_COMMIT: 'git:commit',

  // Graph
  GRAPH_QUERY: 'graph:query',
  /** The whole thoughtbase as a graph (#2958). */
  GRAPH_WHOLE: 'graph:whole',
  /** A hierarchy of notes from a focus, along a relation, for a `:::mindmap` block (#2966). */
  GRAPH_MINDMAP: 'graph:mindmap',
  /** Rebase the graph to a new base IRI + rebuild all indexes (#1443 Part B). */
  GRAPH_SET_BASE_URI: 'graph:setBaseUri',
  /** Main→renderer: embedding backfill progress `{ done, total, running }` (#836). */
  EMBEDDINGS_BACKFILL_PROGRESS: 'embeddings:backfillProgress',
  /** Main→renderer: progress + completion for the File ▸ maintenance
   *  operations, which run in main from the native menu (#1814). */
  MAINTENANCE_PROGRESS: 'maintenance:progress',
  // ── Maintenance commands (#2233) ──────────────────────────────────────────
  // The long-running project operations. They were inline `await`s in menu.ts
  // click handlers — a second command surface with no channel, no contract and
  // no registrar test. The implementations live in `maintenance-commands.ts`;
  // the native menu and these channels are two callers of the same functions.
  /** Full reindex: graph + search + DuckDB table overlays. Resolves `true` when
   *  the rebuild finished, so the caller knows whether to refresh table panels. */
  MAINTENANCE_REBUILD_INDEXES: 'maintenance:rebuildIndexes',
  /** Force a full re-embed of the corpus (#836). */
  MAINTENANCE_REBUILD_SEMANTIC_INDEX: 'maintenance:rebuildSemanticIndex',
  /** Interrupt the running Python cell, with a maintenance frame around it —
   *  distinct from bare `COMPUTE_INTERRUPT_PYTHON`, which the renderer's own
   *  cell UI uses and which reports nothing to the status bar. */
  MAINTENANCE_INTERRUPT_CELL: 'maintenance:interruptCell',
  /** Restart the Python kernel, with a maintenance frame. Same relationship to
   *  `COMPUTE_RESTART_PYTHON_KERNEL` as the interrupt pair above. */
  MAINTENANCE_RESTART_KERNEL: 'maintenance:restartKernel',
  /** Notes semantically related to a note, for the Related sidebar panel (#838). */
  EMBEDDINGS_RELATED: 'embeddings:related',
  /** Notes that semantically mention an object (by title/aliases) but don't link
   *  it — unlinked mentions for the typed-object surface (#1074). */
  EMBEDDINGS_UNLINKED_MENTIONS: 'embeddings:unlinkedMentions',
  // Free-text semantic search — embeds arbitrary query text and ranks the
  // corpus (the live `:::query-semantic` block, #1128).
  EMBEDDINGS_SEARCH_TEXT: 'embeddings:searchText',
  /** Snapshot of the live graph's predicates + classes for SPARQL autocomplete (#198). */
  GRAPH_SCHEMA_FOR_COMPLETION: 'graph:schemaForCompletion',
  GRAPH_SOURCE_DETAIL: 'graph:sourceDetail',
  GRAPH_EXCERPT_SOURCE: 'graph:excerptSource',
  /** Attach an excerpt as grounds/supports/rebuts evidence for a claim (#1073) —
   *  files a pending proposal. */
  GRAPH_ATTACH_EXCERPT_EVIDENCE: 'graph:attachExcerptEvidence',
  /** Frontmatter alias → relativePath map for wiki-link resolution (#469). */
  GRAPH_ALIAS_MAP: 'graph:aliasMap',
  /** Same data as GRAPH_ALIAS_MAP but in entries form, preserving the
   *  original casing the user wrote in frontmatter. Powers the
   *  wiki-link autocomplete's alias surfacing (#492). */
  GRAPH_ALIAS_ENTRIES: 'graph:aliasEntries',
  /** Project-wide frontmatter key list. Powers the Properties panel's
   *  Add-Property autocomplete (#488). */
  GRAPH_FRONTMATTER_KEYS: 'graph:frontmatterKeys',

  // Tags
  TAGS_LIST: 'tags:list',
  TAGS_NOTES_BY_TAG: 'tags:notesByTag',
  /** Notes with any tag at-or-under a given prefix (#466). */
  TAGS_NOTES_BY_TAG_PREFIX: 'tags:notesByTagPrefix',
  TAGS_SOURCES_BY_TAG: 'tags:sourcesByTag',
  TAGS_ALL_NAMES: 'tags:allNames',
  /** Count what merging one tag into another would change (#2430). Read. */
  TAGS_MERGE_PREVIEW: 'tags:mergePreview',
  /** Merge one tag into another — or rename it — across notes (frontmatter,
   *  inline, nested) and source tags (#2430). Broadcasts NOTEBASE_REWRITTEN
   *  for the rewritten notes and SOURCES_CHANGED when a source changed. */
  TAGS_MERGE: 'tags:merge',

  // Templates (#475) — per-project markdown templates under
  // `.minerva/templates/`. Listing, reading, and saving go through
  // these channels; substitution is pure and lives in shared/.
  TEMPLATES_LIST: 'templates:list',
  TEMPLATES_GET: 'templates:get',
  TEMPLATES_SAVE_AS: 'templates:saveAs',

  // Menu → renderer events (main sends, renderer listens) that carry a payload;
  // every other menu item is a command, sent as MENU_COMMAND.
  MENU_OPEN_RECENT_PROJECT: 'menu:openRecentProject',
  // Direct theme selection from the native View → Theme submenu (#1139).
  MENU_SET_THEME: 'menu:setTheme',
  /** Every other menu item: run a command from `shared/commands.ts` by id (#2625). */
  MENU_COMMAND: 'menu:command',
  /** A plugin's command, placed in a menu by its plugin (#2879): run it as the palette does. */
  MENU_PLUGIN_COMMAND: 'menu:pluginCommand',
  // Renderer → main: report the current theme so the menu's radio reflects it.
  MENU_REPORT_THEME: 'menu:reportTheme',
  // Preload → main, synchronous, once per page load: the renderer's
  // localStorage from the old file:// origin, for the app:// move (#2564).
  STORAGE_LEGACY_ORIGIN_ENTRIES: 'storage:legacyOriginEntries',
  // Renderer → main: report editor gating state (is a note active, is there a
  // selection) so the native menu can gray out note/selection-only items.
  MENU_REPORT_EDITOR_STATE: 'menu:reportEditorState',

  /** Generate (or remove, when there are no remaining citations) the
   *  References section for a note. Returns the rendered entries count
   *  and any cited ids the renderer couldn't resolve. (#113) */
  BIBLIOGRAPHY_GENERATE: 'bibliography:generate',
  /** List bundled CSL styles, for the Settings picker. (#113) */
  BIBLIOGRAPHY_LIST_STYLES: 'bibliography:listStyles',
  /** Read the per-project configured CSL style id. (#113) */
  BIBLIOGRAPHY_GET_STYLE: 'bibliography:getStyle',
  /** Persist the per-project CSL style id. (#113) */
  BIBLIOGRAPHY_SET_STYLE: 'bibliography:setStyle',

  /** List user-imported CSL styles + locales for the Settings UI. (#302) */
  CSL_LIST_USER_STYLES: 'csl:listUserStyles',
  CSL_LIST_USER_LOCALES: 'csl:listUserLocales',
  /** Open file picker, validate, copy into .minerva/csl-{styles,locales}/. (#302) */
  CSL_IMPORT_STYLE: 'csl:importStyle',
  CSL_IMPORT_LOCALE: 'csl:importLocale',
  /** Delete a user-imported style/locale by id. (#302) */
  CSL_REMOVE_STYLE: 'csl:removeStyle',
  CSL_REMOVE_LOCALE: 'csl:removeLocale',

  /** The thoughtbase's own vocabularies (#2788), as checked; reloads the graph's if the folder changed. */
  ONTOLOGY_LIST: 'ontology:list',
  /** Native picker for a .ttl; checks it and holds it for ONTOLOGY_IMPORT. Writes nothing. */
  ONTOLOGY_PICK_IMPORT: 'ontology:pickImport',
  /** Save the previewed vocabulary into .minerva/ontology/ and load it. */
  ONTOLOGY_IMPORT: 'ontology:import',
  /** Delete one vocabulary and take its terms out of the graph. */
  ONTOLOGY_REMOVE: 'ontology:remove',

  /** Installed plugins, enabled or not, and refused ones (#2634). */
  PLUGINS_LIST: 'plugins:list',
  PLUGINS_SET_ENABLED: 'plugins:setEnabled',
  /** Allow an installed plugin's code as its files are now (#2833): asked natively in main. */
  PLUGINS_APPROVE_CODE: 'plugins:approveCode',
  PLUGINS_REMOVE: 'plugins:remove',
  /** Native picker for a plugin folder, then install it (copied). */
  PLUGINS_INSTALL_FOLDER: 'plugins:installFolder',
  /** Native picker for a plugin `.zip`, then unpack it safely and install it. */
  PLUGINS_INSTALL_ZIP: 'plugins:installZip',
  /** Fetch a plugin from a public git URL (`url#ref` pins one), then install it. */
  PLUGINS_INSTALL_GIT: 'plugins:installGit',
  /** The enabled plugins' colour themes, checked, and the files refused (#2787). */
  PLUGINS_THEMES: 'plugins:themes',
  /** The open thoughtbase's recommended plugins that aren't in use here (#2635). Read only. */
  PLUGINS_RECOMMENDATIONS: 'plugins:recommendations',
  /** A plugin's settings: its fields and values, never a secret's value (#2636). */
  PLUGINS_SETTINGS: 'plugins:settings',
  /** Save a plugin's settings; a secret is write-only (#2636). */
  PLUGINS_SET_SETTINGS: 'plugins:setSettings',
  /** Open a plugin's folder (or the plugins folder) in the OS file manager. */
  PLUGINS_REVEAL: 'plugins:reveal',
  /** main → renderer: plugins changed and have been applied; refresh. */
  PLUGINS_CHANGED: 'plugins:changed',
  /** Open a plugin session for a view's frame (#2825); its port follows on PLUGINS_SESSION_PORT. */
  PLUGINS_OPEN_SESSION: 'plugins:openSession',
  /** Replace the notes a plugin session was given (#2825). */
  PLUGINS_SET_SESSION_SCOPE: 'plugins:setSessionScope',
  /** Close a plugin session (#2825). */
  PLUGINS_CLOSE_SESSION: 'plugins:closeSession',
  /** Run a plugin's command on the active note and selection (#2643): what to do next. */
  PLUGINS_RUN_COMMAND: 'plugins:runCommand',
  /** Tell a session's plugin what its host saw: the theme, a drop (#2827). */
  PLUGINS_SESSION_EVENT: 'plugins:sessionEvent',
  /** main → renderer, with a MessagePort: a session's port, for the preload to pass into the page (#2825). */
  PLUGINS_SESSION_PORT: 'plugins:sessionPort',
  /** main → renderer: a plugin asked the window to do something (#2825). */
  PLUGINS_INTENT: 'plugins:intent',

  /**
   * Render a batch of inline citations through citeproc using the
   * project's configured CSL style (#110). Input is the cite/quote
   * refs in document order; output is the formatted markers plus an
   * optional bibliography for numeric-class styles.
   */
  CITATION_RENDER_INLINE: 'citation:renderInline',

  /** LLM-suggested tags for a note — review before applying (#174, #940). */
  REFACTOR_AUTO_TAG_SUGGEST: 'refactor:autoTagSuggest',
  /** Apply accepted Auto-tag tags — routes through the note_rewrite approval payload (#940). */
  REFACTOR_AUTO_TAG_APPLY: 'refactor:autoTagApply',
  /** LLM-suggested outbound wiki-links for a note (#175). */
  REFACTOR_AUTO_LINK_SUGGEST: 'refactor:autoLinkSuggest',
  /** Apply accepted Auto-link suggestions to the active note. */
  REFACTOR_AUTO_LINK_APPLY: 'refactor:autoLinkApply',
  /** Accept a semantic suggested link — file `[[target]]` under "See also" (#840). */
  REFACTOR_APPLY_SUGGESTED_LINK: 'refactor:applySuggestedLink',
  /** LLM-suggested inbound wiki-links from other notes to the active note. */
  REFACTOR_AUTO_LINK_INBOUND_SUGGEST: 'refactor:autoLinkInboundSuggest',
  /** Apply accepted inbound Auto-link suggestions (writes to multiple source notes). */
  REFACTOR_AUTO_LINK_INBOUND_APPLY: 'refactor:autoLinkInboundApply',

  /** Ingest a URL (#93). Fetches, runs Readability, persists under .minerva/sources/<id>/. */
  SOURCES_INGEST_URL: 'sources:ingestUrl',
  /** Ingest a DOI / arXiv id / PubMed id (#96). Hits CrossRef / arXiv / PubMed. */
  SOURCES_INGEST_IDENTIFIER: 'sources:ingestIdentifier',
  /** Ingest a local file as a source. Main opens a file picker; dispatches by
   *  type — PDF (text+OCR), HTML (Readability), text/Markdown (verbatim body). */
  SOURCES_INGEST_FILE: 'sources:ingestFile',
  /** Ingest a picked `.zip` archive or folder as a bulk source/note import
   *  (#2087). Main opens a picker (file-or-directory); a zip is extracted,
   *  a folder is flat-walked, and either way the resulting entries are
   *  dispatched through the same `dropImport` pipeline as drag-drop. */
  SOURCES_INGEST_BULK: 'sources:ingestBulk',
  /** Read raw PDF bytes of a persisted source, used by the OCR worker (#95). */
  SOURCES_READ_PDF: 'sources:readPdf',
  /** Cheap check used by the source detail UI to decide whether to
   *  show the "Open original PDF" button. Returns true iff
   *  `.minerva/sources/<id>/original.pdf` exists. */
  SOURCES_HAS_PDF: 'sources:hasPdf',
  /** Per-project default folder where "New note from excerpt"
   *  lands (#101). Empty string = project root. */
  EXCERPT_GET_NOTE_FOLDER: 'excerpt:getNoteFolder',
  EXCERPT_SET_NOTE_FOLDER: 'excerpt:setNoteFolder',
  /** Renderer returns OCR'd per-page text; main writes body.md + stamps meta.ttl (#95). */
  SOURCES_FINISH_PDF_OCR: 'sources:finishPdfOcr',
  /** Bulk import from a .bib file (#98). Main opens a picker and parses via @retorquere/bibtex-parser. */
  SOURCES_IMPORT_BIBTEX: 'sources:importBibtex',
  /** Progress events during a BibTeX import — { done, total, currentTitle }. */
  SOURCES_IMPORT_BIBTEX_PROGRESS: 'sources:importBibtexProgress',
  /** Bulk import from a Zotero RDF export (#270). Main picks the .rdf and lifts attached PDFs. */
  SOURCES_IMPORT_ZOTERO_RDF: 'sources:importZoteroRdf',
  /** Progress events during a Zotero RDF import. */
  SOURCES_IMPORT_ZOTERO_RDF_PROGRESS: 'sources:importZoteroRdfProgress',
  /** Create an Excerpt (#224) from a highlighted passage in a source body. */
  SOURCES_CREATE_EXCERPT: 'sources:createExcerpt',
  /** Broadcast from main when an excerpt is added/updated/removed so source tabs refresh. */
  EXCERPTS_CHANGED: 'excerpts:changed',
  /** List every indexed source, for the sidebar Sources panel. */
  SOURCES_LIST_ALL: 'sources:listAll',
  /** Delete a source + cascade-delete its excerpts. */
  SOURCES_DELETE: 'sources:delete',
  /** Merge two sources: fold src's metadata into dest, move excerpts,
   *  rewrite `[[cite::src]]`, delete src folder (#90). */
  SOURCES_MERGE: 'sources:merge',
  /** Set/clear a source's reading-queue status (#116). */
  SOURCES_SET_READ_STATUS: 'sources:setReadStatus',
  /** Rename a source (upsert dc:title) (#765). */
  SOURCES_SET_TITLE: 'sources:setTitle',
  /** Set/clear a source's due-by date (#116). */
  SOURCES_SET_READ_DUE_BY: 'sources:setReadDueBy',
  /** Add a user tag to a source (#766). */
  SOURCES_ADD_TAG: 'sources:addTag',
  /** Remove a tag from a source (#766). */
  SOURCES_REMOVE_TAG: 'sources:removeTag',
  /** Resolve a built-in Reading Queue view (unread / reading /
   *  dueThisWeek / recentlyFinished) against the live graph (#116). */
  SOURCES_QUEUE_MEMBERS: 'sources:queueMembers',
  /** Sizes of all four Reading Queue views in one call (#2222). The sidebar's
   *  queue rows want four integers; asking `SOURCES_QUEUE_MEMBERS` four times
   *  instead made four full source-graph scans and shipped four whole
   *  `SourceMetadata[]` arrays over IPC so the renderer could read `.length`. */
  SOURCES_QUEUE_COUNTS: 'sources:queueCounts',
  /** Drop every API-derived `minerva:upstreamTag` from a source's
   *  meta.ttl and re-index (#473). User-authored body tags survive. */
  SOURCES_STRIP_UPSTREAM_TAGS: 'sources:stripUpstreamTags',
  /** Per-machine ingest preferences (#473): "Import upstream subject
   *  tags on source ingest" and friends. */
  INGEST_GET_SETTINGS: 'ingest:getSettings',
  INGEST_SET_SETTINGS: 'ingest:setSettings',
  /** Browser-clipper enable + pairing (#791). */
  CLIPPER_GET_STATE: 'clipper:getState',
  CLIPPER_SET_ENABLED: 'clipper:setEnabled',
  CLIPPER_REGENERATE_SECRET: 'clipper:regenerateSecret',
  /** Configured MCP servers (#2031): add/edit/remove, enable toggle (attempts
   *  a non-interactive connect), and an explicit interactive connect (may
   *  open a browser for OAuth, #2030). Every mutation returns the refreshed
   *  full list, matching the clipper convention above. */
  MCP_SERVERS_LIST: 'mcpServers:list',
  MCP_SERVERS_ADD: 'mcpServers:add',
  MCP_SERVERS_UPDATE: 'mcpServers:update',
  /** Add / edit a remote (HTTP) server (#2891): core, whether or not Local MCP servers is on. */
  MCP_SERVERS_ADD_REMOTE: 'mcpServers:addRemote',
  MCP_SERVERS_UPDATE_REMOTE: 'mcpServers:updateRemote',
  MCP_SERVERS_REMOVE: 'mcpServers:remove',
  MCP_SERVERS_SET_ENABLED: 'mcpServers:setEnabled',
  MCP_SERVERS_CONNECT: 'mcpServers:connect',
  /** Forget every "Don't ask again" MCP tool grant (#2439). Returns how many. */
  MCP_SERVERS_RESET_ALLOWED_TOOLS: 'mcpServers:resetAllowedTools',
  /** Smart-route ingest: takes a raw string from a clipboard paste or
   *  the "+" button, detects whether it's a DOI / arXiv id / PMID /
   *  URL, and dispatches to the matching ingest path (#473). */
  SOURCES_INGEST_SMART: 'sources:ingestSmart',
  /** Mine a source's References section via the LLM and return the
   *  parsed candidates for user approval (#106). */
  SOURCES_MINE_REFERENCES: 'sources:mineReferences',
  /** Materialise approved reference candidates as stub Source nodes
   *  + add `minerva:references` edges from the parent (#106). */
  SOURCES_CREATE_REFERENCE_STUBS: 'sources:createReferenceStubs',
  /** Resolve a stub source by searching CrossRef. Returns top-3
   *  candidates with confidence; the renderer surfaces them in a
   *  picker (or auto-applies the top one when confidence is high).
   *  (#107) */
  SOURCES_RESOLVE_STUB: 'sources:resolveStub',
  /** Apply the user-picked DOI to a stub source: rewrite meta.ttl
   *  with full CrossRef metadata + flip stubStatus to "resolved". */
  SOURCES_APPLY_STUB_RESOLUTION: 'sources:applyStubResolution',

  // Collections (#470)
  /** Read `.minerva/collections.json` as a CollectionsFile. */
  COLLECTIONS_LIST: 'collections:list',
  COLLECTIONS_CREATE: 'collections:create',
  COLLECTIONS_RENAME: 'collections:rename',
  COLLECTIONS_DELETE: 'collections:delete',
  COLLECTIONS_ADD_SOURCE: 'collections:addSource',
  COLLECTIONS_REMOVE_SOURCE: 'collections:removeSource',
  /** Broadcast from main when the collections file changes so any open
   *  sidebar refreshes its tree. */
  COLLECTIONS_CHANGED: 'collections:changed',
  /** Smart-collection CRUD (#470 phase 2). */
  COLLECTIONS_CREATE_SMART: 'collections:createSmart',
  COLLECTIONS_RENAME_SMART: 'collections:renameSmart',
  COLLECTIONS_DELETE_SMART: 'collections:deleteSmart',
  COLLECTIONS_UPDATE_SMART_PREDICATE: 'collections:updateSmartPredicate',
  /** Resolve a smart collection's members against the live graph.
   *  Returns the matching SourceMetadata[] sorted by title. */
  COLLECTIONS_SMART_MEMBERS: 'collections:smartMembers',
  /** Broadcast from main when a source is added/updated/removed so panels refresh. */
  SOURCES_CHANGED: 'sources:changed',

  /** Run a SQL query against the project's DuckDB (#232). */
  TABLES_QUERY: 'tables:query',
  /** Run SQL written inside a note — a vega `data.sql`/`data.table` binding or
   *  a `:::query-*` block — for the preview (#2448). Main always applies the
   *  registered-relations allowlist first: no file functions, no path-as-table. */
  TABLES_QUERY_NOTE: 'tables:queryNote',
  /** A query view's rows (#2944): SPARQL, or SQL through the note guard, as a typed schema and rows naming notes. */
  QUERY_VIEW_ROWS: 'queryViews:rows',
  /** List every registered CSV table with its columns + row count (#234, for autocomplete). */
  TABLES_LIST: 'tables:list',
  /** Broadcast from main when the set of registered DuckDB tables changes (#235). */
  TABLES_CHANGED: 'tables:changed',
  /** Broadcast from main when a CSV register would clobber an existing
   *  table name and got skipped (#354). Payload: \`CsvTableCollision\`. */
  TABLES_NAME_COLLISION: 'tables:nameCollision',

  /** Format a single file on disk (#153). Writes through the standard index+broadcast pipeline. */
  FORMATTER_FORMAT_FILE: 'formatter:formatFile',
  /** Format every .md under a relative folder (empty string = whole thoughtbase). */
  FORMATTER_FORMAT_FOLDER: 'formatter:formatFolder',
  /** Pure: format a content string and return the result (used for the active note's editor buffer). */
  FORMATTER_FORMAT_CONTENT: 'formatter:formatContent',
  /** Load per-rule enable + config map from .minerva/formatter.json. */
  FORMATTER_LOAD_SETTINGS: 'formatter:loadSettings',
  /** Write per-rule enable + config map to .minerva/formatter.json. */
  FORMATTER_SAVE_SETTINGS: 'formatter:saveSettings',

  // Graph
  MENU_OPEN_STOCK_QUERY: 'menu:openStockQuery',

  // Tools for Thought
  TOOL_INVOKE: 'tool:invoke',
  TOOL_EXECUTE: 'tool:execute',
  TOOL_STREAM: 'tool:stream',
  TOOL_CANCEL: 'tool:cancel',
  TOOL_GET_SETTINGS: 'tool:getSettings',
  TOOL_SET_SETTINGS: 'tool:setSettings',
  /** At-rest storage status of the API key, for the settings panel (#1326). */
  TOOL_GET_KEY_STORAGE: 'tool:getKeyStorage',
  /** Actively validate an API key against Anthropic (a free models.list GET). */
  TOOL_CHECK_CONNECTION: 'tool:checkConnection',
  /** Cached-or-fetched YouTube poster thumbnail bytes for a video id (offline). */
  YOUTUBE_THUMBNAIL: 'youtube:thumbnail',
  /** Prepare the system prompt + first message + model for a conversational tool. */
  TOOL_PREPARE_CONVERSATION: 'tool:prepareConversation',

  // Typed objects (type registry — #1062)
  /** List the current project's type catalog (stock + in-tree user types). */
  TYPES_LIST: 'types:list',
  /** A note's declared properties + current values, keyed to its type (#1063). */
  TYPES_NOTE_PROPERTIES: 'types:noteProperties',
  /** Every instance of a type + its property values, for the multi-view (#1070). */
  TYPES_INSTANCES: 'types:instances',
  /** Bulk `relativePath → typeId` map, so note lists can show a type icon per
   *  row without an N-call `types:noteProperties` fan-out. */
  TYPES_NOTE_TYPE_MAP: 'types:noteTypeMap',
  /** Save a new user object type derived from a note ("Save Note as Object Type"). */
  TYPES_SAVE: 'types:save',
  /** Delete a user object type by id (#1584). */
  TYPES_DELETE: 'types:delete',
  /** Delete a user type, optionally clearing `type:` from its instances (#1588). */
  TYPES_DELETE_SAFELY: 'types:deleteSafely',
  /** Rename a user type, migrating its instances' `type:` to the new id (#1588). */
  TYPES_RENAME: 'types:rename',

  // Skills (markdown skill files — #622)
  /** List the loaded skill catalog (metadata + load errors). */
  SKILLS_LIST: 'skills:list',
  /** Re-scan stock + user skill files and return the refreshed catalog. */
  SKILLS_RELOAD: 'skills:reload',
  /** Pick a .md file or skill folder and import it into ~/.minerva/skills/. */
  SKILLS_IMPORT: 'skills:import',
  /** Delete a user skill by id. */
  SKILLS_REMOVE: 'skills:remove',
  /** Reveal the user skills folder (~/.minerva/skills/) in the OS file manager. */
  SKILLS_REVEAL: 'skills:reveal',
  /** Persist the per-machine menu config (enabled / menu override / order). */
  SKILLS_MENU_CONFIG_SET: 'skills:menuConfig:set',

  // Proposals
  PROPOSAL_LIST: 'proposal:list',
  PROPOSAL_DETAIL: 'proposal:detail',
  PROPOSAL_APPROVE: 'proposal:approve',
  PROPOSAL_REJECT: 'proposal:reject',
  PROPOSAL_EXPIRE: 'proposal:expire',
  /** One-way broadcast: the pending-proposal set changed (filed in-app, filed
   *  out-of-process via the substrate server, approved, rejected, or expired).
   *  The renderer's proposals store re-fetches on this. Not an invoke channel,
   *  so it has no `ChannelMap` entry (#1524). */
  PROPOSALS_CHANGED: 'proposals:changed',
  /** renderer → main: a new pending proposal arrived while Minerva was
   *  unfocused — raise a native OS notification (#1541). */
  PROPOSALS_NOTIFY_ARRIVAL: 'proposals:notifyArrival',
  /** One-way broadcast: main → renderer request to surface the Proposals panel
   *  (e.g. the user clicked the native arrival notification, #1541). Not an
   *  invoke channel, so it has no `ChannelMap` entry. */
  PROPOSALS_SHOW: 'proposals:show',

  // Conversations
  CONVERSATION_CREATE: 'conversation:create',
  CONVERSATION_APPEND: 'conversation:append',
  CONVERSATION_ARCHIVE: 'conversation:archive',
  CONVERSATION_LOAD: 'conversation:load',
  CONVERSATION_LIST: 'conversation:list',
  CONVERSATION_LIST_ACTIVE: 'conversation:listActive',
  CONVERSATION_SEND: 'conversation:send',
  /** renderer → main: re-run the last turn after a failure. The user's message
   *  is already persisted, so this appends only the assistant reply (#1804). */
  CONVERSATION_RETRY: 'conversation:retry',
  CONVERSATION_STREAM: 'conversation:stream',
  CONVERSATION_CANCEL: 'conversation:cancel',
  /** A turn's next request is waiting for a slot or a rate limit (#2969); `status: null` once it runs. */
  CONVERSATION_WAIT: 'conversation:wait',
  /** main → renderer: a propose_notes tool call produced a draft for review. Payload is ConversationDraft. */
  CONVERSATION_DRAFT: 'conversation:draft',
  /** renderer → main: user approved a draft; file the bundle as a Proposal AND auto-approve it. */
  CONVERSATION_FILE_DRAFT: 'conversation:fileDraft',
  /** main → renderer: a propose_sources tool call produced a source-ingest draft for review. Payload is ConversationSourceDraft. */
  CONVERSATION_SOURCE_DRAFT: 'conversation:sourceDraft',
  /** renderer → main: user approved a source draft; run the ingest pipeline for each URL/identifier and return the per-source outcomes. */
  CONVERSATION_FILE_SOURCE_DRAFT: 'conversation:fileSourceDraft',
  /** main → renderer: a set_properties tool call produced a frontmatter-patch draft for review. Payload is ConversationPropertyDraft. */
  CONVERSATION_PROPERTY_DRAFT: 'conversation:propertyDraft',
  /** renderer → main: user approved a property draft; apply each {path, properties} patch and return the per-update outcomes. */
  CONVERSATION_FILE_PROPERTY_DRAFT: 'conversation:filePropertyDraft',
  /** main → renderer: a propose_source_properties tool call produced a source-meta draft for review (#103). Payload is ConversationSourcePropertyDraft. */
  CONVERSATION_SOURCE_PROPERTY_DRAFT: 'conversation:sourcePropertyDraft',
  /** renderer → main: user approved a source-property draft; upsert dc:abstract / thought:tldr into the source's meta.ttl and reindex. */
  CONVERSATION_FILE_SOURCE_PROPERTY_DRAFT: 'conversation:fileSourcePropertyDraft',
  /** main → renderer: a propose_claims tool call produced a key-claims draft for review (#104). Payload is ConversationClaimsDraft. */
  CONVERSATION_CLAIMS_DRAFT: 'conversation:claimsDraft',
  /** renderer → main: user approved a claims draft; file claim notes + excerpt nodes through the approval engine. */
  CONVERSATION_FILE_CLAIMS_DRAFT: 'conversation:fileClaimsDraft',
  /** main → renderer: a propose_compute tool call produced a code-cell draft for review (#245). Payload is ConversationComputeDraft. */
  CONVERSATION_COMPUTE_DRAFT: 'conversation:computeDraft',
  /** main → renderer: a propose_note_rename/move tool call produced a refactor draft for review (#912). Payload is ConversationRefactorDraft. */
  CONVERSATION_REFACTOR_DRAFT: 'conversation:refactorDraft',
  /** renderer → main: user approved a refactor draft — file + apply the note-refactor proposal (#912). */
  CONVERSATION_FILE_REFACTOR_DRAFT: 'conversation:fileRefactorDraft',
  /** main → renderer: a propose_reorganization tool call produced a batch plan for review (#914). Payload is ConversationReorgDraft. */
  CONVERSATION_REORG_DRAFT: 'conversation:reorgDraft',
  /** renderer → main: user approved a reorg plan — file + apply the selected items as one ordered bundle (#914). */
  CONVERSATION_FILE_REORG_DRAFT: 'conversation:fileReorgDraft',
  /** main → renderer: a propose_note_delete tool call produced a batch deletion for review. Payload is ConversationDeleteDraft. */
  CONVERSATION_DELETE_DRAFT: 'conversation:deleteDraft',
  /** renderer → main: user approved a deletion — file + apply the selected note-delete proposals as one bundle. */
  CONVERSATION_FILE_DELETE_DRAFT: 'conversation:fileDeleteDraft',
  /** main → renderer: a propose_note_body tool call produced an in-place rewrite for review (#937). Payload is ConversationNoteBodyDraft. */
  CONVERSATION_NOTE_BODY_DRAFT: 'conversation:noteBodyDraft',
  /** renderer → main: user approved a body rewrite — file + apply a note_rewrite proposal, then broadcast NOTEBASE_REWRITTEN. */
  CONVERSATION_FILE_NOTE_BODY_DRAFT: 'conversation:fileNoteBodyDraft',
  /** renderer → main: user clicked Run on a compute draft. Executes via the existing compute registry and appends the result to the conversation log. */
  CONVERSATION_RUN_COMPUTE_DRAFT: 'conversation:runComputeDraft',
  /** renderer → main: user clicked Insert into notebook on a compute draft. Appends the cell to a destination note with provenance frontmatter. */
  CONVERSATION_INSERT_COMPUTE_DRAFT: 'conversation:insertComputeDraft',
  CONVERSATION_SET_MODEL: 'conversation:setModel',
  /** Per-conversation reasoning-effort override (#825). */
  CONVERSATION_SET_EFFORT: 'conversation:setEffort',
  /** Rename a conversation (a `user` title, which auto-titling never overwrites); `null` clears it. */
  CONVERSATION_SET_TITLE: 'conversation:setTitle',
  /** main → renderer: a conversation got its model-written title after its first exchange. */
  CONVERSATION_TITLE_CHANGED: 'conversation:titleChanged',
  /** Client-side compaction (#824): summarize earlier turns into a fresh
   *  conversation, archiving the original. */
  CONVERSATION_COMPACT: 'conversation:compact',
  /** Fork a branch from a conversation (#2970): a child conversation linked to where it forked. */
  CONVERSATION_BRANCH: 'conversation:branch',
  /** main → renderer: a fork's progress (#2972), for its card in the parent's transcript. */
  CONVERSATION_FORK: 'conversation:fork',
  /** Send one message as several branches — models, perspectives or attempts — and join their answers (#2974). */
  CONVERSATION_ASK_PARALLEL: 'conversation:askParallel',
  /** Load tool-window UI state (.minerva/conversations/_ui.json). */
  CONVERSATION_UI_STATE_LOAD: 'conversation:uiStateLoad',
  /** Persist tool-window UI state (visibility, height, last-active tab). */
  CONVERSATION_UI_STATE_SAVE: 'conversation:uiStateSave',
  /** main → renderer: agent invoked the `ask_user` tool. Payload is AskUserRequest. */
  CONVERSATION_ASK_USER: 'conversation:askUser',
  /** renderer → main: user's reply to an ask_user prompt. Payload is { questionId, answer }. */
  CONVERSATION_ASK_USER_REPLY: 'conversation:askUserReply',
  /** main → renderer: mcp_call wants to run a tool not marked read-only (#2439).
   *  Payload is McpConfirmRequest; the card answers on the reply channel. */
  CONVERSATION_MCP_CONFIRM: 'conversation:mcpConfirm',
  /** renderer → main: Allow / Deny (+ "Don't ask again") for a pending card. */
  CONVERSATION_MCP_CONFIRM_REPLY: 'conversation:mcpConfirmReply',
  /** main → renderer: a drafted skill or plugin to show as a card (#2652). */
  CONVERSATION_EXTENSION_DRAFT: 'conversation:extensionDraft',
  /** renderer → main: what the user did with it (save, save to folder, dismiss); main does the writing. */
  CONVERSATION_EXTENSION_DRAFT_ACTION: 'conversation:extensionDraftAction',
  GRAPH_GROUND_CHECK: 'graph:groundCheck',
  INSPECTIONS_LIST: 'inspections:list',
  INSPECTIONS_RUN: 'inspections:run',
  INSPECTIONS_GET_SETTINGS: 'inspections:getSettings',
  INSPECTIONS_PLUGIN_CHECKS: 'inspections:pluginChecks',
  INSPECTIONS_THOUGHTBASE_CHECKS: 'inspections:thoughtbaseChecks',
  INSPECTIONS_SET_SETTINGS: 'inspections:setSettings',
  /** Broadcast: the cached inspection results changed (a run finished). */
  INSPECTIONS_CHANGED: 'inspections:changed',
  /** Broadcast: the project's graph changed — any note indexed or removed, by
   *  any write path (#2742). Coalesced; a signal, not a payload. */
  GRAPH_CHANGED: 'graph:changed',

  // Bookmarks
  BOOKMARKS_LOAD: 'bookmarks:load',
  BOOKMARKS_SAVE: 'bookmarks:save',

  // Tab session
  TABS_SAVE: 'tabs:save',
  TABS_LOAD: 'tabs:load',

  // Local per-note history (#1158)
  HISTORY_LIST: 'history:list',
  HISTORY_GET_REVISION: 'history:getRevision',
  HISTORY_RESTORE: 'history:restore',
  HISTORY_SET_LABEL: 'history:setLabel',
  HISTORY_LABEL_NOTES: 'history:labelNotes',
  /** Event: a note's revisions changed (captured / labeled / pruned). Payload
   *  is the note path, or null when a sweep touched many. */
  HISTORY_CHANGED: 'history:changed',
  HISTORY_GET_SETTINGS: 'history:getSettings',
  HISTORY_SET_SETTINGS: 'history:setSettings',
  /** Unified multi-file/directory timeline (#2090, epic #2088). */
  HISTORY_LIST_UNIFIED: 'history:listUnified',
  /** Batch point-in-time revert across a selection (#2091, epic #2088). */
  HISTORY_BATCH_REVERT: 'history:batchRevert',

  /** External file drag-drop ingestion (#259). Renderer hands over OS file paths. */
  FILES_DROP_IMPORT: 'files:dropImport',

  /** Notebook compute: dispatch a cell to its language's executor (#238). */
  COMPUTE_RUN_CELL: 'compute:runCell',
  /** Wipe and respawn the project's Python kernel. Loses every notebook's
   *  namespace state — palette command "Compute: Restart Python Kernel". */
  COMPUTE_RESTART_PYTHON_KERNEL: 'compute:restartPythonKernel',
  /** Send SIGINT to the active Python kernel so a runaway cell can
   *  be interrupted without losing namespace state — palette command
   *  "Compute: Interrupt Cell" (#372). POSIX-only for v1; Windows
   *  returns an unsupported-platform marker the UI surfaces as a
   *  "use Restart" suggestion. */
  COMPUTE_INTERRUPT_PYTHON: 'compute:interruptPython',
  /** Per-machine Python interpreter override (#374). */
  COMPUTE_GET_PYTHON_SETTINGS: 'compute:getPythonSettings',
  COMPUTE_SET_PYTHON_SETTINGS: 'compute:setPythonSettings',
  /** Probe a candidate interpreter (path or empty for the resolver
   *  default) for "does it run + what version". */
  COMPUTE_PROBE_PYTHON: 'compute:probePython',
  /** Open a native file picker scoped to executable files; returns the
   *  picked path or null on cancel. */
  COMPUTE_BROWSE_PYTHON: 'compute:browsePython',
  /** Per-project Python trust flag (#373). Read returns true once the
   *  user has OK'd cell execution for the current project; write is
   *  fired by the first-run trust dialog when the user clicks Run. */
  /** Content-addressed compute consent (#1412): is this exact cell consented
   *  (`cell`), the whole project blanket-trusted (`blanket`), or neither
   *  (`none`)? Replaces the old per-project boolean trust flag. */
  COMPUTE_CONSENT_STATUS: 'compute:consentStatus',
  /** Grant consent for this cell (`scope: 'cell'`) or the whole thoughtbase
   *  (`scope: 'project'`). Stored per-machine, never in the thoughtbase. */
  // Main asks with its own native dialog and records the answer (#2568);
  // replaces the renderer-callable compute:grantConsent.
  COMPUTE_REQUEST_CONSENT: 'compute:requestConsent',
  /** List every thoughtbase this machine has granted compute trust to, for the
   *  Settings → Compute management list (#1413). */
  COMPUTE_LIST_CONSENT: 'compute:listConsent',
  /** Revoke all compute consent (blanket + remembered cells) for a thoughtbase
   *  so its cells prompt eyes-on-code again (#1413). */
  COMPUTE_REVOKE_CONSENT: 'compute:revokeConsent',
  /** Reveal the per-machine compute execution audit log in the OS file manager
   *  (#1413). Creates an empty log first if none exists yet. */
  COMPUTE_REVEAL_AUDIT_LOG: 'compute:revealAuditLog',
  /** List every fence language that has a registered executor. Drives the editor's gutter. */
  COMPUTE_LANGUAGES: 'compute:languages',
  /** Save a cell's output as a first-class note with provenance (#244). */
  COMPUTE_SAVE_CELL_OUTPUT: 'compute:saveCellOutput',

  /** Publication: list every registered exporter for the menu + preview dialog (#282). */
  PUBLISH_LIST_EXPORTERS: 'publish:listExporters',
  /** Publication: resolve an ExportPlan so the preview can show includes / excludes. */
  PUBLISH_RESOLVE_PLAN: 'publish:resolvePlan',
  /** Publication: run an exporter end-to-end, writing files under the chosen output dir. */
  PUBLISH_RUN_EXPORT: 'publish:runExport',
  /** Main → the exporting window: render these live blocks (#2510). */
  PUBLISH_RENDER_LIVE_BLOCKS: 'publish:renderLiveBlocks',
  /** The window's answer to PUBLISH_RENDER_LIVE_BLOCKS (#2510). */
  PUBLISH_LIVE_BLOCKS_RENDERED: 'publish:liveBlocksRendered',
  /** Publication: list configured git-push targets for this thoughtbase (#254). */
  PUBLISH_LIST_TARGETS: 'publish:listTargets',
  /** Publication: add or replace a git-push target (#254). */
  PUBLISH_UPSERT_TARGET: 'publish:upsertTarget',
  /** Publication: remove a git-push target by id (#254). */
  PUBLISH_REMOVE_TARGET: 'publish:removeTarget',
  /** Publication: export + commit + push to a target (dryRun previews the diff) (#254). */
  PUBLISH_TO_GIT: 'publish:toGit',
  /** Validate S3 credentials/endpoint against the bucket (HeadBucket) — settings "Check connection" (#1444). */
  PUBLISH_CHECK_S3: 'publish:checkS3',
  /** Validate a GitHub token (GET /user) — publish dialog "Test connection" (#1508). */
  PUBLISH_CHECK_GITHUB: 'publish:checkGitHub',
  /** Menu → "Export…" — opens the preview dialog for a specific exporter id (payload). */
  MENU_EXPORT: 'menu:export',

  // Renderer → main (for menu-triggered main-process actions)
  APP_GET_INFO: 'app:getInfo',
  APP_GET_SHORTCUTS: 'app:getShortcuts',
  /** The OS locale with its region (`app.getSystemLocale()`) — the Calendar's Automatic week start (#2702). */
  APP_GET_SYSTEM_LOCALE: 'app:getSystemLocale',
  /** Whether this OS can record system audio — meeting recordings (#2731). */
  APP_SUPPORTS_SYSTEM_AUDIO: 'app:supportsSystemAudio',
  /** Start / stop the system-audio tap; its PCM arrives on APP_SYSTEM_AUDIO (#2731). */
  APP_START_SYSTEM_AUDIO: 'app:startSystemAudio',
  APP_STOP_SYSTEM_AUDIO: 'app:stopSystemAudio',
  /** Windows: let the next `getDisplayMedia` from this frame get loopback audio (#2985). */
  APP_ARM_SYSTEM_AUDIO_LOOPBACK: 'app:armSystemAudioLoopback',
  APP_SYSTEM_AUDIO: 'app:systemAudio',
  EXPORT_CSV: 'export:csv',
  /** Save a drawn image (a graph, #2961) where the user picks: the saved path, or null when cancelled. */
  EXPORT_IMAGE: 'export:image',
  SHELL_REVEAL_FILE: 'shell:revealFile',
  SHELL_OPEN_IN_DEFAULT: 'shell:openInDefault',
  SHELL_OPEN_IN_TERMINAL: 'shell:openInTerminal',
  SHELL_OPEN_EXTERNAL: 'shell:openExternal',
  /** Open the OS emoji picker over the focused text field. macOS-only; a
   *  no-op elsewhere (Electron exposes no equivalent). */
  SHELL_SHOW_EMOJI_PANEL: 'shell:showEmojiPanel',
  GRAPH_EXPORT: 'graph:export',

  // Privileged sites (per-machine domains the user has logged in to so
  // Minerva-initiated fetches can carry their session cookies).
  SITES_LIST: 'sites:list',
  SITES_ADD: 'sites:add',
  SITES_REMOVE: 'sites:remove',
  SITES_LOGIN: 'sites:login',
  SITES_LOGOUT: 'sites:logout',
} as const;
