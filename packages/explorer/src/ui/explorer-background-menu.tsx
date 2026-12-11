"use client";

import { useState, type ReactElement } from "react";
import { ClipboardPaste, FilePlus, FolderPlus, FolderUp, RefreshCw, Upload } from "lucide-react";
import { useExplorerFields } from "../state/explorer-context";
import { useExplorerOperationDenials } from "../state/use-explorer-operation-denials";
import { ContextMenu } from "./explorer-overlays";
import { useExplorerTheme } from "./explorer-theme";
import { useExplorerDom } from "./explorer-dom-context";
import { menuContentClass, menuItemClass, menuSeparatorClass } from "./explorer-controls";
import { ExplorerCustomMenuItems } from "./explorer-custom-menu-items";
import { ExplorerAddMenuItems, useExplorerAddItemsLocked } from "./explorer-add-items";
import type { ExplorerAddMenu, ExplorerCustomMenu } from "../state/use-explorer-context-menu";
import { useMenuActionHandoff } from "./use-menu-action-handoff";
import { preserveNativeContextMenu } from "./explorer-menu-target";

/** Add to the displayed folder, only from the list's empty space. */
export function ExplorerBackgroundMenu({ children }: { children: ReactElement }) {
  const { features, uiOptions, special, provisionalLocation, query, busy, disabled, canPaste, paste, currentParent, showModal, chooseFiles, setSelected, instanceId, hasCustomContextMenu, getCustomContextMenu, folderLoadingEnabled, loadFolderTree, currentLinkId, refreshLinkedFolder, hasAddItems, getAddMenu } =
    useExplorerFields("features", "uiOptions", "special", "provisionalLocation", "query", "busy", "disabled", "canPaste", "paste", "currentParent", "showModal", "chooseFiles", "setSelected", "instanceId", "hasCustomContextMenu", "getCustomContextMenu", "folderLoadingEnabled", "loadFolderTree", "currentLinkId", "refreshLinkedFolder", "hasAddItems", "getAddMenu");
  const [customMenu, setCustomMenu] = useState<ExplorerCustomMenu | null>(null);
  const [addMenu, setAddMenu] = useState<ExplorerAddMenu | null>(null);
  const [open, setOpen] = useState(false);
  const [targetParent, setTargetParent] = useState(currentParent);
  const actionHandoff = useMenuActionHandoff();
  // The folder is captured when the menu opens, as it is for the paste it offers.
  const refused = useExplorerOperationDenials({
    parent: uiOptions.contextMenu && !special && !provisionalLocation && !query.trim() ? targetParent : undefined,
  });
  const addLocked = useExplorerAddItemsLocked(refused.upload);
  const theme = useExplorerTheme();
  const { portalContainer } = useExplorerDom();
  const allowBuiltins = !special && !query.trim();
  const hasCreate = allowBuiltins && (features.createFile || features.createFolder);
  const hasUpload = allowBuiltins && (features.uploadFiles || features.uploadFolders);
  // A folder of a link is listed by the link's source, one folder at a time: it is loaded again, not read through.
  const hasRefresh = allowBuiltins && !!currentLinkId;
  const hasLoad = allowBuiltins && folderLoadingEnabled && uiOptions.loadFolderAction && !currentLinkId;
  const hasPaste = allowBuiltins && (features.copy || features.move);
  // Host items placed beside the built-in creation items; they remain when those are hidden.
  const hasCreateGroup = hasCreate || !!customMenu?.items.some(item => item.placement === "create");
  // The host's own ways to add something close the upload group; they remain when the uploads are hidden.
  const hasUploadGroup = hasUpload || !!addMenu?.items.length;
  if (provisionalLocation || !uiOptions.contextMenu || (!hasCreate && !hasUpload && !hasPaste && !hasLoad && !hasRefresh && !hasCustomContextMenu && !hasAddItems)) return children;

  return (
    <ContextMenu.Root open={open} onOpenChange={nextOpen => {
      const menu = nextOpen ? getCustomContextMenu() : customMenu;
      const additions = nextOpen ? getAddMenu() : addMenu;
      if (nextOpen) { setCustomMenu(menu); setAddMenu(additions); setTargetParent(currentParent); }
      const allowed = nextOpen && (hasCreate || hasUpload || hasPaste || hasLoad || hasRefresh || !!menu?.items.length || !!additions?.items.length);
      actionHandoff.onOpenChange(allowed);
      setOpen(allowed);
    }}>
      <ContextMenu.Trigger
        asChild
        onContextMenuCapture={preserveNativeContextMenu}
        onContextMenu={(event) => {
          // Entry menus and controls keep their own context menus. Prevent only
          // this outer trigger, after the descendant received the event.
          if ((event.target as HTMLElement).closest(
            "[data-explorer-entry],button,input,select,textarea,a,thead,[role='menu'],[data-explorer-rename-editor]",
          )) event.preventDefault();
          else setSelected([]);
        }}
      >
        {children}
      </ContextMenu.Trigger>
      <ContextMenu.Portal container={portalContainer}>
        <ContextMenu.Content
          data-explorer-portal={instanceId}
          data-explorer-background-menu
          style={theme}
          className={`${menuContentClass} lxe:min-w-56`}
          collisionPadding={8}
          onCloseAutoFocus={actionHandoff.onCloseAutoFocus}
        >
          {allowBuiltins && features.createFile && (
            <ContextMenu.Item className={menuItemClass} disabled={busy || !!refused.createFile} onSelect={() => showModal("createFile")}>
              <FilePlus />新しいファイル
            </ContextMenu.Item>
          )}
          {allowBuiltins && features.createFolder && (
            <ContextMenu.Item className={menuItemClass} disabled={busy || !!refused.createFolder} onSelect={() => showModal("create")}>
              <FolderPlus />新しいフォルダ
            </ContextMenu.Item>
          )}
          <ExplorerCustomMenuItems menu={customMenu} group="create" defer={actionHandoff.defer} />
          {hasCreateGroup && hasUploadGroup && <ContextMenu.Separator className={menuSeparatorClass} />}
          {allowBuiltins && features.uploadFiles && (
            <ContextMenu.Item className={menuItemClass} disabled={busy || !!refused.upload} onSelect={() => chooseFiles()}>
              <Upload />ファイルをアップロード
            </ContextMenu.Item>
          )}
          {allowBuiltins && features.uploadFolders && (
            <ContextMenu.Item className={menuItemClass} disabled={busy || !!refused.upload} onSelect={() => chooseFiles(true)}>
              <FolderUp />フォルダをアップロード
            </ContextMenu.Item>
          )}
          <ExplorerAddMenuItems menu={addMenu} kind="context" locked={addLocked} continues={hasUpload} defer={actionHandoff.defer} />
          {hasPaste && <>
            {(hasCreateGroup || hasUploadGroup) && <ContextMenu.Separator className={menuSeparatorClass} />}
            <ContextMenu.Item className={menuItemClass} disabled={disabled || !canPaste || !!refused.paste} onSelect={() => void paste(targetParent)}>
              <ClipboardPaste />貼り付け
            </ContextMenu.Item>
          </>}
          {hasLoad && <ContextMenu.Item className={menuItemClass} disabled={busy} onSelect={() => { void loadFolderTree(targetParent); }}>
            <FolderUp />配下を読み込む
          </ContextMenu.Item>}
          {hasRefresh && <>
            {(hasCreateGroup || hasUploadGroup || hasPaste) && <ContextMenu.Separator className={menuSeparatorClass} />}
            <ContextMenu.Item className={menuItemClass} disabled={busy} onSelect={() => { void refreshLinkedFolder(targetParent); }}>
              <RefreshCw />最新の状態に更新
            </ContextMenu.Item>
          </>}
          <ExplorerCustomMenuItems menu={customMenu} group="other" separate={hasCreateGroup || hasUploadGroup || hasPaste || hasLoad || hasRefresh} defer={actionHandoff.defer} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
