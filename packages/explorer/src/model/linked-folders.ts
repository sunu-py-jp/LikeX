import { createSnapshot, normalizeUploadInput, type ExplorerAction, type ExplorerEntry } from "./draft";
import { getContainingLinkId, getEntryIndex } from "./entry-index";
import { normalizeEntryName, selectionRoots } from "./entries";
import { normalizeEntryAttributes } from "./attributes";
import { fileExtension } from "./text";
import {
  checksForExplorerEntries, layerExplorerEntryPermissions, type ExplorerEntryOperation, type ExplorerEntryPermission,
  type ExplorerEntryPermissionCheck, type ExplorerEntryPermissionScope, type ExplorerEntryPermissionsResolver,
} from "./entry-permissions";
import { describeEntry, type ExplorerItemInfo } from "./item-info";
import { ExplorerUploadValidationError, resolveUploadOptions, validateUploadFiles, type ExplorerUploadOptions, type ExplorerUploadRejection } from "./upload";

/**
 * A linked folder is one folder of the listing whose contents live elsewhere. The listing and
 * the save payload hold the link; what it shows is loaded on demand, kept only for display and
 * never edited locally.
 */
export type ExplorerLinkedFolderLoadRequest = Readonly<{
  /** The linked folder of the listing. Its attributes say where it leads. */
  link: ExplorerItemInfo;
  /** The folder to list: the link itself, or a folder shown inside it. */
  folder: ExplorerItemInfo;
}>;
export type ExplorerLinkedFolderContext = Readonly<{ signal: AbortSignal }>;
/** Return the complete immediate listing of `folder`, with `folder.id` as each entry's parent. */
export type ExplorerLinkedFolderLoadHandler = (request: ExplorerLinkedFolderLoadRequest, context: ExplorerLinkedFolderContext) =>
  readonly ExplorerEntry[] | Promise<readonly ExplorerEntry[]>;

/** The changes inside a link that a host can take on. Anything else stays unavailable there. */
export type ExplorerLinkedOperation = "createFile" | "createFolder" | "upload" | "rename" | "delete" | "move" | "copy";
export type ExplorerLinkedUploadFile = Readonly<{ file: File; name: string; relativePath: string }>;
/** What each operation hands to the host. Entries and folders are described as they are shown. */
export type ExplorerLinkedOperationRequests = {
  createFile: Readonly<{ link: ExplorerItemInfo; folder: ExplorerItemInfo; name: string }>;
  createFolder: Readonly<{ link: ExplorerItemInfo; folder: ExplorerItemInfo; name: string }>;
  upload: Readonly<{ link: ExplorerItemInfo; folder: ExplorerItemInfo; files: readonly ExplorerLinkedUploadFile[] }>;
  rename: Readonly<{ link: ExplorerItemInfo; entry: ExplorerItemInfo; name: string }>;
  delete: Readonly<{ link: ExplorerItemInfo; entries: readonly ExplorerItemInfo[] }>;
  move: Readonly<{ link: ExplorerItemInfo; entries: readonly ExplorerItemInfo[]; folder: ExplorerItemInfo }>;
  copy: Readonly<{ link: ExplorerItemInfo; entries: readonly ExplorerItemInfo[]; folder: ExplorerItemInfo }>;
};
/**
 * Each handler carries out its operation at the source, then returns; a thrown error is shown
 * and nothing is assumed. The folders involved are loaded again afterwards either way.
 */
export type ExplorerLinkedOperations = Readonly<{
  [Operation in ExplorerLinkedOperation]?: (request: ExplorerLinkedOperationRequests[Operation], context: ExplorerLinkedFolderContext) => void | Promise<void>;
}>;
export type ExplorerLinkedFoldersOptions = Readonly<{
  load: ExplorerLinkedFolderLoadHandler;
  /** Omitted operations are unavailable inside a link. */
  operations?: ExplorerLinkedOperations;
}>;

/** A command that concerns one link's contents: what to ask of the host. */
export type ExplorerLinkedCommand = Readonly<{
  kind: "linked";
  linkId: string;
  operation: ExplorerLinkedOperation;
  /** The entries operated on, without those selected inside a selected folder. Empty for additions, and for a move that changes nothing. */
  entryIds: readonly string[];
  /** The folder that receives entries: for additions, moves and copies. */
  folderId?: string;
  name?: string;
}>;
export type ExplorerLinkedCommandTarget = Readonly<{ kind: "listing" }> | ExplorerLinkedCommand;

/** A command described for the host, from the entries as they are shown. */
export type ExplorerLinkedRequest = Readonly<{
  /** What the host's handler receives. */
  request: ExplorerLinkedOperationRequests[ExplorerLinkedOperation];
  /** The folders whose listing the operation changes: they are listed again afterwards. */
  folderIds: readonly string[];
  /** What has to be permitted before the host is asked. */
  checks: readonly ExplorerEntryPermissionCheck[];
}>;

/**
 * A change to what a link shows, carried out by the host at once: reported when the host is
 * asked and when the request has ended. It is never a change to the listing or part of a save.
 */
export type ExplorerLinkedOperationEvent = Readonly<{
  type: "linked-operation";
  status: "start" | "success" | "error" | "cancelled";
  operation: ExplorerLinkedOperation;
  linkId: string;
  /** The entries operated on. Empty for additions. */
  entryIds: readonly string[];
  /** The folder that receives entries: for additions, moves and copies. */
  folderId?: string;
  /** The new name: for a rename, and for a new file or folder. */
  name?: string;
  /** For an upload: how many files the host was handed, and the files left out by the upload limits. */
  fileCount?: number;
  rejections?: readonly ExplorerUploadRejection[];
  /** With "error": what the host reported. */
  message?: string;
}>;

export const EXPLORER_LINKED_REFUSAL = "リンクされたフォルダの中では、この操作は利用できません";
export const EXPLORER_LINKED_DOWNLOAD_REFUSAL = "リンクされたフォルダとその中のフォルダは、まとめてダウンロードできません";
const COPY_REFUSAL = "リンクされたフォルダはコピーできません";
const STALE_TARGET = "対象の項目が更新されています。一覧から選び直してください";
const STALE_FOLDER = "追加先・移動先のフォルダが見つかりません。一覧から選び直してください";
const linkedOperations: readonly ExplorerLinkedOperation[] = ["createFile", "createFolder", "upload", "rename", "delete", "move", "copy"];
const listing: ExplorerLinkedCommandTarget = Object.freeze({ kind: "listing" });
const none: readonly ExplorerEntry[] = Object.freeze([]);

const merged = new WeakMap<readonly ExplorerEntry[], WeakMap<readonly ExplorerEntry[], readonly ExplorerEntry[]>>();

/**
 * The entries to display: the listing followed by what its links have loaded. Loaded entries
 * count only while their link is in the listing and their folders are known; the listing itself
 * is returned when there are none, and the same inputs give the same array.
 */
export function mergeExplorerLinkedEntries(entries: readonly ExplorerEntry[], loaded: readonly ExplorerEntry[]): readonly ExplorerEntry[] {
  if (!loaded.length) return entries;
  let known = merged.get(entries);
  const cached = known?.get(loaded);
  if (cached) return cached;
  const own = getEntryIndex(entries), inside = getEntryIndex(loaded);
  const reached = new Map<string, boolean>();
  const shown = !own.hasLinks ? none : loaded.filter(entry => {
    const path: string[] = [];
    let current = entry, found = false;
    for (;;) {
      const settled = reached.get(current.id);
      if (settled !== undefined) { found = settled; break; }
      // An ID of the listing always means the listing's entry.
      if (own.byId.has(current.id) || path.includes(current.id)) break;
      path.push(current.id);
      const holder = own.byId.get(current.parent);
      if (holder) { found = holder.linked === true; break; }
      const parent = inside.byId.get(current.parent);
      if (parent?.kind !== "folder") break;
      current = parent;
    }
    for (const id of path) reached.set(id, found);
    return found;
  });
  const result = shown.length ? Object.freeze([...entries, ...shown]) : entries;
  if (!known) merged.set(entries, known = new WeakMap());
  known.set(loaded, result);
  return result;
}

/**
 * Check the host's listing of one folder of a link against what is displayed, and return it
 * ready to keep: normalized, frozen and without marks that belong to the listing.
 */
export function prepareExplorerLinkedEntries(entries: readonly ExplorerEntry[], folderId: string, response: unknown): readonly ExplorerEntry[] {
  const index = getEntryIndex(entries);
  const linkId = index.byId.get(folderId)?.kind === "folder" ? getContainingLinkId(index, folderId) : undefined;
  if (!linkId) throw new Error("取得するフォルダが、リンクされたフォルダではありません");
  if (!Array.isArray(response) || response.length > 100_000) throw new Error("リンクされたフォルダの取得結果は 100,000 件以内の一覧で返してください");
  const copies = response.map((entry: unknown) => {
    const copy: Partial<ExplorerEntry> | null = entry && typeof entry === "object" ? { ...entry } : null;
    if (copy?.parent !== folderId) throw new Error("取得結果には指定フォルダの直下の項目だけを含めてください");
    if (copy.linked !== undefined && copy.linked !== false) throw new Error("リンクの中にリンクは置けません");
    const source: unknown = copy.source ?? null;
    if (source !== null && !(typeof source === "object" && (source as { kind?: unknown }).kind === "existing"
      && typeof (source as { id?: unknown }).id === "string"))
      throw new Error("リンクされたフォルダの項目には、保存済みの内容への参照だけを指定できます");
    return { ...copy, parent: "root", favorite: 0, source: source ? { kind: "existing", id: (source as { id: string }).id } : null } as ExplorerEntry;
  });
  // The listing's own rules for IDs, kinds, names and attributes, applied to these siblings.
  const prepared = createSnapshot(copies).entries;
  const above = new Set<string>();
  for (let current = folderId; current !== linkId; current = index.byId.get(current)!.parent) above.add(current);
  for (const entry of prepared) {
    const existing = index.byId.get(entry.id);
    const holder = existing && getContainingLinkId(index, existing.parent);
    if (existing && !holder) throw new Error("取得結果の ID が一覧の項目と重複しています");
    if (holder && holder !== linkId) throw new Error("取得結果の ID が別のリンクの項目と重複しています");
    if (above.has(entry.id)) throw new Error("取得結果の ID が、取得したフォルダやその上のフォルダと重複しています");
    entry.parent = folderId;
    if (entry.source) Object.freeze(entry.source);
    Object.freeze(entry);
  }
  return Object.freeze(prepared);
}

/**
 * Put a folder's new listing in place of the old one among the loaded entries. What was loaded
 * below a folder that remains is kept. An entry that now appears here but was loaded elsewhere
 * has moved at the source: it is shown here, and its former folder is reported as stale.
 */
export function replaceExplorerLinkedEntries(loaded: readonly ExplorerEntry[], folderId: string, children: readonly ExplorerEntry[]): Readonly<{
  entries: readonly ExplorerEntry[];
  /** Folders no longer shown: nothing is known about them any more. */
  removedFolderIds: ReadonlySet<string>;
  /** Folders whose kept listing is known to be out of date. */
  staleFolderIds: ReadonlySet<string>;
  addedCount: number;
}> {
  const index = getEntryIndex(loaded);
  const incoming = new Map(children.map(entry => [entry.id, entry]));
  const dropped = new Set<string>(), removedFolderIds = new Set<string>(), staleFolderIds = new Set<string>();
  // The entry itself is replaced or gone; a folder that is no longer one takes what is below it along.
  const drop = (entry: ExplorerEntry) => {
    dropped.add(entry.id);
    if (entry.kind !== "folder" || incoming.get(entry.id)?.kind === "folder") return;
    const pending = [entry.id];
    while (pending.length) {
      const id = pending.pop()!;
      if (removedFolderIds.has(id)) continue;
      removedFolderIds.add(id);
      for (const child of index.childrenByParent.get(id) ?? []) {
        dropped.add(child.id);
        if (child.kind === "folder") pending.push(child.id);
      }
    }
  };
  for (const entry of index.childrenByParent.get(folderId) ?? []) drop(entry);
  let addedCount = 0;
  for (const entry of children) {
    const existing = index.byId.get(entry.id);
    if (!existing) { addedCount++; continue; }
    if (existing.parent === folderId) continue;
    staleFolderIds.add(existing.parent);
    drop(existing);
  }
  return { entries: Object.freeze([...loaded.filter(entry => !dropped.has(entry.id)), ...children]), removedFolderIds, staleFolderIds, addedCount };
}

/**
 * The host's answers together with the rules of links: inside a link only viewing and a single
 * file's download are open, plus the operations the host takes on; the link itself is not
 * copied or packed into a ZIP. Each side keeps its own message, and the host's comes first.
 */
export function composeExplorerLinkedPermissions(
  host: ExplorerEntryPermissionsResolver | undefined, operations: ExplorerLinkedOperations | undefined,
): ExplorerEntryPermissionsResolver {
  const handlers: Partial<Record<string, unknown>> = operations && typeof operations === "object" ? operations : {};
  const deny = (message: string, appliesTo?: readonly ExplorerEntryPermissionScope[]): ExplorerEntryPermission =>
    ({ allowed: false, message, ...(appliesTo ? { appliesTo } : {}) });
  const refusal = deny(EXPLORER_LINKED_REFUSAL), into = deny(EXPLORER_LINKED_REFUSAL, ["destination", "descendants"]);
  const inside: Partial<Record<ExplorerEntryOperation, ExplorerEntryPermission>> = { favorite: refusal };
  const link: Partial<Record<ExplorerEntryOperation, ExplorerEntryPermission>> = {};
  for (const operation of linkedOperations) {
    if (typeof handlers[operation] === "function") continue;
    inside[operation] = refusal;
    // Renaming or deleting the link is a change to the listing; the rest would reach into it.
    if (operation !== "rename" && operation !== "delete") link[operation] = into;
  }
  // Uploading over a file of the same name is the upload handler's decision.
  if (inside.upload) inside.overwrite = refusal;
  const whole = { copy: deny(COPY_REFUSAL, ["self"]), download: deny(EXPLORER_LINKED_DOWNLOAD_REFUSAL, ["self"]) };
  const folder = { download: whole.download };
  return layerExplorerEntryPermissions(host,
    target => target.kind !== "folder" ? undefined : target.linked ? whole : target.linkId ? folder : undefined,
    target => target.kind === "root" ? undefined : target.linkId ? inside : target.linked ? link : undefined);
}

/**
 * The link whose contents the entries belong to; undefined when they belong to the listing,
 * where unknown IDs are left to be reported. One command acts on one side, and inside one link.
 */
export function getExplorerLinkedSelection(entries: readonly ExplorerEntry[], ids: readonly string[]): string | undefined {
  const index = getEntryIndex(entries);
  if (!index.hasLinks) return undefined;
  const links = new Set(ids.map(id => { const entry = index.byId.get(id); return entry && getContainingLinkId(index, entry.parent); }));
  if (![...links].some(Boolean)) return undefined;
  if (links.has(undefined)) throw new Error("リンクされたフォルダの中と外の項目は、同時に操作できません");
  if (links.size > 1) throw new Error("別々のリンクの項目は、同時に操作できません");
  return [...links][0];
}

/** The link that receives what is placed in a folder: the folder is a link, or is shown inside one. */
export function getExplorerLinkedDestination(entries: readonly ExplorerEntry[], folderId: string): string | undefined {
  const index = getEntryIndex(entries);
  return index.hasLinks && index.byId.get(folderId)?.kind === "folder" ? getContainingLinkId(index, folderId) : undefined;
}

/**
 * Decide where a command belongs: to the listing, or to the contents of one link, for the host
 * to carry out. Commands that would cross a link's boundary are refused here, with the names
 * checked as the listing checks them.
 */
export function classifyExplorerLinkedAction(entries: readonly ExplorerEntry[], action: ExplorerAction): ExplorerLinkedCommandTarget {
  const index = getEntryIndex(entries);
  if (!index.hasLinks) return listing;
  const receiving = (id: string) => getExplorerLinkedDestination(entries, id);
  const parent = action.parent ?? "root";
  if (action.action === "create" || action.action === "createFile") {
    const linkId = receiving(parent);
    if (!linkId) return listing;
    if (action.linked !== undefined && action.linked !== false) throw new Error("リンクの中にリンクは置けません");
    if (normalizeEntryAttributes(action.attributes)) throw new Error("リンクされたフォルダの中に作る項目には、属性を指定できません");
    const name = normalizeEntryName(action.action === "createFile" && action.name === undefined ? "新しいファイル.txt" : action.name);
    return { kind: "linked", linkId, operation: action.action === "create" ? "createFolder" : "createFile", entryIds: [], folderId: parent, name };
  }
  const ids = [...new Set(action.ids ?? [])];
  const linkId = getExplorerLinkedSelection(entries, ids);
  const moving = action.action === "move" || action.action === "copy";
  if (!linkId) {
    if (moving && ids.length && receiving(parent)) throw new Error("リンクされたフォルダの中には追加できません");
    return listing;
  }
  if (normalizeEntryAttributes(action.attributes)) throw new Error("項目の属性は、作成する項目にだけ指定できます");
  if (action.linked !== undefined && action.linked !== false) throw new Error("リンクの指定は、フォルダの作成にだけ使えます");
  const roots = selectionRoots(entries, ids);
  if (action.action === "favorite") throw new Error("リンクされたフォルダの中の項目は、お気に入りにできません");
  if (action.action === "rename") {
    if (ids.length !== 1) throw new Error("名前を変更する項目を1つ選択してください");
    return { kind: "linked", linkId, operation: "rename", entryIds: [roots[0].id], name: renamedEntryName(roots[0], action.name) };
  }
  if (!moving) return { kind: "linked", linkId, operation: "delete", entryIds: roots.map(entry => entry.id) };
  if (receiving(parent) !== linkId) throw new Error("リンクされたフォルダの中の項目は、そのリンクの外へ移動・コピーできません");
  assertNotIntoItself(entries, linkId, roots, parent);
  const targets = action.action === "move" ? roots.filter(entry => entry.parent !== parent) : roots;
  return { kind: "linked", linkId, operation: action.action as "move" | "copy", entryIds: targets.map(entry => entry.id), folderId: parent };
}

/** Where files dropped or chosen for a folder go: into the listing, or to the host for a link. */
export function classifyExplorerLinkedUpload(entries: readonly ExplorerEntry[], parent: string): ExplorerLinkedCommandTarget {
  const linkId = getExplorerLinkedDestination(entries, parent);
  return linkId ? { kind: "linked", linkId, operation: "upload", entryIds: [], folderId: parent } : listing;
}

function renamedEntryName(entry: ExplorerEntry, value: unknown): string {
  const name = normalizeEntryName(value);
  if (entry.kind === "file" && fileExtension(entry.name) !== fileExtension(name)) throw new Error("名前の変更で拡張子を変更することはできません");
  return name;
}

function assertNotIntoItself(entries: readonly ExplorerEntry[], linkId: string, roots: readonly ExplorerEntry[], folderId: string) {
  const { byId } = getEntryIndex(entries);
  const moved = new Set(roots.map(entry => entry.id));
  for (let current = folderId; current !== linkId; current = byId.get(current)!.parent)
    if (moved.has(current)) throw new Error("フォルダ自身や、その中のフォルダには移動・コピーできません");
}

/**
 * The files of one upload into a link, named and limited as an upload into the listing is: by
 * name, extension and size. Their contents are not read here; that judgement is the host's.
 * A batch with nothing left to hand over is refused.
 */
export function prepareExplorerLinkedUpload(files: readonly File[], upload?: ExplorerUploadOptions): Readonly<{
  files: readonly ExplorerLinkedUploadFile[];
  /** Files left out because `invalidFileBehavior` is "skip". */
  rejections: readonly ExplorerUploadRejection[];
}> {
  if (!Array.isArray(files)) throw new Error("ファイルを選択してください");
  const inputs = files.map(normalizeUploadInput);
  const { accepted, rejections } = validateUploadFiles(inputs, resolveUploadOptions(upload), undefined, false);
  if (inputs.length && !accepted.length) throw new ExplorerUploadValidationError(rejections);
  return { files: Object.freeze(accepted.map(({ file, name, relativePath }) => Object.freeze({ file, name, relativePath }))), rejections };
}

/**
 * What a command asks of the host, described from the entries as they are shown now, with the
 * folders to list again afterwards and the permissions it needs. Null when it would change
 * nothing. A command made for entries that have changed since is refused.
 */
export function describeExplorerLinkedCommand(
  entries: readonly ExplorerEntry[], command: ExplorerLinkedCommand, files: readonly ExplorerLinkedUploadFile[] = [],
): ExplorerLinkedRequest | null {
  const operation = command?.kind === "linked" && linkedOperations.includes(command.operation) ? command.operation : undefined;
  if (!operation || !Array.isArray(command.entryIds)) throw new Error("リンクされたフォルダの中の項目への操作を指定してください");
  const index = getEntryIndex(entries);
  const link = index.byId.get(command.linkId);
  if (link?.kind !== "folder" || !link.linked) throw new Error(STALE_TARGET);
  const describe = (entry: ExplorerEntry): ExplorerItemInfo => {
    const info = describeEntry(entries, entry, index);
    if (info.source) Object.freeze(info.source);
    return Object.freeze(info);
  };
  for (const id of command.entryIds) {
    const entry = typeof id === "string" ? index.byId.get(id) : undefined;
    if (!entry || getContainingLinkId(index, entry.parent) !== link.id) throw new Error(STALE_TARGET);
  }
  const roots = selectionRoots(entries, command.entryIds);
  const adding = operation === "createFile" || operation === "createFolder" || operation === "upload";
  if (adding && roots.length) throw new Error("追加する操作には、対象の項目を指定できません");
  const folder = adding || operation === "move" || operation === "copy" ? index.byId.get(command.folderId as string) : undefined;
  if ((adding || operation === "move" || operation === "copy")
    && (folder?.kind !== "folder" || getContainingLinkId(index, folder.id) !== link.id)) throw new Error(STALE_FOLDER);
  const result = (request: ExplorerLinkedRequest["request"], folderIds: readonly string[], checks: readonly ExplorerEntryPermissionCheck[]): ExplorerLinkedRequest =>
    ({ request: Object.freeze(request), folderIds: [...new Set(folderIds)], checks });
  const about = { link: describe(link) }, ids = roots.map(entry => entry.id), parents = roots.map(entry => entry.parent);
  if (operation === "createFile" || operation === "createFolder")
    return result({ ...about, folder: describe(folder!), name: normalizeEntryName(command.name) }, [folder!.id], [{ id: folder!.id, operation }]);
  if (operation === "upload")
    return result({ ...about, folder: describe(folder!), files: Object.freeze([...files]) }, [folder!.id], [{ id: folder!.id, operation }]);
  if (!roots.length) return null;
  if (operation === "rename") {
    if (roots.length !== 1) throw new Error("名前を変更する項目を1つ選択してください");
    const name = renamedEntryName(roots[0], command.name);
    return name === roots[0].name ? null : result({ ...about, entry: describe(roots[0]), name }, parents, checksForExplorerEntries(ids, operation));
  }
  if (operation === "delete")
    return result({ ...about, entries: Object.freeze(roots.map(describe)) }, parents, checksForExplorerEntries(ids, operation));
  assertNotIntoItself(entries, link.id, roots, folder!.id);
  const placed = operation === "move" ? roots.filter(entry => entry.parent !== folder!.id) : roots;
  if (!placed.length) return null;
  return result({ ...about, entries: Object.freeze(placed.map(describe)), folder: describe(folder!) },
    operation === "move" ? [...placed.map(entry => entry.parent), folder!.id] : [folder!.id],
    [...checksForExplorerEntries(placed.map(entry => entry.id), operation), { id: folder!.id, operation, destination: true }]);
}
