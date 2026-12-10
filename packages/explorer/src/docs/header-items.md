# ヘッダーへのボタン・メニューの追加

[ドキュメント一覧](./README.md)

`getHeaderItems` で、ヘッダーの操作行に親アプリのボタン・ドロップダウン付きボタンを追加し、右端の「…」メニューに項目を追加できます。有効・無効は親が決め、押した時の処理はコールバックで受け取ります。`Explorer` と `ExplorerPopup` で使えます。

| 追加できるもの | 指定 | 表示位置 |
| --- | --- | --- |
| ボタン | `{ id, label, onSelect }` | 操作行の標準の操作（「表示」まで）の後ろ。区切り線を挟んで、返した順に並べます。 |
| ドロップダウン付きボタン | `{ id, label, items: [...] }` | 同じ操作行。押すと `items` の一覧を開きます。 |
| 「…」メニューの項目 | `{ id, label, placement: "menu", onSelect }` | 標準の項目の後ろ、「キーボードショートカット」の前。区切り線で分けます。 |

標準のボタンやメニュー項目を個別に隠す・並べ替える機能ではありません。標準の操作は従来どおり [`features`](./configuration.md) と [`getEntryPermissions`](./entry-permissions.md) で制御します。

標準の「ファイルを追加」のドロップダウンの中に項目を足す場合は、[`getAddItems`](./add-items.md) を使います。「ファイルを選択」「フォルダを選択」の後ろに表示し、同じ項目を空白の右クリックメニューと空のフォルダの「追加」にも表示します。`getHeaderItems` と併用できます。

```tsx
import { Download, History, Share2 } from "lucide-react";
import { Explorer, type ExplorerHeaderItemProvider } from "@likex/explorer";

const getHeaderItems: ExplorerHeaderItemProvider = context => {
  const selected = context.selectedEntries;
  return [
    {
      id: "share",
      label: "共有",
      icon: <Share2 size={16} />,
      // 無効にする条件と、その理由のツールチップは親が決めます。
      disabled: selected.length !== 1,
      title: selected.length === 1 ? undefined : "共有する項目を1件選択してください",
      onSelect(context) {
        openShareDialog(context.selectedEntries[0], context.container);
      },
    },
    {
      id: "export",
      label: "書き出し",
      icon: <Download size={16} />,
      items: [
        { id: "export-csv", label: "一覧をCSVで書き出す", onSelect: context => exportCsv(context.getEntries()) },
        { id: "export-zip", label: "選択した項目をZIPにする", disabled: selected.length === 0,
          async onSelect(context, { signal }) { await requestArchive(context.selectedEntries, signal); } },
      ],
    },
    { id: "audit", label: "操作履歴", icon: <History size={16} />, placement: "menu",
      onSelect: context => openAuditLog(context.location.path) },
  ];
};

// initialEntries、save、openShareDialogなどは利用側が用意します。
<Explorer initialEntries={initialEntries} onSave={save} getHeaderItems={getHeaderItems} />;
```

`openShareDialog`・`exportCsv`・`requestArchive`・`openAuditLog` は利用側で実装するサンプルです。共有・書き出しの通信や認証はライブラリに含まれません。

## 項目の指定

| フィールド | 内容 |
| --- | --- |
| `id` | 必須。ドロップダウンの中の項目も含め、返した項目全体で一意にします。イベントの `itemId` になります。 |
| `label` | 必須。ボタン・メニューに表示する文字列。 |
| `icon` | 任意のReact要素。ラベルの前に表示します。大きさは利用側で指定します（標準のボタンは16px）。 |
| `disabled` | `true` で押せなくします。 |
| `title` | ツールチップ。無効にした理由の説明にも使えます。 |
| `placement` | `"toolbar"`（既定）は操作行のボタン、`"menu"` は「…」メニューの項目。 |
| `onSelect` | 押した時の処理。ボタンと、ドロップダウンの中の各項目、「…」メニューの項目に指定します。 |
| `items` | ドロップダウン付きボタンの中身。各項目は `id`・`label`・`icon`・`disabled`・`title`・`onSelect` を持ちます。 |

- ドロップダウン付きボタン自体には `onSelect` を指定できません。押すと一覧を開くだけです。`items` が空の間はボタンを無効にして表示し続けるため、条件によってボタンの位置がずれません。
- ドロップダウンは操作行にだけ置けます。`placement: "menu"` との併用と、ドロップダウンの入れ子はできません。
- IDの重複や空の `label` など、指定に誤りがあれば、その回の追加項目をすべて表示せず、エラーを通知します。標準のヘッダーはそのまま使えます。

`getHeaderItems` はヘッダーを描画するたびに同期で呼びます。選択・移動・下書きの変更に合わせて `disabled` やラベルを返し分けられます。通信や重い計算はここで行わず、`onSelect` で実行してください。追加するものがなければ `[]` を返します。

操作行に収まらない場合は、標準のボタンと同じく操作行を横にスクロールして表示します。よく使う少数の操作をボタンにし、残りはドロップダウンや「…」メニューにまとめてください。

## contextの情報

`getHeaderItems(context)` と `onSelect(context, operation)` は同じ形のcontextを受け取ります。[右クリックメニューのcontext](./context-menu.md#contextの情報)から、クリックした対象を表す `target` を除いたものです。

| フィールド | 内容 |
| --- | --- |
| `selectedEntries` | 現在の選択項目（`ExplorerItemInfo`）。無選択は `[]`。 |
| `location` | 表示中の一覧。フォルダは `{ kind: "folder", id, name, path }`、お気に入り・最近の一覧は `kind: "favorites"` / `"recent"` で `id` と `path` が `null` です。 |
| `tabId` / `windowId` | ボタンを表示しているタブとウィンドウ。別ウィンドウに切り離したタブでも、それぞれのヘッダーに項目を表示します。 |
| `readOnly` / `features` | 読み取り専用状態と解決済みの機能設定。 |
| `getEntries()` | 全項目をコピーして取得します。遅延読み込み時は取得済みの範囲です。 |
| `readFile(entryId)` | ファイル内容を `Blob` で取得します。既存ファイルは親の `readFile` を利用します。 |
| `container` | 表示元のExplorerのDOM要素。親のダイアログを `createPortal` で表示する際に使えます。 |

`onSelect` には、押した時点の選択と場所を固定して渡します。処理中に利用者が選択やフォルダを変えても、渡した内容は変わりません。

## 押した時の処理と下書きへの反映

`onSelect(context, { requestId, signal })` は、[右クリックメニューの追加項目](./context-menu.md#処理と反映を分ける)と同じ契約です。

- 戻り値なし（`void`）は、ダイアログを開く・別画面へ移動するなど、下書きを変更しない処理です。この場合、Explorerは完了の通知を表示しません。利用者への案内が必要なら、親が [`ref.notify()`](./notifications.md) などで表示します。
- `{ change, description? }` を返すと、Explorerが下書きへ反映し、右クリックメニューと同じく「処理が完了しました」と通知します。ハンドラー内で下書きや保存済みデータを直接書き換えないでください。
- Promiseを返せます。処理中はフッターに進行状況と「キャンセル」を表示し、キャンセル・ビューの終了・完了で `signal` をabortします。遅れて届いた結果は反映しません。
- 親のダイアログがキャンセルされた場合は `throw new DOMException("キャンセル", "AbortError")` とすると、エラーではなくキャンセルとして扱います。

```tsx
const getHeaderItems: ExplorerHeaderItemProvider = context => [{
  id: "new-project",
  label: "案件フォルダを作成",
  disabled: context.readOnly || context.location.kind !== "folder",
  async onSelect(context, { signal }) {
    const name = await askProjectName(context.container, signal); // 親の入力ダイアログ
    return {
      description: `「${name}」フォルダを作成します`,
      change: { type: "action", action: { action: "create", name, parent: context.location.id ?? "root" } },
    };
  },
}];
```

返した変更は、右クリックメニューの追加項目と同じ経路で反映します。[`contextMenuExecutionMode`](./context-menu.md#共通の実行モード)（`block` / `confirm` / `reject-if-changed`）、編集許可（`onEditRequest`）、機能設定、名前・拡張子・サイズの検証、同名ファイルの確認、変更イベントを共用します。読み取り専用でも項目は表示し、変更を返した場合だけ反映を拒否してエラーを通知します。読み取り専用で意味のない項目は、`context.readOnly` を見て `disabled` にするか返さないでください。

## 自動で無効になる場合

次の間は、`disabled` の指定にかかわらず追加項目をすべて無効にします。

- 追加項目（ヘッダー・右クリックメニュー・[「追加」の項目と補助ボタン](./add-items.md)）の処理を実行している間
- 保存中、再読み込み中

同じワークスペースで並行して実行できる追加項目は1件です。右クリックメニューの追加項目、「追加」の項目とも共有します。

## 表示設定・イベントとの関係

- `ui={{ contextMenu: false }}` は右クリックメニューだけを隠します。ヘッダーの追加項目には影響しません。
- 選択専用の `ExplorerPicker` / `ExplorerPickerDialog` は `getHeaderItems` を受け取りません。
- `onEvent` には右クリックメニューと同じ `type: "context-menu"` を通知し、ヘッダーからの実行には `source: "header"` を付けます。「ファイルを追加」の中の [`getAddItems`](./add-items.md) の項目も `source: "header"` ですが、そちらには `part`（`"item"` / `"action"`）が付きます。`getHeaderItems` の項目には `part` が付かないため、`part` の有無で区別できます。`status`・`requestId`・`itemId`・`label` は[共通](./events.md)です。変更を反映した場合は通常の `change`・`upload`・`edit-mode` も発火します。

```ts
onEvent={event => {
  if (event.type === "context-menu" && event.source === "header" && event.status === "success")
    recordUsage(event.itemId);
}}
```
