"use client";

import { isValidElement, useMemo, type ReactElement, type ReactNode } from "react";
import { ArrowDownToLine, Eye, FolderOpen } from "lucide-react";
import type {
  ExplorerDetailsAction,
  ExplorerDetailsProperty,
  ExplorerDetailsPropertyContext,
  ExplorerDetailsPropertyProvider,
} from "../props";
import type { ExplorerEntry } from "../model/draft";
import { describeEntry, type ExplorerItemInfo } from "../model/item-info";
import { formatEntryDate, formatSize, getEntryPath, subtreeEntries } from "../model/entries";
import { createPreviewRequest } from "../model/preview";
import { useExplorerFields } from "../state/explorer-context";
import { useExplorerOperationDenials } from "../state/use-explorer-operation-denials";
import { Dialog } from "./explorer-overlays";
import { iconButtonClass } from "./explorer-controls";
import { FileIcon } from "./explorer-file-icon";
import { previewProcessingLabel } from "./explorer-preview-content";
import { ExplorerPreviewError } from "./explorer-preview-error";
import FilePreview from "./file-preview";

const mediaClass = "lxe:mb-4 lxe:grid lxe:h-[170px] lxe:w-full lxe:place-items-center lxe:rounded-xl lxe:border " +
  "lxe:border-[var(--explorer-border)] lxe:bg-[var(--explorer-panel)]";

function isPropertyValue(value: unknown) {
  return value === null || value === undefined || typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value)) || isValidElement(value);
}

/** Check every row the host returns: one malformed row rejects the list, so nothing is shown half-checked. */
export function resolveExplorerDetailsProperties(
  provider: ExplorerDetailsPropertyProvider,
  context: ExplorerDetailsPropertyContext,
): readonly ExplorerDetailsProperty[] {
  const rows: unknown = provider(context);
  if (!Array.isArray(rows)) throw new Error("詳細の項目を配列で返してください");
  const ids = new Set<string>();
  return Object.freeze(rows.map((row: Partial<ExplorerDetailsProperty> | null) => {
    if (!row || typeof row !== "object" || typeof row.id !== "string" || !row.id.trim() || ids.has(row.id) ||
      typeof row.label !== "string" || !row.label.trim() || !isPropertyValue(row.value))
      throw new Error("詳細の項目のID・表示名・値を正しく指定してください。IDは重複できません");
    ids.add(row.id);
    return Object.freeze({ id: row.id, label: row.label, value: row.value ?? null });
  }));
}

function ActionButton({ action, icon }: { action: ExplorerDetailsAction; icon: ReactElement }) {
  return <button type="button" className={iconButtonClass} aria-label={action.label} title={action.reason ?? action.label}
    disabled={action.disabled} onClick={action.run}>
    {icon}
  </button>;
}

/** What the details panel shows for one entry: the parts the host may rearrange, then the host's choice. */
export function ExplorerDetailsPanel({ entry }: { entry: ExplorerEntry }) {
  const {
    entries, rootLabel, selected, features, fileActivationEnabled, externalDownload, openEntry, download, setDetailId,
    readFile, resolvePreviewSource, previewOptions, processingEntryIds, getProcessingLabel,
    renderDetailsMedia, getDetailsProperties, renderDetails,
  } = useExplorerFields("entries", "rootLabel", "selected", "features", "fileActivationEnabled", "externalDownload",
    "openEntry", "download", "setDetailId", "readFile", "resolvePreviewSource", "previewOptions", "processingEntryIds",
    "getProcessingLabel", "renderDetailsMedia", "getDetailsProperties", "renderDetails");
  const file = entry.kind === "file";
  const target = useMemo(() => [entry.id], [entry.id]);
  const refused = useExplorerOperationDenials({
    download: features.download ? target : undefined,
    preview: file && features.preview ? target : undefined,
  });
  const size = useMemo(() => file ? entry.size
    : subtreeEntries(entries, entry.id).reduce((sum, item) => sum + item.size, 0), [entries, entry, file]);
  // Each host sees its own copy: nothing it changes reaches the draft.
  const info = useMemo<ExplorerItemInfo>(() => {
    const described = describeEntry(entries, entry);
    return Object.freeze({ ...described, source: described.source && Object.freeze({ ...described.source }) });
  }, [entries, entry]);

  const close = () => setDetailId(null);
  // Opening a file from here is refused only where it opens the preview: a picker chooses the file instead.
  const openReason = file && !fileActivationEnabled ? refused.preview : undefined;
  const open: ExplorerDetailsAction | undefined = !file || features.preview ? Object.freeze({
    label: file ? "プレビュー" : "フォルダを開く",
    disabled: !!openReason,
    ...(openReason ? { reason: openReason } : {}),
    run() {
      if (openReason) return;
      close();
      openEntry(entry);
    },
  }) : undefined;
  const save: ExplorerDetailsAction | undefined = features.download ? Object.freeze({
    label: !file && !externalDownload ? "ZIPでダウンロード" : "ダウンロード",
    disabled: !!refused.download,
    ...(refused.download ? { reason: refused.download } : {}),
    run() { if (!refused.download) void download(entry); },
  }) : undefined;
  const allowPreview = !!open && !openReason && !(file && refused.preview);
  const allowDownload = !!save && !save.disabled;

  const header = <header data-explorer-details-header="" className="lxe:flex lxe:items-start lxe:gap-0.5 lxe:pr-6">
    <h2 className="lxe:min-w-0 lxe:flex-1 lxe:py-1 lxe:pr-1.5 lxe:text-[17px] lxe:leading-normal lxe:font-semibold lxe:wrap-anywhere">
      {entry.name}
    </h2>
    {open && <ActionButton action={open} icon={file ? <Eye size={17} aria-hidden="true" /> : <FolderOpen size={17} aria-hidden="true" />} />}
    {save && <ActionButton action={save} icon={<ArrowDownToLine size={17} aria-hidden="true" />} />}
  </header>;

  const defaultIcon = <FileIcon entry={entry} location="details" selected={selected.includes(entry.id)} large className="lxe:size-[58px]" />;
  // The header holds the same action for the keyboard and for readers; the icon is a larger target for the pointer.
  const iconMedia = open
    ? <button type="button" data-explorer-details-media="" tabIndex={-1} aria-hidden="true" title={open.reason ?? open.label}
      disabled={open.disabled} onClick={open.run}
      className={`${mediaClass} lxe:cursor-pointer lxe:transition-colors lxe:hover:bg-[var(--explorer-hover)] lxe:disabled:cursor-not-allowed`}>
      {defaultIcon}
    </button>
    : <div data-explorer-details-media="" className={mediaClass}>{defaultIcon}</div>;
  let media: ReactElement | null = iconMedia;
  if (renderDetailsMedia) {
    // An element only describes the preview: the file is read where the host renders it.
    const request = file && features.preview && !refused.preview ? createPreviewRequest(entries, entry.id) : null;
    if (request?.source) Object.freeze(request.source);
    const processing = processingEntryIds.has(entry.id);
    const defaultPreview = request ? <FilePreview compact entry={Object.freeze(request)} request={request} readFile={readFile}
      allowDownload={allowDownload} resolvePreviewSource={resolvePreviewSource} previewOptions={previewOptions}
      processing={processing} processingLabel={previewProcessingLabel(entries, entry.id, processing, getProcessingLabel)} /> : undefined;
    let custom: ReactNode;
    try {
      custom = renderDetailsMedia(Object.freeze({ entry: info, defaultIcon, defaultPreview, allowPreview, allowDownload }));
    } catch (error) {
      custom = <ExplorerPreviewError error={error} message="内容を表示できませんでした。" />;
    }
    if (custom === false) media = null;
    else if (custom !== null && custom !== undefined)
      media = <div data-explorer-details-media="" className="lxe:mb-4 lxe:min-w-0">{custom}</div>;
  }

  const location = [rootLabel, ...getEntryPath(entries, entry.parent).map(item => item.name)].join(" / ");
  const defaultProperties: readonly ExplorerDetailsProperty[] = Object.freeze([
    { id: "location", label: "保存場所", value: location },
    { id: "size", label: "サイズ", value: formatSize(size) },
    { id: "createdAt", label: "作成日時", value: formatEntryDate(entry.createdAt) },
    { id: "updatedAt", label: "更新日時", value: formatEntryDate(entry.updatedAt) },
    ...(features.favorites ? [{ id: "favorite", label: "お気に入り", value: entry.favorite ? "登録済み" : "未登録" }] : []),
  ].map(row => Object.freeze(row)));
  let properties = defaultProperties;
  let propertyError: { error: unknown } | undefined;
  if (getDetailsProperties) {
    try {
      properties = resolveExplorerDetailsProperties(getDetailsProperties, Object.freeze({ entry: info, defaultProperties }));
    } catch (error) {
      properties = Object.freeze([]);
      propertyError = { error };
    }
  }
  const propertyList = propertyError
    ? <ExplorerPreviewError error={propertyError.error} message="詳細の項目を表示できませんでした。" className="lxe:my-3" />
    : <dl data-explorer-details-properties="" className="lxe:my-3">
      {properties.map(row => <div key={row.id} data-explorer-details-property={row.id}
        className="lxe:grid lxe:grid-cols-[80px_1fr] lxe:gap-3 lxe:border-b lxe:border-[var(--explorer-border)] lxe:py-1.5 lxe:text-xs lxe:leading-[1.7]">
        <dt className="lxe:text-[var(--explorer-muted)]">{row.label}</dt>
        <dd className="lxe:min-w-0 lxe:wrap-anywhere">{row.value ?? "—"}</dd>
      </div>)}
    </dl>;

  const defaultContent = <>{header}{media}{propertyList}</>;
  let content: ReactNode = defaultContent;
  if (renderDetails) {
    try {
      const custom = renderDetails(Object.freeze({
        entry: info, properties, close,
        actions: Object.freeze({ ...(open ? { open } : {}), ...(save ? { download: save } : {}) }),
        defaultHeader: header, defaultMedia: media, defaultPropertyList: propertyList, defaultContent,
      }));
      if (custom === false) content = null;
      else if (custom !== null && custom !== undefined) content = custom;
    } catch (error) {
      content = <ExplorerPreviewError error={error} message="詳細を表示できませんでした。" />;
    }
  }
  return <div data-explorer-details="" className="lxe:min-h-0">
    {/* The visible heading may be replaced: the panel keeps its name for readers. */}
    <Dialog.Title className="lxe:sr-only">{entry.name}</Dialog.Title>
    {content}
  </div>;
}
