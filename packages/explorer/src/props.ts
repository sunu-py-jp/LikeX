import type { CSSProperties, InputHTMLAttributes, ReactElement, ReactNode, Ref, RefObject } from "react";
import type { ExplorerEntry as Entry } from "./model/draft";
import type { ExplorerDraftOptions } from "./state/use-explorer-draft";
import type { ExplorerFileReader } from "./model/file-content";
import type { ExplorerColorMode, ExplorerThemeOptions } from "./ui/explorer-theme";
import type { ExplorerOptions, ExplorerViewMode } from "./model/config";
import type { ExplorerItemInfo } from "./model/item-info";
import type { ExplorerPreviewHandler, ExplorerPreviewTrigger, ExplorerPreviewRequest, ExplorerPreviewOptions, ExplorerPreviewSourceResolver } from "./model/preview";
import type { ExplorerEventHandler, ExplorerLocationInfo } from "./model/events";
import type { ExplorerUploadOptions } from "./model/upload";
import type { ExplorerDownloadHandler } from "./model/download";
import type { ExplorerSearchConditions, ExplorerSearchHit, ExplorerSearchHandler, ExplorerSearchOptions } from "./model/search";
import type { ContextMenuExecutionMode, ResponsiveLayout } from "./core";
import type { ExplorerContextMenuProvider } from "./model/context-menu";
import type { ExplorerHeaderItemProvider } from "./model/header-items";
import type { ExplorerAddItemProvider } from "./model/add-items";
import type { ExplorerExternalDropOptions } from "./model/external-drop";
import type { ExplorerHandle } from "./model/notifications";

export type ExplorerIconLocation = "list" | "tree" | "tab" | "destination" | "details" | "preview";

export type ExplorerIconContext = Readonly<{
  entry: ExplorerItemInfo;
  location: ExplorerIconLocation;
  view: ExplorerViewMode;
  selected: boolean;
  expanded: boolean;
  /** Existing icon or thumbnail. Returning null/undefined also uses this fallback. */
  defaultIcon: ReactElement;
}>;

/** Synchronous presentation only. Return a component when hooks or async data are needed. */
export type ExplorerIconRenderer = (
  context: ExplorerIconContext,
) => Exclude<ReactNode, Promise<unknown>>;

export type ExplorerSelectedFileMode = "select" | "preview";

export type ExplorerPreviewContext = Readonly<{
  entry: ExplorerPreviewRequest;
  processing: boolean;
  processingLabel?: string;
  allowDownload: boolean;
  defaultPreview: ReactElement;
}>;
/** Synchronous presentation only. Return a component for hooks or asynchronous UI.
 * Null/undefined use defaultPreview; false renders no preview body. */
export type ExplorerPreviewRenderer = (context: ExplorerPreviewContext) => Exclude<ReactNode, Promise<unknown>>;

/** IDs of the details panel's built-in rows. "favorite" is present only with features.favorites. */
export type ExplorerDetailsPropertyId = "location" | "size" | "createdAt" | "updatedAt" | "favorite";

export type ExplorerDetailsProperty = Readonly<{
  /** Unique in the list. The built-in rows use ExplorerDetailsPropertyId. */
  id: string;
  label: string;
  /** Text, a number or an element. Return a component for a value that is loaded later. */
  value: string | number | ReactElement | null;
}>;

export type ExplorerDetailsPropertyContext = Readonly<{
  entry: ExplorerItemInfo;
  /** The built-in rows, in their order. Filter to hide one, and add your own before or after. */
  defaultProperties: readonly ExplorerDetailsProperty[];
}>;
/** Called while rendering. Return every row to show, in order. */
export type ExplorerDetailsPropertyProvider = (context: ExplorerDetailsPropertyContext) => readonly ExplorerDetailsProperty[];

export type ExplorerDetailsMediaContext = Readonly<{
  entry: ExplorerItemInfo;
  /** The large icon or thumbnail, renderIcon's "details" included. */
  defaultIcon: ReactElement;
  /** The built-in preview of a file (image, PDF, text, table, video), sized for the panel. It reads the file only
   * where it is rendered. Undefined for a folder, and where the preview is turned off or refused. */
  defaultPreview?: ReactElement;
  /** Whether the file may be previewed, or the folder opened. */
  allowPreview: boolean;
  allowDownload: boolean;
}>;
/** Synchronous presentation only. Return a component for hooks or asynchronous UI.
 * Null/undefined use defaultIcon; false hides the area. */
export type ExplorerDetailsMediaRenderer = (context: ExplorerDetailsMediaContext) => Exclude<ReactNode, Promise<unknown>>;

export type ExplorerDetailsAction = Readonly<{
  /** The name of the built-in button, e.g. "プレビュー", "フォルダを開く", "ダウンロード". */
  label: string;
  disabled: boolean;
  /** Why it is disabled, where the host's permissions gave one. */
  reason?: string;
  /** Does nothing while disabled. Opening closes the panel. */
  run(): void;
}>;

export type ExplorerDetailsRenderContext = Readonly<{
  entry: ExplorerItemInfo;
  /** The rows as getDetailsProperties left them. */
  properties: readonly ExplorerDetailsProperty[];
  /** Present where the built-in panel shows the button. */
  actions: Readonly<{ open?: ExplorerDetailsAction; download?: ExplorerDetailsAction }>;
  close(): void;
  /** The name with the open and download buttons. */
  defaultHeader: ReactElement;
  /** The top area as renderDetailsMedia left it; null where it is hidden. */
  defaultMedia: ReactElement | null;
  defaultPropertyList: ReactElement;
  /** All of the above, as the built-in panel shows them. */
  defaultContent: ReactElement;
}>;
/** Replace what the details panel shows. The panel, its close button and its title for readers stay.
 * Synchronous presentation only. Null/undefined use defaultContent; false shows nothing. */
export type ExplorerDetailsRenderer = (context: ExplorerDetailsRenderContext) => Exclude<ReactNode, Promise<unknown>>;

export type ExplorerSearchRenderContext = Readonly<{
  /** Current input, which may not yet be submitted. */
  query: string;
  setQuery(value: string): void;
  conditions: ExplorerSearchConditions;
  /** Merge changed flags into this tab's current input conditions. */
  setConditions(patch: Partial<ExplorerSearchConditions>): void;
  params?: Readonly<Record<string, unknown>>;
  trigger: "input" | "submit";
  /** Initial search (or eager stream) is running. Additional pages use loadingMore. */
  searching: boolean;
  error: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreError: string | null;
  /** Request/retry the next page for this pane. False when unavailable or already pending. */
  loadMoreSearchResults(): boolean;
  submit(): void;
  clear(): void;
  /** Spread onto a custom input to keep focus shortcuts, IME and Enter behavior. */
  inputProps: InputHTMLAttributes<HTMLInputElement> & { ref: RefObject<HTMLInputElement | null> };
  defaultInput: ReactElement;
  /** Optional advanced-conditions menu. Only shown when the host explicitly renders it. */
  defaultOptions: ReactElement;
}>;
/** Return a component to use hooks. Null/undefined uses the standard search; false hides it. */
export type ExplorerSearchRenderer = (context: ExplorerSearchRenderContext) => Exclude<ReactNode, Promise<unknown>>;

export type ExplorerSearchResultRenderContext = Readonly<{
  entry: ExplorerItemInfo;
  hit: ExplorerSearchHit;
  /** Confirmed search text, unaffected by an unsubmitted draft. */
  query: string;
  view: ExplorerViewMode;
  selected: boolean;
  defaultContent: ReactElement;
}>;
/** Override only the supplementary area beneath an external search result's name.
 * Null/undefined uses plain-text snippet/reason; false hides the supplementary content. */
export type ExplorerSearchResultRenderer = (context: ExplorerSearchResultRenderContext) => Exclude<ReactNode, Promise<unknown>>;

export type ExplorerEmptyStateReason = "folder" | "search" | "favorites" | "recent";

export type ExplorerEmptyStateRenderContext = Readonly<{
  reason: ExplorerEmptyStateReason;
  location: ExplorerLocationInfo;
  /** Confirmed search text, unaffected by an unsubmitted draft. */
  query: string;
  /** Temporarily disables actions while a conflicting operation is running. */
  disabled: boolean;
  /** Available only in an ordinary folder without a search, according to readOnly and features.
   * Invoke directly from a user event. Retained callbacks cannot act on another folder or tab. */
  actions: Readonly<{
    addFiles?: () => void;
    addFolders?: () => void;
    createFolder?: () => void;
  }>;
  defaultContent: ReactElement;
}>;
/** Synchronous empty-list presentation, never called for loading or errors.
 * Return a component for hooks. Null/undefined uses defaultContent; false hides it. */
export type ExplorerEmptyStateRenderer = (context: ExplorerEmptyStateRenderContext) => Exclude<ReactNode, Promise<unknown>>;

export type ExplorerProps = ExplorerOptions & Pick<ExplorerDraftOptions, "onSave" | "onRefresh" | "onEditRequest" | "getEntryPermissions" | "onLoadFolder" | "folderLoading" | "linkedFolders"> & {
  /** Read/edit the main pane's draft, navigate/select/preview, and manage host notifications. */
  ref?: Ref<ExplorerHandle>;
  /** Read on mount only. Change the React key to open another workspace. */
  initialEntries: readonly Entry[];
  /** Resolve an opaque content ID for previews and downloads. */
  readFile?: ExplorerFileReader;
  /** Delegate downloads to the host, with progress and an explicit terminal result. */
  onDownloadRequest?: ExplorerDownloadHandler;
  /** Delegate to a host dialog, tab or viewer. Return "default" for the built-in dialog. */
  onPreviewRequest?: ExplorerPreviewHandler;
  /** Override only the dialog body, preserving its close controls and download action. */
  renderPreview?: ExplorerPreviewRenderer;
  /** Resolve a preview variant or media URL, without changing the original file. */
  resolvePreviewSource?: ExplorerPreviewSourceResolver;
  /** Built-in format overrides and PDF iframe configuration. */
  preview?: ExplorerPreviewOptions;
  /** Add single-click preview on file names. Defaults to doubleClick. */
  previewTrigger?: ExplorerPreviewTrigger;
  /** Observe local operations and lifecycle notifications; does not persist or veto them. */
  onEvent?: ExplorerEventHandler;
  /** Observe the main pane's effective selection, including its initial state and metadata updates.
   * Clearing returns []; child-window selections remain available through onEvent. */
  onSelectionChange?: (items: readonly ExplorerItemInfo[]) => void;
  /** Restrictions checked before staging local files. Videos default to a four-hour limit. */
  upload?: ExplorerUploadOptions;
  /** Search on input (default) or submit. Optional debounce applies to external input searches. */
  search?: ExplorerSearchOptions;
  /** Host search returns ranked IDs/hits or streamed batches. With onLoadFolder, { hits, entries } also hydrates uncached entries and ancestors. */
  onSearchRequest?: ExplorerSearchHandler;
  /** Rearrange or replace search controls while keeping the built-in search lifecycle. */
  renderSearch?: ExplorerSearchRenderer;
  /** Customize supplementary content of external hits, including ID-only results. */
  renderSearchResult?: ExplorerSearchResultRenderer;
  /** Customize empty folders, searches, favorites and recent lists. Loading and errors keep their standard UI. */
  renderEmptyState?: ExplorerEmptyStateRenderer;
  /** Append conditional items to entry/background context menus. Prepare changes; do not mutate in the handler. */
  getContextMenuItems?: ExplorerContextMenuProvider;
  /** Add buttons, dropdowns and "…" menu entries to the header. Called while rendering with the current selection;
   * a handler may return a change, applied like a context-menu result. Not affected by ui.contextMenu. */
  getHeaderItems?: ExplorerHeaderItemProvider;
  /** Offer the host's own ways to add something, beside the built-in uploads: in the header's add button, the
   * empty-space menu and the empty folder's add button. Called only where there is a folder to add to. A row may
   * carry a side action that stays pressable while the row itself is disabled, and a line before it. Handlers follow getHeaderItems. */
  getAddItems?: ExplorerAddItemProvider;
  /** Accept drags started by the host's own elements. The registered DataTransfer types are detected like dragged
   * files; on drop, onDrop turns their data into the files to add. Follows the upload switches and limits. */
  externalDrop?: ExplorerExternalDropOptions;
  /** Defaults to block. Confirm permits concurrent edits and asks before applying; reject-if-changed rejects stale results.
   * Applies to context-menu items, header items and additions alike. */
  contextMenuExecutionMode?: ContextMenuExecutionMode;
  /** Override file/folder icons. Null/undefined preserve the default icon or thumbnail. */
  renderIcon?: ExplorerIconRenderer;
  /** Show a component of your own at the top of the details panel, chosen for instance by extension. */
  renderDetailsMedia?: ExplorerDetailsMediaRenderer;
  /** Add, hide and order the rows of the details panel. */
  getDetailsProperties?: ExplorerDetailsPropertyProvider;
  /** Replace what the details panel shows, where the two above are not enough. */
  renderDetails?: ExplorerDetailsRenderer;
  /** Display a spinner on these entries and their ancestors. Live, display-only state:
   * does not lock editing or affect saves/dirty state. Unknown IDs are ignored. */
  processingEntryIds?: readonly string[];
  /** Display-only processing text for the preview. Does not lock file operations. */
  getProcessingLabel?: (entry: ExplorerItemInfo) => string | undefined;
  /** Optional label at the right of the tab bar. Omitted or blank values are hidden. */
  title?: string;
  /** Optional content below the status bar. Strings are plain text; nodes may include interactive UI.
   * Updates while mounted. Pickers display it below their selection controls. */
  footerMessage?: ReactNode;
  /** Display name of the virtual root. Defaults to "ファイル". */
  rootLabel?: string;
  /** Folder path resolved on mount for the first and new tabs. Defaults to "/". */
  defaultPath?: string;
  /** First tab's folder path. Takes precedence over defaultPath; read on mount only. */
  initialPath?: string;
  /** Initial cached file/folder IDs, read once. All must share a folder and obey selection options.
   * Takes precedence over selectedFile (including []); never requests an initial preview. */
  initialSelectedIds?: readonly string[];
  /** File entry ID to select on mount. Without initialPath, opens the file's parent folder. */
  selectedFile?: string;
  /** Select only (default), or also request the built-in/host preview on first display. */
  selectedFileMode?: ExplorerSelectedFileMode;
  onDirtyChange?: (dirty: boolean) => void;
  /** Warn before document unload or explicit popup close while dirty. Defaults to true.
   * SPA navigation and unmount must be guarded by the host using onDirtyChange. */
  warnOnUnsavedChanges?: boolean;
  /** Auto adapts to this Explorer’s width; mobile uses a drawer and touch-sized controls. */
  layout?: ResponsiveLayout;
  className?: string;
  style?: CSSProperties;
  /** Defaults to light (or legacy theme.colorScheme); system follows OS changes. */
  colorMode?: ExplorerColorMode;
  theme?: ExplorerThemeOptions;
  "aria-label"?: string;
};

/** Browser window dimensions and screen coordinates; the browser has final control. */
export type ExplorerPopupOptions = Readonly<{
  width?: number;
  height?: number;
  left?: number;
  top?: number;
}>;

export type ExplorerPopupControls = Readonly<{
  /** Call directly from a user event. An existing window is brought forward. */
  open: (event?: { currentTarget: EventTarget | null }) => boolean;
  close: () => void;
  /** True only after the Explorer has rendered in the new window. */
  isOpen: boolean;
  isOpening: boolean;
  error: string | null;
}>;

/** Separate launcher; Explorer itself remains an embedded view with no mode prop. */
export type ExplorerPopupProps = ExplorerProps & {
  renderTrigger: (controls: ExplorerPopupControls) => Exclude<ReactNode, Promise<unknown>>;
  onOpenChange?: (open: boolean) => void;
  windowOptions?: ExplorerPopupOptions;
};
