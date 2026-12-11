import { createDraftSnapshot, type ExplorerEntry, type ExplorerSnapshot } from "./draft";
import { getEntryIndex } from "./entry-index";
import { getEntryPath } from "./entries";
import type { ExplorerEntryOperation, ExplorerEntryPermissionCheck } from "./entry-permissions";
import { describeEntry, type ExplorerItemInfo } from "./item-info";

export type ExplorerFolderLoadRequest = Readonly<{ folderId: string; path: string }>;
export type ExplorerFolderLoadContext = Readonly<{ signal: AbortSignal }>;
/** Return the complete immediate child listing; do not include descendants. */
export type ExplorerFolderLoadHandler = (request: ExplorerFolderLoadRequest, context: ExplorerFolderLoadContext) =>
  readonly ExplorerEntry[] | Promise<readonly ExplorerEntry[]>;
export type ExplorerFolderLoadingOptions = Readonly<{
  /** Read on mount. Cached entries require their ancestor chain; omitted folders are not complete. */
  initialLoadedFolderIds?: readonly string[];
  /**
   * Return true for a folder that is renamed and moved with whatever it holds: a rename or move
   * does not wait for that folder, or for a folder below it, to be loaded. Entries that are not
   * loaded are not asked for their permissions. Every other operation reads the folder as before.
   * Asked on each rename and move, about the folders above one that is not loaded and then about
   * that folder, until one answers true.
   */
  canRenameAndMoveUnloaded?: (folder: ExplorerItemInfo) => boolean;
}>;
export type ExplorerFolderLoadOptions = Readonly<{ recursive?: boolean; signal?: AbortSignal }>;
export type ExplorerFolderLoadState = Readonly<{ status: "unloaded" | "loading" | "loaded" | "error"; error: string | null }>;
/** `linkId` is set when the folder is a linked folder or is shown inside one. */
export type ExplorerFolderLoadEvent =
  | Readonly<{ type: "folder-load"; status: "start"; folderId: string; path: string; linkId?: string }>
  | Readonly<{ type: "folder-load"; status: "success"; folderId: string; path: string; addedCount: number; linkId?: string }>
  | Readonly<{ type: "folder-load"; status: "error"; folderId: string; path: string; message: string; linkId?: string }>;

/** @internal Validate the host's initial completeness declarations. */
export function initialExplorerLoadedFolders(entries: readonly ExplorerEntry[], ids: readonly string[] = []): Set<string> {
  if (!Array.isArray(ids)) throw new Error("取得済みフォルダ ID は配列で指定してください");
  const index = getEntryIndex(entries);
  for (const id of ids) if (typeof id !== "string" || id !== "root" && index.byId.get(id)?.kind !== "folder")
    throw new Error("取得済みフォルダが初期一覧に見つかりません");
  return new Set(ids);
}

/** Hydrate a folder's immediate listing without replacing known identities or local changes. */
export function mergeExplorerFolderEntries(baseline: ExplorerSnapshot, draft: ExplorerSnapshot, folderId: string,
  response: readonly ExplorerEntry[]): { baseline: ExplorerSnapshot; draft: ExplorerSnapshot; addedCount: number } {
  if (!Array.isArray(response) || response.length > 100_000) throw new Error("フォルダの取得結果は 100,000 件以内の一覧で返してください");
  const before = getEntryIndex(baseline.entries), current = getEntryIndex(draft.entries);
  if (folderId !== "root" && (before.byId.get(folderId)?.kind !== "folder" || current.byId.get(folderId)?.kind !== "folder"))
    throw new Error("取得するフォルダが見つかりません");
  for (const entry of response) if (!entry || typeof entry !== "object" || entry.parent !== folderId)
    throw new Error("取得結果には指定フォルダの直下の項目だけを含めてください");
  const ancestors = getEntryPath(baseline.entries, folderId);
  const validated = createDraftSnapshot([...ancestors, ...response]).entries.slice(ancestors.length);
  const added: ExplorerEntry[] = [];
  for (const entry of validated) {
    const original = before.byId.get(entry.id);
    if (original) {
      if (original.parent !== folderId || original.kind !== entry.kind)
        throw new Error("取得結果の ID が別の既存項目と競合しています");
      continue; // Includes locally renamed, moved or deleted cached entries.
    }
    if (current.byId.has(entry.id)) throw new Error("取得結果の ID がローカルの新規項目と競合しています");
    added.push(entry);
  }
  if (!added.length) return { baseline, draft, addedCount: 0 };
  // Both trees must be valid before either can be published, including name collisions.
  const nextBaseline = createDraftSnapshot([...baseline.entries, ...added]);
  const nextDraft = createDraftSnapshot([...draft.entries, ...added]);
  return { baseline: nextBaseline, draft: nextDraft, addedCount: added.length };
}

/** Renaming or moving a folder changes that entry alone: what it holds follows it by its parent. */
const followingOperations: ReadonlySet<ExplorerEntryOperation> = new Set(["rename", "move"]);

/** @internal Loading is a separate prerequisite from host edit permission. */
export function assertExplorerFoldersLoaded(entries: readonly ExplorerEntry[], checks: readonly ExplorerEntryPermissionCheck[],
  isLoaded: (id: string) => boolean, canFollowUnloaded?: ExplorerFolderLoadingOptions["canRenameAndMoveUnloaded"]): void {
  const index = getEntryIndex(entries);
  // In the order the checks need them. True while only a rename or move takes the folder along.
  const needed = new Map<string, boolean>();
  const need = (id: string, follows = false) => { needed.set(id, follows && needed.get(id) !== false); };
  for (const check of checks) {
    const entry = index.byId.get(check.id);
    if (check.operation === "rename" && entry) need(entry.parent);
    if (["createFile", "createFolder", "upload", "copy", "move"].includes(check.operation) && !check.recursive
      && (check.id === "root" || entry?.kind === "folder"))
      need(check.id);
    if (check.recursive) {
      const follows = !check.destination && followingOperations.has(check.operation);
      const pending = [check.id], visited = new Set<string>();
      while (pending.length) {
        const id = pending.pop()!;
        if (visited.has(id)) continue;
        visited.add(id);
        if (id === "root" || index.byId.get(id)?.kind === "folder") {
          need(id, follows);
          for (const child of index.folderChildrenByParent.get(id) ?? []) pending.push(child.id);
        }
      }
    }
  }
  // Whether the host marks the folder or a folder above it. The topmost folder is asked first,
  // so that nothing below a marked folder is asked about.
  const answers = new Map<string, boolean>();
  const marked = (id: string): boolean => {
    if (typeof canFollowUnloaded !== "function") return false;
    const chain: ExplorerEntry[] = [];
    let result = false;
    for (let at = index.byId.get(id); at; at = index.byId.get(at.parent)) {
      const known = answers.get(at.id);
      if (known !== undefined) { result = known; break; }
      if (chain.includes(at)) break;
      chain.push(at);
    }
    for (let position = chain.length - 1; position >= 0; position--) {
      const folder = chain[position]!;
      result ||= folder.kind === "folder" && canFollowUnloaded(describeEntry(entries, folder, index)) === true;
      answers.set(folder.id, result);
    }
    return result;
  };
  for (const [id, follows] of needed) {
    // A link's contents are no part of the listing, so no operation on the listing waits for them.
    if (id !== "root" && index.byId.get(id)?.linked || isLoaded(id) || follows && marked(id)) continue;
    throw new Error(`フォルダ「${index.byId.get(id)?.name ?? id}」の「配下を読み込む」を実行してから操作してください`);
  }
}
