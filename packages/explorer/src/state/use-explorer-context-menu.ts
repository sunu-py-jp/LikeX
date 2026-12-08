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

type Options = {
  workspace: ExplorerWorkspace;
  options: ResolvedExplorerOptions;
  provider?: ExplorerContextMenuProvider;
  headerProvider?: ExplorerHeaderItemProvider;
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
  // One custom action runs at a time, so its origin decides which display setting gates it.
  const origin = useRef<"menu" | "header">("menu");
  /** Whether the running header item returned a change for the Explorer to apply. */
  const headerChange = useRef(false);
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
    canRun: () => mounted.current && (origin.current === "header" || current.current.options.ui.contextMenu),
    prepareChange: cloneChange,
    validateTarget: (context, change) => validateExplorerContextMenuTarget(context, change, current.current.workspace.draft.getEntries()),
    apply: async (change, context, operation, guard) => {
      const active = () => mounted.current && guard.isCurrent() && !operation.signal.aborted;
      const check = () => {
        if (!active()) throw new Error("処理中にデータが変更されたため、結果を反映できません。再実行してください");
        const latest = current.current;
        if ((origin.current !== "header" && !latest.options.ui.contextMenu) || latest.options.readOnly)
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
      current.current.emitEvent(origin.current === "header" ? { ...event, source: "header" } : event);
      if (event.status === "error") current.current.notify("error", event.message ?? "メニューの処理に失敗しました");
      // A header button that only opened the host's own screen changed nothing here to confirm.
      else if (event.status === "success" && !(origin.current === "header" && !headerChange.current))
        current.current.notify("success", "処理が完了しました");
    },
  }));
  useInsertionEffect(() => { cancelCurrent.current = () => executor.cancel(); }, [executor]);
  const enabled = !!options.provider || !!options.headerProvider;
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
  useLayoutEffect(() => { if (origin.current !== "header") executor.cancel(); }, [executor, options.options.ui.contextMenu]);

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
    if (executor.getState().phase === "idle") origin.current = "menu";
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
    // The element is looked up when a handler asks for it; it does not exist during the first render.
    const withContainer = <T extends object>(value: T) => Object.freeze(Object.defineProperty(value, "container",
      { enumerable: true, get: () => container.current })) as T & { readonly container: HTMLElement | null };
    const headerContext: ExplorerHeaderItemContext = withContainer({ ...view });
    const context: ExplorerContextMenuContext = withContainer({ ...view,
      target: Object.freeze({ kind: "background" as const, parentId: location.kind === "folder" ? location.id : null }) });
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
    origin.current = "header";
    headerChange.current = false;
    try {
      await executor.run({ id: item.id, label: item.label,
        async onSelect(_context, operation) {
          const result = await item.onSelect(menu.headerContext, operation);
          headerChange.current = !!result;
          return result;
        } }, menu.context, mode);
    } finally {
      if (executor.getState().phase === "idle") latest.workspace.draft.endContextMenuOperation(owner);
    }
  }
  return { state, getMenu, run, header: header && !("error" in header) ? header : null, runHeader,
    confirm: () => executor.confirm(), cancel: () => executor.cancel() };
}
