import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Eraser, FileText, Presentation, Share2, Sheet } from "lucide-react";
import Explorer, {
  type ExplorerContextMenuProvider, type ExplorerEntry, type ExplorerEventHandler, type ExplorerExternalDropOptions,
  type ExplorerHandle, type ExplorerHeaderItemProvider, type ExplorerSaveHandler,
} from "@likex/explorer";
import "../../../packages/explorer/src/styles.css";
import "./demo/host-extensions-demo.css";

/** DataTransfer type of this page's own drag sources. */
const ATTACHMENT = "application/x-likex-demo-attachment";

const attachments = [
  { id: "mail-101", name: "見積書_第2版.txt", from: "受信メール", body: "見積金額: 1,280,000円\n有効期限: 2026年12月末" },
  { id: "chat-204", name: "打ち合わせメモ.md", from: "チャット", body: "# 打ち合わせメモ\n\n- 納期は1月中旬\n- 次回は12月10日" },
  { id: "scan-311", name: "検収チェックリスト.csv", from: "スキャン", body: "項目,結果\n外観,OK\n動作,OK" },
] as const;

/** External documents the demo pretends to know. A real host lists them through its own API. */
const providers = {
  "google-sheets": { label: "スプレッドシート", extension: ".xlsx", format: "Excel", Icon: Sheet, documents: ["売上集計", "在庫一覧", "予算管理"] },
  "google-docs": { label: "ドキュメント", extension: ".docx", format: "Word", Icon: FileText, documents: ["議事録", "提案書の下書き", "作業手順"] },
  "google-slides": { label: "スライド", extension: ".pptx", format: "PowerPoint", Icon: Presentation, documents: ["月次報告", "製品紹介", "キックオフ資料"] },
} as const;
type Provider = keyof typeof providers;
type PickRequest = { provider: Provider; container: HTMLElement | null; resolve(title: string | null): void };

const at = "2026-12-01T00:00:00.000Z";
const folder = (id: string, name: string): ExplorerEntry =>
  ({ id, parent: "root", name, kind: "folder", size: 0, mime: "", createdAt: at, updatedAt: at, favorite: 0, source: null });
function createWorkspace() {
  const files = new Map<string, Blob>([["body-readme", new Blob(["右クリック、ヘッダー、ドラッグで親アプリの機能を試せます。\n"], { type: "text/plain" })]]);
  const entries: ExplorerEntry[] = [folder("folder-projects", "案件"), folder("folder-shared", "共有資料"),
    { id: "file-readme", parent: "root", name: "はじめに.txt", kind: "file", size: files.get("body-readme")!.size, mime: "text/plain",
      createdAt: at, updatedAt: at, favorite: 0, source: { kind: "existing", id: "body-readme" } }];
  return { entries, files };
}
const wait = (milliseconds: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, milliseconds);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("中止しました", "AbortError")); }, { once: true });
});

export default function ExplorerHostDemo() {
  const explorerRef = useRef<ExplorerHandle>(null);
  const [initial] = useState(createWorkspace);
  const saved = useRef(initial);
  const [log, setLog] = useState<string[]>([]);
  const record = useCallback((line: string) => setLog(previous => [line, ...previous].slice(0, 14)), []);
  const [pick, setPick] = useState<PickRequest | null>(null);

  // ---- 1. Header: buttons, a dropdown and an overflow-menu entry ----
  const getHeaderItems = useCallback<ExplorerHeaderItemProvider>(context => {
    const selected = context.selectedEntries;
    return [
      { id: "share", label: "共有", icon: <Share2 size={16} />, disabled: selected.length !== 1,
        title: selected.length === 1 ? `「${selected[0].name}」を共有` : "共有する項目を1件選択してください",
        onSelect(captured) {
          record(`共有: ${captured.selectedEntries[0].path}`);
          explorerRef.current?.notify({ kind: "info", message: `「${captured.selectedEntries[0].name}」の共有画面を開きます（デモ）` });
        } },
      { id: "export", label: "書き出し", icon: <Download size={16} />, items: [
        { id: "export-list", label: "この一覧をCSVにして追加", disabled: context.readOnly || context.location.kind !== "folder",
          onSelect(captured) {
            if (captured.location.kind !== "folder") return;
            const parentId = captured.location.id;
            const rows = captured.getEntries().filter(entry => entry.parent === parentId)
              .map(entry => [entry.name, entry.kind === "folder" ? "フォルダ" : "ファイル", String(entry.size)].join(","));
            record(`書き出し: ${captured.location.path} の${rows.length}件`);
            // A returned change is applied by the Explorer, with its usual checks and same-name confirmation.
            return { description: `${captured.location.path} に「一覧.csv」を追加します。`,
              change: { type: "upload", parentId, files: [new File([["名前,種類,サイズ", ...rows].join("\n")], "一覧.csv", { type: "text/csv" })] } };
          } },
        { id: "export-names", label: "選択した項目の名前を記録", disabled: selected.length === 0,
          onSelect: captured => record(`名前: ${captured.selectedEntries.map(entry => entry.name).join("、")}`) },
      ] },
      { id: "audit", label: "操作履歴を消去", icon: <Eraser size={16} />, placement: "menu", disabled: log.length === 0, onSelect: () => setLog([]) },
    ];
  }, [record, log.length]);

  // ---- 2. Empty-space menu: placeholders for external documents ----
  const getContextMenuItems = useCallback<ExplorerContextMenuProvider>(context => {
    if (context.target.kind !== "background" || context.target.parentId === null || context.readOnly) return [];
    const parent = context.target.parentId;
    return (Object.keys(providers) as Provider[]).map(provider => {
      const { label, extension, Icon } = providers[provider];
      return {
        id: `add-${provider}`,
        label: `${label}を追加`,
        icon: <Icon />,
        placement: "create" as const,
        disabled: !context.features.createFile,
        async onSelect(captured, { signal }) {
          const title = await new Promise<string | null>(resolve => {
            setPick({ provider, container: captured.container, resolve });
            signal.addEventListener("abort", () => resolve(null), { once: true });
          });
          setPick(null);
          if (title === null) throw new DOMException("追加をキャンセルしました", "AbortError");
          // Same names are refused, so the host picks a free one.
          const taken = new Set(captured.getEntries().filter(entry => entry.parent === parent).map(entry => entry.name.toLowerCase()));
          let name = `${title}${extension}`;
          for (let index = 2; taken.has(name.toLowerCase()); index++) name = `${title} (${index})${extension}`;
          return { change: { type: "action", action: { action: "createFile", parent, name,
            attributes: { provider, documentId: `${provider}:${title}`, title } } } };
        },
      };
    });
  }, []);

  // ---- 3. Drops from this page's own elements ----
  const [externalDrop] = useState<ExplorerExternalDropOptions>(() => ({
    types: [ATTACHMENT],
    async onDrop(context, { signal }) {
      const { id } = JSON.parse(context.data[ATTACHMENT]) as { id: string };
      const attachment = attachments.find(item => item.id === id);
      if (!attachment) throw new Error("添付ファイルが見つかりません");
      record(`ドロップ: ${attachment.name} → ${context.parentId === "root" ? "ルート" : context.parentId}`);
      await wait(900, signal); // Stands in for the host's download.
      return [new File([attachment.body], attachment.name, { type: "text/plain" })];
    },
  }));

  // The demo's "server": on save, documents that are still placeholders are fetched and stored as Office files.
  const save = useCallback<ExplorerSaveHandler>(async payload => {
    const files = new Map<string, Blob>();
    const entries = payload.entries.map((entry): ExplorerEntry => {
      if (entry.kind === "folder" || !entry.source) return { ...entry, source: null };
      if (entry.source.kind === "existing") {
        const body = saved.current.files.get(entry.source.id);
        if (!body) throw new Error(`「${entry.name}」の保存済みファイルが見つかりません`);
        files.set(entry.source.id, body);
        return entry;
      }
      const sourceId = crypto.randomUUID();
      const provider = entry.attributes?.provider;
      if (typeof provider === "string" && Object.hasOwn(providers, provider) && entry.attributes?.fetched !== true) {
        const { label, format } = providers[provider as Provider];
        const body = new Blob([`デモのため外部サービスには接続していません。\n本番では、${label}「${String(entry.attributes?.title)}」を${format}形式で取得した内容をここへ保存します。\n`]);
        files.set(sourceId, body);
        record(`保存: ${label}「${String(entry.attributes?.title)}」を${format}として取得（デモ）`);
        return { ...entry, size: body.size, source: { kind: "existing", id: sourceId }, attributes: { ...entry.attributes, fetched: true } };
      }
      files.set(sourceId, entry.source.file);
      return { ...entry, source: { kind: "existing", id: sourceId } };
    });
    saved.current = { entries, files };
    return entries;
  }, [record]);
  const readFile = useCallback(async (sourceId: string) => {
    const body = saved.current.files.get(sourceId);
    if (!body) throw new Error("保存済みのファイルが見つかりません");
    return body;
  }, []);
  const onEvent = useCallback<ExplorerEventHandler>(event => {
    if (event.type === "context-menu" && event.status !== "start")
      record(`イベント: ${event.source === "header" ? "ヘッダー" : "右クリック"}「${event.label}」${event.status}`);
  }, [record]);

  return <div className="host-demo">
    <header className="host-demo-header"><span>LikeX Playground</span><h1>親アプリの機能を組み込む</h1>
      <p>ヘッダーのボタン、空白を右クリックした時の作成メニュー、親アプリの要素からのドラッグを、利用側のコードで追加した例です。</p></header>
    <div className="host-demo-workspace">
      <main className="host-demo-main"><Explorer ref={explorerRef} initialEntries={initial.entries} onSave={save} readFile={readFile}
        getHeaderItems={getHeaderItems} getContextMenuItems={getContextMenuItems} externalDrop={externalDrop} onEvent={onEvent}
        upload={{ allowedExtensions: [".txt", ".md", ".csv", ".xlsx", ".docx", ".pptx"] }}
        features={{ favorites: false }} view={{ defaultMode: "details" }} rootLabel="案件ファイル" colorMode="light"
        aria-label="親アプリの機能を組み込んだエクスプローラー" /></main>
      <aside className="host-demo-aside" aria-label="親アプリの画面">
        <section><h2>添付ファイル</h2><p>一覧・フォルダ・左のツリーへドラッグすると追加します。</p>
          <ul className="host-demo-attachments">{attachments.map(item => <li key={item.id} draggable
            onDragStart={event => { event.dataTransfer.setData(ATTACHMENT, JSON.stringify({ id: item.id })); event.dataTransfer.effectAllowed = "copy"; }}>
            <strong>{item.name}</strong><small>{item.from}</small></li>)}</ul></section>
        <section><h2>試せること</h2><ol className="host-demo-steps">
          <li>ヘッダーの「共有」は1件選択すると押せます。「書き出し」は一覧に開きます。</li>
          <li>一覧の空白を右クリックし、「スプレッドシートを追加」を選びます。</li>
          <li>「保存」を押すと、追加した項目の属性が親へ渡り、本体を取得した扱いになります。</li>
        </ol></section>
        <section><h2>親アプリが受け取った内容</h2>{log.length
          ? <ol className="host-demo-log">{log.map((line, index) => <li key={`${log.length - index}-${line}`}>{line}</li>)}</ol>
          : <p className="host-demo-empty">まだありません。</p>}</section>
      </aside>
    </div>
    {pick && createPortal(<div className="host-demo-backdrop" onClick={() => pick.resolve(null)}>
      <div className="host-demo-dialog" role="dialog" aria-modal="true" aria-labelledby="host-demo-pick-title" onClick={event => event.stopPropagation()}>
        <h2 id="host-demo-pick-title">{providers[pick.provider].label}を選択</h2>
        <p>親アプリが用意する画面です。選んだ文書を指す項目を、保存前の下書きへ追加します。</p>
        <ul>{providers[pick.provider].documents.map(title => <li key={title}><button type="button" onClick={() => pick.resolve(title)}>{title}</button></li>)}</ul>
        <button type="button" className="host-demo-cancel" onClick={() => pick.resolve(null)}>キャンセル</button>
      </div></div>, pick.container?.ownerDocument.body ?? document.body)}
  </div>;
}
