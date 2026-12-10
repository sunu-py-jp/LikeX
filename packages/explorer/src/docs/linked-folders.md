# リンクフォルダ

[ドキュメント一覧](./README.md)

一覧の中のフォルダを、SharePointなど別の保存先にあるフォルダへのリンクにできます。リンクそのものは通常の項目として下書きと保存データに入ります。リンク先の中身は、開いたときに親アプリから取得して表示するだけで、下書きにも保存データにも入りません。

| | 保存先 | 変更のしかた |
| --- | --- | --- |
| リンク（フォルダ1つ） | 一覧。`onSave` の対象 | 追加・名前変更・移動・リンク解除・お気に入り。保存するまで下書きに保持 |
| リンク先の中身 | 親アプリ側の保存先 | 既定では表示だけ。`operations` を渡した操作だけ、親アプリがその場で実行 |

接続・認証・取得・変更の処理は親アプリが用意します。Explorerは外部サービスと通信しません。

別の保存先の内容を、通常のフォルダとファイルとして一覧に持つこともできます。その場合はリンクにせず、[中の項目は固定し、フォルダごとの操作は許可する](./entry-permissions.md#synced-folder)指定で、中身を取り込み元のままに保てます。

## 最小構成

```tsx
import Explorer, { type ExplorerEntry, type ExplorerLinkedFoldersOptions } from "@likex/explorer";

const initialEntries: ExplorerEntry[] = [{
  id: "link-sales", parent: "root", name: "営業資料", kind: "folder",
  size: 0, mime: "", source: null, favorite: 0,
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
  linked: true,
  // リンク先を示す情報は親アプリが決めます。
  attributes: { provider: "sharepoint", siteId: "sales", driveId: "documents" },
}];

const linkedFolders: ExplorerLinkedFoldersOptions = {
  async load({ link, folder }, { signal }) {
    const response = await fetch("/api/linked/children", {
      method: "POST", signal,
      headers: { "Content-Type": "application/json" },
      // リンク自身を開いた時は folder.id === link.id です。
      body: JSON.stringify({ link: link.attributes, folderId: folder.linked ? null : folder.id }),
    });
    if (!response.ok) throw new Error(`${folder.path} を取得できませんでした`);
    return parseLinkedEntries(await response.json(), folder.id);
  },
};

<Explorer initialEntries={initialEntries} linkedFolders={linkedFolders} onSave={save} />
```

`parseLinkedEntries` は利用側の応答検証・変換です。`link.attributes` は画面から書き換えられる値として扱い、サーバーで利用者のアクセス権を確認してください。

## リンクの項目

リンクは `kind: "folder"` に `linked: true` を付けた項目です。リンク先を示す情報は [`attributes`](./data-model.md#entry-attributes) に入れます。Explorerは `attributes` の内容を解釈しません。

- `linked` を付けられるのはフォルダだけです。`false` や省略は通常のフォルダです。
- リンクの中にリンクは置けません。リンクを親にした項目を `initialEntries`・`onRefresh`・`onLoadFolder`・`onSave` の戻り値に含めるとエラーになります。中身は `linkedFolders.load` だけが返します。
- リンクは通常のフォルダの中にも置けます。

リンクへの次の操作は通常の項目と同じく下書きに入り、`onSave` の `changes` に現れます。

| 操作 | 扱い |
| --- | --- |
| 追加・名前変更・移動・お気に入り | 通常のフォルダと同じ |
| 削除 | リンクの解除です。一覧から取り除くだけで、リンク先のファイルやフォルダは削除しません。中身の取得は不要で、メニューとダイアログは「リンクを解除」と表示します |
| コピー | できません。リンクを含むフォルダのコピーも同じです |
| ZIPでのダウンロード | できません。リンクを含むフォルダをZIPにする場合は、リンクを除いて作成します |

## リンクを追加する

利用者がリンクを追加する操作は、[右クリックメニューの追加項目](./context-menu.md#create-placement)として用意します。リンク先を選ぶ画面は親アプリが表示し、結果を `create` の変更として返します。

```tsx
const getContextMenuItems: ExplorerProps["getContextMenuItems"] = context => {
  if (context.target.kind !== "background" || context.target.parentId === null) return [];
  const parent = context.target.parentId;
  return [{
    id: "link-sharepoint", label: "SharePointのフォルダをリンク", placement: "create",
    async onSelect(context, { signal }) {
      const picked = await pickSharePointFolder(context.container, signal);
      return { change: { type: "action", action: {
        action: "create", parent, name: picked.name, linked: true,
        attributes: { provider: "sharepoint", siteId: picked.siteId, driveId: picked.driveId },
      } } };
    },
  }];
};
```

ヘッダーの「ファイルを追加」や空のフォルダの「追加」に並べる場合は、同じ変更を [`getAddItems` の項目](./add-items.md#link-example)から返します。アップロードを無効にしていても表示できます。

同じ変更は `ref.execute({ action: "create", name, parent, linked: true, attributes })` と、画面なしの `applyAction` でも実行できます。`linked` を指定できるのは `create` だけです。追加したリンクは保存前でも開けます。保存すると `changes.created` に `linked: true` と `attributes` を持つ項目として届きます。

## 中身を取得する

`linkedFolders.load` は、リンクまたはその中のフォルダの**直下の完全な一覧**を返します。

| 項目 | 契約 |
| --- | --- |
| `request.link` | 一覧にあるリンクの情報（`ExplorerItemInfo`）。`attributes` でリンク先を判別します |
| `request.folder` | 直下を取得するフォルダ。リンク自身、またはリンクの中に表示しているフォルダ |
| `context.signal` | 要求の取消しを伝える `AbortSignal` |
| 戻り値 | `readonly ExplorerEntry[]`、またはそのPromise。各項目の `parent` は `request.folder.id` |

- IDは一覧全体で一意にします。一覧の項目や別のリンクの中身と重複するとエラーになります。保存先のIDが重複しうる場合は、リンクのIDを前置するなど親アプリで区別してください。
- ファイルの `source` は `{ kind: "existing", id }` か `null` です。本体は[通常のファイルと同じく `readFile`](./previews.md) で取得します。
- `linked: true` の項目は返せません。`favorite` は無視します。`attributes` は指定できます。
- 1回の応答は100,000件以内です。空配列は空のフォルダを表します。失敗はthrow/rejectで伝えます。

取得するのは、リンクやその中のフォルダを開いたとき、またはフォルダツリーで展開したときです。結果はワークスペース内に保持し、開き直しても再取得しません。再取得は次の場合に行います。

| きっかけ | 範囲 |
| --- | --- |
| 右クリックメニューの「最新の状態に更新」 | そのフォルダの直下。配下は次に表示するときに再取得 |
| `ref.reloadLinkedFolder(folderId)` | 同上。リンクとその中のフォルダ以外を指定するとfalse |
| 全体の更新（`onRefresh`） | 取得済みの中身をすべて破棄し、表示するときに再取得 |
| [中身の変更](#linked-operations)の終了 | 変更に関係したフォルダの直下 |

[`onLoadFolder`](./folder-loading.md) とは独立した仕組みです。`onLoadFolder` を使わない全件取得の一覧でも、リンクの中身だけは必要時に取得します。取得の失敗はフォルダ内にエラーと再試行を表示します。`load` を渡さずにリンクを開いた場合もエラーを表示します。

## リンクの中でできること

`operations` を指定しない場合、リンクの中は表示専用です。

| できること | できないこと |
| --- | --- |
| 一覧・ツリーでの表示と移動 | 作成・アップロード・名前変更・削除・移動・コピー |
| 取得済みの範囲の内蔵検索 | お気に入り。「最近」「お気に入り」にも表示しません |
| プレビュー | リンクの中と通常のフォルダの間、別のリンクとの間の移動・コピー |
| ファイル1つのダウンロード | フォルダのZIPダウンロード |

できない操作のメニューとボタンは無効にして表示します。ショートカット、ドラッグ＆ドロップ、`ref.execute()`、`ref.upload()` からも実行されません。中身を表示・取得しても未保存にはなりません。

`onSearchRequest` による外部検索は一覧の項目が対象です。リンクの中身を検索結果の `entries` として返すことはできません。

<a id="linked-operations"></a>

## 中身の変更を親アプリへ任せる

`linkedFolders.operations` に渡した操作だけ、リンクの中で標準のメニュー・ボタン・ショートカットが有効になります。

```tsx
const linkedFolders: ExplorerLinkedFoldersOptions = {
  load,
  operations: {
    async rename({ link, entry, name }, { signal }) {
      await callLinkedApi("rename", { link: link.attributes, id: entry.id, name }, signal);
    },
    async delete({ link, entries }, { signal }) {
      await callLinkedApi("delete", { link: link.attributes, ids: entries.map(entry => entry.id) }, signal);
    },
    async upload({ link, folder, files }, { signal }) {
      for (const { file, relativePath } of files)
        await uploadToLinked(link.attributes, folder.linked ? null : folder.id, relativePath, file, signal);
    },
  },
};
```

| 操作 | ハンドラーが受け取る要求 |
| --- | --- |
| `createFolder` / `createFile` | `{ link, folder, name }`。`createFile` は空のファイル |
| `upload` | `{ link, folder, files }`。`files` は `{ file, name, relativePath }` の配列 |
| `rename` | `{ link, entry, name }` |
| `delete` | `{ link, entries }`。フォルダと、その中の項目を同時に選んだ場合はフォルダだけ |
| `move` / `copy` | `{ link, entries, folder }`。移動・コピー先は同じリンクの中のフォルダ |

`link`・`folder`・`entry`・`entries` は操作時点の表示内容を表す `ExplorerItemInfo` です。第2引数の `signal` は中止を伝えます。

実行の流れは通常の項目と異なります。

1. 下書きには入れず、ハンドラーをすぐに呼びます。未保存にならず、「変更を破棄」でも元に戻りません。確認ダイアログはその旨を表示します。
2. 実行中は右下の通知に進行状況と「中止」ボタンを表示します。同時に実行するのは1つで、その間の保存は待たせます。通常の項目の編集は続けられます。
3. 成功・失敗・中止のいずれでも、関係したフォルダを `load` で取得し直して表示を合わせます。
4. ハンドラーが例外を投げると、そのメッセージをエラーとして通知します。

- 同名の項目がある場合の扱い（上書き・別名・エラー）は親アプリが決めます。Explorerは確認ダイアログを表示しません。
- 「中止」を押すと `signal` を中断し、ハンドラーの完了を待たずに終了します。保存先での処理を止めるかどうかは親アプリの実装によります。
- `readOnly` のときはすべて実行しません。`features` で無効にした操作も同じです。
- [`getEntryPermissions`](./entry-permissions.md) の拒否は `operations` より優先します。
- アップロードには [`upload`](./uploads.md) の名前・拡張子・サイズの制限を適用します。再生時間やページ数など内容の検査と、件数の上限は適用しません。必要なら親アプリで検査してください。`invalidFileBehavior: "skip"` では条件に合うファイルだけを渡し、除外したファイルを通知します。
- [編集許可（`onEditRequest`）](./concurrency.md)の対象外です。排他が必要なら親アプリのハンドラーで行います。

## 見た目・メニュー・操作可否

リンクには、フォルダのアイコンにリンクのバッジを重ねて表示します。`renderIcon`・右クリックメニュー・`getEntryPermissions` に渡る項目の情報で、リンクと中身を判別できます。

| 項目 | 値 |
| --- | --- |
| リンク自身 | `entry.linked === true` |
| リンクの中の項目 | `entry.linkId` にリンクのID |
| 通常の項目 | どちらもなし |

```tsx
getEntryPermissions={entry => entry.kind !== "root" && entry.linkId && entry.name.endsWith(".lock")
  ? { delete: { allowed: false, message: "ロック中のファイルは削除できません" } }
  : undefined}
```

[右クリックメニューの追加項目](./context-menu.md)が返した変更も、対象がリンクの中なら同じ経路で親アプリのハンドラーへ渡します。

## 外部からの操作

| API | リンクに関する動作 |
| --- | --- |
| `ref.getEntries()` | 一覧の項目に続けて、取得済みの中身を返します。中身には `linkId` が付きます |
| `ref.reloadLinkedFolder(folderId)` | 直下を取得し直します。成功でtrue |
| `ref.execute(action)` | 対象がリンクの中なら `operations` のハンドラーを実行し、完了まで待ちます。引き受けていない操作はfalse |
| `ref.upload(files, parentId)` | 追加先がリンクの中なら `operations.upload` へ渡します |
| `ref.loadFolder(folderId)` | リンクとその中のフォルダにも使えます。`recursive: true` はリンクの中へ進みません |

## イベント

中身の取得は [`folder-load`](./folder-loading.md) で通知し、`linkId` が付きます。中身の変更は `linked-operation` で通知します。

```ts
type ExplorerLinkedOperationEvent = {
  type: "linked-operation";
  status: "start" | "success" | "error" | "cancelled";
  operation: "createFile" | "createFolder" | "upload" | "rename" | "delete" | "move" | "copy";
  linkId: string;
  entryIds: readonly string[];   // 追加の操作では空
  folderId?: string;             // 追加先・移動先・コピー先
  name?: string;                 // 新しい名前
  fileCount?: number;            // upload: 親アプリへ渡したファイル数
  rejections?: readonly ExplorerUploadRejection[]; // upload: 制限により除外したファイル
  message?: string;              // error: ハンドラーのエラーメッセージ
};
```

`change`・`save`・`edit-mode` は一覧の項目の変更だけを通知します。制限によりアップロード全体を中止した場合は、通常のアップロードと同じ `upload` / `rejected` を通知します。

## 低レベルフックとモデルAPI

`useExplorerDraft` はリンクの中身を下書きと分けて保持します。

| 戻り値 | 内容 |
| --- | --- |
| `entries` / `getEntries()` | 表示する項目。一覧に続けて取得済みの中身 |
| `listingEntries` / `getListingEntries()` | 一覧の項目だけ。保存の対象 |
| `loadFolder(folderId)` / `reloadLinkedFolder(folderId)` | 中身の取得と再取得 |
| `prepareLinked(command, { files?, signal? })` | 中身への操作を検証します。実行できない場合は例外、変更がなければ `null`。戻り値の `run()` がハンドラーを実行します |

`prepareLinked` に渡す `command` は `classifyExplorerLinkedAction(entries, action)` または `classifyExplorerLinkedUpload(entries, parentId)` で作ります。`kind` が `"listing"` なら通常の `apply`・`add` を使います。`apply`・`add` は、リンクの中を対象にするとエラーになります。

画面なしの[モデルAPI](./model-api.md)では、リンクの追加・名前変更・移動・解除を `applyAction` で実行できます。中身は保存先のデータなので、モデルAPIでは変更できません。独自の画面を組み立てる場合は次の関数を使えます。

| 関数 | 用途 |
| --- | --- |
| `prepareExplorerLinkedEntries(entries, folderId, response)` | 取得結果を検証して保持用に整える |
| `replaceExplorerLinkedEntries(loaded, folderId, children)` | 取得済みの中身のうち、1フォルダの直下を置き換える |
| `mergeExplorerLinkedEntries(listing, loaded)` | 一覧と取得済みの中身から、表示する項目を作る |
| `composeExplorerLinkedPermissions(getEntryPermissions, operations)` | リンクの規則を加えた操作可否の判定を作る |
| `classifyExplorerLinkedAction` / `classifyExplorerLinkedUpload` | 操作が一覧とリンクの中のどちらを対象にするか判定する |
| `describeExplorerLinkedCommand(entries, command, files?)` | ハンドラーへ渡す要求と、取得し直すフォルダを作る |
| `prepareExplorerLinkedUpload(files, upload?)` | アップロードするファイルの名前を整え、制限を確認する |

## 対応していないこと

- リンクの中と通常のフォルダの間、別のリンクとの間での移動・コピー
- リンクのコピー、リンクの中のリンク
- リンクの中の項目のお気に入り
- リンクとその中のフォルダのZIPダウンロード
- 配下全体の一括取得
- [選択専用のピッカー](./picker.md)でのリンクの表示
- `onSearchRequest` でリンクの中身を返すこと

Playgroundの `/explorer/host-extensions` で、リンクの追加、中身の表示、親アプリへ任せた変更を確認できます。保存先はメモリ上の仮のデータで、外部通信は行いません。
