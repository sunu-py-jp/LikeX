import type {
  ExplorerAction, ExplorerAttributeValue, ExplorerContextMenuItem, ExplorerContextMenuPlacement, ExplorerContextMenuProvider,
  ExplorerEntry, ExplorerEntryAttributes, ExplorerEvent, ExplorerExternalDropContext, ExplorerExternalDropOptions,
  ExplorerHeaderAction, ExplorerHeaderButton, ExplorerHeaderDropdown, ExplorerHeaderItem, ExplorerHeaderItemContext,
  ExplorerHeaderItemPlacement, ExplorerHeaderItemProvider, ExplorerItemInfo, ExplorerPickerProps, ExplorerPopupProps, ExplorerProps,
  ExplorerSaveHandler,
} from "../src";
import type { ExplorerEntryAttributes as ModelAttributes, ExplorerAction as ModelAction } from "../src/model";

// ---- Attributes: host-owned data on an entry ----

export const attributes = { provider: "google-sheets", documentId: "sheet-1", tags: ["売上", 2026], options: { shared: true, owner: null } } satisfies ExplorerEntryAttributes;
export const nested: ExplorerAttributeValue = [{ depth: [1, "two", false, null] }];
export const linked: ExplorerEntry = { id: "sheet", parent: "root", name: "売上.xlsx", kind: "file", size: 0, mime: "", source: null,
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", favorite: 0, attributes };
export const createLinked = { action: "createFile", name: "売上.xlsx", attributes } satisfies ExplorerAction;
export const createLinkedFolder = { action: "create", name: "共有ドライブ", attributes: { provider: "google-drive" } } satisfies ExplorerAction;
export const headless: ModelAction = { action: "createFile", name: "議事録.docx", attributes: attributes satisfies ModelAttributes };
export const readProvider = (info: ExplorerItemInfo): ExplorerAttributeValue | undefined => info.attributes?.provider;
export const saveLinked: ExplorerSaveHandler = payload => {
  const documents = payload.changes.created.filter(entry => entry.attributes?.provider === "google-sheets").map(entry => entry.attributes?.documentId);
  void documents;
};
// @ts-expect-error Attributes are an object, so that unrelated integrations can share an entry.
export const scalarAttributes: ExplorerEntryAttributes = "google-sheets";
// @ts-expect-error Values must survive JSON: no dates, functions or files.
export const dateAttributes: ExplorerEntryAttributes = { createdAt: new Date() };
// @ts-expect-error undefined is not a JSON value; leave the key out.
export const undefinedAttribute: ExplorerEntryAttributes = { documentId: undefined };
export function readonlyAttributes(entry: ExplorerEntry) {
  // @ts-expect-error Attributes are replaced as a whole by the host, never edited in place.
  if (entry.attributes) entry.attributes.documentId = "changed";
}

// ---- Context menu: items beside the built-in creation commands ----

export const createPlacement: ExplorerContextMenuPlacement = "create";
// Favorites and the recent list have no folder to create in: parentId is null there.
export const menuProvider: ExplorerContextMenuProvider = context => {
  if (context.target.kind !== "background" || context.target.parentId === null) return [];
  const parent = context.target.parentId;
  return [{ id: "new-sheet", label: "スプレッドシートを追加", placement: createPlacement,
    onSelect: () => ({ change: { type: "action", action: { action: "createFile", name: "無題のスプレッドシート.xlsx", parent,
      attributes: { provider: "google-sheets" } } } }) }];
};
// @ts-expect-error Only the published placement is accepted.
export const invalidPlacement: ExplorerContextMenuItem = { id: "x", label: "x", placement: "top", onSelect() {} };

// ---- Header items ----

export const share: ExplorerHeaderButton = { id: "share", label: "共有", title: "1件選択してください",
  onSelect(context: ExplorerHeaderItemContext, operation) {
    const names: readonly string[] = context.selectedEntries.map(entry => entry.name);
    const signal: AbortSignal = operation.signal;
    void [names, signal, context.location.path, context.container];
  } };
export const exportCsv: ExplorerHeaderAction = { id: "csv", label: "CSV", disabled: false, async onSelect() {} };
export const exportMenu: ExplorerHeaderDropdown = { id: "export", label: "書き出し", items: [exportCsv] };
export const overflowPlacement: ExplorerHeaderItemPlacement = "menu";
export const audit: ExplorerHeaderItem = { id: "audit", label: "操作履歴", placement: overflowPlacement, onSelect() {} };
export const addFolder: ExplorerHeaderItem = { id: "add", label: "案件フォルダ",
  onSelect: () => ({ description: "案件フォルダを作ります", change: { type: "action", action: { action: "create", name: "案件" } } }) };
export const headerProvider: ExplorerHeaderItemProvider = context =>
  [{ ...share, disabled: context.selectedEntries.length !== 1 }, exportMenu, audit, addFolder];
export const headerProps = { initialEntries: [], getHeaderItems: headerProvider, getContextMenuItems: menuProvider } satisfies ExplorerProps;
export const headerPopup = { ...headerProps, renderTrigger: () => null } satisfies ExplorerPopupProps;
export function headerEvents(event: ExplorerEvent) {
  if (event.type !== "context-menu") return;
  const fromHeader: boolean = event.source === "header";
  return fromHeader;
}
// @ts-expect-error The header has no clicked target.
export const noTarget = (context: ExplorerHeaderItemContext) => context.target;
// @ts-expect-error A dropdown opens its list; it has no action of its own.
export const dropdownWithAction: ExplorerHeaderDropdown = { id: "x", label: "x", items: [], onSelect() {} };
// @ts-expect-error The same holds in a provider's list, where an item is typed as the union of both shapes.
export const listedDropdownWithAction: ExplorerHeaderItem = { id: "x", label: "x", items: [], onSelect() {} };
// @ts-expect-error A child of a dropdown is a plain action: dropdowns do not nest.
export const nestedDropdown: ExplorerHeaderDropdown = { id: "x", label: "x", items: [{ id: "y", label: "y", items: [] }] };
// @ts-expect-error A dropdown is a toolbar button; the overflow menu holds plain items.
export const dropdownInMenu: ExplorerHeaderDropdown = { id: "x", label: "x", items: [], placement: "menu" };
// @ts-expect-error Placements are a closed union.
export const invalidHeaderPlacement: ExplorerHeaderButton = { id: "x", label: "x", placement: "sidebar", onSelect() {} };
// @ts-expect-error The provider is synchronous; work belongs in onSelect.
export const asyncHeaderProvider: ExplorerHeaderItemProvider = async () => [];
// @ts-expect-error The read-only picker has no host commands.
export const pickerHeader: ExplorerPickerProps = { initialEntries: [], onConfirm() {}, getHeaderItems: headerProvider };

// ---- Drops from the host's own elements ----

export const externalDrop: ExplorerExternalDropOptions = {
  types: ["application/x-myapp-attachment"],
  async onDrop(context: ExplorerExternalDropContext, operation) {
    const { id } = JSON.parse(context.data["application/x-myapp-attachment"]) as { id: string };
    const response = await fetch(`/attachments/${id}`, { signal: operation.signal });
    const destination: string = context.parentId;
    void [destination, context.location.kind, context.tabId, context.windowId, context.container];
    return [new File([await response.blob()], "添付.pdf")];
  },
};
export const nothingToAdd: ExplorerExternalDropOptions = { types: ["text/uri-list"], onDrop() {} };
export const dropProps = { initialEntries: [], externalDrop } satisfies ExplorerProps;
export const dropPopup = { ...dropProps, renderTrigger: () => null } satisfies ExplorerPopupProps;
// @ts-expect-error The handler returns File objects, not URLs or entries.
export const urlDrop: ExplorerExternalDropOptions = { types: ["text/uri-list"], onDrop: () => ["https://example.test/a.pdf"] };
// @ts-expect-error Types are listed, even a single one.
export const singleType: ExplorerExternalDropOptions = { types: "text/uri-list", onDrop() {} };
// @ts-expect-error A registration without a handler would accept drags and then do nothing.
export const missingHandler: ExplorerExternalDropOptions = { types: ["text/uri-list"] };
// @ts-expect-error The read-only picker does not take drops.
export const pickerDrop: ExplorerPickerProps = { initialEntries: [], onConfirm() {}, externalDrop };
export function readonlyDrop(context: ExplorerExternalDropContext) {
  // @ts-expect-error The destination was fixed at the drop.
  context.parentId = "root";
  // @ts-expect-error The dropped data is a snapshot.
  context.data["text/plain"] = "changed";
}
