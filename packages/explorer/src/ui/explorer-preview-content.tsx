"use client";

import { useMemo } from "react";
import type { ExplorerProps } from "../props";
import type { ExplorerEntry } from "../model/draft";
import { createPreviewRequest } from "../model/preview";
import FilePreview from "./file-preview";
import { ExplorerPreviewError } from "./explorer-preview-error";

type PreviewContentProps = Pick<ExplorerProps,
  "readFile" | "renderPreview" | "resolvePreviewSource" | "getProcessingLabel"> & {
  entries: readonly ExplorerEntry[];
  entry: ExplorerEntry;
  processing: boolean;
  allowDownload: boolean;
  previewOptions?: ExplorerProps["preview"];
};

/** The host's label for a file being processed; a failing label is reported, not thrown. */
export function previewProcessingLabel(entries: readonly ExplorerEntry[], id: string, processing: boolean,
  getProcessingLabel: ExplorerProps["getProcessingLabel"]): string | undefined {
  if (!processing || !getProcessingLabel) return undefined;
  try {
    const labelRequest = createPreviewRequest(entries, id);
    return labelRequest ? getProcessingLabel(labelRequest) : undefined;
  } catch {
    return "処理状況を確認できません";
  }
}

/** Create the built-in element lazily: an override never mounts its loader. */
export function ExplorerPreviewContent({ entries, entry, processing, allowDownload,
  readFile, renderPreview, resolvePreviewSource, getProcessingLabel, previewOptions,
}: PreviewContentProps) {
  // Both callback payloads and inspectable React element props are isolated
  // descriptions. Host presentation code never receives the live draft entry.
  const request = createPreviewRequest(entries, entry.id);
  const defaultRequest = useMemo(() => {
    const copy = createPreviewRequest(entries, entry.id);
    if (copy?.source) Object.freeze(copy.source);
    return copy ? Object.freeze(copy) : null;
  }, [entries, entry.id]);
  if (!request || !defaultRequest) return null;
  const processingLabel = previewProcessingLabel(entries, entry.id, processing, getProcessingLabel);
  const defaultPreview = <FilePreview entry={defaultRequest} request={defaultRequest}
    readFile={readFile} allowDownload={allowDownload} resolvePreviewSource={resolvePreviewSource}
    processing={processing} processingLabel={processingLabel} previewOptions={previewOptions} />;
  try {
    return renderPreview?.({ entry: request, processing, processingLabel, allowDownload, defaultPreview }) ?? defaultPreview;
  } catch (error) {
    return <ExplorerPreviewError error={error} />;
  }
}
