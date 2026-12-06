import type { QueryLanguage, QueryRowsOptions, QueryRowsResult } from '../../../shared/views/query-view';
import type { NoteFile, NotebaseMeta, TagInfo, TaggedNote, TaggedSource, SavedQuery, SearchResult, OutgoingLink, Backlink, TabSession, LayoutSession, BookmarkNode, SourceDetail, SearchInNotesOptions, SearchInNotesResult, ReplaceInNotesOptions, ReplaceInNotesResult, HeadingRenameCandidate, MenuEditorState } from '../../../shared/types';
import type { SystemAudioSupport } from '../../../shared/system-audio';
import type { PluginHostEvent, PluginIntentEvent, PluginSessionTarget } from '../../../shared/plugins/session';
import type { PluginCommandAction, PluginCommandContext } from '../../../shared/plugins/format';
import type { LiveBlockRequest, LiveBlockResult } from '../../../shared/live-blocks';
import type { Conversation, ConversationCreateOptions, ContextBundle, ConversationMessage } from '../../../shared/conversation';
import type { ToolExecutionRequest, ToolExecutionResult, ConversationToolPayload } from '../../../shared/tools/types';
import type { Inspection, InspectionSettings, PluginInspectionDef, ThoughtbaseInspections } from '../../../shared/inspections';
import type { ClipperState } from '../../../shared/clipper-pairing';
import type { McpServerDescriptor, McpServerStatus } from '../../../shared/mcp-servers';
import type { Proposal, ProposalApproveResult, ProposalRejectResult } from '../../../shared/proposals';
import type { GraphQueryResult } from '../../../shared/graph-query';
import type { TagMergePreview, TagMergeResult } from '../../../shared/refactor/merge-tag';
import type { MaintenanceProgress } from '../../../shared/maintenance';
import type { PluginThemeList, ThemeMode } from '../../../shared/theme';
import type { CommandId } from '../../../shared/commands';
import type { BatchRevertResult, HistorySettings, LabelNotesResult, RevisionMeta, SelectionRoot, UnifiedTimelineEntry } from '../../../shared/history';
import type { PreloadApi } from '../../../preload/preload';

export interface NotebaseApi {
  open(): Promise<NotebaseMeta | null>;
  openPath(rootPath: string): Promise<NotebaseMeta>;
  newProject(): Promise<NotebaseMeta | null>;
  /** Pick a dir, create a fresh window, open the project there. Returns the picked meta or null. */
  openInNewWindow(): Promise<NotebaseMeta | null>;
  /** Pick a dir for a new project, create a fresh window, initialise there. */
  newProjectInNewWindow(): Promise<NotebaseMeta | null>;
  /** Open a known path in a fresh window (used by Recent Thoughtbases → new window). */
  openPathInNewWindow(rootPath: string): Promise<NotebaseMeta>;
  /** Copy the bundled tutorial thoughtbase to a picked dir and open it (#1542).
   *  Returns the installed meta, or null if the user cancelled the picker. */
  installTutorial(): Promise<NotebaseMeta | null>;
  /** Install the tutorial into a fresh window (#1544) — used when another
   *  thoughtbase is already open so the current one stays put. */
  installTutorialInNewWindow(): Promise<NotebaseMeta | null>;
  close(): Promise<null>;
  clearRecent(): Promise<void>;
  listFiles(): Promise<NoteFile[]>;
  readFile(relativePath: string): Promise<string>;
  /** Binary-safe read for images / pdfs / other non-text assets (#244). */
  readBinary(relativePath: string): Promise<Uint8Array>;
  /** Binary-safe write — used by the editor's image-upload path (#455). */
  writeBinary(relativePath: string, bytes: Uint8Array): Promise<void>;
  /** Cheap existence check — used to dedupe content-hashed assets (#455). */
  fileExists(relativePath: string): Promise<boolean>;
  /** `opts.cause` names what made the save in Local History (#2828). */
  writeFile(relativePath: string, content: string, opts?: { cause?: string }): Promise<void>;
  createFile(relativePath: string): Promise<void>;
  deleteFile(relativePath: string): Promise<void>;
  createFolder(relativePath: string): Promise<void>;
  deleteFolder(relativePath: string): Promise<void>;
  rename(oldRelPath: string, newRelPath: string): Promise<void>;
  mergePreview(sourceRelPath: string, targetRelPath: string): Promise<{
    linkOccurrences: number;
    affectedFiles: number;
  }>;
  merge(sourceRelPath: string, targetRelPath: string, separator?: string): Promise<{
    targetPath: string;
    mergeOffset: number;
    mergeLine: number;
    rewrittenLinks: number;
    rewrittenPaths: string[];
    deletedSource: string;
  }>;
  copy(srcRelPath: string, destRelPath: string): Promise<void>;
  searchInNotes(opts: SearchInNotesOptions): Promise<SearchInNotesResult>;
  replaceInNotes(opts: ReplaceInNotesOptions): Promise<ReplaceInNotesResult>;
  onFileChanged(cb: (path: string) => void): () => void;
  onFileCreated(cb: (path: string) => void): () => void;
  onFileDeleted(cb: (path: string) => void): () => void;
  onRenamed(cb: (transitions: Array<{ old: string; new: string; folder?: boolean }>) => void): () => void;
  onRewritten(cb: (paths: string[]) => void): () => void;
  onHeadingRenameSuggested(cb: (candidate: HeadingRenameCandidate) => void): () => void;
  renameAnchor(targetRelativePath: string, oldSlug: string, newSlug: string): Promise<{ rewrittenPaths: string[] }>;
  renameSource(oldId: string, newId: string): Promise<{ rewrittenPaths: string[] }>;
  renameExcerpt(oldId: string, newId: string): Promise<{ rewrittenPaths: string[] }>;
  /** Per-project flag toggled by the "Don't show again" control on the
   *  new-thoughtbase onboarding modal. Default false; set on user opt-out. */
  getOnboardingDismissed(): Promise<boolean>;
  setOnboardingDismissed(dismissed: boolean): Promise<void>;
  /** Thoughtbase Properties (#1443): display name, folder basename, base IRI. */
  getProperties(): Promise<{ displayName: string; folderName: string; baseUri: string }>;
  /** Set the display name ('' clears → folder basename); resolves to fresh meta. */
  setDisplayName(name: string): Promise<import('../../../shared/types').NotebaseMeta>;
}

export type {
  SearchInNotesOptions,
  SearchInNotesMatch,
  SearchInNotesFileResult,
  SearchInNotesResult,
  ReplaceInNotesSelection,
  ReplaceInNotesOptions,
  ReplaceInNotesResult,
  HeadingRenameCandidate,
} from '../../../shared/types';

export interface LinksApi {
  outgoing(relativePath: string): Promise<OutgoingLink[]>;
  backlinks(relativePath: string): Promise<Backlink[]>;
  /** Coalesced fetch (#351) — both directions in one IPC. */
  bundle(relativePath: string): Promise<{ outgoing: OutgoingLink[]; backlinks: Backlink[] }>;
  /** Per-source citation aggregation for the active note (#111). */
  citationsForNote(
    relativePath: string,
    content?: string,
  ): Promise<import('../../../shared/types').CitationGroup[]>;
  /** Safe-delete pre-flight (#429): inbound edges from outside `paths`. */
  externalInbound(
    paths: string[],
  ): Promise<import('../../../shared/types').SafeDeleteBlocker[]>;
}

export interface QueriesApi {
  list(): Promise<SavedQuery[]>;
  save(scope: string, name: string, description: string, query: string, language: 'sparql' | 'sql', group?: string | null): Promise<SavedQuery>;
  delete(filePath: string): Promise<void>;
  rename(filePath: string, newName: string): Promise<string>;
  /** Move a query between scopes (#314). */
  move(filePath: string, newScope: 'project' | 'global'): Promise<string>;
  /** Re-tag a query's @group (#315). */
  setGroup(filePath: string, group: string | null): Promise<void>;
  /** Apply a new @order across many queries at once (#315 — drag-reorder). */
  setOrder(entries: Array<{ filePath: string; order: number | null }>): Promise<void>;
}

export interface SearchApi {
  query(query: string): Promise<SearchResult[]>;
}

export interface GitApi {
  status(): Promise<{ isRepo: boolean; branch: string | null; files: unknown[] }>;
  /** Rejects on any failure; resolves with the new commit's sha. */
  commit(message: string): Promise<{ sha: string }>;
}

export interface GraphApi {
  /** Run user SPARQL. Does NOT reject for a malformed/failing query — that is
   *  the `{ ok: false; error }` arm (#2363); it rejects only when no project is
   *  open. For fixed app-authored SPARQL, wrap in `unwrapGraphQuery`. */
  query(sparql: string): Promise<GraphQueryResult>;
  /** The whole thoughtbase as a graph (#2958): every note and edge, `tags` drawn when asked. */
  whole(opts?: { tags?: boolean }): Promise<import('../../../shared/types').WholeGraphResult>;
  /** A hierarchy of notes out from `focus` along a relation, for a `:::mindmap` block (#2966). */
  mindmap(focus: string, opts: import('../../../shared/mindmap/note-hierarchy').MindmapWalkOptions): Promise<import('../../../shared/mindmap/note-hierarchy').MindmapWalkResult>;
  /** Rebase to a new base IRI + rebuild indexes (#1443 Part B). */
  setBaseUri(uri: string): Promise<{ ok: true } | { ok: false; error: string }>;
  groundCheck(claimText: string): Promise<{ node: string; label: string; type: string }[]>;
  inspections(): Promise<Inspection[]>;
  runInspections(): Promise<Inspection[]>;
  /** Which health checks run, and the day thresholds (#1792). Per machine. */
  inspectionSettings(): Promise<InspectionSettings>;
  /** The enabled plugins' SHACL checks (#2642), listed in Settings beside the built-ins. */
  inspectionPluginChecks(): Promise<PluginInspectionDef[]>;
  /** The open thoughtbase's own SHACL checks, and the files it refused (#2874). */
  inspectionThoughtbaseChecks(): Promise<ThoughtbaseInspections>;
  /** Resolves to the settings as SAVED — out-of-range days are clamped and
   *  unknown check ids dropped, so the panel re-renders from the truth. */
  setInspectionSettings(settings: InspectionSettings): Promise<InspectionSettings>;
  /** Fires when a health-check run finishes — including the automatic ones, so
   *  a panel showing results can refresh instead of going stale (#1795). */
  onInspectionsChanged(cb: () => void): () => void;
  /** Fires when the project's graph changes — a note indexed or removed by any
   *  write path, coalesced (#2742). Subscribe in a store (`graph-revision`). */
  onChanged(cb: () => void): () => void;
  export(): Promise<void>;
  /** `null` means exactly one thing: the graph has no such source. Rejects if
   *  no project is open (#1841). */
  sourceDetail(sourceId: string): Promise<SourceDetail | null>;
  /** `null` means exactly one thing: no source anchors that excerpt. Rejects if
   *  no project is open (#1841). */
  excerptSource(excerptId: string): Promise<{ sourceId: string } | null>;
  /** Attach an excerpt as grounds/supports/rebuts evidence for a claim (#1073) —
   *  files a pending proposal reviewed in the Proposals panel. */
  attachExcerptEvidence(excerptId: string, claimPath: string, role: 'grounds' | 'supports' | 'rebuts'): Promise<{ ok: boolean; error?: string; proposalUri?: string }>;
  /** `null` with no project open — a legitimate `withRootPathOr(null, …)`
   *  answer, not an error (#1920: this file previously omitted it). */
  schemaForCompletion(): Promise<{
    prefixes: Array<{ prefix: string; iri: string }>;
    predicates: Array<{ iri: string; prefixed?: string }>;
    classes: Array<{ iri: string; prefixed?: string }>;
  } | null>;
  /** Frontmatter alias → relativePath snapshot (#469). Lower-cased keys. */
  aliasMap(): Promise<Record<string, string>>;
  /** Entries form of the alias map preserving original casing — used
   *  by the wiki-link autocomplete to suggest aliases (#492). */
  aliasEntries(): Promise<Array<{ alias: string; relativePath: string }>>;
  /** Deduped, sorted list of every frontmatter key in use across the
   *  project. Powers the Properties panel's Add-Property autocomplete (#488). */
  frontmatterKeys(): Promise<string[]>;
}

export type TablesQueryResult =
  | { ok: true; columns: string[]; rows: Record<string, unknown>[] }
  | { ok: false; error: string };

export interface TableInfo {
  name: string;
  /** CSV file path for `source: 'csv'`; the source note's path for `'note'`. */
  relativePath: string;
  columns: string[];
  rowCount: number;
  /** Where the table came from — a standalone `.csv` file or a note's `Table:` caption (#1359). */
  source: 'csv' | 'note';
  /** Note tables only: the raw human caption. */
  caption?: string;
  /** Note tables only: position in the note's table list. */
  tableIndex?: number;
}

export interface TablesApi {
  /** User-initiated SQL (Query panel): the full root-locked connection. */
  query(sql: string): Promise<TablesQueryResult>;
  /** SQL written inside a note, run by the preview with nobody pressing Run
   *  (#2448): registered tables and views only. A refusal is the `ok: false`
   *  arm, worded for a person — render it in place. */
  queryNote(sql: string): Promise<TablesQueryResult>;
  list(): Promise<TableInfo[]>;
  /** Fires when a CSV is registered/unregistered or the initial scan completes. */
  onChanged(cb: () => void): () => void;
  /** Fires when two CSVs derive the same DuckDB table name and the
   *  second was skipped (#354). Renderer surfaces a suppressible
   *  toast pointing at `table_name:` as the fix. */
  onNameCollision(cb: (collision: import('../../../shared/types').CsvTableCollision) => void): () => void;
}

/** The long-running project operations (#1814, #2233). They run in main and
 *  report progress through `onProgress`, whichever surface started them — the
 *  native menu or one of the commands below. Until #2233 only the menu could
 *  start one, because the operations were inline in its click handlers. */
interface MaintenanceApi {
  onProgress(cb: (p: MaintenanceProgress) => void): () => void;
  /** Full reindex: graph + search + DuckDB table overlays. Resolves `true`
   *  when the rebuild finished — `false` means it failed and panels should not
   *  refresh off a half-built index. */
  rebuildIndexes(): Promise<boolean>;
  /** Force a full re-embed of the corpus (#836). */
  rebuildSemanticIndex(): Promise<void>;
  /** Interrupt the running Python cell, reporting through `onProgress`.
   *  `compute.interruptPython` is the bare form the cell UI uses. */
  interruptCell(): Promise<void>;
  /** Restart the Python kernel, reporting through `onProgress`. */
  restartKernel(): Promise<void>;
}

export interface EmbeddingsApi {
  /** Fires as the semantic-index backfill progresses; `running: false` on completion (#836). */
  onBackfillProgress(cb: (p: { done: number; total: number; running: boolean }) => void): () => void;
  /** Notes semantically related to `relativePath`, for the Related panel (#838). */
  related(relativePath: string, limit?: number): Promise<import('../../../shared/types').RelatedNotesResult>;
  /** Notes that semantically mention an object (by title/aliases) but don't link
   *  it — unlinked mentions for the typed-object surface (#1074). */
  unlinkedMentions(relativePath: string, limit?: number): Promise<import('../../../shared/types').RelatedNotesResult>;
  /** Free-text semantic search for the live `:::query-semantic` block (#1128). */
  searchText(
    query: string,
    opts?: { limit?: number; kinds?: readonly ('note' | 'source' | 'excerpt')[]; excludePath?: string },
  ): Promise<import('../../../shared/types').RelatedNotesResult>;
}

export interface TagsApi {
  list(): Promise<TagInfo[]>;
  notesByTag(tag: string): Promise<TaggedNote[]>;
  /** Notes with any tag at-or-under `prefix` (#466). */
  notesByTagPrefix(prefix: string): Promise<TaggedNote[]>;
  sourcesByTag(tag: string): Promise<TaggedSource[]>;
  allNames(): Promise<string[]>;
  /** What merging `from` into `to` would change (#2430). Pure read. */
  mergePreview(from: string, to: string): Promise<TagMergePreview>;
  /** Merge tag `from` into `to` (a rename when `to` is new) across notes and
   *  sources (#2430). Throws on an invalid name or no project; per-note
   *  failures come back in `errors`. */
  merge(from: string, to: string): Promise<TagMergeResult>;
}

export interface TemplateInfo {
  /** Template name without the `.md` extension — what the user sees. */
  name: string;
  /** Filename on disk (`<name>.md`); unique in a listing. */
  filename: string;
  /** Set for an installed plugin's template (#2633). */
  plugin?: { id: string; name: string; version: string };
}

export interface TemplatesApi {
  list(): Promise<TemplateInfo[]>;
  /** Returns the template body, or `null` for exactly one reason: the file is
   *  gone. Rejects if no project is open, or on a genuine read failure (#1841). */
  get(filename: string): Promise<string | null>;
  saveAs(name: string, content: string): Promise<TemplateInfo>;
}

export interface ExportApi {
  csv(csv: string): Promise<void>;
  /** Save an image (a graph, #2961) where the user picks: `data` is SVG text or base64 PNG. The saved path, or null when cancelled. */
  image(image: { name: string; format: 'png' | 'svg'; data: string }): Promise<string | null>;
}

/**
 * One file to import via `dropImport` (#259, extended #2087 for zip/folder
 * bulk ingest). Mirrors `DropImportEntry` in
 * `src/main/notebase/folder-walk.ts` / `src/shared/ipc-contract.ts`.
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

export interface FilesApi {
  /** Get the absolute OS path for a `File` object from a drag-drop `DataTransfer`. */
  getPathForFile(file: File): string;
  /** Import a batch of external files into the thoughtbase (#259). */
  dropImport(targetFolder: string, entries: DropImportEntry[]): Promise<DropImportResult>;
}

export type { CellOutput, CellResult, PythonProbeResult, PythonSettings } from '../../../shared/compute/types';
import type { CellResult, ComputeConsentSummary, PythonProbeResult, PythonSettings } from '../../../shared/compute/types';

export interface CitationAuditPayload {
  /** Resolved style id after fallback (e.g. 'apa'). */
  styleId: string;
  /** Resolved locale id after fallback (e.g. 'en-US'). */
  localeId: string;
  availableStyles: Array<{ id: string; label: string }>;
  availableLocales: Array<{ id: string; label: string }>;
  /** Sources that'll appear in the rendered bibliography, ordered by ref count desc. */
  bySource: Array<{ sourceId: string; title: string; refCount: number }>;
  /** Cite/quote ids that couldn't be resolved against the project's sources/excerpts. */
  missing: Array<{ id: string; kind: 'cite' | 'quote'; refCount: number }>;
}

export interface ExportPreviewPlan {
  exporterId: string;
  exporterLabel: string;
  inputs: Array<{ relativePath: string; kind: 'note' | 'source' | 'excerpt'; title: string; overridden: boolean }>;
  excluded: Array<{ relativePath: string; reason: string }>;
  citations: CitationAuditPayload;
}

export type ExportInputKind = 'single-note' | 'folder' | 'project' | 'tree' | 'source';

/** Format family metadata for the format-first export menu — the shared list (#2630). */
export type { ExportGroupId, ExportGroupMeta } from '../../../shared/export-groups';
import type { ExportGroupMeta } from '../../../shared/export-groups';
import type { VocabularyImportPreview, VocabularyStatus } from '../../../shared/ontology-vocabularies';
import type { PluginList, PluginRecommendation, PluginSettingsPatch, PluginSettingsView } from '../../../shared/plugins/format';
import type { RequestWaitStatus } from '../../../shared/tools/concurrent-requests';

/** One registered exporter, as surfaced to the menu + export dialog. */
export interface ExporterInfo {
  id: string;
  label: string;
  acceptedKinds: ExportInputKind[];
  group: ExportGroupMeta;
  /** Set when the exporter shares a group + scope with another (Markdown). */
  variantLabel?: string | undefined;
  variantOrder: number;
}

export interface RunExportInput {
  exporterId: string;
  input: {
    kind: ExportInputKind;
    relativePath?: string;
    maxDepth?: number;
  };
  outputDir: string;
  linkPolicy?: 'drop' | 'inline-title' | 'follow-to-file';
  citationStyle?: string;
  citationLocale?: string;
  /** A PDF exporter's style profile (#2429): notes / essay / academic. */
  pdfProfile?: string;
  /** Manual per-export exclusion overrides — relative paths to force-include (#283). */
  forceInclude?: string[];
  /** Manual per-export deselection — relative paths to force-exclude (#293). */
  forceExclude?: string[];
}

export interface RunExportResult {
  filesWritten: number;
  summary: string;
  outputDir: string;
  writtenPaths: string[];
}

export interface PublishApi {
  /** Every registered exporter, for menu + dialog population. */
  listExporters(): Promise<ExporterInfo[]>;
  /** Resolve an ExportPlan without running it — for the preview dialog. */
  resolvePlan(
    input: RunExportInput['input'],
    opts?: {
      exporterId?: string;
      linkPolicy?: RunExportInput['linkPolicy'];
      citationStyle?: string;
      citationLocale?: string;
      forceInclude?: string[];
      forceExclude?: string[];
    },
  ): Promise<ExportPreviewPlan>;
  /**
   * Run the exporter. When `outputDir` is omitted, main opens a directory
   * picker modally and the call resolves to `null` if the user cancels.
   */
  runExport(args: Omit<RunExportInput, 'outputDir'> & { outputDir?: string }): Promise<RunExportResult | null>;
  /** An export asks this window to render its live blocks with the preview's
   *  components (#2510); answer with `liveBlocksRendered`. */
  onRenderLiveBlocks(cb: (request: { requestId: string; blocks: LiveBlockRequest[] }) => void): () => void;
  liveBlocksRendered(requestId: string, results: LiveBlockResult[]): Promise<void>;

  // ── Publish → git remote (#254) ───────────────────────────────────────────
  /** Configured git-push targets for the open thoughtbase. */
  listTargets(): Promise<PublishTarget[]>;
  /** Add or replace a target by id; resolves to the updated list. */
  upsertTarget(target: PublishTarget): Promise<PublishTarget[]>;
  /** Remove a target by id; resolves to the updated list. */
  removeTarget(id: string): Promise<PublishTarget[]>;
  /**
   * Export + commit + push (or, with `dryRun`, preview the diff only).
   *
   * A GitHub target whose repo doesn't exist comes back `ok: true` with
   * `result.repoMissing` and nothing published — creating a repo needs an
   * explicit answer, so the caller asks and calls again with `createRepo`.
   * Likewise `result.remoteUnapproved` (#2556): the remote came from the
   * thoughtbase rather than this machine, so the caller confirms and calls
   * again with `approveRemote`.
   */
  toGit(
    targetId: string,
    opts?: { dryRun?: boolean; createRepo?: { private: boolean }; approveRemote?: string },
  ): Promise<PublishGitResponse>;
  /** Validate S3 credentials + endpoint against the bucket, before saving (#1444). */
  checkS3(config: {
    bucket: string;
    endpoint?: string;
    region?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
  }): Promise<import('../../../shared/tools/types').ConnectionCheckResult>;
  /** Validate a GitHub token; blank tests the gh CLI / env fallback (#1508). */
  checkGitHub(config: { token?: string }): Promise<import('../../../shared/tools/types').ConnectionCheckResult>;
}

/** A configured publish destination (#254; multi-transport #1444). */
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

export interface PublishChange {
  path: string;
  status: 'added' | 'modified' | 'deleted';
}

export interface PublishGitResult {
  targetId: string;
  dryRun: boolean;
  branch: string;
  branchCreated: boolean;
  changes: PublishChange[];
  committed: boolean;
  pushed: boolean;
  sha?: string;
  commitMessage?: string;
  /** GitHub repo absent — NOTHING was published; ask, then retry with `createRepo`. */
  repoMissing?: { owner: string; repo: string };
  /** The remote isn't the one this machine approved (#2556) — NOTHING was sent,
   *  no credential included; confirm, then retry with `approveRemote: url`. */
  remoteUnapproved?: { host: string; url: string; previous?: string };
  /** This run created the GitHub repo. */
  repoCreated?: boolean;
  /** GitHub Pages site URL, once Pages serves this branch. */
  pagesUrl?: string;
  /** Why Pages wasn't configured, when it couldn't be. */
  pagesNote?: string;
}

/** Publish returns a result-or-error union so the dialog can show the raw
 *  git message (auth / non-fast-forward / network) verbatim. */
export type PublishGitResponse =
  | { ok: true; result: PublishGitResult }
  | { ok: false; error: string };

export interface ComputeApi {
  /** Dispatch a cell to its language's executor (#238). */
  runCell(language: string, code: string, notePath?: string): Promise<CellResult>;
  /** Every fence language that currently has a registered executor. */
  languages(): Promise<string[]>;
  /**
   * Save a cell's output as a first-class note with provenance frontmatter.
   * Injects a stable `{id=…}` into the source fence when the cell doesn't
   * already have one, so re-saves land on the same backlink anchor.
   *
   * Result discriminator:
   *  - `status: 'written'` — file was written; result includes the
   *    final path, cell id, whether an id was minted, and the current
   *    pin state.
   *  - `status: 'needs-confirm'` — destination exists with different
   *    content; the renderer should prompt the user and re-invoke
   *    with `forceOverwrite: true` to proceed.
   */
  saveCellOutput(input: {
    sourcePath: string;
    cellLanguage: string;
    cellCode: string;
    output: import('../../../shared/compute/types').CellOutput;
    destPath?: string;
    title?: string;
    /** Set when "Pin to notebook" was clicked (or to re-pin). */
    pin?: boolean;
    /** Set to true after the user confirmed the overwrite-on-diff prompt. */
    forceOverwrite?: boolean;
  }): Promise<
    | { status: 'written'; derivedPath: string; cellId: string; injectedId: boolean; pinned: boolean }
    | { status: 'needs-confirm'; derivedPath: string; cellId: string; existingContent: string; pendingContent: string }
  >;
  /** Wipe and respawn the project's Python kernel — palette command
   *  "Compute: Restart Python Kernel". Loses every notebook's namespace. */
  restartPythonKernel(): Promise<void>;
  /** Send SIGINT to the active Python kernel so a runaway cell aborts
   *  without losing namespace state — palette command "Compute:
   *  Interrupt Cell" (#372). POSIX-only for v1. */
  interruptPythonKernel(): Promise<
    | { ok: true }
    | { ok: false; reason: 'no-kernel' | 'unsupported-platform' | 'signal-failed' }
  >;
  /**
   * Per-machine Python execution settings (#374). Empty `pythonPath`
   * means "no override; use $MINERVA_PYTHON or python3". Stored under
   * Electron's userData dir, NOT in the project — these are
   * machine-scoped (different projects on the same machine share them).
   *
   * `setPythonSettings` writes the WHOLE record, so a caller changing one
   * field must send the other two as it loaded them (#2218) — the panel
   * keeps each in local state for exactly that reason.
   */
  getPythonSettings(): Promise<PythonSettings>;
  setPythonSettings(settings: PythonSettings): Promise<void>;
  /**
   * Probe a candidate interpreter — verify it runs + capture the
   * version string. Empty / omitted `candidate` probes the active
   * resolver pick (the Settings UI's "what's running" display). */
  probePython(candidate?: string): Promise<PythonProbeResult>;
  /** Native file picker for selecting a Python interpreter; null on cancel. */
  browsePython(): Promise<string | null>;
  /**
   * Content-addressed compute consent (#1412). `consentStatus` reports whether
   * this exact cell is already consented (`cell`), the whole project is blanket-
   * trusted (`blanket`), or neither (`none`). Stored per-machine, so consent
   * never travels with a shared thoughtbase.
   *
   * `requestConsent` asks MAIN to obtain consent (#2568): main shows its own
   * native dialog with the code — one the renderer can't draw or answer — and
   * records the answer. Resolves `cell` / `project` (already consented, or the
   * user just agreed; `project` = blanket trust) or `cancel`. The renderer
   * cannot grant consent itself. */
  consentStatus(language: string, code: string): Promise<'cell' | 'blanket' | 'none'>;
  requestConsent(language: string, code: string, forceReview?: boolean): Promise<'cell' | 'project' | 'cancel'>;
  /**
   * Trust management (#1413). `listConsent` returns every thoughtbase this
   * machine has trusted for compute (blanket + per-cell counts) for the
   * Settings → Compute list; `revokeConsent` clears a thoughtbase's grants so
   * its cells prompt eyes-on-code again. */
  listConsent(): Promise<ComputeConsentSummary[]>;
  revokeConsent(rootPath: string): Promise<void>;
  /** Reveal the per-machine compute execution audit log (#1413) in the OS file
   *  manager — a stateless OS side-effect, so components may call it directly. */
  revealAuditLog(): Promise<void>;
}

export interface ShellApi {
  revealFile(relativePath?: string): Promise<void>;
  openInDefault(relativePath: string): Promise<void>;
  openInTerminal(relativePath?: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  /** Open the OS emoji picker over the focused text field; it types the chosen
   *  emoji into that field as if the user had. macOS-only — resolves without
   *  doing anything elsewhere, so gate the UI on `IS_MAC` rather than relying
   *  on this to report failure. A stateless OS side-effect: callable from a
   *  component directly. */
  showEmojiPanel(): Promise<void>;
}

/** App + build metadata for the About dialog (#803). */
export interface AppInfo {
  name: string;
  version: string;
  commit: string;
  buildDate: string;
  electron: string;
  chrome: string;
  node: string;
}

/** One keyboard shortcut for the Help ▸ Keyboard Shortcuts reference (#804). */
export interface ShortcutItem {
  label: string;
  keys: string;
}
export interface ShortcutGroup {
  menu: string;
  items: ShortcutItem[];
}

export interface AppApi {
  getInfo(): Promise<AppInfo>;
  getShortcuts(): Promise<ShortcutGroup[]>;
  /** The OS locale WITH its region (`en-DE`; `navigator.language` has none) — the Calendar's Automatic week start (#2702). */
  getSystemLocale(): Promise<string>;
  /** Whether this OS can record system audio for a meeting recording (#2731),
   *  and when not, why — the line the recording UI shows beside a mic-only
   *  recording (#2985). */
  supportsSystemAudio(): Promise<SystemAudioSupport>;
  /** Start recording system audio (the Core Audio tap helper); resolves with
   *  its format once it's running. Rejects if it can't start (#2731). */
  startSystemAudio(): Promise<{ sampleRate: number; channels: number }>;
  stopSystemAudio(): Promise<void>;
  /** Windows (#2985): arm main so the next `getDisplayMedia` from this window
   *  gets Chromium's loopback audio, once, within a few seconds. Rejects where
   *  loopback isn't the capture path. */
  armSystemAudioLoopback(): Promise<void>;
  /** The tap's PCM: interleaved float32, whole frames. Returns an unsubscribe. */
  onSystemAudio(cb: (chunk: Uint8Array) => void): () => void;
}

export interface ImagesApi {
  /** Cached-or-fetched bytes + mime for an external image URL, or null when
   *  unavailable (offline + not yet cached, non-image, or oversized). */
  /** A remote image's bytes, if this thoughtbase may load it (#1332): `blocked` names its host. */
  cacheExternal(url: string): Promise<import('../../../shared/remote-images').RemoteImageResult>;
  remotePolicy(): Promise<import('../../../shared/remote-images').RemoteImagePolicy>;
  allowRemoteHost(host: string): Promise<import('../../../shared/remote-images').RemoteImagePolicy>;
  setRemoteMode(mode: import('../../../shared/remote-images').RemoteImageMode): Promise<import('../../../shared/remote-images').RemoteImagePolicy>;
  resetRemotePolicy(): Promise<import('../../../shared/remote-images').RemoteImagePolicy>;
  onRemotePolicyChanged(cb: (change: { rootPath: string; policy: import('../../../shared/remote-images').RemoteImagePolicy }) => void): () => void;
}

export interface YoutubeApi {
  /** Cached-or-fetched poster thumbnail bytes for a video id, or null when
   *  unavailable (offline + not yet cached). */
  thumbnail(id: string): Promise<Uint8Array | null>;
}

/** Whole-window zoom (#...). Synchronous wrappers over the renderer's own
 *  `webFrame`, so no promises. */
/** Views whose notes come from a query (#2944, epic #2936). */
export interface QueryViewsApi {
  /** Run SPARQL (read-only) or SQL (through the note guard) as a view's typed
   *  schema and rows, notes resolved. A malformed query is `{ ok: false }`. */
  rows(query: string, language: QueryLanguage, opts?: QueryRowsOptions): Promise<QueryRowsResult>;
}

export interface ViewApi {
  getZoomFactor(): number;
  setZoomFactor(factor: number): void;
}

export interface BookmarksApi {
  load(): Promise<BookmarkNode[]>;
  save(tree: BookmarkNode[]): Promise<void>;
}

export interface ClipperApi {
  /** Enable toggle + secret + (when running) pairing code, for Settings (#791). */
  getState(): Promise<ClipperState>;
  setEnabled(enabled: boolean): Promise<ClipperState>;
  /** Rotate the secret, invalidating the old pairing code. */
  regenerateSecret(): Promise<ClipperState>;
}

export interface McpServersApi {
  /** Configured servers merged with live connection state (#2031). */
  list(): Promise<McpServerStatus[]>;
  add(name: string, descriptor: McpServerDescriptor): Promise<McpServerStatus[]>;
  update(id: string, patch: { name?: string; descriptor?: McpServerDescriptor }): Promise<McpServerStatus[]>;
  /** A remote (HTTP) server's add / edit (#2891); `add` and `update` exist only while Local MCP servers is on. */
  addRemote(name: string, descriptor: McpServerDescriptor): Promise<McpServerStatus[]>;
  updateRemote(id: string, patch: { name?: string; descriptor?: McpServerDescriptor }): Promise<McpServerStatus[]>;
  remove(id: string): Promise<McpServerStatus[]>;
  /** Persists the flag, then attempts a best-effort NON-interactive connect
   *  (enabling) or disconnects (disabling) — never opens a browser. */
  setEnabled(id: string, enabled: boolean): Promise<McpServerStatus[]>;
  /** The only call allowed to pop a browser tab for OAuth (#2030) — call only
   *  in direct response to the user clicking Connect. */
  connect(id: string): Promise<McpServerStatus[]>;
  /** Forget every "Don't ask again" MCP tool grant on this machine (#2439).
   *  Resolves with how many were cleared. */
  resetAllowedTools(): Promise<number>;
}

export interface ConversationsApi {
  create(contextBundle: ContextBundle, triggerNodeUri?: string, options?: ConversationCreateOptions): Promise<Conversation>;
  append(id: string, role: ConversationMessage['role'], content: string): Promise<Conversation>;
  archive(id: string): Promise<Conversation>;
  load(id: string): Promise<Conversation | null>;
  list(): Promise<Conversation[]>;
  listActive(): Promise<Conversation[]>;
  send(
    convId: string,
    userMessage: string,
    systemPrompt?: string,
    currentNotePath?: string,
    extraTools?: import('../../../shared/conversation-tools').ConversationToolKey[],
  ): Promise<Conversation>;
  /** Re-run the last turn after a failure. The user's message is already
   *  persisted, so this appends only the assistant reply (#1804). */
  retry(
    convId: string,
    systemPrompt?: string,
    currentNotePath?: string,
    extraTools?: import('../../../shared/conversation-tools').ConversationToolKey[],
  ): Promise<Conversation>;
  loadUIState(): Promise<import('../../../shared/conversation').ConversationsUIState>;
  saveUIState(state: import('../../../shared/conversation').ConversationsUIState): Promise<void>;
  onAskUser(cb: (req: import('../../../shared/conversation-tools').AskUserRequest) => void): () => void;
  askUserReply(questionId: string, answer: string): Promise<void>;
  /** An mcp_call awaits the user's Allow / Deny (#2439). */
  onMcpConfirm(cb: (req: import('../../../shared/conversation-tools').McpConfirmRequest) => void): () => void;
  /** Answer a pending MCP confirmation card. `remember` = "Don't ask again for this tool". */
  mcpConfirmReply(requestId: string, allow: boolean, remember: boolean): Promise<void>;
  /** A drafted skill or plugin to show as a card (#2652). */
  onExtensionDraft(cb: (offer: import('../../../shared/extensions/drafts').ExtensionDraftOffer) => void): () => void;
  /** Save, save to a folder, or dismiss a drafted extension. Main writes, from its own copy. */
  extensionDraftAction(offerId: string, action: import('../../../shared/extensions/drafts').ExtensionDraftAction): Promise<import('../../../shared/extensions/drafts').ExtensionDraftActionResult>;
  /** Streamed reply text, named by conversation: several can stream at once (#2969). */
  onStream(cb: (chunk: { conversationId: string; text: string }) => void): () => void;
  /** A turn's next request waiting for a slot or a rate limit; `status: null` once it runs (#2969). */
  onWait(cb: (wait: { conversationId: string; status: RequestWaitStatus }) => void): () => void;
  /** Stop that conversation's turn; the others keep running. */
  cancel(conversationId: string): Promise<void>;
  setModel(conversationId: string, model: string | undefined): Promise<Conversation>;
  /** Per-conversation reasoning-effort override (#825). Pass undefined to
   *  clear it and inherit the global default. */
  /** Rename a conversation; `null` clears the name (the tab falls back to a
   *  preview of the first message). A rename is never overwritten by auto-titling. */
  setTitle(conversationId: string, title: string | null): Promise<Conversation>;
  /** A conversation got its model-written title after its first exchange. */
  onTitleChanged(cb: (change: { conversationId: string; title: string }) => void): () => void;
  /** A fork's progress (#2972): sent whole on each change, for the card in its parent's transcript. */
  onFork(cb: (progress: import('../../../shared/conversation').ForkProgress) => void): () => void;
  setEffort(
    conversationId: string,
    effort: import('../../../shared/tools/effort').Effort | undefined,
  ): Promise<Conversation>;
  /** Client-side compaction (#824): summarize earlier turns into a fresh
   *  conversation, archiving the original. */
  compact(conversationId: string): Promise<import('../../../shared/conversation').CompactResult>;
  /** Fork a branch from a conversation (#2970). Resolves to the new branch. */
  branch(parentId: string, options: import('../../../shared/conversation').BranchCreateOptions): Promise<Conversation>;
  /** Send one message as several branches and join their answers in this conversation (#2974). With `join` (a forking skill), then run a turn on it. Resolves when done. */
  askParallel(
    convId: string,
    message: string,
    branches: import('../../../shared/conversation').ParallelBranch[],
    currentNotePath?: string,
    join?: string,
  ): Promise<void>;
  /** Subscribe to drafts produced by the propose_notes tool. Drafts are scoped per conversation. */
  onDraft(cb: (draft: import('../../../shared/conversation-drafts').ConversationDraft) => void): () => void;
  /** File a draft as a Proposal AND auto-approve it (the user already reviewed the inline card). */
  fileDraft(
    draft: import('../../../shared/conversation-drafts').ConversationDraft,
  ): Promise<import('../../../shared/conversation-drafts').FileDraftResult>;
  /** Subscribe to drafts produced by the propose_sources tool. */
  onSourceDraft(
    cb: (draft: import('../../../shared/conversation-source-drafts').ConversationSourceDraft) => void,
  ): void;
  /** Run the ingest pipeline for each source in the draft and return per-source outcomes. */
  fileSourceDraft(
    draft: import('../../../shared/conversation-source-drafts').ConversationSourceDraft,
  ): Promise<import('../../../shared/conversation-source-drafts').FileSourceDraftResult>;
  /** Subscribe to frontmatter-patch drafts produced by the set_properties tool. */
  onPropertyDraft(
    cb: (draft: import('../../../shared/conversation-property-drafts').ConversationPropertyDraft) => void,
  ): void;
  /** Apply each {path, properties} patch in an approved draft. Returns per-update outcomes. */
  filePropertyDraft(
    draft: import('../../../shared/conversation-property-drafts').ConversationPropertyDraft,
  ): Promise<import('../../../shared/conversation-property-drafts').FilePropertyDraftResult>;
  /** Subscribe to source-summary drafts produced by propose_source_properties (#103). */
  onSourcePropertyDraft(
    cb: (draft: import('../../../shared/conversation-source-property-drafts').ConversationSourcePropertyDraft) => void,
  ): void;
  /** Apply an approved source-summary draft (upsert dc:abstract / thought:tldr + reindex). */
  fileSourcePropertyDraft(
    draft: import('../../../shared/conversation-source-property-drafts').ConversationSourcePropertyDraft,
  ): Promise<import('../../../shared/conversation-source-property-drafts').FileSourcePropertyDraftResult>;
  /** Subscribe to key-claim drafts produced by the propose_claims tool (#104). */
  onClaimsDraft(
    cb: (draft: import('../../../shared/conversation-claims-drafts').ConversationClaimsDraft) => void,
  ): void;
  /** Apply an approved claims draft (file claim notes + excerpt nodes via approval). */
  fileClaimsDraft(
    draft: import('../../../shared/conversation-claims-drafts').ConversationClaimsDraft,
  ): Promise<import('../../../shared/conversation-claims-drafts').FileClaimsDraftResult>;
  /** Subscribe to code-cell drafts produced by the propose_compute tool (#245). */
  onComputeDraft(
    cb: (draft: import('../../../shared/conversation-compute-drafts').ConversationComputeDraft) => void,
  ): void;
  /** Run a compute draft and append the output to the conversation log. */
  runComputeDraft(
    input: import('../../../shared/conversation-compute-drafts').RunComputeDraftInput,
  ): Promise<import('../../../shared/conversation-compute-drafts').RunComputeDraftResult>;
  /** File a compute draft as a notebook cell with provenance frontmatter. */
  insertComputeDraft(
    input: import('../../../shared/conversation-compute-drafts').InsertComputeDraftInput,
  ): Promise<import('../../../shared/conversation-compute-drafts').InsertComputeDraftResult>;
  /** Subscribe to note move/rename drafts from propose_note_rename/move (#912). */
  onRefactorDraft(
    cb: (draft: import('../../../shared/conversation-refactor-drafts').ConversationRefactorDraft) => void,
  ): void;
  /** Approve a refactor draft — file + apply the note-refactor proposal (#912). */
  fileRefactorDraft(
    draft: import('../../../shared/conversation-refactor-drafts').ConversationRefactorDraft,
  ): Promise<{ proposalUri: string | null; applied: boolean }>;
  /** Subscribe to batch reorganization plans from propose_reorganization (#914). */
  onReorgDraft(
    cb: (draft: import('../../../shared/conversation-refactor-drafts').ConversationReorgDraft) => void,
  ): void;
  /** Approve a reorg plan — file + apply the selected items as one ordered bundle (#914). */
  fileReorgDraft(
    draft: import('../../../shared/conversation-refactor-drafts').ConversationReorgDraft,
    selected: Array<{ fromPath: string; toPath: string }>,
  ): Promise<{ proposalUri: string | null; applied: boolean }>;
  /** Subscribe to batch deletions from propose_note_delete. */
  onDeleteDraft(
    cb: (draft: import('../../../shared/conversation-refactor-drafts').ConversationDeleteDraft) => void,
  ): void;
  /** Approve a deletion — file + apply the selected notes as one note-delete bundle. */
  fileDeleteDraft(
    draft: import('../../../shared/conversation-refactor-drafts').ConversationDeleteDraft,
    selected: string[],
  ): Promise<{ proposalUri: string | null; applied: boolean }>;
  /** Subscribe to in-place note rewrites from propose_note_body (#937). */
  onNoteBodyDraft(
    cb: (draft: import('../../../shared/conversation-note-body-drafts').ConversationNoteBodyDraft) => void,
  ): void;
  /** Approve a body rewrite — file + apply a note_rewrite proposal, then reload the open editor. */
  fileNoteBodyDraft(
    draft: import('../../../shared/conversation-note-body-drafts').ConversationNoteBodyDraft,
    /** Paths the user kept ticked on the review card. */
    selected: string[],
  ): Promise<import('../../../shared/conversation-note-body-drafts').FileNoteBodyDraftResult>;
}

export interface ProposalsApi {
  list(status?: string): Promise<Proposal[]>;
  /** `null` means exactly one thing: no proposal at that URI. Rejects if no
   *  project is open (#1841). */
  detail(uri: string): Promise<Proposal | null>;
  /** Resolves `{ ok: false, reason }` for an expected refusal (no proposal at
   *  that URI, or already resolved) — it does not reject for those. Rejects
   *  if no project is open or the bundle fails to apply (#2362). */
  approve(uri: string): Promise<ProposalApproveResult>;
  /** Same contract as `approve`: `{ ok: false, reason }` for an expected
   *  refusal; rejects only if no project is open or the write fails (#2362). */
  reject(uri: string): Promise<ProposalRejectResult>;
  expire(): Promise<number>;
  /** Fires when the pending-proposal set changes (in-app or routed from a
   *  CLI/MCP client) — the proposals store re-fetches on it (#1524). */
  onChanged(cb: () => void): () => void;
  /** Raise a native OS notification for an arrival while unfocused (#1541). */
  notifyArrival(arg: { count: number; proposer: string }): Promise<void>;
  /** Main → renderer: surface the Proposals panel (native notification clicked). */
  onShowRequested(cb: () => void): () => void;
}

export interface TabsApi {
  save(session: LayoutSession): Promise<void>;
  /** Returns the new multi-group format, or a legacy flat `TabSession` written
   *  by an older build — the renderer migrates the latter on load (#816). */
  load(): Promise<LayoutSession | TabSession | null>;
}

/** Local per-note history (#1158). Capture is automatic on save — this reads
 *  and restores. */
export interface HistoryApi {
  /** A note's revisions, newest first (metadata only). */
  list(relativePath: string): Promise<RevisionMeta[]>;
  /** One revision's full content. `null` means exactly one thing — there is no
   *  such revision (#1835). A read that fails for any other reason rejects. */
  getRevision(relativePath: string, ts: number): Promise<string | null>;
  /** Restore a revision — writes it back as a new save (non-destructive). */
  restore(relativePath: string, ts: number): Promise<void>;
  /** Name one revision, or clear its name with `null`. Labeled revisions are
   *  exempt from pruning, so a named restore point outlives the window. */
  setLabel(relativePath: string, ts: number, label: string | null): Promise<void>;
  /** Label the CURRENT version of several notes at once — one named restore
   *  point across a set of notes. Per-note failures come back in `errors`;
   *  the call itself only rejects if nothing could be attempted. */
  labelNotes(relativePaths: string[], label: string): Promise<LabelNotesResult>;
  /** A note's revisions changed — captured, labeled, or pruned. The payload is
   *  the note path, or null when a sweep touched many. Subscribe in the history
   *  store, not in a component (renderer data-flow rule). */
  onChanged(cb: (relPath: string | null) => void): () => void;
  /** Per-machine history limits (retention window, per-note cap, size cutoff). */
  getSettings(): Promise<HistorySettings>;
  /** Save the limits; resolves to what was actually stored (values are clamped
   *  to usable ones), and re-prunes the open thoughtbase's history. */
  setSettings(settings: HistorySettings): Promise<HistorySettings>;
  /** Unified timeline across a selection (#2090). `livePaths` is the
   *  renderer's own expansion of the selection to live note files
   *  (`expandSelectionToNotes`); `selectionRoots` are the raw selected
   *  entries, so the backend can additionally find orphaned (deleted) note
   *  histories under any selected directory. Merged, newest-first. */
  listUnified(livePaths: string[], selectionRoots: SelectionRoot[]): Promise<UnifiedTimelineEntry[]>;
  /** Revert an entire selection to how it looked at `ts` (#2091) — every
   *  target resolves independently (untouched, undeleted, or deleted to
   *  match), never partially: a per-path failure lands in `errors` rather
   *  than aborting the rest of the selection. */
  batchRevert(livePaths: string[], selectionRoots: SelectionRoot[], ts: number): Promise<BatchRevertResult>;
}

export interface RefactorApi {
  /** SUGGEST phase (#940): ask the LLM for tags; writes nothing. */
  autoTagSuggest(relativePath: string): Promise<{ added: string[] }>;
  /** APPLY phase (#940): file the accepted tags through the note_rewrite approval payload. */
  autoTagApply(relativePath: string, acceptedTags: string[]): Promise<{ applied: string[] }>;
  autoLinkSuggest(relativePath: string): Promise<{
    suggestions: import('../../../shared/refactor/auto-link').AutoLinkSuggestion[];
    candidateCount: number;
  }>;
  autoLinkApply(
    relativePath: string,
    accepted: import('../../../shared/refactor/auto-link').AutoLinkSuggestion[],
  ): Promise<{
    applied: import('../../../shared/refactor/auto-link').AutoLinkSuggestion[];
    skipped: import('../../../shared/refactor/auto-link').AutoLinkSuggestion[];
  }>;
  /** Accept a semantic suggested link — file `[[target]]` under "See also" (#840). */
  applySuggestedLink(activeRelPath: string, targetRelPath: string): Promise<{ changed: boolean }>;
  autoLinkInboundSuggest(relativePath: string): Promise<{
    suggestions: import('../../../shared/refactor/auto-link-inbound').AutoLinkInboundSuggestion[];
    candidateCount: number;
  }>;
  autoLinkInboundApply(
    relativePath: string,
    accepted: import('../../../shared/refactor/auto-link-inbound').AutoLinkInboundSuggestion[],
  ): Promise<{
    applied: import('../../../shared/refactor/auto-link-inbound').AutoLinkInboundSuggestion[];
    skipped: import('../../../shared/refactor/auto-link-inbound').AutoLinkInboundSuggestion[];
    touchedPaths: string[];
  }>;
}

export interface FormatterApi {
  formatContent(
    content: string,
    settings: import('../../../shared/formatter/engine').FormatSettings,
    relativePath?: string,
  ): Promise<string>;
  formatFile(
    relativePath: string,
    settings: import('../../../shared/formatter/engine').FormatSettings,
  ): Promise<import('../../../shared/formatter/types').FormatFileResult>;
  formatFolder(
    relDir: string,
    settings: import('../../../shared/formatter/engine').FormatSettings,
  ): Promise<{ changedPaths: string[]; cascadedPaths: string[]; totalScanned: number }>;
  /** House-style defaults when nothing has been saved yet. Rejects if no project
   *  is open, or if `.minerva/formatter.json` is corrupt/unreadable — a broken
   *  file must not present itself as "defaults" (#1841). */
  loadSettings(): Promise<import('../../../shared/formatter/engine').FormatSettings>;
  saveSettings(settings: import('../../../shared/formatter/engine').FormatSettings): Promise<void>;
}

export interface ToolsApi {
  execute(request: ToolExecutionRequest): Promise<ToolExecutionResult>;
  prepareConversation(request: ToolExecutionRequest): Promise<ConversationToolPayload>;
  cancel(): Promise<void>;
  onStream(cb: (chunk: string) => void): () => void;
  getSettings(): Promise<import('../../../shared/tools/types').LLMSettingsView>;
  setSettings(update: import('../../../shared/tools/types').LLMSettingsUpdate): Promise<void>;
  getKeyStorage(): Promise<import('../../../shared/tools/types').ApiKeyStorage>;
  /** Actively validate a provider's credentials. Pass the unsaved typed key
   *  (and baseURL, for local) to test before saving; omit/empty to test the
   *  stored values (BYOM #1498). */
  checkConnection(
    providerId: import('../../../shared/tools/providers').ProviderId,
    candidateKey?: string,
    baseURL?: string,
  ): Promise<import('../../../shared/tools/types').ConnectionCheckResult>;
  onInvoke(cb: (toolId: string) => void): () => void;
}

export interface TypesApi {
  /** The current project's type catalog (stock + in-tree user types, #1062). */
  list(): Promise<import('../../../shared/objects/type-def').TypeCatalogInfo>;
  /** A note's declared properties + current values, keyed to its type (#1063). */
  noteProperties(relativePath: string): Promise<import('../../../shared/objects/type-def').NoteTypedProperties>;
  /** Every instance of a type + its property values, for the multi-view (#1070). */
  instances(typeId: string): Promise<import('../../../shared/objects/type-def').TypeInstancesResult>;
  /** Bulk `relativePath → typeId` map for the type icons on note rows. Empty
   *  when no project is open — "nothing typed yet", never an error. */
  noteTypeMap(): Promise<Record<string, string>>;
  /** Save a user object type — "Save Note as Object Type" + the Type Manager. */
  save(input: { label: string; id?: string; properties: import('../../../shared/objects/type-def').PropertyDef[]; icon?: string; color?: string; cover?: string; card?: string[]; parent?: string; template?: string }): Promise<{ id: string; filePath: string }>;
  /** Delete a user object type by id (#1584). */
  delete(id: string): Promise<void>;
  /** Delete a user type, optionally clearing `type:` from its instances (#1588).
   *  `failed` lists instances that couldn't be cleared (#1611). */
  deleteSafely(id: string, clearInstances: boolean): Promise<{ cleared: string[]; failed: { path: string; error: string }[] }>;
  /** Rename a user type, migrating its instances' `type:` to the new id (#1588).
   *  `failed` lists instances that couldn't be migrated; the old type is kept
   *  when any fail so nothing is orphaned (#1611). */
  rename(oldId: string, newLabel: string): Promise<{ newId: string; migrated: string[]; failed: { path: string; error: string }[] }>;
}

export interface SkillsApi {
  list(): Promise<import('../../../shared/skills/types').SkillCatalogInfo>;
  reload(): Promise<import('../../../shared/skills/types').SkillCatalogInfo>;
  /** Pick a .md file or skill folder and import it. Returns null on cancel. */
  import(): Promise<{ id: string; name: string } | null>;
  remove(id: string): Promise<void>;
  revealFolder(): Promise<void>;
  /** Persist the per-machine menu config; returns the normalized config. */
  setMenuConfig(
    config: import('../../../shared/skills/menu-config').MenuConfig,
  ): Promise<import('../../../shared/skills/menu-config').MenuConfig>;
}

export interface MenuApi {
  onSetTheme(cb: (mode: ThemeMode) => void): () => void;
  reportTheme(mode: ThemeMode): void;
  reportEditorState(state: MenuEditorState): void;
  onOpenStockQuery(cb: (payload: { query: string; language: 'sparql' | 'sql' }) => void): () => void;
  onOpenRecentProject(cb: (path: string) => void): () => void;
  onProjectOpened(cb: (meta: { rootPath: string; name: string }) => void): () => void;
  /** A menu item ran a registered command (#2625). */
  onCommand(cb: (id: CommandId) => void): () => void;
  /** A menu item ran a plugin's command (#2879). */
  onPluginCommand(cb: (ref: { pluginId: string; commandId: string }) => void): () => void;
  onExport(cb: (exporterId: string) => void): () => void;
}

/**
 * The renderer-facing `window.api` surface.
 *
 * DUPLICATION DECISION (#1635): this interface hand-restates signatures the
 * `ChannelMap` (`src/shared/ipc-contract.ts`) already pins, so it's effectively
 * a 6th wiring site. Deriving it from `ChannelMap` was explored and deferred —
 * it isn't a clean mechanical transform:
 *   1. `IdeApi` is NAMESPACED (`api.notebase.readFile`) while `ChannelMap` is
 *      flat (`'notebase:readFile'`), and method names don't map 1:1 to channel
 *      suffixes, so a template-literal remap would misalign on the exceptions.
 *   2. Each `*Api` interface also carries event-subscription methods
 *      (`onFileChanged`, `onRewritten`, …) that live in the `EventMap`
 *      (#1633), NOT `ChannelMap`, plus intermixed shared type/DTO definitions.
 * A safe incremental path (not yet done, tracked here): add a compile-time
 * assertion that every invoke method's resolved return type equals its
 * `ChannelMap` entry, catching drift without a rewrite — the preload-bridge
 * snapshot test (`tests/preload/preload-bridge.test.ts`) already pins the method
 * SET, so only per-method SIGNATURE drift is currently unguarded. Until then,
 * keep this interface in sync by hand when you touch a channel.
 */
export interface IdeApi {
  notebase: NotebaseApi;
  links: LinksApi;
  queries: QueriesApi;
  search: SearchApi;
  git: GitApi;
  graph: GraphApi;
  tables: TablesApi;
  embeddings: EmbeddingsApi;
  maintenance: MaintenanceApi;
  tags: TagsApi;
  templates: TemplatesApi;
  export: ExportApi;
  files: FilesApi;
  compute: ComputeApi;
  publish: PublishApi;
  shell: ShellApi;
  app: AppApi;
  images: ImagesApi;
  youtube: YoutubeApi;
  queryViews: QueryViewsApi;
  view: ViewApi;
  bookmarks: BookmarksApi;
  clipper: ClipperApi;
  mcpServers: McpServersApi;
  conversations: ConversationsApi;
  proposals: ProposalsApi;
  tabs: TabsApi;
  history: HistoryApi;
  tools: ToolsApi;
  types: TypesApi;
  skills: SkillsApi;
  refactor: RefactorApi;
  formatter: FormatterApi;
  sources: SourcesApi;
  collections: CollectionsApi;
  sites: SitesApi;
  bibliography: BibliographyApi;
  csl: CslApi;
  ontology: OntologyApi;
  plugins: PluginsApi;
  citations: CitationsApi;
  menu: MenuApi;
}

export interface CitationsApi {
  renderInline(refs: { kind: 'cite' | 'quote'; id: string }[]): Promise<{
    markers: string[];
    bibliography: string[] | null;
    missing: string[];
    styleId: string;
  }>;
}

export interface SitesApi {
  list(): Promise<import('../../../shared/privileged-sites').PrivilegedSite[]>;
  add(domain: string, label?: string): Promise<import('../../../shared/privileged-sites').PrivilegedSite>;
  remove(id: string): Promise<void>;
  login(id: string): Promise<void>;
  logout(id: string): Promise<void>;
}

export interface BibliographyApi {
  /** List bundled + user-imported styles. `isUser` flags entries from `.minerva/csl-styles/` so the UI can render them differently. */
  /** `plugin`: the name of the installed plugin that supplies it (#2633). */
  listStyles(): Promise<{ id: string; label: string; isUser?: boolean; plugin?: string }[]>;
  getStyle(): Promise<string>;
  setStyle(styleId: string): Promise<void>;
  generate(relativePath: string): Promise<{
    entriesCount: number;
    missingIds: string[];
    changed: boolean;
    styleId: string;
  }>;
}

/**
 * User-imported CSL assets (#302). Project-scoped; files live under
 * `.minerva/csl-styles/` and `.minerva/csl-locales/` so they travel with
 * the thoughtbase via git.
 */
export interface CslApi {
  listUserStyles(): Promise<{ id: string; label: string; filePath: string }[]>;
  listUserLocales(): Promise<{ id: string; filePath: string }[]>;
  /** Open a file picker, validate, copy into `.minerva/csl-styles/`. Returns `null` when the user cancels. */
  importStyle(): Promise<{ id: string; label: string; filePath: string } | null>;
  importLocale(): Promise<{ id: string; filePath: string } | null>;
  removeStyle(id: string): Promise<void>;
  removeLocale(id: string): Promise<void>;
}

/**
 * Installed plugins (#2634). Each change is applied to the whole app before
 * it resolves, and answers with the new list.
 */
export interface PluginsApi {
  list(): Promise<PluginList>;
  setEnabled(id: string, enabled: boolean): Promise<PluginList>;
  /**
   * Allow an installed plugin's code as its files are now (#2833). Main asks
   * with its own dialog, showing what changed; the list either way.
   */
  approveCode(id: string): Promise<PluginList>;
  /** Deletes the plugin's folder (or only the link, if it is one). */
  remove(id: string): Promise<PluginList>;
  /** Native folder picker, then copy it in. `null` when the picker or the Replace? question is cancelled. */
  installFolder(): Promise<{ id: string; name: string } | null>;
  /** Native file picker for a `.zip`, unpacked safely then installed. `null` when cancelled. */
  installZip(): Promise<{ id: string; name: string } | null>;
  /** Fetch from a public git URL (`url#tag`, `#branch` or `#commit` pins one), then install. `null` when Replace? is cancelled. */
  installGit(spec: string): Promise<{ id: string; name: string } | null>;
  /** The open thoughtbase's recommended plugins not in use on this machine. Describes only; installs nothing. */
  recommendations(): Promise<PluginRecommendation[]>;
  /** The enabled plugins' colour themes, checked against the theme tokens, and the files refused (#2787). */
  themes(): Promise<PluginThemeList>;
  /** A plugin's settings fields and values. A secret's value never comes back, only whether it's set. */
  settings(id: string): Promise<PluginSettingsView>;
  /** Save settings; rejects with every problem when a value doesn't fit. A secret: string sets, `null` clears, absent keeps. */
  setSettings(id: string, patch: PluginSettingsPatch): Promise<PluginSettingsView>;
  /** Show a plugin's folder, or the plugins folder, in the file manager. */
  reveal(id?: string): Promise<void>;
  /** Plugins changed (here or outside the app) and have been applied. */
  onChanged(cb: () => void): () => void;
  /** Open a session for a plugin's frame and the notes its view was given (#2825) — or, for a global view or a live block, its `target`: main runs its query and decides its scope (#2640, #2641). The port arrives as a window message; see `stores/plugin-sessions.svelte.ts`. */
  openSession(pluginId: string, scope: string[], target?: PluginSessionTarget): Promise<{ sessionId: string }>;
  /** Replace the notes a session was given. */
  setSessionScope(sessionId: string, scope: string[]): Promise<void>;
  closeSession(sessionId: string): Promise<void>;
  /**
   * Run a plugin's command (#2643) on the active note and its selection.
   * Resolves with what to do next; rejects naming the plugin when it isn't
   * on, the command can't run here, or its handler failed or ran too long.
   */
  runCommand(pluginId: string, commandId: string, ctx: PluginCommandContext): Promise<PluginCommandAction>;
  /** Pass on what the host saw — the theme, a drop of notes, which joins the session's scope (#2827). */
  sendSessionEvent(sessionId: string, event: PluginHostEvent): Promise<void>;
  /** A plugin asked this window to do something (`ui` capability). */
  onIntent(cb: (event: PluginIntentEvent) => void): () => void;
}

/**
 * A thoughtbase's own vocabularies (#2788): Turtle files in
 * `.minerva/ontology/`, loaded beside the built-in ontology. Each call answers
 * with the folder as checked.
 */
export interface OntologyApi {
  /** Re-reads the folder, reloading the graph's vocabularies if it changed. `[]` with no thoughtbase open. */
  list(): Promise<VocabularyStatus[]>;
  /** Pick a .ttl and check it; nothing is saved. `null` when the picker is cancelled. */
  pickImport(): Promise<VocabularyImportPreview | null>;
  /** Save the previewed file and load it. Throws if it would now be refused. */
  import(id: string): Promise<VocabularyStatus[]>;
  remove(file: string): Promise<VocabularyStatus[]>;
}


export interface SourcesApi {
  /** Ingest a URL: fetches, runs Readability, persists under .minerva/sources/<id>/. */
  ingestUrl(url: string): Promise<{
    sourceId: string;
    relativePath: string;
    duplicate: boolean;
    title: string;
    /** 'web' for an HTML page; 'pdf' when the URL served a PDF (routed to the
     *  PDF pipeline). */
    kind?: 'web' | 'pdf' | 'text';
    /** Page count when kind === 'pdf'. */
    pageCount?: number;
    /** True when a PDF URL had no text layer and needs OCR. */
    needsOcr?: boolean;
  }>;
  /** Ingest a DOI / arXiv id / PubMed id via the matching bibliographic API. */
  ingestIdentifier(identifier: string): Promise<{
    sourceId: string;
    relativePath: string;
    duplicate: boolean;
    title: string;
    kind: 'doi' | 'arxiv' | 'pubmed';
    pdfSaved: boolean;
    pdfError: string | null;
  }>;
  /** Open an OS file picker and ingest the selected file as a source — PDF, HTML,
   *  or text/Markdown. Returns null if cancelled. */
  ingestFile(): Promise<{
    sourceId: string;
    relativePath: string;
    duplicate: boolean;
    title: string;
    kind?: 'web' | 'pdf' | 'text';
    /** Page count when kind === 'pdf'. */
    pageCount?: number;
    /** True if a PDF has no text layer; caller should run OCR via readPdf + finishPdfOcr. */
    needsOcr?: boolean;
  } | null>;
  /** Open an OS file-or-folder picker and bulk-ingest a `.zip` archive or a
   *  folder tree as sources/notes (#2087). Returns null if cancelled. */
  ingestBulk(): Promise<DropImportResult | null>;
  /** Read raw bytes of a persisted source's original.pdf (#95). */
  readPdf(sourceId: string): Promise<Uint8Array>;
  /** True iff `.minerva/sources/<id>/original.pdf` exists. Used by the
   *  source detail UI to decide whether to show the PDF affordance. */
  /** Whether this source kept its original PDF. `false` means exactly that —
   *  ingested without one (#1881); a failed check rejects rather than reading
   *  as "no PDF". */
  hasPdf(sourceId: string): Promise<boolean>;
  /** Per-project default folder for excerpt-derived notes (#101).
   *  Returns '' = project root. */
  getExcerptNoteFolder(): Promise<string>;
  setExcerptNoteFolder(folder: string): Promise<void>;
  /** Hand per-page OCR'd text back to main; it writes body.md + stamps meta.ttl (#95). */
  finishPdfOcr(sourceId: string, pages: string[]): Promise<void>;
  /** Open a .bib picker and bulk-import every entry (#98). Returns null if cancelled. */
  importBibtex(): Promise<{
    imported: Array<{ sourceId: string; title: string }>;
    duplicate: Array<{ sourceId: string; title: string }>;
    failed: Array<{ key: string; reason: string }>;
    parseErrors: number;
    totalEntries: number;
  } | null>;
  /** Stream progress while a BibTeX import runs. */
  onImportBibtexProgress(cb: (progress: { done: number; total: number; currentTitle: string }) => void): () => void;
  /** Open a .rdf picker and import a Zotero RDF export (#270). Returns null if cancelled. */
  importZoteroRdf(): Promise<{
    imported: Array<{ sourceId: string; title: string; pdfAttached: boolean }>;
    duplicate: Array<{ sourceId: string; title: string }>;
    failed: Array<{ subject: string; reason: string }>;
    totalItems: number;
  } | null>;
  /** Stream progress while a Zotero RDF import runs. */
  onImportZoteroRdfProgress(cb: (progress: { done: number; total: number; currentTitle: string }) => void): () => void;
  /** All indexed sources, sorted by title. */
  listAll(): Promise<import('../../../shared/types').SourceMetadata[]>;
  /** Delete a source + cascade-delete its excerpts. */
  delete(sourceId: string): Promise<{ sourceId: string; excerptsRemoved: number }>;
  /** Merge src into dest: dest keeps its identity but gains any
   *  metadata fields / body / artifacts src had and dest didn't. All
   *  excerpts of src move to dest; every `[[cite::src]]` is rewritten
   *  to `[[cite::dest]]`. Src folder is removed. (#90) */
  merge(srcId: string, destId: string): Promise<{
    destId: string;
    removedId: string;
    excerptsMoved: number;
    notesRewritten: number;
    metadataAdded: string[];
    artifactsCopied: string[];
  }>;
  /** Set / change / clear a source's reading-queue status (#116). */
  setReadStatus(sourceId: string, status: import('../../../shared/types').ReadStatus | null): Promise<void>;
  /** Rename a source (upsert dc:title) (#765). */
  setTitle(sourceId: string, title: string): Promise<void>;
  /** Set / change / clear a source's due-by date (ISO YYYY-MM-DD). */
  setReadDueBy(sourceId: string, dueBy: string | null): Promise<void>;
  /** Add a user tag to a source (#766). */
  addTag(sourceId: string, tag: string): Promise<void>;
  /** Remove a tag from a source (#766). */
  removeTag(sourceId: string, tag: string): Promise<void>;
  /** Resolve a built-in Reading Queue view against the live graph. */
  queueMembers(view: 'unread' | 'reading' | 'dueThisWeek' | 'recentlyFinished'):
    Promise<import('../../../shared/types').SourceMetadata[]>;
  /** Sizes of all four Reading Queue views in one round-trip (#2222).
   *  What the sidebar's queue rows actually need — four integers, rather
   *  than four `queueMembers` arrays it reads `.length` off and throws away.
   *  With no project open every count is 0, which is a real answer, not an
   *  error sentinel. */
  queueCounts(): Promise<Record<'unread' | 'reading' | 'dueThisWeek' | 'recentlyFinished', number>>;
  /** Strip API-derived `minerva:upstreamTag` triples from a source.
   *  Returns the count of dropped tags. */
  stripUpstreamTags(sourceId: string): Promise<{ removed: number }>;
  /** Per-machine ingest preferences (#473). */
  getIngestSettings(): Promise<{ importUpstreamTags: boolean }>;
  setIngestSettings(settings: { importUpstreamTags: boolean }): Promise<void>;
  /** Smart-route ingest: detect DOI / arXiv id / PMID / URL in
   *  `rawInput` and dispatch to the matching ingest path (#473). */
  ingestSmart(rawInput: string): Promise<{
    sourceId: string;
    duplicate: boolean;
    title: string;
    route: 'identifier' | 'url';
  }>;
  /** Mine a source's References section via the LLM. Returns the
   *  parsed candidates for user approval; no stubs are written until
   *  `createReferenceStubs` is called. (#106) */
  mineReferences(sourceId: string): Promise<import('../../../shared/mine-references').ParsedReference[]>;
  /** Materialise approved references as stub sources + add
   *  `minerva:references` edges from the parent (#106). */
  createReferenceStubs(sourceId: string, refs: import('../../../shared/mine-references').ParsedReference[]): Promise<{
    created: { sourceId: string; title: string }[];
    matchedExisting: { sourceId: string; title: string }[];
    skipped: { reason: string; raw: string }[];
  }>;
  /** Resolve a stub source by searching CrossRef. Returns top-3
   *  candidates ranked by confidence (#107). */
  resolveStub(sourceId: string): Promise<import('../../../shared/resolve-stub').ResolveCandidate[]>;
  /** Apply the user-picked DOI to a stub source. Rewrites the
   *  meta.ttl with full CrossRef metadata and flips stubStatus to
   *  "resolved". (#107) */
  applyStubResolution(sourceId: string, doi: string): Promise<{ ok: boolean }>;
  /** Fires when a source is added, updated, or removed. */
  onChanged(cb: () => void): () => void;
  /** Create a `thought:Excerpt` from a highlighted passage. Idempotent by (sourceId, citedText). */
  createExcerpt(params: {
    sourceId: string;
    citedText: string;
    page?: number | null;
    pageRange?: string | null;
    locationText?: string | null;
  }): Promise<{ excerptId: string; relativePath: string; duplicate: boolean }>;
  /** Fires when an excerpt is added, updated, or removed. Returns an unsubscribe
   *  — call it on teardown so the listener doesn't leak across remounts (#1610). */
  onExcerptsChanged(cb: () => void): () => void;
}

/** Source collections (#470). */
export interface CollectionsApi {
  list(): Promise<import('../../../shared/types').CollectionsFile>;
  create(args: { name: string; parent?: string | null }): Promise<import('../../../shared/types').Collection>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  addSource(collectionId: string, sourceId: string): Promise<void>;
  removeSource(collectionId: string, sourceId: string): Promise<void>;
  /** Smart-collection CRUD (#470 phase 2 — tag predicate). */
  createSmart(args: { name: string; predicate: import('../../../shared/types').SmartCollectionPredicate }):
    Promise<import('../../../shared/types').SmartCollection>;
  renameSmart(id: string, name: string): Promise<void>;
  removeSmart(id: string): Promise<void>;
  updateSmartPredicate(id: string, predicate: import('../../../shared/types').SmartCollectionPredicate): Promise<void>;
  /** Resolve a smart collection's members against the live graph. */
  smartMembers(id: string): Promise<import('../../../shared/types').SourceMetadata[]>;
  /** Fires when a collection (manual or smart) is added, renamed,
   *  deleted, or its membership changes. */
  onChanged(cb: () => void): () => void;
}

declare global {
  interface Window {
    api: IdeApi;
  }
}

export const api: IdeApi = window.api;

// ── Compile-time link to the IPC contract (#1920) ────────────────────────────
// Every interface above hand-restates a signature that `shared/ipc-contract.ts`
// (`ChannelMap`/`EventMap`) already declares and `preload.ts` already
// implements — three declarations of one contract, with only the
// preload↔contract pair structurally enforced (via the typed `invoke`/
// `subscribe` wrappers, whose generics are inferred from the two maps).
// `IdeApi` here was the missing third link: a plain interface `window.api` is
// merely ASSERTED to satisfy, never checked against what preload.ts actually
// builds.
//
// `PreloadApi` (exported from preload.ts as `typeof api`, the real object
// literal `contextBridge.exposeInMainWorld` sends across) is that real,
// ChannelMap/EventMap-derived shape. Checking `PreloadApi extends IdeApi`
// makes this file a verified view of the contract rather than a parallel
// transcript: a method IdeApi claims exists (or a signature it claims) that
// preload.ts doesn't actually provide fails `tsc --noEmit` right here,
// instead of surfacing as a runtime `undefined is not a function` the first
// time a caller reaches it.
//
// Deliberately checked against the real preload object rather than a type
// mechanically derived from ChannelMap's flat `'domain:method'` keys: the two
// don't always correspond string-for-string (e.g. the `recent:clear` channel
// is exposed as `notebase.clearRecent`, not `recent.clear`) — preload.ts is
// the one place that already resolves that renaming correctly, so deriving
// from it avoids re-encoding a second, driftable naming map here.
//
// Scoped to ChannelMap-backed (invoke) methods only, matching this issue's
// stated scope and ipc-contract.ts's own documented split ("Scope: invoke
// channels only. One-way send/event channels... are typed separately
// (#1633)"). `on*` event-subscription methods are excluded via `OmitEvents`
// because several are DELIBERATELY typed narrower on the send side than on
// the receive side: every `on*Draft` callback in register-conversation.ts's
// shared `draftEmit` helper is typed `(draft: ConversationDraftBase) => void`
// (one signature reused across ~10 differently-shaped draft kinds, "the
// payload is checked on the receiving side" per its own comment), while each
// `client.ts` subscription re-narrows to that kind's specific richer
// subtype — a real, intentional asymmetry #1633's EventMap owns, not a
// ChannelMap drift for this check to flag.
type OmitEvents<T> = { [K in keyof T as K extends `on${string}` ? never : K]: T[K] };
type InvokeOnly<T> = { [D in keyof T]: OmitEvents<T[D]> };
type Assert<T extends true> = T;
// `export` (rather than a bare local) so `noUnusedLocals` doesn't flag it —
// its only job is to fail `tsc --noEmit` on drift; nothing needs to import it.
export type _ClientMatchesPreload = Assert<InvokeOnly<PreloadApi> extends InvokeOnly<IdeApi> ? true : false>;
