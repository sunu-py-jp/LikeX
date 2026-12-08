import type { ExplorerEntry, ExplorerItemInfo, ExplorerLinkedFoldersOptions, ExplorerLinkedOperations } from "@likex/explorer";

/** Document libraries the demo pretends to reach. A real host lists and changes them through its own API. */
export const linkedLibraries = { sales: "営業部の提案資料", rules: "総務部の社内規程" } as const;
export type LinkedLibrary = keyof typeof linkedLibraries;

type RemoteItem = { id: string; parent: string | null; name: string; kind: "file" | "folder"; body?: Blob; updatedAt: string };

const seededAt = "2026-11-20T02:00:00.000Z";
const SOURCE = "sharepoint:";
const wait = (milliseconds: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(new DOMException("中止しました", "AbortError"));
  const timer = setTimeout(resolve, milliseconds);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("中止しました", "AbortError")); }, { once: true });
});

/** An in-memory stand-in for SharePoint: what is inside a link lives here, never in the Explorer's listing. */
export function createLinkedFolderSource() {
  const libraries = new Map<string, Map<string, RemoteItem>>(Object.keys(linkedLibraries).map(key => [key, new Map()]));
  let sequence = 0;
  const put = (items: Map<string, RemoteItem>, parent: string | null, name: string, body?: Blob, updatedAt = new Date().toISOString()) => {
    const item: RemoteItem = { id: `item-${++sequence}`, parent, name, kind: body ? "file" : "folder", ...(body ? { body } : {}), updatedAt };
    items.set(item.id, item);
    return item;
  };
  const seed = (library: LinkedLibrary, parent: string | null, name: string, text?: string) =>
    put(libraries.get(library)!, parent, name, text === undefined ? undefined : new Blob([text], { type: "text/plain" }), seededAt).id;
  const year = seed("sales", null, "2026年度");
  seed("sales", year, "提案書_東雲製作所.txt", "東雲製作所向けの提案書（デモ用の本文）\n");
  seed("sales", year, "見積条件.txt", "支払条件: 月末締め翌月末払い\n");
  seed("sales", seed("sales", null, "テンプレート"), "提案書の型.md", "# 提案書\n\n## 背景\n\n## 提案内容\n");
  seed("sales", null, "はじめにお読みください.txt", "このフォルダの中身は、リンク先（デモではメモリ上の仮の保存先）にあります。\n");
  seed("rules", null, "就業規則.txt", "第1条 この規則は…（デモ用の本文）\n");
  seed("rules", null, "経費精算の手順.md", "# 経費精算\n\n1. 領収書を添付\n2. 上長が承認\n");
  seed("rules", seed("rules", null, "様式"), "休暇届.txt", "休暇届（様式）\n");

  // `attributes` can be changed from the screen, so the library is looked up, never trusted.
  const libraryOf = (link: ExplorerItemInfo) => {
    const key = link.attributes?.library, items = typeof key === "string" ? libraries.get(key) : undefined;
    if (typeof key !== "string" || !items) throw new Error("リンク先のライブラリが見つかりません");
    return { key, items };
  };
  // IDs are unique over the whole listing, so every entry carries its link's ID in front.
  const remoteId = (link: ExplorerItemInfo, entry: ExplorerItemInfo) => entry.linked ? null : entry.id.slice(link.id.length + 1);
  const toEntry = (linkId: string, library: string, parent: string, item: RemoteItem): ExplorerEntry => ({
    id: `${linkId}/${item.id}`, parent, name: item.name, kind: item.kind, size: item.body?.size ?? 0, mime: item.body?.type ?? "",
    createdAt: item.updatedAt, updatedAt: item.updatedAt, favorite: 0,
    source: item.kind === "file" ? { kind: "existing", id: `${SOURCE}${library}:${item.id}` } : null,
  });
  const find = (items: Map<string, RemoteItem>, link: ExplorerItemInfo, entry: ExplorerItemInfo) => {
    const item = items.get(remoteId(link, entry) ?? "");
    if (!item) throw new Error(`「${entry.name}」はリンク先にありません`);
    return item;
  };
  const folderOf = (items: Map<string, RemoteItem>, link: ExplorerItemInfo, folder: ExplorerItemInfo) => {
    const id = remoteId(link, folder);
    if (id !== null && items.get(id)?.kind !== "folder") throw new Error("リンク先のフォルダが見つかりません");
    return id;
  };
  const child = (items: Map<string, RemoteItem>, parent: string | null, name: string, except?: string) =>
    [...items.values()].find(item => item.parent === parent && item.id !== except && item.name.toLowerCase() === name.toLowerCase());

  const load: ExplorerLinkedFoldersOptions["load"] = async ({ link, folder }, { signal }) => {
    await wait(450, signal);
    const { key, items } = libraryOf(link), parent = folderOf(items, link, folder);
    return [...items.values()].filter(item => item.parent === parent).map(item => toEntry(link.id, key, folder.id, item));
  };

  /** The demo's host takes on these five. Copying and new empty files are left out, so they stay unavailable inside a link. */
  const operations: ExplorerLinkedOperations = {
    async createFolder({ link, folder, name }, { signal }) {
      await wait(700, signal);
      const { items } = libraryOf(link), parent = folderOf(items, link, folder);
      if (child(items, parent, name)) throw new Error(`「${name}」は既にリンク先にあります`);
      put(items, parent, name);
    },
    async upload({ link, folder, files }, { signal }) {
      const { items } = libraryOf(link), top = folderOf(items, link, folder);
      for (const { file, relativePath } of files) {
        await wait(600, signal);
        const names = relativePath.split("/");
        let parent = top;
        for (const name of names.slice(0, -1)) {
          const existing = child(items, parent, name);
          if (existing && existing.kind !== "folder") throw new Error(`「${name}」と同じ名前のファイルがリンク先にあります`);
          parent = (existing ?? put(items, parent, name)).id;
        }
        // What happens to a same name is this host's decision: the demo replaces the file.
        const existing = child(items, parent, names[names.length - 1]);
        if (existing?.kind === "folder") throw new Error(`「${existing.name}」と同じ名前のフォルダがリンク先にあります`);
        if (existing) Object.assign(existing, { body: file, updatedAt: new Date().toISOString() });
        else put(items, parent, names[names.length - 1], file);
      }
    },
    async rename({ link, entry, name }, { signal }) {
      await wait(700, signal);
      const { items } = libraryOf(link), item = find(items, link, entry);
      if (child(items, item.parent, name, item.id)) throw new Error(`「${name}」は既にリンク先にあります`);
      Object.assign(item, { name, updatedAt: new Date().toISOString() });
    },
    async delete({ link, entries }, { signal }) {
      await wait(700, signal);
      const { items } = libraryOf(link), removed = entries.map(entry => find(items, link, entry).id);
      for (let index = 0; index < removed.length; index++) {
        for (const item of items.values()) if (item.parent === removed[index]) removed.push(item.id);
        items.delete(removed[index]);
      }
    },
    async move({ link, entries, folder }, { signal }) {
      await wait(700, signal);
      const { items } = libraryOf(link), parent = folderOf(items, link, folder), moved = entries.map(entry => find(items, link, entry));
      for (const item of moved) if (child(items, parent, item.name, item.id)) throw new Error(`移動先に「${item.name}」が既にあります`);
      for (const item of moved) item.parent = parent;
    },
  };

  /** The body of a file inside a link; undefined for a source ID that is not this source's. */
  function read(sourceId: string): Blob | undefined {
    if (!sourceId.startsWith(SOURCE)) return undefined;
    const [library, id] = sourceId.slice(SOURCE.length).split(":");
    const body = libraries.get(library)?.get(id)?.body;
    if (!body) throw new Error("リンク先のファイルが見つかりません");
    return body;
  }

  return { load, operations, read };
}
