import type { ReactNode } from "react";
import type { ContextMenuResult, MaybePromise, OperationContext } from "../core";
import type { ExplorerContextMenuChange, ExplorerContextMenuContext } from "./context-menu";

/** The view when the header was drawn: its selection and location, without a clicked target. */
export type ExplorerHeaderItemContext = Readonly<Omit<ExplorerContextMenuContext, "target">>;

/** One pressable host item: a header button, a dropdown entry or an overflow-menu entry. */
export type ExplorerHeaderAction = Readonly<{
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  /** Tooltip. On a disabled item it tells the user why. */
  title?: string;
  /** Return nothing for a host-side action, or a change that is applied like a context-menu result. */
  onSelect: (context: ExplorerHeaderItemContext, operation: OperationContext) =>
    MaybePromise<ContextMenuResult<ExplorerContextMenuChange> | void>;
}>;

/** "toolbar" (default) is a button after the built-in commands; "menu" is an entry of the "…" menu. */
export type ExplorerHeaderItemPlacement = "toolbar" | "menu";
// `items?: never` and `onSelect?: never` keep the two shapes apart, so that an item with both is a type error
// in a provider's list as well, not only a rejection when the header is drawn.
export type ExplorerHeaderButton = ExplorerHeaderAction & Readonly<{ placement?: ExplorerHeaderItemPlacement; items?: never }>;
/** A toolbar button that opens its own menu. */
export type ExplorerHeaderDropdown = Readonly<{
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  title?: string;
  placement?: "toolbar";
  items: readonly ExplorerHeaderAction[];
  onSelect?: never;
}>;
export type ExplorerHeaderItem = ExplorerHeaderButton | ExplorerHeaderDropdown;

/** Runs synchronously while the header renders; keep it cheap and return [] when nothing applies. */
export type ExplorerHeaderItemProvider = (context: ExplorerHeaderItemContext) => readonly ExplorerHeaderItem[];

export type ExplorerResolvedHeaderItems = Readonly<{
  toolbar: readonly (ExplorerHeaderAction | ExplorerHeaderDropdown)[];
  menu: readonly ExplorerHeaderAction[];
}>;

const invalid = () => new Error("ヘッダー項目のID・表示名・処理・配置を正しく指定してください。IDは重複できません");

function plain(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function common(item: Record<string, unknown>, ids: Set<string>) {
  if (typeof item.id !== "string" || !item.id.trim() || ids.has(item.id) ||
    typeof item.label !== "string" || !item.label.trim() ||
    (item.disabled !== undefined && typeof item.disabled !== "boolean") ||
    (item.title !== undefined && typeof item.title !== "string")) throw invalid();
  ids.add(item.id);
}

function action(item: unknown, ids: Set<string>): ExplorerHeaderAction {
  if (!plain(item) || typeof item.onSelect !== "function" || item.items !== undefined) throw invalid();
  common(item, ids);
  return item as ExplorerHeaderAction;
}

/** Copy the visible definition, so a later host mutation cannot replace what a drawn button does. */
export function resolveExplorerHeaderItems(
  provider: ExplorerHeaderItemProvider | undefined,
  context: ExplorerHeaderItemContext,
): ExplorerResolvedHeaderItems {
  const toolbar: (ExplorerHeaderAction | ExplorerHeaderDropdown)[] = [], menu: ExplorerHeaderAction[] = [];
  if (!provider) return { toolbar, menu };
  const items: unknown = provider(context);
  if (!Array.isArray(items)) throw new Error("ヘッダー項目を配列で返してください");
  // One ID space: events and tests identify a dropdown entry by its own ID.
  const ids = new Set<string>();
  for (const item of items as unknown[]) {
    if (!plain(item)) throw invalid();
    const placement = item.placement ?? "toolbar";
    if (placement !== "toolbar" && placement !== "menu") throw invalid();
    if (item.items === undefined) {
      const { placement: _placement, ...rest } = action(item, ids) as ExplorerHeaderButton;
      void _placement;
      (placement === "menu" ? menu : toolbar).push(Object.freeze(rest));
      continue;
    }
    if (!Array.isArray(item.items) || item.onSelect !== undefined || placement !== "toolbar") throw invalid();
    common(item, ids);
    const children = (item.items as unknown[]).map(child => {
      if (plain(child) && child.placement !== undefined) throw invalid();
      return Object.freeze({ ...action(child, ids) });
    });
    const { placement: _placement, ...rest } = item as ExplorerHeaderDropdown;
    void _placement;
    toolbar.push(Object.freeze({ ...rest, items: Object.freeze(children) }));
  }
  return Object.freeze({ toolbar: Object.freeze(toolbar), menu: Object.freeze(menu) });
}
