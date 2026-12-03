import type { ExplorerEntry } from "./draft";
import {
  checksForExplorerAction, checksForExplorerEntries, findExplorerEntryPermissionDenials,
  type ExplorerEntryPermissionCheck, type ExplorerEntryPermissionDenials, type ExplorerEntryPermissionsResolver,
} from "./entry-permissions";

const entryOperations = ["preview", "download", "copy", "move", "rename", "delete", "favorite"] as const;
type EntryOperation = typeof entryOperations[number];

/** What a menu or toolbar is about to offer. */
export type ExplorerOperationTargets = Readonly<Partial<Record<EntryOperation, readonly string[]>> & {
  /** The folder that would receive created, uploaded or pasted entries. */
  parent?: string;
  /** What pasting into the folder would move or copy. */
  clipboard?: Readonly<{ action: "move" | "copy"; ids: readonly string[] }> | null;
}>;

/** The refusal message of each operation that the host would refuse. */
export type ExplorerOperationDenials = Readonly<Partial<Record<
  EntryOperation | "createFile" | "createFolder" | "upload" | "paste", string>>>;

const none: ExplorerOperationDenials = Object.freeze({});
/** Entries examined per question, so that showing a menu stays quick beside a very large folder. */
const examined = 2000;

/** Ask each entry itself and the folders above it before anything below it. */
function nearestFirst(checks: readonly ExplorerEntryPermissionCheck[]): ExplorerEntryPermissionCheck[] {
  return [...checks.map(check => ({ ...check, recursive: false })), ...checks.filter(check => check.recursive)];
}

/**
 * Operations to show as unavailable: only those the operation itself is certain to refuse,
 * found with the checks it makes when it runs. Uploading therefore stays available where only
 * new files are refused, because an upload can also replace a file. Targets that no longer
 * exist are left to the operation, which reports them, and so is whatever lies beyond the
 * bounded number of entries examined here.
 */
export function explorerOperationDenials(
  entries: readonly ExplorerEntry[],
  targets: ExplorerOperationTargets,
  resolver?: ExplorerEntryPermissionsResolver,
): ExplorerOperationDenials {
  if (!resolver) return none;
  const find = (checks: () => readonly ExplorerEntryPermissionCheck[]): ExplorerEntryPermissionDenials => {
    try { return findExplorerEntryPermissionDenials(entries, nearestFirst(checks()), resolver, { maxEntriesBelow: examined }); }
    catch { return {}; }
  };
  const some = (ids: readonly string[] = []) => ids.length > examined ? ids.slice(0, examined) : ids;
  const result: Partial<Record<keyof ExplorerOperationDenials, string>> = {};
  const forEntries = find(() => entryOperations.flatMap(operation => checksForExplorerEntries(some(targets[operation]), operation)));
  for (const operation of entryOperations) {
    const message = forEntries[operation]?.message;
    if (message) result[operation] = message;
  }
  const { parent, clipboard } = targets;
  if (parent !== undefined) {
    const additions = find(() => (["createFile", "createFolder", "upload"] as const).map(operation => ({ id: parent, operation })));
    for (const operation of ["createFile", "createFolder", "upload"] as const) {
      const message = additions[operation]?.message;
      if (message) result[operation] = message;
    }
    if (clipboard) {
      const message = find(() => checksForExplorerAction(entries, { action: clipboard.action, ids: [...some(clipboard.ids)], parent }))[clipboard.action]?.message;
      if (message) result.paste = message;
    }
  }
  return result;
}
