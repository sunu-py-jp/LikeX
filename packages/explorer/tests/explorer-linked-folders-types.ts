import { createRef } from "react";
import type {
  ExplorerAction, ExplorerContextMenuProvider, ExplorerEntry, ExplorerEvent, ExplorerHandle, ExplorerItemInfo, ExplorerPickerProps,
  ExplorerProps, ExplorerLinkedCommand, ExplorerLinkedCommandTarget, ExplorerLinkedExecution, ExplorerLinkedFolderContext,
  ExplorerLinkedFolderLoadHandler, ExplorerLinkedFolderLoadRequest, ExplorerLinkedFoldersOptions, ExplorerLinkedOperation,
  ExplorerLinkedOperationEvent, ExplorerLinkedOperationRequests, ExplorerLinkedOperations, ExplorerLinkedRequest, ExplorerLinkedUploadFile,
} from "../src";
import { classifyExplorerLinkedAction, classifyExplorerLinkedUpload, useExplorerDraft } from "../src";
import {
  applyAction, classifyExplorerLinkedAction as classify, composeExplorerLinkedPermissions, createSnapshot, describeExplorerLinkedCommand,
  mergeExplorerLinkedEntries, prepareExplorerLinkedEntries, prepareExplorerLinkedUpload, replaceExplorerLinkedEntries,
} from "../src/model";
import type { ExplorerLinkedFoldersOptions as ModelOptions, ExplorerLinkedOperationEvent as ModelEvent } from "../src/model";

// ---- The link is an entry of the listing ----

export const link: ExplorerEntry = { id: "sales", parent: "root", name: "営業資料", kind: "folder", size: 0, mime: "", source: null,
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", favorite: 0,
  linked: true, attributes: { provider: "sharepoint", siteId: "sales", driveId: "documents" } };
export const addLink = { action: "create", name: "営業資料", parent: "root", linked: true, attributes: { provider: "sharepoint" } } satisfies ExplorerAction;
export const viaMenu: ExplorerContextMenuProvider = () => [{ id: "link", label: "SharePointのフォルダをリンク", placement: "create",
  onSelect: () => ({ change: { type: "action", action: addLink } }) }];
export const headless = applyAction(createSnapshot([]), addLink);
// @ts-expect-error The mark is a boolean: where the link leads belongs in attributes.
export const marked: ExplorerEntry = { ...link, linked: "sharepoint" };

// ---- Listing what a link shows ----

export const load: ExplorerLinkedFolderLoadHandler = async ({ link, folder }: ExplorerLinkedFolderLoadRequest, { signal }: ExplorerLinkedFolderContext) => {
  const response = await fetch(`/api/sharepoint/${String(link.attributes?.siteId)}/children?folder=${folder.linked ? "" : folder.id}`, { signal });
  return await response.json() as ExplorerEntry[];
};
export const viewOnly = { load } satisfies ExplorerLinkedFoldersOptions;
// @ts-expect-error Without a way to list them, linked folders cannot be shown.
export const withoutLoad: ExplorerLinkedFoldersOptions = { operations: {} };

// ---- Taking on changes inside a link ----

export const operations: ExplorerLinkedOperations = {
  async rename({ link, entry, name }, { signal }) { void [link.id, entry.linkId, name, signal]; },
  async delete({ entries }) { void entries.map(entry => entry.id); },
  async move({ entries, folder }) { void [entries.length, folder.path]; },
  async createFolder({ folder, name }) { void [folder.id, name]; },
  async upload({ folder, files }) {
    const first: ExplorerLinkedUploadFile | undefined = files[0];
    void [folder.id, first?.file.size, first?.name, first?.relativePath];
  },
};
export const editable = { load, operations } satisfies ExplorerLinkedFoldersOptions;
export const everyOperation: readonly ExplorerLinkedOperation[] = ["createFile", "createFolder", "upload", "rename", "delete", "move", "copy"];
export type RenameRequest = ExplorerLinkedOperationRequests["rename"];
// @ts-expect-error Favorites belong to the listing: a host cannot take them on for a link.
export const unknownOperation: ExplorerLinkedOperations = { favorite() {} };
// @ts-expect-error A handler reports failure by throwing; it does not return entries.
export const returning: ExplorerLinkedOperations = { rename: () => [link] };

// ---- The component ----

export const props: ExplorerProps = { initialEntries: [link], linkedFolders: editable, onSave() {},
  getEntryPermissions: entry => entry.kind !== "root" && entry.linkId && entry.name.endsWith(".lock") ? { delete: { allowed: false, message: "ロック中です" } } : undefined,
  renderIcon: ({ entry, defaultIcon }) => entry.linked || entry.linkId ? defaultIcon : undefined,
  onEvent(event: ExplorerEvent) {
    if (event.type !== "linked-operation") return;
    const reported: ExplorerLinkedOperationEvent = event;
    if (reported.status === "error") void reported.message;
    if (reported.operation === "upload") void [reported.fileCount, reported.rejections?.length];
  } };
export const explorer = createRef<ExplorerHandle>();
export const reload = (): Promise<boolean> | undefined => explorer.current?.reloadLinkedFolder("sales");
export const inside = (info: ExplorerItemInfo): string | undefined => info.linkId;
// @ts-expect-error The picker chooses among the listing's own entries; it does not list links.
export const picker: ExplorerPickerProps = { initialEntries: [], onConfirm() {}, linkedFolders: viewOnly };

// ---- The low-level hook and the model ----

export function useLowLevel(entries: readonly ExplorerEntry[], files: File[]) {
  const draft = useExplorerDraft({ initialEntries: entries, linkedFolders: editable, onSave() {} });
  const target: ExplorerLinkedCommandTarget = classifyExplorerLinkedAction(draft.getEntries(), { action: "delete", ids: ["file"] });
  const execution: ExplorerLinkedExecution = { signal: new AbortController().signal };
  if (target.kind === "linked") {
    const command: ExplorerLinkedCommand = target;
    const done: Promise<boolean> | undefined = draft.prepareLinked(command, execution)?.run();
    void done;
  }
  const upload = classifyExplorerLinkedUpload(draft.getEntries(), "sales");
  if (upload.kind === "linked") void draft.prepareLinked(upload, { files })?.rejections;
  void draft.reloadLinkedFolder("sales");
  return draft.getListingEntries();
}
export function model(listing: readonly ExplorerEntry[], response: unknown, files: File[]) {
  const children = prepareExplorerLinkedEntries(listing, "sales", response);
  const loaded = replaceExplorerLinkedEntries([], "sales", children);
  const shown: readonly ExplorerEntry[] = mergeExplorerLinkedEntries(listing, loaded.entries);
  const permissions = composeExplorerLinkedPermissions(undefined, operations);
  const target = classify(shown, { action: "rename", ids: [children[0].id], name: "新しい名前" });
  const request: ExplorerLinkedRequest | null = target.kind === "linked" ? describeExplorerLinkedCommand(shown, target) : null;
  const upload = prepareExplorerLinkedUpload(files, { allowedExtensions: [".pdf"], invalidFileBehavior: "skip" });
  return [permissions, request?.folderIds, upload.files.length, upload.rejections.length] as const;
}
export const modelOptions: ModelOptions = viewOnly;
export const modelEvent: ModelEvent = { type: "linked-operation", status: "start", operation: "delete", linkId: "sales", entryIds: ["a"] };
