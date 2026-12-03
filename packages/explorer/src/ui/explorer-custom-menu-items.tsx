"use client";

import { useExplorerFields } from "../state/explorer-context";
import type { ExplorerCustomMenu } from "../state/use-explorer-context-menu";
import { ContextMenu } from "./explorer-overlays";
import { menuItemClass, menuSeparatorClass } from "./explorer-controls";

export function ExplorerCustomMenuItems({ menu, separate = false, defer, group }: {
  menu: ExplorerCustomMenu | null;
  separate?: boolean;
  defer: (action: () => void) => void;
  /** Empty-space menu only: the items placed in its creation group, or the others. Omitted renders all. */
  group?: "create" | "other";
}) {
  const { runCustomContextMenu, customContextMenuBusy, saving, refreshing } = useExplorerFields(
    "runCustomContextMenu", "customContextMenuBusy", "saving", "refreshing",
  );
  const items = !menu ? [] : group === undefined ? menu.items
    : menu.items.filter(item => (item.placement === "create") === (group === "create"));
  if (!menu || !items.length) return null;
  return <>
    {separate && <ContextMenu.Separator className={menuSeparatorClass} />}
    {items.map(item => <ContextMenu.Item key={item.id} className={menuItemClass}
      disabled={item.disabled || customContextMenuBusy || saving || refreshing}
      onSelect={() => defer(() => { void runCustomContextMenu(menu, item); })}>
      {item.icon}{item.label}
    </ContextMenu.Item>)}
  </>;
}
