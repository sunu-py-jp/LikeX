# 「追加」への取り込み元の追加

[ドキュメント一覧](./README.md)

`getAddItems` で、標準の「ファイルを選択」「フォルダを選択」と並べて、親アプリ独自の追加方法（「外部サービスから追加」など）を表示できます。1つの関数が返した項目を、次の3か所に同じ順で表示します。`Explorer` と `ExplorerPopup` で使えます。

| 場所 | `context.source` | 表示位置 |
| --- | --- | --- |
| ヘッダーの「ファイルを追加」 | `"header"` | ドロップダウンの「ファイルを選択」「フォルダを選択」の後ろ。区切り線を挟みます。 |
| 一覧の空白の右クリックメニュー | `"context-menu"` | 「フォルダをアップロード」の直後。アップロードと同じグループです。 |
| 空のフォルダの「追加」 | `"empty-state"` | 追加項目がある場合だけドロップダウンになり、「ファイルを選択」「フォルダを選択」の後ろに表示します。 |

標準のアップロードが使える場所にだけ表示します。[アップロードを無効にしている場合と読み取り専用](#アップロードの機能設定との関係)では表示しません。

行の右端には、項目とは別に押せる補助ボタン（「連携」など）を付けられます。項目を無効にしていても補助ボタンは押せるため、「連携するまで使えない取り込み元」と「連携を始めるボタン」を1行で表せます。

```tsx
import { CloudDownload } from "lucide-react";
import { Explorer, type ExplorerAddItemProvider } from "@likex/explorer";

// connectedは親が持つ連携状態です。変わったら親を再描画してください。
const getAddItems: ExplorerAddItemProvider = context => [{
  id: "external-service",
  label: "外部サービスから追加",
  icon: <CloudDownload size={16} />,
  disabled: !connected,
  title: connected ? undefined : "連携すると使えます",
  async onSelect(context, { signal }) {
    // ファイルを選ぶ画面と通信は利用側が用意します。
    const files = await pickExternalFiles(context.container, signal);
    return { change: { type: "upload", parentId: context.parentId, files } };
  },
  action: {
    label: "連携",
    title: "外部サービスに接続します",
    onSelect: context => openConnectDialog(context.container),
  },
}];

// initialEntries、saveは利用側が用意します。
<Explorer initialEntries={initialEntries} onSave={save} getAddItems={getAddItems} />;
```

`pickExternalFiles` と `openConnectDialog` は利用側で実装するサンプルです。外部サービスとの通信・認証はライブラリに含まれません。

`getAddItems` を指定しなければ、3か所とも従来の表示のままです。右クリックメニューのほかの位置に項目を置く場合は [`getContextMenuItems`](./context-menu.md)、ヘッダーに独立したボタンを置く場合は [`getHeaderItems`](./header-items.md) を使います。3つは併用できます。

## 項目の指定

| フィールド | 内容 |
| --- | --- |
| `id` | 必須。返した項目の中で一意にします。イベントの `itemId` になります。 |
| `label` | 必須。メニューに表示する文字列。 |
| `icon` | 任意のReact要素。ラベルの前に表示します。大きさは利用側で指定します（標準の項目は16px）。 |
| `disabled` | `true` で項目を押せなくします。補助ボタンには影響しません。 |
| `title` | ツールチップ。無効にした理由の説明にも使えます。 |
| `onSelect` | 項目を押した時の処理。何も返さないか、下書きへの変更を返します。 |
| `action` | 行の右端に表示する補助ボタン。`{ label, title?, onSelect }`。 |

IDの重複、空の `label`、`onSelect` の欠落など指定に誤りがあれば、その回の追加項目をすべて表示せず、エラーを通知します。標準の「ファイルを選択」「フォルダを選択」はそのまま使えます。

### 補助ボタン

`action` を指定すると、行の右端にテーマの `accent` / `accentForeground` で塗ったボタンを表示します。項目本体が無効で薄く表示されていても、補助ボタンは通常の濃さで表示します。

- 項目本体とは別のメニュー項目です。矢印キーで項目の次に移動でき、項目本体が無効なら矢印キーは補助ボタンに止まります。Enterまたはクリックで実行します。
- 読み上げ名は `ラベル（項目のラベル）` です。上の例では「連携（外部サービスから追加）」になります。処理中のフッターの表示と、イベントの `label` も同じです。
- `action.onSelect` は親アプリの画面を開くための処理です。戻り値は使わず、下書きは変更しません。Promiseを返すと、完了までフッターに進行状況と「キャンセル」を表示します。
- 補助ボタンを押しても項目本体の `onSelect` は呼びません。連携が完了したら、親の状態を更新して再描画し、`disabled` を外した項目を返してください。

## 呼び出すタイミング

`getAddItems(context)` は同期の関数で、場所ごとに呼びます。3か所で同じ項目を返すと、同じ順に並びます。場所によって項目を変える場合は `context.source` で分けます。

| 場所 | 呼ぶタイミング |
| --- | --- |
| ヘッダー | ヘッダーを描画する時。親が再描画した時と、一覧・表示中のフォルダ・設定が変わった時に呼び直します。 |
| 空のフォルダ | 空のフォルダを表示している間、ヘッダーと同じタイミング。ボタンをドロップダウンにするかどうかを、開く前に決めるためです。 |
| 右クリックメニュー | 一覧の空白でメニューを開いた時。 |

親が持つ状態（連携済みかどうかなど）で `disabled` やラベルを返し分ける場合は、状態が変わった時に親を再描画してください。通信や重い計算はここで行わず、`onSelect` で実行します。追加するものがなければ `[]` を返します。

次の場合は呼びません。ヘッダーのドロップダウンにも追加項目を表示しません。

- 追加先のフォルダがない一覧: 検索結果、お気に入り、最近更新した項目、取り込み処理中の仮フォルダ
- [アップロードが両方とも無効](#アップロードの機能設定との関係)、または読み取り専用

## contextの情報

`getAddItems(context)` と、項目・補助ボタンの `onSelect(context, operation)` は同じ形のcontextを受け取ります。[右クリックメニューのcontext](./context-menu.md#contextの情報)から `target` と `selectedEntries` を除き、追加先と場所を加えたものです。

| フィールド | 内容 |
| --- | --- |
| `source` | 表示している場所。`"header"` / `"context-menu"` / `"empty-state"`。 |
| `parentId` | 追加先のフォルダのID。最上位は `"root"` です。 |
| `location` | 表示中のフォルダ。`{ kind: "folder", id, name, path }`。 |
| `tabId` / `windowId` | 表示しているタブとウィンドウ。別ウィンドウに切り離したタブでも、それぞれに項目を表示します。 |
| `readOnly` / `features` | 読み取り専用状態と解決済みの機能設定。読み取り専用では呼ばないため `readOnly` は常に `false` で、`features.uploadFiles` と `uploadFolders` の少なくとも一方は `true` です。 |
| `getEntries()` | 全項目をコピーして取得します。遅延読み込み時は取得済みの範囲です。 |
| `readFile(entryId)` | ファイル内容を `Blob` で取得します。既存ファイルは親の `readFile` を利用します。 |
| `container` | 表示元のExplorerのDOM要素。親のダイアログを `createPortal` で表示する際に使えます。 |

`onSelect` には、項目を表示した時点の追加先を固定して渡します。処理中に利用者がフォルダを移動しても、`parentId` は変わりません。

## 押した時の処理と下書きへの反映

メニューを閉じ、フォーカスを戻してから `onSelect(context, { requestId, signal })` を呼びます。親のダイアログを開いても、閉じる途中のメニューとフォーカスを取り合いません。

項目本体の `onSelect` は、[右クリックメニューの追加項目](./context-menu.md#処理と反映を分ける)と同じ契約です。

- 戻り値なし（`void`）は、ダイアログを開く・別画面へ移動するなど、下書きを変更しない処理です。Explorerは完了の通知を表示しません。
- `{ change, description? }` を返すと、Explorerが下書きへ反映し、「処理が完了しました」と通知します。ハンドラー内で下書きや保存済みデータを直接書き換えないでください。
- Promiseを返せます。処理中はフッターに進行状況と「キャンセル」を表示し、キャンセル・ビューの終了・完了で `signal` をabortします。遅れて届いた結果は反映しません。
- 親のダイアログがキャンセルされた場合は `throw new DOMException("キャンセル", "AbortError")` とすると、エラーではなくキャンセルとして扱います。

返した変更は、右クリックメニュー・ヘッダーの追加項目と同じ経路で反映します。[`contextMenuExecutionMode`](./context-menu.md#共通の実行モード)（`block` / `confirm` / `reject-if-changed`）、編集許可（`onEditRequest`）、機能設定、名前・拡張子・サイズの検証、同名ファイルの確認、変更イベントを共用します。機能設定の確認も共通のため、`type: "upload"` の変更には `features.uploadFiles`（フォルダ階層付きのファイルは `uploadFolders`）、`createFile` の操作には `features.createFile` が必要です。無効な機能の変更を返すと、反映せずエラーを通知します。

## アップロードの機能設定との関係

追加項目は、標準の「ファイルを選択」「フォルダを選択」と一緒に表示する項目です。`features.uploadFiles` と `uploadFolders` の両方が無効なら、3か所とも追加項目を表示せず、`getAddItems` も呼びません。`getAddItems` を指定していない場合と同じ表示になります。読み取り専用（`readOnly`、または `onSave` を指定していない）でも、アップロードと同じく表示しません。

| 機能設定 | 追加項目 | ヘッダーのボタン | 空のフォルダのボタン |
| --- | --- | --- | --- |
| `uploadFiles` が有効 | あり | 「ファイルを追加」 | 「追加」のドロップダウン |
| `uploadFiles` が有効 | なし | 「ファイルを追加」 | 従来の「追加」（ファイル選択を開く） |
| `uploadFolders` だけ有効 | あり | 「追加」 | 「追加」のドロップダウン |
| `uploadFolders` だけ有効 | なし | 「フォルダを追加」 | 従来の「フォルダを追加」 |
| 両方無効、または読み取り専用 | 呼びません | 表示しません | 従来どおり（作成できれば「フォルダを作成」） |

片方だけ有効な場合も、返した変更は標準のアップロードと同じ機能設定で判定します。`uploadFolders` だけが有効な時に、フォルダ階層を持たないファイルの `type: "upload"` を返すと、[反映を拒否](#押した時の処理と下書きへの反映)してエラーを通知します。利用者が取り込むファイルを選び終えてから拒否されないよう、ファイルを返す項目は `context.features.uploadFiles` を見て返さないか、`disabled` にしてください。

```tsx
const getAddItems: ExplorerAddItemProvider = context =>
  // フォルダのアップロードだけを許可している場合は、ファイルを取り込む項目を出しません。
  context.features.uploadFiles ? [importFromExternalService] : [];
```

## 自動で無効になる場合

次の間は、`disabled` の指定にかかわらず、項目と補助ボタンの両方を無効にします。項目は表示したままです。

- 保存中、再読み込み中、編集許可の確認中
- ほかの追加項目（右クリックメニュー・ヘッダー・「追加」）の処理を実行している間
- [`getEntryPermissions`](./entry-permissions.md) が追加先のフォルダへのアップロードを拒否している

標準の「ファイルを選択」「フォルダを選択」も使えない状態では、ヘッダーのボタン自体を無効にします。アップロードを拒否しているフォルダでは、標準のアップロードと同じく拒否の理由をボタンのツールチップに表示します。空のフォルダは、アップロードを拒否されている間はドロップダウンにせず、従来の表示のままです。

同じワークスペースで並行して実行できる追加項目は1件です。右クリックメニュー・ヘッダーの追加項目とも共有します。

## 表示設定・イベントとの関係

- `ui={{ contextMenu: false }}` は右クリックメニューを隠すため、そこでは追加項目も表示しません。ヘッダーと空のフォルダには影響しません。
- [`renderEmptyState`](./empty-state.md) で空のフォルダの表示を差し替えた場合、ドロップダウンは `defaultContent` に含まれます。独自のUIに追加項目を並べる場合は、親が持つ同じ処理を独自のボタンから呼んでください。
- 選択専用の `ExplorerPicker` / `ExplorerPickerDialog` は `getAddItems` を受け取りません。
- `onEvent` には `type: "context-menu"` を通知し、実行した場所の `source` と、押した部品の `part`（`"item"` / `"action"`）を付けます。`status`・`requestId`・`itemId`・`label` は[共通](./events.md)です。変更を反映した場合は通常の `change`・`upload`・`edit-mode` も発火します。

| 実行元 | `source` | `part` |
| --- | --- | --- |
| `getContextMenuItems` の項目 | なし | なし |
| `getHeaderItems` の項目 | `"header"` | なし |
| `getAddItems` の項目 | `"header"` / `"context-menu"` / `"empty-state"` | `"item"` |
| `getAddItems` の補助ボタン | 同上 | `"action"` |

```ts
onEvent={event => {
  if (event.type !== "context-menu" || !event.part || event.status !== "success") return;
  // event.partがあれば「追加」の項目です。ヘッダーのgetHeaderItemsとは、partの有無で区別します。
  recordUsage(event.itemId, event.source, event.part);
}}
```

Playgroundの `/explorer/host-extensions` では、連携前は無効な「外部サービスから追加」と「連携」ボタンを3か所で確認できます。
