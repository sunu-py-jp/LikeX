"use client";

import { ChevronDown, FolderOpen, FolderPlus, Loader2, Plus, Search, Upload } from "lucide-react";
import type { ExplorerEmptyStateRenderContext, ExplorerEmptyStateRenderer } from "../props";
import { useExplorerFields } from "../state/explorer-context";
import { useExplorerOperationDenials } from "../state/use-explorer-operation-denials";
import { buttonClass } from "./explorer-controls";
import { ExplorerAddDropdown, useExplorerAddItemsLocked } from "./explorer-add-items";

type EmptyStateProps = Omit<ExplorerEmptyStateRenderContext, "defaultContent"> & {
  pending?: "folder" | "search";
  error?: string | null;
  errorKind?: "folder" | "search";
  retry(): void;
  canEditFavorites: boolean;
  render?: ExplorerEmptyStateRenderer;
};

/**
 * The add button of an empty folder. With additions from the host it opens the same list as the header's
 * add button; without them it stays the single button that starts the first available built-in addition.
 */
function EmptyFolderAdd({ actions, disabled }: Pick<ExplorerEmptyStateRenderContext, "actions" | "disabled">) {
  const { emptyStateAddItems, currentParent } = useExplorerFields("emptyStateAddItems", "currentParent");
  const menu = emptyStateAddItems?.items.length ? emptyStateAddItems : null;
  const refused = useExplorerOperationDenials({ parent: menu ? currentParent : undefined });
  const locked = useExplorerAddItemsLocked(refused.upload);
  if (!menu) {
    const add = actions.addFiles ?? actions.addFolders ?? actions.createFolder;
    return add ? <button type="button" className={buttonClass} disabled={disabled} onClick={add}>
      {actions.addFiles || actions.addFolders ? <Upload size={16} /> : <FolderPlus size={16} />}
      {actions.addFiles ? "追加" : actions.addFolders ? "フォルダを追加" : "フォルダを作成"}
    </button> : null;
  }
  const uploads = !!(actions.addFiles || actions.addFolders);
  return <ExplorerAddDropdown chooseFiles={actions.addFiles} chooseFolder={actions.addFolders} menu={menu} locked={locked} align="center">
    {/* Pressable while anything in its list is: the uploads and the additions are locked separately. */}
    <button type="button" className={buttonClass} data-explorer-add-trigger="" disabled={(!uploads || disabled) && locked} title={refused.upload}>
      {uploads ? <Upload size={16} /> : <Plus size={16} />}追加<ChevronDown size={12} />
    </button>
  </ExplorerAddDropdown>;
}

/** Loading and errors always retain the library's status and retry controls. */
export function ExplorerEmptyState({ reason, location, query, disabled, actions = {},
  pending, error, errorKind, retry, canEditFavorites, render }: EmptyStateProps) {
  const title = pending
    ? pending === "folder" ? "フォルダを読み込んでいます…" : "検索しています…"
    : error
      ? errorKind === "search" ? "検索に失敗しました" : "フォルダを読み込めませんでした"
      : reason === "search" ? "一致するファイルがありません"
        : reason === "favorites" ? "お気に入りはまだありません"
          : reason === "recent" ? "最近更新した項目はありません" : "このフォルダは空です";
  const description = pending
    ? pending === "folder" ? "フォルダの内容を取得しています" : "検索結果を取得しています"
    : error || (reason === "search" ? "別の検索条件で検索してください"
      : reason === "favorites" ? canEditFavorites
        ? "項目を選んで、メニューからお気に入りに追加できます" : "登録済みの項目がここに表示されます"
        : null);
  const Icon = pending ? Loader2 : reason === "search" || error ? Search : FolderOpen;
  const defaultContent = <div role={error ? "alert" : pending ? "status" : undefined}
    className="lxe:flex lxe:h-full lxe:min-h-52 lxe:flex-col lxe:items-center lxe:justify-center lxe:gap-3 lxe:p-6 lxe:text-center">
    <Icon aria-hidden="true" strokeWidth={1.25}
      className={`lxe:size-11 lxe:text-[var(--explorer-muted)] ${pending ? "lxe:animate-spin lxe:motion-reduce:animate-none" : ""}`} />
    <h3 className="lxe:mt-1 lxe:text-base lxe:font-normal">{title}</h3>
    {description && <p className="lxe:text-sm lxe:text-[var(--explorer-muted)]">{description}</p>}
    {!pending && error && <button type="button" className={buttonClass} onClick={retry}>再試行</button>}
    {!pending && !error && reason === "folder" && <EmptyFolderAdd actions={actions} disabled={disabled} />}
  </div>;
  if (pending || error || !render) return defaultContent;
  const custom = render({ reason, location, query, disabled, actions, defaultContent });
  if (custom == null || custom === defaultContent) return defaultContent;
  if (custom === false) return null;
  return <div data-explorer-custom-empty-state className="lxe:h-full lxe:min-h-52"
    onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}
    onCopy={event => event.stopPropagation()} onCut={event => event.stopPropagation()}
    onPaste={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
    {custom}
  </div>;
}
