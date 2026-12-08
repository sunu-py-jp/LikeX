"use client";

import { useInsertionEffect, useLayoutEffect, useRef } from "react";
import type { ExplorerLinkedCommand, ExplorerLinkedOperation } from "../model/linked-folders";
import type { ExplorerNotification } from "../model/notifications";
import { describeUploadRejections } from "../model/upload-notification";
import type { ExplorerLinkedExecution, useExplorerDraft } from "./use-explorer-draft";

type Options = {
  draft: ReturnType<typeof useExplorerDraft>;
  ownerDocument: Document | null;
  notify: (kind: "success" | "error" | "info", message: string, options?: Pick<ExplorerNotification, "description" | "details" | "hint" | "persistent">) => unknown;
  showProgress: (notification: ExplorerNotification, cancel: () => boolean, cancelled?: string) => () => void;
};

/** While the host works, and once it has finished. `{count}` is the number of files handed over. */
const labels: Record<ExplorerLinkedOperation, readonly [running: string, done: string]> = {
  createFolder: ["リンク先にフォルダを作成しています", "リンク先にフォルダを作成しました"],
  createFile: ["リンク先にファイルを作成しています", "リンク先にファイルを作成しました"],
  upload: ["リンク先に{count}ファイルを追加しています", "リンク先に{count}ファイルを追加しました"],
  rename: ["リンク先の名前を変更しています", "リンク先の名前を変更しました"],
  delete: ["リンク先から削除しています", "リンク先から削除しました"],
  move: ["リンク先で移動しています", "リンク先で移動しました"],
  copy: ["リンク先でコピーしています", "リンク先でコピーしました"],
};

/** Changes to what a link shows, as one pane presents them: progress with a way to cancel, then the outcome. */
export function useExplorerLinkedOperations(options: Options) {
  const current = useRef(options);
  useInsertionEffect(() => { current.current = options; }, [options]);
  const mounted = useRef(true);
  // The request belongs to the shared draft and outlives this pane: closing a detached window
  // only ends the reporting here. The draft tells the host to stop when the Explorer goes away.
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  /**
   * Ask the host to carry out the command. A refusal is thrown, to be shown where the command
   * was given, and null means there is nothing to do. The promise tells whether the host did
   * it, once the outcome has been shown; it does not reject.
   */
  function start(command: ExplorerLinkedCommand, execution: ExplorerLinkedExecution = {}): Promise<boolean> | null {
    const latest = current.current;
    if (!mounted.current || latest.ownerDocument?.defaultView?.closed || execution.signal?.aborted) return null;
    const controller = new AbortController();
    const prepared = latest.draft.prepareLinked(command, { ...execution, signal: controller.signal });
    if (!prepared) return null;
    const abort = () => controller.abort();
    execution.signal?.addEventListener("abort", abort, { once: true });
    const [progress, done] = labels[command.operation].map(text => text.replace("{count}", String(prepared.fileCount)));
    const dismiss = latest.showProgress({ kind: "progress", message: progress, persistent: true }, () => {
      if (controller.signal.aborted) return false;
      controller.abort();
      return true;
    }, "処理を中止しました");
    return prepared.run().then(finished => {
      dismiss();
      if (!finished || !mounted.current) return finished;
      const { notify } = current.current, left = prepared.rejections;
      // Only an upload leaves files out: those the upload limits do not admit.
      if (left.length) notify("info", `リンク先に${prepared.fileCount}ファイルを追加し、${left.length}ファイルを除外しました`,
        { ...describeUploadRejections(left), persistent: true });
      else notify("success", done);
      return true;
    }, error => {
      dismiss();
      if (mounted.current && !controller.signal.aborted) current.current.notify("error", "リンク先で処理できませんでした", {
        description: error instanceof Error && error.message ? error.message : "もう一度お試しください",
      });
      return false;
    }).finally(() => execution.signal?.removeEventListener("abort", abort));
  }
  return { start };
}
