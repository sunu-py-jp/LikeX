# 空の一覧をカスタマイズする

[ドキュメント一覧](./README.md)

`renderEmptyState` で、空のフォルダや検索結果0件の案内を利用側のUIへ差し替えられます。フォルダのID・パスや空になった理由で対象を絞り、それ以外は標準表示を使えます。`Explorer` と `ExplorerPopup` で共通です。

## 特定フォルダとその配下だけ差し替える

```tsx
import Explorer, { type ExplorerEmptyStateRenderer } from "@likex/explorer";

const renderEmptyState: ExplorerEmptyStateRenderer = context => {
  const { reason, location, actions, disabled, defaultContent } = context;
  const root = "/案件資料";
  if (reason !== "folder" || location.kind !== "folder" ||
      location.path !== root && !location.path.startsWith(`${root}/`)) {
    return defaultContent;
  }
  return <section className="project-empty">
    <h2>案件の資料をまとめましょう</h2>
    <p>用途ごとのフォルダを作成して、資料を整理できます。</p>
    {actions.addFiles && <button type="button" disabled={disabled}
      onClick={actions.addFiles}>資料を追加</button>}
    {actions.createFolder && <button type="button" disabled={disabled}
      onClick={actions.createFolder}>フォルダを作成</button>}
  </section>;
};

// entries・saveは利用側で用意します。
<Explorer initialEntries={entries} onSave={save}
  renderEmptyState={renderEmptyState} />
```

`/案件資料` と `/案件資料/…` を分けて判定することで、`/案件資料バックアップ` など別フォルダは対象にしません。改名・移動後も同じフォルダを対象にする場合は、`location.id` と利用側が持つ階層情報で判断します。独自UIの余白・色・ボタンの見た目は利用側の専用クラスで指定してください。

## contextと戻り値

`ExplorerEmptyStateReason`、`ExplorerEmptyStateRenderContext`、`ExplorerEmptyStateRenderer` はUIの公開入口からimportできます。

| context | 内容 |
| --- | --- |
| `reason` | `"folder"` / `"search"` / `"favorites"` / `"recent"`。通常の空フォルダ、検索結果0件、お気に入り0件、最近の項目0件を区別します。 |
| `location` | `ExplorerLocationInfo`。実フォルダは `kind: "folder"` と `id`・`name`・絶対 `path`、お気に入り・最近はそれぞれのkindと `path: null`。 |
| `query` | 現在の確定済み検索語。検索入力の未確定テキストではありません。 |
| `disabled` | 標準操作を一時的に実行できない状態。独自の操作ボタンにも `disabled` を設定します。 |
| `actions` | 任意の `addFiles`・`addFolders`・`createFolder`。検索していない通常フォルダで利用できます。機能設定や読み取り専用、[`getEntryPermissions`](./entry-permissions.md#display) の拒否により利用できない操作は省略されます。 |
| `defaultContent` | 標準の空状態を描画する `ReactElement`。そのまま返したり、独自UIと組み合わせたりできます。 |

`null` / `undefined` を返すと標準表示、`false` を返すと空状態の案内を非表示にします。レンダラーは同期でReact要素を返します。フックや非同期処理は、返すReactコンポーネントの内部で実装してください。

フォルダの読み込み中・検索中・取得エラー時には呼びません。それらのインジケーター・エラー・再試行ボタンは標準表示を使います。未取得の遅延読み込みフォルダを、空のフォルダとして案内することはありません。

<a id="add-items"></a>

## 標準の「追加」ボタンと親の追加項目

標準の空のフォルダは、利用できる最初の追加操作を1つのボタンで表示します（「追加」「フォルダを追加」「フォルダを作成」のいずれか）。[`getAddItems`](./add-items.md) が項目を返す場合だけ、ボタンは「追加」のドロップダウンになり、「ファイルを選択」「フォルダを選択」と親の項目を、ヘッダーの「ファイルを追加」と同じ順に表示します。

| `getAddItems` | 空のフォルダのボタン |
| --- | --- |
| 指定なし、または `[]` を返す | 従来の単独ボタン。押すとすぐにファイル選択などを開きます。 |
| 項目を返す | 「追加」のドロップダウン。標準の「追加」「フォルダを追加」を表示する状態でだけ切り替わります。 |

アップロードが無効な場合・読み取り専用・アップロードを拒否されたフォルダでは `getAddItems` の項目を表示しないため、従来の表示（作成できれば「フォルダを作成」）のままです。

どちらの場合も、空のフォルダの余白を右クリックすると一覧の空白と同じメニューを開けます。ドロップダウンは `defaultContent` に含まれるため、`renderEmptyState` から `defaultContent` を返せばそのまま使えます。`actions` に親の追加項目は含まれません。独自のUIに並べる場合は、親が持つ同じ処理を独自のボタンから呼んでください。独自のUIを返した領域では、従来どおりExplorerの右クリックメニューは開きません。

`actions` は標準UIと同じファイル選択・フォルダ選択・フォルダ作成ダイアログを開きます。ユーザーのクリック等から直接呼び出してください。機能設定・読み取り専用・編集許可・入力検証・保存前の下書き処理を共用します。独自UIから一覧を直接変更せず、利用可能な操作だけを表示してください。標準の空フォルダはタイトルと利用可能な追加ボタンを表示し、「ファイルやフォルダを追加できます」等の補足文は表示しません。

Playgroundの `/explorer/lazy-loading` では、`/空のフォルダ` とその配下だけ案内とボタンを差し替えています。独自の作成ボタンで子フォルダを作り、その中を開くと配下の判定も確認できます。
