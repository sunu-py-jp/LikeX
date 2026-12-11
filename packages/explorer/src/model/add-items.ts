import type { ReactNode } from "react";
import type { ContextMenuResult, MaybePromise, OperationContext } from "../core";
import type { ExplorerContextMenuChange, ExplorerContextMenuContext } from "./context-menu";
import type { ExplorerAddItemSource } from "./events";

export type { ExplorerAddItemPart, ExplorerAddItemSource } from "./events";

/** The folder that receives the addition and the view that offers it. There is no selection and no clicked target. */
export type ExplorerAddItemContext = Readonly<Omit<ExplorerContextMenuContext, "target" | "selectedEntries"> & {
  source: ExplorerAddItemSource;
  /** The folder to add to; "root" for the top of the listing. */
  parentId: string;
}>;

/** A small button at the right end of an addition's row. It stays pressable while the host disables the addition itself. */
export type ExplorerAddItemAction = Readonly<{
  label: string;
  /** Tooltip. */
  title?: string;
  /** For the host's own screen, such as connecting an account. It cannot change the listing. */
  onSelect: (context: ExplorerAddItemContext, operation: OperationContext) => MaybePromise<void>;
}>;

export type ExplorerAddItem = Readonly<{
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  /** Tooltip. On a disabled item it tells the user why. */
  title?: string;
  /** Draw a line before this addition. Where the list starts with it, or a line is already there, none is added. */
  separatorBefore?: boolean;
  /** Return nothing for a host-side action, or a change that is applied like a context-menu result. */
  onSelect: (context: ExplorerAddItemContext, operation: OperationContext) =>
    MaybePromise<ContextMenuResult<ExplorerContextMenuChange> | void>;
  action?: ExplorerAddItemAction;
}>;

/** Runs synchronously, only where there is a folder to add to; keep it cheap and return [] when nothing applies. */
export type ExplorerAddItemProvider = (context: ExplorerAddItemContext) => readonly ExplorerAddItem[];

const invalid = () => new Error("追加項目のID・表示名・処理を正しく指定してください。IDは重複できません");

function plain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function labelled(value: Record<string, unknown>) {
  return typeof value.label === "string" && !!value.label.trim() && typeof value.onSelect === "function" &&
    (value.title === undefined || typeof value.title === "string");
}

/** Copy the visible definition, so a later host mutation cannot replace what a drawn row does. */
export function resolveExplorerAddItems(
  provider: ExplorerAddItemProvider | undefined,
  context: ExplorerAddItemContext,
): readonly ExplorerAddItem[] {
  if (!provider) return [];
  const items: unknown = provider(context);
  if (!Array.isArray(items)) throw new Error("追加項目を配列で返してください");
  const ids = new Set<string>();
  return Object.freeze((items as unknown[]).map(item => {
    if (!plain(item) || typeof item.id !== "string" || !item.id.trim() || ids.has(item.id) || !labelled(item) ||
      (item.disabled !== undefined && typeof item.disabled !== "boolean") ||
      (item.separatorBefore !== undefined && typeof item.separatorBefore !== "boolean") ||
      (item.action !== undefined && (!plain(item.action) || !labelled(item.action)))) throw invalid();
    ids.add(item.id);
    const { action, ...rest } = item as ExplorerAddItem;
    return Object.freeze(action ? { ...rest, action: Object.freeze({ ...action }) } : rest);
  }));
}

/**
 * What the side action is called where its row is not visible beside it: its accessible name,
 * the progress shown while it runs, and the label of its events. "連携" alone does not say what is connected.
 */
export function describeExplorerAddItemAction(item: Pick<ExplorerAddItem, "label" | "action">): string {
  return item.action ? `${item.action.label}（${item.label}）` : item.label;
}
