import { useCallback, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CloudDownload, Download, Eraser, FileText, FolderSymlink, Presentation, Share2, Sheet } from "lucide-react";
import Explorer, {
  type ExplorerAddItemProvider, type ExplorerContextMenuItem, type ExplorerContextMenuProvider, type ExplorerDetailsMediaRenderer, type ExplorerDetailsPropertyProvider,
  type ExplorerEntry, type ExplorerEventHandler, type ExplorerExternalDropOptions,
  type ExplorerHandle, type ExplorerHeaderItemProvider, type ExplorerItemInfo, type ExplorerLinkedFoldersOptions, type ExplorerSaveHandler,
} from "@likex/explorer";
import { createLinkedFolderSource, linkedLibraries, type LinkedLibrary } from "./demo/linked-folder-source";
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
type PickRequest = { heading: string; note: string; choices: readonly Readonly<{ value: string; label: string }>[]; container: HTMLElement | null; resolve(value: string | null): void };

/** Files the demo pretends an external storage service holds. A real host lists them through its own API. */
const externalFiles = [
  { name: "契約書_最終版.txt", body: "外部サービスから取り込んだ契約書（デモ）\n" },
  { name: "見積条件.md", body: "# 見積条件\n\n- 支払い: 月末締め翌月末払い\n" },
  { name: "担当者一覧.csv", body: "氏名,部署\n山田,営業\n佐藤,開発\n" },
] as const;
const addSourceLabels = { header: "ヘッダー", "context-menu": "右クリック", "empty-state": "空のフォルダ" } as const;

const linkedOperationLabels = { createFile: "ファイルの作成", createFolder: "フォルダの作成", upload: "アップロード", rename: "名前の変更", delete: "削除", move: "移動", copy: "コピー" } as const;
const linkedStatusLabels = { success: "完了", error: "失敗", cancelled: "キャンセル" } as const;
/** Same names are refused, so the host picks a free one. */
function freeName(entries: readonly ExplorerItemInfo[], parent: string, title: string, extension = "") {
  const taken = new Set(entries.filter(entry => entry.parent === parent).map(entry => entry.name.toLowerCase()));
  let name = `${title}${extension}`;
  for (let index = 2; taken.has(name.toLowerCase()); index++) name = `${title} (${index})${extension}`;
  return name;
}

const at = "2026-12-01T00:00:00.000Z";
const folder = (id: string, name: string): ExplorerEntry =>
  ({ id, parent: "root", name, kind: "folder", size: 0, mime: "", createdAt: at, updatedAt: at, favorite: 0, source: null });
function createWorkspace() {
  const files = new Map<string, Blob>([["body-readme", new Blob(["右クリック、ヘッダー、ドラッグで親アプリの機能を試せます。\n"], { type: "text/plain" })]]);
  const entries: ExplorerEntry[] = [folder("folder-projects", "案件"), folder("folder-shared", "共有資料"),
    // A link is one folder of the listing. What is inside it is never listed here: the Explorer asks for it when it is opened.
    { ...folder("link-sales", linkedLibraries.sales), linked: true, attributes: { provider: "sharepoint", library: "sales" } },
    { id: "file-readme", parent: "root", name: "はじめに.txt", kind: "file", size: files.get("body-readme")!.size, mime: "text/plain",
      createdAt: at, updatedAt: at, favorite: 0, source: { kind: "existing", id: "body-readme" }, attributes: { updatedBy: "山田" } }];
  return { entries, files };
}
/** What the host knows about a document of an external service, shown at the top of the details panel. */
function ExternalDocumentCard({ provider, title, fetched }: { provider: Provider; title: string; fetched: boolean }) {
  const { Icon, label, format } = providers[provider];
  return <div className="host-demo-document-card">
    <Icon aria-hidden="true" />
    <strong>{title}</strong>
    <span>外部サービスの{label}</span>
    <small>{fetched ? `${format}形式で取得済みです` : `保存すると${format}形式で取得します`}</small>
  </div>;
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
  /** Opens the host's own chooser inside the view that asked. */
  const choose = useCallback((request: Omit<PickRequest, "resolve">, signal: AbortSignal) => new Promise<string | null>(resolve => {
    setPick({ ...request, resolve });
    signal.addEventListener("abort", () => resolve(null), { once: true });
  }).finally(() => setPick(null)), []);

  // ---- 0. Linked folders: the contents come from the host, and so does every change to them ----
  const [source] = useState(createLinkedFolderSource);
  const [linkedWritable, setLinkedWritable] = useState(false);
  const linkedFolders = useMemo<ExplorerLinkedFoldersOptions>(
    () => ({ load: source.load, ...(linkedWritable ? { operations: source.operations } : {}) }), [source, linkedWritable]);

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

  // ---- 2. Empty-space menu: placeholders for external documents, and links to external folders ----
  const getContextMenuItems = useCallback<ExplorerContextMenuProvider>(context => {
    if (context.target.kind !== "background" || context.target.parentId === null || context.readOnly) return [];
    const parent = context.target.parentId;
    // What is inside a link belongs to its source: placeholders and further links are not offered there.
    const opened = context.getEntries().find(entry => entry.id === parent);
    if (opened?.linked || opened?.linkId) return [];
    const items = (Object.keys(providers) as Provider[]).map((provider): ExplorerContextMenuItem => {
      const { label, extension, Icon } = providers[provider];
      return {
        id: `add-${provider}`,
        label: `${label}を追加`,
        icon: <Icon />,
        placement: "create",
        disabled: !context.features.createFile,
        async onSelect(captured, { signal }) {
          const title = await choose({ heading: `${label}を選択`, note: "親アプリが用意する画面です。選んだ文書を指す項目を、保存前の下書きへ追加します。",
            choices: providers[provider].documents.map(document => ({ value: document, label: document })), container: captured.container }, signal);
          if (title === null) throw new DOMException("追加をキャンセルしました", "AbortError");
          return { change: { type: "action", action: { action: "createFile", parent, name: freeName(captured.getEntries(), parent, title, extension),
            attributes: { provider, documentId: `${provider}:${title}`, title } } } };
        },
      };
    });
    const link: ExplorerContextMenuItem = {
      id: "link-sharepoint",
      label: "SharePointのフォルダをリンク",
      icon: <FolderSymlink />,
      placement: "create",
      disabled: !context.features.createFolder,
      async onSelect(captured, { signal }) {
        const library = await choose({ heading: "リンクするフォルダを選択", note: "親アプリが用意する画面です。選んだフォルダへのリンクを、保存前の下書きへ追加します。中身は一覧に取り込みません。",
          choices: (Object.keys(linkedLibraries) as LinkedLibrary[]).map(key => ({ value: key, label: linkedLibraries[key] })), container: captured.container }, signal);
        if (library === null) throw new DOMException("リンクをキャンセルしました", "AbortError");
        // `linked: true` makes the new folder a link; `attributes` tells the host where it points.
        return { change: { type: "action", action: { action: "create", parent, linked: true,
          name: freeName(captured.getEntries(), parent, linkedLibraries[library as LinkedLibrary]), attributes: { provider: "sharepoint", library } } } };
      },
    };
    return [...items, link];
  }, [choose]);

  // ---- 3. Another way to add: beside the uploads of the header, the empty-space menu and an empty folder ----
  const [connected, setConnected] = useState(false);
  const getAddItems = useCallback<ExplorerAddItemProvider>(context => {
    // The import returns files, so it is offered only where an upload is: not with the uploads turned off.
    // What is inside a link belongs to its source: the demo's import is not offered there either.
    const opened = context.getEntries().find(entry => entry.id === context.parentId);
    if (context.readOnly || !context.features.uploadFiles || opened?.linked || opened?.linkId) return [];
    return [{
      id: "import-external",
      label: "外部サービスから追加",
      icon: <CloudDownload />,
      // Shown but not pressable until the account is connected; the side action starts that.
      disabled: !connected,
      title: connected ? undefined : "外部サービスと連携すると使えます",
      async onSelect(captured, { signal }) {
        const name = await choose({ heading: "外部サービスのファイルを選択", note: "親アプリが用意する画面です。選んだファイルを、保存前の下書きへ追加します。",
          choices: externalFiles.map(file => ({ value: file.name, label: file.name })), container: captured.container }, signal);
        const file = externalFiles.find(item => item.name === name);
        if (!file) throw new DOMException("追加をキャンセルしました", "AbortError");
        return { change: { type: "upload", parentId: captured.parentId, files: [new File([file.body], file.name, { type: "text/plain" })] } };
      },
      action: connected ? undefined : { label: "連携", title: "外部サービスのアカウントを連携します（デモ）",
        onSelect() { setConnected(true); explorerRef.current?.notify({ kind: "success", message: "外部サービスと連携しました（デモ）" }); } },
    }, {
      id: "import-template",
      label: "ひな形から追加",
      icon: <FileText />,
      // A group of its own, apart from the import above.
      separatorBefore: true,
      onSelect: captured => ({ change: { type: "upload", parentId: captured.parentId,
        files: [new File(["議題:\n決定事項:\n"], "議事録のひな形.txt", { type: "text/plain" })] } }),
    }];
  }, [choose, connected]);

  // ---- 4. The details panel: what is shown on top, and the rows below ----
  const renderDetailsMedia = useCallback<ExplorerDetailsMediaRenderer>(({ entry, defaultPreview }) => {
    // A document of an external service is described by the host; text shows what it holds; the rest keeps its icon.
    const provider = entry.attributes?.provider;
    if (typeof provider === "string" && Object.hasOwn(providers, provider))
      return <ExternalDocumentCard provider={provider as Provider} title={String(entry.attributes?.title ?? entry.name)} fetched={entry.attributes?.fetched === true} />;
    return ["txt", "md", "csv"].includes(entry.extension) ? defaultPreview : null;
  }, []);
  const getDetailsProperties = useCallback<ExplorerDetailsPropertyProvider>(({ entry, defaultProperties }) => {
    const updatedBy = entry.attributes?.updatedBy;
    const rows = defaultProperties.flatMap(row => row.id !== "updatedAt" ? [row]
      : [row, { id: "updatedBy", label: "更新者", value: typeof updatedBy === "string" ? updatedBy : "—" }]);
    return entry.linked ? [...rows, { id: "link", label: "リンク先", value: "SharePoint" }] : rows;
  }, []);

  // ---- 5. Drops from this page's own elements ----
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
    // Only the links themselves are saved. Their contents are never part of the payload.
    for (const entry of payload.changes.created) if (entry.linked) record(`保存: リンク「${entry.name}」を登録`);
    for (const entry of payload.changes.deleted) if (entry.linked) record(`保存: リンク「${entry.name}」を解除（リンク先のファイルは残ります）`);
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
    const body = source.read(sourceId) ?? saved.current.files.get(sourceId);
    if (!body) throw new Error("保存済みのファイルが見つかりません");
    return body;
  }, [source]);
  const onEvent = useCallback<ExplorerEventHandler>(event => {
    // An addition tells where it was pressed and whether it was the row or its side action.
    if (event.type === "context-menu" && event.status !== "start") record(event.part
      ? `イベント: ${addSourceLabels[event.source ?? "header"]}の追加項目「${event.label}」${event.part === "action" ? "（補助ボタン）" : ""}${event.status}`
      : `イベント: ${event.source === "header" ? "ヘッダー" : "右クリック"}「${event.label}」${event.status}`);
    if (event.type === "folder-load" && event.linkId && event.status === "success") record(`リンク先から取得: ${event.path}`);
    if (event.type === "linked-operation" && event.status !== "start")
      record(`リンク先で${linkedOperationLabels[event.operation]}: ${linkedStatusLabels[event.status]}${event.message ? `（${event.message}）` : ""}`);
  }, [record]);

  return <div className="host-demo">
    <header className="host-demo-header"><span>LikeX Playground</span><h1>親アプリの機能を組み込む</h1>
      <p>ヘッダーのボタン、空白を右クリックした時の作成メニュー、標準の「追加」に並ぶ取り込み元、親アプリの要素からのドラッグ、別の保存先へのリンクフォルダを、利用側のコードで追加した例です。</p></header>
    <div className="host-demo-workspace">
      <main className="host-demo-main"><Explorer ref={explorerRef} initialEntries={initial.entries} onSave={save} readFile={readFile}
        linkedFolders={linkedFolders} getHeaderItems={getHeaderItems} getContextMenuItems={getContextMenuItems} getAddItems={getAddItems} externalDrop={externalDrop} onEvent={onEvent}
        renderDetailsMedia={renderDetailsMedia} getDetailsProperties={getDetailsProperties}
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
          <li>項目を右クリックし「詳細を表示」を選ぶと、テキストは中身、追加した文書は親アプリの表示になり、「更新者」の項目が並びます。</li>
        </ol></section>
        <section><h2>外部サービスから追加</h2>
          <p>ヘッダーの「ファイルを追加」、一覧の空白の右クリック、空のフォルダ（「案件」など）の「追加」に、同じ項目が並びます。連携するまで項目は無効で、右端の「連携」だけ押せます。</p>
          <label className="host-demo-toggle"><input type="checkbox" checked={connected} onChange={event => setConnected(event.target.checked)} />
            <span>外部サービスと連携済み</span></label></section>
        <section><h2>リンクフォルダ</h2>
          <p>「{linkedLibraries.sales}」はSharePointのフォルダへのリンクです（デモの保存先はメモリ上）。開いたときに中身を親アプリから取得します。中身は一覧にも保存データにも入りません。</p>
          <label className="host-demo-toggle"><input type="checkbox" checked={linkedWritable} onChange={event => setLinkedWritable(event.target.checked)} />
            <span>リンク先の変更を親アプリが引き受ける</span></label>
          <p>{linkedWritable
            ? "アップロード・フォルダ作成・名前変更・移動・削除を、親アプリがその場で実行します。引き受けていないコピーとファイルの新規作成は無効のままです。"
            : "オフの間、リンクの中は表示・プレビュー・ダウンロードだけです。"}</p>
          <p>一覧の空白を右クリックし、「SharePointのフォルダをリンク」を選ぶとリンクを追加できます。リンクの削除は解除だけを行います。</p></section>
        <section><h2>親アプリが受け取った内容</h2>{log.length
          ? <ol className="host-demo-log">{log.map((line, index) => <li key={`${log.length - index}-${line}`}>{line}</li>)}</ol>
          : <p className="host-demo-empty">まだありません。</p>}</section>
      </aside>
    </div>
    {pick && createPortal(<div className="host-demo-backdrop" onClick={() => pick.resolve(null)}>
      <div className="host-demo-dialog" role="dialog" aria-modal="true" aria-labelledby="host-demo-pick-title" onClick={event => event.stopPropagation()}>
        <h2 id="host-demo-pick-title">{pick.heading}</h2>
        <p>{pick.note}</p>
        <ul>{pick.choices.map(choice => <li key={choice.value}><button type="button" onClick={() => pick.resolve(choice.value)}>{choice.label}</button></li>)}</ul>
        <button type="button" className="host-demo-cancel" onClick={() => pick.resolve(null)}>キャンセル</button>
      </div></div>, pick.container?.ownerDocument.body ?? document.body)}
  </div>;
}
