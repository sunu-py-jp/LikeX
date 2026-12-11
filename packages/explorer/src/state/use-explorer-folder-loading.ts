"use client";

import { useCallback, useInsertionEffect, useLayoutEffect, useRef, useState } from "react";
import type { ExplorerEntry, ExplorerSnapshot } from "../model/draft";
import { getContainingLinkId, getEntryIndex } from "../model/entry-index";
import { describeEntry } from "../model/item-info";
import { mergeExplorerLinkedEntries, prepareExplorerLinkedEntries, replaceExplorerLinkedEntries,
  type ExplorerLinkedFolderLoadHandler } from "../model/linked-folders";
import { formatExplorerPath } from "../model/path";
import { assertExplorerFoldersLoaded, initialExplorerLoadedFolders, mergeExplorerFolderEntries,
  type ExplorerFolderLoadHandler, type ExplorerFolderLoadingOptions, type ExplorerFolderLoadOptions,
  type ExplorerFolderLoadState, type ExplorerFolderLoadEvent } from "../model/folder-loading";
import type { ExplorerEntryPermissionCheck } from "../model/entry-permissions";

type Snapshots = { baseline: ExplorerSnapshot; draft: ExplorerSnapshot };
type Options = {
  handler?: ExplorerFolderLoadHandler;
  /** Lists the folders of linked folders. What it returns is kept beside the listing and never hydrates it. */
  linkedHandler?: ExplorerLinkedFolderLoadHandler;
  options?: ExplorerFolderLoadingOptions;
  getSnapshots(): Snapshots;
  hydrate(snapshots: Snapshots): void;
  canLoad(): boolean;
  emit(event: ExplorerFolderLoadEvent): void;
};
type Lease = { finish(value: boolean): void };
type Request = { controller: AbortController; leases: Set<Lease>; epoch: number };
const UNLOADED: ExplorerFolderLoadState = Object.freeze({ status: "unloaded", error: null });
const LOADED: ExplorerFolderLoadState = Object.freeze({ status: "loaded", error: null });
const LOADING: ExplorerFolderLoadState = Object.freeze({ status: "loading", error: null });
const NO_ENTRIES: readonly ExplorerEntry[] = Object.freeze([]);

/** One request per folder, shared by independently cancellable consumers. */
export function useExplorerFolderLoading(input: Options) {
  const hasHandler = typeof input.handler === "function";
  const [enabled, setEnabled] = useState(hasHandler);
  // Enabling partial loading is a one-way mode transition for this workspace.
  if (hasHandler && !enabled) setEnabled(true);
  const policy = useRef(input);
  const lazy = useRef(hasHandler);
  const loaded = useRef<Set<string> | null>(null);
  if (loaded.current === null) loaded.current = initialExplorerLoadedFolders(input.getSnapshots().baseline.entries, input.options?.initialLoadedFolderIds);
  const states = useRef(new Map<string, ExplorerFolderLoadState>());
  const pending = useRef(new Map<string, Request>());
  const epoch = useRef(0), active = useRef(true), cancelling = useRef(false);
  const [revision, setRevision] = useState(0);
  const changed = useCallback(() => { if (active.current) setRevision(value => value + 1); }, []);
  useInsertionEffect(() => { policy.current = input; if (input.handler) lazy.current = true; });
  // What links have loaded so far, and the folders whose listing among it is complete.
  const linkedEntries = useRef(NO_ENTRIES), linkedLoaded = useRef(new Set<string>());
  const [shownLinkedEntries, setShownLinkedEntries] = useState(NO_ENTRIES);
  const publishLinked = useCallback((entries: readonly ExplorerEntry[]) => {
    linkedEntries.current = entries;
    if (active.current) setShownLinkedEntries(entries);
  }, []);
  const getEntries = useCallback(() => mergeExplorerLinkedEntries(policy.current.getSnapshots().draft.entries, linkedEntries.current), []);
  /** The link whose source lists this folder: the folder is a link, or is shown inside one. */
  const linkOf = useCallback((id: string) => {
    const index = getEntryIndex(getEntries());
    return index.byId.get(id)?.kind === "folder" ? getContainingLinkId(index, id) : undefined;
  }, [getEntries]);
  const isLoaded = useCallback((id: string) => {
    if (linkOf(id)) return linkedLoaded.current.has(id);
    if (!lazy.current) return true;
    const { baseline, draft } = policy.current.getSnapshots();
    if (id !== "root" && getEntryIndex(draft.entries).byId.get(id)?.kind !== "folder") return false;
    return loaded.current!.has(id) || id !== "root" && !getEntryIndex(baseline.entries).byId.has(id);
  }, [linkOf]);
  const getFolderLoadState = useCallback((id: string): ExplorerFolderLoadState => isLoaded(id) ? LOADED : states.current.get(id) ?? UNLOADED, [isLoaded]);
  const cancelAll = useCallback(() => {
    epoch.current++;
    const tasks = [...pending.current.entries()]; pending.current.clear();
    cancelling.current = true;
    try {
      for (const [id, request] of tasks) {
        states.current.delete(id);
        for (const lease of [...request.leases]) lease.finish(false);
        request.controller.abort();
      }
    } finally { cancelling.current = false; }
    if (tasks.length) changed();
  }, [changed]);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; cancelAll(); };
  }, [cancelAll]);
  useLayoutEffect(() => { if (!hasHandler) cancelAll(); }, [hasHandler, cancelAll]);

  /** End one folder's request without touching the others. */
  const cancelOne = useCallback((id: string) => {
    const request = pending.current.get(id);
    if (!request) return;
    pending.current.delete(id); states.current.delete(id);
    for (const lease of [...request.leases]) lease.finish(false);
    request.controller.abort();
  }, []);

  const loadOne = useCallback((id: string, signal?: AbortSignal): Promise<boolean> => {
    if (!active.current || cancelling.current || signal?.aborted || !policy.current.canLoad()) return Promise.resolve(false);
    const shown = getEntries();
    if (id !== "root" && getEntryIndex(shown).byId.get(id)?.kind !== "folder") return Promise.resolve(false);
    if (isLoaded(id)) return Promise.resolve(true);
    const linkId = linkOf(id);
    const handler = policy.current.handler, linkedHandler = policy.current.linkedHandler;
    const path = formatExplorerPath(shown, id);
    const target = { type: "folder-load" as const, folderId: id, path, ...(linkId ? { linkId } : {}) };
    if (typeof (linkId ? linkedHandler : handler) !== "function") {
      const message = linkId ? "リンクされたフォルダを読み込む機能が設定されていません" : "フォルダの読み込み機能を利用できません";
      states.current.set(id, Object.freeze({ status: "error", error: message })); changed();
      policy.current.emit({ ...target, status: "error", message });
      return Promise.resolve(false);
    }
    let request = pending.current.get(id);
    const start = !request;
    if (!request) {
      request = { controller: new AbortController(), leases: new Set(), epoch: epoch.current };
      pending.current.set(id, request); states.current.set(id, LOADING);
    }
    const task = request;
    const promise = new Promise<boolean>(resolve => {
      let finished = false;
      const lease: Lease = { finish(value) {
        if (finished) return; finished = true;
        signal?.removeEventListener("abort", abort); task.leases.delete(lease); resolve(value);
      } };
      const abort = () => {
        lease.finish(false);
        if (!task.leases.size && pending.current.get(id) === task) {
          pending.current.delete(id); states.current.delete(id); task.controller.abort(); changed();
        }
      };
      task.leases.add(lease);
      signal?.addEventListener("abort", abort, { once: true });
    });
    if (start) {
      changed();
      // Let StrictMode's replay cancel the first lease before issuing host I/O.
      void Promise.resolve().then(async () => {
        const current = () => active.current && !task.controller.signal.aborted && pending.current.get(id) === task
          && task.epoch === epoch.current && policy.current.canLoad();
        try {
          if (!current()) return;
          policy.current.emit({ ...target, status: "start" });
          if (!current()) return;
          let addedCount: number;
          if (linkId) {
            // Described as shown now: the link may have been renamed or moved since it was opened.
            const entries = getEntries(), index = getEntryIndex(entries);
            const link = index.byId.get(linkId), folder = index.byId.get(id);
            if (!link || !folder) throw new Error("取得するフォルダが見つかりません");
            const response = await linkedHandler!({ link: describeEntry(entries, link, index), folder: describeEntry(entries, folder, index) },
              { signal: task.controller.signal });
            if (!current()) return;
            const listed = prepareExplorerLinkedEntries(getEntries(), id, response);
            if (!current()) return;
            const next = replaceExplorerLinkedEntries(linkedEntries.current, id, listed);
            for (const gone of next.removedFolderIds) { cancelOne(gone); linkedLoaded.current.delete(gone); }
            for (const stale of next.staleFolderIds) linkedLoaded.current.delete(stale);
            publishLinked(next.entries); linkedLoaded.current.add(id);
            addedCount = next.addedCount;
          } else {
            const response = await handler!({ folderId: id, path }, { signal: task.controller.signal });
            if (!current()) return;
            const latest = policy.current.getSnapshots();
            const merged = mergeExplorerFolderEntries(latest.baseline, latest.draft, id, response);
            if (!current()) return;
            policy.current.hydrate(merged);
            loaded.current!.add(id);
            addedCount = merged.addedCount;
          }
          states.current.delete(id); pending.current.delete(id); changed();
          for (const lease of [...task.leases]) lease.finish(true);
          policy.current.emit({ ...target, status: "success", addedCount });
        } catch (error) {
          if (!current()) return;
          const message = error instanceof Error && error.message ? error.message : "フォルダを取得できませんでした";
          states.current.set(id, Object.freeze({ status: "error", error: message })); pending.current.delete(id); changed();
          for (const lease of [...task.leases]) lease.finish(false);
          policy.current.emit({ ...target, status: "error", message });
        } finally {
          // A host callback can synchronously make loading unavailable. Settle
          // this task too, without disturbing a replacement request for this ID.
          if (pending.current.get(id) === task) {
            pending.current.delete(id); states.current.delete(id);
            for (const lease of [...task.leases]) lease.finish(false);
            task.controller.abort(); changed();
          }
        }
      });
    }
    return promise;
  }, [changed, isLoaded, linkOf, getEntries, cancelOne, publishLinked]);

  /**
   * Ask the host again for a folder of a link. What was known below it is asked again when it
   * is next shown, unless only this folder's own listing is in question, as after an operation.
   */
  const reloadLinkedFolder = useCallback((id: string, signal?: AbortSignal, below = true): Promise<boolean> => {
    if (typeof id !== "string" || !active.current || cancelling.current || signal?.aborted || !policy.current.canLoad() || !linkOf(id))
      return Promise.resolve(false);
    const index = getEntryIndex(linkedEntries.current), queue = [id], visited = new Set<string>();
    while (queue.length) {
      const folder = queue.pop()!;
      if (visited.has(folder)) continue; visited.add(folder);
      cancelOne(folder); linkedLoaded.current.delete(folder); states.current.delete(folder);
      if (below) for (const child of index.folderChildrenByParent.get(folder) ?? []) queue.push(child.id);
    }
    changed();
    return loadOne(id, signal);
  }, [changed, linkOf, cancelOne, loadOne]);

  const loadFolder = useCallback(async (id: string, options: ExplorerFolderLoadOptions = {}): Promise<boolean> => {
    if (typeof id !== "string" || options.recursive !== undefined && typeof options.recursive !== "boolean") return false;
    const started = epoch.current, queue = [id], visited = new Set<string>();
    while (queue.length) {
      if (options.signal?.aborted || started !== epoch.current) return false;
      const folder = queue.pop()!;
      if (visited.has(folder)) continue; visited.add(folder);
      if (!await loadOne(folder, options.signal) || options.signal?.aborted || started !== epoch.current) return false;
      // A link is listed by its own source, one folder at a time: reading a folder's contents passes it by.
      if (options.recursive && !linkOf(folder))
        for (const child of getEntryIndex(policy.current.getSnapshots().draft.entries).folderChildrenByParent.get(folder) ?? [])
          if (!child.linked) queue.push(child.id);
    }
    return true;
  }, [loadOne, linkOf]);
  const getLoadedFolderIds = useCallback((): readonly string[] => {
    const { draft } = policy.current.getSnapshots();
    // The listing says nothing about what a link holds, so a link is not among its complete folders.
    return Object.freeze(["root", ...draft.entries.filter(entry => entry.kind === "folder" && !entry.linked).map(entry => entry.id)].filter(isLoaded).sort());
  }, [isLoaded]);
  const replaceBaseline = useCallback((entries: readonly ExplorerEntry[], keepLoaded?: readonly string[], dropLinked = false) => {
    cancelAll(); states.current.clear();
    const folders = new Set(["root", ...entries.filter(entry => entry.kind === "folder").map(entry => entry.id)]);
    loaded.current = keepLoaded ? new Set(keepLoaded.filter(id => folders.has(id))) : folders;
    if (dropLinked) { linkedLoaded.current.clear(); publishLinked(NO_ENTRIES); }
    changed();
  }, [cancelAll, changed, publishLinked]);
  const assertLoadedForChecks = useCallback((checks: readonly ExplorerEntryPermissionCheck[]) => {
    if (lazy.current) assertExplorerFoldersLoaded(policy.current.getSnapshots().draft.entries, checks, isLoaded,
      policy.current.options?.canRenameAndMoveUnloaded);
  }, [isLoaded]);
  return { loadFolder, getFolderLoadState, folderLoadRevision: revision, folderLoadingEnabled: enabled || hasHandler,
    assertLoadedForChecks, cancelAll, replaceBaseline, getLoadedFolderIds,
    linkedEntries: shownLinkedEntries, getEntries, reloadLinkedFolder };
}
