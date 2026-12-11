"use client";

import { Fragment, useRef, type ReactElement } from "react";
import { File, Folder } from "lucide-react";
import { useExplorerFields } from "../state/explorer-context";
import type { ExplorerAddMenu } from "../state/use-explorer-context-menu";
import { describeExplorerAddItemAction } from "../model/add-items";
import { ContextMenu, DropdownMenu } from "./explorer-overlays";
import { mergeExplorerClasses } from "./explorer-classnames";
import { menuItemClass, menuSeparatorClass } from "./explorer-controls";
import { ExplorerDropdownContent, ExplorerDropdownItem } from "./explorer-dropdown";
import { useMenuActionHandoff } from "./use-menu-action-handoff";

// A primary button of its own: it keeps its full colour beside a disabled row.
const actionClass = "lxe:inline-flex lxe:shrink-0 lxe:cursor-default lxe:select-none lxe:items-center lxe:justify-center lxe:rounded lxe:bg-[var(--explorer-accent)] lxe:px-2.5 lxe:py-1 lxe:text-xs lxe:font-medium lxe:text-[var(--explorer-accent-foreground)] lxe:outline-none lxe:data-[highlighted]:brightness-95 lxe:data-[highlighted]:ring-2 lxe:data-[highlighted]:ring-[var(--explorer-accent)] lxe:data-[highlighted]:ring-offset-1 lxe:data-[highlighted]:ring-offset-[var(--explorer-background)] lxe:data-[disabled]:pointer-events-none lxe:data-[disabled]:opacity-40";

/** The Explorer's own lock on additions, the same as for the built-in uploads. It covers the side actions too. */
export function useExplorerAddItemsLocked(refusedUpload: string | undefined) {
  const { readOnly, busy, customContextMenuBusy } = useExplorerFields("readOnly", "busy", "customContextMenuBusy");
  return readOnly || busy || customContextMenuBusy || !!refusedUpload;
}

/**
 * The host's additions, one row each, drawn the same way in a dropdown and in the empty-space menu.
 * A side action is a second menu item of its row, not a button inside the first: it is reached with the
 * arrow keys and stays pressable while its row is disabled.
 */
export function ExplorerAddMenuItems({ menu, kind, locked, separate = false, continues = false, defer }: {
  menu: ExplorerAddMenu | null;
  kind: "dropdown" | "context";
  locked: boolean;
  /** Always draw a line before the first addition. */
  separate?: boolean;
  /** Built-in rows of the same group stand directly before, so the first addition can ask for a line of its own. */
  continues?: boolean;
  /** Runs the host's handler after the menu has closed and released its focus. */
  defer: (action: () => void) => void;
}) {
  const { runAddItem } = useExplorerFields("runAddItem");
  if (!menu?.items.length) return null;
  const Item = kind === "context" ? ContextMenu.Item : DropdownMenu.Item;
  const Separator = kind === "context" ? ContextMenu.Separator : DropdownMenu.Separator;
  return <>
    {menu.items.map((item, index) => {
      const line = index ? item.separatorBefore : separate || (continues && item.separatorBefore);
      const disabled = item.disabled || locked;
      // A disabled menu item receives no pointer, so its row shows why it is disabled. The side action does not inherit that.
      const reason = disabled && item.title ? item.title : undefined;
      return <Fragment key={item.id}>
        {line && <Separator className={menuSeparatorClass} />}
        <div role="none" data-explorer-add-item={item.id} title={reason} className="lxe:flex lxe:items-center lxe:gap-1.5">
          <Item className={mergeExplorerClasses(menuItemClass, "lxe:min-w-0 lxe:flex-1")} disabled={disabled} title={item.title}
            onSelect={() => defer(() => { void runAddItem(menu, item, "item"); })}>
            {item.icon}{item.label}
          </Item>
          {item.action && <Item className={mergeExplorerClasses(actionClass, "lxe:mr-1")} disabled={locked}
            data-explorer-add-action={item.id} aria-label={describeExplorerAddItemAction(item)} title={item.action.title ?? (reason ? "" : undefined)}
            onSelect={() => defer(() => { void runAddItem(menu, item, "action"); })}>
            {item.action.label}
          </Item>}
        </div>
      </Fragment>;
    })}
  </>;
}

/**
 * An add button that opens the built-in upload choices followed by the host's additions.
 * The header and the empty folder share it, so both list the same rows in the same order.
 */
export function ExplorerAddDropdown({ children, chooseFiles, chooseFolder, menu, locked, align = "start" }: {
  /** The button that opens the list. */
  children: ReactElement;
  /** Called directly from the selection: a file dialog opens only from a user's own action. */
  chooseFiles?: () => void;
  chooseFolder?: () => void;
  menu: ExplorerAddMenu | null;
  locked: boolean;
  align?: "start" | "center" | "end";
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const handoff = useMenuActionHandoff(trigger);
  return <DropdownMenu.Root onOpenChange={handoff.onOpenChange}>
    <DropdownMenu.Trigger asChild ref={trigger}>{children}</DropdownMenu.Trigger>
    <ExplorerDropdownContent align={align} data-explorer-add-menu="" onCloseAutoFocus={handoff.onCloseAutoFocus}>
      {chooseFiles && <ExplorerDropdownItem onSelect={() => chooseFiles()}><File size={16} />ファイルを選択</ExplorerDropdownItem>}
      {chooseFolder && <ExplorerDropdownItem onSelect={() => chooseFolder()}><Folder size={16} />フォルダを選択</ExplorerDropdownItem>}
      <ExplorerAddMenuItems menu={menu} kind="dropdown" locked={locked} separate={!!(chooseFiles || chooseFolder)} defer={handoff.defer} />
    </ExplorerDropdownContent>
  </DropdownMenu.Root>;
}
