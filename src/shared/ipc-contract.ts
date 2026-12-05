/**
 * Typed IPC contract — request/response (invoke) channels (#981, #1606).
 *
 * Began as the notebase domain; now spans EVERY domain — ~40 of them, incl.
 * notebase, sources, compute, graph, conversation, publish, skills, types,
 * collections, refactor, views, tags, … (one `ChannelMap` entry per invoke
 * channel).
 *
 * ONE source of truth linking channel ↔ handler ↔ preload ↔ client
 * signatures. Keys are the channel string literals (matching the
 * `Channels.*` values in `./channels`); values are the renderer-facing
 * signature `(...args) => ReturnValue`, where `ReturnValue` is the
 * RESOLVED value (Promises are unwrapped — the wrappers re-wrap).
 *
 * Coverage is enforced structurally, not by convention: the typed `handle()`
 * (main) and `invoke()` (preload) wrappers are both `<K extends keyof
 * ChannelMap>`, and no handler uses raw `ipcMain.handle`. So a new invoke
 * channel can't ship without a `ChannelMap` entry — it won't compile — and no
 * handler falls back to `unknown` args.
 *
 * Scope: invoke channels only. One-way `send`/event channels (`*:changed`,
 * `*:progress`, draft pushes) are typed separately (#1633).
 *
 * Pure type module: no runtime, no electron import. The typed
 * `handle`/`invoke` wrappers derive their arg + return types from here,
 * so a wrong param/return type fails `tsc` instead of silently
 * corrupting renderer state.
 */
import type { QueryLanguage, QueryRowsOptions, QueryRowsResult } from './views/query-view';
import type { LiveBlockRequest, LiveBlockResult } from './live-blocks';
import type { SystemAudioSupport } from './system-audio';
import type {
  NotebaseMeta,
  NoteFile,
  SearchInNotesOptions,
  SearchInNotesResult,
  ReplaceInNotesOptions,
  ReplaceInNotesResult,
  HeadingRenameCandidate,
  TagInfo,
  TaggedNote,
  TaggedSource,
  BookmarkNode,
  LayoutSession,
  TabSession,
  SavedQuery,
  SearchResult,
  OutgoingLink,
  Backlink,
  CitationGroup,
  SafeDeleteBlocker,
  WholeGraphResult,
  RelatedNotesResult,
  SourceDetail,
  CsvTableCollision,
} from './types';
import type { MindmapWalkOptions, MindmapWalkResult } from './mindmap/note-hierarchy';
import type { InspectionSettings, Inspection } from './inspections';
import type { ClipperState } from './clipper-pairing';
import type { McpServerDescriptor, McpServerStatus } from './mcp-servers';
import type { Proposal, ProposalApproveResult, ProposalRejectResult } from './proposals';
import type { GraphQueryResult } from './graph-query';
import type { BatchRevertResult, HistorySettings, LabelNotesResult, RevisionMeta, SelectionRoot, UnifiedTimelineEntry } from './history';
import type { CellResult, CellOutput, ComputeConsentSummary, PythonProbeResult, PythonSettings } from './compute/types';
import type { AutoLinkSuggestion } from './refactor/auto-link';
import type { TagMergePreview, TagMergeResult } from './refactor/merge-tag';
import type { AutoLinkInboundSuggestion } from './refactor/auto-link-inbound';
import type { FormatSettings } from './formatter/engine';
import type { FormatFileResult } from './formatter/types';
import type {
  ToolExecutionRequest,
  ToolExecutionResult,
  ConversationToolPayload,
  LLMSettingsView,
  LLMSettingsUpdate,
  ApiKeyStorage,
  ConnectionCheckResult,
} from './tools/types';
import type { SkillCatalogInfo } from './skills/types';
import type { TypeCatalogInfo, NoteTypedProperties, TypeInstancesResult, PropertyDef } from './objects/type-def';
import type { ProviderId } from './tools/providers';
import type { MenuConfig } from './skills/menu-config';
import type { CommandId } from './commands';
import type {
  SourceMetadata,
  CollectionsFile,
  Collection,
  SmartCollection,
  SmartCollectionPredicate,
  ReadStatus,
  MenuEditorState,
} from './types';
import type { ParsedReference } from './mine-references';
import type { ResolveCandidate } from './resolve-stub';
import type { Conversation, ConversationCreateOptions, ConversationMessage, ContextBundle, ConversationsUIState, CompactResult, BranchCreateOptions, ForkProgress, ParallelBranch } from './conversation';
import type { PrivilegedSite } from './privileged-sites';
import type { ConversationToolKey, AskUserRequest, McpConfirmRequest } from './conversation-tools';
import type { RemoteImageMode, RemoteImagePolicy, RemoteImageResult } from './remote-images';
import type { ExtensionDraftAction, ExtensionDraftActionResult, ExtensionDraftOffer } from './extensions/drafts';
import type { ConversationDraftBase } from './conversation-draft-base';
import type { PluginThemeList, ThemeMode } from './theme';
import type { Effort } from './tools/effort';
import type { ConversationDraft, FileDraftResult } from './conversation-drafts';
import type { ConversationSourceDraft, FileSourceDraftResult } from './conversation-source-drafts';
import type { ConversationPropertyDraft, FilePropertyDraftResult } from './conversation-property-drafts';
import type { ConversationSourcePropertyDraft, FileSourcePropertyDraftResult } from './conversation-source-property-drafts';
import type { ConversationClaimsDraft, FileClaimsDraftResult } from './conversation-claims-drafts';
import type { RunComputeDraftInput, RunComputeDraftResult, InsertComputeDraftInput, InsertComputeDraftResult } from './conversation-compute-drafts';
import type { ConversationRefactorDraft, ConversationReorgDraft, ConversationDeleteDraft } from './conversation-refactor-drafts';
import type { ConversationNoteBodyDraft, FileNoteBodyDraftResult } from './conversation-note-body-drafts';
import type { VocabularyImportPreview, VocabularyStatus } from './ontology-vocabularies';
import type { PluginList, PluginRecommendation, PluginSettingsPatch, PluginSettingsView } from './plugins/format';
import type { RequestWaitStatus } from './tools/concurrent-requests';

// `HeadingRenameCandidate` is part of the notebase wire contract (the
// NOTEBASE_HEADING_RENAME_SUGGESTED event payload) but isn't an
// invoke channel, so it isn't a ChannelMap key — reference it here to
// keep the import meaningful for the domain's type surface.
export type { HeadingRenameCandidate };

/**
 * One file to import via `dropImport` (#259, extended #2087). Mirrors
 * `DropImportEntry` in `src/main/notebase/folder-walk.ts` — this file stays
 * electron/main-free, so the shape is duplicated rather than imported.
 */
export interface DropImportEntry {
  /** Absolute path on disk to read source bytes from. */
  localPath: string;
  /** POSIX-separated path relative to the meaningful enclosing folder this
   *  entry was found under (a picked folder's name, or a zip's own stem),
   *  including that folder's own name as the first segment. Omitted for a
   *  flat single-file drop/pick with no enclosing folder. */
  relativePath?: string;
}

export interface DropImportResult {
  copied: Array<{ localPath: string; relativePath: string }>;
  ingestedPdfs: Array<{ localPath: string; sourceId: string; duplicate: boolean; title: string }>;
  rejected: Array<{ localPath: string; reason: string }>;
  /** True if a zip's entry count hit the bulk-ingest cap during extraction —
   *  the archive (or picked folder) may contain more files than landed. */
  capped: boolean;
}

export interface ChannelMap {
  'notebase:open': () => NotebaseMeta | null;
  'notebase:openPath': (rootPath: string) => NotebaseMeta;
  'notebase:newProject': () => NotebaseMeta | null;
  'notebase:openInNewWindow': () => NotebaseMeta | null;
  'notebase:newProjectInNewWindow': () => NotebaseMeta | null;
  'notebase:openPathInNewWindow': (rootPath: string) => NotebaseMeta;
  'notebase:installTutorial': () => NotebaseMeta | null;
  'notebase:installTutorialInNewWindow': () => NotebaseMeta | null;
  'notebase:close': () => null;
  'recent:clear': () => void;
  'notebase:listFiles': () => NoteFile[];
  'notebase:readFile': (relativePath: string) => string;
  'notebase:readBinary': (relativePath: string) => Uint8Array;
  'notebase:writeBinary': (relativePath: string, bytes: Uint8Array) => void;
  'images:cacheExternal': (url: string) => RemoteImageResult;
  'images:remotePolicy': () => RemoteImagePolicy;
  'images:allowRemoteHost': (host: string) => RemoteImagePolicy;
  'images:setRemoteMode': (mode: RemoteImageMode) => RemoteImagePolicy;
  'images:resetRemotePolicy': () => RemoteImagePolicy;
  'youtube:thumbnail': (id: string) => Uint8Array | null;
  'notebase:fileExists': (relativePath: string) => boolean;
  /** `opts.cause` names what made the save in Local History (a board move from a plugin view, #2828). */
  'notebase:writeFile': (relativePath: string, content: string, opts?: { cause?: string }) => void;
  'notebase:createFile': (relativePath: string) => void;
  'notebase:deleteFile': (relativePath: string) => void;
  'notebase:createFolder': (relativePath: string) => void;
  'notebase:deleteFolder': (relativePath: string) => void;
  'notebase:rename': (oldRelPath: string, newRelPath: string) => void;
  'notebase:mergePreview': (sourceRelPath: string, targetRelPath: string) => { linkOccurrences: number; affectedFiles: number };
  'notebase:merge': (sourceRelPath: string, targetRelPath: string, separator?: string) => { targetPath: string; mergeOffset: number; mergeLine: number; rewrittenLinks: number; rewrittenPaths: string[]; deletedSource: string };
  'notebase:copy': (srcRelPath: string, destRelPath: string) => void;
  'notebase:searchInNotes': (opts: SearchInNotesOptions) => SearchInNotesResult;
  'notebase:replaceInNotes': (opts: ReplaceInNotesOptions) => ReplaceInNotesResult;
  'notebase:renameAnchor': (targetRelativePath: string, oldSlug: string, newSlug: string) => { rewrittenPaths: string[] };
  'notebase:renameSource': (oldId: string, newId: string) => { rewrittenPaths: string[] };
  'notebase:renameExcerpt': (oldId: string, newId: string) => { rewrittenPaths: string[] };
  'notebase:getOnboardingDismissed': () => boolean;
  'notebase:setOnboardingDismissed': (dismissed: boolean) => void;
  /** Thoughtbase Properties (#1443): display name, folder basename, base IRI. */
  'notebase:getProperties': () => { displayName: string; folderName: string; baseUri: string };
  /** Set the display name ('' clears → folder basename); returns fresh meta. */
  'notebase:setDisplayName': (name: string) => NotebaseMeta;

  // Tags
  'tags:list': () => TagInfo[];
  'tags:notesByTag': (tag: string) => TaggedNote[];
  'tags:notesByTagPrefix': (prefix: string) => TaggedNote[];
  'tags:sourcesByTag': (tag: string) => TaggedSource[];
  'tags:allNames': () => string[];
  'tags:mergePreview': (from: string, to: string) => TagMergePreview;
  'tags:merge': (from: string, to: string) => TagMergeResult;

  // Templates
  'templates:list': () => { name: string; filename: string; plugin?: { id: string; name: string; version: string } }[];
  'templates:get': (filename: string) => string | null;
  'templates:saveAs': (name: string, content: string) => { name: string; filename: string };

  // Git (stubs)
  'git:status': () => { isRepo: boolean; branch: string | null; files: unknown[] };
  /** Rejects on any failure; resolves with the new commit's sha. */
  'git:commit': (message: string) => { sha: string };

  // Privileged sites
  'sites:list': () => PrivilegedSite[];
  'sites:add': (domain: string, label?: string) => PrivilegedSite;
  'sites:remove': (id: string) => void;
  'sites:login': (id: string) => void;
  'sites:logout': (id: string) => void;

  // Browser clipper
  'clipper:getState': () => ClipperState;
  'clipper:setEnabled': (enabled: boolean) => ClipperState;
  'clipper:regenerateSecret': () => ClipperState;

  // MCP servers (#2031)
  'mcpServers:list': () => McpServerStatus[];
  'mcpServers:add': (name: string, descriptor: McpServerDescriptor) => McpServerStatus[];
  'mcpServers:update': (id: string, patch: { name?: string; descriptor?: McpServerDescriptor }) => McpServerStatus[];
  'mcpServers:addRemote': (name: string, descriptor: McpServerDescriptor) => McpServerStatus[];
  'mcpServers:updateRemote': (id: string, patch: { name?: string; descriptor?: McpServerDescriptor }) => McpServerStatus[];
  'mcpServers:remove': (id: string) => McpServerStatus[];
  'mcpServers:setEnabled': (id: string, enabled: boolean) => McpServerStatus[];
  'mcpServers:connect': (id: string) => McpServerStatus[];
  'mcpServers:resetAllowedTools': () => number;

  // Export
  'export:csv': (csv: string) => void;
  /** `data` is the SVG's text, or the PNG's bytes as base64. Null: the save dialog was cancelled. */
  'export:image': (image: { name: string; format: 'png' | 'svg'; data: string }) => string | null;

  // Shell
  'shell:revealFile': (relativePath?: string) => void;
  'shell:openInDefault': (relativePath: string) => void;
  'shell:openInTerminal': (relativePath?: string) => void;
  'shell:openExternal': (url: string) => void;
  'shell:showEmojiPanel': () => void;

  // Bookmarks
  'bookmarks:load': () => BookmarkNode[];
  'bookmarks:save': (tree: BookmarkNode[]) => void;

  // Tab session
  'tabs:save': (session: LayoutSession) => void;
  'tabs:load': () => LayoutSession | TabSession | null;

  // Local per-note history (#1158)
  'history:list': (relativePath: string) => RevisionMeta[];
  'history:getRevision': (relativePath: string, ts: number) => string | null;
  'history:restore': (relativePath: string, ts: number) => void;
  'history:setLabel': (relativePath: string, ts: number, label: string | null) => void;
  'history:labelNotes': (relativePaths: string[], label: string) => LabelNotesResult;
  'history:getSettings': () => HistorySettings;
  'history:setSettings': (settings: HistorySettings) => HistorySettings;
  'history:listUnified': (livePaths: string[], selectionRoots: SelectionRoot[]) => UnifiedTimelineEntry[];
  'history:batchRevert': (livePaths: string[], selectionRoots: SelectionRoot[], ts: number) => BatchRevertResult;

  // Saved queries
  'queries:list': () => SavedQuery[];
  'queries:save': (scope: string, name: string, description: string, query: string, language: 'sparql' | 'sql', group?: string | null) => SavedQuery;
  'queries:delete': (filePath: string) => void;
  'queries:rename': (filePath: string, newName: string) => string;
  'queries:move': (filePath: string, newScope: 'project' | 'global') => string;
  'queries:setGroup': (filePath: string, group: string | null) => void;
  'queries:setOrder': (entries: Array<{ filePath: string; order: number | null }>) => void;

  // Saved views (typed-object multi-view presets — #1072)

  // Search
  'search:query': (query: string) => SearchResult[];

  // Links
  'links:outgoing': (relativePath: string) => OutgoingLink[];
  'links:backlinks': (relativePath: string) => Backlink[];
  'links:bundle': (relativePath: string) => { outgoing: OutgoingLink[]; backlinks: Backlink[] };
  'links:citationsForNote': (relativePath: string, content?: string) => CitationGroup[];
  'links:externalInbound': (paths: string[]) => SafeDeleteBlocker[];

  // Embeddings (semantic search)
  'embeddings:related': (relativePath: string, limit?: number) => RelatedNotesResult;
  'embeddings:unlinkedMentions': (relativePath: string, limit?: number) => RelatedNotesResult;
  'embeddings:searchText': (query: string, opts?: { limit?: number; kinds?: readonly ('note' | 'source' | 'excerpt')[]; excludePath?: string }) => RelatedNotesResult;

  // Graph
  /** A malformed/failing query is the `{ ok: false }` arm, not a rejection
   *  (#2363) — see `shared/graph-query.ts`. No project open throws. */
  'graph:query': (sparql: string) => GraphQueryResult;
  'graph:whole': (opts?: { tags?: boolean }) => WholeGraphResult;
  'graph:mindmap': (focus: string, opts: MindmapWalkOptions) => MindmapWalkResult;
  /** Rebase to a new base IRI + rebuild indexes (#1443 Part B); refuses when the
   *  review queue is non-empty. */
  'graph:setBaseUri': (uri: string) => { ok: true } | { ok: false; error: string };
  'graph:groundCheck': (claimText: string) => { node: string; label: string; type: string }[];
  'graph:export': () => void;
  // Maintenance commands (#2233) — see `main/maintenance-commands.ts`.
  'maintenance:rebuildIndexes': () => boolean;
  'maintenance:rebuildSemanticIndex': () => void;
  'maintenance:interruptCell': () => void;
  'maintenance:restartKernel': () => void;
  'graph:sourceDetail': (sourceId: string) => SourceDetail | null;
  'graph:excerptSource': (excerptId: string) => { sourceId: string } | null;
  'graph:attachExcerptEvidence': (excerptId: string, claimPath: string, role: 'grounds' | 'supports' | 'rebuts') => { ok: boolean; error?: string; proposalUri?: string };
  'graph:schemaForCompletion': () =>
    | { prefixes: Array<{ prefix: string; iri: string }>; predicates: Array<{ iri: string; prefixed?: string }>; classes: Array<{ iri: string; prefixed?: string }> }
    | null;
  'graph:aliasMap': () => Record<string, string>;
  'graph:aliasEntries': () => Array<{ alias: string; relativePath: string }>;
  'graph:frontmatterKeys': () => string[];

  // Inspections (graph health checks)
  'inspections:list': () => Inspection[];
  'inspections:run': () => Inspection[];
  'inspections:getSettings': () => InspectionSettings;
  /** The enabled plugins' SHACL checks (#2642), for Settings to list beside the built-ins. */
  'inspections:pluginChecks': () => import('./inspections').PluginInspectionDef[];
  /** The open thoughtbase's own SHACL checks and refused files (#2874); none with nothing open. */
  'inspections:thoughtbaseChecks': () => import('./inspections').ThoughtbaseInspections;
  /** Persist + return the saved (sanitized) settings, so the caller renders what
   *  actually landed rather than what it asked for. */
  'inspections:setSettings': (settings: InspectionSettings) => InspectionSettings;

  // Tables (DuckDB)
  'tables:query': (sql: string) =>
    | { ok: true; columns: string[]; rows: Record<string, unknown>[] }
    | { ok: false; error: string };
  /** Note-embedded SQL (#2448): the allowlist refusal is the `ok: false` arm. */
  'tables:queryNote': (sql: string) =>
    | { ok: true; columns: string[]; rows: Record<string, unknown>[] }
    | { ok: false; error: string };
  /** A query view's rows (#2944): a malformed query is the `ok: false` arm, rendered in place. */
  'queryViews:rows': (query: string, language: QueryLanguage, opts?: QueryRowsOptions) => QueryRowsResult;
  'tables:list': () => Array<{
    name: string;
    relativePath: string;
    columns: string[];
    rowCount: number;
    source: 'csv' | 'note';
    caption?: string;
    tableIndex?: number;
  }>;

  // App / build metadata
  'app:getInfo': () => { name: string; version: string; commit: string; buildDate: string; electron: string; chrome: string; node: string };
  'app:getShortcuts': () => Array<{ menu: string; items: Array<{ label: string; keys: string }> }>;
  'app:getSystemLocale': () => string;
  'app:supportsSystemAudio': () => SystemAudioSupport;
  'app:startSystemAudio': () => { sampleRate: number; channels: number };
  'app:stopSystemAudio': () => void;
  'app:armSystemAudioLoopback': () => void;

  // External-file drag-drop import + bulk ingest (#259, #2087)
  'files:dropImport': (targetFolder: string, entries: DropImportEntry[]) => DropImportResult;

  // Publication (export + git publish)
  'publish:listExporters': () => Array<{
    id: string;
    label: string;
    acceptedKinds: Array<'single-note' | 'folder' | 'project' | 'tree' | 'source'>;
    /** A built-in family, or a plugin exporter's own (#2648). */
    group: import('./export-groups').ExportGroupMeta;
    variantLabel?: string | undefined;
    variantOrder: number;
  }>;
  'publish:resolvePlan': (
    input: { kind: 'single-note' | 'folder' | 'project' | 'tree' | 'source'; relativePath?: string; maxDepth?: number },
    opts?: {
      exporterId?: string;
      linkPolicy?: 'drop' | 'inline-title' | 'follow-to-file';
      citationStyle?: string;
      citationLocale?: string;
      forceInclude?: string[];
      forceExclude?: string[];
    },
  ) => {
    exporterId: string;
    exporterLabel: string;
    inputs: Array<{ relativePath: string; kind: 'note' | 'source' | 'excerpt'; title: string; overridden: boolean }>;
    excluded: Array<{ relativePath: string; reason: string }>;
    citations: {
      styleId: string;
      localeId: string;
      availableStyles: Array<{ id: string; label: string }>;
      availableLocales: Array<{ id: string; label: string }>;
      bySource: Array<{ sourceId: string; title: string; refCount: number }>;
      missing: Array<{ id: string; kind: 'cite' | 'quote'; refCount: number }>;
    };
  };
  'publish:runExport': (args: {
    exporterId: string;
    input: { kind: 'single-note' | 'folder' | 'project' | 'tree' | 'source'; relativePath?: string; maxDepth?: number };
    outputDir?: string;
    linkPolicy?: 'drop' | 'inline-title' | 'follow-to-file';
    citationStyle?: string;
    citationLocale?: string;
    forceInclude?: string[];
    forceExclude?: string[];
    pdfProfile?: string;
  }) => { filesWritten: number; summary: string; outputDir: string; writtenPaths: string[] } | null;
  'publish:liveBlocksRendered': (requestId: string, results: LiveBlockResult[]) => void;
  'publish:listTargets': () => PublishTarget[];
  'publish:upsertTarget': (target: PublishTarget) => PublishTarget[];
  'publish:removeTarget': (id: string) => PublishTarget[];
  'publish:toGit': (
    targetId: string,
    opts?: { dryRun?: boolean; createRepo?: { private: boolean }; approveRemote?: string },
  ) =>
    | { ok: true; result: {
        targetId: string;
        dryRun: boolean;
        branch: string;
        branchCreated: boolean;
        changes: Array<{ path: string; status: 'added' | 'modified' | 'deleted' }>;
        committed: boolean;
        pushed: boolean;
        sha?: string;
        commitMessage?: string;
        repoMissing?: { owner: string; repo: string };
        remoteUnapproved?: { host: string; url: string; previous?: string };
        repoCreated?: boolean;
        pagesUrl?: string;
        pagesNote?: string;
      } }
    | { ok: false; error: string };
  /** Validate S3 credentials + endpoint against the bucket, before saving (#1444). */
  'publish:checkS3': (config: {
    bucket: string;
    endpoint?: string;
    region?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
  }) => ConnectionCheckResult;
  /** Validate a GitHub token (GET /user); blank tests the gh CLI / env fallback (#1508). */
  'publish:checkGitHub': (config: { token?: string }) => ConnectionCheckResult;

  // Compute (notebook cells)
  'compute:runCell': (language: string, code: string, notePath?: string) => CellResult;
  'compute:languages': () => string[];
  'compute:restartPythonKernel': () => void;
  'compute:interruptPython': () =>
    | { ok: true }
    | { ok: false; reason: 'no-kernel' | 'unsupported-platform' | 'signal-failed' };
  'compute:getPythonSettings': () => PythonSettings;
  'compute:setPythonSettings': (settings: PythonSettings) => void;
  'compute:probePython': (candidate?: string) => PythonProbeResult;
  'compute:browsePython': () => string | null;
  'compute:consentStatus': (language: string, code: string) => 'cell' | 'blanket' | 'none';
  'compute:requestConsent': (language: string, code: string, forceReview?: boolean) => 'cell' | 'project' | 'cancel';
  'compute:listConsent': () => ComputeConsentSummary[];
  'compute:revokeConsent': (rootPath: string) => void;
  'compute:revealAuditLog': () => void;
  'compute:saveCellOutput': (input: {
    sourcePath: string;
    cellLanguage: string;
    cellCode: string;
    output: CellOutput;
    destPath?: string;
    title?: string;
    pin?: boolean;
    forceOverwrite?: boolean;
  }) =>
    | { status: 'written'; derivedPath: string; cellId: string; injectedId: boolean; pinned: boolean }
    | { status: 'needs-confirm'; derivedPath: string; cellId: string; existingContent: string; pendingContent: string };

  // Bibliography (#113)
  'bibliography:listStyles': () => Array<{ id: string; label: string; isUser?: boolean; plugin?: string }>;
  'bibliography:getStyle': () => string;
  'bibliography:setStyle': (styleId: string) => void;
  'bibliography:generate': (relativePath: string) => { entriesCount: number; missingIds: string[]; changed: boolean; styleId: string };

  // User-imported CSL assets (#302)
  'csl:listUserStyles': () => Array<{ id: string; label: string; filePath: string }>;
  'csl:listUserLocales': () => Array<{ id: string; filePath: string }>;
  'csl:importStyle': () => { id: string; label: string; filePath: string } | null;
  'csl:importLocale': () => { id: string; filePath: string } | null;
  'csl:removeStyle': (id: string) => void;
  'csl:removeLocale': (id: string) => void;

  // A thoughtbase's own vocabularies (#2788)
  'ontology:list': () => VocabularyStatus[];
  /** `null`: the picker was cancelled. */
  'ontology:pickImport': () => VocabularyImportPreview | null;
  'ontology:import': (id: string) => VocabularyStatus[];
  'ontology:remove': (file: string) => VocabularyStatus[];

  // Plugins (#2634)
  'plugins:list': () => PluginList;
  'plugins:setEnabled': (id: string, enabled: boolean) => PluginList;
  'plugins:approveCode': (id: string) => PluginList;
  'plugins:remove': (id: string) => PluginList;
  /** `null`: the picker, or the Replace? question, was cancelled. */
  'plugins:installFolder': () => { id: string; name: string } | null;
  /** `null`: the picker, or the Replace? question, was cancelled. */
  'plugins:installZip': () => { id: string; name: string } | null;
  /** `null`: the Replace? question was cancelled. */
  'plugins:installGit': (spec: string) => { id: string; name: string } | null;
  /** `[]` with no thoughtbase open, the same as one recommending nothing. */
  'plugins:recommendations': () => PluginRecommendation[];
  'plugins:themes': () => PluginThemeList;
  'plugins:settings': (id: string) => PluginSettingsView;
  'plugins:setSettings': (id: string, patch: PluginSettingsPatch) => PluginSettingsView;
  'plugins:reveal': (id?: string) => void;
  'plugins:openSession': (pluginId: string, scope: string[], target?: import('./plugins/session').PluginSessionTarget) => { sessionId: string };
  'plugins:setSessionScope': (sessionId: string, scope: string[]) => void;
  'plugins:closeSession': (sessionId: string) => void;
  'plugins:runCommand': (pluginId: string, commandId: string, ctx: import('./plugins/format').PluginCommandContext) => import('./plugins/format').PluginCommandAction;
  'plugins:sessionEvent': (sessionId: string, event: import('./plugins/session').PluginHostEvent) => void;

  // Inline citation rendering
  'citation:renderInline': (refs: Array<{ kind: 'cite' | 'quote'; id: string }>) => { markers: string[]; bibliography: string[] | null; missing: string[]; styleId: string };

  // Refactor (LLM auto-tag / auto-link)
  'refactor:autoTagSuggest': (relativePath: string) => { added: string[] };
  'refactor:autoTagApply': (relativePath: string, acceptedTags: string[]) => { applied: string[] };
  'refactor:autoLinkSuggest': (relativePath: string) => { suggestions: AutoLinkSuggestion[]; candidateCount: number };
  'refactor:autoLinkApply': (relativePath: string, accepted: AutoLinkSuggestion[]) => { applied: AutoLinkSuggestion[]; skipped: AutoLinkSuggestion[] };
  'refactor:applySuggestedLink': (activeRelPath: string, targetRelPath: string) => { changed: boolean };
  'refactor:autoLinkInboundSuggest': (relativePath: string) => { suggestions: AutoLinkInboundSuggestion[]; candidateCount: number };
  'refactor:autoLinkInboundApply': (relativePath: string, accepted: AutoLinkInboundSuggestion[]) => { applied: AutoLinkInboundSuggestion[]; skipped: AutoLinkInboundSuggestion[]; touchedPaths: string[] };

  // Formatter (#153)
  'formatter:formatContent': (content: string, settings: FormatSettings, relativePath?: string) => string;
  'formatter:formatFile': (relativePath: string, settings: FormatSettings) => FormatFileResult;
  'formatter:formatFolder': (relDir: string, settings: FormatSettings) => { changedPaths: string[]; cascadedPaths: string[]; totalScanned: number };
  'formatter:loadSettings': () => FormatSettings;
  'formatter:saveSettings': (settings: FormatSettings) => void;

  // Tools for Thought (LLM)
  'tool:execute': (request: ToolExecutionRequest) => ToolExecutionResult;
  'tool:prepareConversation': (request: ToolExecutionRequest) => ConversationToolPayload;
  'tool:cancel': () => void;
  'tool:getSettings': () => LLMSettingsView;
  'tool:setSettings': (update: LLMSettingsUpdate) => void;
  'tool:getKeyStorage': () => ApiKeyStorage;
  'tool:checkConnection': (providerId: ProviderId, candidateKey?: string, baseURL?: string) => ConnectionCheckResult;

  // Typed objects (type registry — #1062)
  'types:list': () => TypeCatalogInfo;
  'types:noteProperties': (relativePath: string) => NoteTypedProperties;
  'types:instances': (typeId: string) => TypeInstancesResult;
  'types:noteTypeMap': () => Record<string, string>;
  'types:save': (input: { label: string; id?: string; properties: PropertyDef[]; icon?: string; color?: string; cover?: string; card?: string[]; parent?: string; template?: string }) => { id: string; filePath: string };
  'types:delete': (id: string) => void;
  'types:deleteSafely': (id: string, clearInstances: boolean) => { cleared: string[]; failed: { path: string; error: string }[] };
  'types:rename': (oldId: string, newLabel: string) => { newId: string; migrated: string[]; failed: { path: string; error: string }[] };

  // Skills (markdown skill files — #622)
  'skills:list': () => SkillCatalogInfo;
  'skills:reload': () => SkillCatalogInfo;
  'skills:import': () => { id: string; name: string } | null;
  'skills:remove': (id: string) => void;
  'skills:reveal': () => void;
  'skills:menuConfig:set': (config: MenuConfig) => MenuConfig;

  // Sources — ingest
  'sources:ingestUrl': (url: string) => { sourceId: string; relativePath: string; duplicate: boolean; title: string; kind?: 'web' | 'pdf' | 'text'; pageCount?: number; needsOcr?: boolean };
  'sources:ingestIdentifier': (identifier: string) => { sourceId: string; relativePath: string; duplicate: boolean; title: string; kind: 'doi' | 'arxiv' | 'pubmed'; pdfSaved: boolean; pdfError: string | null };
  'sources:ingestSmart': (rawInput: string) => { sourceId: string; duplicate: boolean; title: string; route: 'identifier' | 'url' };
  'sources:ingestFile': () => { sourceId: string; relativePath: string; duplicate: boolean; title: string; kind?: 'web' | 'pdf' | 'text'; pageCount?: number; needsOcr?: boolean } | null;
  /** Bulk ingest of a picked `.zip` archive or folder (#2087). `null` means
   *  the picker was cancelled. */
  'sources:ingestBulk': () => DropImportResult | null;
  'sources:importBibtex': () => {
    imported: Array<{ sourceId: string; title: string }>;
    duplicate: Array<{ sourceId: string; title: string }>;
    failed: Array<{ key: string; reason: string }>;
    parseErrors: number;
    totalEntries: number;
  } | null;
  'sources:importZoteroRdf': () => {
    imported: Array<{ sourceId: string; title: string; pdfAttached: boolean }>;
    duplicate: Array<{ sourceId: string; title: string }>;
    failed: Array<{ subject: string; reason: string }>;
    totalItems: number;
  } | null;

  // Sources — read / manage
  'sources:readPdf': (sourceId: string) => Uint8Array;
  'sources:hasPdf': (sourceId: string) => boolean;
  'sources:finishPdfOcr': (sourceId: string, pages: string[]) => void;
  'sources:listAll': () => SourceMetadata[];
  'sources:delete': (sourceId: string) => { sourceId: string; excerptsRemoved: number };
  'sources:merge': (params: { srcId: string; destId: string }) => {
    destId: string;
    removedId: string;
    excerptsMoved: number;
    notesRewritten: number;
    metadataAdded: string[];
    artifactsCopied: string[];
  };
  'sources:setReadStatus': (params: { sourceId: string; status: ReadStatus | null }) => void;
  'sources:setTitle': (params: { sourceId: string; title: string }) => void;
  'sources:setReadDueBy': (params: { sourceId: string; dueBy: string | null }) => void;
  'sources:addTag': (params: { sourceId: string; tag: string }) => void;
  'sources:removeTag': (params: { sourceId: string; tag: string }) => void;
  'sources:queueMembers': (view: 'unread' | 'reading' | 'dueThisWeek' | 'recentlyFinished') => SourceMetadata[];
  'sources:queueCounts': () => Record<'unread' | 'reading' | 'dueThisWeek' | 'recentlyFinished', number>;
  'sources:stripUpstreamTags': (sourceId: string) => { removed: number };

  // Sources — references (#106/#107)
  'sources:mineReferences': (sourceId: string) => ParsedReference[];
  'sources:createReferenceStubs': (params: { sourceId: string; refs: ParsedReference[] }) => {
    created: Array<{ sourceId: string; title: string }>;
    matchedExisting: Array<{ sourceId: string; title: string }>;
    skipped: Array<{ reason: string; raw: string }>;
  };
  'sources:resolveStub': (sourceId: string) => ResolveCandidate[];
  'sources:applyStubResolution': (params: { sourceId: string; doi: string }) => { ok: boolean };

  // Sources — excerpts
  'sources:createExcerpt': (params: { sourceId: string; citedText: string; page?: number | null; pageRange?: string | null; locationText?: string | null }) => { excerptId: string; relativePath: string; duplicate: boolean };

  // Ingest settings (per-machine)
  'ingest:getSettings': () => { importUpstreamTags: boolean };
  'ingest:setSettings': (settings: { importUpstreamTags: boolean }) => void;

  // Excerpt → note folder default (#101)
  'excerpt:getNoteFolder': () => string;
  'excerpt:setNoteFolder': (folder: string) => void;

  // Collections (#470)
  'collections:list': () => CollectionsFile;
  'collections:create': (args: { name: string; parent?: string | null }) => Collection;
  'collections:rename': (args: { id: string; name: string }) => void;
  'collections:delete': (id: string) => void;
  'collections:addSource': (args: { collectionId: string; sourceId: string }) => void;
  'collections:removeSource': (args: { collectionId: string; sourceId: string }) => void;
  'collections:createSmart': (args: { name: string; predicate: SmartCollectionPredicate }) => SmartCollection;
  'collections:renameSmart': (args: { id: string; name: string }) => void;
  'collections:deleteSmart': (id: string) => void;
  'collections:updateSmartPredicate': (args: { id: string; predicate: SmartCollectionPredicate }) => void;
  'collections:smartMembers': (id: string) => SourceMetadata[];

  // Proposals (approval engine)
  'proposal:list': (status?: string) => Proposal[];
  'proposal:detail': (uri: string) => Proposal | null;
  'proposal:approve': (uri: string) => ProposalApproveResult;
  'proposal:reject': (uri: string) => ProposalRejectResult;
  'proposal:expire': () => number;
  'proposals:notifyArrival': (arg: { count: number; proposer: string }) => void;

  // Conversations
  'conversation:create': (contextBundle: ContextBundle, triggerNodeUri?: string, options?: ConversationCreateOptions) => Conversation;
  'conversation:append': (id: string, role: ConversationMessage['role'], content: string) => Conversation;
  'conversation:archive': (id: string) => Conversation;
  'conversation:load': (id: string) => Conversation | null;
  'conversation:list': () => Conversation[];
  'conversation:listActive': () => Conversation[];
  'conversation:send': (convId: string, userMessage: string, systemPrompt?: string, currentNotePath?: string, extraTools?: ConversationToolKey[]) => Conversation;
  'conversation:retry': (convId: string, systemPrompt?: string, currentNotePath?: string, extraTools?: ConversationToolKey[]) => Conversation;
  'conversation:cancel': (conversationId: string) => void;
  'conversation:uiStateLoad': () => ConversationsUIState;
  'conversation:uiStateSave': (state: ConversationsUIState) => void;
  'conversation:askUserReply': (questionId: string, answer: string) => void;
  'conversation:mcpConfirmReply': (requestId: string, allow: boolean, remember: boolean) => void;
  'conversation:extensionDraftAction': (offerId: string, action: ExtensionDraftAction) => ExtensionDraftActionResult;
  'conversation:setModel': (conversationId: string, model: string | undefined) => Conversation;
  'conversation:setEffort': (conversationId: string, effort: Effort | undefined) => Conversation;
  'conversation:setTitle': (conversationId: string, title: string | null) => Conversation;
  'conversation:compact': (conversationId: string) => CompactResult;
  'conversation:branch': (parentId: string, options: BranchCreateOptions) => Conversation;
  'conversation:askParallel': (conversationId: string, message: string, branches: ParallelBranch[], currentNotePath?: string, join?: string) => void;

  // Conversation draft filing (renderer approves an inline card)
  'conversation:fileDraft': (draft: ConversationDraft) => FileDraftResult;
  'conversation:fileSourceDraft': (draft: ConversationSourceDraft) => FileSourceDraftResult;
  'conversation:filePropertyDraft': (draft: ConversationPropertyDraft) => FilePropertyDraftResult;
  'conversation:fileSourcePropertyDraft': (draft: ConversationSourcePropertyDraft) => FileSourcePropertyDraftResult;
  'conversation:fileClaimsDraft': (draft: ConversationClaimsDraft) => FileClaimsDraftResult;
  'conversation:runComputeDraft': (input: RunComputeDraftInput) => RunComputeDraftResult;
  'conversation:insertComputeDraft': (input: InsertComputeDraftInput) => InsertComputeDraftResult;
  'conversation:fileRefactorDraft': (draft: ConversationRefactorDraft) => { proposalUri: string | null; applied: boolean };
  'conversation:fileReorgDraft': (draft: ConversationReorgDraft, selected: Array<{ fromPath: string; toPath: string }>) => { proposalUri: string | null; applied: boolean };
  'conversation:fileDeleteDraft': (draft: ConversationDeleteDraft, selected: string[]) => { proposalUri: string | null; applied: boolean };
  'conversation:fileNoteBodyDraft': (draft: ConversationNoteBodyDraft, selected: string[]) => FileNoteBodyDraftResult;
}

/**
 * One-way (main → renderer) event channels (#1633). The invoke contract above
 * is request/response; these are `webContents.send` broadcasts (file/graph change
 * notifications, ingest progress). Each key is the channel string literal; each
 * value is the *payload* signature `(...args) => void`. The typed `broadcast`
 * (main) and `subscribe` (preload) wrappers derive their arg types from here, so
 * a sender and a subscriber that disagree fail `tsc` instead of the payload
 * arriving as `unknown` — the drift this closes for the payloaded event channels
 * the API review flagged (`*:changed` / `*:progress` / file + rename events).
 *
 * Rollout is staged: this first batch covers the data-broadcast events. The
 * conversation-draft, streaming, and `menu:*` command channels still use the
 * legacy `subscribeIpc` forwarder and will move here next.
 */

export interface EventMap {
  'project:opened': (meta: { rootPath: string; name: string }) => void;
  'notebase:fileChanged': (path: string) => void;
  'notebase:fileCreated': (path: string) => void;
  'notebase:fileDeleted': (path: string) => void;
  'notebase:renamed': (transitions: Array<{ old: string; new: string; folder?: boolean }>) => void;
  'notebase:rewritten': (paths: string[]) => void;
  'notebase:headingRenameSuggested': (candidate: HeadingRenameCandidate) => void;
  'embeddings:backfillProgress': (p: { done: number; total: number; running: boolean }) => void;
  'maintenance:progress': (p: import('./maintenance').MaintenanceProgress) => void;
  'sources:changed': () => void;
  'sources:importBibtexProgress': (progress: { done: number; total: number; currentTitle: string }) => void;
  'sources:importZoteroRdfProgress': (progress: { done: number; total: number; currentTitle: string }) => void;
  'excerpts:changed': () => void;
  'collections:changed': () => void;
  'tables:changed': () => void;
  'tables:nameCollision': (collision: CsvTableCollision) => void;
  'proposals:changed': () => void;
  /** Plugins changed and have been applied (#2634). */
  'plugins:changed': () => void;
  /** A plugin asked its window to do something (#2825). */
  'plugins:intent': (event: import('./plugins/session').PluginIntentEvent) => void;
  /** A health-check run finished; the cached inspection list moved (#1795). */
  'inspections:changed': () => void;
  /** The project's graph changed — any note indexed or removed (#2742). */
  'graph:changed': () => void;
  /** A note's revisions changed — the note path, or null when a prune sweep
   *  touched many (#1834). */
  'history:changed': (relPath: string | null) => void;
  'proposals:show': () => void;
  // Conversation-draft cards — all carry ConversationDraftBase on the wire
  // (draftEmit); the renderer refines to the specific draft type.
  'conversation:draft': (draft: ConversationDraftBase) => void;
  'conversation:sourceDraft': (draft: ConversationDraftBase) => void;
  'conversation:propertyDraft': (draft: ConversationDraftBase) => void;
  'conversation:sourcePropertyDraft': (draft: ConversationDraftBase) => void;
  'conversation:claimsDraft': (draft: ConversationDraftBase) => void;
  'conversation:computeDraft': (draft: ConversationDraftBase) => void;
  'conversation:refactorDraft': (draft: ConversationDraftBase) => void;
  'conversation:reorgDraft': (draft: ConversationDraftBase) => void;
  'conversation:deleteDraft': (draft: ConversationDraftBase) => void;
  'conversation:noteBodyDraft': (draft: ConversationDraftBase) => void;
  // Conversation + tool streaming / prompts
  'conversation:stream': (chunk: { conversationId: string; text: string }) => void;
  'conversation:wait': (wait: { conversationId: string; status: RequestWaitStatus }) => void;
  'conversation:askUser': (req: AskUserRequest) => void;
  'conversation:titleChanged': (change: { conversationId: string; title: string }) => void;
  'conversation:fork': (progress: ForkProgress) => void;
  /** Interleaved float32 PCM from the system-audio tap, whole frames (#2731). */
  'app:systemAudio': (chunk: Uint8Array) => void;
  'publish:renderLiveBlocks': (request: { requestId: string; blocks: LiveBlockRequest[] }) => void;
  'conversation:mcpConfirm': (req: McpConfirmRequest) => void;
  'conversation:extensionDraft': (offer: ExtensionDraftOffer) => void;
  'images:remotePolicyChanged': (change: { rootPath: string; policy: RemoteImagePolicy }) => void;
  'tool:stream': (chunk: string) => void;
  'tool:invoke': (toolId: string) => void;
  // Native-menu channels (#1633). Every argument-free menu item is a command,
  // sent as `menu:command` with its id (#2625); these four carry a payload.
  'menu:setTheme': (mode: ThemeMode) => void;
  /** Run a registered command (#2625) — what every other menu item sends. */
  'menu:command': (id: CommandId) => void;
  /** Run a plugin's command (#2879), from the menu its plugin put it in. */
  'menu:pluginCommand': (ref: { pluginId: string; commandId: string }) => void;
  // Renderer → main reports the menu's radio and gating read.
  'menu:reportTheme': (mode: ThemeMode) => void;
  'menu:reportEditorState': (state: MenuEditorState) => void;
  'menu:openStockQuery': (payload: { query: string; language: 'sparql' | 'sql' }) => void;
  'menu:export': (exporterId: string) => void;
  'menu:openRecentProject': (path: string) => void;
}

/** A configured publish destination (#254; multi-transport #1444). Mirror of the
 *  main-side `PublishTarget` (project-config) + renderer `PublishTarget`. */
interface PublishTargetBase {
  id: string;
  label: string;
  exporter: string;
  subdir?: string;
}
export interface GitPublishTarget extends PublishTargetBase {
  kind?: 'git';
  gitRemote: string;
  gitBranch: string;
  commitMessageTemplate?: string;
}
export interface S3PublishTarget extends PublishTargetBase {
  kind: 's3';
  bucket: string;
  endpoint?: string;
  region?: string;
  accessKeyId?: string;
  /** Write-only on upsert (tri-state); never returned by the read path. */
  secretAccessKey?: string;
  /** Read-only: a secret is stored. */
  hasSecret?: boolean;
}
export type PublishTarget = GitPublishTarget | S3PublishTarget;
