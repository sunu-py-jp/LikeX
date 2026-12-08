"use client";

import {
  Fragment,
  memo,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
} from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  Copy,
  Ellipsis,
  FolderInput,
  FolderOpen,
  Info,
  Loader2,
  Pencil,
  RefreshCw,
  Scissors,
  Star,
  Trash2,
  Unlink,
  Upload,
} from "lucide-react";
import { ContextMenu, DropdownMenu } from "./explorer-overlays";
import { mergeExplorerClasses } from "./explorer-classnames";
import { useExplorer, useExplorerFields } from "../state/explorer-context";
import { useExplorerSearchDemand } from "../state/use-explorer-search-demand";
import { useExplorerVirtualList } from "../state/use-explorer-virtual-list";
import { getEntryIndex } from "../model/entry-index";
import { shortcutAriaKeys, shortcutLabel } from "../model/keyboard";
import { FileIcon, FileThumbnail } from "./explorer-file-icon";
import { ExplorerPendingImportCard, ExplorerPendingImportRow } from "./explorer-import-preview";
import {
  ExplorerEntryName,
  useEntryRenameDelay,
  useRenameMenuFocus,
} from "./explorer-entry-name";
import { useExplorerTheme } from "./explorer-theme";
import { useExplorerDom } from "./explorer-dom-context";
import { ExplorerBackgroundMenu } from "./explorer-background-menu";
import { ExplorerEmptyState } from "./explorer-empty-state";
import { ExplorerSearchResult } from "./explorer-search-result";
import { ExplorerColumnResizer, useExplorerColumnResize } from "./explorer-column-resizer";
import { DEFAULT_DETAILS_COLUMN_WIDTHS, EXPLORER_DETAILS_COLUMNS, EXPLORER_STANDARD_DETAILS_COLUMNS } from "../model/column-size";
import { formatExplorerPath } from "../model/path";
import { matchExplorerExternalDropTypes } from "../model/external-drop";
import { ExplorerCustomMenuItems } from "./explorer-custom-menu-items";
import type { ExplorerCustomMenu } from "../state/use-explorer-context-menu";
import { useMenuActionHandoff } from "./use-menu-action-handoff";
import { preserveNativeContextMenu } from "./explorer-menu-target";
import {
  formatSize,
  getEntryPath,
  entryExtension,
  formatEntryDate,
} from "../model/entries";
import type { ExplorerEntry as Entry } from "../model/draft";
import { isExplorerRenameEnabled, matchesExplorerSelectionKind, type ExplorerViewMode } from "../model/config";
import { FAVORITES, RECENT } from "../state/view-state";
import { useExplorerOperationDenials } from "../state/use-explorer-operation-denials";
import {
  buttonClass,
  iconButtonClass,
  menuContentClass,
  menuItemClass,
  menuSeparatorClass,
} from "./explorer-controls";

const checkboxClass =
  "lxe:size-3.5 lxe:shrink-0 lxe:cursor-pointer lxe:rounded-sm lxe:accent-[var(--explorer-accent)] lxe:focus-visible:outline-2 lxe:focus-visible:outline-offset-2 lxe:focus-visible:outline-[var(--explorer-accent)]";
const headerCellClass =
  "lxe:relative lxe:h-8 lxe:border-b lxe:border-[var(--explorer-border)] lxe:px-3 lxe:text-left lxe:text-xs lxe:font-normal lxe:text-[var(--explorer-muted)] lxe:[&+th]:border-l";

type Features = ReturnType<typeof useExplorer>["features"];

function hasEntryMenu(entry: Entry, features: Features, canEditFavorites: boolean, searching = false) {
  return (
    entry.kind === "folder" ||
    (features.search && searching) ||
    features.preview ||
    features.details ||
    features.copy ||
    features.move ||
    isExplorerRenameEnabled(features, entry.kind) ||
    canEditFavorites ||
    features.delete ||
    features.download
  );
}

function EntryMenuItems({
  entry,
  context = false,
  onRename,
  customItems,
  singleTarget = false,
}: {
  entry: Entry;
  context?: boolean;
  onRename: (ids: string[]) => void;
  customItems?: ReactElement;
  singleTarget?: boolean;
}) {
  const {
    selected,
    disabled,
    features,
    query,
    openEntry,
    openContainingFolder,
    showModal,
    setDetailId,
    copyToClipboard,
    act,
    download,
    externalDownload,
    busy,
    canEditFavorites,
    uiOptions,
    folderLoadingEnabled,
    loadFolderTree,
    fileActivationEnabled,
    selectedEntries,
    getLinkId,
    refreshLinkedFolder,
  } = useExplorerFields("selected", "disabled", "features", "query", "openEntry", "openContainingFolder", "showModal", "setDetailId", "copyToClipboard", "act", "download", "externalDownload", "busy", "canEditFavorites", "uiOptions", "folderLoadingEnabled", "loadFolderTree", "fileActivationEnabled", "selectedEntries", "getLinkId", "refreshLinkedFolder");
  const own = useMemo(() => [entry.id], [entry.id]);
  const acrossSelection = context && !singleTarget && selected.includes(entry.id);
  const ids = acrossSelection ? selected : own;
  // A folder listed by a link's source: the link itself, or a folder shown inside it.
  const linkedFolder = entry.kind === "folder" && (entry.linked || !!getLinkId(entry.parent));
  // Removing links takes them out of the listing; what they lead to stays.
  const unlinking = (acrossSelection ? selectedEntries : [entry]).every(target => target.linked);
  // Asked only for the operations this menu offers. Opening a file is refused only where it opens
  // the preview; a folder or an activated file is not previewed.
  const refused = useExplorerOperationDenials({
    copy: features.copy ? ids : undefined,
    move: features.move ? ids : undefined,
    delete: features.delete ? ids : undefined,
    rename: isExplorerRenameEnabled(features, entry.kind) ? own : undefined,
    favorite: canEditFavorites ? own : undefined,
    download: features.download ? own : undefined,
    preview: entry.kind === "file" && features.preview && !fileActivationEnabled ? own : undefined,
  });
  const Item = context ? ContextMenu.Item : DropdownMenu.Item;
  const Separator = context ? ContextMenu.Separator : DropdownMenu.Separator;
  const shortcutClass = "lxe:ml-auto lxe:pl-5 lxe:text-xs lxe:text-[var(--explorer-muted)]";
  const groups = [
    [
      (entry.kind === "folder" || features.preview) && (
        <Item
          key="open"
          aria-keyshortcuts={shortcutAriaKeys("open")}
          className={menuItemClass}
          disabled={!!refused.preview}
          onSelect={() => openEntry(entry)}
        >
          <FolderOpen />
          開く{context && <span className={shortcutClass}>{shortcutLabel("open")}</span>}
        </Item>
      ),
      !singleTarget && features.search && Boolean(query) && entry.kind === "file" && (
        <Item key="open-containing-folder" className={menuItemClass} onSelect={() => openContainingFolder(entry)}>
          <FolderInput />フォルダを開く
        </Item>
      ),
      folderLoadingEnabled && uiOptions.loadFolderAction && entry.kind === "folder" && !linkedFolder && (
        <Item key="load-subtree" className={menuItemClass} disabled={busy} onSelect={() => { void loadFolderTree(entry.id); }}>
          <FolderOpen />配下を読み込む
        </Item>
      ),
      linkedFolder && (
        <Item key="refresh-linked" className={menuItemClass} disabled={busy} onSelect={() => { void refreshLinkedFolder(entry.id); }}>
          <RefreshCw />最新の状態に更新
        </Item>
      ),
      features.details && (
        <Item
          key="details"
          className={menuItemClass}
          onSelect={() => setDetailId(entry.id)}
        >
          <Info />
          詳細を表示
        </Item>
      ),
    ],
    [
      features.copy && (
        <Item
          key="copy"
          aria-keyshortcuts={shortcutAriaKeys("copy")}
          className={menuItemClass}
          disabled={disabled || !!refused.copy}
          onSelect={() => copyToClipboard("copy", ids)}
        >
          <Copy />
          コピー{context && <span className={shortcutClass}>{shortcutLabel("copy")}</span>}
        </Item>
      ),
      features.move && (
        <Item
          key="cut"
          aria-keyshortcuts={shortcutAriaKeys("cut")}
          className={menuItemClass}
          disabled={disabled || !!refused.move}
          onSelect={() => copyToClipboard("move", ids)}
        >
          <Scissors />
          切り取り{context && <span className={shortcutClass}>{shortcutLabel("cut")}</span>}
        </Item>
      ),
      features.move && (
        <Item
          key="move"
          className={menuItemClass}
          disabled={disabled || !!refused.move}
          onSelect={() => showModal("move", ids)}
        >
          <FolderInput />
          移動先を選択
        </Item>
      ),
      features.copy && (
        <Item
          key="copy-to"
          className={menuItemClass}
          disabled={disabled || !!refused.copy}
          onSelect={() => showModal("copy", ids)}
        >
          <Copy />
          コピー先を選択
        </Item>
      ),
      isExplorerRenameEnabled(features, entry.kind) && (
        <Item
          key="rename"
          aria-keyshortcuts={shortcutAriaKeys("rename")}
          className={menuItemClass}
          disabled={disabled || ids.length !== 1 || !!refused.rename}
          onSelect={() => onRename([entry.id])}
        >
          <Pencil />
          名前を変更{context && <span className={shortcutClass}>{shortcutLabel("rename")}</span>}
        </Item>
      ),
      canEditFavorites && (
        <Item
          key="favorite"
          className={menuItemClass}
          disabled={disabled || !!refused.favorite}
          onSelect={() =>
            act(
              "favorite",
              [entry.id],
              {},
              entry.favorite
                ? "お気に入りから外しました"
                : "お気に入りに追加しました",
            )
          }
        >
          <Star />
          {entry.favorite ? "お気に入りから外す" : "お気に入りに追加"}
        </Item>
      ),
      features.download && (
        <Item
          key="download"
          className={menuItemClass}
          disabled={!!refused.download}
          onSelect={() => download(entry)}
        >
          <ArrowDownToLine />
          {entry.kind === "folder" && !externalDownload ? "ZIPでダウンロード" : "ダウンロード"}
        </Item>
      ),
    ],
    [customItems],
    [
      features.delete && (
        <Item
          key="delete"
          aria-keyshortcuts={shortcutAriaKeys("delete")}
          className={`${menuItemClass} lxe:text-[var(--explorer-danger)]`}
          disabled={disabled || !!refused.delete}
          onSelect={() => showModal("delete", ids)}
        >
          {unlinking ? <Unlink /> : <Trash2 />}
          {unlinking ? "リンクを解除" : "削除"}{context && <span className={shortcutClass}>{shortcutLabel("delete")}</span>}
        </Item>
      ),
    ],
  ]
    .map((group) => group.filter(Boolean))
    .filter((group) => group.length);
  return groups.map((items, index) => (
    <Fragment key={index}>
      {index > 0 && <Separator className={menuSeparatorClass} />}
      {items}
    </Fragment>
  ));
}

export function EntryContext({
  entry,
  children,
  onOpenChange,
  source = "list",
}: {
  entry: Entry;
  children: ReactElement;
  onOpenChange?: (open: boolean) => void;
  source?: "list" | "tree";
}) {
  const theme = useExplorerTheme();
  const { portalContainer } = useExplorerDom();
  const renameMenuFocus = useRenameMenuFocus(source);
  const actionHandoff = useMenuActionHandoff();
  const { instanceId, features, query, uiOptions, canEditFavorites, hasCustomContextMenu, getCustomContextMenu } = useExplorerFields("instanceId", "features", "query", "uiOptions", "canEditFavorites", "hasCustomContextMenu", "getCustomContextMenu");
  const [customMenu, setCustomMenu] = useState<ExplorerCustomMenu | null>(null);
  const [open, setOpen] = useState(false);
  const hasBuiltins = hasEntryMenu(entry, features, canEditFavorites, source !== "tree" && Boolean(query));
  if (!uiOptions.contextMenu || (!hasBuiltins && !hasCustomContextMenu)) return children;
  return (
    <ContextMenu.Root open={open} onOpenChange={nextOpen => {
      const menu = nextOpen ? getCustomContextMenu(entry, source === "tree" ? [entry.id] : undefined) : customMenu;
      if (nextOpen) setCustomMenu(menu);
      const allowed = nextOpen && (hasBuiltins || !!menu?.items.length);
      actionHandoff.onOpenChange(allowed);
      setOpen(allowed);
      onOpenChange?.(allowed);
    }}>
      <ContextMenu.Trigger asChild onContextMenuCapture={preserveNativeContextMenu}>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal container={portalContainer}>
        <ContextMenu.Content
          data-explorer-portal={instanceId}
          style={theme}
          className={`${menuContentClass} lxe:min-w-60`}
          collisionPadding={8}
          onCloseAutoFocus={event => {
            actionHandoff.onCloseAutoFocus(event);
            if (!event.defaultPrevented) renameMenuFocus.onCloseAutoFocus(event);
          }}
        >
          <EntryMenuItems
            entry={entry}
            context
            singleTarget={source === "tree"}
            onRename={renameMenuFocus.startRename}
            customItems={customMenu?.items.length ? (
              <ExplorerCustomMenuItems key="custom" menu={customMenu} defer={actionHandoff.defer} />
            ) : undefined}
          />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

function RowActions({ entry, onOpenChange }: { entry: Entry; onOpenChange?: (open: boolean) => void }) {
  const theme = useExplorerTheme();
  const { portalContainer } = useExplorerDom();
  const renameMenuFocus = useRenameMenuFocus();
  const { instanceId, disabled, act, features, query, uiOptions, canEditFavorites } = useExplorerFields("instanceId", "disabled", "act", "features", "query", "uiOptions", "canEditFavorites");
  const showMenu = uiOptions.rowActions && hasEntryMenu(entry, features, canEditFavorites, Boolean(query));
  const refusedFavorite = useFavoriteRefusal(entry, canEditFavorites);
  if (!canEditFavorites && !showMenu) return null;
  return (
    <div className="lxe:flex lxe:items-center lxe:justify-end lxe:gap-0.5">
      {canEditFavorites && (
        <button
          type="button"
          aria-label={
            entry.favorite ? "お気に入りから外す" : "お気に入りに追加"
          }
          disabled={disabled || !!refusedFavorite}
          title={refusedFavorite}
          className={mergeExplorerClasses(
            iconButtonClass,
            "lxe:size-7",
            entry.favorite
              ? "lxe:text-[var(--explorer-folder)] lxe:[&_svg]:fill-[var(--explorer-folder)]"
              : "lxe:text-[var(--explorer-muted)]",
          )}
          onClick={() =>
            act(
              "favorite",
              [entry.id],
              {},
              entry.favorite
                ? "お気に入りから外しました"
                : "お気に入りに追加しました",
            )
          }
        >
          <Star size={15} />
        </button>
      )}
      {showMenu && (
        <DropdownMenu.Root onOpenChange={onOpenChange}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className={mergeExplorerClasses(iconButtonClass, "lxe:size-7")}
              aria-label={`${entry.name}の操作`}
            >
              <Ellipsis size={18} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal container={portalContainer}>
            <DropdownMenu.Content
              data-explorer-portal={instanceId}
              style={theme}
              className={`${menuContentClass} lxe:min-w-52`}
              align="end"
              sideOffset={4}
              collisionPadding={8}
              onCloseAutoFocus={renameMenuFocus.onCloseAutoFocus}
            >
              <EntryMenuItems
                entry={entry}
                onRename={renameMenuFocus.startRename}
              />
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </div>
  );
}

/** The reason the host refuses to change this entry's favorite state, where favorites can be edited. */
function useFavoriteRefusal(entry: Entry, enabled: boolean) {
  const own = useMemo(() => [entry.id], [entry.id]);
  return useExplorerOperationDenials({ favorite: enabled ? own : undefined }).favorite;
}

function TileFavorite({ entry }: { entry: Entry }) {
  const { disabled, act } = useExplorerFields("disabled", "act");
  const refused = useFavoriteRefusal(entry, true);
  return (
    <button
      type="button"
      className={mergeExplorerClasses(
        iconButtonClass,
        "lxe:ml-auto lxe:size-5",
        entry.favorite
          ? "lxe:text-[var(--explorer-folder)] lxe:[&_svg]:fill-[var(--explorer-folder)]"
          : "lxe:text-[var(--explorer-muted)]",
      )}
      aria-label="お気に入りを切り替え"
      disabled={disabled || !!refused}
      title={refused}
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        act("favorite", [entry.id]);
      }}
    >
      <Star size={15} />
    </button>
  );
}

function SortHeader({
  label,
  field,
}: {
  label: string;
  field: "name" | "updatedAt" | "extension" | "size";
}) {
  const { location, displayedSort, sortBy, canSort } = useExplorerFields("location", "displayedSort", "sortBy", "canSort");
  if (!canSort) return <span className="lxe:block lxe:truncate">{label}</span>;
  return (
    <button
      type="button"
      className="lxe:flex lxe:h-full lxe:w-full lxe:items-center lxe:gap-1.5 lxe:rounded-sm lxe:text-left lxe:outline-offset-[-2px] lxe:focus-visible:outline-2 lxe:focus-visible:outline-[var(--explorer-accent)] lxe:disabled:cursor-default"
      disabled={location === RECENT}
      onClick={() => sortBy(field)}
    >
      <span className="lxe:truncate">{label}</span>
      {displayedSort.key === field && (
        <ArrowDown
          size={13}
          className={`lxe:shrink-0 ${displayedSort.asc ? "lxe:rotate-180" : ""}`}
        />
      )}
    </button>
  );
}

/** Every class is a literal so Tailwind can discover all eight display modes. */
type GridViewMode = Exclude<ExplorerViewMode, "details">;
const gridClasses: Record<GridViewMode, string> = {
  "extra-large":
    "lxe:grid lxe:grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] lxe:gap-3 lxe:p-2",
  large:
    "lxe:grid lxe:grid-cols-[repeat(auto-fill,minmax(min(100%,145px),1fr))] lxe:gap-2 lxe:p-2",
  medium:
    "lxe:grid lxe:grid-cols-[repeat(auto-fill,minmax(min(100%,105px),1fr))] lxe:gap-1 lxe:p-2",
  small:
    "lxe:grid lxe:grid-cols-[repeat(auto-fill,minmax(min(100%,215px),1fr))] lxe:gap-x-3 lxe:p-2",
  list: "lxe:flex lxe:h-full lxe:min-h-40 lxe:flex-col lxe:flex-wrap lxe:content-start lxe:gap-x-4 lxe:px-2 lxe:pt-2",
  tiles:
    "lxe:grid lxe:grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] lxe:gap-x-2.5 lxe:gap-y-1 lxe:p-2",
  content: "lxe:flex lxe:flex-col lxe:px-2",
};
const visualClasses: Record<GridViewMode, string> = {
  "extra-large": "lxe:mb-2 lxe:h-40 lxe:w-full lxe:[&>*]:size-36",
  large: "lxe:mb-2 lxe:h-[86px] lxe:w-full lxe:[&>*]:size-20",
  medium: "lxe:mb-1 lxe:h-12 lxe:w-full lxe:[&>*]:size-11",
  small: "lxe:h-[22px] lxe:w-5 lxe:[&>*]:h-[22px] lxe:[&>*]:w-5",
  list: "lxe:h-[22px] lxe:w-5 lxe:[&>*]:h-[22px] lxe:[&>*]:w-5",
  tiles: "lxe:col-start-1 lxe:row-span-2 lxe:row-start-1 lxe:size-14 lxe:[&>*]:size-[52px]",
  content: "lxe:col-start-1 lxe:row-span-2 lxe:row-start-1 lxe:size-14 lxe:[&>*]:size-[52px]",
};

const mobileDetailColumns = ["name"] as const;

export const ExplorerFileList = memo(function ExplorerFileList() {
  const {
    rootLabel,
    entries,
    navigationEntries,
    visible,
    pendingImportEntries,
    openPendingImportFolder,
    selectedSet,
    activeTabId,
    focusEntryRef,
    revealRequest,
    clipboard,
    disabled,
    busy,
    view,
    defaultColumnWidths,
    compact,
    query,
    searchPending,
    searchHasMore,
    searchLoadingMore,
    searchLoadMoreError,
    loadMoreSearchResults,
    folderPending,
    folderError,
    retryFolder,
    searchResultHits,
    searchResultDetailsHeight,
    searchResultDetailsMaxLines,
    renderSearchResult,
    renderEmptyState,
    emptyStateActions,
    locationInfo,
    searchError,
    retrySearch,
    canSort,
    location,
    special,
    provisionalLocation,
    currentParent,
    dragOver,
    externalDrag,
    hostDropTypes,
    readFile,
    displayedSort,
    setSelected,
    setDragOver,
    setExternalDrag,
    allowDrop,
    drop,
    rowKey,
    startDrag,
    selectEntry,
    openEntry,
    toggleSelect,
    entryId,
    features,
    selectionOptions,
    uiOptions,
    canDrag,
    currentLinkId,
    renamingEntryId,
    previewTrigger,
    fileActivationEnabled,
    canEditFavorites,
  } = useExplorerFields("rootLabel", "entries", "navigationEntries", "visible", "pendingImportEntries", "openPendingImportFolder", "selectedSet", "activeTabId", "focusEntryRef", "revealRequest", "clipboard", "disabled", "busy", "view", "defaultColumnWidths", "compact", "query", "searchPending", "searchHasMore", "searchLoadingMore", "searchLoadMoreError", "loadMoreSearchResults", "folderPending", "folderError", "retryFolder", "searchResultHits", "searchResultDetailsHeight", "searchResultDetailsMaxLines", "renderSearchResult", "renderEmptyState", "emptyStateActions", "locationInfo", "searchError", "retrySearch", "canSort", "location", "special", "provisionalLocation", "currentParent", "dragOver", "externalDrag", "hostDropTypes", "readFile", "displayedSort", "setSelected", "setDragOver", "setExternalDrag", "allowDrop", "drop", "rowKey", "startDrag", "selectEntry", "openEntry", "toggleSelect", "entryId", "features", "selectionOptions", "uiOptions", "canDrag", "renamingEntryId", "previewTrigger", "fileActivationEnabled", "canEditFavorites", "currentLinkId");
  const mobile = useExplorerDom().layout === "mobile";
  const { scheduleRename, cancelPendingRename } = useEntryRenameDelay();
  const suppressNamePreview = useRef(false);
  const horizontal = view === "small" || view === "list";
  const descriptive = view === "tiles" || view === "content";
  const canSelect = selectionOptions.mode !== "none";
  const showCheckboxes = canSelect && selectionOptions.checkboxes;
  const searching = features.search && Boolean(query);
  const detailColumns = mobile ? mobileDetailColumns : searching ? EXPLORER_DETAILS_COLUMNS : EXPLORER_STANDARD_DETAILS_COLUMNS;
  const { setTableElement, ...columnResize } = useExplorerColumnResize(features.resizeColumns && !mobile, defaultColumnWidths, detailColumns);
  const listPending = searchPending || folderPending, listError = searchError || folderError;
  const retryList = searchError ? retrySearch : retryFolder;
  const favoritesLocation = features.favorites && location === FAVORITES;
  const recentLocation = features.recent && location === RECENT;
  const showLocation = !recentLocation && (searching || favoritesLocation);
  const showInlineLocation = showLocation && (mobile || !(searching && view === "details"));
  const showRowMenu = useMemo(() =>
    uiOptions.rowActions &&
    visible.some((entry) => hasEntryMenu(entry, features, canEditFavorites, Boolean(query))), [uiOptions.rowActions, visible, features, canEditFavorites, query]);
  const showActions = canEditFavorites || showRowMenu;
  const columnCount = detailColumns.length + Number(showCheckboxes) + Number(showActions);
  const actionWidth = mobile ? (canEditFavorites && showRowMenu ? 98 : 52) : canEditFavorites && showRowMenu ? 68 : 36;
  const auxiliaryColumnWidth = (showCheckboxes ? mobile ? 44 : 36 : 0) + (showActions ? actionWidth : 0);
  const minimumTableWidth = detailColumns.reduce((total, column) =>
    total + (columnResize.widths[column] ?? DEFAULT_DETAILS_COLUMN_WIDTHS[column]), auxiliaryColumnWidth);
  const showCardControls = showCheckboxes || canEditFavorites;
  const selectable = (entry: Entry) => canSelect && matchesExplorerSelectionKind(entry, selectionOptions.kind);
  const selectableEntries = useMemo(() => canSelect ? visible.filter(entry => matchesExplorerSelectionKind(entry, selectionOptions.kind)) : [],
    [canSelect, visible, selectionOptions.kind]);
  const checked = (entry: Entry) => selectable(entry) && selectedSet.has(entry.id);
  const allVisibleSelected = useMemo(() => selectableEntries.length > 0 && selectableEntries.every(entry => selectedSet.has(entry.id)),
    [selectableEntries, selectedSet]);
  const cutIds = useMemo(() => new Set(clipboard?.action === "move" ? clipboard.ids : []), [clipboard]);
  const entryIndex = useMemo(() => getEntryIndex(entries), [entries]);
  const locationIndex = useMemo(() => getEntryIndex(navigationEntries), [navigationEntries]);
  const parentPath = (entry: Entry) => formatExplorerPath(navigationEntries, entry.parent, locationIndex);
  const hitsById = useMemo(() => new Map(searchResultHits?.map(hit => [hit.entryId, hit]) ?? []), [searchResultHits]);
  const resultDetailsHeight = searchResultHits?.length && (renderSearchResult || searchResultHits.some(hit => hit.snippet || hit.reason))
    ? searchResultDetailsHeight ?? searchResultDetailsMaxLines * 16 + 8 : 0;
  const resultDetails = (entry: Entry, absolute = false) => <ExplorerSearchResult entry={entry} entries={entries} hit={hitsById.get(entry.id)}
    query={query} view={view} selected={checked(entry)} render={renderSearchResult} height={resultDetailsHeight}
    maxLines={searchResultDetailsHeight === undefined ? searchResultDetailsMaxLines : undefined}
    style={absolute ? { position: "absolute", bottom: descriptive ? (compact ? 4 : 8) : horizontal ? 2 : 8,
      left: descriptive ? 80 : horizontal ? 30 : 8, right: 8 } : undefined} />;
  const pendingById = useMemo(() => new Map(pendingImportEntries.map(preview => [preview.entry.id, preview])), [pendingImportEntries]);
  // Only rendering includes staged imports. Selection, menus and host callbacks
  // use committed entries; temporary folders have a separate navigation action.
  const displayedEntries = useMemo(() => pendingImportEntries.length
    ? [...pendingImportEntries.map(preview => preview.entry), ...visible] : visible, [pendingImportEntries, visible]);
  const { enabled: virtualEnabled, scrollRef: scrollContainerRef, items: virtualItems, layout: virtualLayout,
    pin: pinVirtualEntry, contentStyle: virtualContentStyle } = useExplorerVirtualList(displayedEntries, view, compact, showInlineLocation, showCardControls,
    JSON.stringify([activeTabId, String(location), query, displayedSort, view]), renamingEntryId, focusEntryRef, revealRequest, resultDetailsHeight, mobile);
  useExplorerSearchDemand(scrollContainerRef, {
    enabled: searching && searchHasMore && !listPending,
    horizontal: view === "list", count: visible.length,
    contextKey: JSON.stringify([activeTabId, String(location), query, view]),
    loading: searchLoadingMore, error: searchLoadMoreError, loadMore: loadMoreSearchResults,
  });
  const canUpload = !provisionalLocation && (features.uploadFiles || features.uploadFolders);
  /** Dragged files, or a drag that a host element registered through externalDrop. */
  const addsFiles = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes("Files") ||
    matchExplorerExternalDropTypes(hostDropTypes, event.dataTransfer.types).length > 0;
  const acceptsDrop = (event: DragEvent<HTMLElement>) =>
    !provisionalLocation && !busy &&
    (addsFiles(event)
      ? canUpload
      : canDrag && event.dataTransfer.types.includes("application/x-explorer"));
  const isNamePreviewClick = (entry: Entry, event: MouseEvent<HTMLElement>) =>
    !fileActivationEnabled && previewTrigger === "click" &&
    features.preview &&
    entry.kind === "file" &&
    (event.target as Element)
      .closest("[data-explorer-entry-name]")
      ?.getAttribute("data-explorer-entry-name") === entry.id;
  const isMobileNameClick = (entry: Entry, event: MouseEvent<HTMLElement>) =>
    mobile && (entry.kind === "folder" || features.preview || fileActivationEnabled) &&
    (event.target as Element).closest("[data-explorer-entry-name]")?.getAttribute("data-explorer-entry-name") === entry.id;
  const entryEvents = (entry: Entry) => ({
    id: entryId(entry.id),
    "data-explorer-entry": true,
    "data-explorer-entry-id": entry.id,
    tabIndex: 0,
    draggable: canDrag && !disabled && renamingEntryId !== entry.id,
    onPointerDown: () => {
      // Blur may finish a rename before click. That same gesture must not
      // unexpectedly open another file, nor should a drag's trailing click.
      suppressNamePreview.current = Boolean(renamingEntryId);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      cancelPendingRename();
      rowKey(event, entry);
    },
    onClick: (event: MouseEvent<HTMLElement>) => {
      const previewName = isNamePreviewClick(entry, event) || isMobileNameClick(entry, event);
      if (previewName) cancelPendingRename();
      else scheduleRename(entry, event);
      selectEntry(entry, event);
      if (
        previewName &&
        !disabled &&
        !busy &&
        !renamingEntryId &&
        !suppressNamePreview.current &&
        !event.defaultPrevented &&
        event.button === 0 &&
        event.detail === 1 &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey
      )
        openEntry(entry);
    },
    onDoubleClick: (event: MouseEvent<HTMLElement>) => {
      cancelPendingRename();
      // The first click on the name already opened this file.
      if (isNamePreviewClick(entry, event) || isMobileNameClick(entry, event)) return;
      if (entry.kind === "folder" || features.preview || fileActivationEnabled) openEntry(entry);
    },
    onContextMenu:
      uiOptions.contextMenu && canSelect
        ? () => {
            cancelPendingRename();
            if (!checked(entry)) setSelected([entry.id]);
          }
        : undefined,
    onDragStart:
      canDrag && renamingEntryId !== entry.id
        ? (event: DragEvent<HTMLElement>) => {
            cancelPendingRename();
            startDrag(event, entry);
          }
        : undefined,
    onDragOver:
      entry.kind === "folder" && (canDrag || canUpload)
        ? (event: DragEvent<HTMLElement>) => {
            if (acceptsDrop(event)) allowDrop(event, entry.id);
          }
        : undefined,
    onDrop:
      entry.kind === "folder" && (canDrag || canUpload)
        ? (event: DragEvent<HTMLElement>) => {
            if (acceptsDrop(event)) drop(event, entry.id);
          }
        : undefined,
  });
  const entryStateClass = (entry: Entry) =>
    [
      "lxe:outline-offset-[-2px] lxe:focus-visible:outline-2 lxe:focus-visible:outline-[var(--explorer-accent)]",
      checked(entry)
        ? "lxe:bg-[var(--explorer-selection)]"
        : "lxe:hover:bg-[var(--explorer-hover)]",
      (canDrag || canUpload) && dragOver === entry.id
        ? "lxe:outline lxe:outline-[var(--explorer-accent)] lxe:bg-[var(--explorer-selection)]"
        : "",
      features.move &&
      clipboard?.action === "move" &&
      cutIds.has(entry.id)
        ? "lxe:opacity-45"
        : "",
    ].join(" ");
  const rowHeightClass = mobile ? "lxe:h-11" : compact ? "lxe:h-7" : "lxe:h-9";
  const cellClass = `${rowHeightClass} lxe:truncate lxe:px-3 lxe:text-xs lxe:text-[var(--explorer-muted)]`;
  const cardClassName = `lxe:group lxe:relative lxe:min-w-0 lxe:cursor-default lxe:overflow-hidden lxe:rounded-sm lxe:border lxe:border-transparent ${horizontal ? `lxe:flex lxe:shrink-0 lxe:items-center lxe:gap-2 lxe:px-1.5 lxe:py-0.5 ${rowHeightClass} ${view === "list" ? "lxe:w-[230px]" : ""}` : descriptive ? `lxe:grid lxe:items-center lxe:gap-x-3 lxe:px-2.5 ${compact ? "lxe:py-1" : "lxe:py-2"} ${view === "content" ? `lxe:min-h-16 ${mobile ? "lxe:grid-cols-[56px_minmax(0,1fr)_80px]" : "lxe:grid-cols-[56px_minmax(100px,1fr)_110px]"} lxe:grid-rows-2 lxe:rounded-none lxe:border-b-[var(--explorer-border)]` : "lxe:min-h-[72px] lxe:grid-cols-[56px_minmax(0,1fr)] lxe:grid-rows-2"}` : `lxe:flex lxe:flex-col lxe:items-center lxe:px-2 lxe:pb-2 ${showCardControls ? mobile ? "lxe:pt-12" : "lxe:pt-4" : "lxe:pt-2"}`}`;

  return (
    <section
      className="lxe:flex lxe:min-h-0 lxe:min-w-0 lxe:flex-1 lxe:flex-col lxe:bg-[var(--explorer-background)]"
      data-explorer-file-list=""
      aria-label="ファイル一覧"
      aria-busy={listPending || provisionalLocation || pendingImportEntries.length > 0}
      onFocusCapture={(event) => pinVirtualEntry("focus", (event.target as Element).closest<HTMLElement>("[data-explorer-entry-id]")?.dataset.explorerEntryId ?? null)}
      onBlurCapture={(event) => pinVirtualEntry("focus", (event.relatedTarget as Element | null)?.closest?.<HTMLElement>("[data-explorer-entry-id]")?.dataset.explorerEntryId ?? null)}
      onDragEndCapture={() => pinVirtualEntry("drag", null)}
      onDragStartCapture={(event) => {
        pinVirtualEntry("drag", (event.target as Element).closest<HTMLElement>("[data-explorer-entry-id]")?.dataset.explorerEntryId ?? null);
        cancelPendingRename();
        suppressNamePreview.current = true;
      }}
      onContextMenuCapture={cancelPendingRename}
    >
      {listError && visible.length > 0 && <div role="alert"
        className="lxe:flex lxe:shrink-0 lxe:items-center lxe:gap-2 lxe:border-b lxe:border-[var(--explorer-border)] lxe:px-3 lxe:py-2 lxe:text-xs lxe:text-[var(--explorer-danger)]">
        <p className="lxe:m-0 lxe:min-w-0 lxe:flex-1 lxe:truncate" title={listError}>
          {searchError ? "検索が途中で終了しました。" : "フォルダを読み込めませんでした。"}取得済みの{visible.length}件を表示しています。{listError}
        </p>
        <button type="button" className={buttonClass} onClick={retryList}>再試行</button>
      </div>}
      <ExplorerBackgroundMenu><div
        ref={scrollContainerRef}
        data-explorer-scroll-container=""
        data-explorer-drag-scroll="both"
        data-explorer-virtualized={virtualEnabled || undefined}
        className={`lxe:relative lxe:min-h-0 lxe:flex-1 lxe:overflow-auto lxe:px-2 lxe:pb-3 lxe:[scrollbar-width:thin] ${(canDrag || canUpload) && dragOver === currentParent ? "lxe:ring-2 lxe:ring-[var(--explorer-accent)] lxe:ring-inset" : ""}`}
        onClick={(event) => {
          // Portal menu clicks bubble through React; they are not empty list space.
          if (
            !(event.target as HTMLElement).closest(
              "[data-explorer-entry],button,input,select,[role='checkbox'],[role='separator'],[role^='menuitem']",
            )
          ) {
            setSelected([]);
            // Empty space must also become a paste/keyboard target, including
            // after leaving a search field or opening an empty folder.
            event.currentTarget.closest<HTMLElement>("[data-explorer-root]")?.focus({ preventScroll: true });
          }
        }}
        onDragOver={(event) => {
          if (special || !acceptsDrop(event)) return;
          // The overlay invites a drop, so it is shown only where the folder takes one.
          if (allowDrop(event, currentParent) && canUpload && addsFiles(event)) setExternalDrag(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) {
            setDragOver(null);
            setExternalDrag(false);
          }
        }}
        onDrop={(event) => {
          if (!special && acceptsDrop(event)) drop(event, currentParent);
        }}
      >
        {canUpload && externalDrag && (
          <div className="lxe:pointer-events-none lxe:sticky lxe:top-1/3 lxe:z-20 lxe:mx-auto lxe:-mb-24 lxe:flex lxe:w-[min(390px,90%)] lxe:flex-wrap lxe:items-center lxe:justify-center lxe:gap-2 lxe:rounded-md lxe:border lxe:border-[var(--explorer-accent)] lxe:bg-[var(--explorer-selection)] lxe:p-5 lxe:text-[var(--explorer-foreground)] lxe:shadow-lg">
            <Upload size={24} />
            <strong className="lxe:text-sm lxe:font-medium">
              ここにドロップして追加
            </strong>
            <span className="lxe:w-full lxe:text-center lxe:text-xs">
              {currentLinkId ? "リンク先にすぐ追加されます" : "保存するまで、この画面で保持します"}
            </span>
          </div>
        )}
        {((listPending || listError) && !visible.length) || !displayedEntries.length ? ((provisionalLocation || searchHasMore) && !listPending && !listError ? null :
          <ExplorerEmptyState
            reason={searching ? "search" : favoritesLocation ? "favorites" : recentLocation ? "recent" : "folder"}
            location={locationInfo} query={query} disabled={disabled} actions={emptyStateActions}
            pending={listPending ? folderPending ? "folder" : "search" : undefined}
            error={listError} errorKind={folderError ? "folder" : "search"} retry={retryList}
            canEditFavorites={canEditFavorites} render={renderEmptyState}
          />
        ) : view === "details" ? (
          <table
            ref={setTableElement}
            aria-rowcount={virtualEnabled ? displayedEntries.length + 1 : undefined}
            className="lxe:w-full lxe:table-fixed lxe:border-separate lxe:border-spacing-0 lxe:text-sm"
            style={{
              minWidth: mobile ? 0 : minimumTableWidth,
              width: mobile || columnResize.totalWidth === undefined ? undefined : columnResize.totalWidth + auxiliaryColumnWidth,
            }}
          >
            <colgroup>
              {showCheckboxes && <col style={{ width: mobile ? 44 : 36 }} />}
              {detailColumns.map(column => <col key={column} style={{ width: mobile ? undefined : columnResize.widths[column] }} />)}
              {showActions && <col style={{ width: actionWidth }} />}
            </colgroup>
            <thead className="lxe:sticky lxe:top-0 lxe:z-10 lxe:bg-[var(--explorer-background)]">
              <tr>
                {showCheckboxes && (
                  <th className={`${headerCellClass} lxe:w-9 lxe:px-2`}>
                    {selectionOptions.mode === "multiple" ? (
                      <input
                        type="checkbox"
                        className={checkboxClass}
                        checked={allVisibleSelected}
                        disabled={!selectableEntries.length}
                        onChange={(event) =>
                          setSelected(
                            event.target.checked
                              ? selectableEntries.map((entry) => entry.id)
                              : [],
                          )
                        }
                        aria-label="表示中の項目をすべて選択"
                      />
                    ) : (
                      <span className="lxe:sr-only">選択</span>
                    )}
                  </th>
                )}
                <th
                  className={headerCellClass}
                  data-explorer-column="name"
                  aria-sort={
                    !canSort
                      ? undefined
                      : displayedSort.key === "name"
                        ? displayedSort.asc
                          ? "ascending"
                          : "descending"
                        : "none"
                  }
                >
                  <SortHeader field="name" label="名前" />
                  {!mobile && <ExplorerColumnResizer resize={columnResize} column="name" label="名前" />}
                </th>
                {!mobile && <>
                {searching && <th className={headerCellClass} data-explorer-column="location">
                  <span className="lxe:block lxe:truncate">場所</span>
                  <ExplorerColumnResizer resize={columnResize} column="location" label="場所" />
                </th>}
                <th
                  className={headerCellClass}
                  data-explorer-column="updatedAt"
                  aria-sort={
                    !canSort
                      ? undefined
                      : displayedSort.key === "updatedAt"
                        ? displayedSort.asc
                          ? "ascending"
                          : "descending"
                        : "none"
                  }
                >
                  <SortHeader field="updatedAt" label="更新日時" />
                  <ExplorerColumnResizer resize={columnResize} column="updatedAt" label="更新日時" />
                </th>
                <th
                  className={headerCellClass}
                  data-explorer-column="extension"
                  aria-sort={
                    !canSort
                      ? undefined
                      : displayedSort.key === "extension"
                        ? displayedSort.asc ? "ascending" : "descending"
                        : "none"
                  }
                >
                  <SortHeader field="extension" label="拡張子" />
                  <ExplorerColumnResizer resize={columnResize} column="extension" label="拡張子" />
                </th>
                <th
                  className={headerCellClass}
                  data-explorer-column="size"
                  aria-sort={
                    !canSort
                      ? undefined
                      : displayedSort.key === "size"
                        ? displayedSort.asc
                          ? "ascending"
                          : "descending"
                        : "none"
                  }
                >
                  <SortHeader field="size" label="サイズ" />
                  <ExplorerColumnResizer resize={columnResize} column="size" label="サイズ" />
                </th>
                </>}
                {showActions && (
                  <th className={`${headerCellClass} lxe:px-1`}>
                    <span className="lxe:sr-only">操作</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {virtualItems.map(({ entry, index }, position) => (
                <Fragment key={entry.id}>
                {virtualEnabled && index > (virtualItems[position - 1]?.index ?? -1) + 1 && (
                  <tr aria-hidden="true"><td colSpan={columnCount} style={{ height: (index - (virtualItems[position - 1]?.index ?? -1) - 1) * virtualLayout.rowHeight, padding: 0, border: 0 }} /></tr>
                )}
                {pendingById.has(entry.id) ? (
                  <ExplorerPendingImportRow preview={pendingById.get(entry.id)!} rowIndex={index + 2}
                    style={virtualEnabled ? { height: virtualLayout.rowHeight } : undefined}
                    location={searching ? parentPath(entry) : undefined}
                    compact={compact} mobile={mobile} showCheckboxes={showCheckboxes} showActions={showActions} onOpenFolder={openPendingImportFolder} />
                ) : <EntryContext entry={entry} onOpenChange={open => pinVirtualEntry("menu", open ? entry.id : null)}>
                  <tr
                    {...entryEvents(entry)}
                    aria-rowindex={index + 2}
                    style={virtualEnabled ? { height: virtualLayout.rowHeight } : undefined}
                    aria-selected={selectable(entry) ? checked(entry) : undefined}
                    className={`lxe:group lxe:cursor-default ${entryStateClass(entry)}`}
                  >
                    {showCheckboxes && (
                      <td
                        className={`${rowHeightClass} lxe:px-2`}
                        onClick={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => event.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          className={checkboxClass}
                          checked={checked(entry)}
                          disabled={!selectable(entry)}
                          onChange={() => toggleSelect(entry.id)}
                          aria-label={`${entry.name}を選択`}
                        />
                      </td>
                    )}
                    <td className={`${rowHeightClass} lxe:px-3`}>
                      <div className="lxe:flex lxe:min-w-0 lxe:items-center lxe:gap-2.5">
                        <FileIcon entry={entry} />
                        <div className="lxe:flex lxe:min-w-0 lxe:flex-1 lxe:flex-col lxe:py-1">
                          <ExplorerEntryName
                            entry={entry}
                            className="lxe:truncate lxe:text-sm"
                          />
                          {resultDetails(entry)}
                          {showInlineLocation && (
                            <small className="lxe:truncate lxe:text-xs lxe:text-[var(--explorer-muted)]">
                              {getEntryPath(entries, entry.parent)
                                .map((item) => item.name)
                                .join(" / ") || rootLabel}
                            </small>
                          )}
                        </div>
                        {features.favorites && entry.favorite === 1 && (
                          <Star
                            className="lxe:shrink-0 lxe:fill-[var(--explorer-folder)] lxe:text-[var(--explorer-folder)]"
                            size={13}
                            role="img"
                            aria-label="お気に入り登録済み"
                          />
                        )}
                      </div>
                    </td>
                    {!mobile && <>
                    {searching && <td className={cellClass} title={parentPath(entry)}>{parentPath(entry)}</td>}
                    <td className={cellClass} title={formatEntryDate(entry.updatedAt)}>{formatEntryDate(entry.updatedAt)}</td>
                    <td className={`${cellClass} lxe:truncate`} title={entryExtension(entry)}>{entryExtension(entry)}</td>
                    <td className={`${cellClass} lxe:tabular-nums`}>
                      {entry.kind === "folder" ? "" : formatSize(entry.size)}
                    </td>
                    </>}
                    {showActions && (
                      <td
                        className={`${rowHeightClass} lxe:px-1`}
                        onClick={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => event.stopPropagation()}
                      >
                        <RowActions entry={entry} onOpenChange={open => pinVirtualEntry("menu", open ? entry.id : null)} />
                      </td>
                    )}
                  </tr>
                </EntryContext>}
                </Fragment>
              ))}
              {virtualEnabled && (virtualItems.at(-1)?.index ?? -1) < displayedEntries.length - 1 && (
                <tr aria-hidden="true"><td colSpan={columnCount} style={{ height: (displayedEntries.length - (virtualItems.at(-1)?.index ?? -1) - 1) * virtualLayout.rowHeight, padding: 0, border: 0 }} /></tr>
              )}
            </tbody>
          </table>
        ) : (
          <div className={`lxe:content-start ${gridClasses[view]}`} style={virtualContentStyle}>
            {virtualItems.map(({ entry, style }) => pendingById.has(entry.id) ? (
              <ExplorerPendingImportCard key={entry.id} preview={pendingById.get(entry.id)!} style={style}
                compact={compact} view={view} className={cardClassName} visualClassName={visualClasses[view]} onOpenFolder={openPendingImportFolder} />
            ) : (
              <EntryContext key={entry.id} entry={entry} onOpenChange={open => pinVirtualEntry("menu", open ? entry.id : null)}>
                <div
                  {...entryEvents(entry)}
                  style={resultDetailsHeight ? { ...style,
                    paddingBottom: resultDetailsHeight + (horizontal ? 2 : descriptive ? (compact ? 4 : 8) : 8),
                    ...(!virtualEnabled && horizontal ? { height: (mobile ? 44 : compact ? 28 : 36) + resultDetailsHeight } : {}),
                    ...(!virtualEnabled && descriptive ? { minHeight: (view === "content" ? 64 : 72) + resultDetailsHeight } : {}),
                  } : style}
                  role="button"
                  aria-label={entry.name}
                  aria-pressed={selectable(entry) ? checked(entry) : undefined}
                  className={mergeExplorerClasses(
                    cardClassName,
                    entryStateClass(entry),
                    renamingEntryId === entry.id && "lxe:z-10 lxe:overflow-visible",
                    horizontal &&
                      renamingEntryId === entry.id &&
                      "lxe:h-auto lxe:min-h-9",
                  )}
                >
                  {!horizontal && !descriptive && showCardControls && (
                    <div
                      className={`lxe:absolute lxe:inset-x-1 lxe:top-1 lxe:z-1 lxe:flex lxe:justify-between ${mobile || checked(entry) ? "lxe:opacity-100" : "lxe:opacity-0 lxe:group-hover:opacity-100 lxe:group-focus-within:opacity-100"}`}
                    >
                      {showCheckboxes && (
                        <span
                          onClick={(event) => event.stopPropagation()}
                          onDoubleClick={(event) => event.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            className={checkboxClass}
                            checked={checked(entry)}
                            disabled={!selectable(entry)}
                            onChange={() => toggleSelect(entry.id)}
                            aria-label={`${entry.name}を選択`}
                          />
                        </span>
                      )}
                      {canEditFavorites && <TileFavorite entry={entry} />}
                    </div>
                  )}
                  <div
                    className={`lxe:flex lxe:shrink-0 lxe:items-center lxe:justify-center ${visualClasses[view]}`}
                  >
                    {uiOptions.thumbnails &&
                    entry.kind === "file" &&
                    /\.(png|jpe?g|gif|webp|avif)$/i.test(entry.name) ? (
                      <FileThumbnail entry={entry} readFile={readFile} />
                    ) : (
                      <FileIcon entry={entry} large />
                    )}
                  </div>
                  <ExplorerEntryName
                    entry={entry}
                    multiline={
                      view === "medium" ||
                      view === "large" ||
                      view === "extra-large"
                    }
                    className={`lxe:min-w-0 lxe:text-sm lxe:font-normal ${horizontal || descriptive ? "lxe:truncate lxe:text-left" : "lxe:line-clamp-2 lxe:w-full lxe:text-center lxe:wrap-anywhere"} ${descriptive ? `lxe:col-start-2 lxe:row-start-1 ${view === "content" ? "lxe:row-span-2" : ""}` : ""} ${descriptive && features.favorites && !canEditFavorites && entry.favorite ? "lxe:pr-4" : ""}`}
                    editorClassName={
                      descriptive ? `col-start-2 row-start-1 ${view === "content" ? "row-span-2" : ""}` : undefined
                    }
                  />
                  {features.favorites && !canEditFavorites && entry.favorite === 1 && (
                    <Star
                      size={13}
                      role="img"
                      aria-label="お気に入り登録済み"
                      className={mergeExplorerClasses(
                        "lxe:fill-[var(--explorer-folder)] lxe:text-[var(--explorer-folder)]",
                        horizontal ? "lxe:ml-auto lxe:shrink-0" : "lxe:absolute lxe:right-1 lxe:top-1",
                      )}
                    />
                  )}
                  {resultDetails(entry, true)}
                  {descriptive && (
                    <p
                      className={`lxe:text-xs lxe:text-[var(--explorer-muted)] ${view === "content" ? "lxe:col-start-3 lxe:row-span-2 lxe:row-start-1 lxe:flex lxe:flex-col-reverse lxe:gap-1.5 lxe:pl-2" : "lxe:col-start-2 lxe:row-start-2"}`}
                    >
                      {entry.kind === "folder"
                        ? `${entryIndex.childrenByParent.get(entry.id)?.length ?? 0} 項目`
                        : formatSize(entry.size)}
                      {view === "content" && (
                        <span>{formatEntryDate(entry.updatedAt)}</span>
                      )}
                    </p>
                  )}
                </div>
              </EntryContext>
            ))}
          </div>
        )}
      </div></ExplorerBackgroundMenu>
      {searching && (searchHasMore || searchLoadingMore || searchLoadMoreError) && <div data-explorer-search-paging=""
        className="lxe:flex lxe:shrink-0 lxe:items-center lxe:gap-2 lxe:border-t lxe:border-[var(--explorer-border)] lxe:px-3 lxe:py-2 lxe:text-xs lxe:text-[var(--explorer-muted)]">
        {searchLoadMoreError ? <p role="alert" className="lxe:m-0 lxe:min-w-0 lxe:flex-1 lxe:text-[var(--explorer-danger)]">
          続きの検索結果を取得できませんでした。取得済みの{visible.length}件を表示しています。{searchLoadMoreError}
        </p> : <span role="status" className="lxe:flex lxe:min-w-0 lxe:flex-1 lxe:items-center lxe:gap-2">
          {searchLoadingMore && <Loader2 size={14} aria-hidden="true" className="lxe:animate-spin lxe:motion-reduce:animate-none" />}
          {searchLoadingMore ? "検索結果を追加取得中…" : `${visible.length}件を表示`}
        </span>}
        <button type="button" className={buttonClass} disabled={searchLoadingMore} onClick={loadMoreSearchResults}>
          {searchLoadMoreError ? "再試行" : "さらに読み込む"}
        </button>
      </div>}
    </section>
  );
});
