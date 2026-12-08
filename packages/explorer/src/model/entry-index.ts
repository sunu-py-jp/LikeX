import { nameKey } from "./text";

type IndexableEntry = { id: string; parent: string; name?: string; kind?: string; size?: number; linked?: boolean };
export type EntryIndex<T extends IndexableEntry> = {
  byId: ReadonlyMap<string, T>;
  positions: ReadonlyMap<string, number>;
  childrenByParent: ReadonlyMap<string, readonly T[]>;
  folderChildrenByParent: ReadonlyMap<string, readonly T[]>;
  namesByParent: ReadonlyMap<string, ReadonlyMap<string, T>>;
  searchNames: ReadonlyMap<string, string>;
  paths: Map<string, string>;
  /** For each folder already asked about: the linked folder it is or lies in, or null. Empty without links. */
  links: Map<string, string | null>;
  hasLinks: boolean;
  totalSize: number;
  fileCount: number;
};

const indexes = new WeakMap<readonly IndexableEntry[], EntryIndex<IndexableEntry>>();

/** Add an existing entry and its ancestors up to the virtual root. The target
 * must already contain the ancestors of any IDs in it, so shared paths stop early. */
export function addEntryAndAncestors(
  target: Set<string>,
  id: string,
  byId: ReadonlyMap<string, { parent: string }>,
): void {
  let current = id;
  while (!target.has(current)) {
    if (current === "root") { target.add(current); break; }
    const entry = byId.get(current);
    if (!entry) break;
    target.add(current);
    current = entry.parent;
  }
}

/** A draft's immutable array owns one shared index. Mutable external arrays
 * are deliberately rebuilt so callers can still edit their own input data. */
export function getEntryIndex<T extends IndexableEntry>(entries: readonly T[]): EntryIndex<T> {
  const cached = indexes.get(entries);
  if (cached) return cached as EntryIndex<T>;
  const byId = new Map<string, T>();
  const positions = new Map<string, number>();
  const childrenByParent = new Map<string, T[]>();
  const folderChildrenByParent = new Map<string, T[]>();
  const namesByParent = new Map<string, Map<string, T>>();
  const searchNames = new Map<string, string>();
  let totalSize = 0, fileCount = 0, hasLinks = false;
  entries.forEach((entry, position) => {
    if (entry.linked) hasLinks = true;
    byId.set(entry.id, entry);
    positions.set(entry.id, position);
    const children = childrenByParent.get(entry.parent) ?? [];
    children.push(entry);
    childrenByParent.set(entry.parent, children);
    if (entry.kind === "folder") {
      const folders = folderChildrenByParent.get(entry.parent) ?? [];
      folders.push(entry);
      folderChildrenByParent.set(entry.parent, folders);
    } else if (entry.kind === "file") fileCount++;
    totalSize += entry.size ?? 0;
    if (entry.name !== undefined) {
      const names = namesByParent.get(entry.parent) ?? new Map<string, T>();
      const key = nameKey(entry.name);
      if (!names.has(key)) names.set(key, entry);
      namesByParent.set(entry.parent, names);
      searchNames.set(entry.id, entry.name.toLocaleLowerCase("ja-JP"));
    }
  });
  const index = { byId, positions, childrenByParent, folderChildrenByParent, namesByParent, searchNames,
    totalSize, fileCount, paths: new Map([["root", "/"]]), links: new Map<string, string | null>(), hasLinks };
  if (Object.isFrozen(entries) && entries.every(Object.isFrozen)) indexes.set(entries, index);
  return index;
}

/**
 * The linked folder that holds what is placed in `folderId`: that folder itself when it is a
 * link, or the link above it. Undefined in the listing proper. Only a view that shows a link's
 * contents beside the listing has such entries.
 */
export function getContainingLinkId<T extends IndexableEntry>(index: EntryIndex<T>, folderId: string): string | undefined {
  if (!index.hasLinks) return undefined;
  const visited: string[] = [];
  let current = folderId, found: string | null = null;
  while (current !== "root") {
    const known = index.links.get(current);
    if (known !== undefined) { found = known; break; }
    const entry = index.byId.get(current);
    if (!entry || visited.includes(current)) break;
    visited.push(current);
    if (entry.linked) { found = current; break; }
    current = entry.parent;
  }
  for (const id of visited) index.links.set(id, found);
  return found ?? undefined;
}

/** Traverse only the selected subtree; preserve source ordering for callbacks. */
export function subtreeEntries<T extends IndexableEntry>(entries: readonly T[], id: string): T[] {
  const index = getEntryIndex(entries);
  const found: T[] = [];
  const seen = new Set<string>();
  const pending = [id];
  while (pending.length) {
    const current = pending.pop()!;
    if (seen.has(current)) continue;
    seen.add(current);
    const entry = index.byId.get(current);
    if (entry) found.push(entry);
    for (const child of index.childrenByParent.get(current) ?? []) pending.push(child.id);
  }
  return found.sort((a, b) => index.positions.get(a.id)! - index.positions.get(b.id)!);
}
