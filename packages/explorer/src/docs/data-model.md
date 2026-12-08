# ファイルとフォルダのデータ

[ドキュメント一覧](./README.md)

`initialEntries` にはファイルとフォルダを1つの配列で渡します。階層は `parent` が指すフォルダIDで表します。配列の中に配列を入れる構造ではありません。

## ExplorerEntry

```ts
type ExplorerEntry = {
  id: string;
  parent: string;
  name: string;
  readonly extension?: string;
  kind: "file" | "folder";
  size: number;
  mime: string;
  createdAt: string;
  updatedAt: string;
  favorite: number;
  source:
    | { kind: "existing"; id: string }
    | { kind: "local"; file: File }
    | null;
  attributes?: ExplorerEntryAttributes;
  linked?: boolean;
};
```

上の型定義は構造の説明です。利用コードでは公開入口から型をimportしてください。

| フィールド | 指定する値 |
| --- | --- |
| `id` | ワークスペース内で一意の項目ID。空文字と予約語 `"root"` は使えません。 |
| `parent` | 親フォルダの `id`。最上位の項目には `"root"` を指定します。 |
| `name` | 表示するファイル名またはフォルダ名。ファイルは拡張子も含めます。同じフォルダに同じ名前は置けません。 |
| `extension` | 名前から計算する値。省略できます。渡しても `name` と `kind` から再計算します。 |
| `kind` | `"file"` または `"folder"`。 |
| `size` | ファイルサイズをバイトで指定します。フォルダには `0` を指定します。 |
| `mime` | ファイルのMIMEタイプ。フォルダには空文字を指定します。 |
| `createdAt` / `updatedAt` | `"2026-09-10T00:00:00.000Z"` のように時差を含むISO 8601文字列。表示には日本時間を使います。アップロードしたファイルの `updatedAt` は元の `File.lastModified` を引き継ぎます。[日時の契約](./uploads.md#uploaded-file-timestamps) |
| `favorite` | `0` が未登録、通常 `1` が登録済みです。 |
| `source` | 保存済みの本体参照、ブラウザの `File`、または `null`。フォルダには `null` を指定します。 |
| `attributes` | 任意。親アプリが自由に使えるJSON互換のオブジェクト。Explorerは内容を解釈しません。[親アプリ固有の属性](#entry-attributes) |
| `linked` | 任意。`true` のフォルダは、別の保存先にあるフォルダへのリンクです。ファイルには指定できません。中身は一覧に含めず、開いたときに親アプリから取得します。[リンクフォルダ](./linked-folders.md) |

ルートそのもののエントリーは作りません。子項目が参照するフォルダは、ルート以外すべて一覧に含めます。存在しない親、IDの重複、同じフォルダ内の同名項目、循環する親子関係は初期化時や保存結果の受け取り時にエラーになります。`linked: true` のフォルダを親にした項目も一覧には含められません。

## フォルダ1つとファイル1つを表示する

```tsx
"use client";

import { Explorer, type ExplorerEntry } from "@likex/explorer";
import "@likex/explorer/styles.css";

const entries: ExplorerEntry[] = [
  {
    id: "folder-guides",
    parent: "root",
    name: "ガイド",
    kind: "folder",
    size: 0,
    mime: "",
    createdAt: "2026-09-10T00:00:00.000Z",
    updatedAt: "2026-09-10T00:00:00.000Z",
    favorite: 0,
    source: null,
  },
  {
    id: "file-start",
    parent: "folder-guides",
    name: "はじめに.txt",
    kind: "file",
    size: 6,
    mime: "text/plain",
    createdAt: "2026-09-10T00:00:00.000Z",
    updatedAt: "2026-09-10T00:00:00.000Z",
    favorite: 0,
    source: { kind: "existing", id: "content-start-v1" },
  },
];

export default function GuideFiles() {
  return <Explorer
    initialEntries={entries}
    initialPath="/ガイド"
    readFile={async sourceId => {
      if (sourceId !== "content-start-v1") throw new Error("本体が見つかりません");
      return new Blob(["LikeX\n"], { type: "text/plain" });
    }}
    style={{ height: 480 }}
  />;
}
```

この例はメモリ上の本文を返す閲覧専用ビューです。ストレージを使う場合は `readFile` を認証済みの取得処理へ置き換えます。`onSave` を渡すと、同じデータで編集を有効にできます。

## ID・パス・本体参照の違い

| 値 | この例 | 用途 |
| --- | --- | --- |
| `entry.id` | `file-start` | 選択、操作対象、DBレコードとの対応。移動・名前変更・同じ場所への上書きでも維持します。 |
| `entry.parent` | `folder-guides` | 表示する親フォルダ。ファイルを移動すると変わります。 |
| 表示パス | `/ガイド/はじめに.txt` | 現在の親子関係と名前から計算します。BlobのキーやURLではありません。 |
| `entry.source.id` | `content-start-v1` | 既存のファイル本体を読むために親へ渡す参照。項目IDと同じ文字列にする必要はありません。 |

別のフォルダへ同名・同内容のファイルを新しく追加した場合は、別の項目IDになります。内容の一致から移動を推定しません。コピーでも新しい項目IDを作りますが、本体の `source` はコピー元と共有できます。保存先で本体を共有するか複製するかは親が決めます。

移動は `parent` だけを変更し、更新日時を維持します。同じ場所への上書きはIDと `createdAt` を維持し、新しい `File` を `source` に設定して、`updatedAt` をそのファイルの `lastModified` から設定します。内容が変わったかのハッシュ判定や、保存済み本体の更新は親で行います。[上書きの契約](./uploads.md#upload-conflicts)と[保存の契約](./saving.md)を参照してください。

<a id="entry-attributes"></a>

## 親アプリ固有の属性（attributes）

`attributes` は、ファイル・フォルダに親アプリの情報を持たせるための任意のフィールドです。外部サービスの文書ID、取り込み元の種類、業務上の区分など、Explorerの画面には出さないが項目と一緒に運びたい値を入れます。Explorerは内容を表示・解釈・変更せず、保持して親へ返します。

```ts
const entry: ExplorerEntry = {
  id: "file-sales", parent: "root", name: "売上.xlsx", kind: "file",
  size: 0, mime: "application/octet-stream", source: null,
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", favorite: 0,
  attributes: { provider: "google-sheets", documentId: "1AbC", tags: ["売上", 2026] },
};
```

| 項目 | 契約 |
| --- | --- |
| 値の形 | 最上位はオブジェクト。値は文字列・有限の数値・真偽値・`null`・配列・オブジェクトの組み合わせ（`ExplorerAttributeValue`）です。`Date`・関数・`File`・クラスのインスタンス・`undefined` は使えません。 |
| 上限 | 入れ子は8階層まで、値は合計1,000個まで、キーと文字列値の合計は16,384文字までです。大きなデータは親のDBに置き、ここにはIDだけを入れてください。 |
| 検証 | `initialEntries`、`onSave` / `onRefresh` / `onLoadFolder` の戻り値、作成操作で指定した時に検証し、違反はエラーにします。 |
| 保持 | 受け取った値はコピーして読み取り専用で保持します。渡した後に元のオブジェクトを書き換えても反映しません。 |
| 受け取れる場所 | `onSave` の `entries` と `changes`、`ExplorerItemInfo`（選択・プレビュー・メニュー・イベントなど）、`ref.getEntries()`、選択画面の結果。 |
| 省略 | 属性のない項目には `attributes` キー自体を付けません。空のオブジェクト `{}` は属性なしと同じに扱います。 |

操作との関係は次のとおりです。

| 操作 | `attributes` |
| --- | --- |
| 名前変更・移動・お気に入り | 維持します。 |
| コピー | コピー先の新しい項目にも同じ値を付けます。外部の同じ文書を2つの項目が指すことになるため、必要なら保存時に親が調整します。 |
| 同名ファイルの上書き | 既存の項目の値を維持します（IDと同じ扱い）。 |
| 新規作成 | `create` / `createFile` の `attributes` で指定できます。GUIの「新しいファイル」「新しいフォルダ」は属性なしで作成します。 |
| アップロード・貼り付け・ドロップ | 属性なしで追加します。 |

既存の項目の `attributes` を画面やコマンドから書き換える操作はありません。値を変えるのは親で、`onSave` の戻り値や `onRefresh` の一覧に新しい値を入れて返します。保存の比較では、キーの順序の違いは無視し、内容が変わった項目を `changes.updated` に含めます。

属性を持つ項目を作る方法は3つあり、同じ検証と編集許可を通ります。

```ts
// 1. 右クリックメニュー・ヘッダーの追加項目が返す変更プラン
return { change: { type: "action", action: {
  action: "createFile", parent, name: "売上.xlsx",
  attributes: { provider: "google-sheets", documentId },
} } };

// 2. 表示中のExplorerへのコマンド
await explorerRef.current?.execute({ action: "createFile", parent, name: "売上.xlsx", attributes });

// 3. 画面なしのモデルAPI
const next = applyAction(snapshot, { action: "createFile", parent, name: "売上.xlsx", attributes });
```

メニューから外部の文書を追加し、保存時に親が実体を取得する一連の例は、[Googleスプレッドシートを追加する例](./context-menu.md#linked-documents)を参照してください。

## コールバックで受け取る情報

`ExplorerItemInfo` は `ExplorerEntry` に現在の `path` と正規化済みの `extension: string` を加えた読み取り専用の情報です。プレビュー、選択イベント、カスタムメニューなどに使います。[リンクフォルダ](./linked-folders.md)の中の項目には、リンクのIDを表す `linkId` が付きます。

拡張子は最後のピリオド以降を小文字・点なしで表します。`Report.PDF` は `"pdf"`、`archive.tar.gz` は `"gz"`、`README`・`.env`・フォルダは `""` です。`ExplorerEntry.extension` は省略可能ですが、Explorerが保持する下書きや保存ペイロードでは計算済みの値を設定します。

```ts
type ExplorerSnapshot = { entries: ExplorerEntry[] };

type ExplorerSavePayload = {
  entries: ExplorerEntry[];
  changes: {
    created: ExplorerEntry[];
    updated: ExplorerEntry[];
    deleted: ExplorerEntry[];
  };
};
```

保存時の `entries` は最終的な全一覧、`changes` は保存の比較元からの差分です。操作履歴やファイル本体だけの差分ではありません。`source.kind === "local"` の `File` は `JSON.stringify()` では送信できないため、親がFormDataなどで本体を送ります。
