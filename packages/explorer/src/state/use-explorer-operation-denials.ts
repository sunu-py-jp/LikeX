"use client";

import { useMemo } from "react";
import { useExplorerSelector } from "./explorer-context";
import { explorerOperationDenials, type ExplorerOperationDenials, type ExplorerOperationTargets } from "../model/operation-denials";

const unrestricted = { entries: undefined, source: undefined, clipboard: undefined };

/**
 * The operations a menu or button shows as unavailable, each with the reason. Asked again when
 * the entries, the targets or the copied entries change and whenever the host renders; the
 * operation still checks when it runs. Pass id lists that keep their identity between renders.
 * Without a resolver nothing is read from the entries, so their changes do not re-render the caller.
 */
export function useExplorerOperationDenials(targets: Omit<ExplorerOperationTargets, "clipboard">): ExplorerOperationDenials {
  const { entries, source, clipboard } = useExplorerSelector(value => value.permissionSource
    ? { entries: value.entries, source: value.permissionSource, clipboard: value.clipboard } : unrestricted);
  const { preview, download, copy, move, rename, delete: remove, favorite, parent } = targets;
  return useMemo(() => explorerOperationDenials(entries ?? [],
    { preview, download, copy, move, rename, delete: remove, favorite, parent, clipboard }, source?.getEntryPermissions),
  [entries, source, clipboard, preview, download, copy, move, rename, remove, favorite, parent]);
}
