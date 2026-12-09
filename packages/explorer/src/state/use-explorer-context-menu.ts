"use client";

import { useEffect, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createContextMenuExecutor, type ContextMenuExecutionMode, type ContextMenuExecutionState } from "../core";
import type { ExplorerContextMenuChange, ExplorerContextMenuContext, ExplorerContextMenuItem, ExplorerContextMenuProvider } from "../model/context-menu";
import { resolveExplorerContextMenuItems, validateExplorerContextMenuTarget } from "../model/context-menu";
import { describeEntries, describeEntry } from "../model/item-info";
import { readEntryFile } from "../model/file-content";
import type { ExplorerFileReader } from "../model/file-content";
import type { ExplorerEntry } from "../model/draft";
import type { ExplorerLocationInfo, ExplorerViewEvent } from "../model/events";
import { isExplorerRenameEnabled, type ResolvedExplorerOptions } from "../model/config";
import { getEntryIndex } from "../model/entry-index";
import type { ExplorerWorkspace } from "./use-explorer-workspace";
import type { useExplorerUpload } from "./use-explorer-upload";
import { classifyExplorerLinkedAction, classifyExplorerLinkedUpload } from "../model/linked-folders";
import type { ExplorerEditIntent } from "../model/edit-session";
import { normalizeEntryAttributes } from "../model/attributes";
import { resolveExplorerHeaderItems, type ExplorerHeaderAction, type ExplorerHeaderItemContext,
  type ExplorerHeaderItemProvider, type ExplorerResolvedHeaderItems } from "../model/header-items";
import { describeExplorerAddItemAction, resolveExplorerAddItems, type ExplorerAddItem, type ExplorerAddItemContext,
  type ExplorerAddItemPart, type ExplorerAddItemProvider, type ExplorerAddItemSource } from "../model/add-items";

type Options = {
  workspace: ExplorerWorkspace;
  options: ResolvedExplorerOptions;
  provider?: ExplorerContextMenuProvider;
  headerProvider?: ExplorerHeaderItemProvider;
  /** The host's provider of additions, in an object that is new on each of the host's renders: drawn additions are
   * asked for again then, because the host may answer from state that changed without passing another function. */
  addSource?: Readonly<{ provider: ExplorerAddItemProvider }>;
  /** The folder that additions go to, or null where nothing is added: favorites, recent, a search, a folder still
   * being imported, and everywhere while the uploads are turned off. */
  addTarget: string | null;
  /** The empty-folder message is on screen; its add button is drawn all the time, like the header's. */
  emptyFolder: boolean;
  mode?: ContextMenuExecutionMode;
  readFile?: ExplorerFileReader;
  windowId: string;
  ownerDocument: Document | null;
  tabId: string;
  selected: readonly string[];
  location: ExplorerLocationInfo;
  container: { current: HTMLElement | null };
  upload: ReturnType<typeof useExplorerUpload>;
  notify: (kind: "success" | "error" | "info", message: string) => unknown;
  emitEvent: (event: ExplorerViewEvent) => void;
};

export type ExplorerCustomMenu = { context: ExplorerContextMenuContext; items: readonly ExplorerContextMenuItem[] };
/** Host header items with the view they were resolved for. `context` is what the shared executor validates against. */
export type ExplorerHeaderMenu = ExplorerResolvedHeaderItems & Readonly<{
  context: ExplorerContextMenuContext;
  headerContext: ExplorerHeaderItemContext;
}>;

/** Host additions with the folder and view they were resolved for. `context` is what the shared executor validates against. */
export type ExplorerAddMenu = Readonly<{
  items: readonly ExplorerAddItem[];
  context: ExplorerContextMenuContext;
  addContext: ExplorerAddItemContext;
}>;

/** Whose item is running. One custom action runs at a time, so this decides its display gate, its events and its completion message. */
type Origin = Readonly<{ provider: "context-menu" | "header" }> |
  Readonly<{ provider: "add"; source: ExplorerAddItemSource; part: ExplorerAddItemPart }>;
/** Items of the context menu end when it is hidden; those of the header and of the empty folder do not depend on it. */
const fromContextMenu = (origin: Origin) => origin.provider === "context-menu" || (origin.provider === "add" && origin.source === "context-menu");

type ViewDescription = Omit<ExplorerContextMenuContext, "target" | "container">;

/** The selection and data a host item works on, isolated from later edits. */
function describeView(latest: Pick<Options, "readFile" | "location" | "tabId" | "windowId" | "options">,
  entries: readonly ExplorerEntry[], selectedIds: readonly string[],
  assertReadable: (id: string) => void): { view: ViewDescription; describe: (item: ExplorerEntry) => ExplorerContextMenuContext["selectedEntries"][number] } {
  const reader = latest.readFile;
  const describe = (item: ExplorerEntry) => {
    const info = describeEntry(entries, item);
    if (info.source) Object.freeze(info.source);
    return Object.freeze(info);
  };
  const chosen = new Set(selectedIds);
  return { describe, view: {
    selectedEntries: Object.freeze(entries.filter(item => chosen.has(item.id)).map(describe)),
    location: Object.freeze({ ...latest.location }), tabId: latest.tabId, windowId: latest.windowId,
    readOnly: latest.options.readOnly, features: Object.freeze({ ...latest.options.features }),
    getEntries: () => describeEntries(entries),
    readFile: async (id: string) => {
      const item = entries.find(item => item.id === id);
      if (!item) throw new Error("ファイルが見つかりません");
      assertReadable(id);
      const content = await readEntryFile(item, reader);
      assertReadable(id);
      return content;
    },
  } };
}

/** The element is looked up when a handler asks for it; it does not exist during the first render. */
function withContainer<T extends object>(value: T, container: { current: HTMLElement | null }) {
  return Object.freeze(Object.defineProperty(value, "container",
    { enumerable: true, get: () => container.current })) as T & { readonly container: HTMLElement | null };
}

/** Ask the host for the additions of one place. Throws what the host's list is refused for. */
function resolveAddMenu(latest: Pick<Options, "addSource" | "readFile" | "location" | "tabId" | "windowId" | "options" | "container">,
  entries: readonly ExplorerEntry[], parentId: string, source: ExplorerAddItemSource, assertReadable: (id: string) => void): ExplorerAddMenu {
  const { view } = describeView(latest, entries, [], assertReadable);
  const { selectedEntries: _selection, ...shared } = view;
  void _selection;
  const addContext: ExplorerAddItemContext = withContainer({ ...shared, source, parentId }, latest.container);
  const context: ExplorerContextMenuContext = withContainer({ ...view,
    target: Object.freeze({ kind: "background" as const, parentId }) }, latest.container);
  return Object.freeze({ items: resolveExplorerAddItems(latest.addSource?.provider, addContext), context, addContext });
}

/** For the places that draw their additions all the time: a refused list is reported after the render, not thrown into it. */
function drawAddMenu(latest: Parameters<typeof resolveAddMenu>[0], entries: readonly ExplorerEntry[], parentId: string | null,
  source: ExplorerAddItemSource, assertReadable: (id: string) => void): ExplorerAddMenu | Readonly<{ error: string }> | null {
  if (!latest.addSource || parentId === null) return null;
  try {
    return resolveAddMenu(latest, entries, parentId, source, assertReadable);
  } catch (error) {
    return Object.freeze({ error: error instanceof Error ? error.message : "追加項目を表示できませんでした" });
  }
}

function cloneChange(change: ExplorerContextMenuChange): ExplorerContextMenuChange {
  if (change?.type === "upload") return Object.freeze({ ...change, files: Object.freeze([...change.files]) });
  if (change?.type === "action") return Object.freeze({ type: "action", action: Object.freeze({
    ...change.action, ...(change.action.ids ? { ids: Object.freeze([...change.action.ids]) as unknown as string[] } : {}),
    // Copied now, so the host cannot change the attributes while the plan waits for confirmation.
    ...(change.action.attributes !== undefined ? { attributes: normalizeEntryAttributes(change.action.attributes) } : {}),
  }) });
  throw new Error("メニューの処理結果が正しくありません");
}

/** One view prepares a plan; the shared draft owns the workspace-wide write lock. */
export function useExplorerContextMenu(options: Options) {
  const current = useRef(options);
  useInsertionEffect(() => { current.current = options; }, [options]);
  const mounted = useRef(true);
  const origin = useRef<Origin>({ provider: "context-menu" });
  /** Whether the running header item or addition returned a change for the Explorer to apply. */
  const returnedChange = useRef(false);
  const cancelCurrent = useRef<() => void>(() => {});
  // Checked when a host item reads a file, before and after the read: the view may have closed
  // and the entry's permissions may have changed since the item received its context.
  const [assertReadable] = useState(() => (id: string) => {
    if (!mounted.current || current.current.ownerDocument?.defaultView?.closed)
      throw new Error("ファイルを読み込む画面が閉じられました");
    current.current.workspace.draft.assertEntryPermissions([{ id, operation: "preview" }]);
  });
  const [owner] = useState(() => Symbol("explorer-context-menu"));
  const [state, setState] = useState<ContextMenuExecutionState>({
    phase: "idle", mode: "block", requestId: null, itemId: null,
    label: "", description: "", error: null, blocksChanges: false,
  });
  // The headless factory stores callbacks; it never invokes them during render.
  // eslint-disable-next-line react-hooks/refs
  const [executor] = useState(() => createContextMenuExecutor<ExplorerContextMenuContext, ExplorerContextMenuChange>({
    getRevision: () => current.current.workspace.draft.getEntries(),
    canRun: () => mounted.current && (!fromContextMenu(origin.current) || current.current.options.ui.contextMenu),
    prepareChange: cloneChange,
    validateTarget: (context, change) => validateExplorerContextMenuTarget(context, change, current.current.workspace.draft.getEntries()),
    apply: async (change, context, operation, guard) => {
      const active = () => mounted.current && guard.isCurrent() && !operation.signal.aborted;
      const check = () => {
        if (!active()) throw new Error("処理中にデータが変更されたため、結果を反映できません。再実行してください");
        const latest = current.current;
        if ((fromContextMenu(origin.current) && !latest.options.ui.contextMenu) || latest.options.readOnly)
          throw new Error("読み取り専用のため変更できません");
        if (change.type === "upload") {
          const hasFolders = change.files.some(file => !!file.webkitRelativePath);
          const hasFiles = !hasFolders || change.files.some(file => !file.webkitRelativePath);
          if ((hasFolders && !latest.options.features.uploadFolders) || (hasFiles && !latest.options.features.uploadFiles))
            throw new Error("このアップロード操作は無効になっています");
        }
        const feature = change.type === "upload" ? null : change.action.action === "create" ? "createFolder"
            : change.action.action === "favorite" ? "favorites" : change.action.action;
        if (feature && !latest.options.features[feature]) throw new Error("この操作は無効になっています");
        if (change.type === "action" && change.action.action === "rename") {
          const ids = change.action.ids;
          const target = Array.isArray(ids) && ids.length === 1
            ? getEntryIndex(latest.workspace.draft.getEntries()).byId.get(ids[0]) : undefined;
          if (!target || !isExplorerRenameEnabled(latest.options.features, target.kind))
            throw new Error("この項目の名前の変更は無効になっています");
        }
        validateExplorerContextMenuTarget(context, change, latest.workspace.draft.getEntries());
        return latest;
      };
      const runEdit = async (intent: ExplorerEditIntent, commit: () => boolean, onError: (error: unknown) => void) => {
        try {
          const latest = check();
          const draft = latest.workspace.draft;
          const abort = () => draft.cancelEditRequest(context.windowId);
          operation.signal.addEventListener("abort", abort, { once: true });
          let allowed: boolean;
          try { allowed = await draft.requestEdit({ ...intent, windowId: context.windowId }, owner); }
          finally { operation.signal.removeEventListener("abort", abort); }
          if (!allowed) throw new Error(draft.getEditState().error ?? "編集が許可されませんでした");
          check();
          return commit();
        } catch (error) { onError(error); return false; }
      };
      const latest = check();
      // What a link shows is changed by its host: at once, without an edit session.
      const shown = latest.workspace.draft.getEntries();
      const target = change.type === "upload" ? classifyExplorerLinkedUpload(shown, change.parentId) : classifyExplorerLinkedAction(shown, change.action);
      if (target.kind === "linked") {
        const prepared = latest.workspace.draft.prepareLinked(target,
          { owner, signal: operation.signal, ...(change.type === "upload" ? { files: change.files } : {}) });
        if (prepared && !await prepared.run() && active()) throw new Error("変更は行われませんでした");
      } else if (change.type === "upload") {
        await latest.upload.startAsync(change.files, change.parentId,
          change.files.some(file => !!file.webkitRelativePath), { owner, signal: operation.signal, runEdit, onCancel: () => cancelCurrent.current() });
      } else {
        const commit = latest.workspace.draft.prepareAction(change.action, owner);
        if (!commit) return;
        let failure: unknown;
        const changed = await runEdit(change.action, commit, error => { failure = error; });
        if (failure) throw failure;
        if (!changed && active()) throw new Error("変更は行われませんでした");
      }
    },
    onStateChange: next => {
      const draft = current.current.workspace.draft;
      if (next.phase === "idle") draft.endContextMenuOperation(owner);
      else draft.setContextMenuBlocking(owner, next.blocksChanges);
      if (mounted.current) setState(next);
    },
    onEvent: event => {
      const from = origin.current;
      current.current.emitEvent(from.provider === "add" ? { ...event, source: from.source, part: from.part }
        : from.provider === "header" ? { ...event, source: "header" } : event);
      if (event.status === "error") current.current.notify("error", event.message ?? "メニューの処理に失敗しました");
      // A header button or an addition that only opened the host's own screen changed nothing here to confirm.
      else if (event.status === "success" && (from.provider === "context-menu" || returnedChange.current))
        current.current.notify("success", "処理が完了しました");
    },
  }));
  useInsertionEffect(() => { cancelCurrent.current = () => executor.cancel(); }, [executor]);
  const enabled = !!options.provider || !!options.headerProvider || !!options.addSource;
  useLayoutEffect(() => {
    mounted.current = true;
    const cancel = () => executor.cancel();
    const view = options.ownerDocument?.defaultView;
    if (enabled) view?.addEventListener?.("pagehide", cancel);
    return () => {
      executor.cancel();
      mounted.current = false;
      current.current.workspace.draft.endContextMenuOperation(owner);
      if (enabled) view?.removeEventListener?.("pagehide", cancel);
    };
  }, [executor, options.ownerDocument, owner, enabled]);
  const editRevision = options.workspace.draft.editRevision;
  useLayoutEffect(() => { executor.cancel(); }, [executor, editRevision, options.options.readOnly]);
  // Hiding the context menu ends its own actions; a header item does not depend on that setting.
  useLayoutEffect(() => { if (fromContextMenu(origin.current)) executor.cancel(); }, [executor, options.options.ui.contextMenu]);

  function getMenu(entry?: ExplorerEntry, selection?: readonly string[]): ExplorerCustomMenu | null {
    const latest = current.current;
    if (!latest.provider || !latest.options.ui.contextMenu) return null;
    const entries = latest.workspace.draft.getEntries();
    const target = entry ? entries.find(item => item.id === entry.id) : undefined;
    if (entry && !target) return null;
    const selected = selection ?? latest.selected;
    const selectedIds = target && !selected.includes(target.id) ? [target.id] : target ? selected : [];
    const { view, describe } = describeView(latest, entries, selectedIds, assertReadable);
    const context: ExplorerContextMenuContext = Object.freeze({
      target: Object.freeze(target ? { kind: "entry" as const, entry: describe(target) }
        : { kind: "background" as const, parentId: latest.location.kind === "folder" ? latest.location.id : null }),
      ...view, container: latest.container.current,
    });
    try {
      const items = resolveExplorerContextMenuItems(latest.provider, context);
      return { context, items };
    } catch (error) {
      latest.notify("error", error instanceof Error ? error.message : "右クリックメニューを表示できませんでした");
      return null;
    }
  }
  async function run(menu: ExplorerCustomMenu, item: ExplorerContextMenuItem) {
    const latest = current.current;
    if (!mounted.current || item.disabled || !latest.options.ui.contextMenu ||
      !latest.workspace.draft.beginContextMenuOperation(owner, (latest.mode ?? "block") === "block")) return;
    if (executor.getState().phase === "idle") origin.current = { provider: "context-menu" };
    try {
      await executor.run(item, menu.context, latest.mode ?? "block");
    } finally {
      if (executor.getState().phase === "idle") latest.workspace.draft.endContextMenuOperation(owner);
    }
  }

  // Header items are drawn all the time, so they are resolved with the render instead of on demand.
  const { headerProvider, selected, location, tabId, windowId, readFile, container } = options;
  const entries = options.workspace.draft.entries, policy = options.options;
  const header = useMemo<ExplorerHeaderMenu | Readonly<{ error: string }> | null>(() => {
    if (!headerProvider) return null;
    const { view } = describeView({ readFile, location, tabId, windowId, options: policy }, entries, selected, assertReadable);
    const headerContext: ExplorerHeaderItemContext = withContainer({ ...view }, container);
    const context: ExplorerContextMenuContext = withContainer({ ...view,
      target: Object.freeze({ kind: "background" as const, parentId: location.kind === "folder" ? location.id : null }) }, container);
    try {
      return Object.freeze({ ...resolveExplorerHeaderItems(headerProvider, headerContext), context, headerContext });
    } catch (error) {
      return Object.freeze({ error: error instanceof Error ? error.message : "ヘッダーの追加項目を表示できませんでした" });
    }
  }, [headerProvider, entries, selected, location, tabId, windowId, policy, readFile, container, assertReadable]);
  const headerError = header && "error" in header ? header.error : null;
  const reportedHeaderError = useRef<string | null>(null);
  useEffect(() => {
    if (headerError && reportedHeaderError.current !== headerError) current.current.notify("error", headerError);
    reportedHeaderError.current = headerError;
  }, [headerError]);
  async function runHeader(menu: ExplorerHeaderMenu, item: ExplorerHeaderAction) {
    const latest = current.current, mode = latest.mode ?? "block";
    if (!mounted.current || item.disabled || executor.getState().phase !== "idle" ||
      !latest.workspace.draft.beginContextMenuOperation(owner, mode === "block")) return;
    origin.current = { provider: "header" };
    returnedChange.current = false;
    try {
      await executor.run({ id: item.id, label: item.label,
        async onSelect(_context, operation) {
          const result = await item.onSelect(menu.headerContext, operation);
          returnedChange.current = !!result;
          return result;
        } }, menu.context, mode);
    } finally {
      if (executor.getState().phase === "idle") latest.workspace.draft.endContextMenuOperation(owner);
    }
  }

  // Additions are drawn all the time in the header and in an empty folder, so those two are resolved with the
  // render; the empty-space menu asks when it opens. Each place asks for itself: the host is told which one it is.
  const { addSource, addTarget, emptyFolder } = options;
  const headerAdd = useMemo(() => drawAddMenu({ addSource, readFile, location, tabId, windowId, options: policy, container },
    entries, addTarget, "header", assertReadable),
  [addSource, addTarget, entries, location, tabId, windowId, policy, readFile, container, assertReadable]);
  const emptyAdd = useMemo(() => emptyFolder ? drawAddMenu({ addSource, readFile, location, tabId, windowId, options: policy, container },
    entries, addTarget, "empty-state", assertReadable) : null,
  [emptyFolder, addSource, addTarget, entries, location, tabId, windowId, policy, readFile, container, assertReadable]);
  const addError = (headerAdd && "error" in headerAdd ? headerAdd.error : null) ?? (emptyAdd && "error" in emptyAdd ? emptyAdd.error : null);
  const reportedAddError = useRef<string | null>(null);
  useEffect(() => {
    if (addError && reportedAddError.current !== addError) current.current.notify("error", addError);
    reportedAddError.current = addError;
  }, [addError]);
  function getAddMenu(): ExplorerAddMenu | null {
    const latest = current.current;
    if (!latest.addSource || latest.addTarget === null || !latest.options.ui.contextMenu) return null;
    try {
      return resolveAddMenu(latest, latest.workspace.draft.getEntries(), latest.addTarget, "context-menu", assertReadable);
    } catch (error) {
      latest.notify("error", error instanceof Error ? error.message : "追加項目を表示できませんでした");
      return null;
    }
  }
  /** Run an addition, or the side action of its row. The side action is the host's own business and never returns a change. */
  async function runAdd(menu: ExplorerAddMenu, item: ExplorerAddItem, part: ExplorerAddItemPart) {
    const latest = current.current, mode = latest.mode ?? "block", { source, parentId } = menu.addContext;
    // The side action stays available while the host disables the addition itself. The Explorer's own lock covers both.
    // A row drawn before the uploads were turned off, which read-only does as well, starts nothing.
    const { features } = latest.options;
    if (!mounted.current || (part === "item" ? item.disabled : !item.action) || latest.options.readOnly ||
      !(features.uploadFiles || features.uploadFolders) ||
      (source === "context-menu" && !latest.options.ui.contextMenu) || executor.getState().phase !== "idle") return;
    try {
      // The row was drawn or its menu opened earlier; the folder is asked again when the row is pressed.
      latest.workspace.draft.assertEntryPermissions([{ id: parentId, operation: "upload" }]);
    } catch (error) {
      latest.notify("error", error instanceof Error ? error.message : "操作の許可を確認できません");
      return;
    }
    if (!latest.workspace.draft.beginContextMenuOperation(owner, mode === "block")) return;
    origin.current = { provider: "add", source, part };
    returnedChange.current = false;
    try {
      await executor.run({ id: item.id, label: part === "item" ? item.label : describeExplorerAddItemAction(item),
        async onSelect(_context, operation) {
          if (part === "action") { await item.action?.onSelect(menu.addContext, operation); return; }
          const result = await item.onSelect(menu.addContext, operation);
          returnedChange.current = !!result;
          return result;
        } }, menu.context, mode);
    } finally {
      if (executor.getState().phase === "idle") latest.workspace.draft.endContextMenuOperation(owner);
    }
  }
  return { state, getMenu, run, header: header && !("error" in header) ? header : null, runHeader,
    headerAdd: headerAdd && !("error" in headerAdd) ? headerAdd : null,
    emptyAdd: emptyAdd && !("error" in emptyAdd) ? emptyAdd : null, getAddMenu, runAdd,
    confirm: () => executor.confirm(), cancel: () => executor.cancel() };
}
