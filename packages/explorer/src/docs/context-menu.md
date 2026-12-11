# 右クリックメニューの拡張

[ドキュメント一覧](./README.md)

`getContextMenuItems` で、ファイル・フォルダ・一覧の空白に条件付きのメニューを追加できます。ファイル・フォルダでは「削除」の直前に、削除が非表示の場合や一覧の空白では既存項目の後に区切って表示します。一覧の空白では、`placement: "create"` を付けた項目を[「新しいフォルダ」の直後に並べられます](#create-placement)。`ui={{ contextMenu: false }}` は追加項目も非表示にします。

ヘッダーにボタンやメニュー項目を追加する場合は [`getHeaderItems`](./header-items.md) を使います。「外部サービスから追加」のような取り込み元を、ヘッダーの「ファイルを追加」・空白の右クリックメニュー・空のフォルダの「追加」に揃えて表示する場合は [`getAddItems`](./add-items.md) を使います。処理の書き方と実行モードはこのページと共通です。

遅延読み込みの標準項目「配下を読み込む」だけを隠す場合は `ui={{ loadFolderAction: false }}` を指定します。一覧・ツリーの右クリック、行の「…」、一覧の空白に共通で適用し、ほかの標準項目や追加項目は維持します。通常の自動読み込みと公開 `loadFolder()` は引き続き使えます。[遅延読み込みの表示設定](./folder-loading.md#load-folder-action)を参照してください。

検索結果のファイルには、標準の「フォルダを開く」を表示します。右クリックと行の「…」メニューの両方から、親フォルダへ移動してそのファイルを選択できます。読み取り専用でも利用でき、選択を無効にしている場合は移動だけ行います。検索結果のフォルダは既存の「開く」で中へ移動します。「戻る」で検索条件と選択を復元し、外部検索は再実行します。[検索結果から格納先への移動](./search.md#containing-folder)と [`openContainingFolder()`](./api-reference.md#external-navigation)も参照してください。

一覧の余白には新規作成・アップロードと「貼り付け」を表示します。コピーまたは移動が有効なら貼り付けを表示し、対応する内部クリップボードが空の場合は無効にします。貼り付け先はメニューを開いたフォルダに固定し、通常の編集許可とコピー・移動処理を共用します。検索や仮想一覧では貼り付けを表示しません。

サイドバーの保存済みフォルダも、一覧と同じ開く・詳細・コピー・移動・名前変更・お気に入り・ダウンロード・削除メニューと追加項目を利用できます。サイドバーからは右クリックしたフォルダだけを対象にし、一覧側の複数選択は巻き込みません。名前変更はツリー内の入力欄で行い、一覧の編集と同じ検証・編集許可へ接続します。処理中の仮フォルダには操作メニューを出しません。入力欄や選択済みのテキストはブラウザーの右クリックを維持します。

```tsx
import { Explorer, type ExplorerContextMenuProvider } from "@likex/explorer";

const getContextMenuItems: ExplorerContextMenuProvider = context => {
  if (context.target.kind !== "entry" || context.target.entry.kind !== "file") return [];
  const file = context.target.entry;
  if (!/^(audio|video)\//.test(file.mime)) return [];

  return [{
    id: "transcribe",
    label: "文字起こし",
    disabled: context.readOnly || !context.features.uploadFiles,
    async onSelect(context, { signal }) {
      // APIや認証、ダイアログは利用側が担当します。
      const response = await fetch("/api/transcribe", {
        method: "POST",
        body: JSON.stringify({ fileId: file.id }),
        headers: { "Content-Type": "application/json" },
        signal,
      });
      if (!response.ok) throw new Error("文字起こしに失敗しました");
      const text = await response.text();
      return {
        description: `${file.path} と同じフォルダに文字起こしを追加`,
        change: {
          type: "upload",
          parentId: file.parent,
          files: [new File([text], `${file.name}.txt`, { type: "text/plain" })],
        },
      };
    },
  }];
};

// initialEntries、saveは利用側が用意します。
<Explorer initialEntries={initialEntries} onSave={save}
  getContextMenuItems={getContextMenuItems} contextMenuExecutionMode="block" />;
```

上記APIは利用側で実装するサンプルです。ライブラリ自体にAI通信やアップロード先の認証は含まれません。生成した `File` は通常のアップロードと同じようにクライアントの下書きへ追加され、保存するまで外部ストレージには反映しません。拡張子・サイズ制限、同名ファイルの上書き確認、編集許可、変更イベントを通常の操作と共用します。

<a id="create-placement"></a>

## 空白のメニューに作成項目を追加する

項目に `placement: "create"` を付けると、一覧の空白を右クリックした時のメニューで、標準の「新しいファイル」「新しいフォルダ」の直後に表示します。「スプレッドシートを追加」のような、親アプリ独自の作成操作に使います。

| `placement` | 一覧の空白のメニュー | ファイル・フォルダのメニュー |
| --- | --- | --- |
| 省略 | 標準項目の後ろに区切って表示 | 「削除」の直前に表示 |
| `"create"` | 「新しいフォルダ」の直後（作成グループ）に表示 | 省略時と同じ位置に表示 |

`features.createFile` / `createFolder` を無効にして標準の作成項目を隠していても、`placement: "create"` の項目は同じ位置に表示します。ほかの値を指定した場合は、その回の追加項目をすべて表示せずエラーを通知します。

<a id="add-items-placement"></a>

### 空白のメニューの並び

一覧の空白のメニューは、次の順に並びます。`getContextMenuItems` と [`getAddItems`](./add-items.md) を併用しても、それぞれの位置は変わりません。

| グループ | 項目 |
| --- | --- |
| 作成 | 「新しいファイル」「新しいフォルダ」、`getContextMenuItems` の `placement: "create"` の項目 |
| アップロード | 「ファイルをアップロード」「フォルダをアップロード」、`getAddItems` の項目（行の右端に補助ボタン。[区切り線](./add-items.md#区切り線)も引けます） |
| そのほか | 「貼り付け」、「配下を読み込む」、リンクフォルダの中の「最新の状態に更新」、`getContextMenuItems` の `placement` を省略した項目 |

`getAddItems` の項目は、アップロードの機能を無効にして標準の2項目が隠れていても、同じ位置に表示します。検索結果・お気に入り・最近更新した項目の一覧では表示しません。

<a id="linked-documents"></a>

### 例: Googleスプレッドシートを追加し、保存時にExcelとして取り込む

作成操作 `create` / `createFile` には、親アプリ固有の [`attributes`](./data-model.md#entry-attributes) を付けられます。これを使うと、「外部サービスの文書を指す項目を先に置き、保存時に親のバックエンドが実体を取得する」という流れを組めます。

1. 一覧の空白を右クリックして「スプレッドシートを追加」を選ぶ
2. 親アプリのダイアログで対象の文書を選ぶ
3. Explorerが、0バイトの `売上.xlsx` を `attributes` 付きで下書きへ追加する
4. 「保存」で `onSave` の `changes.created` に、その項目と `attributes` が渡る
5. 親のバックエンドが外部サービスのAPIから文書をExcel形式で取得し、自分のストレージへ保存する
6. `onSave` が、保存済みの本体を指す一覧を返す

```tsx
import { Explorer, type ExplorerContextMenuProvider, type ExplorerSaveHandler } from "@likex/explorer";

const getContextMenuItems: ExplorerContextMenuProvider = context => {
  // お気に入り・最近の一覧や検索中は追加先がないため、parentIdがnullになります。
  if (context.target.kind !== "background" || context.target.parentId === null) return [];
  const parent = context.target.parentId;
  return [{
    id: "add-google-sheet",
    label: "スプレッドシートを追加",
    placement: "create",
    disabled: context.readOnly || !context.features.createFile,
    async onSelect(context, { signal }) {
      // 文書を選ぶ画面と認証は利用側が用意します。
      const picked = await pickGoogleSheet(context.container, signal);
      // 同じフォルダの同名はエラーになるため、空いている名前を親が決めます。
      const taken = new Set(context.getEntries().filter(entry => entry.parent === parent).map(entry => entry.name.toLowerCase()));
      let name = `${picked.title}.xlsx`;
      for (let index = 2; taken.has(name.toLowerCase()); index++) name = `${picked.title} (${index}).xlsx`;
      return {
        change: { type: "action", action: {
          action: "createFile", parent, name,
          attributes: { provider: "google-sheets", documentId: picked.id },
        } },
      };
    },
  }];
};

const save: ExplorerSaveHandler = async payload => {
  // attributesはJSON互換なので、そのままサーバーへ送れます。ローカルのFile本体は別途送信します。
  const response = await fetch("/api/files/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ changes: payload.changes }),
  });
  if (!response.ok) throw new Error("保存に失敗しました");
  // サーバーは provider が "google-sheets" の項目をExcelとして取得・保存し、
  // source: { kind: "existing", id } と実際のsize・mimeを持つ一覧を返します。
  return await response.json();
};

<Explorer initialEntries={initialEntries} onSave={save} getContextMenuItems={getContextMenuItems} />;
```

`pickGoogleSheet` と `/api/files/save` は利用側で実装するサンプルです。外部サービスのAPI呼び出し・認証・形式変換はライブラリに含まれません。Explorerは `attributes` の意味を解釈せず、保持して親へ返すだけです。

`provider` の値と保存時の変換先を変えれば、ほかの文書にも同じ形で対応できます。

| メニュー項目 | 置く項目の名前 | `attributes` の例 | 保存時に親が取得する形式 |
| --- | --- | --- | --- |
| スプレッドシートを追加 | `売上.xlsx` | `{ provider: "google-sheets", documentId }` | Excel（`.xlsx`） |
| ドキュメントを追加 | `議事録.docx` | `{ provider: "google-docs", documentId }` | Word（`.docx`） |
| スライドを追加 | `提案.pptx` | `{ provider: "google-slides", documentId }` | PowerPoint（`.pptx`） |

- 置いた項目は通常の0バイトのファイルです。保存前でも、名前変更・移動・コピー・削除ができ、`attributes` は項目と一緒に保持します。保存して親が本体を取得するまで、内容は空（0バイト）です。
- 作成には通常の空ファイル作成と同じ条件を適用します。`features.createFile` が無効なら反映せず、`upload.allowedExtensions` に `.xlsx` などの拡張子が必要です。同じフォルダに同名の項目があるとエラーになり、自動で連番は付けません。
- 作成後に `attributes` だけを書き換える操作はありません。保存結果（`onSave` の戻り値）や `onRefresh` の一覧で、親が新しい値に置き換えます。取得済みかどうかを `attributes` に記録する場合も、保存結果で更新してください。
- フォルダ（`action: "create"`）にも `attributes` を付けられます。共有ドライブなど、外部の入れ物を指すフォルダに使えます。

## 共通の実行モード

`ContextMenuExecutionMode`、メニュー項目と処理結果の型、非同期実行の管理はCoreで共通化しています。

| `contextMenuExecutionMode` | 処理中 | 完了後 |
| --- | --- | --- |
| `block`（既定） | 全タブ・同じワークスペースの別ウィンドウで変更・保存・更新・破棄を禁止。フォルダ移動・選択・スクロールは可能 | 取得した編集許可を確認し、結果を反映 |
| `confirm` | データ変更を許可 | 結果の説明と反映先を確認してから反映。キャンセルでは反映しない |
| `reject-if-changed` | データ変更を許可 | 処理開始後に下書きが変更されていれば反映せず、再実行を案内 |

最終反映中はどのモードでも変更を一時的に禁止します。同じワークスペースで並行して実行できる追加メニューは1件です。ヘッダーの追加項目と、「追加」の項目・補助ボタンも同じ1件に数えます。操作対象はメニューを開いた時に固定し、途中の選択変更やフォルダ移動で反映先を変えません。対象のファイルやフォルダがなくなれば反映しません。

`confirm` は開始時のIDを保った対象へ反映します。処理中に対象が移動・名前変更されてもIDで追跡します。説明には `description` で元のパスと反映内容を明示してください。確認中に対象が削除された場合も反映直前に再検証します。保存・再読み込み・破棄で編集セッションが終了した場合や、実行元のビューを閉じた場合は処理をキャンセルします。

## contextの情報

| フィールド | 内容 |
| --- | --- |
| `target` | `{ kind: "entry", entry: ExplorerItemInfo }` または `{ kind: "background", parentId: string \| null }`。検索・最近更新などの仮想一覧では空白の追加先が `null` になることがあります。 |
| `selectedEntries` | メニューを開いた時点の選択項目。選択済み項目の右クリックは複数選択を保持し、それ以外は右クリック対象のみ。 |
| `location` | 開いた一覧のID、パス、表示名など。 |
| `tabId` / `windowId` | 操作を開始したタブとウィンドウ。 |
| `readOnly` / `features` | 開いた時の読み取り専用状態と解決済み機能設定。反映時にも現在の設定を検証します。 |
| `getEntries()` | 開いた時点の全項目をコピーして取得。`ExplorerItemInfo` はID、パス、名前、拡張子、MIME、サイズ、日時、内容の参照先などを含みます。 |
| `readFile(entryId)` | 開いた時のファイル内容を `Blob` として取得。既存ファイルは親の `readFile` を利用します。外部ストレージの内容の版管理は利用側の責任です。 |
| `container` | 実行元のExplorerのDOM要素。親の入力ダイアログを `createPortal` で表示する際に使えます。別ウィンドウでは `container?.ownerDocument` がその文書です。 |

メニューを組み立てる関数は同期です。条件に合わなければ `[]` を返します。項目は一意な `id`、表示する `label`、任意のReact `icon`、`disabled`、処理本体の `onSelect` を持ちます。通信・入力ダイアログなどは `onSelect` で行います。

利用側が開く入力ダイアログの見た目と余白は利用側で指定します。`container` 内に表示するとExplorerのスコープ付きCSSリセットの対象になるため、デモのようにダイアログの親クラスも含めたセレクタで余白を指定してください。処理結果を反映する組み込みの確認ダイアログはExplorerが描画します。

## 処理と反映を分ける

`onSelect(context, { requestId, signal })` は `void` または `{ change, description? }` を返します。Promiseも利用できます。`void` は別の画面を開くなど、下書きを変更しない外部処理向けです。

親の入力ダイアログがキャンセルされた場合は `throw new DOMException("キャンセル", "AbortError")` とすると、成功・失敗とは区別して `cancelled` と通知します。

現在の変更プランは次の2種類です。

```ts
type ExplorerContextMenuChange =
  | { type: "upload"; files: readonly File[]; parentId: string }
  | { type: "action"; action: ExplorerAction };

// 既存の操作へ委譲する例
return { change: { type: "action", action: {
  action: "rename", ids: [file.id], name: "新しい名前.txt",
} } };
```

`action` は [`ExplorerAction`](./api-reference.md#mounted-commands) です。作成操作 `create` / `createFile` には `attributes` を指定でき、[外部の文書を指す項目](#linked-documents)を作れます。作成以外の操作に `attributes` を付けるとエラーになります。`create` に `linked: true` を付けると、[リンクフォルダ](./linked-folders.md)を追加できます。

対象や追加先がリンクフォルダの中にある変更は、下書きに入れず `linkedFolders.operations` のハンドラーへ渡します。親アプリが引き受けていない操作はエラーになります。[中身の変更を親アプリへ任せる](./linked-folders.md#linked-operations)

ハンドラー内で直接下書きや親の保存済みデータを書き換えず、変更プランを返してください。そうすることで確認前の反映を防ぎ、既存の編集許可・検証を維持します。親が外部APIに対して行った変更を、キャンセル時に自動で取り消す機能はありません。

フッターに処理中の表示とキャンセル操作を出します。確認ダイアログは表示領域中央に表示し、Escape・背景クリックでも取り消せます。処理中のキャンセル、ビューの終了、成功・失敗で `signal` をabortし、遅れて完了した処理は反映しません。通信には `signal` を渡し、親のダイアログもabort時に閉じてください。

`onEvent` には `type: "context-menu"` と `status: "start" | "confirmation-required" | "success" | "cancelled" | "error"`、`requestId`、`itemId`、`label`、必要に応じて `message` を通知します。[ヘッダーの追加項目](./header-items.md)から実行した場合は `source: "header"` が付きます。[「追加」の項目](./add-items.md#表示設定イベントとの関係)から実行した場合は、場所を表す `source`（`"header"` / `"context-menu"` / `"empty-state"`）と、押した部品を表す `part`（`"item"` / `"action"`）が付きます。`getContextMenuItems` の項目には、どちらも付きません。反映に伴う通常の `change`、`upload`、`edit-mode` イベントも発火します。

ここでのロックはクライアントのワークスペース内に限ります。別ユーザーによるDB更新は、親の `onEditRequest` と保存時の競合検証で管理します。
