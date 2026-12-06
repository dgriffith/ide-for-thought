import type { QueryLanguage, QueryRowsOptions } from '../shared/views/query-view';
import { contextBridge, ipcRenderer, webUtils, webFrame } from 'electron';
import { Channels } from '../shared/channels';
import { invoke } from './typed-invoke';
import { importLegacyOriginStorage } from './legacy-storage';

// Before any page script reads localStorage (#2564) — see legacy-storage.ts.
importLegacyOriginStorage(
  () => ipcRenderer.sendSync(Channels.STORAGE_LEGACY_ORIGIN_ENTRIES) as Record<string, string> | null,
  () => window.localStorage,
);
import type { SearchInNotesOptions, ReplaceInNotesOptions, MenuEditorState, BookmarkNode, LayoutSession } from '../shared/types';
import type { MindmapWalkOptions } from '../shared/mindmap/note-hierarchy';
import type { ThemeMode } from '../shared/theme';
import type { CommandId } from '../shared/commands';
import type { PluginSettingsPatch } from '../shared/plugins/format';
import type { ChannelMap, EventMap } from '../shared/ipc-contract';
import { PLUGIN_SESSION_PORT_MESSAGE, type PluginHostEvent, type PluginSessionTarget } from '../shared/plugins/session';
import type { PluginCommandContext } from '../shared/plugins/format';

// A plugin session's port (#2825) can't cross `contextBridge`, so it is posted
// into the page: to this window, from this window, on its own origin. The
// renderer's `plugin-sessions` store takes it only when `event.source` is the
// window itself, so a plugin frame can't post a port of its own in its place.
ipcRenderer.on(Channels.PLUGINS_SESSION_PORT, (e, msg: { sessionId: string; pluginId: string }) => {
  window.postMessage({ type: PLUGIN_SESSION_PORT_MESSAGE, sessionId: msg.sessionId, pluginId: msg.pluginId }, window.location.origin, e.ports);
});
import type { ConversationDraftBase } from '../shared/conversation-draft-base';
import type { AskUserRequest, McpConfirmRequest } from '../shared/conversation-tools';
import type { ExtensionDraftAction, ExtensionDraftOffer } from '../shared/extensions/drafts';
import type { RemoteImagePolicy } from '../shared/remote-images';
import type { McpServerDescriptor } from '../shared/mcp-servers';
import type { RequestWaitStatus } from '../shared/tools/concurrent-requests';

/**
 * Typed main→renderer event subscription (#1633). The channel + the `cb` payload
 * types are checked against {@link EventMap}, so a subscriber that disagrees with
 * the sender fails `tsc` — no more `unknown` cast at this boundary. Every
 * main→renderer channel now flows through here.
 */
function subscribe<K extends keyof EventMap>(channel: K, cb: EventMap[K]): () => void {
  const handler = (_e: unknown, ...args: unknown[]) => (cb as (...a: unknown[]) => void)(...args);
  ipcRenderer.on(channel, handler);
  return () => { ipcRenderer.off(channel, handler); };
}

// Named (#1920) rather than passed inline to `exposeInMainWorld` so its type
// can be exported and checked against `client.ts`'s hand-declared `IdeApi` —
// see `PreloadApi` below. Every method's argument/return type here is
// inferred from `invoke<K>`'s generic resolution against `ChannelMap` (or
// `subscribe<K>`'s against `EventMap`), never hand-typed, so this object is
// already a correct, ChannelMap-derived transcript by construction.
const api = {
  notebase: {
    open: () => invoke(Channels.NOTEBASE_OPEN),
    openPath: (rootPath: string) => invoke(Channels.NOTEBASE_OPEN_PATH, rootPath),
    newProject: () => invoke(Channels.NOTEBASE_NEW_PROJECT),
    openInNewWindow: () => invoke(Channels.NOTEBASE_OPEN_IN_NEW_WINDOW),
    newProjectInNewWindow: () => invoke(Channels.NOTEBASE_NEW_PROJECT_IN_NEW_WINDOW),
    openPathInNewWindow: (rootPath: string) => invoke(Channels.NOTEBASE_OPEN_PATH_IN_NEW_WINDOW, rootPath),
    installTutorial: () => invoke(Channels.NOTEBASE_INSTALL_TUTORIAL),
    installTutorialInNewWindow: () => invoke(Channels.NOTEBASE_INSTALL_TUTORIAL_IN_NEW_WINDOW),
    close: () => invoke(Channels.NOTEBASE_CLOSE),
    clearRecent: () => invoke(Channels.RECENT_CLEAR),
    listFiles: () => invoke(Channels.NOTEBASE_LIST_FILES),
    readFile: (relativePath: string) =>
      invoke(Channels.NOTEBASE_READ_FILE, relativePath),
    readBinary: (relativePath: string) =>
      invoke(Channels.NOTEBASE_READ_BINARY, relativePath),
    writeBinary: (relativePath: string, bytes: Uint8Array) =>
      invoke(Channels.NOTEBASE_WRITE_BINARY, relativePath, bytes),
    fileExists: (relativePath: string) =>
      invoke(Channels.NOTEBASE_FILE_EXISTS, relativePath),
    writeFile: (relativePath: string, content: string, opts?: { cause?: string }) =>
      invoke(Channels.NOTEBASE_WRITE_FILE, relativePath, content, opts),
    createFile: (relativePath: string) =>
      invoke(Channels.NOTEBASE_CREATE_FILE, relativePath),
    deleteFile: (relativePath: string) =>
      invoke(Channels.NOTEBASE_DELETE_FILE, relativePath),
    createFolder: (relativePath: string) =>
      invoke(Channels.NOTEBASE_CREATE_FOLDER, relativePath),
    deleteFolder: (relativePath: string) =>
      invoke(Channels.NOTEBASE_DELETE_FOLDER, relativePath),
    rename: (oldRelPath: string, newRelPath: string) =>
      invoke(Channels.NOTEBASE_RENAME, oldRelPath, newRelPath),
    mergePreview: (sourceRelPath: string, targetRelPath: string) =>
      invoke(Channels.NOTEBASE_MERGE_PREVIEW, sourceRelPath, targetRelPath),
    merge: (sourceRelPath: string, targetRelPath: string, separator?: string) =>
      invoke(Channels.NOTEBASE_MERGE, sourceRelPath, targetRelPath, separator),
    copy: (srcRelPath: string, destRelPath: string) =>
      invoke(Channels.NOTEBASE_COPY, srcRelPath, destRelPath),
    searchInNotes: (opts: SearchInNotesOptions) => invoke(Channels.NOTEBASE_SEARCH_IN_NOTES, opts),
    replaceInNotes: (opts: ReplaceInNotesOptions) => invoke(Channels.NOTEBASE_REPLACE_IN_NOTES, opts),
    onFileChanged: (cb: (path: string) => void) => subscribe(Channels.NOTEBASE_FILE_CHANGED, cb),
    onFileCreated: (cb: (path: string) => void) => subscribe(Channels.NOTEBASE_FILE_CREATED, cb),
    onFileDeleted: (cb: (path: string) => void) => subscribe(Channels.NOTEBASE_FILE_DELETED, cb),
    onRenamed: (cb: (transitions: Array<{ old: string; new: string; folder?: boolean }>) => void) =>
      subscribe(Channels.NOTEBASE_RENAMED, cb),
    onRewritten: (cb: (paths: string[]) => void) => subscribe(Channels.NOTEBASE_REWRITTEN, cb),
    onHeadingRenameSuggested: (cb: (candidate: {
      relativePath: string;
      oldSlug: string;
      oldText: string;
      newSlug: string;
      newText: string;
      incomingLinkCount: number;
    }) => void) => subscribe(Channels.NOTEBASE_HEADING_RENAME_SUGGESTED, cb),
    renameAnchor: (targetRelativePath: string, oldSlug: string, newSlug: string) =>
      invoke(Channels.NOTEBASE_RENAME_ANCHOR, targetRelativePath, oldSlug, newSlug),
    renameSource: (oldId: string, newId: string) =>
      invoke(Channels.NOTEBASE_RENAME_SOURCE, oldId, newId),
    renameExcerpt: (oldId: string, newId: string) =>
      invoke(Channels.NOTEBASE_RENAME_EXCERPT, oldId, newId),
    getOnboardingDismissed: () =>
      invoke(Channels.NOTEBASE_GET_ONBOARDING_DISMISSED),
    setOnboardingDismissed: (dismissed: boolean) =>
      invoke(Channels.NOTEBASE_SET_ONBOARDING_DISMISSED, dismissed),
    getProperties: () => invoke(Channels.NOTEBASE_GET_PROPERTIES),
    setDisplayName: (name: string) => invoke(Channels.NOTEBASE_SET_DISPLAY_NAME, name),
  },
  links: {
    outgoing: (relativePath: string) => invoke(Channels.LINKS_OUTGOING, relativePath),
    backlinks: (relativePath: string) => invoke(Channels.LINKS_BACKLINKS, relativePath),
    bundle: (relativePath: string) => invoke(Channels.LINKS_BUNDLE, relativePath),
    citationsForNote: (relativePath: string, content?: string) =>
      invoke(Channels.LINKS_CITATIONS_FOR_NOTE, relativePath, content),
    externalInbound: (paths: string[]) =>
      invoke(Channels.LINKS_EXTERNAL_INBOUND, paths),
  },
  queries: {
    list: () => invoke(Channels.QUERIES_LIST),
    save: (scope: string, name: string, description: string, query: string, language: 'sparql' | 'sql', group: string | null = null) =>
      invoke(Channels.QUERIES_SAVE, scope, name, description, query, language, group),
    delete: (filePath: string) => invoke(Channels.QUERIES_DELETE, filePath),
    rename: (filePath: string, newName: string) => invoke(Channels.QUERIES_RENAME, filePath, newName),
    move: (filePath: string, newScope: 'project' | 'global') =>
      invoke(Channels.QUERIES_MOVE, filePath, newScope),
    setGroup: (filePath: string, group: string | null) =>
      invoke(Channels.QUERIES_SET_GROUP, filePath, group),
    setOrder: (entries: Array<{ filePath: string; order: number | null }>) =>
      invoke(Channels.QUERIES_SET_ORDER, entries),
  },
  search: {
    query: (query: string) => invoke(Channels.SEARCH_QUERY, query),
  },
  git: {
    status: () => invoke(Channels.GIT_STATUS),
    commit: (message: string) => invoke(Channels.GIT_COMMIT, message),
  },
  graph: {
    query: (sparql: string) => invoke(Channels.GRAPH_QUERY, sparql),
    whole: (opts?: { tags?: boolean }) => invoke(Channels.GRAPH_WHOLE, opts),
    mindmap: (focus: string, opts: MindmapWalkOptions) => invoke(Channels.GRAPH_MINDMAP, focus, opts),
    setBaseUri: (uri: string) => invoke(Channels.GRAPH_SET_BASE_URI, uri),
    groundCheck: (claimText: string) => invoke(Channels.GRAPH_GROUND_CHECK, claimText),
    inspections: () => invoke(Channels.INSPECTIONS_LIST),
    runInspections: () => invoke(Channels.INSPECTIONS_RUN),
    inspectionSettings: () => invoke(Channels.INSPECTIONS_GET_SETTINGS),
    inspectionPluginChecks: () => invoke(Channels.INSPECTIONS_PLUGIN_CHECKS),
    inspectionThoughtbaseChecks: () => invoke(Channels.INSPECTIONS_THOUGHTBASE_CHECKS),
    setInspectionSettings: (settings: Parameters<ChannelMap['inspections:setSettings']>[0]) =>
      invoke(Channels.INSPECTIONS_SET_SETTINGS, settings),
    onInspectionsChanged: (cb: () => void) => subscribe(Channels.INSPECTIONS_CHANGED, cb),
    onChanged: (cb: () => void) => subscribe(Channels.GRAPH_CHANGED, cb),
    export: () => invoke(Channels.GRAPH_EXPORT),
    sourceDetail: (sourceId: string) => invoke(Channels.GRAPH_SOURCE_DETAIL, sourceId),
    excerptSource: (excerptId: string) => invoke(Channels.GRAPH_EXCERPT_SOURCE, excerptId),
    attachExcerptEvidence: (excerptId: string, claimPath: string, role: 'grounds' | 'supports' | 'rebuts') =>
      invoke(Channels.GRAPH_ATTACH_EXCERPT_EVIDENCE, excerptId, claimPath, role),
    schemaForCompletion: () => invoke(Channels.GRAPH_SCHEMA_FOR_COMPLETION),
    aliasMap: () => invoke(Channels.GRAPH_ALIAS_MAP),
    aliasEntries: () => invoke(Channels.GRAPH_ALIAS_ENTRIES),
    frontmatterKeys: () => invoke(Channels.GRAPH_FRONTMATTER_KEYS),
  },
  maintenance: {
    /** Progress + completion for the File ▸ maintenance operations (#1814). */
    onProgress: (cb: (p: import('../shared/maintenance').MaintenanceProgress) => void) =>
      subscribe(Channels.MAINTENANCE_PROGRESS, cb),
    // The commands themselves (#2233) — previously reachable only by clicking
    // the native menu. Progress still arrives via onProgress above, whichever
    // surface started the run.
    rebuildIndexes: () => invoke(Channels.MAINTENANCE_REBUILD_INDEXES),
    rebuildSemanticIndex: () => invoke(Channels.MAINTENANCE_REBUILD_SEMANTIC_INDEX),
    interruptCell: () => invoke(Channels.MAINTENANCE_INTERRUPT_CELL),
    restartKernel: () => invoke(Channels.MAINTENANCE_RESTART_KERNEL),
  },
  embeddings: {
    onBackfillProgress: (cb: (p: { done: number; total: number; running: boolean }) => void) =>
      subscribe(Channels.EMBEDDINGS_BACKFILL_PROGRESS, cb),
    related: (relativePath: string, limit?: number) =>
      invoke(Channels.EMBEDDINGS_RELATED, relativePath, limit),
    unlinkedMentions: (relativePath: string, limit?: number) =>
      invoke(Channels.EMBEDDINGS_UNLINKED_MENTIONS, relativePath, limit),
    searchText: (query: string, opts?: { limit?: number; kinds?: readonly ('note' | 'source' | 'excerpt')[]; excludePath?: string }) =>
      invoke(Channels.EMBEDDINGS_SEARCH_TEXT, query, opts),
  },
  tables: {
    query: (sql: string) => invoke(Channels.TABLES_QUERY, sql),
    queryNote: (sql: string) => invoke(Channels.TABLES_QUERY_NOTE, sql),
    list: () => invoke(Channels.TABLES_LIST),
    onChanged: (cb: () => void) => subscribe(Channels.TABLES_CHANGED, cb),
    onNameCollision: (cb: (collision: import('../shared/types').CsvTableCollision) => void) =>
      subscribe(Channels.TABLES_NAME_COLLISION, cb),
  },
  tags: {
    list: () => invoke(Channels.TAGS_LIST),
    notesByTag: (tag: string) => invoke(Channels.TAGS_NOTES_BY_TAG, tag),
    notesByTagPrefix: (prefix: string) => invoke(Channels.TAGS_NOTES_BY_TAG_PREFIX, prefix),
    sourcesByTag: (tag: string) => invoke(Channels.TAGS_SOURCES_BY_TAG, tag),
    allNames: () => invoke(Channels.TAGS_ALL_NAMES),
    mergePreview: (from: string, to: string) => invoke(Channels.TAGS_MERGE_PREVIEW, from, to),
    merge: (from: string, to: string) => invoke(Channels.TAGS_MERGE, from, to),
  },
  templates: {
    list: () => invoke(Channels.TEMPLATES_LIST),
    get: (filename: string) => invoke(Channels.TEMPLATES_GET, filename),
    saveAs: (name: string, content: string) =>
      invoke(Channels.TEMPLATES_SAVE_AS, name, content),
  },
  export: {
    csv: (csv: string) => invoke(Channels.EXPORT_CSV, csv),
    image: (image: { name: string; format: 'png' | 'svg'; data: string }) => invoke(Channels.EXPORT_IMAGE, image),
  },
  files: {
    // Resolve a DataTransfer File to its absolute disk path. Electron ≥ 32:
    // `File.path` was deprecated and removed in 34; webUtils is the forward-
    // compatible accessor and works in preload where `electron` is in scope.
    getPathForFile: (file: File) => webUtils.getPathForFile(file),
    dropImport: (targetFolder: string, entries: Parameters<ChannelMap['files:dropImport']>[1]) =>
      invoke(Channels.FILES_DROP_IMPORT, targetFolder, entries),
  },
  compute: {
    runCell: (language: string, code: string, notePath?: string) =>
      invoke(Channels.COMPUTE_RUN_CELL, language, code, notePath),
    languages: () => invoke(Channels.COMPUTE_LANGUAGES),
    saveCellOutput: (input: Parameters<ChannelMap['compute:saveCellOutput']>[0]) =>
      invoke(Channels.COMPUTE_SAVE_CELL_OUTPUT, input),
    restartPythonKernel: () => invoke(Channels.COMPUTE_RESTART_PYTHON_KERNEL),
    interruptPythonKernel: () => invoke(Channels.COMPUTE_INTERRUPT_PYTHON),
    getPythonSettings: () => invoke(Channels.COMPUTE_GET_PYTHON_SETTINGS),
    setPythonSettings: (settings: Parameters<ChannelMap['compute:setPythonSettings']>[0]) =>
      invoke(Channels.COMPUTE_SET_PYTHON_SETTINGS, settings),
    probePython: (candidate?: string) =>
      invoke(Channels.COMPUTE_PROBE_PYTHON, candidate),
    browsePython: () => invoke(Channels.COMPUTE_BROWSE_PYTHON),
    consentStatus: (language: string, code: string) =>
      invoke(Channels.COMPUTE_CONSENT_STATUS, language, code),
    requestConsent: (language: string, code: string, forceReview?: boolean) =>
      invoke(Channels.COMPUTE_REQUEST_CONSENT, language, code, forceReview),
    listConsent: () => invoke(Channels.COMPUTE_LIST_CONSENT),
    revokeConsent: (rootPath: string) => invoke(Channels.COMPUTE_REVOKE_CONSENT, rootPath),
    revealAuditLog: () => invoke(Channels.COMPUTE_REVEAL_AUDIT_LOG),
  },
  publish: {
    listExporters: () => invoke(Channels.PUBLISH_LIST_EXPORTERS),
    resolvePlan: (input: Parameters<ChannelMap['publish:resolvePlan']>[0], opts?: Parameters<ChannelMap['publish:resolvePlan']>[1]) =>
      invoke(Channels.PUBLISH_RESOLVE_PLAN, input, opts),
    runExport: (args: Parameters<ChannelMap['publish:runExport']>[0]) => invoke(Channels.PUBLISH_RUN_EXPORT, args),
    onRenderLiveBlocks: (cb: (request: Parameters<EventMap['publish:renderLiveBlocks']>[0]) => void) =>
      subscribe(Channels.PUBLISH_RENDER_LIVE_BLOCKS, cb),
    liveBlocksRendered: (requestId: string, results: Parameters<ChannelMap['publish:liveBlocksRendered']>[1]) =>
      invoke(Channels.PUBLISH_LIVE_BLOCKS_RENDERED, requestId, results),
    listTargets: () => invoke(Channels.PUBLISH_LIST_TARGETS),
    upsertTarget: (target: Parameters<ChannelMap['publish:upsertTarget']>[0]) => invoke(Channels.PUBLISH_UPSERT_TARGET, target),
    removeTarget: (id: string) => invoke(Channels.PUBLISH_REMOVE_TARGET, id),
    toGit: (targetId: string, opts?: Parameters<ChannelMap['publish:toGit']>[1]) =>
      invoke(Channels.PUBLISH_TO_GIT, targetId, opts),
    checkS3: (config: Parameters<ChannelMap['publish:checkS3']>[0]) =>
      invoke(Channels.PUBLISH_CHECK_S3, config),
    checkGitHub: (config: Parameters<ChannelMap['publish:checkGitHub']>[0]) =>
      invoke(Channels.PUBLISH_CHECK_GITHUB, config),
  },
  app: {
    getInfo: () => invoke(Channels.APP_GET_INFO),
    getShortcuts: () => invoke(Channels.APP_GET_SHORTCUTS),
    getSystemLocale: () => invoke(Channels.APP_GET_SYSTEM_LOCALE),
    supportsSystemAudio: () => invoke(Channels.APP_SUPPORTS_SYSTEM_AUDIO),
    startSystemAudio: () => invoke(Channels.APP_START_SYSTEM_AUDIO),
    stopSystemAudio: () => invoke(Channels.APP_STOP_SYSTEM_AUDIO),
    armSystemAudioLoopback: () => invoke(Channels.APP_ARM_SYSTEM_AUDIO_LOOPBACK),
    onSystemAudio: (cb: EventMap['app:systemAudio']) => subscribe(Channels.APP_SYSTEM_AUDIO, cb),
  },
  images: {
    // Cached-or-fetched bytes+mime for an external image URL (offline cache, #...).
    cacheExternal: (url: string) => invoke(Channels.IMAGES_CACHE_EXTERNAL, url),
    remotePolicy: () => invoke(Channels.IMAGES_REMOTE_POLICY),
    allowRemoteHost: (host: string) => invoke(Channels.IMAGES_ALLOW_REMOTE_HOST, host),
    setRemoteMode: (mode: Parameters<ChannelMap['images:setRemoteMode']>[0]) => invoke(Channels.IMAGES_SET_REMOTE_MODE, mode),
    resetRemotePolicy: () => invoke(Channels.IMAGES_RESET_REMOTE_POLICY),
    onRemotePolicyChanged: (cb: (change: { rootPath: string; policy: RemoteImagePolicy }) => void) => subscribe(Channels.IMAGES_REMOTE_POLICY_CHANGED, cb),
  },
  youtube: {
    // Cached-or-fetched poster bytes for a video id (offline cache, #...).
    thumbnail: (id: string) => invoke(Channels.YOUTUBE_THUMBNAIL, id),
  },
  // Whole-window zoom (#...). Wraps the renderer's own `webFrame` — the same
  // frame zoom the View menu's zoom roles drive — so the Settings control and
  // the menu shortcuts stay in sync. Synchronous: no IPC round-trip.
  queryViews: {
    rows: (query: string, language: QueryLanguage, opts?: QueryRowsOptions) => invoke(Channels.QUERY_VIEW_ROWS, query, language, opts),
  },
  view: {
    getZoomFactor: (): number => webFrame.getZoomFactor(),
    setZoomFactor: (factor: number): void => webFrame.setZoomFactor(factor),
  },
  shell: {
    revealFile: (relativePath?: string) =>
      invoke(Channels.SHELL_REVEAL_FILE, relativePath),
    openInDefault: (relativePath: string) =>
      invoke(Channels.SHELL_OPEN_IN_DEFAULT, relativePath),
    openInTerminal: (relativePath?: string) =>
      invoke(Channels.SHELL_OPEN_IN_TERMINAL, relativePath),
    openExternal: (url: string) =>
      invoke(Channels.SHELL_OPEN_EXTERNAL, url),
    showEmojiPanel: () => invoke(Channels.SHELL_SHOW_EMOJI_PANEL),
  },
  conversations: {
    create: (contextBundle: Parameters<ChannelMap['conversation:create']>[0], triggerNodeUri?: string, options?: Parameters<ChannelMap['conversation:create']>[2]) =>
      invoke(Channels.CONVERSATION_CREATE, contextBundle, triggerNodeUri, options),
    append: (id: string, role: Parameters<ChannelMap['conversation:append']>[1], content: string) =>
      invoke(Channels.CONVERSATION_APPEND, id, role, content),
    archive: (id: string) => invoke(Channels.CONVERSATION_ARCHIVE, id),
    load: (id: string) => invoke(Channels.CONVERSATION_LOAD, id),
    list: () => invoke(Channels.CONVERSATION_LIST),
    listActive: () => invoke(Channels.CONVERSATION_LIST_ACTIVE),
    send: (convId: string, userMessage: string, systemPrompt?: string, currentNotePath?: string, extraTools?: Parameters<ChannelMap['conversation:send']>[4]) =>
      invoke(Channels.CONVERSATION_SEND, convId, userMessage, systemPrompt, currentNotePath, extraTools),
    retry: (convId: string, systemPrompt?: string, currentNotePath?: string, extraTools?: Parameters<ChannelMap['conversation:retry']>[3]) =>
      invoke(Channels.CONVERSATION_RETRY, convId, systemPrompt, currentNotePath, extraTools),
    loadUIState: () => invoke(Channels.CONVERSATION_UI_STATE_LOAD),
    saveUIState: (state: Parameters<ChannelMap['conversation:uiStateSave']>[0]) => invoke(Channels.CONVERSATION_UI_STATE_SAVE, state),
    onAskUser: (cb: (req: AskUserRequest) => void) => subscribe(Channels.CONVERSATION_ASK_USER, cb),
    askUserReply: (questionId: string, answer: string) =>
      invoke(Channels.CONVERSATION_ASK_USER_REPLY, questionId, answer),
    onMcpConfirm: (cb: (req: McpConfirmRequest) => void) => subscribe(Channels.CONVERSATION_MCP_CONFIRM, cb),
    mcpConfirmReply: (requestId: string, allow: boolean, remember: boolean) =>
      invoke(Channels.CONVERSATION_MCP_CONFIRM_REPLY, requestId, allow, remember),
    onExtensionDraft: (cb: (offer: ExtensionDraftOffer) => void) => subscribe(Channels.CONVERSATION_EXTENSION_DRAFT, cb),
    extensionDraftAction: (offerId: string, action: ExtensionDraftAction) => invoke(Channels.CONVERSATION_EXTENSION_DRAFT_ACTION, offerId, action),
    onStream: (cb: (chunk: { conversationId: string; text: string }) => void) => subscribe(Channels.CONVERSATION_STREAM, cb),
    onWait: (cb: (wait: { conversationId: string; status: RequestWaitStatus }) => void) => subscribe(Channels.CONVERSATION_WAIT, cb),
    cancel: (conversationId: string) => invoke(Channels.CONVERSATION_CANCEL, conversationId),
    onDraft: (cb: (draft: ConversationDraftBase) => void) => subscribe(Channels.CONVERSATION_DRAFT, cb),
    fileDraft: (draft: Parameters<ChannelMap['conversation:fileDraft']>[0]) => invoke(Channels.CONVERSATION_FILE_DRAFT, draft),
    onSourceDraft: (cb: (draft: ConversationDraftBase) => void) =>
      subscribe(Channels.CONVERSATION_SOURCE_DRAFT, cb),
    fileSourceDraft: (draft: Parameters<ChannelMap['conversation:fileSourceDraft']>[0]) =>
      invoke(Channels.CONVERSATION_FILE_SOURCE_DRAFT, draft),
    onPropertyDraft: (cb: (draft: ConversationDraftBase) => void) =>
      subscribe(Channels.CONVERSATION_PROPERTY_DRAFT, cb),
    filePropertyDraft: (draft: Parameters<ChannelMap['conversation:filePropertyDraft']>[0]) =>
      invoke(Channels.CONVERSATION_FILE_PROPERTY_DRAFT, draft),
    onSourcePropertyDraft: (cb: (draft: ConversationDraftBase) => void) =>
      subscribe(Channels.CONVERSATION_SOURCE_PROPERTY_DRAFT, cb),
    fileSourcePropertyDraft: (draft: Parameters<ChannelMap['conversation:fileSourcePropertyDraft']>[0]) =>
      invoke(Channels.CONVERSATION_FILE_SOURCE_PROPERTY_DRAFT, draft),
    onClaimsDraft: (cb: (draft: ConversationDraftBase) => void) =>
      subscribe(Channels.CONVERSATION_CLAIMS_DRAFT, cb),
    fileClaimsDraft: (draft: Parameters<ChannelMap['conversation:fileClaimsDraft']>[0]) =>
      invoke(Channels.CONVERSATION_FILE_CLAIMS_DRAFT, draft),
    onComputeDraft: (cb: (draft: ConversationDraftBase) => void) =>
      subscribe(Channels.CONVERSATION_COMPUTE_DRAFT, cb),
    runComputeDraft: (input: Parameters<ChannelMap['conversation:runComputeDraft']>[0]) =>
      invoke(Channels.CONVERSATION_RUN_COMPUTE_DRAFT, input),
    onRefactorDraft: (cb: (draft: ConversationDraftBase) => void) =>
      subscribe(Channels.CONVERSATION_REFACTOR_DRAFT, cb),
    fileRefactorDraft: (draft: Parameters<ChannelMap['conversation:fileRefactorDraft']>[0]) =>
      invoke(Channels.CONVERSATION_FILE_REFACTOR_DRAFT, draft),
    onReorgDraft: (cb: (draft: ConversationDraftBase) => void) =>
      subscribe(Channels.CONVERSATION_REORG_DRAFT, cb),
    fileReorgDraft: (draft: Parameters<ChannelMap['conversation:fileReorgDraft']>[0], selected: Parameters<ChannelMap['conversation:fileReorgDraft']>[1]) =>
      invoke(Channels.CONVERSATION_FILE_REORG_DRAFT, draft, selected),
    onDeleteDraft: (cb: (draft: ConversationDraftBase) => void) =>
      subscribe(Channels.CONVERSATION_DELETE_DRAFT, cb),
    fileDeleteDraft: (draft: Parameters<ChannelMap['conversation:fileDeleteDraft']>[0], selected: Parameters<ChannelMap['conversation:fileDeleteDraft']>[1]) =>
      invoke(Channels.CONVERSATION_FILE_DELETE_DRAFT, draft, selected),
    onNoteBodyDraft: (cb: (draft: ConversationDraftBase) => void) =>
      subscribe(Channels.CONVERSATION_NOTE_BODY_DRAFT, cb),
    fileNoteBodyDraft: (draft: Parameters<ChannelMap['conversation:fileNoteBodyDraft']>[0], selected: Parameters<ChannelMap['conversation:fileNoteBodyDraft']>[1]) =>
      invoke(Channels.CONVERSATION_FILE_NOTE_BODY_DRAFT, draft, selected),
    insertComputeDraft: (input: Parameters<ChannelMap['conversation:insertComputeDraft']>[0]) =>
      invoke(Channels.CONVERSATION_INSERT_COMPUTE_DRAFT, input),
    setModel: (conversationId: string, model: string | undefined) =>
      invoke(Channels.CONVERSATION_SET_MODEL, conversationId, model),
    setEffort: (conversationId: string, effort: Parameters<ChannelMap['conversation:setEffort']>[1]) =>
      invoke(Channels.CONVERSATION_SET_EFFORT, conversationId, effort),
    setTitle: (conversationId: string, title: string | null) =>
      invoke(Channels.CONVERSATION_SET_TITLE, conversationId, title),
    onTitleChanged: (cb: (change: { conversationId: string; title: string }) => void) =>
      subscribe(Channels.CONVERSATION_TITLE_CHANGED, cb),
    onFork: (cb: (progress: import('../shared/conversation').ForkProgress) => void) =>
      subscribe(Channels.CONVERSATION_FORK, cb),
    compact: (conversationId: string) =>
      invoke(Channels.CONVERSATION_COMPACT, conversationId),
    branch: (parentId: string, options: import('../shared/conversation').BranchCreateOptions) =>
      invoke(Channels.CONVERSATION_BRANCH, parentId, options),
    askParallel: (convId: string, message: string, branches: import('../shared/conversation').ParallelBranch[], currentNotePath?: string, join?: string) =>
      invoke(Channels.CONVERSATION_ASK_PARALLEL, convId, message, branches, currentNotePath, join),
  },
  proposals: {
    list: (status?: string) => invoke(Channels.PROPOSAL_LIST, status),
    detail: (uri: string) => invoke(Channels.PROPOSAL_DETAIL, uri),
    approve: (uri: string) => invoke(Channels.PROPOSAL_APPROVE, uri),
    reject: (uri: string) => invoke(Channels.PROPOSAL_REJECT, uri),
    expire: () => invoke(Channels.PROPOSAL_EXPIRE),
    /** The pending-proposal set changed — filed in-app, filed out-of-process
     *  and routed through the substrate server, approved, rejected, or expired
     *  (#1524). The proposals store re-fetches on this. */
    onChanged: (cb: () => void) => subscribe(Channels.PROPOSALS_CHANGED, cb),
    /** Ask main to raise a native OS notification for a proposal that arrived
     *  while Minerva was unfocused (#1541). */
    notifyArrival: (arg: { count: number; proposer: string }) =>
      invoke(Channels.PROPOSALS_NOTIFY_ARRIVAL, arg),
    /** Main asks the renderer to surface the Proposals panel (native arrival
     *  notification clicked, #1541). */
    onShowRequested: (cb: () => void) => subscribe(Channels.PROPOSALS_SHOW, cb),
  },
  bookmarks: {
    load: () => invoke(Channels.BOOKMARKS_LOAD),
    save: (tree: BookmarkNode[]) => invoke(Channels.BOOKMARKS_SAVE, tree),
  },
  clipper: {
    getState: () => invoke(Channels.CLIPPER_GET_STATE),
    setEnabled: (enabled: boolean) => invoke(Channels.CLIPPER_SET_ENABLED, enabled),
    regenerateSecret: () => invoke(Channels.CLIPPER_REGENERATE_SECRET),
  },
  mcpServers: {
    list: () => invoke(Channels.MCP_SERVERS_LIST),
    add: (name: string, descriptor: McpServerDescriptor) => invoke(Channels.MCP_SERVERS_ADD, name, descriptor),
    update: (id: string, patch: { name?: string; descriptor?: McpServerDescriptor }) => invoke(Channels.MCP_SERVERS_UPDATE, id, patch),
    addRemote: (name: string, descriptor: McpServerDescriptor) => invoke(Channels.MCP_SERVERS_ADD_REMOTE, name, descriptor),
    updateRemote: (id: string, patch: { name?: string; descriptor?: McpServerDescriptor }) => invoke(Channels.MCP_SERVERS_UPDATE_REMOTE, id, patch),
    remove: (id: string) => invoke(Channels.MCP_SERVERS_REMOVE, id),
    setEnabled: (id: string, enabled: boolean) => invoke(Channels.MCP_SERVERS_SET_ENABLED, id, enabled),
    connect: (id: string) => invoke(Channels.MCP_SERVERS_CONNECT, id),
    resetAllowedTools: () => invoke(Channels.MCP_SERVERS_RESET_ALLOWED_TOOLS),
  },
  tabs: {
    save: (session: LayoutSession) => invoke(Channels.TABS_SAVE, session),
    load: () => invoke(Channels.TABS_LOAD),
  },
  history: {
    list: (relativePath: string) => invoke(Channels.HISTORY_LIST, relativePath),
    getRevision: (relativePath: string, ts: number) => invoke(Channels.HISTORY_GET_REVISION, relativePath, ts),
    restore: (relativePath: string, ts: number) => invoke(Channels.HISTORY_RESTORE, relativePath, ts),
    setLabel: (relativePath: string, ts: number, label: string | null) =>
      invoke(Channels.HISTORY_SET_LABEL, relativePath, ts, label),
    labelNotes: (relativePaths: string[], label: string) =>
      invoke(Channels.HISTORY_LABEL_NOTES, relativePaths, label),
    onChanged: (cb: (relPath: string | null) => void) => subscribe(Channels.HISTORY_CHANGED, cb),
    getSettings: () => invoke(Channels.HISTORY_GET_SETTINGS),
    setSettings: (settings: Parameters<ChannelMap['history:setSettings']>[0]) =>
      invoke(Channels.HISTORY_SET_SETTINGS, settings),
    listUnified: (livePaths: string[], selectionRoots: Parameters<ChannelMap['history:listUnified']>[1]) =>
      invoke(Channels.HISTORY_LIST_UNIFIED, livePaths, selectionRoots),
    batchRevert: (livePaths: string[], selectionRoots: Parameters<ChannelMap['history:batchRevert']>[1], ts: number) =>
      invoke(Channels.HISTORY_BATCH_REVERT, livePaths, selectionRoots, ts),
  },
  refactor: {
    autoTagSuggest: (relativePath: string) => invoke(Channels.REFACTOR_AUTO_TAG_SUGGEST, relativePath),
    autoTagApply: (relativePath: string, acceptedTags: string[]) =>
      invoke(Channels.REFACTOR_AUTO_TAG_APPLY, relativePath, acceptedTags),
    autoLinkSuggest: (relativePath: string) =>
      invoke(Channels.REFACTOR_AUTO_LINK_SUGGEST, relativePath),
    autoLinkApply: (relativePath: string, accepted: Parameters<ChannelMap['refactor:autoLinkApply']>[1]) =>
      invoke(Channels.REFACTOR_AUTO_LINK_APPLY, relativePath, accepted),
    applySuggestedLink: (activeRelPath: string, targetRelPath: string) =>
      invoke(Channels.REFACTOR_APPLY_SUGGESTED_LINK, activeRelPath, targetRelPath),
    autoLinkInboundSuggest: (relativePath: string) =>
      invoke(Channels.REFACTOR_AUTO_LINK_INBOUND_SUGGEST, relativePath),
    autoLinkInboundApply: (relativePath: string, accepted: Parameters<ChannelMap['refactor:autoLinkInboundApply']>[1]) =>
      invoke(Channels.REFACTOR_AUTO_LINK_INBOUND_APPLY, relativePath, accepted),
  },
  sources: {
    ingestUrl: (url: string) => invoke(Channels.SOURCES_INGEST_URL, url),
    ingestIdentifier: (identifier: string) =>
      invoke(Channels.SOURCES_INGEST_IDENTIFIER, identifier),
    ingestFile: () => invoke(Channels.SOURCES_INGEST_FILE),
    ingestBulk: () => invoke(Channels.SOURCES_INGEST_BULK),
    readPdf: (sourceId: string) => invoke(Channels.SOURCES_READ_PDF, sourceId),
    hasPdf: (sourceId: string) => invoke(Channels.SOURCES_HAS_PDF, sourceId),
    getExcerptNoteFolder: () => invoke(Channels.EXCERPT_GET_NOTE_FOLDER),
    setExcerptNoteFolder: (folder: string) =>
      invoke(Channels.EXCERPT_SET_NOTE_FOLDER, folder),
    finishPdfOcr: (sourceId: string, pages: string[]) =>
      invoke(Channels.SOURCES_FINISH_PDF_OCR, sourceId, pages),
    importBibtex: () => invoke(Channels.SOURCES_IMPORT_BIBTEX),
    onImportBibtexProgress: (cb: (progress: { done: number; total: number; currentTitle: string }) => void) =>
      subscribe(Channels.SOURCES_IMPORT_BIBTEX_PROGRESS, cb),
    importZoteroRdf: () => invoke(Channels.SOURCES_IMPORT_ZOTERO_RDF),
    onImportZoteroRdfProgress: (cb: (progress: { done: number; total: number; currentTitle: string }) => void) =>
      subscribe(Channels.SOURCES_IMPORT_ZOTERO_RDF_PROGRESS, cb),
    listAll: () => invoke(Channels.SOURCES_LIST_ALL),
    delete: (sourceId: string) => invoke(Channels.SOURCES_DELETE, sourceId),
    merge: (srcId: string, destId: string) =>
      invoke(Channels.SOURCES_MERGE, { srcId, destId }),
    setReadStatus: (sourceId: string, status: 'unread' | 'reading' | 'read' | 'skipped' | null) =>
      invoke(Channels.SOURCES_SET_READ_STATUS, { sourceId, status }),
    setTitle: (sourceId: string, title: string) =>
      invoke(Channels.SOURCES_SET_TITLE, { sourceId, title }),
    setReadDueBy: (sourceId: string, dueBy: string | null) =>
      invoke(Channels.SOURCES_SET_READ_DUE_BY, { sourceId, dueBy }),
    addTag: (sourceId: string, tag: string) =>
      invoke(Channels.SOURCES_ADD_TAG, { sourceId, tag }),
    removeTag: (sourceId: string, tag: string) =>
      invoke(Channels.SOURCES_REMOVE_TAG, { sourceId, tag }),
    queueMembers: (view: 'unread' | 'reading' | 'dueThisWeek' | 'recentlyFinished') =>
      invoke(Channels.SOURCES_QUEUE_MEMBERS, view),
    queueCounts: () => invoke(Channels.SOURCES_QUEUE_COUNTS),
    stripUpstreamTags: (sourceId: string) =>
      invoke(Channels.SOURCES_STRIP_UPSTREAM_TAGS, sourceId),
    getIngestSettings: () => invoke(Channels.INGEST_GET_SETTINGS),
    setIngestSettings: (settings: { importUpstreamTags: boolean }) =>
      invoke(Channels.INGEST_SET_SETTINGS, settings),
    ingestSmart: (rawInput: string) =>
      invoke(Channels.SOURCES_INGEST_SMART, rawInput),
    mineReferences: (sourceId: string) =>
      invoke(Channels.SOURCES_MINE_REFERENCES, sourceId),
    createReferenceStubs: (sourceId: string, refs: Parameters<ChannelMap['sources:createReferenceStubs']>[0]['refs']) =>
      invoke(Channels.SOURCES_CREATE_REFERENCE_STUBS, { sourceId, refs }),
    resolveStub: (sourceId: string) =>
      invoke(Channels.SOURCES_RESOLVE_STUB, sourceId),
    applyStubResolution: (sourceId: string, doi: string) =>
      invoke(Channels.SOURCES_APPLY_STUB_RESOLUTION, { sourceId, doi }),
    onChanged: (cb: () => void) => subscribe(Channels.SOURCES_CHANGED, cb),
    createExcerpt: (params: {
      sourceId: string;
      citedText: string;
      page?: number | null;
      pageRange?: string | null;
      locationText?: string | null;
    }) => invoke(Channels.SOURCES_CREATE_EXCERPT, params),
    onExcerptsChanged: (cb: () => void) => subscribe(Channels.EXCERPTS_CHANGED, () => cb()),
  },
  collections: {
    list: () => invoke(Channels.COLLECTIONS_LIST),
    create: (args: { name: string; parent?: string | null }) =>
      invoke(Channels.COLLECTIONS_CREATE, args),
    rename: (id: string, name: string) =>
      invoke(Channels.COLLECTIONS_RENAME, { id, name }),
    remove: (id: string) => invoke(Channels.COLLECTIONS_DELETE, id),
    addSource: (collectionId: string, sourceId: string) =>
      invoke(Channels.COLLECTIONS_ADD_SOURCE, { collectionId, sourceId }),
    removeSource: (collectionId: string, sourceId: string) =>
      invoke(Channels.COLLECTIONS_REMOVE_SOURCE, { collectionId, sourceId }),
    createSmart: (args: { name: string; predicate: { kind: 'tags'; allOf: string[] } }) =>
      invoke(Channels.COLLECTIONS_CREATE_SMART, args),
    renameSmart: (id: string, name: string) =>
      invoke(Channels.COLLECTIONS_RENAME_SMART, { id, name }),
    removeSmart: (id: string) => invoke(Channels.COLLECTIONS_DELETE_SMART, id),
    updateSmartPredicate: (id: string, predicate: { kind: 'tags'; allOf: string[] }) =>
      invoke(Channels.COLLECTIONS_UPDATE_SMART_PREDICATE, { id, predicate }),
    smartMembers: (id: string) =>
      invoke(Channels.COLLECTIONS_SMART_MEMBERS, id),
    onChanged: (cb: () => void) => subscribe(Channels.COLLECTIONS_CHANGED, cb),
  },
  formatter: {
    formatContent: (content: string, settings: Parameters<ChannelMap['formatter:formatContent']>[1], relativePath?: string) =>
      invoke(Channels.FORMATTER_FORMAT_CONTENT, content, settings, relativePath),
    formatFile: (relativePath: string, settings: Parameters<ChannelMap['formatter:formatFile']>[1]) =>
      invoke(Channels.FORMATTER_FORMAT_FILE, relativePath, settings),
    formatFolder: (relDir: string, settings: Parameters<ChannelMap['formatter:formatFolder']>[1]) =>
      invoke(Channels.FORMATTER_FORMAT_FOLDER, relDir, settings),
    loadSettings: () => invoke(Channels.FORMATTER_LOAD_SETTINGS),
    saveSettings: (settings: Parameters<ChannelMap['formatter:saveSettings']>[0]) =>
      invoke(Channels.FORMATTER_SAVE_SETTINGS, settings),
  },
  tools: {
    execute: (request: Parameters<ChannelMap['tool:execute']>[0]) => invoke(Channels.TOOL_EXECUTE, request),
    prepareConversation: (request: Parameters<ChannelMap['tool:prepareConversation']>[0]) => invoke(Channels.TOOL_PREPARE_CONVERSATION, request),
    cancel: () => invoke(Channels.TOOL_CANCEL),
    onStream: (cb: (chunk: string) => void) => subscribe(Channels.TOOL_STREAM, cb),
    getSettings: () => invoke(Channels.TOOL_GET_SETTINGS),
    setSettings: (settings: Parameters<ChannelMap['tool:setSettings']>[0]) => invoke(Channels.TOOL_SET_SETTINGS, settings),
    getKeyStorage: () => invoke(Channels.TOOL_GET_KEY_STORAGE),
    checkConnection: (providerId: Parameters<ChannelMap['tool:checkConnection']>[0], candidateKey?: string, baseURL?: string) =>
      invoke(Channels.TOOL_CHECK_CONNECTION, providerId, candidateKey, baseURL),
    onInvoke: (cb: (toolId: string) => void) => subscribe(Channels.TOOL_INVOKE, cb),
  },
  types: {
    list: () => invoke(Channels.TYPES_LIST),
    noteProperties: (relativePath: string) => invoke(Channels.TYPES_NOTE_PROPERTIES, relativePath),
    instances: (typeId: string) => invoke(Channels.TYPES_INSTANCES, typeId),
    noteTypeMap: () => invoke(Channels.TYPES_NOTE_TYPE_MAP),
    save: (input: Parameters<ChannelMap['types:save']>[0]) => invoke(Channels.TYPES_SAVE, input),
    delete: (id: string) => invoke(Channels.TYPES_DELETE, id),
    deleteSafely: (id: string, clearInstances: boolean) => invoke(Channels.TYPES_DELETE_SAFELY, id, clearInstances),
    rename: (oldId: string, newLabel: string) => invoke(Channels.TYPES_RENAME, oldId, newLabel),
  },
  skills: {
    list: () => invoke(Channels.SKILLS_LIST),
    reload: () => invoke(Channels.SKILLS_RELOAD),
    import: () => invoke(Channels.SKILLS_IMPORT),
    remove: (id: string) => invoke(Channels.SKILLS_REMOVE, id),
    revealFolder: () => invoke(Channels.SKILLS_REVEAL),
    setMenuConfig: (config: Parameters<ChannelMap['skills:menuConfig:set']>[0]) => invoke(Channels.SKILLS_MENU_CONFIG_SET, config),
  },
  sites: {
    list: () => invoke(Channels.SITES_LIST),
    add: (domain: string, label?: string) =>
      invoke(Channels.SITES_ADD, domain, label),
    remove: (id: string) => invoke(Channels.SITES_REMOVE, id),
    login: (id: string) => invoke(Channels.SITES_LOGIN, id),
    logout: (id: string) => invoke(Channels.SITES_LOGOUT, id),
  },
  bibliography: {
    listStyles: () => invoke(Channels.BIBLIOGRAPHY_LIST_STYLES),
    getStyle: () => invoke(Channels.BIBLIOGRAPHY_GET_STYLE),
    setStyle: (styleId: string) =>
      invoke(Channels.BIBLIOGRAPHY_SET_STYLE, styleId),
    generate: (relativePath: string) =>
      invoke(Channels.BIBLIOGRAPHY_GENERATE, relativePath),
  },
  csl: {
    listUserStyles: () => invoke(Channels.CSL_LIST_USER_STYLES),
    listUserLocales: () => invoke(Channels.CSL_LIST_USER_LOCALES),
    importStyle: () => invoke(Channels.CSL_IMPORT_STYLE),
    importLocale: () => invoke(Channels.CSL_IMPORT_LOCALE),
    removeStyle: (id: string) => invoke(Channels.CSL_REMOVE_STYLE, id),
    removeLocale: (id: string) => invoke(Channels.CSL_REMOVE_LOCALE, id),
  },
  plugins: {
    list: () => invoke(Channels.PLUGINS_LIST),
    setEnabled: (id: string, enabled: boolean) => invoke(Channels.PLUGINS_SET_ENABLED, id, enabled),
    approveCode: (id: string) => invoke(Channels.PLUGINS_APPROVE_CODE, id),
    remove: (id: string) => invoke(Channels.PLUGINS_REMOVE, id),
    installFolder: () => invoke(Channels.PLUGINS_INSTALL_FOLDER),
    installZip: () => invoke(Channels.PLUGINS_INSTALL_ZIP),
    installGit: (spec: string) => invoke(Channels.PLUGINS_INSTALL_GIT, spec),
    recommendations: () => invoke(Channels.PLUGINS_RECOMMENDATIONS),
    themes: () => invoke(Channels.PLUGINS_THEMES),
    settings: (id: string) => invoke(Channels.PLUGINS_SETTINGS, id),
    setSettings: (id: string, patch: PluginSettingsPatch) => invoke(Channels.PLUGINS_SET_SETTINGS, id, patch),
    reveal: (id?: string) => invoke(Channels.PLUGINS_REVEAL, id),
    onChanged: (cb: () => void) => subscribe(Channels.PLUGINS_CHANGED, cb),
    openSession: (pluginId: string, scope: string[], target?: PluginSessionTarget) => invoke(Channels.PLUGINS_OPEN_SESSION, pluginId, scope, target),
    setSessionScope: (sessionId: string, scope: string[]) => invoke(Channels.PLUGINS_SET_SESSION_SCOPE, sessionId, scope),
    closeSession: (sessionId: string) => invoke(Channels.PLUGINS_CLOSE_SESSION, sessionId),
    runCommand: (pluginId: string, commandId: string, ctx: PluginCommandContext) => invoke(Channels.PLUGINS_RUN_COMMAND, pluginId, commandId, ctx),
    sendSessionEvent: (sessionId: string, event: PluginHostEvent) => invoke(Channels.PLUGINS_SESSION_EVENT, sessionId, event),
    onIntent: (cb: EventMap['plugins:intent']) => subscribe(Channels.PLUGINS_INTENT, cb),
  },
  ontology: {
    list: () => invoke(Channels.ONTOLOGY_LIST),
    pickImport: () => invoke(Channels.ONTOLOGY_PICK_IMPORT),
    import: (id: string) => invoke(Channels.ONTOLOGY_IMPORT, id),
    remove: (file: string) => invoke(Channels.ONTOLOGY_REMOVE, file),
  },
  citations: {
    renderInline: (refs: { kind: 'cite' | 'quote'; id: string }[]) =>
      invoke(Channels.CITATION_RENDER_INLINE, refs),
  },
  menu: {
    onSetTheme: (cb: (mode: ThemeMode) => void) => subscribe(Channels.MENU_SET_THEME, cb),
    reportTheme: (mode: ThemeMode) => ipcRenderer.send(Channels.MENU_REPORT_THEME, mode),
    reportEditorState: (state: MenuEditorState) => ipcRenderer.send(Channels.MENU_REPORT_EDITOR_STATE, state),
    onOpenStockQuery: (cb: (payload: { query: string; language: 'sparql' | 'sql' }) => void) =>
      subscribe(Channels.MENU_OPEN_STOCK_QUERY, cb),
    onOpenRecentProject: (cb: (path: string) => void) => subscribe(Channels.MENU_OPEN_RECENT_PROJECT, cb),
    /** A menu item ran a registered command (#2625). */
    onCommand: (cb: (id: CommandId) => void) => subscribe(Channels.MENU_COMMAND, cb),
    onPluginCommand: (cb: (ref: { pluginId: string; commandId: string }) => void) => subscribe(Channels.MENU_PLUGIN_COMMAND, cb),
    onExport: (cb: (exporterId: string) => void) => subscribe(Channels.MENU_EXPORT, cb),
    onProjectOpened: (cb: (meta: { rootPath: string; name: string }) => void) =>
      subscribe(Channels.PROJECT_OPENED, cb),
  },
};

/** The real, ChannelMap/EventMap-derived shape of `window.api` — see
 *  `client.ts`'s `_clientMatchesPreload` assertion (#1920), which checks
 *  `IdeApi` against this rather than trusting the hand-declared interface. */
export type PreloadApi = typeof api;

contextBridge.exposeInMainWorld('api', api);

