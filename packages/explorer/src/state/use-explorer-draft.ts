"use client";

import { useCallback, useEffect, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  prepareFilesWithProgress,
  prepareFilesWithProgressAsync,
  applyAction,
  createDraftSnapshot,
  getSavePayload,
  getPreparedUploadTargets,
  hasChanges,
  type ExplorerAction,
  type ExplorerEntry,
  type ExplorerSavePayload,
  type ExplorerSnapshot,
} from "../model/draft";
import {
  dispatchExplorerEvent,
  type ExplorerDraftEvent,
  type ExplorerEventHandler,
} from "../model/events";
import { describeEntries } from "../model/item-info";
import { formatExplorerPath } from "../model/path";
import { getPendingUploadEntryIds } from "../model/pending-uploads";
import { assertExplorerEntryPermissions, checksForExplorerAction, checksForExplorerChanges, type ExplorerEntryPermissionCheck, type ExplorerEntryPermissionsResolver } from "../model/entry-permissions";
import type { ExplorerOptions } from "../model/config";
import { cloneUploadRejections, type ExplorerUploadRejection, ExplorerUploadInspectionRequiredError, ExplorerUploadValidationError, formatUploadRejections, requiresUploadContentInspection, resolveUploadOptions, type ExplorerUploadDecision, type ExplorerUploadSession, createExplorerUploadSession, type ExplorerUploadOptions, type ExplorerUploadResult, type ResolvedExplorerUploadOptions } from "../model/upload";
import { cloneEditRequest, createEditRequest, type ExplorerEditHandler, type ExplorerEditIntent, type ExplorerEditModeEvent, type ExplorerEditRequest, type ExplorerEditResult, type ExplorerEditState } from "../model/edit-session";
import type { SaveHandler as CoreSaveHandler, RefreshHandler as CoreRefreshHandler } from "../core";
import { prepareImport } from "./import-progress";
import type { ExplorerImportProgress } from "../model/upload";
import type { ExplorerFolderLoadHandler, ExplorerFolderLoadingOptions } from "../model/folder-loading";
import { useExplorerFolderLoading } from "./use-explorer-folder-loading";
import { mergeExplorerSearchEntries } from "../model/search-entries";
import { getEntryIndex } from "../model/entry-index";
import { classifyExplorerLinkedAction, classifyExplorerLinkedUpload, composeExplorerLinkedPermissions, describeExplorerLinkedCommand,
  mergeExplorerLinkedEntries, prepareExplorerLinkedUpload, EXPLORER_LINKED_REFUSAL, type ExplorerLinkedCommandTarget,
  type ExplorerLinkedFolderContext, type ExplorerLinkedFoldersOptions, type ExplorerLinkedOperationEvent,
  type ExplorerLinkedUploadFile } from "../model/linked-folders";

export type ExplorerSaveHandler = CoreSaveHandler<ExplorerSavePayload, readonly ExplorerEntry[]>;

/** Retrieve the authoritative complete listing. Invoked only by an explicit refresh. */
export type ExplorerRefreshHandler = CoreRefreshHandler<readonly ExplorerEntry[]>;

/** @deprecated Use ExplorerSaveHandler. */
export type SaveHandler = ExplorerSaveHandler;
/** @deprecated Use ExplorerRefreshHandler. */
export type RefreshHandler = ExplorerRefreshHandler;

export type ExplorerDraftOptions = Pick<ExplorerOptions, "readOnly"> & {
  /** Read on mount only. Change the parent's key to load another workspace. */
  initialEntries: readonly ExplorerEntry[];
  /** Persistence belongs to the caller. Omission makes the draft read-only. Reject to retain unsaved changes. */
  onSave?: ExplorerSaveHandler;
  /** Replace the listing after retrieval succeeds. The low-level hook does not confirm discarding changes. */
  onRefresh?: ExplorerRefreshHandler;
  /** Fetch only one folder's complete direct listing; enables a partial cache. */
  onLoadFolder?: ExplorerFolderLoadHandler;
  /** Initial completeness declarations. Once enabled, partial-cache guards remain enabled. */
  folderLoading?: ExplorerFolderLoadingOptions;
  /** Acquire permission before the first edit. Omission permits local editing synchronously. */
  onEditRequest?: ExplorerEditHandler;
  /** Resolve the latest host-owned entry permissions synchronously for every operation. */
  getEntryPermissions?: ExplorerEntryPermissionsResolver;
  /** List what linked folders show, and optionally carry out changes inside them. Never part of the draft or of a save. */
  linkedFolders?: ExplorerLinkedFoldersOptions;
  onDirtyChange?: (dirty: boolean) => void;
  /** Observe completed operations without participating in persistence. */
  onEvent?: ExplorerEventHandler;
  /** Applied when importing local files or creating a new empty file. */
  upload?: ExplorerUploadOptions;
};

type DraftState = {
  baseline: ExplorerSnapshot;
  draft: ExplorerSnapshot;
  saving: boolean;
  saveError: string | null;
  refreshing: boolean;
  refreshError: string | null;
  contentRevision: number;
  searchDataRevision: number;
};

type EditSession = {
  requestId: string;
  request: ExplorerEditRequest;
  controller: AbortController;
  phase: "requesting" | "edit";
  cancelWait?: (allowed: boolean) => void;
};
type EditFinishReason = Exclude<ExplorerEditModeEvent["reason"], "request" | "granted">;
type PreparedUpload = ReturnType<typeof prepareFilesWithProgress> extends Generator<ExplorerImportProgress, infer T> ? T : never;
type StagedUpload = { source: ExplorerSnapshot; options: ResolvedExplorerUploadOptions; candidate: PreparedUpload };
/** How a command on a link's contents is run: the files of an upload, the menu that owns a lock, and a way to cancel. */
export type ExplorerLinkedExecution = Readonly<{ files?: readonly File[]; owner?: symbol; signal?: AbortSignal }>;
const LINKED_BUSY = "リンクされたフォルダでの処理が完了するまでお待ちください";

export function useExplorerDraft({
  initialEntries,
  onSave,
  onRefresh,
  onLoadFolder,
  folderLoading: folderLoadingOptions,
  onEditRequest,
  getEntryPermissions,
  linkedFolders,
  onDirtyChange,
  onEvent,
  upload,
  readOnly: requestedReadOnly,
}: ExplorerDraftOptions) {
  const readOnly = requestedReadOnly === true || onSave === undefined;
  const linkedLoad = linkedFolders?.load, linkedOperations = linkedFolders?.operations;
  // The host's answers and the rules of links, asked together wherever an operation is checked.
  const entryPermissions = useMemo(() => composeExplorerLinkedPermissions(getEntryPermissions, linkedOperations),
    [getEntryPermissions, linkedOperations]);
  const currentPolicy = useRef({ readOnly, onSave, onRefresh, onEditRequest, getEntryPermissions, entryPermissions, linkedOperations });
  const uploadOptions = useMemo(() => resolveUploadOptions(upload), [upload]);
  const currentUploadOptions = useRef(uploadOptions);
  const [state, setState] = useState<DraftState>(() => {
    const snapshot = createDraftSnapshot(initialEntries);
    return { baseline: snapshot, draft: snapshot, saving: false, saveError: null,
      refreshing: false, refreshError: null, contentRevision: 0, searchDataRevision: 0 };
  });
  // Keep synchronous operations ordered even before React renders the next frame.
  const current = useRef(state);
  const folderLoadingRef = useRef<ReturnType<typeof useExplorerFolderLoading> | null>(null);
  const mounted = useRef(true);
  // Shared by file discovery, UI imports and low-level addAsync. This is a
  // save gate only: browsing and the import's own commit must remain available.
  const pendingImports = useRef(new Set<AbortController>());
  const [importing, setImporting] = useState(false);
  // The one change the host is carrying out inside a link. It holds a save back as an import
  // does, but belongs to the link's source: discarding or refreshing the listing leaves it running.
  const linkedOperation = useRef<AbortController | null>(null);
  const [linkedRunning, setLinkedRunning] = useState(false);
  const isImporting = useCallback(() => pendingImports.current.size > 0 || linkedOperation.current !== null, []);
  const registerImport = useCallback((controller: AbortController) => {
    if (!mounted.current || controller.signal.aborted) return () => {};
    pendingImports.current.add(controller);
    setImporting(true);
    const unregister = () => {
      controller.signal.removeEventListener("abort", unregister);
      if (pendingImports.current.delete(controller) && mounted.current)
        setImporting(pendingImports.current.size > 0);
    };
    controller.signal.addEventListener("abort", unregister, { once: true });
    return unregister;
  }, []);
  const cancelImports = useCallback(() => {
    const pending = [...pendingImports.current];
    for (const controller of pending) controller.abort();
  }, []);
  // Save and refresh are mutually exclusive and share the same effect lifetime.
  const persistenceRequest = useRef<object | null>(null);
  const observer = useRef(onEvent);
  const session = useRef<EditSession | null>(null);
  const endingEdit = useRef(0);
  const [editState, setEditState] = useState<ExplorerEditState>({ mode: "view", requestId: null, error: null, errorRequestId: null });
  const currentEditState = useRef(editState);
  const [editRevision, setEditRevision] = useState(0);
  const currentEditRevision = useRef(0);
  // Shared across every tab and detached window. Only the applying menu owns
  // the capability; other retained commands cannot bypass a temporary lock.
  const menuOperation = useRef<{ owner: symbol; blocking: boolean } | null>(null);
  const [contextMenuBusy, setContextMenuBusy] = useState(false);
  const [mutationBlocked, setMutationBlocked] = useState(false);
  const canMutate = useCallback((owner?: symbol) => !menuOperation.current?.blocking || menuOperation.current.owner === owner, []);
  const beginContextMenuOperation = useCallback((owner: symbol, blocking: boolean) => {
    if (!mounted.current || menuOperation.current || current.current.saving || current.current.refreshing || session.current?.phase === "requesting") return false;
    menuOperation.current = { owner, blocking };
    setContextMenuBusy(true);
    setMutationBlocked(blocking);
    return true;
  }, []);
  const setContextMenuBlocking = useCallback((owner: symbol, blocking: boolean) => {
    if (menuOperation.current?.owner !== owner) return;
    menuOperation.current.blocking = blocking;
    if (mounted.current) setMutationBlocked(blocking);
  }, []);
  const endContextMenuOperation = useCallback((owner: symbol) => {
    if (menuOperation.current?.owner !== owner) return;
    menuOperation.current = null;
    if (mounted.current) { setMutationBlocked(false); setContextMenuBusy(false); }
  }, []);

  // Publish committed options before descendant layout effects can call retained
  // commands. This updates refs only; abandoned renders never change live policy.
  useInsertionEffect(() => {
    observer.current = onEvent;
    currentUploadOptions.current = uploadOptions;
    currentPolicy.current = { readOnly, onSave, onRefresh, onEditRequest, getEntryPermissions, entryPermissions, linkedOperations };
  }, [onEvent, uploadOptions, readOnly, onSave, onRefresh, onEditRequest, getEntryPermissions, entryPermissions, linkedOperations]);

  const publishEdit = useCallback((next: ExplorerEditState) => {
    currentEditState.current = next;
    if (mounted.current) setEditState(next);
  }, []);
  const emitEdit = useCallback((record: EditSession, mode: ExplorerEditState["mode"], reason: ExplorerEditModeEvent["reason"], message?: string) => {
    dispatchExplorerEvent(observer.current, { type: "edit-mode", mode, reason, requestId: record.requestId,
      request: cloneEditRequest(record.request), ...(message !== undefined ? { message } : {}) });
  }, []);
  const finishEdit = useCallback((reason: EditFinishReason, message?: string, expected = session.current) => {
    if (!expected || session.current !== expected) return false;
    endingEdit.current++;
    try {
      session.current = null;
      if (expected.phase === "edit") {
        currentEditRevision.current++;
        if (mounted.current) setEditRevision(currentEditRevision.current);
      }
      publishEdit({ mode: "view", requestId: null, error: message ?? null, errorRequestId: message !== undefined ? expected.requestId : null });
      expected.cancelWait?.(false);
      // Clear the session before synchronous abort listeners can re-enter.
      expected.controller.abort(reason);
      emitEdit(expected, "view", reason, message);
    } finally {
      endingEdit.current--;
    }
    return true;
  }, [publishEdit, emitEdit]);

  const commit = useCallback((next: DraftState, options?: {
    hydration?: boolean; searchHydration?: boolean; advanceSearchRevision?: boolean; loadedFolderIds?: readonly string[];
    /** Start over with what links have loaded, as an explicit refresh does. */
    dropLinked?: boolean;
  }) => {
    if (!mounted.current) return;
    const previous = current.current;
    if (previous.draft === next.draft && previous.baseline === next.baseline &&
      previous.saving === next.saving && previous.saveError === next.saveError &&
      previous.refreshing === next.refreshing && previous.refreshError === next.refreshError &&
      previous.contentRevision === next.contentRevision && !options?.advanceSearchRevision) return;
    const published = { ...next, searchDataRevision: previous.searchDataRevision + (options?.searchHydration ? 0 : 1) };
    current.current = published;
    if (previous.baseline !== next.baseline && !options?.hydration)
      folderLoadingRef.current?.replaceBaseline(next.baseline.entries, options?.loadedFolderIds, options?.dropLinked);
    setState(published);
  }, []);


  useLayoutEffect(() => {
    mounted.current = true;
    // StrictMode can clean up a session acquired by a descendant layout effect,
    // then reuse this hook state. Restore the released ref state in that setup.
    publishEdit(currentEditState.current);
    setEditRevision(currentEditRevision.current);
    setImporting(pendingImports.current.size > 0);
    setLinkedRunning(linkedOperation.current !== null);
    setState(current.current);
    setContextMenuBusy(menuOperation.current !== null);
    setMutationBlocked(menuOperation.current?.blocking ?? false);
    return () => {
      mounted.current = false;
      cancelImports();
      linkedOperation.current?.abort();
      persistenceRequest.current = null;
      // React can reuse hook state after cleaning up its effects. A response
      // from the old lifetime must not retain a lock or overwrite newer edits.
      if (current.current.saving || current.current.refreshing)
        current.current = { ...current.current, saving: false, refreshing: false };
      finishEdit("unmounted");
    };
  }, [finishEdit, publishEdit, cancelImports]);
  useLayoutEffect(() => {
    if (readOnly) { cancelImports(); linkedOperation.current?.abort(); finishEdit("read-only"); }
  }, [readOnly, finishEdit, cancelImports]);

  const folderLoading = useExplorerFolderLoading({
    handler: onLoadFolder, linkedHandler: linkedLoad, options: folderLoadingOptions,
    getSnapshots: () => current.current,
    hydrate: snapshots => commit({ ...current.current, ...snapshots }, { hydration: true, advanceSearchRevision: true }),
    canLoad: () => mounted.current && !current.current.saving && !current.current.refreshing && !endingEdit.current,
    emit: event => { if (mounted.current) dispatchExplorerEvent(observer.current, event); },
  });
  useInsertionEffect(() => { folderLoadingRef.current = folderLoading; });


  const emit = useCallback((event: () => ExplorerDraftEvent) => {
    if (!mounted.current || !observer.current) return;
    dispatchExplorerEvent(observer.current, event());
  }, []);

  const emitChange = useCallback((
    action: ExplorerAction["action"] | "upload",
    previous: ExplorerSnapshot,
    next: ExplorerSnapshot,
  ) => {
    if (!observer.current || !hasChanges(previous, next)) return;
    emit(() => {
      const { changes } = getSavePayload(previous, next);
      return {
        type: "change",
        action,
        entries: describeEntries(next.entries),
        changes: {
          created: describeEntries(next.entries, changes.created),
          updated: describeEntries(next.entries, changes.updated),
          deleted: describeEntries(previous.entries, changes.deleted),
        },
      };
    });
  }, [emit]);

  const dirty = hasChanges(state.baseline, state.draft);
  const pendingUploadEntryIds = useMemo(() => getPendingUploadEntryIds(
    state.baseline.entries, state.draft.entries,
  ), [state.baseline.entries, state.draft.entries]);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  /** What is displayed: the draft's listing, followed by what its links have loaded. */
  const getEntries = useCallback(() => folderLoadingRef.current?.getEntries() ?? current.current.draft.entries, []);
  /** The draft's own entries: what a save sends, without what links show. */
  const getListingEntries = useCallback(() => current.current.draft.entries, []);
  // Without a host resolver and without links nothing is described or asked, which keeps large listings cheap.
  const resolverFor = useCallback((entries: readonly ExplorerEntry[], policy: typeof currentPolicy.current) =>
    policy.getEntryPermissions || getEntryIndex(entries).hasLinks ? policy.entryPermissions : undefined, []);
  /** The draft holds links, never what they show: such a command is the host's to carry out. */
  const refuseLinked = useCallback((target: ExplorerAction | string) => {
    const entries = getEntries();
    if ((typeof target === "string" ? classifyExplorerLinkedUpload(entries, target) : classifyExplorerLinkedAction(entries, target)).kind === "linked")
      throw new Error(EXPLORER_LINKED_REFUSAL);
  }, [getEntries]);
  const getSearchDataRevision = useCallback(() => current.current.searchDataRevision, []);
  const hydrateSearchEntries = useCallback((entries: readonly ExplorerEntry[], expectedRevision: number): {
    entries: readonly ExplorerEntry[]; addedCount: number;
  } | null => {
    const previous = current.current;
    const available = () => mounted.current && !current.current.saving && !current.current.refreshing
      && current.current.searchDataRevision === expectedRevision;
    if (!available()) return null;
    if (!folderLoadingRef.current?.folderLoadingEnabled)
      throw new Error("検索結果の項目情報を取り込むにはフォルダの段階的な読み込みを有効にしてください");
    const merged = mergeExplorerSearchEntries(previous.baseline, previous.draft, entries);
    // Host-owned input can have getters. Do not overwrite a synchronous edit,
    // persistence request or another hydration triggered while reading it.
    if (!available() || current.current !== previous) return null;
    if (merged.addedCount) {
      commit({ ...previous, baseline: merged.baseline, draft: merged.draft }, { hydration: true, searchHydration: true });
      emit(() => ({ type: "search-hydrate", addedCount: merged.addedCount }));
    }
    return { entries: merged.draft.entries, addedCount: merged.addedCount };
  }, [commit, emit]);
  const assertEntryPermissions = useCallback((checks: readonly ExplorerEntryPermissionCheck[]) => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const entries = getEntries();
      const policy = currentPolicy.current;
      assertExplorerEntryPermissions(entries, checks, resolverFor(entries, policy));
      if (entries === getEntries() && policy === currentPolicy.current) return;
    }
    throw new Error("項目の状態が変更されたため、もう一度操作してください");
  }, [getEntries, resolverFor]);
  const getDirty = useCallback(() => hasChanges(current.current.baseline, current.current.draft), []);
  const isBusy = useCallback((owner?: symbol, allowEditRequest = false) => !mounted.current || current.current.saving || current.current.refreshing ||
    (!allowEditRequest && session.current?.phase === "requesting") || !canMutate(owner), [canMutate]);
  const getEditRevision = useCallback(() => currentEditRevision.current, []);
  const getEditState = useCallback((): ExplorerEditState => {
    const latest = currentEditState.current;
    // Retained continuations can run in descendant layout effects before this
    // hook's own cleanup has released a newly prohibited session.
    if (!mounted.current || currentPolicy.current.readOnly)
      return { ...latest, mode: "view", requestId: null };
    return { ...latest };
  }, []);
  const requestEdit = useCallback((intent: ExplorerEditIntent, owner?: symbol): boolean | Promise<boolean> => {
    const policy = currentPolicy.current;
    if (!mounted.current || !canMutate(owner) || policy.readOnly || current.current.saving || current.current.refreshing || endingEdit.current) return false;
    if (session.current) return session.current.phase === "edit";
    let request: ExplorerEditRequest;
    try {
      request = createEditRequest(current.current.draft.entries, intent);
    } catch (error) {
      publishEdit({ mode: "view", requestId: null, error: error instanceof Error ? error.message : "編集する項目を確認できませんでした", errorRequestId: null });
      return false;
    }
    const record: EditSession = { requestId: crypto.randomUUID(), request, controller: new AbortController(),
      phase: policy.onEditRequest ? "requesting" : "edit" };
    session.current = record;
    const isCurrent = () => mounted.current && !currentPolicy.current.readOnly && session.current === record && !record.controller.signal.aborted;
    const reject = (error: unknown): false => {
      if (!isCurrent()) return false;
      if (error && typeof error === "object" && "name" in error && error.name === "AbortError") {
        finishEdit("cancelled", undefined, record);
      } else {
        const message = error instanceof Error && error.message ? error.message : "編集を開始できませんでした。もう一度お試しください。";
        finishEdit("error", message, record);
      }
      return false;
    };
    const allow = (result: ExplorerEditResult): boolean => {
      if (!isCurrent()) return false;
      try {
        if (result === false) {
          finishEdit("denied", "他のユーザーが編集中のため変更できません", record);
          return false;
        }
        if (result !== true && (!result || typeof result !== "object" || result.allowed !== true ||
          (result.entries !== undefined && !Array.isArray(result.entries))))
          throw new Error("編集許可の結果が正しくありません");
        if (typeof result === "object" && result.entries !== undefined) {
          const previous = current.current;
          if (hasChanges(previous.baseline, previous.draft))
            throw new Error("未保存の変更があるため、最新の一覧へ置き換えられません");
          const snapshot = createDraftSnapshot(result.entries);
          commit({ ...previous, baseline: snapshot, draft: snapshot, saveError: null, contentRevision: previous.contentRevision + 1 });
        }
        record.phase = "edit";
        record.cancelWait = undefined;
        publishEdit({ mode: "edit", requestId: record.requestId, error: null, errorRequestId: null });
        emitEdit(record, "edit", "granted");
        return isCurrent();
      } catch (error) {
        return reject(error);
      }
    };
    if (!policy.onEditRequest) return allow(true);
    publishEdit({ mode: "requesting", requestId: record.requestId, error: null, errorRequestId: null });
    const cancellation = new Promise<boolean>(resolve => { record.cancelWait = resolve; });
    emitEdit(record, "requesting", "request");
    if (!isCurrent()) return false;
    try {
      const result = policy.onEditRequest(cloneEditRequest(request), { requestId: record.requestId, signal: record.controller.signal });
      if (result && typeof result === "object" && "then" in result && typeof result.then === "function")
        return Promise.race([Promise.resolve(result).then(allow, reject), cancellation]);
      return allow(result as ExplorerEditResult);
    } catch (error) {
      return reject(error);
    }
  }, [commit, publishEdit, emitEdit, finishEdit, canMutate]);

  const cancelEditRequest = useCallback((windowId?: string) => {
    const pending = session.current;
    if (pending?.phase === "requesting" && (windowId === undefined || pending.request.windowId === windowId))
      finishEdit("cancelled", undefined, pending);
  }, [finishEdit]);
  const endEdit = useCallback(() => {
    if (!mounted.current || endingEdit.current) return false;
    if (!canMutate()) throw new Error("メニューの処理が完了するまで変更できません");
    if (current.current.saving) throw new Error("保存が完了するまで操作をお待ちください");
    if (current.current.refreshing) throw new Error("再読み込みが完了するまで操作をお待ちください");
    if (hasChanges(current.current.baseline, current.current.draft))
      throw new Error("未保存の変更を保存または破棄してください");
    cancelImports();
    return finishEdit("ended");
  }, [finishEdit, canMutate, cancelImports]);
  const requireEdit = useCallback((intent: ExplorerEditIntent, owner?: symbol) => {
    if (endingEdit.current) throw new Error("編集を開始してから変更してください");
    if (session.current?.phase === "edit") return;
    if (currentPolicy.current.onEditRequest || requestEdit(intent, owner) !== true)
      throw new Error("編集を開始してから変更してください");
  }, [requestEdit]);

  const checkWritable = useCallback((owner?: symbol) => {
    if (!mounted.current) return false;
    if (!canMutate(owner)) throw new Error("メニューの処理が完了するまで変更できません");
    if (currentPolicy.current.readOnly)
      throw new Error("読み取り専用のため変更できません");
    if (current.current.saving)
      throw new Error("保存が完了するまで操作をお待ちください");
    if (current.current.refreshing)
      throw new Error("再読み込みが完了するまで操作をお待ちください");
    return true;
  }, [canMutate]);

  /** Validate without acquiring permission; commit rechecks any refreshed baseline. */
  const prepareAction = useCallback((action: ExplorerAction, owner?: symbol): null | (() => boolean) => {
    if (!checkWritable(owner)) return null;
    const command = { ...action, ...(action.ids ? { ids: [...action.ids] } : {}) };
    refuseLinked(command);
    let source = current.current.draft;
    let options = currentUploadOptions.current;
    folderLoadingRef.current?.assertLoadedForChecks(checksForExplorerAction(source.entries, command));
    let candidate = applyAction(source, command, options);
    const refresh = () => {
      const latest = current.current.draft;
      const latestOptions = currentUploadOptions.current;
      if (latest !== source || latestOptions !== options) {
        folderLoadingRef.current?.assertLoadedForChecks(checksForExplorerAction(latest.entries, command));
        candidate = applyAction(latest, command, latestOptions);
        source = latest;
        options = latestOptions;
      }
      return hasChanges(source, candidate);
    };
    if (!hasChanges(source, candidate)) return null;
    const validatePermissions = () => {
      for (let attempt = 0; attempt < 8; attempt++) {
        if (!checkWritable(owner) || !refresh()) return false;
        const policy = currentPolicy.current;
        const checks = [
          ...checksForExplorerAction(source.entries, command),
          ...checksForExplorerChanges(source.entries, candidate.entries),
        ];
        folderLoadingRef.current?.assertLoadedForChecks(checks);
        assertExplorerEntryPermissions(source.entries, checks, resolverFor(source.entries, policy));
        if (!checkWritable(owner)) return false;
        if (source === current.current.draft && options === currentUploadOptions.current && policy === currentPolicy.current) return true;
      }
      throw new Error("項目の状態が変更されたため、もう一度操作してください");
    };
    if (!validatePermissions()) return null;
    let completed = false;
    let committing = false;
    return () => {
      if (completed || committing || !checkWritable(owner)) return false;
      committing = true;
      try {
        if (!validatePermissions()) {
          completed = true;
          return false;
        }
        requireEdit(command, owner);
        const editingSession = session.current;
        // A synchronous permission observer can also change the current draft.
        if (!checkWritable(owner)) return false;
        if (!validatePermissions()) {
          completed = true;
          return false;
        }
        if (!editingSession || editingSession !== session.current || editingSession.phase !== "edit")
          throw new Error("編集を開始してから変更してください");
        const previous = current.current;
        completed = true;
        commit({ ...previous, draft: candidate, saveError: null });
        emitChange(command.action, previous.draft, candidate);
        return true;
      } finally {
        committing = false;
      }
    };
  }, [checkWritable, requireEdit, commit, emitChange, refuseLinked, resolverFor]);

  /** Classify first; rejected/empty batches never need an edit session. */
  const prepareAddSteps = useCallback(function* (files: readonly File[], parent: string, decisions: readonly ExplorerUploadDecision[] = [], uploadSession: ExplorerUploadSession = createExplorerUploadSession(), owner?: symbol, signal?: AbortSignal, staged?: StagedUpload): Generator<ExplorerImportProgress, {
    result: ExplorerUploadResult;
    changed: boolean;
    commit: () => ExplorerUploadResult | undefined;
  } | undefined> {
    if (!checkWritable(owner)) return;
    refuseLinked(parent);
    folderLoadingRef.current?.assertLoadedForChecks([{ id: parent, operation: "upload" }]);
    const captured = [...files];
    const answers = decisions.map(decision => ({ ...decision, existing: { ...decision.existing, source: decision.existing.source ? { ...decision.existing.source } : null } }));
    let source = staged?.source ?? current.current.draft;
    let options = staged?.options ?? currentUploadOptions.current;
    const stage = function* (snapshot: ExplorerSnapshot, upload: typeof options) {
      try {
        folderLoadingRef.current?.assertLoadedForChecks([{ id: parent, operation: "upload" }]);
        return yield* prepareFilesWithProgress(snapshot, captured, parent, upload, answers, uploadSession);
      } catch (error) {
        if (error instanceof ExplorerUploadValidationError && !signal?.aborted &&
          snapshot === current.current.draft && upload === currentUploadOptions.current) {
          emit(() => ({
            type: "upload", status: "rejected", parentId: parent,
            parentPath: formatExplorerPath(snapshot.entries, parent),
            attemptedCount: captured.length, message: error.message,
            rejections: cloneUploadRejections(error.rejections),
          }));
        }
        throw error;
      }
    };
    let candidate = staged?.candidate ?? (yield* stage(source, options));
    const refresh = () => {
      const latest = current.current.draft;
      const latestOptions = currentUploadOptions.current;
      if (latest !== source || latestOptions !== options) {
        const operation = stage(latest, latestOptions);
        for (;;) {
          const step = operation.next();
          if (step.done) { candidate = step.value; break; }
        }
        source = latest;
        options = latestOptions;
      }
    };
    const validatePermissions = () => {
      for (let attempt = 0; attempt < 8; attempt++) {
        if (signal?.aborted || !checkWritable(owner)) return false;
        refresh();
        const policy = currentPolicy.current;
        const checks = checksForExplorerChanges(source.entries, candidate.snapshot.entries);
        if (candidate.result.addedCount || candidate.result.overwrittenCount) {
          checks.push({ id: parent, operation: "upload" });
          const before = new Map(source.entries.map(entry => [entry.id, entry]));
          const after = new Map(candidate.snapshot.entries.map(entry => [entry.id, entry]));
          // An overwrite can reuse the same File and have no model diff. Its
          // accepted target remains distinct from skipped/rejected inputs even
          // when the same File object appears at multiple input indexes.
          for (const id of getPreparedUploadTargets(candidate.result)) {
            if (before.has(id)) checks.push({ id, operation: "overwrite" });
            let destination = after.get(id)!.parent;
            // Newly imported folders have no host identity yet. Apply the
            // destination policy at their nearest pre-existing ancestor.
            while (destination !== "root" && !before.has(destination)) destination = after.get(destination)!.parent;
            checks.push({ id: destination, operation: "upload" });
          }
        }
        folderLoadingRef.current?.assertLoadedForChecks(checks);
        assertExplorerEntryPermissions(source.entries, checks, resolverFor(source.entries, policy));
        if (signal?.aborted || !checkWritable(owner)) return false;
        if (source === current.current.draft && options === currentUploadOptions.current && policy === currentPolicy.current) return true;
      }
      throw new Error("項目の状態が変更されたため、もう一度操作してください");
    };
    if (!validatePermissions()) return;
    let completed = false;
    let committing = false;
    return {
      changed: hasChanges(source, candidate.snapshot),
      result: { ...candidate.result, rejections: cloneUploadRejections(candidate.result.rejections) },
      commit: () => {
        if (completed || committing || signal?.aborted || !checkWritable(owner)) return;
        committing = true;
        try {
          if (!validatePermissions()) return;
          if (hasChanges(source, candidate.snapshot)) {
            requireEdit({ action: "upload", parent }, owner);
            const editingSession = session.current;
            if (signal?.aborted || !checkWritable(owner)) return;
            if (!validatePermissions()) return;
            if (!editingSession || editingSession !== session.current || editingSession.phase !== "edit")
              throw new Error("編集を開始してから変更してください");
          }
          const { snapshot, result } = candidate;
          const previous = current.current;
          completed = true;
          if (hasChanges(previous.draft, snapshot)) {
            commit({ ...previous, draft: snapshot, saveError: null });
            emitChange("upload", previous.draft, snapshot);
          }
          if (result.rejections.length || result.skippedCount) {
            emit(() => ({
              type: "upload", status: "skipped", parentId: parent,
              parentPath: formatExplorerPath(source.entries, parent),
              attemptedCount: result.attemptedCount, addedCount: result.addedCount,
              overwrittenCount: result.overwrittenCount, skippedCount: result.skippedCount,
              rejections: cloneUploadRejections(result.rejections),
              message: [result.skippedCount ? `${result.skippedCount}ファイルの上書きをスキップしました` : "", formatUploadRejections(result.rejections)].filter(Boolean).join("\n"),
            }));
          }
          return { ...result, rejections: cloneUploadRejections(result.rejections) };
        } finally {
          committing = false;
        }
      },
    };
  }, [checkWritable, requireEdit, commit, emitChange, emit, refuseLinked, resolverFor]);

  const prepareAdd = useCallback((files: readonly File[], parent: string, decisions: readonly ExplorerUploadDecision[] = [],
    uploadSession: ExplorerUploadSession = createExplorerUploadSession(), owner?: symbol) => {
    const operation = prepareAddSteps(files, parent, decisions, uploadSession, owner);
    for (;;) {
      const step = operation.next();
      if (step.done) return step.value;
    }
  }, [prepareAddSteps]);
  const prepareAddAsync = useCallback(async (files: readonly File[], parent: string,
    decisions: readonly ExplorerUploadDecision[], uploadSession: ExplorerUploadSession,
    execution: { signal: AbortSignal; onProgress: (value: ExplorerImportProgress) => void; owner?: symbol },
  ) => {
    const { signal, onProgress, owner } = execution;
    const captured = [...files];
    const answers = decisions.map(decision => ({ ...decision, existing: { ...decision.existing, source: decision.existing.source ? { ...decision.existing.source } : null } }));
    for (;;) {
      if (!checkWritable(owner)) return;
      refuseLinked(parent);
      folderLoadingRef.current?.assertLoadedForChecks([{ id: parent, operation: "upload" }]);
      const source = current.current.draft, options = currentUploadOptions.current;
      try {
        const candidate = await prepareImport(prepareFilesWithProgressAsync(source, captured, parent, options, answers, uploadSession, { signal }), signal, onProgress);
        if (source === current.current.draft && options === currentUploadOptions.current) {
          const operation = prepareAddSteps(captured, parent, answers, uploadSession, owner, signal, { source, options, candidate });
          for (;;) {
            const step = operation.next();
            if (step.done) return step.value;
          }
        }
      } catch (error) {
        if (signal.aborted || (source === current.current.draft && options === currentUploadOptions.current)) {
          if (error instanceof ExplorerUploadValidationError && !signal.aborted && mounted.current && !currentPolicy.current.readOnly) {
            emit(() => ({
              type: "upload", status: "rejected", parentId: parent,
              parentPath: formatExplorerPath(source.entries, parent),
              attemptedCount: captured.length, message: error.message,
              rejections: cloneUploadRejections(error.rejections),
            }));
          }
          throw error;
        }
      }
      // A yielded task may change the destination or upload restrictions. Retry
      // privately before reporting errors from a snapshot that is no longer current.
    }
  }, [prepareAddSteps, checkWritable, emit, refuseLinked]);
  const requiresAsyncUpload = useCallback((files: readonly File[]) => requiresUploadContentInspection(files, currentUploadOptions.current), []);

  const apply = useCallback((action: ExplorerAction) => {
    prepareAction(action)?.();
  }, [prepareAction]);

  /**
   * A command on what a link shows, from classifyExplorerLinkedAction or classifyExplorerLinkedUpload.
   * Everything that can be refused is refused here, before the host is asked: null when there is
   * nothing to do. `run` asks the host at once; nothing enters the draft, no edit session is
   * taken, and the folders involved are listed again however the request ends. It resolves false
   * when cancelled and rejects with the host's error. One such operation runs at a time.
   */
  const prepareLinked = useCallback((command: ExplorerLinkedCommandTarget, execution: ExplorerLinkedExecution = {}): null | {
    run: () => Promise<boolean>;
    /** For an upload: how many files the host is handed, and those left out by the upload limits. */
    fileCount: number;
    rejections: readonly ExplorerUploadRejection[];
  } => {
    const { owner, signal } = execution;
    const available = () => {
      if (!checkWritable(owner) || signal?.aborted) return false;
      if (linkedOperation.current) throw new Error(LINKED_BUSY);
      return true;
    };
    if (!available()) return null;
    if (command?.kind !== "linked") throw new Error("リンクされたフォルダの中の項目への操作を指定してください");
    const uploading = command.operation === "upload";
    if (uploading && !Array.isArray(execution.files)) throw new Error("ファイルを選択してください");
    if (uploading && !execution.files!.length) return null;
    let files: readonly ExplorerLinkedUploadFile[] = [], rejections: readonly ExplorerUploadRejection[] = [];
    // Checked against what is shown now, and again when the host is asked.
    const resolve = () => {
      const described = describeExplorerLinkedCommand(getEntries(), command, files);
      if (!described) return null;
      assertEntryPermissions(described.checks);
      const handler = currentPolicy.current.linkedOperations?.[command.operation];
      if (typeof handler !== "function") throw new Error(EXPLORER_LINKED_REFUSAL);
      return { ...described, handler: handler as (request: unknown, context: ExplorerLinkedFolderContext) => void | Promise<void> };
    };
    if (!resolve()) return null;
    if (uploading) {
      try { ({ files, rejections } = prepareExplorerLinkedUpload(execution.files!, currentUploadOptions.current)); }
      catch (error) {
        if (error instanceof ExplorerUploadValidationError) emit(() => ({
          type: "upload", status: "rejected", parentId: command.folderId!,
          parentPath: formatExplorerPath(getEntries(), command.folderId!),
          attemptedCount: execution.files!.length, message: error.message,
          rejections: cloneUploadRejections(error.rejections),
        }));
        throw error;
      }
    }
    let started = false;
    const run = async (): Promise<boolean> => {
      if (started || !available()) return false;
      const described = resolve();
      if (!described) return false;
      started = true;
      const controller = new AbortController();
      const abort = () => controller.abort();
      linkedOperation.current = controller;
      setLinkedRunning(true);
      signal?.addEventListener("abort", abort, { once: true });
      const report = (status: ExplorerLinkedOperationEvent["status"], message?: string) => emit(() => ({
        type: "linked-operation", status, operation: command.operation, linkId: command.linkId, entryIds: [...command.entryIds],
        ...(command.folderId !== undefined ? { folderId: command.folderId } : {}),
        ...(command.name !== undefined ? { name: command.name } : {}),
        ...(uploading ? { fileCount: files.length, rejections: cloneUploadRejections(rejections) } : {}),
        ...(message !== undefined ? { message } : {}),
      }));
      let failure: Error | undefined;
      try {
        report("start");
        // A host that goes on after a cancellation holds nothing back here.
        const cancelled = new Promise<void>(done => controller.signal.addEventListener("abort", () => done(), { once: true }));
        const work = new Promise<void>(done => done(controller.signal.aborted ? undefined
          : described.handler(described.request, Object.freeze({ signal: controller.signal }))));
        work.catch(() => {});
        await Promise.race([work, cancelled]);
      } catch (error) {
        failure = error instanceof Error && error.message ? error : new Error("リンク先で処理できませんでした");
      }
      const stopped = controller.signal.aborted;
      try {
        // What the source holds now is shown, whatever became of the request.
        await Promise.all(described.folderIds.map(id =>
          folderLoadingRef.current?.reloadLinkedFolder(id, undefined, false).catch(() => false)));
      } finally {
        signal?.removeEventListener("abort", abort);
        if (linkedOperation.current === controller) {
          linkedOperation.current = null;
          if (mounted.current) setLinkedRunning(false);
        }
      }
      if (stopped) { report("cancelled"); return false; }
      if (failure) { report("error", failure.message); throw failure; }
      report("success");
      return true;
    };
    return { run, fileCount: files.length, rejections: cloneUploadRejections(rejections) };
  }, [checkWritable, getEntries, assertEntryPermissions, emit]);

  const add = useCallback((files: readonly File[], parent: string, decisions: readonly ExplorerUploadDecision[] = [], uploadSession?: ExplorerUploadSession): ExplorerUploadResult | undefined =>
    prepareAdd(files, parent, decisions, uploadSession)?.commit(), [prepareAdd]);
  /** The low-level add contract with asynchronous inspection and optional cancellation. */
  const addAsync = useCallback(async (files: readonly File[], parent: string,
    decisions: readonly ExplorerUploadDecision[] = [], uploadSession: ExplorerUploadSession = createExplorerUploadSession(),
    execution: { signal?: AbortSignal; onProgress?: (value: ExplorerImportProgress) => void } = {},
  ): Promise<ExplorerUploadResult | undefined> => {
    if (!checkWritable()) return;
    const captured = [...files];
    const answers = decisions.map(decision => ({ ...decision, existing: { ...decision.existing, source: decision.existing.source ? { ...decision.existing.source } : null } }));
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (execution.signal?.aborted) abort();
    else execution.signal?.addEventListener("abort", abort, { once: true });
    const unregister = registerImport(controller);
    try {
      for (;;) {
        const prepared = await prepareAddAsync(captured, parent, answers, uploadSession, {
          signal: controller.signal, onProgress: execution.onProgress ?? (() => {}),
        });
        try { return prepared?.commit(); }
        catch (error) {
          if (!(error instanceof ExplorerUploadInspectionRequiredError) || controller.signal.aborted) throw error;
        }
      }
    } finally {
      unregister();
      execution.signal?.removeEventListener("abort", abort);
    }
  }, [checkWritable, prepareAddAsync, registerImport]);

  const discard = useCallback(() => {
    if (!mounted.current) return;
    if (!canMutate()) throw new Error("メニューの処理が完了するまで変更できません");
    if (currentPolicy.current.readOnly)
      throw new Error("読み取り専用のため変更できません");
    const previous = current.current;
    if (previous.saving)
      throw new Error("保存が完了するまで操作をお待ちください");
    if (previous.refreshing)
      throw new Error("再読み込みが完了するまで操作をお待ちください");
    if (endingEdit.current) return;
    cancelImports();
    endingEdit.current++;
    try {
      const draft = previous.baseline;
      commit({ ...previous, draft, saveError: null });
      if (hasChanges(previous.draft, draft)) {
        emit(() => ({ type: "discard", entries: describeEntries(draft.entries) }));
      }
      finishEdit("discarded");
    } finally {
      endingEdit.current--;
    }
  }, [commit, emit, finishEdit, canMutate, cancelImports]);

  const save = useCallback(async (windowId = "main"): Promise<boolean> => {
    if (!mounted.current || !canMutate()) return false;
    if (currentPolicy.current.readOnly || currentPolicy.current.onSave === undefined ||
      current.current.saving || current.current.refreshing || endingEdit.current || isImporting()) return false;
    if (!hasChanges(current.current.baseline, current.current.draft)) {
      finishEdit("saved");
      return true;
    }
    if (session.current?.phase !== "edit") {
      const permission = requestEdit({ action: "save", windowId });
      const requestedId = session.current?.requestId;
      const allowed = typeof permission === "boolean" ? permission : await permission;
      if (!allowed || !requestedId || session.current?.requestId !== requestedId) return false;
    }
    const { readOnly, onSave: saveHandler } = currentPolicy.current;
    if (!mounted.current || !canMutate() || readOnly || !saveHandler || endingEdit.current || current.current.saving || current.current.refreshing ||
      session.current?.phase !== "edit" || isImporting()) return false;
    const previous = current.current;
    const savingSession = session.current;
    const request = {};
    persistenceRequest.current = request;
    const isCurrent = () => mounted.current && persistenceRequest.current === request;

    const snapshot = previous.draft;
    const payload = getSavePayload(previous.baseline, snapshot);
    const scope = folderLoadingRef.current?.folderLoadingEnabled
      ? Object.freeze({ kind: "partial" as const, loadedFolderIds: folderLoadingRef.current.getLoadedFolderIds() }) : undefined;
    if (scope) payload.scope = scope;
    // Set the lock before invoking user code, including synchronous callbacks.
    commit({ ...previous, saving: true, saveError: null });
    folderLoadingRef.current?.cancelAll();
    emit(() => ({
      type: "save",
      status: "start",
      payload: { ...getSavePayload(previous.baseline, snapshot), ...(scope ? { scope } : {}) },
    }));
    try {
      if (!isCurrent()) return false;
      let permittedSaveHandler: ExplorerSaveHandler | undefined;
      for (let attempt = 0; attempt < 8; attempt++) {
        const policy = currentPolicy.current;
        if (policy.readOnly || !policy.onSave) throw new Error("読み取り専用のため変更できません");
        if (!canMutate() || session.current !== savingSession || session.current?.phase !== "edit" ||
          current.current.draft !== snapshot || current.current.baseline !== previous.baseline)
          throw new Error("項目の状態が変更されたため、もう一度操作してください");
        const before = resolverFor(previous.baseline.entries, policy);
        assertExplorerEntryPermissions(previous.baseline.entries,
          checksForExplorerChanges(previous.baseline.entries, snapshot.entries), before);
        assertExplorerEntryPermissions(previous.baseline.entries,
          payload.changes.deleted.map(entry => ({ id: entry.id, operation: "save" })), before);
        assertExplorerEntryPermissions(snapshot.entries,
          [...payload.changes.created, ...payload.changes.updated].map(entry => ({ id: entry.id, operation: "save" })), resolverFor(snapshot.entries, policy));
        if (!isCurrent()) return false;
        if (policy === currentPolicy.current) {
          permittedSaveHandler = policy.onSave;
          break;
        }
      }
      if (!permittedSaveHandler) throw new Error("項目の状態が変更されたため、もう一度操作してください");
      const persistedEntries = await permittedSaveHandler(payload);
      // The host may already have saved successfully after the view was torn
      // down. Preserve that result without changing a new lifetime's draft.
      if (!isCurrent()) return true;
      const persisted = createDraftSnapshot(
        typeof persistedEntries === "undefined"
          ? snapshot.entries
          : persistedEntries,
      );
      if (!isCurrent()) return true;
      endingEdit.current++;
      try {
        commit({ ...previous, baseline: persisted, draft: persisted, saving: false, saveError: null,
          contentRevision: previous.contentRevision + 1 }, { loadedFolderIds: scope?.loadedFolderIds });
        // Observers see persistence first, then the edit session is released.
        // Keep synchronous observer re-entry out of this completion boundary.
        emit(() => ({ type: "save", status: "success", entries: describeEntries(persisted.entries) }));
        finishEdit("saved", undefined, savingSession);
      } finally {
        endingEdit.current--;
      }
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      const message = error instanceof Error && error.message
        ? error.message
        : "保存できませんでした。もう一度お試しください。";
      commit({
        ...previous,
        saving: false,
        saveError: message,
      });
      emit(() => ({ type: "save", status: "error", message }));
      return false;
    } finally {
      if (persistenceRequest.current === request) persistenceRequest.current = null;
    }
  }, [commit, emit, finishEdit, requestEdit, canMutate, isImporting, resolverFor]);

  const refresh = useCallback(async (): Promise<boolean> => {
    const refreshHandler = currentPolicy.current.onRefresh;
    if (!mounted.current || !canMutate() || typeof refreshHandler !== "function" || current.current.saving || current.current.refreshing ||
      session.current?.phase === "requesting" || endingEdit.current) return false;
    cancelImports();
    const previous = current.current;
    const previousSession = session.current;
    const request = {};
    persistenceRequest.current = request;
    const isCurrent = () => mounted.current && persistenceRequest.current === request;
    // Lock before observers or the host callback can synchronously re-enter.
    commit({ ...previous, refreshing: true, refreshError: null });
    folderLoadingRef.current?.cancelAll();
    emit(() => ({ type: "refresh", status: "start" }));
    if (!isCurrent()) return false;
    try {
      const entries = await refreshHandler();
      if (!isCurrent()) return false;
      if (!Array.isArray(entries)) throw new Error("再読み込みの結果が正しくありません");
      const snapshot = createDraftSnapshot(entries);
      if (!isCurrent()) return false;
      endingEdit.current++;
      try {
        const previousEditRevision = currentEditRevision.current;
        commit({ ...previous, baseline: snapshot, draft: snapshot, refreshing: false,
          saveError: null, refreshError: null, contentRevision: previous.contentRevision + 1 }, { dropLinked: true });
        // Publish the new listing before releasing the previous editing session.
        emit(() => ({ type: "refresh", status: "success", entries: describeEntries(snapshot.entries) }));
        if (isCurrent()) {
          finishEdit("refreshed", undefined, previousSession);
          // Even a read-only or already-clean workspace can retain clipboard,
          // dialogs or prepared commands that refer to the previous listing.
          if (currentEditRevision.current === previousEditRevision) {
            currentEditRevision.current++;
            setEditRevision(currentEditRevision.current);
          }
        }
      } finally {
        endingEdit.current--;
      }
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      const message = error instanceof Error && error.message
        ? error.message : "再読み込みできませんでした。もう一度お試しください。";
      commit({ ...previous, refreshing: false, refreshError: message });
      emit(() => ({ type: "refresh", status: "error", message }));
      return false;
    } finally {
      if (persistenceRequest.current === request) persistenceRequest.current = null;
    }
  }, [commit, emit, finishEdit, canMutate, cancelImports]);

  return {
    readOnly,
    /** What is displayed: the listing, followed by what its linked folders have loaded. */
    entries: mergeExplorerLinkedEntries(state.draft.entries, folderLoading.linkedEntries),
    /** The draft's own entries, which are what a save sends. */
    listingEntries: state.draft.entries,
    pendingUploadEntryIds,
    dirty,
    saving: state.saving,
    /** A save waits: files are being read for the listing, or the host is changing what a link shows. */
    importing: importing || linkedRunning,
    isImporting,
    registerImport,
    cancelImports,
    saveError: state.saveError,
    refreshing: state.refreshing,
    refreshError: state.refreshError,
    canRefresh: typeof onRefresh === "function",
    contentRevision: state.contentRevision,
    searchDataRevision: state.searchDataRevision,
    getSearchDataRevision,
    hydrateSearchEntries,
    loadFolder: folderLoading.loadFolder,
    getFolderLoadState: folderLoading.getFolderLoadState,
    folderLoadRevision: folderLoading.folderLoadRevision,
    folderLoadingEnabled: folderLoading.folderLoadingEnabled,
    /** Some folder may still have to be listed when it is shown: the listing is partial, or it has linked folders. */
    onDemandFolders: folderLoading.folderLoadingEnabled || typeof linkedLoad === "function" || getEntryIndex(state.draft.entries).hasLinks,
    reloadLinkedFolder: folderLoading.reloadLinkedFolder,
    /** This render's permission answers, with the rules of linked folders included. */
    entryPermissions,
    assertLoadedForChecks: folderLoading.assertLoadedForChecks,
    uploadAccept: uploadOptions.accept,
    editMode: readOnly ? "view" as const : editState.mode,
    editRequestId: readOnly ? null : editState.requestId,
    editRevision,
    editError: editState.error,
    requestEdit,
    endEdit,
    cancelEditRequest,
    getEditState,
    getEditRevision,
    getEntries,
    getListingEntries,
    assertEntryPermissions,
    getDirty,
    isBusy,
    contextMenuBusy,
    mutationBlocked,
    canMutate,
    beginContextMenuOperation,
    setContextMenuBlocking,
    endContextMenuOperation,
    prepareAction,
    prepareLinked,
    prepareAdd,
    prepareAddAsync,
    requiresAsyncUpload,
    apply,
    add,
    addAsync,
    save,
    refresh,
    discard,
  };
}
