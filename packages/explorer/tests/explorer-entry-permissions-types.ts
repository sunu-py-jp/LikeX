import {
  assertExplorerEntryPermissions,
  findExplorerEntryPermissionDenials,
  checksForExplorerAction,
  checksForExplorerChanges,
  ExplorerOperationDeniedError,
  type ExplorerEntry,
  type ExplorerEntryOperation,
  type ExplorerEntryPermission,
  type ExplorerEntryPermissions,
  type ExplorerEntryPermissionsResolver,
  type ExplorerEntryPermissionTarget,
  type ExplorerEntryPermissionCheck,
  type ExplorerEntryPermissionScope,
  type ExplorerEntryPermissionDenial,
  type ExplorerEntryPermissionDenials,
  type ExplorerEntryPermissionDenialOptions,
} from "../src/model-entry";
import type { ExplorerFolderLoadingOptions } from "../src/model-entry";
import {
  findExplorerEntryPermissionDenials as uiFindDenials,
  type ExplorerEntryPermissionsResolver as UIResolver, type ExplorerEntryPermissionScope as UIScope,
  type ExplorerEntryPermissionDenials as UIDenials, type ExplorerProps, type ExplorerPopupProps,
} from "../src";

export const operation: ExplorerEntryOperation = "save";
export const denial: ExplorerEntryPermission = { allowed: false, message: "別の利用者が編集中です" };
export const permissions: ExplorerEntryPermissions = { delete: denial, copy: true };
export const resolver: ExplorerEntryPermissionsResolver = target => target.kind === "root"
  ? { createFile: false, createFolder: true, upload: true }
  : target.source?.kind === "existing" ? permissions : undefined;
export const uiResolver: UIResolver = resolver;
export const props: ExplorerProps = { initialEntries: [], onSave: () => {}, getEntryPermissions: resolver };
export const popup: Pick<ExplorerPopupProps, "getEntryPermissions"> = { getEntryPermissions: resolver };
export const check: ExplorerEntryPermissionCheck = { id: "folder", operation: "download", recursive: true };
export const destinationCheck: ExplorerEntryPermissionCheck = { id: "folder", operation: "move", destination: true };
export const scope: ExplorerEntryPermissionScope = "destination";
export const uiScope: UIScope = scope;
export const ownOnly: ExplorerEntryPermission = { allowed: false, message: "固定フォルダです", appliesTo: ["self"] };
export const namedOnly: ExplorerEntryPermission = { allowed: false, message: "同期元で管理されています", appliesTo: ["direct"] };
const scopes: readonly ExplorerEntryPermissionScope[] = ["self", "direct", "destination", "descendants"];
export const everywhere: ExplorerEntryPermission = { allowed: false, appliesTo: scopes };
export const scopedResolver: ExplorerEntryPermissionsResolver = target => target.kind === "root"
  ? { createFolder: { allowed: false, appliesTo: ["destination"] } }
  : { rename: ownOnly, delete: namedOnly, move: { allowed: false, appliesTo: ["direct", "destination"] } };

export function checkEntries(entries: ExplorerEntry[]) {
  assertExplorerEntryPermissions(entries, [check], resolver);
  const actionChecks = checksForExplorerAction(entries, { action: "delete", ids: ["folder"] });
  const changesChecks = checksForExplorerChanges(entries, []);
  const error = new ExplorerOperationDeniedError("folder", "delete", "削除できません");
  const errorOperation: ExplorerEntryOperation = error.operation;
  return { actionChecks, changesChecks, errorOperation };
}

export function findDenials(entries: ExplorerEntry[]) {
  const denials: ExplorerEntryPermissionDenials = findExplorerEntryPermissionDenials(entries, [check, destinationCheck], resolver);
  const refusal: ExplorerEntryPermissionDenial | undefined = denials.download;
  const reason: string | undefined = refusal?.message;
  const refusedOperation: ExplorerEntryOperation | undefined = refusal?.operation;
  const options: ExplorerEntryPermissionDenialOptions = { maxEntriesBelow: 2000 };
  const bounded: UIDenials = uiFindDenials(entries, [check], uiResolver, options);
  const unrestricted: ExplorerEntryPermissionDenials = findExplorerEntryPermissionDenials(entries, [check]);
  // @ts-expect-error A refusal is read, not edited.
  if (refusal) refusal.message = "changed";
  // @ts-expect-error Only checked operation names are keys.
  void denials.open;
  // @ts-expect-error The bound is a number of entries.
  findExplorerEntryPermissionDenials(entries, [check], resolver, { maxEntriesBelow: "all" });
  return { reason, refusedOperation, bounded, unrestricted, entryId: refusal?.entryId };
}

// @ts-expect-error Entry permissions are synchronous to recheck current host state at execution.
export const asynchronous: ExplorerEntryPermissionsResolver = async () => ({ delete: false });
// @ts-expect-error A permission callback returns an operation map, not a single decision.
export const booleanResolver: ExplorerEntryPermissionsResolver = () => false;
// @ts-expect-error Decision objects require allowed.
export const invalidDecision: ExplorerEntryPermission = { message: "ロック中" };
// @ts-expect-error Only supported operation names are accepted.
export const unsupported: ExplorerEntryOperation = "edit";
// @ts-expect-error Only known operations can appear in the map.
export const unsupportedMap: ExplorerEntryPermissions = { erase: false };
// @ts-expect-error Only the documented uses can be named.
export const unsupportedScope: ExplorerEntryPermission = { allowed: false, appliesTo: ["ancestor"] };
// @ts-expect-error The uses are a list, not a single name.
export const singleScope: ExplorerEntryPermission = { allowed: false, appliesTo: "self" };
// @ts-expect-error A destination check is a boolean flag.
export const invalidDestination: ExplorerEntryPermissionCheck = { id: "folder", operation: "move", destination: "folder" };
// @ts-expect-error Messages are plain strings.
export const invalidMessage: ExplorerEntryPermission = { allowed: false, message: 123 };

export function readonlyPayload(target: ExplorerEntryPermissionTarget) {
  // @ts-expect-error The permission target identifier is immutable.
  target.id = "changed";
  if (target.kind === "root") {
    const path: "/" = target.path;
    // @ts-expect-error The virtual root has no synthetic file source.
    void target.source;
    return path;
  }
  // @ts-expect-error The item name is immutable.
  target.name = "changed";
  if (target.source?.kind === "existing") {
    // @ts-expect-error The nested source payload is also immutable.
    target.source.id = "changed";
  }
  return target.extension;
}

// The guide's example of a folder whose contents stay as their source has them.
export function protectSyncedContents(
  entries: readonly ExplorerEntry[],
  syncedFolderIds: ReadonlySet<string>,
): ExplorerEntryPermissionsResolver {
  const parents = new Map(entries.map(entry => [entry.id, entry.parent]));
  const insideSynced = (id: string): boolean => {
    for (let at = parents.get(id); at && at !== "root"; at = parents.get(at)) {
      if (syncedFolderIds.has(at)) return true;
    }
    return false;
  };

  const message = "同期元で管理されているため、変更できません。";
  const own: ExplorerEntryPermission = { allowed: false, message, appliesTo: ["direct"] };
  const into: ExplorerEntryPermission = { allowed: false, message, appliesTo: ["destination"] };

  return entry => {
    if (entry.kind === "root") return;
    const inside = insideSynced(entry.id);
    if (!inside && !syncedFolderIds.has(entry.id)) return;
    return {
      ...(inside ? { rename: own, delete: own, overwrite: own, move: own } : {}),
      ...(entry.kind === "folder" ? {
        createFile: into, createFolder: into, upload: into, copy: into,
        move: inside ? { allowed: false, message, appliesTo: ["direct", "destination"] } : into,
      } : {}),
    };
  };
}

// The guide's companion for a listing that is read one folder at a time.
export function syncedFolderLoading(syncedFolderIds: ReadonlySet<string>): ExplorerFolderLoadingOptions {
  return {
    initialLoadedFolderIds: ["root"],
    canRenameAndMoveUnloaded: folder => syncedFolderIds.has(folder.id) && folder.path.startsWith("/"),
  };
}
const answersOnlyTrueOrFalse: ExplorerFolderLoadingOptions = {
  // @ts-expect-error The answer is a boolean.
  canRenameAndMoveUnloaded: () => "yes",
};
void answersOnlyTrueOrFalse;
