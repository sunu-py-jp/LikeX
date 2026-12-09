"use client";

import {
  useCallback,
  useEffect,
  useId,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type SetStateAction,
} from "react";
import {
  FAVORITES,
  RECENT,
  type ExplorerLocation,
  type ExplorerDialogState,
  type ExplorerNotification,
} from "./view-state";
import type { ExplorerSearchConditions } from "../model/search";
import type { ExplorerEmptyStateRenderContext, ExplorerProps } from "../props";
import { getEntryPath, normalizeEntryName, selectionRoots, validateDestination } from "../model/entries";
import { createExplorerDragPreview } from "../ui/explorer-drag-feedback";
import { isSameFolderMove, type ExplorerAction, type ExplorerEntry as Entry } from "../model/draft";
import { isExplorerRenameEnabled, matchesExplorerSelectionKind, resolveExplorerOptions, type ExplorerViewMode } from "../model/config";
import { useExplorerWorkspace, type ExplorerWorkspace, type WindowPosition } from "./use-explorer-workspace";
import { useExplorerDownload } from "./use-explorer-download";
import type { ExplorerEditIntent } from "../model/edit-session";
import { describeEntry, describeEntries } from "../model/item-info";
import { resolveExplorerEntryTargets } from "../model/navigation";
import type { ExplorerCommandHandle } from "../model/commands";
import { createPreviewRequest } from "../model/preview";
import { assertExplorerEntryPermissions, checksForExplorerAction, checksForExplorerEntries } from "../model/entry-permissions";
import { classifyExplorerLinkedAction, getExplorerLinkedDestination, getExplorerLinkedSelection, type ExplorerLinkedCommand } from "../model/linked-folders";
import { explorerOperationDenials, type ExplorerOperationDenials } from "../model/operation-denials";
import { dispatchExplorerEvent, type ExplorerViewEvent, type ExplorerLocationInfo } from "../model/events";
import { notifyHost } from "../core";
import { useExplorerWindowTabs, type TabViewState } from "./use-explorer-tabs";
import { addEntryAndAncestors, getContainingLinkId, getEntryIndex } from "../model/entry-index";
import { useExplorerUpload } from "./use-explorer-upload";
import { useExplorerLinkedOperations } from "./use-explorer-linked-operations";
import type { ExplorerLinkedExecution } from "./use-explorer-draft";
import { useExplorerContextMenu } from "./use-explorer-context-menu";
import { useExplorerListing } from "./use-explorer-listing";
import { useExplorerSearchParams } from "./use-explorer-search-params";
import { useExplorerSearch } from "./use-explorer-search";
import { useExplorerMouseNavigation } from "./use-explorer-mouse-navigation";
import { useExplorerFolderView } from "./use-explorer-folder-view";
import { useExplorerNavigation } from "./use-explorer-navigation";
import { explorerHistoryPatch, explorerLocationPatch } from "./navigation-state";
import { captureClipboardImport, type ClipboardImport } from "./clipboard-import";
import { matchExplorerExternalDropTypes, resolveExplorerExternalDropTypes, type ExplorerExternalDropContext } from "../model/external-drop";
import { describeImportProgress } from "./import-progress";
import { EMPTY_IMPORT_ENTRIES, projectExplorerImportPreview, useExplorerImportPreview, type ExplorerImportPreviewWriter } from "./import-preview";
import { hasKeyModifiers, isComposingKeyEvent, matchesExplorerShortcut } from "../model/keyboard";
import {
  DEFAULT_ROOT_LABEL,
  formatExplorerPath,
  resolveExplorerPath,
} from "../model/path";

const DEFAULT_SORT: TabViewState["sort"] = { key: "name", asc: true };
type RenameSession = {
  id: string;
  source: "list" | "tree";
  revision: number;
  tabId: string;
  value: string;
  extension: string;
  error: string;
};

export function useExplorerController(props: ExplorerProps) {
  const workspace = useExplorerWorkspace(props);
  return useExplorerViewController(props, workspace);
}

export function useExplorerViewController(hostProps: ExplorerProps, workspace: ExplorerWorkspace, windowId = "main",
  ownerDocument: Document | null = typeof document === "undefined" ? null : document,
  interaction?: { onFileActivate?(id: string): void },
) {
  const {
  onSelectionChange,
  readFile,
  onDownloadRequest,
  onPreviewRequest,
  renderPreview,
  resolvePreviewSource,
  preview: previewOptions,
  getProcessingLabel,
  getEntryPermissions,
  onSearchRequest,
  renderSearch,
  renderSearchResult,
  renderEmptyState,
  getContextMenuItems,
  getHeaderItems,
  externalDrop,
  contextMenuExecutionMode,
  search: searchOptions,
  previewTrigger = "doubleClick",
  onEvent,
  renderIcon,
  processingEntryIds: hostProcessingEntryIds,
  rootLabel: label,
  features: featureOptions,
  selection: selectionConfig,
  ui: uiConfig,
  view: viewConfig,
  } = hostProps;
  const { defaultStart, initialStart, clipboard: storedClipboard, setClipboard, draggedIds: draggedIdsRef, workspaceId } = workspace;
  const rootLabel = label?.trim() || DEFAULT_ROOT_LABEL;
  const readOnly = workspace.draft.readOnly;
  const options = useMemo(() => resolveExplorerOptions({
    features: featureOptions, selection: selectionConfig, ui: uiConfig, view: viewConfig, readOnly,
  }), [featureOptions, selectionConfig, uiConfig, viewConfig, readOnly]);
  const { features, selection: selectionOptions, ui: uiOptions } = options;
  const canEditFavorites = features.favorites && !readOnly;
  const allowedViewModes = options.view.allowedModes;
  const currentOptions = useRef(options);
  // Action handlers use committed policy, even from child layout effects;
  // a suspended render must not enable editing in the currently visible view.
  useInsertionEffect(() => { currentOptions.current = options; }, [options]);
  const eventObserver = useRef(onEvent);
  useLayoutEffect(() => { eventObserver.current = onEvent; }, [onEvent]);
  const previewHandler = useRef(onPreviewRequest);
  useInsertionEffect(() => { previewHandler.current = onPreviewRequest; }, [onPreviewRequest]);
  const fileActivationHandler = useRef(interaction?.onFileActivate);
  useInsertionEffect(() => { fileActivationHandler.current = interaction?.onFileActivate; }, [interaction?.onFileActivate]);
  const previewRequestRevision = useRef(0);
  const previewRequestView = useRef<{ revision: number; tabId: string; location: ExplorerLocation } | null>(null);
  function emitEvent(event: ExplorerViewEvent) {
    dispatchExplorerEvent(eventObserver.current, windowId === "main" ? event : { ...event, windowId });
  }
  const mounted = useRef(true);
  const importPreview = useExplorerImportPreview();
  const pendingTransfer = useRef<{
    controller: AbortController;
    hasDirectories: boolean;
    hasRootFiles: boolean;
  } | null>(null);
  const {
    entries,
    pendingUploadEntryIds,
    dirty,
    saving,
    importing,
    refreshing,
    refreshError,
    canRefresh,
    editMode,
    editRevision,
    saveError,
    save,
    folderLoadingEnabled,
    onDemandFolders,
    listingEntries,
    entryPermissions: linkedPermissions,
  } = workspace.draft;
  const busy = saving || refreshing || editMode === "requesting" || workspace.draft.mutationBlocked;
  const currentDraft = useRef(workspace.draft);
  useInsertionEffect(() => { currentDraft.current = workspace.draft; }, [workspace.draft]);
  const cancelEditRequest = useCallback((sourceWindowId?: string) => {
    // Browsing may continue while a custom action owns its captured target.
    // Its own AbortSignal handles cancellation of its permission request.
    if (!currentDraft.current.contextMenuBusy) currentDraft.current.cancelEditRequest(sourceWindowId);
  }, []);
  useLayoutEffect(() => {
    mounted.current = true;
    const cancelPending = () => {
      pendingTransfer.current?.controller.abort();
      cancelEditRequest(windowId);
    };
    const pagehide = () => { previewRequestRevision.current++; cancelPending(); };
    ownerDocument?.defaultView?.addEventListener?.("pagehide", pagehide);
    return () => {
      // Keep an initial host preview alive across StrictMode's effect replay.
      // A real unmount stays guarded by mounted=false in its continuation.
      mounted.current = false;
      cancelPending();
      ownerDocument?.defaultView?.removeEventListener?.("pagehide", pagehide);
    };
  }, [cancelEditRequest, windowId, ownerDocument]);
  const tabState = useExplorerWindowTabs(workspace.tabs, windowId);
  const entryIndex = getEntryIndex(entries);
  // The host's answers together with the rules of linked folders. Nothing is asked where neither exists.
  const permissionResolver = getEntryPermissions || entryIndex.hasLinks ? linkedPermissions : undefined;
  const importHierarchy = useMemo(() => projectExplorerImportPreview(
    readOnly || saving || refreshing ? null : importPreview.preview, entries,
  ), [importPreview.preview, entries, readOnly, saving, refreshing]);
  const processingEntryIds = useMemo(() => {
    if (!hostProcessingEntryIds?.length) return importHierarchy.importingEntryIds;
    const ids = new Set(importHierarchy.importingEntryIds);
    for (const id of hostProcessingEntryIds) addEntryAndAncestors(ids, id, entryIndex.byId);
    return ids;
  }, [hostProcessingEntryIds, entryIndex, importHierarchy.importingEntryIds]);
  const navigationEntries = importHierarchy.navigationEntries;
  const navigationIndex = getEntryIndex(navigationEntries);
  // Keep paths only while a tab or its history still refers to a provisional
  // folder. Completion replaces those references with real IDs before paint.
  const [rememberedImportNavigation, setRememberedImportNavigation] = useState(() => ({
    paths: importHierarchy.folderPaths,
    tabs: tabState.tabs,
    folders: importHierarchy.folderPaths,
  }));
  if (rememberedImportNavigation.paths !== importHierarchy.folderPaths || rememberedImportNavigation.tabs !== tabState.tabs) {
    const referenced = new Set(tabState.tabs.flatMap(tab => [tab.requestedLocation, ...tab.history, ...tab.expanded]));
    const folders = new Map([...rememberedImportNavigation.folders].filter(([id]) => referenced.has(id)));
    for (const [id, path] of importHierarchy.folderPaths) folders.set(id, path);
    setRememberedImportNavigation({ paths: importHierarchy.folderPaths, tabs: tabState.tabs, folders });
  }
  const knownImportFolders = rememberedImportNavigation.folders;
  const resolveImportLocation = useCallback((requested: ExplorerLocation): ExplorerLocation => {
    if (typeof requested !== "string" || navigationIndex.byId.has(requested)) return requested;
    let path = knownImportFolders.get(requested);
    while (path) {
      try { return resolveExplorerPath(navigationEntries, path); }
      catch { path = path.slice(0, path.lastIndexOf("/")); }
    }
    return knownImportFolders.has(requested) ? "root" : requested;
  }, [navigationEntries, navigationIndex, knownImportFolders]);
  useLayoutEffect(() => {
    workspace.tabs.remapLocations(windowId, resolveImportLocation);
  }, [workspace.tabs, windowId, resolveImportLocation]);
  const {
    requestedLocation,
    history,
    historyIndex,
    selectedIds,
    anchor,
    query: storedQuery,
    searchText: storedSearchText,
    searchRevision,
    searchConditions,
    committedSearchConditions,
    searchParams: committedSearchParams,
    searchParamsError: committedSearchParamsError,
    restoredSearchParamsSource,
    view: storedView,
    compact,
    sort: storedSort,
    expanded,
  } = tabState.activeTab;
  // Invalidate pending host decisions on a committed policy change, including
  // a disable/re-enable cycle before the promise finishes.
  useInsertionEffect(() => {
    previewRequestRevision.current++;
  }, [features.preview, getEntryPermissions, onPreviewRequest, ownerDocument, windowId]);
  useInsertionEffect(() => {
    const requested = previewRequestView.current;
    // Host navigation can patch the folder and request its file in one batch.
    // That request already belongs to the new view before React commits it.
    if (requested?.revision === previewRequestRevision.current &&
      (requested.tabId !== tabState.activeTabId || requested.location !== requestedLocation))
      previewRequestRevision.current++;
  }, [tabState.activeTabId, requestedLocation]);
  const query = features.search ? storedQuery.trim() : "";
  const searchText = features.search ? storedSearchText : "";
  const searchTrigger = searchOptions?.trigger ?? "input";
  const searchParams = useExplorerSearchParams(searchOptions?.params);
  const searchParamsSource = JSON.stringify(searchParams);
  const restoringSearch = restoredSearchParamsSource === searchParamsSource;
  const composingSearch = useRef(false);
  const [searchComposing, setSearchComposingState] = useState(false);
  const patchSearchTab = tabState.patchTabState;
  useLayoutEffect(() => {
    if (features.search && searchTrigger === "input" && !searchComposing && !restoringSearch)
      patchSearchTab(previous => {
        const query = previous.searchText.trim();
        const changed = query !== previous.query || (Object.keys(previous.searchConditions) as (keyof ExplorerSearchConditions)[])
          .some(key => previous.searchConditions[key] !== previous.committedSearchConditions[key]);
        return { query, committedSearchConditions: previous.searchConditions, restoredSearchParamsSource: undefined,
          searchParams: searchParams.params, searchParamsError: searchParams.error,
          ...(changed ? { selectedIds: [], anchor: null } : {}) };
      });
  }, [features.search, searchTrigger, searchComposing, restoringSearch, searchParams, patchSearchTab, tabState.activeTabId]);
  const canSort = features.sort && !(query && onSearchRequest);
  const view = allowedViewModes.includes(storedView) ? storedView : options.view.defaultMode;
  const sort = features.sort ? storedSort : DEFAULT_SORT;
  function tabSetter<K extends keyof TabViewState>(key: K) {
    return (value: SetStateAction<TabViewState[K]>) =>
      tabState.updateTabState(key, value);
  }
  const updateSelected = tabSetter("selectedIds"),
    setAnchor = tabSetter("anchor"),
    setView = tabSetter("view"),
    setCompact = tabSetter("compact"),
    updateSort = tabSetter("sort"),
    setExpanded = tabSetter("expanded");
  function restrictSelection(ids: string[]) {
    const selection = currentOptions.current.selection;
    if (selection.mode === "none") return [];
    const byId = getEntryIndex(currentDraft.current.getEntries()).byId;
    const unique = [...new Set(ids)].filter(id => {
      const entry = byId.get(id);
      return entry && matchesExplorerSelectionKind(entry, selection.kind);
    });
    return selection.mode === "single" ? unique.slice(0, 1) : unique;
  }
  function setSelected(action: SetStateAction<string[]>) {
    updateSelected(current => restrictSelection(
      typeof action === "function" ? action(restrictSelection(current)) : action,
    ));
  }
  function setQuery(action: SetStateAction<string>) {
    if (!features.search) return;
    hostNavigation.cancelReveal();
    const commit = searchTrigger === "input" && !composingSearch.current;
    tabState.patchTabState(previous => {
      const text = typeof action === "function" ? action(previous.searchText) : action;
      const nextQuery = commit || !text.trim() ? text.trim() : previous.query;
      return { searchText: text, query: nextQuery, restoredSearchParamsSource: undefined,
        ...(commit ? { committedSearchConditions: previous.searchConditions, searchParams: searchParams.params, searchParamsError: searchParams.error } : {}),
        ...(nextQuery !== previous.query ? { selectedIds: [], anchor: null } : {}) };
    });
  }
  function setSearchConditions(patch: Partial<ExplorerSearchConditions>) {
    if (!features.search) return;
    const commit = searchTrigger === "input" && !composingSearch.current;
    hostNavigation.cancelReveal();
    tabState.patchTabState(previous => {
      const conditions = { ...previous.searchConditions, ...patch };
      for (const value of Object.values(conditions)) if (typeof value !== "boolean") throw new Error("検索条件はbooleanで指定してください");
      return { searchConditions: conditions, restoredSearchParamsSource: undefined, ...(commit ? { committedSearchConditions: conditions, searchParams: searchParams.params, searchParamsError: searchParams.error, selectedIds: [], anchor: null } : {}) };
    });
  }
  function setSearchComposing(value: boolean) {
    composingSearch.current = value;
    setSearchComposingState(value);
  }
  function submitSearch() {
    if (!features.search || composingSearch.current) return;
    tabState.patchTabState(previous => ({ query: previous.searchText.trim(), restoredSearchParamsSource: undefined,
      committedSearchConditions: previous.searchConditions, searchParams: searchParams.params, searchParamsError: searchParams.error,
      searchRevision: previous.searchRevision + 1, selectedIds: [], anchor: null }));
  }
  function retrySearch() {
    if (!features.search) return;
    tabState.patchTabState(previous => ({ searchRevision: previous.searchRevision + 1 }));
  }
  function clearSearch() {
    composingSearch.current = false;
    setSearchComposingState(false);
    tabState.patchTabState({ searchText: "", query: "", restoredSearchParamsSource: undefined, selectedIds: [], anchor: null });
  }
  function setSort(action: SetStateAction<TabViewState["sort"]>) {
    if (canSort) updateSort(action);
  }
  function isActionEnabled(action: ExplorerAction["action"], current: typeof options) {
    return !current.readOnly && current.features[action === "create" ? "createFolder" : action === "favorite" ? "favorites" : action];
  }
  function canAct(action: ExplorerAction["action"], current: typeof options, ids?: readonly string[]) {
    if (!isActionEnabled(action, current)) return false;
    if (action !== "rename" || ids === undefined) return true;
    const entry = ids.length === 1 ? getEntryIndex(currentDraft.current.getEntries()).byId.get(ids[0]) : undefined;
    return !!entry && isExplorerRenameEnabled(current.features, entry.kind);
  }
  function canShowModal(type: ExplorerDialogState["type"], current: typeof options, refreshAvailable: boolean) {
    if (type === "refresh") return refreshAvailable;
    return type === "help" || (type === "discard" ? !current.readOnly : isActionEnabled(type, current));
  }
  const [storedModal, updateModal] = useState<ExplorerDialogState | null>(null),
    [name, setName] = useState(""),
    [destination, setDestination] = useState("root"),
    [modalError, setModalError] = useState("");
  const modalRef = useRef<ExplorerDialogState | null>(null);
  const [modalRevision, setModalRevision] = useState(0);
  const setModal = useCallback((next: ExplorerDialogState | null) => {
    if (!next && modalRef.current) cancelEditRequest(windowId);
    modalRef.current = next;
    updateModal(next);
  }, [cancelEditRequest, windowId, updateModal]);
  const modal = storedModal && canShowModal(storedModal.type, options, canRefresh) &&
    (storedModal.type === "help" || storedModal.type === "discard" ||
      modalRevision === editRevision) ? storedModal : null;
  const [detailId, setDetailId] = useState<string | null>(null),
    [previewId, updatePreviewId] = useState<string | null>(null);
  const setPreviewId = useCallback((id: SetStateAction<string | null>) => {
    previewRequestRevision.current++;
    updatePreviewId(id);
  }, []);
  const clipboard = storedClipboard && features[storedClipboard.action] ? storedClipboard : null;
  const currentClipboard = useRef(storedClipboard);
  useLayoutEffect(() => { currentClipboard.current = storedClipboard; }, [storedClipboard]);
  const pendingPickers = useRef<Partial<Record<"file" | "folder", {
    parent: string;
    controller: AbortController;
    unregister: () => void;
  }>>>({});
  const cancelFilePicker = useCallback((source: "file" | "folder") => {
    const picker = pendingPickers.current[source];
    picker?.controller.abort();
    picker?.unregister();
  }, []);
  useLayoutEffect(() => () => {
    cancelFilePicker("file");
    cancelFilePicker("folder");
  }, [cancelFilePicker]);
  useEffect(() => {
    if (!features.uploadFiles) cancelFilePicker("file");
    if (!features.uploadFolders) cancelFilePicker("folder");
  }, [features.uploadFiles, features.uploadFolders, cancelFilePicker]);
  useEffect(() => () => { pendingTransfer.current?.controller.abort(); }, []);
  useEffect(() => {
    const pending = pendingTransfer.current;
    if (pending && ((pending.hasDirectories && !features.uploadFolders) ||
      (pending.hasRootFiles && !features.uploadFiles))) pending.controller.abort();
  }, [features.uploadFiles, features.uploadFolders]);
  const [renameSession, setRenameSession] = useState<RenameSession | null>(null);
  const renameSessionRef = useRef<RenameSession | null>(null);
  const cancelRename = useCallback((id?: string, source?: RenameSession["source"]) => {
    if (!renameSessionRef.current || (id && renameSessionRef.current.id !== id) ||
      (source && renameSessionRef.current.source !== source)) return;
    renameSessionRef.current = null;
    setRenameSession(null);
    cancelEditRequest(windowId);
  }, [cancelEditRequest, windowId]);
  const pendingRename = useRef<RenameSession | null>(null);
  const renameTarget = renameSession ? entryIndex.byId.get(renameSession.id) : undefined;
  const renameEnabled = !!renameTarget && isExplorerRenameEnabled(features, renameTarget.kind);
  // A revoked editor must not reappear when the host enables its kind again.
  if (renameSession && !renameEnabled) setRenameSession(null);
  useLayoutEffect(() => {
    const session = renameSessionRef.current;
    if (!session) return;
    const target = entryIndex.byId.get(session.id);
    if (!target || !isExplorerRenameEnabled(features, target.kind)) cancelRename(session.id);
  }, [entryIndex, features, cancelRename]);
  const [dragOver, setDragOver] = useState<string | null>(null),
    [externalDrag, setExternalDrag] = useState(false);
  // Hosts usually pass a new options object on every render; the list changes only with its contents.
  const hostDropKey = JSON.stringify(typeof externalDrop?.onDrop === "function" ? resolveExplorerExternalDropTypes(externalDrop) : []);
  const hostDropTypes = useMemo<readonly string[]>(() => JSON.parse(hostDropKey), [hostDropKey]);
  const removeDragPreview = useRef<(() => void) | null>(null);
  useEffect(() => () => { removeDragPreview.current?.(); }, []);
  useEffect(() => { if (readOnly || (!features.copy && !features.move)) { removeDragPreview.current?.(); removeDragPreview.current = null; } }, [readOnly, features.copy, features.move]);
  const [previousEditRevision, setPreviousEditRevision] = useState(editRevision);
  const endedEdit = previousEditRevision !== editRevision;
  if (endedEdit) setPreviousEditRevision(editRevision);
  // Cancel edit state before children render under a changed access policy.
  if (readOnly || endedEdit) {
    if (renameSession) setRenameSession(null);
    if (storedModal && storedModal.type !== "help" && (endedEdit || storedModal.type !== "refresh")) updateModal(null);
    if (dragOver !== null) setDragOver(null);
    if (externalDrag) setExternalDrag(false);
  }
  const transientRevision = useRef(editRevision);
  useLayoutEffect(() => {
    const ended = transientRevision.current !== editRevision;
    transientRevision.current = editRevision;
    if (!readOnly && !ended) return;
    renameSessionRef.current = null;
    modalRef.current = null;
    currentClipboard.current = null;
    pendingTransfer.current?.controller.abort();
    cancelFilePicker("file");
    cancelFilePicker("folder");
  }, [readOnly, editRevision, cancelFilePicker]);
  const fileInput = useRef<HTMLInputElement>(null),
    folderInput = useRef<HTMLInputElement>(null),
    searchInput = useRef<HTMLInputElement>(null),
    addressInput = useRef<HTMLInputElement>(null),
    nameInput = useRef<HTMLInputElement>(null),
    workspaceRef = useRef<HTMLDivElement>(null);
  const focusEntryRef = useRef<((id: string) => void) | null>(null);
  useEffect(() => {
    const file = fileInput.current, folder = folderInput.current;
    const cancelFile = () => cancelFilePicker("file");
    const cancelFolder = () => cancelFilePicker("folder");
    file?.addEventListener?.("cancel", cancelFile);
    folder?.addEventListener?.("cancel", cancelFolder);
    return () => {
      file?.removeEventListener?.("cancel", cancelFile);
      folder?.removeEventListener?.("cancel", cancelFolder);
    };
  }, [features.uploadFiles, features.uploadFolders, cancelFilePicker]);
  const [notification, setNotification] = useState<ExplorerNotification | null>(() => windowId === "main" && initialStart.error ? {
    kind: "error",
    message: "初期フォルダ・ファイルの指定を確認してください",
    description: initialStart.error,
  } : null);
  function notify(
    kind: "success" | "error" | "info",
    message: string,
    options?: Pick<ExplorerNotification, "description" | "details" | "hint" | "persistent">,
  ) {
    const next = { kind, message, description: options?.description,
      details: options?.details, hint: options?.hint,
      ...(options?.persistent ? { persistent: true } : {}) };
    setNotification(next);
    return next;
  }
  function showImportProgress(notice: ExplorerNotification, cancel: () => boolean, cancelled = "取り込みを中止しました") {
    const progressNotice: ExplorerNotification = { ...notice, cancelImport: () => {
      if (mounted.current && cancel()) notify("info", cancelled);
    } };
    setNotification(progressNotice);
    return () => {
      if (mounted.current) setNotification(current => current === progressNotice ? null : current);
    };
  }
  /** Preserve the gesture's targets across authorization; never replay a stale view. */
  function runEdit(intent: ExplorerEditIntent, operation: () => boolean, onError?: (error: unknown) => void): boolean | Promise<boolean> {
    const draft = currentDraft.current;
    if (!mounted.current || draft.isBusy() || currentOptions.current.readOnly) return false;
    if (intent.action !== "upload" && intent.action !== "save" && !canAct(intent.action, currentOptions.current, intent.ids)) return false;
    const origin = workspace.tabs.forWindow(windowId);
    const tabId = origin.activeTabId;
    const requestedLocation = origin.activeTab.requestedLocation;
    const originalIndex = getEntryIndex(draft.getEntries());
    const targetKinds = new Map(intent.ids?.map(id => [id, originalIndex.byId.get(id)?.kind]));
    const result = draft.requestEdit({ ...intent, windowId });
    const requestId = draft.getEditState().requestId;
    const finish = (allowed: boolean) => {
      if (!mounted.current || !draft.canMutate() || currentOptions.current.readOnly || ownerDocument?.defaultView?.closed) return false;
      const session = draft.getEditState();
      if (!allowed) {
        if (session.error && (typeof result === "boolean" || session.errorRequestId === requestId)) {
          if (onError) onError(new Error(session.error));
          else notify("error", session.error);
        }
        return false;
      }
      const currentTab = workspace.tabs.forWindow(windowId);
      // Uploads keep their captured destination while the user browses. Other
      // edits still belong to the initiating tab and visible selection.
      const viewChanged = currentTab.activeTabId !== tabId || currentTab.activeTab.requestedLocation !== requestedLocation;
      if (session.mode !== "edit" || session.requestId !== requestId ||
        (intent.action !== "upload" && viewChanged) ||
        currentDraft.current.isBusy() || (intent.action !== "upload" && intent.action !== "save" && !canAct(intent.action, currentOptions.current, intent.ids))) return false;
      try {
        const latest = getEntryIndex(draft.getEntries());
        if (intent.ids?.some(id => !latest.byId.has(id) || latest.byId.get(id)?.kind !== targetKinds.get(id)))
          throw new Error("対象の項目が更新されています。一覧から選び直してください");
        if (intent.parent && intent.parent !== "root" && latest.byId.get(intent.parent)?.kind !== "folder")
          throw new Error("追加先・移動先のフォルダが見つかりません。一覧から選び直してください");
        return operation();
      } catch (error) {
        if (onError) onError(error);
        else notify("error", error instanceof Error ? error.message : "操作できませんでした");
        return false;
      }
    };
    return typeof result === "boolean" ? finish(result) : result.then(finish);
  }
  useEffect(() => {
    if (!notification || notification.persistent || notification.kind === "progress") return;
    const timeout = setTimeout(() => setNotification(null), 5000);
    return () => clearTimeout(timeout);
  }, [notification]);
  const download = useExplorerDownload({ entries, getEntries: workspace.draft.getEntries, getListingEntries: workspace.draft.getListingEntries,
    assertPermissions: checks => { currentDraft.current.assertLoadedForChecks(checks); currentDraft.current.assertEntryPermissions(checks); }, enabled: features.download, readFile, onDownloadRequest,
    manager: workspace.downloads, windowId, ownerDocument, emitEvent, setNotification });
  const instanceId = useId();
  const entryId = (id: string) => `${instanceId}-entry-${id}`;
  const [mobileOpen, setOpenMobile] = useState(false);
  const resolveLocation = useCallback((requested: ExplorerLocation): ExplorerLocation => {
    requested = resolveImportLocation(requested);
    return requested === "root" ||
      (requested === FAVORITES && features.favorites) ||
      (requested === RECENT && features.recent) ||
      navigationIndex.byId.get(requested as string)?.kind === "folder"
      ? requested
      : "root";
  }, [navigationIndex, resolveImportLocation, features.favorites, features.recent]);
  const locationTitle = useCallback((value: ExplorerLocation): string => {
    return value === "root"
      ? rootLabel
      : value === FAVORITES
        ? "お気に入り"
        : value === RECENT
          ? "最近更新したファイル"
          : (navigationIndex.byId.get(value as string)?.name ?? "フォルダ");
  }, [navigationIndex, rootLabel]);
  const location = resolveLocation(requestedLocation);
  const folder = navigationIndex.byId.get(location as string),
    special = location === FAVORITES || location === RECENT,
    currentParent = typeof location === "string" ? location : "root";
  const provisionalLocation = importHierarchy.folderPaths.has(currentParent);
  const wantedFolderIds = [...expanded, ...(!special && !provisionalLocation ? [currentParent] : [])]
    .filter(id => id === "root" || entryIndex.byId.get(id)?.kind === "folder");
  const { loadFolder, reloadLinkedFolder, getFolderLoadState, folderLoadRevision } = useExplorerFolderView(workspace.draft, wantedFolderIds, ownerDocument);
  const currentFolderLoad = onDemandFolders && !special && !provisionalLocation && !query ? getFolderLoadState(currentParent) : null;
  /** The linked folder being displayed, or the one that holds the displayed folder. */
  const currentLinkId = special || provisionalLocation ? undefined : getContainingLinkId(entryIndex, currentParent);
  const folderPending = currentFolderLoad?.status === "unloaded" || currentFolderLoad?.status === "loading";
  const folderError = currentFolderLoad?.status === "error" ? currentFolderLoad.error ?? "フォルダを読み込めませんでした" : null;
  const retryFolder = () => { void loadFolder(currentParent).catch(() => false); };
  async function loadFolderTree(id: string) {
    try {
      notify("info", "フォルダの配下を読み込んでいます", { persistent: true });
      const loaded = await loadFolder(id, { recursive: true });
      if (!mounted.current) return false;
      if (loaded) notify("success", "フォルダの配下を読み込みました");
      else notify("error", currentDraft.current.getFolderLoadState(id).error ?? "配下の読み込みを完了できませんでした。もう一度お試しください");
      return loaded;
    } catch (error) {
      if (mounted.current) notify("error", error instanceof Error ? error.message : "フォルダを読み込めませんでした");
      return false;
    }
  }
  /** "最新の状態に更新" for a folder of a link: the host lists it again, and the result is reported. */
  async function refreshLinkedFolder(id: string) {
    if (!mounted.current || ownerDocument?.defaultView?.closed) return false;
    const loaded = await reloadLinkedFolder(id).catch(() => false);
    if (!mounted.current) return loaded;
    if (loaded) notify("success", "最新の状態に更新しました");
    else notify("error", currentDraft.current.getFolderLoadState(id).error ?? "最新の状態に更新できませんでした。もう一度お試しください");
    return loaded;
  }
  const title = locationTitle(location);
  const tabLocations = useMemo(() => Object.fromEntries(
    tabState.tabs.map(tab => [tab.id, resolveLocation(tab.requestedLocation)] as const),
  ), [tabState.tabs, resolveLocation]);
  const tabs = useMemo(() => (features.tabs ? tabState.tabs : [tabState.activeTab]).map((tab) => ({
    id: tab.id,
    title: features.search && tab.query
      ? "検索結果"
      : locationTitle(resolveLocation(tab.requestedLocation)),
  })), [features.tabs, features.search, tabState.tabs, tabState.activeTab, locationTitle, resolveLocation]);
  function clearTransientState() {
    previewRequestRevision.current++;
    hostNavigation.cancelReveal();
    composingSearch.current = false;
    setSearchComposingState(false);
    // Clear local state before notifying the host about cancelled edit requests.
    // A notification handler may immediately navigate or open another preview.
    modalRef.current = null;
    updateModal(null);
    setPreviewId(null);
    setDetailId(null);
    endDrag();
    setOpenMobile(false);
    cancelRename();
    cancelBrowsingEditRequest();
  }
  function addTab() {
    if (!features.tabs) return;
    clearTransientState();
    const location = resolveLocation(defaultStart.location);
    return tabState.addTab({
      location,
      expanded: ["root", ...getEntryPath(entries, location as string).map(entry => entry.id)],
    });
  }
  function selectTab(id: string) {
    if (!features.tabs) return;
    if (id === tabState.activeTabId) return;
    clearTransientState();
    tabState.selectTab(id);
  }
  function closeTab(id: string) {
    if (!features.tabs) return;
    if (id === tabState.activeTabId && tabState.tabs.length > 1)
      clearTransientState();
    tabState.closeTab(id);
  }
  function canDetachTab(id: string): boolean {
    const windowTabs = workspace.tabs.forWindow(windowId).tabs;
    const tab = windowTabs.find(tab => tab.id === id);
    // A provisional folder belongs to this pane until it becomes a real entry.
    return features.tabs && features.detachTabs && windowTabs.length > 1 && !!tab &&
      ![tab.requestedLocation, ...tab.history].some(location => typeof location === "string" &&
        (importHierarchy.folderPaths.has(location) || knownImportFolders.has(location)));
  }
  function detachTab(id: string, position?: WindowPosition): boolean {
    const windowTabIds = workspace.tabs.getWindowTabIds(windowId);
    if (!canDetachTab(id) || windowTabIds.length <= 1 || !windowTabIds.includes(id)) return false;
    if (workspace.detachTab(id, ownerDocument, position, windowId, () => {
      if (mounted.current) notify("error", "別ウィンドウを表示できなかったため、タブを復元しました", {
        description: "ブラウザが新しいウィンドウを閉じたか、表示を完了できませんでした",
      });
    })) {
      clearTransientState();
      return true;
    }
    notify("error", "別ウィンドウを開けませんでした", {
      description: "ポップアップを許可し、タブの右クリックから「別ウィンドウで開く」を選んでください",
    });
    return false;
  }
  function reattachWindow() {
    if (windowId !== "main") workspace.reattachWindow(windowId);
  }
  const displayedSort =
    location === RECENT ? { key: "updatedAt" as const, asc: false } : sort;
  const crumbs = useMemo(() => getEntryPath(navigationEntries, currentParent), [navigationEntries, currentParent]);
  const addressPath = formatExplorerPath(navigationEntries, currentParent);
  function navigatePath(value: string) {
    if (!features.pathInput) return;
    navigate(resolveExplorerPath(navigationEntries, value, currentParent, rootLabel));
  }
  const details = features.details ? entryIndex.byId.get(detailId ?? "") : undefined;
  let preview = features.preview ? entryIndex.byId.get(previewId ?? "") : undefined;
  // Check the render's policy, not a ref updated after render. Revocation must
  // unmount readers/custom content before their pending results can be shown.
  if (preview) {
    try { assertExplorerEntryPermissions(entries, [{ id: preview.id, operation: "preview" }], permissionResolver); }
    catch { preview = undefined; }
  }
  useLayoutEffect(() => {
    // Do not automatically reopen a revoked preview when permission is restored.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (previewId !== null && !preview) updatePreviewId(null);
  }, [previewId, preview]);
  // The listing's own files: what linked folders show is neither counted nor saved.
  const { totalSize, fileCount } = getEntryIndex(listingEntries);
  const locationInfo = useMemo<ExplorerLocationInfo>(() => typeof location === "string"
    ? { kind: "folder", id: location, name: title, path: addressPath }
    : { kind: location === FAVORITES ? "favorites" : "recent", id: null, name: title, path: null },
  [location, title, addressPath]);
  const { resultIds, resultHits, searchPending, searchError, externalSearch,
    searchHasMore, searchLoadingMore, searchLoadMoreError, loadMoreSearchResults } = useExplorerSearch({
    enabled: features.search && !provisionalLocation, query, entries, location: locationInfo,
    searchDataRevision: workspace.draft.searchDataRevision, getSearchDataRevision: workspace.draft.getSearchDataRevision,
    getEntries: workspace.draft.getEntries, hydrateSearchEntries: workspace.draft.hydrateSearchEntries,
    externalPaused: saving || refreshing,
    conditions: committedSearchConditions, params: searchTrigger === "input" && !searchComposing && !restoringSearch ? searchParams.params : committedSearchParams,
    paramsError: searchTrigger === "input" && !searchComposing && !restoringSearch ? searchParams.error : committedSearchParamsError,
    tabId: tabState.activeTabId, windowId, onSearchRequest, trigger: searchTrigger,
    pageSize: searchOptions?.pageSize, debounceMs: searchOptions?.debounceMs, revision: searchRevision, ownerDocument,
  });
  const { visible, visiblePositions, selected, selectedSet, selectedEntries } = useExplorerListing({
    entries, location, query, conditions: committedSearchConditions, sort, selectedIds, selectionMode: selectionOptions.mode, selectionKind: selectionOptions.kind,
    searchResultIds: resultIds,
  });
  // Observe only the main pane; detached panes have their own window-tagged events.
  // Cache serialized metadata so parent callback identity changes cannot create loops.
  const observeSelection = windowId === "main" && Boolean(onSelectionChange);
  const selectionSnapshot = useMemo(() => {
    if (!observeSelection) return null;
    const items = describeEntries(entries, selected.map(id => entryIndex.byId.get(id)!));
    return { items, key: JSON.stringify(items),
      files: items.map(item => item.source?.kind === "local" ? item.source.file : null) };
  }, [observeSelection, entries, entryIndex, selected]);
  const reportedSelection = useRef<{ key: string; files: readonly (File | null)[] } | null>(null);
  useEffect(() => {
    if (!selectionSnapshot || !onSelectionChange) { reportedSelection.current = null; return; }
    const { key, files, items } = selectionSnapshot;
    const previous = reportedSelection.current;
    if (previous?.key === key && files.every((file, index) => file === previous.files[index])) return;
    reportedSelection.current = { key, files };
    notifyHost(onSelectionChange, items);
  }, [selectionSnapshot, onSelectionChange]);
  const renamingEntryId = renameEnabled && !readOnly && !saving && !refreshing &&
    renameSession?.revision === editRevision &&
    renameSession?.tabId === tabState.activeTabId &&
    (renameSession.source === "tree" ? entryIndex.byId.get(renameSession.id)?.kind === "folder" : visiblePositions.has(renameSession.id))
    ? renameSession.id
    : null;

  // Observe committed UI state, never React updater functions (which can replay).
  // Keep the baseline even without a handler so attaching one does not replay history.
  const { key: displayedSortKey, asc: displayedSortAsc } = displayedSort;
  const viewInfo = useMemo(() => ({ mode: view, compact, query, sort: { key: displayedSortKey, asc: displayedSortAsc } }),
    [view, compact, query, displayedSortKey, displayedSortAsc]);
  const activeTabId = tabState.activeTabId;
  const observedDetailId = details?.id ?? null;
  // Serialization scales with the selection/tab count. Reuse signatures while
  // unrelated UI state (for example a rename keystroke) changes.
  const observedKeys = useMemo(() => ({
    navigate: JSON.stringify(locationInfo),
    selection: JSON.stringify(selected),
    tabs: JSON.stringify({ tabs, activeTabId }),
    view: JSON.stringify(viewInfo),
    details: JSON.stringify(observedDetailId),
  }), [locationInfo, selected, tabs, activeTabId, viewInfo, observedDetailId]);
  const observedState = useRef<Record<string, string> | null>(null);
  useEffect(() => {
    const keys = observedKeys;
    const previous = observedState.current;
    observedState.current = keys;
    if (!previous || !onEvent) return;
    const events: ExplorerViewEvent[] = [];
    if (previous.navigate !== keys.navigate && !provisionalLocation)
      events.push({ type: "navigate", location: { ...locationInfo } });
    if (previous.selection !== keys.selection)
      events.push({ type: "selection", ids: [...selected], entries: selectedEntries.map(entry => describeEntry(entries, entry)) });
    if (previous.tabs !== keys.tabs)
      events.push({ type: "tabs", activeTabId: tabState.activeTabId, tabs: tabs.map(tab => ({ ...tab })) });
    if (previous.view !== keys.view)
      events.push({ type: "view", ...viewInfo, sort: { ...viewInfo.sort } });
    if (previous.details !== keys.details)
      events.push({ type: "details", entry: details ? describeEntry(entries, details) : null });
    for (const event of events) emitEvent(event);
  });

  function startRename(ids = selected, source: RenameSession["source"] = "list") {
    if (busy || !canAct("rename", currentOptions.current, ids)) return;
    const entry = source === "tree" ? entryIndex.byId.get(ids[0]) : visible.find((item) => item.id === ids[0]);
    if (!entry || (source === "tree" && entry.kind !== "folder")) return;
    try { currentDraft.current.assertEntryPermissions(checksForExplorerEntries([entry.id], "rename")); }
    catch (error) {
      notify("error", error instanceof Error ? error.message : "名前を変更できませんでした");
      return false;
    }
    clearTransientState();
    if (source === "list") setSelected([entry.id]);
    const dot = entry.kind === "file" ? entry.name.lastIndexOf(".") : -1;
    const extension = dot > 0 && dot < entry.name.length - 1 ? entry.name.slice(dot) : "";
    const session = {
      id: entry.id,
      source,
      revision: currentDraft.current.getEditRevision(),
      tabId: tabState.activeTabId,
      value: extension ? entry.name.slice(0, -extension.length) : entry.name,
      extension,
      error: "",
    };
    renameSessionRef.current = session;
    setRenameSession(session);
    return true;
  }
  function setRenameValue(value: string) {
    const session = renameSessionRef.current;
    if (!session || session.id !== renamingEntryId || pendingRename.current === session) return;
    const next = { ...session, value, error: "" };
    renameSessionRef.current = next;
    setRenameSession(next);
  }
  function commitRename(id?: string): boolean | Promise<boolean> {
    const session = renameSessionRef.current;
    if (!session || (id && session.id !== id) || pendingRename.current === session) return false;
    if (!canAct("rename", currentOptions.current, [session.id]) || session.id !== renamingEntryId ||
      session.revision !== currentDraft.current.getEditRevision()) {
      cancelRename(session.id);
      return false;
    }
    const fail = (error: unknown) => {
      if (renameSessionRef.current !== session) return;
      const next = { ...session, error: error instanceof Error ? error.message : "名前を変更できませんでした" };
      renameSessionRef.current = next;
      setRenameSession(next);
    };
    try {
      const entry = getEntryIndex(currentDraft.current.getEntries()).byId.get(session.id);
      if (!entry) {
        cancelRename(session.id);
        return false;
      }
      if (!session.value.trim()) throw new Error("名前を入力してください");
      const nextName = normalizeEntryName(session.value + session.extension);
      const dot = nextName.lastIndexOf(".");
      if (entry.kind === "file" && !session.extension && dot > 0 && dot < nextName.length - 1)
        throw new Error("拡張子のないファイルに拡張子を追加することはできません");
      const command = { action: "rename" as const, ids: [entry.id], name: nextName };
      const target = classifyExplorerLinkedAction(currentDraft.current.getEntries(), command);
      if (target.kind === "linked") {
        // A refusal stays in the editor; once the host has been asked, its answer is shown as a notice.
        const started = runLinked(target);
        cancelRename(session.id);
        return started ?? true;
      }
      const commit = currentDraft.current.prepareAction(command);
      if (!commit) {
        cancelRename(session.id);
        return true;
      }
      pendingRename.current = session;
      const result = runEdit({ action: "rename", ids: [entry.id] }, () => {
        if (renameSessionRef.current !== session || session.revision !== currentDraft.current.getEditRevision()) return false;
        if (commit()) notify("success", "名前を変更しました", { description: "保存すると変更が確定します" });
        cancelRename(session.id);
        return true;
      }, fail);
      const finish = (success: boolean) => {
        if (pendingRename.current === session) pendingRename.current = null;
        return success;
      };
      return typeof result === "boolean" ? finish(result) : result.then(finish);
    } catch (error) {
      pendingRename.current = null;
      fail(error);
      return false;
    }
  }

  function changeView(mode: ExplorerViewMode) {
    if (allowedViewModes.includes(mode)) {
      cancelBrowsingEditRequest();
      cancelRename();
      setView(mode);
    }
  }
  function changeCompact(value: SetStateAction<boolean>) {
    if (allowedViewModes.length > 1) setCompact(value);
  }
  const canDrag = features.copy || features.move;
  const canPaste = !busy && !special && !provisionalLocation && !!clipboard && features[clipboard.action];
  function cancelBrowsingEditRequest() {
    // Import authorization targets the captured destination, not the folder
    // being viewed. Browsing must not cancel a background import.
    if (!pendingTransfer.current && !uploadImport.isPending()) cancelEditRequest(windowId);
  }
  function prepareBrowsingNavigation() {
    previewRequestRevision.current++;
    cancelBrowsingEditRequest();
    cancelRename();
    hostNavigation.cancelReveal();
    composingSearch.current = false;
    setSearchComposingState(false);
  }
  function navigate(id: ExplorerLocation, record = true) {
    if ((id === FAVORITES && !features.favorites) || (id === RECENT && !features.recent)) return;
    id = resolveLocation(id);
    prepareBrowsingNavigation();
    const expandedIds = typeof id === "string" && id !== "root"
      ? getEntryPath(navigationEntries, id).map(entry => entry.id) : [];
    tabState.patchTabState(previous => explorerLocationPatch(previous, id, expandedIds, [], record));
    setOpenMobile(false);
  }
  function openPendingImportFolder(id: string) {
    if (importHierarchy.folderPaths.has(id)) navigate(id);
  }
  function travel(direction: number) {
    const index = historyIndex + direction;
    if (index < 0 || index >= history.length) return;
    const id = resolveLocation(history[index]);
    if ((id === FAVORITES && !features.favorites) || (id === RECENT && !features.recent)) return;
    prepareBrowsingNavigation();
    const expandedIds = typeof id === "string" && id !== "root" ? getEntryPath(navigationEntries, id).map(entry => entry.id) : [];
    tabState.patchTabState(previous => explorerHistoryPatch(previous, index, id, expandedIds, searchParamsSource));
    setOpenMobile(false);
  }

  function showModal(type: ExplorerDialogState["type"], ids = selected) {
    const creating = type === "create" || type === "createFile";
    if (currentDraft.current.isBusy() || !canShowModal(type, currentOptions.current, currentDraft.current.canRefresh) || (creating && (special || provisionalLocation))) return;
    const capturedIds = creating ? [] : [...ids];
    let suggested = currentParent;
    if (creating || type === "delete" || type === "move" || type === "copy") {
      // What a linked folder shows is changed by the host or not at all, so a refusal is reported
      // before a name or a destination is asked for.
      try {
        const draft = currentDraft.current, shown = draft.getEntries();
        const here = getExplorerLinkedDestination(shown, currentParent);
        const linkId = creating ? here : getExplorerLinkedSelection(shown, capturedIds);
        if (linkId) draft.assertEntryPermissions(creating
          ? [{ id: currentParent, operation: type === "create" ? "createFolder" : "createFile" }]
          : checksForExplorerEntries(capturedIds, type));
        // Entries stay on their side: inside their link, or in the listing.
        if (!creating && here !== linkId) suggested = linkId ?? "root";
      } catch (error) {
        notify("error", error instanceof Error ? error.message : "操作できませんでした");
        return false;
      }
    }
    cancelRename();
    setModalRevision(currentDraft.current.getEditRevision());
    setModal({ type, ids: capturedIds });
    setModalError("");
    setName(type === "createFile" ? "新しいファイル.txt" : "");
    setDestination(suggested);
    return true;
  }
  function act(
    action: ExplorerAction["action"],
    ids: string[] = selected,
    extra: Pick<ExplorerAction, "name" | "parent" | "attributes"> = {},
    message = "変更しました",
  ) {
    if (currentDraft.current.isBusy() || !canAct(action, currentOptions.current, ids)) return false;
    try {
      const command = { action, ids: [...ids], ...extra };
      const target = classifyExplorerLinkedAction(currentDraft.current.getEntries(), command);
      if (target.kind === "linked") return runLinked(target) ?? false;
      const commit = currentDraft.current.prepareAction(command);
      if (!commit) return false;
      return runEdit({ action, ids: command.ids, parent: command.parent }, () => {
        if (!commit()) return false;
        notify("success", message);
        if (action === "move" || action === "delete") setSelected([]);
        if (action === "move") setClipboard(null);
        return true;
      });
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "操作できませんでした");
      return false;
    }
  }
  function submitModal(): boolean | Promise<boolean> {
    if (!modal || currentDraft.current.isBusy() || modal.type === "help" || !canShowModal(modal.type, currentOptions.current, currentDraft.current.canRefresh) || modalRef.current !== modal) return false;
    const submitted = modal;
    const fail = (error: unknown) => {
      if (modalRef.current === submitted)
        setModalError(error instanceof Error ? error.message : "操作できませんでした");
    };
    try {
      if (modal.type === "discard") {
        if (!discardChanges()) return false;
        setModal(null);
        return true;
      }
      if (modal.type === "refresh") {
        if (modalRevision !== currentDraft.current.getEditRevision()) return false;
        setModal(null);
        return performRefresh();
      }
      if (modalRevision !== currentDraft.current.getEditRevision()) return false;
      const command = {
        action: modal.type,
        ids: modal.ids ? [...modal.ids] : [],
        name,
        parent: modal.type === "create" || modal.type === "createFile" ? currentParent : destination,
      };
      const target = classifyExplorerLinkedAction(currentDraft.current.getEntries(), command);
      if (target.kind === "linked") {
        // A refusal stays in the dialog; once the host has been asked, the footer shows the progress.
        const started = runLinked(target);
        setModal(null);
        return started ?? false;
      }
      const commit = currentDraft.current.prepareAction(command);
      if (!commit) {
        setModal(null);
        return false;
      }
      setModalError("");
      return runEdit({ action: command.action, ids: command.ids, parent: command.parent }, () => {
        if (modalRef.current !== submitted || modalRevision !== currentDraft.current.getEditRevision()) return false;
        const unlinking = command.action === "delete" && isUnlink(command.ids);
        const changed = commit();
        if (changed) {
          const labels = { create: "フォルダを追加しました", createFile: "ファイルを作成しました",
            move: "移動しました", copy: "コピーしました", delete: unlinking ? "リンクを解除しました" : "削除しました" };
          notify("success", labels[command.action], { description: "保存すると変更が確定します" });
          if (command.action === "move" || command.action === "delete") setSelected([]);
          if (command.action === "move") setClipboard(null);
        }
        setModal(null);
        return changed;
      }, fail);
    } catch (error) {
      fail(error);
      return false;
    }
  }

  /**
   * A command on what a link shows: the host carries it out at once, with progress in the footer.
   * A refusal is thrown to whoever gave the command, and null means there is nothing to do.
   */
  function runLinked(target: ExplorerLinkedCommand, execution?: ExplorerLinkedExecution): Promise<boolean> | null {
    const started = linkedOperations.start(target, execution);
    return started && started.then(done => {
      if (!done || !mounted.current || (target.operation !== "move" && target.operation !== "delete")) return done;
      // The entries have left their folder; the view may show another one by now.
      const gone = new Set(target.entryIds);
      setSelected(ids => ids.some(id => gone.has(id)) ? ids.filter(id => !gone.has(id)) : ids);
      if (target.operation === "move" && workspace.getClipboard()?.ids.some(id => gone.has(id))) setClipboard(null);
      return done;
    });
  }
  /** Removing links only: the entries leave the listing, and what they lead to is untouched. */
  function isUnlink(ids: readonly string[]) {
    const byId = getEntryIndex(currentDraft.current.getEntries()).byId;
    return ids.length > 0 && ids.every(id => byId.get(id)?.linked);
  }
  function discardChanges(): boolean {
    const draft = currentDraft.current;
    if (!mounted.current || ownerDocument?.defaultView?.closed || currentOptions.current.readOnly || draft.isBusy()) return false;
    try {
      draft.discard();
      clearTransientState();
      setSelected([]);
      setAnchor(null);
      setClipboard(null);
      notify("info", "未保存の変更を破棄しました");
      return true;
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "変更を破棄できませんでした");
      return false;
    }
  }
  async function saveChanges(): Promise<boolean> {
    if (!mounted.current || ownerDocument?.defaultView?.closed || currentOptions.current.readOnly || currentDraft.current.isImporting()) return false;
    const notificationRevision = workspace.notifications.getRevision();
    setNotification(null);
    const completion = save(windowId);
    const request = currentDraft.current.getEditState();
    const saved = await completion;
    if (!mounted.current) return saved;
    if (saved) {
      // A host can report its own progress/results while saving. Do not repeat
      // that result with a second generic completion notice.
      if (workspace.notifications.getRevision() === notificationRevision) notify("success", "保存しました");
    }
    else {
      const failure = currentDraft.current.getEditState();
      if (failure.error && failure.errorRequestId === (request.requestId ?? request.errorRequestId))
        notify("error", failure.error);
    }
    return saved;
  }
  async function refreshEntries(): Promise<boolean> {
    const draft = currentDraft.current;
    if (!mounted.current || ownerDocument?.defaultView?.closed || !draft.canRefresh || draft.isBusy()) return false;
    if (draft.getDirty()) {
      // The user confirms in this pane; no data is discarded until refresh succeeds.
      showModal("refresh", []);
      return false;
    }
    return performRefresh();
  }
  async function performRefresh(): Promise<boolean> {
    setNotification(null);
    const refreshed = await currentDraft.current.refresh();
    if (mounted.current && refreshed) notify("success", "最新の一覧を読み込みました");
    return refreshed;
  }
  function endEditing() {
    try {
      currentDraft.current.endEdit();
      clearTransientState();
      setClipboard(null);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "編集を終了できませんでした");
    }
  }
  function cancelEditPermission() {
    cancelEditRequest();
  }
  function copyToClipboard(action: "move" | "copy", ids = selected, transfer?: DataTransfer) {
    if (!mounted.current || !canAct(action, currentOptions.current) || !ids.length || currentDraft.current.isBusy()) return;
    ids = [...ids];
    if (ids.some(id => !getEntryIndex(currentDraft.current.getEntries()).byId.has(id))) return false;
    try { currentDraft.current.assertEntryPermissions(checksForExplorerEntries(ids, action)); }
    catch (error) {
      notify("error", error instanceof Error ? error.message : "クリップボードに追加できませんでした");
      return false;
    }
    {
      const nextClipboard = { action, ids: [...ids] };
      currentClipboard.current = nextClipboard;
      setClipboard(nextClipboard);
      emitEvent({ type: "clipboard", action, ids: [...ids] });
      const notice = notify(
        "info",
        `${ids.length}項目を${action === "move" ? "切り取り" : "コピー"}ました`,
        { description: "移動先のフォルダで貼り付けできます" },
      );
      // Replace old OS files so a later native paste uses this internal copy.
      // These are virtual paths, not local filesystem URLs or file contents.
      const latestEntries = currentDraft.current.getEntries();
      const latestIndex = getEntryIndex(latestEntries);
      const text = ids.flatMap(id => {
        const entry = latestIndex.byId.get(id);
        return entry ? [describeEntry(latestEntries, entry).path] : [];
      }).join("\n");
      function showClipboardFallback() {
        if (!mounted.current || currentOptions.current.readOnly || currentClipboard.current !== nextClipboard) return;
        setNotification(current => current === notice ? {
          ...current,
          description: "OSのクリップボードを更新できませんでした。移動先で画面内の「貼り付け」を使ってください",
        } : current);
      }
      try {
        if (transfer) {
          transfer.clearData();
          transfer.setData("text/plain", text);
        } else {
          const systemClipboard = ownerDocument?.defaultView?.navigator.clipboard;
          if (systemClipboard?.writeText) {
            void systemClipboard.writeText(text).catch(showClipboardFallback);
          } else showClipboardFallback();
        }
      } catch {
        showClipboardFallback();
      }
      return true;
    }
  }
  function paste(parentId?: string) {
    const copied = workspace.getClipboard();
    const currentLocation = parentId ?? resolveLocation(workspace.tabs.forWindow(windowId).activeTab.requestedLocation);
    if (!copied || typeof currentLocation !== "string" || currentDraft.current.saving || currentDraft.current.refreshing ||
      (currentLocation !== "root" && getEntryIndex(currentDraft.current.getEntries()).byId.get(currentLocation)?.kind !== "folder") ||
      currentDraft.current.getEditState().mode === "requesting" || !canAct(copied.action, currentOptions.current)) return false;
    return act(
      copied.action,
      [...copied.ids],
      { parent: currentLocation },
      copied.action === "move" ? "移動しました" : "コピーしました",
    );
  }
  function openEntry(entry: Entry, activate = true) {
    if (!mounted.current || ownerDocument?.defaultView?.closed) return;
    cancelRename();
    const currentEntries = currentDraft.current.getEntries();
    const currentEntry = getEntryIndex(currentEntries).byId.get(entry.id);
    if (!currentEntry) return;
    if (currentEntry.kind === "folder") {
      navigate(currentEntry.id);
      return;
    }
    if (activate && fileActivationHandler.current) {
      if (currentDraft.current.isBusy() || currentOptions.current.selection.mode === "none" ||
        !matchesExplorerSelectionKind(currentEntry, currentOptions.current.selection.kind)) return;
      fileActivationHandler.current(currentEntry.id);
      return;
    }
    if (!currentOptions.current.features.preview) return;
    const revision = ++previewRequestRevision.current;
    try { currentDraft.current.assertEntryPermissions([{ id: currentEntry.id, operation: "preview" }]); }
    catch (error) {
      notify("error", error instanceof Error ? error.message : "プレビューを開けませんでした");
      return;
    }
    if (!mounted.current || ownerDocument?.defaultView?.closed || revision !== previewRequestRevision.current) return;
    const handler = previewHandler.current;
    const eventRequest = createPreviewRequest(currentDraft.current.getEntries(), currentEntry.id);
    if (!eventRequest) return;
    const requestedView = workspace.tabs.forWindow(windowId);
    const requestedTabId = requestedView.activeTabId;
    const requestedLocation = requestedView.activeTab.requestedLocation;
    previewRequestView.current = { revision, tabId: requestedTabId, location: requestedLocation };
    const isCurrent = () => {
      if (!mounted.current || ownerDocument?.defaultView?.closed ||
        revision !== previewRequestRevision.current || !currentOptions.current.features.preview) return false;
      const view = workspace.tabs.forWindow(windowId);
      return view.activeTabId === requestedTabId && view.activeTab.requestedLocation === requestedLocation;
    };
    const failed = (error: unknown) => {
      if (!isCurrent()) return;
      notify("error", error instanceof Error ? error.message : "プレビューを開けませんでした");
    };
    const openDefault = () => {
      if (!isCurrent()) return;
      try { currentDraft.current.assertEntryPermissions([{ id: currentEntry.id, operation: "preview" }]); }
      catch (error) { failed(error); return; }
      // Permissions and host callbacks can update the draft synchronously.
      // Resolve the current entry again instead of retaining its old metadata.
      if (!isCurrent()) return;
      const latest = getEntryIndex(currentDraft.current.getEntries()).byId.get(currentEntry.id);
      if (latest?.kind === "file") updatePreviewId(latest.id);
    };
    emitEvent({ type: "preview", request: eventRequest, external: Boolean(handler) });
    // Host event handlers may immediately navigate or request another preview.
    if (!isCurrent()) return;
    if (!handler) {
      openDefault();
      return;
    }
    // A host event can synchronously replace the access policy.
    try { currentDraft.current.assertEntryPermissions([{ id: currentEntry.id, operation: "preview" }]); }
    catch (error) { failed(error); return; }
    if (!isCurrent()) return;
    updatePreviewId(null);
    const request = createPreviewRequest(currentDraft.current.getEntries(), currentEntry.id);
    if (!request) return;
    try {
      // Invoke immediately so a host may call window.open in this user event.
      const result = handler(request);
      if (result === "default") openDefault();
      else if (result) void Promise.resolve(result).then(decision => {
        if (decision === "default") openDefault();
      }).catch(failed);
    } catch (error) {
      failed(error);
    }
  }
  const hostNavigation = useExplorerNavigation({ workspace, windowId, options, prepare: clearTransientState, preview: entry => openEntry(entry, false),
    onPermissionError: message => notify("error", message),
    visibleIds: visible.map(entry => entry.id) });
  useEffect(() => {
    const id = workspace.takeInitialPreview(tabState.activeTabId);
    if (!id || !features.preview) return;
    const entry = entryIndex.byId.get(id);
    // Dispatch once after the view mounts, through the same UI/host boundary as a user preview.
    // The consumed initial command may open a dialog or report denial, but cannot replay on rerender.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (entry?.kind === "file" && entry.parent === currentParent) openEntry(entry, false);
  });
  function rowKey(event: React.KeyboardEvent, entry: Entry) {
    if (event.defaultPrevented || isComposingKeyEvent(event) || event.target !== event.currentTarget) return;
    if (matchesExplorerShortcut(event, "open")) {
      event.preventDefault();
      event.stopPropagation();
      setSelected([entry.id]);
      openEntry(entry);
    } else if (
      !hasKeyModifiers(event) &&
      (event.key === "ArrowDown" || event.key === "ArrowUp")
    ) {
      event.preventDefault();
      const index = (visiblePositions.get(entry.id) ?? -1);
      const next = visible[index + (event.key === "ArrowDown" ? 1 : -1)];
      if (next) {
        setSelected([next.id]);
        setAnchor(next.id);
        if (focusEntryRef.current) focusEntryRef.current(next.id);
        else ownerDocument?.getElementById(entryId(next.id))?.focus();
      }
    }
  }
  function selectEntry(entry: Entry, event: MouseEvent) {
    if (selectionOptions.mode === "none" || !matchesExplorerSelectionKind(entry, selectionOptions.kind)) return;
    if (selectionOptions.mode === "single") {
      setSelected([entry.id]);
      setAnchor(entry.id);
      return;
    }
    if (event.shiftKey && anchor) {
      const from = (visiblePositions.get(anchor) ?? -1),
        to = (visiblePositions.get(entry.id) ?? -1);
      if (from >= 0) {
        setSelected(
          visible
            .slice(Math.min(from, to), Math.max(from, to) + 1)
            .map((item) => item.id),
        );
        return;
      }
    }
    if (event.ctrlKey || event.metaKey)
      setSelected((old) =>
        old.includes(entry.id)
          ? old.filter((id) => id !== entry.id)
          : [...old, entry.id],
      );
    else setSelected([entry.id]);
    setAnchor(entry.id);
  }
  function toggleSelect(id: string) {
    const entry = getEntryIndex(currentDraft.current.getEntries()).byId.get(id);
    if (selectionOptions.mode === "none" || !entry || !matchesExplorerSelectionKind(entry, selectionOptions.kind)) return;
    if (selectionOptions.mode === "single") {
      setSelected(old => old.includes(id) ? [] : [id]);
      setAnchor(id);
      return;
    }
    setSelected((old) =>
      old.includes(id) ? old.filter((item) => item !== id) : [...old, id],
    );
    setAnchor(id);
  }
  function sortBy(key: typeof sort.key) {
    if (location !== RECENT)
      setSort((old) => ({ key, asc: old.key === key ? !old.asc : true }));
  }
  function startDrag(event: DragEvent, entry: Entry) {
    if (busy || (!canAct("copy", currentOptions.current) && !canAct("move", currentOptions.current))) {
      event.preventDefault();
      return;
    }
    const ids = selectedSet.has(entry.id) ? selected : [entry.id];
    // Entries shown inside a link are dragged only where the host moves or copies them.
    if (!canDragEntries(ids)) {
      event.preventDefault();
      return;
    }
    draggedIdsRef.current = ids;
    setSelected(ids);
    event.dataTransfer.setData(
      "application/x-explorer",
      JSON.stringify({ instanceId: workspaceId, ids }),
    );
    event.dataTransfer.effectAllowed = features.copy && features.move ? "copyMove" : features.copy ? "copy" : "move";
    removeDragPreview.current?.();
    removeDragPreview.current = createExplorerDragPreview(event.currentTarget as HTMLElement, event.dataTransfer, entry.name, ids.length);
  }
  function canDragEntries(ids: readonly string[]) {
    const draft = currentDraft.current;
    try {
      if (!getExplorerLinkedSelection(draft.getEntries(), ids)) return true;
    } catch { return false; }
    return (["move", "copy"] as const).some(action => {
      if (!canAct(action, currentOptions.current)) return false;
      try { draft.assertEntryPermissions(checksForExplorerEntries(ids, action)); return true; }
      catch { return false; }
    });
  }
  /**
   * A drop that involves a linked folder: files or entries onto a folder of a link, or entries
   * dragged out of one. It is possible only inside one link, for an operation the host takes on.
   * Null when no link is involved.
   */
  function linkedDropAllowed(destination: string, operation: "upload" | "move" | "copy", ids: readonly string[] | null): boolean | null {
    const draft = currentDraft.current, shown = draft.getEntries();
    try {
      const target = getExplorerLinkedDestination(shown, destination);
      const source = operation === "upload" ? target : getExplorerLinkedSelection(shown, ids ?? []);
      if (!target && !source) return null;
      if (target !== source) return false;
      draft.assertEntryPermissions(operation === "upload" ? [{ id: destination, operation }]
        : checksForExplorerAction(shown, { action: operation, ids: [...ids ?? []], parent: destination }));
      return true;
    } catch { return false; }
  }
  function endDrag() {
    draggedIdsRef.current = null;
    removeDragPreview.current?.();
    removeDragPreview.current = null;
    setDragOver(null);
    setExternalDrag(false);
  }
  function allowDrop(event: DragEvent, id: string) {
    const internal = event.dataTransfer.types.includes("application/x-explorer");
    // A drag from a registered host element is offered the same destinations as dragged files.
    const external = event.dataTransfer.types.includes("Files") ||
      matchExplorerExternalDropTypes(hostDropTypes, event.dataTransfer.types).length > 0;
    if (!internal && !external) return;
    event.preventDefault();
    event.stopPropagation();
    const sameFolder = internal && !event.ctrlKey && draggedIdsRef.current !== null &&
      isSameFolderMove(entries, draggedIdsRef.current, id);
    const linkedDrop = linkedDropAllowed(id, !internal ? "upload" : event.ctrlKey ? "copy" : "move", draggedIdsRef.current);
    let invalidDestination = linkedDrop === false;
    if (linkedDrop === null) {
      try { validateDestination(entries, internal && draggedIdsRef.current ? selectionRoots(entries, draggedIdsRef.current) : [], id); }
      catch { invalidDestination = true; }
    }
    // During dragover the protected transfer may expose only "Files". Allow
    // either import kind here, then validate the actual file/folder mix on drop.
    if (busy || currentOptions.current.readOnly || invalidDestination || sameFolder || (internal ? !canAct(event.ctrlKey ? "copy" : "move", currentOptions.current) : !(currentOptions.current.features.uploadFiles || currentOptions.current.features.uploadFolders))) {
      event.dataTransfer.dropEffect = "none";
      setDragOver(null);
      return false;
    }
    setDragOver(id);
    event.dataTransfer.dropEffect = internal ? (event.ctrlKey ? "copy" : "move") : "copy";
    return true;
  }
  function drop(event: DragEvent, id: string) {
    event.preventDefault();
    event.stopPropagation();
    endDrag();
    if (busy || currentOptions.current.readOnly || (id !== "root" && !entryIndex.byId.has(id))) return;
    const raw = event.dataTransfer.getData("application/x-explorer");
    if (raw) {
      if (!features[event.ctrlKey ? "copy" : "move"]) return;
      try {
        const data = JSON.parse(raw);
        if (data.instanceId !== workspaceId || !Array.isArray(data.ids))
          throw new Error("このエクスプローラー内の項目を選択してください");
        if (!event.ctrlKey && isSameFolderMove(entries, data.ids, id)) return;
        act(
          event.ctrlKey ? "copy" : "move",
          data.ids,
          { parent: id },
          event.ctrlKey ? "コピーしました" : "移動しました",
        );
      } catch (error) {
        notify(
          "error",
          error instanceof Error ? error.message : "項目を選び直してください",
        );
      }
    } else if (features.uploadFiles || features.uploadFolders) {
      // The host's own payload wins over files a browser attaches to the same drag, such as a dragged image.
      const hostTypes = matchExplorerExternalDropTypes(hostDropTypes, event.dataTransfer.types);
      if (hostTypes.length) {
        // DataTransfer is readable only during this event.
        const data: Record<string, string> = {};
        for (const type of hostTypes) data[type] = event.dataTransfer.getData(type);
        importHostDrop(Object.freeze(data), id);
        return;
      }
      try {
        const captured = captureClipboardImport(event.dataTransfer);
        if (captured) importTransferredFiles(captured, id, "ドロップ");
      } catch (error) {
        notify("error", "ドロップしたファイルを取得できませんでした", {
          description: error instanceof Error ? error.message : "ファイルまたはフォルダを選択して追加してください",
        });
      }
    }
  }
  const linkedOperations = useExplorerLinkedOperations({ draft: workspace.draft, ownerDocument, notify, showProgress: showImportProgress });
  const uploadImport = useExplorerUpload({
    draft: workspace.draft,
    startLinked: runLinked,
    uploadFiles: features.uploadFiles,
    uploadFolders: features.uploadFolders,
    registerImport: workspace.registerImport,
    cancelEditRequest: () => cancelEditRequest(windowId),
    ownerDocument,
    runEdit,
    notify,
    showProgress: showImportProgress,
    beginPreview: parent => {
      pendingTransfer.current?.controller.abort();
      return importPreview.begin(parent);
    },
  });
  const commands: ExplorerCommandHandle = {
    getEntries: () => mounted.current && !ownerDocument?.defaultView?.closed ? describeEntries(currentDraft.current.getEntries()) : null,
    async loadFolder(id, loadOptions) {
      if (!mounted.current || ownerDocument?.defaultView?.closed) return false;
      return loadFolder(id, loadOptions);
    },
    async reloadLinkedFolder(id) {
      if (!mounted.current || ownerDocument?.defaultView?.closed) return false;
      return reloadLinkedFolder(id).catch(() => false);
    },
    loadMoreSearchResults: () => mounted.current && !ownerDocument?.defaultView?.closed && loadMoreSearchResults(),
    async execute(command) {
      if (!command || !mounted.current || ownerDocument?.defaultView?.closed) return false;
      // Omitted IDs are deliberately empty; a host command cannot accidentally
      // act on a selection that changed while it was being prepared.
      return act(command.action, command.ids ?? [], { name: command.name, parent: command.parent,
        ...(command.attributes !== undefined ? { attributes: command.attributes } : {}) });
    },
    async upload(files, parentId) {
      if (!mounted.current || ownerDocument?.defaultView?.closed) return false;
      if (!Array.isArray(files) || files.some(file => !file || typeof file.name !== "string" || typeof file.slice !== "function")) {
        notify("error", "追加するファイルが正しくありません");
        return false;
      }
      try {
        return await uploadImport.startAsync(files, parentId, files.some(file => !!file.webkitRelativePath), {
          signal: new AbortController().signal,
        });
      } catch { return false; } // The shared import workflow has already notified the user.
    },
    save: saveChanges,
    discard: async () => discardChanges(),
    refresh: refreshEntries,
    async download(target) {
      if (!mounted.current || !currentOptions.current.features.download) return false;
      const resolved = resolveExplorerEntryTargets(currentDraft.current.getEntries(), [target]);
      if (!resolved.ok) { notify("error", resolved.message); return false; }
      return download({ id: resolved.value.entryIds[0] });
    },
  };
  const committedCommands = useRef(commands);
  useInsertionEffect(() => { committedCommands.current = commands; });
  useLayoutEffect(() => {
    if (windowId !== "main") return;
    return workspace.commands.register({
      getEntries: () => committedCommands.current.getEntries(),
      loadFolder: (id, loadOptions) => committedCommands.current.loadFolder(id, loadOptions),
      reloadLinkedFolder: id => committedCommands.current.reloadLinkedFolder(id),
      loadMoreSearchResults: () => committedCommands.current.loadMoreSearchResults(),
      execute: action => committedCommands.current.execute(action),
      upload: (files, parentId) => committedCommands.current.upload(files, parentId),
      save: () => committedCommands.current.save(),
      discard: () => committedCommands.current.discard(),
      refresh: () => committedCommands.current.refresh(),
      download: target => committedCommands.current.download(target),
    });
  }, [workspace.commands, windowId]);
  // The host's additions sit beside the built-in upload choices and are offered only with them. Favorites, the recent
  // list, a search and a folder that is still being imported have no folder to add to; with the uploads turned off,
  // which read-only does as well, there is nothing to add.
  const addTarget = special || provisionalLocation || query || !(features.uploadFiles || features.uploadFolders) ? null : currentParent;
  // The host's props object is new on each of its renders, so the additions drawn in the header and in an empty
  // folder are asked for again then: the host may answer from state that changed without passing another function.
  const addSource = useMemo(() => hostProps.getAddItems ? { provider: hostProps.getAddItems } : undefined, [hostProps]);
  const customMenu = useExplorerContextMenu({ workspace, options, provider: getContextMenuItems, headerProvider: getHeaderItems,
    addSource, addTarget, emptyFolder: addTarget !== null && !visible.length && !folderPending && !folderError,
    mode: contextMenuExecutionMode, readFile, windowId, ownerDocument,
    tabId: tabState.activeTabId, selected, location: locationInfo,
    container: workspaceRef, upload: uploadImport, notify, emitEvent });
  function addLocalFiles(files: File[], source: "file" | "folder" = "file", parent = currentParent, preview?: ExplorerImportPreviewWriter) {
    if (importHierarchy.folderPaths.has(parent)) { preview?.clear(); return false; }
    return uploadImport.start(files, parent, source === "folder" || files.some(file => !!file.webkitRelativePath), undefined, preview);
  }
  function importTransferredFiles(captured: ClipboardImport, parent: string, source: "貼り付け" | "ドロップ") {
    if (uploadImport.isPending() || (parent !== "root" && !entryIndex.byId.has(parent))) return;
    pendingTransfer.current?.controller.abort();
    const allowed = currentOptions.current.features;
    if ((captured.hasDirectories && !allowed.uploadFolders) || (captured.hasRootFiles && !allowed.uploadFiles)) {
      notify("error", `${source}に含まれる項目の追加が無効になっています`, {
        description: "許可されたファイルまたはフォルダだけを選択してください",
      });
      return;
    }
    if (!captured.hasDirectories) return addLocalFiles(captured.files, "file", parent);
    const controller = new AbortController();
    const preview = importPreview.begin(parent);
    controller.signal.addEventListener("abort", preview.clear, { once: true });
    let handedOff = false;
    pendingTransfer.current = { controller, hasDirectories: captured.hasDirectories, hasRootFiles: captured.hasRootFiles };
    const unregister = workspace.registerImport(controller);
    let dismissProgress: (() => void) | undefined;
    const cancelDiscovery = () => {
      if (handedOff || pendingTransfer.current?.controller !== controller || controller.signal.aborted) return false;
      controller.abort();
      return true;
    };
    void captured.read(controller.signal, progress => {
      if (mounted.current && !controller.signal.aborted) {
        preview.flush();
        dismissProgress = showImportProgress(describeImportProgress(progress), cancelDiscovery);
      }
    }, preview.append).then(files => {
      const allowed = currentOptions.current.features;
      if (!mounted.current || controller.signal.aborted ||
        (captured.hasDirectories && !allowed.uploadFolders) || (captured.hasRootFiles && !allowed.uploadFiles)) return;
      if (!files.length) {
        notify("info", "追加できるファイルがありませんでした", { description: "空のフォルダは取り込みません" });
        return;
      }
      handedOff = true;
      dismissProgress?.();
      return addLocalFiles(files, "folder", parent, preview);
    }).catch(error => {
      if (!mounted.current || controller.signal.aborted) return;
      notify("error", "フォルダを読み込めなかったため、追加を中止しました", {
        description: error instanceof Error ? error.message : "フォルダを選択して追加し直してください",
        persistent: true,
      });
    }).finally(() => {
      unregister();
      controller.signal.removeEventListener("abort", preview.clear);
      if (!handedOff) preview.clear();
      if (pendingTransfer.current?.controller === controller) pendingTransfer.current = null;
      dismissProgress?.();
    });
  }

  /** A drop from a host element: the host turns its payload into files, which are then added like any upload. */
  function importHostDrop(data: Readonly<Record<string, string>>, parent: string) {
    const handler = externalDrop?.onDrop;
    if (typeof handler !== "function" || uploadImport.isPending() || (parent !== "root" && !entryIndex.byId.has(parent))) return;
    pendingTransfer.current?.controller.abort();
    const controller = new AbortController();
    // Which upload switch applies is known only from the returned files; it is checked when they arrive.
    pendingTransfer.current = { controller, hasDirectories: false, hasRootFiles: false };
    const unregister = workspace.registerImport(controller);
    const dismissProgress = showImportProgress({ kind: "progress", message: "ドロップした項目を準備しています", persistent: true }, () => {
      if (pendingTransfer.current?.controller !== controller || controller.signal.aborted) return false;
      controller.abort();
      return true;
    });
    const context: ExplorerExternalDropContext = Object.freeze({
      data, parentId: parent, location: locationInfo, tabId: tabState.activeTabId, windowId, container: workspaceRef.current,
    });
    // A host that ignores the signal must not keep saving blocked after a cancellation.
    const cancelled = new Promise<never>((_, reject) => controller.signal.addEventListener("abort",
      () => reject(new DOMException("ドロップした項目の取り込みを中止しました", "AbortError")), { once: true }));
    const prepared = new Promise<readonly File[] | void>(resolve =>
      resolve(handler(context, Object.freeze({ requestId: crypto.randomUUID(), signal: controller.signal }))));
    void Promise.race([prepared, cancelled]).then(result => {
      if (!mounted.current || controller.signal.aborted || result === undefined || result === null) return;
      const files: unknown = result;
      if (!Array.isArray(files) || !files.every(item => item instanceof File))
        throw new Error("externalDrop.onDropは、追加するFileの配列を返してください");
      if (!files.length) return;
      const allowed = currentOptions.current.features;
      const folders = files.some(item => !!item.webkitRelativePath);
      if (currentOptions.current.readOnly || (folders && !allowed.uploadFolders) ||
        (files.some(item => !item.webkitRelativePath) && !allowed.uploadFiles)) {
        notify("error", "ドロップに含まれる項目の追加が無効になっています", {
          description: "許可されたファイルまたはフォルダだけを追加してください",
        });
        return;
      }
      if (parent !== "root" && getEntryIndex(currentDraft.current.getEntries()).byId.get(parent)?.kind !== "folder") {
        notify("error", "ドロップ先のフォルダが見つかりません", { description: "フォルダを開き直して、もう一度ドロップしてください" });
        return;
      }
      // The upload owns the import from here; its preview must not cancel this finished drop as a pending transfer.
      if (pendingTransfer.current?.controller === controller) pendingTransfer.current = null;
      dismissProgress();
      addLocalFiles(files, folders ? "folder" : "file", parent);
    }).catch(error => {
      if (!mounted.current || controller.signal.aborted ||
        (error && typeof error === "object" && "name" in error && error.name === "AbortError")) return;
      notify("error", "ドロップした項目を追加できませんでした", {
        description: error instanceof Error && error.message ? error.message : "もう一度ドロップしてください",
      });
    }).finally(() => {
      unregister();
      if (pendingTransfer.current?.controller === controller) pendingTransfer.current = null;
      dismissProgress();
      // Ends the host's own work as well, like a finished menu action.
      controller.abort();
    });
  }

  function chooseFiles(directory = false) {
    if (!mounted.current || currentDraft.current.isBusy() || special || provisionalLocation || currentOptions.current.readOnly || !(directory ? currentOptions.current.features.uploadFolders : currentOptions.current.features.uploadFiles)) return;
    const source = directory ? "folder" : "file";
    const input = directory ? folderInput.current : fileInput.current;
    if (!input) return;
    cancelFilePicker(source);
    const controller = new AbortController();
    pendingPickers.current[source] = { parent: currentParent, controller, unregister: workspace.registerImport(controller) };
    try {
      input.click();
    } catch (error) {
      cancelFilePicker(source);
      notify("error", error instanceof Error ? error.message : "ファイル選択画面を開けませんでした");
    }
  }
  function acceptChosenFiles(files: File[], source: "file" | "folder" = "file") {
    const picker = pendingPickers.current[source];
    delete pendingPickers.current[source];
    picker?.unregister();
    if (picker?.controller.signal.aborted) return;
    return addLocalFiles(files, source, picker?.parent ?? currentParent);
  }
  const emptyStateTabId = tabState.activeTabId;
  function runEmptyStateAction(action: "addFiles" | "addFolders" | "createFolder") {
    const feature = action === "addFiles" ? "uploadFiles" : action === "addFolders" ? "uploadFolders" : "createFolder";
    const available = () => {
      if (!mounted.current || ownerDocument?.defaultView?.closed || currentDraft.current.isBusy() ||
        currentOptions.current.readOnly || !currentOptions.current.features[feature] || special || provisionalLocation || query) return false;
      const latestTab = workspace.tabs.forWindow(windowId);
      if (latestTab.activeTabId !== emptyStateTabId || latestTab.activeTab.requestedLocation !== requestedLocation ||
        (currentOptions.current.features.search && latestTab.activeTab.query.trim())) return false;
      return currentParent === "root" || getEntryIndex(currentDraft.current.getEntries()).byId.get(currentParent)?.kind === "folder";
    };
    if (!available()) return;
    try {
      currentDraft.current.assertEntryPermissions([{ id: currentParent, operation: action === "createFolder" ? "createFolder" : "upload" }]);
    } catch (error) {
      if (available()) notify("error", error instanceof Error ? error.message : "操作の許可を確認できません");
      return;
    }
    // Permission resolvers may synchronously change the host's current view.
    if (!available()) return;
    if (action === "createFolder") showModal("create", []);
    else chooseFiles(action === "addFolders");
  }
  // The host's props object is new on each of its renders and the same across our own state
  // changes. Menus and buttons take the resolver from this object, so they ask again after every
  // host render: the host may answer from state that changed without passing another function.
  const permissionSource = useMemo(() => hostProps.getEntryPermissions || permissionResolver
    ? { getEntryPermissions: permissionResolver } : undefined, [hostProps, permissionResolver]);
  const canAddHere = !special && !provisionalLocation && !query && !readOnly &&
    (features.uploadFiles || features.uploadFolders || features.createFolder);
  // An empty folder offers only the additions that its folder would accept.
  // Asked again on every host render, like the menus: hostProps is new exactly then.
  const additionDenials = useMemo<ExplorerOperationDenials>(() => canAddHere
    ? explorerOperationDenials(entries, { parent: currentParent }, permissionSource?.getEntryPermissions) : {},
  [canAddHere, entries, currentParent, permissionSource]);
  const emptyStateActions: ExplorerEmptyStateRenderContext["actions"] = canAddHere ? {
    ...(features.uploadFiles && !additionDenials.upload ? { addFiles: () => runEmptyStateAction("addFiles") } : {}),
    ...(features.uploadFolders && !additionDenials.upload ? { addFolders: () => runEmptyStateAction("addFolders") } : {}),
    ...(features.createFolder && !additionDenials.createFolder ? { createFolder: () => runEmptyStateAction("createFolder") } : {}),
  } : {};
  useExplorerMouseNavigation({ rootRef: workspaceRef, ownerDocument,
    enabled: features.mouseNavigation && !(busy || renamingEntryId || modal || uploadImport.prompt || preview || details),
    canGoBack: historyIndex > 0, canGoForward: historyIndex < history.length - 1, travel });
  useEffect(() => {
    if (!ownerDocument) return;
    function isWorkspaceCommand(event: Event) {
      const target = event.target as HTMLElement | null;
      const root = workspaceRef.current;
      const nearestRoot = target?.closest?.("[data-explorer-root]");
      if (
        event.defaultPrevented ||
        !target || !root?.contains(target) ||
        (nearestRoot && nearestRoot !== root)
      )
        return false;
      if (
        renamingEntryId ||
        modal ||
        uploadImport.prompt ||
        preview ||
        details ||
        Array.from(
          ownerDocument!.querySelectorAll('[role="menu"][data-state="open"]'),
        ).some(
          (menu) => menu.getAttribute("data-explorer-portal") === instanceId,
        )
      )
        return false;
      return !target.closest?.("[data-explorer-search-result], [data-explorer-custom-empty-state]") &&
        !target.isContentEditable && !/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
    }
    function nativeCopy(event: ClipboardEvent) {
      if (!isWorkspaceCommand(event) || busy || currentOptions.current.readOnly || !selected.length || !event.clipboardData) return;
      const action = event.type === "cut" ? "move" : "copy";
      if (!features[action]) return;
      event.preventDefault();
      event.stopPropagation();
      copyToClipboard(action, selected, event.clipboardData);
    }
    function nativePaste(event: ClipboardEvent) {
      if (!isWorkspaceCommand(event) || busy || currentOptions.current.readOnly || special || !event.clipboardData) return;
      const data = event.clipboardData;
      // A file payload must never fall through to an older internal copy,
      // even when imports are disabled or the browser cannot expose its bytes.
      const hasFilePayload = data.files?.length || Array.from(data.items ?? []).some(item => item.kind === "file") ||
        Array.from(data.types ?? []).includes("Files");
      if (hasFilePayload) {
        pendingTransfer.current?.controller.abort();
        if (!features.uploadFiles && !features.uploadFolders) return;
        event.preventDefault();
        event.stopPropagation();
        try {
          // Capture entries while the clipboard event's data store is readable.
          const captured = captureClipboardImport(data);
          if (!captured) return;
          importTransferredFiles(captured, currentParent, "貼り付け");
        } catch (error) {
          notify("error", "クリップボードのファイルを取得できませんでした", {
            description: error instanceof Error ? error.message : "ファイルまたはフォルダを選択して追加してください",
          });
        }
      } else if (canPaste) {
        event.preventDefault();
        event.stopPropagation();
        paste();
      }
    }
    function keyboard(event: KeyboardEvent) {
      if (isComposingKeyEvent(event) || !isWorkspaceCommand(event)) return;
      const input = event.target as HTMLElement;
      if (
        (input.closest('[role="tablist"]') &&
          (matchesExplorerShortcut(event, "delete") || matchesExplorerShortcut(event, "rename")))
      )
        return;
      if (features.search && matchesExplorerShortcut(event, "search")) {
        event.preventDefault();
        searchInput.current?.focus();
        return;
      }
      if (selectionOptions.mode === "multiple" && matchesExplorerShortcut(event, "selectAll")) {
        event.preventDefault();
        setSelected(visible.map((entry) => entry.id));
        return;
      }
      if (!currentOptions.current.readOnly && matchesExplorerShortcut(event, "save")) {
        event.preventDefault();
        if (!busy && !currentDraft.current.isImporting() && !event.repeat && (dirty || editMode === "edit")) void saveChanges();
      } else if (canRefresh && matchesExplorerShortcut(event, "refresh")) {
        event.preventDefault();
        if (!busy && !event.repeat) void refreshEntries();
      } else if (canAct("rename", currentOptions.current, selected) && matchesExplorerShortcut(event, "rename")) {
        event.preventDefault();
        if (!busy && !event.repeat) startRename();
      } else if (features.delete && matchesExplorerShortcut(event, "delete") && selected.length) {
        event.preventDefault();
        if (!busy && !event.repeat) showModal("delete");
      } else if (busy) {
        return;
      } else if (
        matchesExplorerShortcut(event, "open") &&
        event.target === workspaceRef.current &&
        selected.length === 1
      ) {
        event.preventDefault();
        const entry = entryIndex.byId.get(selected[0]);
        if (entry) openEntry(entry);
      } else if (matchesExplorerShortcut(event, "clear")) {
        setSelected([]);
        setClipboard(null);
      } else if (matchesExplorerShortcut(event, "up")) {
        event.preventDefault();
        navigate(folder?.parent ?? "root");
      } else if (matchesExplorerShortcut(event, "back")) {
        event.preventDefault();
        travel(-1);
      } else if (matchesExplorerShortcut(event, "forward")) {
        event.preventDefault();
        travel(1);
      }
    }
    ownerDocument.addEventListener("keydown", keyboard);
    ownerDocument.addEventListener("copy", nativeCopy);
    ownerDocument.addEventListener("cut", nativeCopy);
    ownerDocument.addEventListener("paste", nativePaste);
    return () => {
      ownerDocument.removeEventListener("keydown", keyboard);
      ownerDocument.removeEventListener("copy", nativeCopy);
      ownerDocument.removeEventListener("cut", nativeCopy);
      ownerDocument.removeEventListener("paste", nativePaste);
    };
  });
  const disabled = busy;
  return {
    features,
    readOnly,
    canEditFavorites,
    selectionOptions,
    uiOptions,
    allowedViewModes,
    defaultColumnWidths: options.view.defaultColumnWidths,
    canPaste,
    canDrag,
    rootLabel,
    tabs,
    activeTabId: tabState.activeTabId,
    addTab,
    selectTab,
    closeTab,
    detachTab,
    canDetachTab,
    reattachWindow,
    isDetached: windowId !== "main",
    entries,
    dirty,
    busy,
    saving,
    importing,
    refreshing,
    refreshError,
    canRefresh,
    editMode,
    endEditing,
    cancelEditPermission,
    saveError,
    readFile,
    renderPreview,
    resolvePreviewSource,
    previewOptions,
    getProcessingLabel,
    externalDownload: !!onDownloadRequest,
    previewTrigger,
    fileActivationEnabled: Boolean(interaction?.onFileActivate),
    renderIcon,
    permissionSource,
    tabLocations,
    requestedLocation,
    location,
    history,
    historyIndex,
    selected,
    selectedSet,
    selectedEntries,
    anchor,
    query,
    searchText,
    searchConditions,
    setSearchConditions,
    searchParams: searchParams.params,
    folderLoadingEnabled,
    onDemandFolders,
    folderLoadRevision,
    getFolderLoadState,
    loadFolder,
    loadFolderTree,
    currentLinkId,
    /** The linked folder that a folder is or lies in. */
    getLinkId: (folderId: string) => getContainingLinkId(getEntryIndex(currentDraft.current.getEntries()), folderId),
    refreshLinkedFolder,
    folderPending,
    folderError,
    retryFolder,
    renderSearch,
    renderSearchResult,
    renderEmptyState,
    emptyStateActions,
    locationInfo,
    searchResultHits: resultHits,
    searchResultDetailsHeight: Number.isFinite(searchOptions?.resultDetailsHeight) ? Math.min(480, Math.max(24, searchOptions!.resultDetailsHeight!)) : undefined,
    searchResultDetailsMaxLines: Number.isFinite(searchOptions?.resultDetailsMaxLines) ? Math.min(30, Math.max(1, Math.floor(searchOptions!.resultDetailsMaxLines!))) : 1,
    searchTrigger,
    searchPending,
    searchError,
    searchHasMore,
    searchLoadingMore,
    searchLoadMoreError,
    loadMoreSearchResults,
    externalSearch,
    canSort,
    setQuery,
    submitSearch,
    retrySearch,
    clearSearch,
    setSearchComposing,
    setSelected,
    view,
    setView,
    compact,
    setCompact,
    sort,
    setSort,
    expanded,
    setExpanded,
    modal,
    setModal,
    name,
    setName,
    destination,
    setDestination,
    modalError,
    setModalError,
    renamingEntryId,
    renameSource: renameSession?.source ?? "list",
    renameValue: renameSession?.value ?? "",
    renameExtension: renameSession?.extension ?? "",
    renameError: renameSession?.error ?? "",
    startRename,
    setRenameValue,
    commitRename,
    cancelRename,
    clipboard,
    detailId,
    setDetailId,
    previewId,
    setPreviewId,
    dragOver,
    setDragOver,
    externalDrag,
    hostDropTypes,
    setExternalDrag,
    fileInput,
    folderInput,
    searchInput,
    addressInput,
    addressPath,
    navigatePath,
    nameInput,
    workspaceRef,
    focusEntryRef,
    revealRequest: hostNavigation.revealRequest?.tabId === tabState.activeTabId ? hostNavigation.revealRequest : null,
    instanceId,
    entryId,
    mobileOpen,
    setOpenMobile,
    folder,
    special,
    currentParent,
    title,
    displayedSort,
    crumbs,
    details,
    preview,
    totalSize,
    fileCount,
    visible,
    navigationEntries,
    provisionalLocation,
    processingEntryIds,
    pendingUploadEntryIds,
    pendingImportEntries: !special && !query
      ? importHierarchy.pendingEntriesByParent.get(currentParent) ?? EMPTY_IMPORT_ENTRIES : EMPTY_IMPORT_ENTRIES,
    openPendingImportFolder,
    changeView,
    changeCompact,
    navigate,
    openContainingFolder: (entry: Entry) => hostNavigation.openContainingFolder({ id: entry.id }),
    travel,
    showModal,
    act,
    submitModal,
    saveChanges,
    refreshEntries,
    copyToClipboard,
    paste,
    openEntry,
    rowKey,
    selectEntry,
    toggleSelect,
    sortBy,
    startDrag,
    endDrag,
    allowDrop,
    drop,
    addLocalFiles,
    uploadPrompt: uploadImport.prompt,
    hasCustomContextMenu: !!getContextMenuItems,
    getCustomContextMenu: (entry?: Entry, selection?: readonly string[]) => provisionalLocation ? null : customMenu.getMenu(entry, selection),
    runCustomContextMenu: customMenu.run,
    // A folder that is still being imported has no entry a host item could act on.
    headerItems: provisionalLocation ? null : customMenu.header,
    runHeaderItem: customMenu.runHeader,
    headerAddItems: customMenu.headerAdd,
    emptyStateAddItems: customMenu.emptyAdd,
    getAddMenu: customMenu.getAddMenu,
    runAddItem: customMenu.runAdd,
    customContextMenuState: customMenu.state,
    customContextMenuBusy: workspace.draft.contextMenuBusy,
    confirmCustomContextMenu: customMenu.confirm,
    cancelCustomContextMenu: customMenu.cancel,
    uploadApplying: uploadImport.applying,
    answerUploadConflict: uploadImport.answer,
    cancelUpload: () => { pendingTransfer.current?.controller.abort(); uploadImport.cancel(); },
    acceptChosenFiles,
    cancelFilePicker,
    chooseFiles,
    download,
    disabled,
    notification,
    setNotification,
  };
}
