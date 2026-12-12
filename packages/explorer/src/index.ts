"use client";

export { default, default as Explorer } from "./explorer";
export { ExplorerPopup } from "./explorer-popup";
export { ExplorerPreviewError } from "./ui/explorer-preview-error";
export type { ExplorerPreviewErrorProps } from "./ui/explorer-preview-error";
export { ExplorerPicker, ExplorerPickerDialog } from "./explorer-picker";
export type { ExplorerPickerProps, ExplorerPickerDialogProps, ExplorerPickerHandle, ExplorerPickerConfirmContext } from "./picker-props";
export type {
  ExplorerProps,
  ExplorerSelectedFileMode,
  ExplorerPopupProps,
  ExplorerPopupControls,
  ExplorerPopupOptions,
  ExplorerIconContext,
  ExplorerIconLocation,
  ExplorerIconRenderer,
  ExplorerPreviewContext,
  ExplorerPreviewRenderer,
  ExplorerDetailsPropertyId,
  ExplorerDetailsProperty,
  ExplorerDetailsPropertyContext,
  ExplorerDetailsPropertyProvider,
  ExplorerDetailsMediaContext,
  ExplorerDetailsMediaRenderer,
  ExplorerDetailsAction,
  ExplorerDetailsRenderContext,
  ExplorerDetailsRenderer,
  ExplorerSearchRenderContext,
  ExplorerSearchRenderer,
  ExplorerSearchResultRenderContext,
  ExplorerSearchResultRenderer,
  ExplorerEmptyStateReason,
  ExplorerEmptyStateRenderContext,
  ExplorerEmptyStateRenderer,
} from "./props";
export type { ExplorerItemInfo } from "./model/item-info";
export { resolveExplorerPickerItems } from "./model/picker";
export type { ExplorerPickerKind, ExplorerPickerItem, ExplorerPickerRootItem, ExplorerPickerOptions,
  ExplorerPickerErrorCode, ExplorerPickerResult } from "./model/picker";
export { mergeExplorerFolderEntries } from "./model/folder-loading";
export { mergeExplorerSearchEntries } from "./model/search-entries";
export type { ExplorerFolderLoadRequest, ExplorerFolderLoadContext, ExplorerFolderLoadHandler, ExplorerFolderLoadingOptions,
  ExplorerFolderLoadOptions, ExplorerFolderLoadState, ExplorerFolderLoadEvent } from "./model/folder-loading";
export {
  mergeExplorerLinkedEntries, prepareExplorerLinkedEntries, replaceExplorerLinkedEntries, composeExplorerLinkedPermissions,
  classifyExplorerLinkedAction, classifyExplorerLinkedUpload, describeExplorerLinkedCommand, prepareExplorerLinkedUpload,
} from "./model/linked-folders";
export type {
  ExplorerLinkedFolderLoadRequest, ExplorerLinkedFolderContext, ExplorerLinkedFolderLoadHandler, ExplorerLinkedFoldersOptions,
  ExplorerLinkedOperation, ExplorerLinkedOperations, ExplorerLinkedOperationRequests, ExplorerLinkedUploadFile, ExplorerLinkedOperationEvent,
  ExplorerLinkedCommand, ExplorerLinkedCommandTarget, ExplorerLinkedRequest,
} from "./model/linked-folders";
export { assertExplorerEntryPermissions, findExplorerEntryPermissionDenials, checksForExplorerAction, checksForExplorerChanges, ExplorerOperationDeniedError } from "./model/entry-permissions";
export type {
  ExplorerEntryOperation, ExplorerEntryPermission, ExplorerEntryPermissions, ExplorerEntryPermissionTarget,
  ExplorerEntryPermissionsResolver, ExplorerEntryPermissionCheck, ExplorerEntryPermissionScope,
  ExplorerEntryPermissionDenial, ExplorerEntryPermissionDenials, ExplorerEntryPermissionDenialOptions,
} from "./model/entry-permissions";
export type { ExplorerHandle, ExplorerNotification, ExplorerNotificationDetail, ExplorerNotificationKind } from "./model/notifications";
export type { ExplorerCommandHandle } from "./model/commands";
export type { ExplorerEntryTarget, ExplorerFileTarget, ExplorerShowFileOptions, ExplorerNavigationHandle,
  ExplorerNavigationResult, ExplorerNavigationErrorCode } from "./model/navigation";
export { resolveExplorerContainingFolder } from "./model/navigation";
export type { ExplorerContextMenuContext, ExplorerContextMenuChange, ExplorerContextMenuItem, ExplorerContextMenuPlacement,
  ExplorerContextMenuProvider } from "./model/context-menu";
export type { ExplorerHeaderItem, ExplorerHeaderButton, ExplorerHeaderDropdown, ExplorerHeaderAction, ExplorerHeaderItemPlacement,
  ExplorerHeaderItemContext, ExplorerHeaderItemProvider } from "./model/header-items";
export type { ExplorerAddItem, ExplorerAddItemAction, ExplorerAddItemContext, ExplorerAddItemPart, ExplorerAddItemProvider,
  ExplorerAddItemSource } from "./model/add-items";
export type { ExplorerExternalDropOptions, ExplorerExternalDropContext } from "./model/external-drop";
export type { ContextMenuExecutionMode, ResponsiveLayout, ResolvedResponsiveLayout } from "./core";
export type {
  ExplorerSearchConditions,
  ExplorerSearchHit,
  ExplorerSearchResult,
  ExplorerSearchStream, ExplorerSearchBatch, ExplorerSearchPage, ExplorerSearchResponse,
  ExplorerSearchOptions,
  ExplorerSearchRequest,
  ExplorerSearchContext,
  ExplorerSearchHandler,
} from "./model/search";
export type {
  ExplorerPreviewRequest,
  ExplorerPreviewHandler,
  ExplorerPreviewTrigger,
  ExplorerPreviewResult,
  ExplorerPreviewMode,
  ExplorerPreviewFormat,
  ExplorerPreviewOptions,
  ExplorerPreviewReadContext,
  ExplorerPreviewSourceContext,
  ExplorerPreviewSource,
  ExplorerPreviewSourceResolver,
} from "./model/preview";
export type {
  ExplorerEvent,
  ExplorerEventHandler,
  ExplorerDraftEvent,
  ExplorerChangeInfo,
  ExplorerLocationInfo,
  ExplorerDownloadRequest,
  ExplorerUploadRejectedEvent,
  ExplorerUploadSkippedEvent,
} from "./model/events";
export { ExplorerUploadValidationError, ExplorerUploadConflictError, ExplorerUploadInspectionRequiredError, createExplorerUploadSession } from "./model/upload";
export { EXPLORER_DEFAULT_MAX_VIDEO_DURATION_SECONDS } from "./model/upload-content";
export { EXPLORER_DEFAULT_PDF_INSPECTION_LIMITS } from "./model/pdf-inspection-limits";
export type { ExplorerPdfInspectionLimits } from "./model/pdf-inspection-limits";
export { inspectExplorerUploadFile } from "./inspection/index";
export type {
  ExplorerUploadContentLimitsByExtension, ExplorerUploadContentMetadata, ExplorerUploadContentRejectionReason,
  ExplorerUploadContentExtension, ExplorerUploadContentKind, ExplorerUploadVideoExtension, ExplorerUploadAudioExtension,
  ExplorerUploadInspectFile, ExplorerUploadInspectFileRequest,
} from "./model/upload-content";
export type {
  ExplorerUploadOptions,
  ExplorerUploadConflict,
  ExplorerUploadDecision,
  ExplorerUploadSession,
  ExplorerUploadInvalidFileBehavior,
  ExplorerUploadResult,
  ExplorerImportProgress,
  ExplorerUploadRejection,
  ExplorerUploadRejectionReason,
} from "./model/upload";
export type {
  ExplorerFeature,
  ExplorerFeatures,
  ExplorerOptions,
  ExplorerSelectionMode,
  ExplorerSelectionKind,
  ExplorerSelectionOptions,
  ExplorerUIOptions,
  ExplorerViewMode,
  ExplorerViewOptions,
} from "./model/config";
export type {
  ExplorerEntry,
  ExplorerSavePayload,
  ExplorerAction,
  ExplorerSnapshot,
} from "./model/draft";
export type { ExplorerAttributeValue, ExplorerEntryAttributes } from "./model/attributes";
export { useExplorerDraft } from "./state/use-explorer-draft";
export type { ExplorerSaveHandler, ExplorerRefreshHandler, ExplorerDraftOptions, ExplorerLinkedExecution, SaveHandler, RefreshHandler } from "./state/use-explorer-draft";
export type { ExplorerFileReader, FileReader } from "./model/file-content";
export type {
  ExplorerEditMode,
  ExplorerEditIntent,
  ExplorerEditRequest,
  ExplorerEditContext,
  ExplorerEditResult,
  ExplorerEditHandler,
  ExplorerEditEndReason,
  ExplorerEditModeEvent,
  ExplorerEditState,
} from "./model/edit-session";
export type {
  ExplorerDownloadHandler,
  ExplorerDownloadContext,
  ExplorerDownloadProgress,
  ExplorerDownloadResult,
  ExplorerDownloadItem,
} from "./model/download";
export { defaultExplorerTheme, lightExplorerTheme, darkExplorerTheme } from "./ui/explorer-theme";
export type { ExplorerTheme, ExplorerThemeOptions, ExplorerThemeOverrides, ExplorerColorMode } from "./ui/explorer-theme";

export type { ExplorerDetailsColumn, ExplorerDetailsColumnWidths } from "./model/column-size";
