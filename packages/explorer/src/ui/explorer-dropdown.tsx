"use client";

import type { ComponentProps } from "react";
import { useExplorerFields } from "../state/explorer-context";
import { DropdownMenu } from "./explorer-overlays";
import { useExplorerTheme } from "./explorer-theme";
import { useExplorerDom } from "./explorer-dom-context";
import { menuContentClass, menuItemClass } from "./explorer-controls";

/** The list of a button's dropdown, themed and placed in this Explorer's own portal. */
export function ExplorerDropdownContent({
  children,
  ...props
}: ComponentProps<typeof DropdownMenu.Content>) {
  const theme = useExplorerTheme();
  const { portalContainer } = useExplorerDom();
  const { instanceId } = useExplorerFields("instanceId");
  return (
    <DropdownMenu.Portal container={portalContainer}>
      <DropdownMenu.Content
        {...props}
        data-explorer-portal={instanceId}
        style={theme}
        sideOffset={5}
        className={menuContentClass}
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

export function ExplorerDropdownItem({
  children,
  ...props
}: ComponentProps<typeof DropdownMenu.Item>) {
  return (
    <DropdownMenu.Item {...props} className={menuItemClass}>
      {children}
    </DropdownMenu.Item>
  );
}
