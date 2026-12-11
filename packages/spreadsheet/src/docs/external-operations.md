# 外部からセル・行列・画像・図形を操作する

[利用ガイドへ戻る](./README.md)

`Spreadsheet` に `ref` を渡すと、GUIを操作せずに表示中の下書きを変更できます。コマンドはシートIDと位置を明示し、現在選択されているシートやセルに依存しません。変更は内部の履歴・再計算・`onChange` の対象となり、保存は従来どおり `onSave` が担当します。

コンポーネント自体を表示しない場合は、[画面なしでJSONを編集する](./headless.md)の `applySpreadsheetCommands` を使います。同じコマンド形式で、Node.jsやAIエージェントの処理から保存JSONを編集できます。

## 最小例

```tsx
"use client";

import { useRef, useState } from "react";
import Spreadsheet, { createWorkbook, serializeWorkbook, type SpreadsheetHandle } from "@likex/spreadsheet";
import "@likex/spreadsheet/styles.css";

export default function Report() {
  const spreadsheetRef = useRef<SpreadsheetHandle>(null);
  const [initial] = useState(createWorkbook);
  const [message, setMessage] = useState("");

  const fill = () => {
    const api = spreadsheetRef.current;
    if (!api) return;
    const sheetId = api.getWorkbook().sheets[0].id;
    const result = api.execute({
      type: "cells.set", sheetId,
      values: { A1: "商品", B1: "金額", A2: "サービス", B2: "1200", B3: "=SUM(B2,300)" },
    });
    setMessage(result.ok ? "入力しました" : result.message);
  };

  return <>
    <button onClick={fill}>サンプルを入力</button>
    <p role="status">{message}</p>
    <Spreadsheet ref={spreadsheetRef} initialWorkbook={initial}
      onSave={async workbook => {
        const response = await fetch("/api/workbooks/report", {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: serializeWorkbook(workbook),
        });
        if (!response.ok) throw new Error("保存に失敗しました");
      }}
      style={{ height: 560 }} />
  </>;
}
```

保存APIのURLは利用側で実装する例です。Next.jsではこの親をClient Componentにし、CSSは `app/layout.tsx` で読み込めます。コピー導入ではimportをコピー先の入口へ変更します。

## Handleと結果

| API | 戻り値・動作 |
| --- | --- |
| `execute(command)` | 1件のコマンドを同期実行し、`SpreadsheetCommandResult` を返す |
| `batch(commands)` | 配列の順番でまとめて同期実行。同じ結果型を返す |
| `getWorkbook()` | 現在の下書きの `SpreadsheetWorkbookSnapshot`。深い読み取り専用のスナップショット |
| `getMutationSnapshot()` | 条件付き更新用の `{ workbook, token: { sessionId, structureRevision } }` を取得 |
| `getCell(sheetId, address)` / `getRange(sheetId, range)` など | セルやIDで対象を取得。[読み取りAPI](./data-access.md)を参照 |
| `findSheets(query)` / `findCells(query, options?)` | 現在の下書きからシート名・セルをキーワード検索。選択や履歴を変更しません |
| `undo()` / `redo()` | 編集許可を待って履歴を移動。`boolean` または `Promise<boolean>` を返す |
| `getHistoryState()` | `canUndo` / `canRedo` / `undoCount` / `redoCount` |
| `getZoom()` / `setZoom(percent)` | 現在の表示倍率を取得／変更。保存データ・履歴・未保存状態は変えません。[表示倍率](./zoom.md) |
| `getPrintAreaView()` / `setPrintAreaView(visible)` | 印刷範囲・改ページ境界の表示を取得／変更。閲覧専用でも使え、保存データ・履歴・未保存状態は変えません。[印刷範囲](./print-area.md) |
| `getFilterView(sheetId)` / `setFilterView(sheetId, filter)` / `resetFilterView(sheetId)` | 表示用のフィルターを取得／設定／保存済み設定へ復帰。読み取り専用でも利用でき、保存データは変えません。[フィルター](./filters.md) |
| `getFilteredRows(sheetId)` | 表示用の条件で非表示になった元の0始まり行番号の配列。 |
| `getRibbonDisplayMode()` / `setRibbonDisplayMode(mode)` | リボンの常時表示・タブのみ・自動非表示・完全非表示を取得／変更。制御用prop使用時は変更要求を親に通知します。[リボンの表示](./ribbon-display.md) |
| `getSelection()` / `selectCell(...)` / `selectRanges(...)` など | セル・範囲・行列・シート・図形の表示上の選択。既定ではスクロールしません。[選択API](./selection.md#refから表示中の選択を変更する) |
| `executeAsync(command)` / `batchAsync(commands)` | 外部の編集許可を待てる操作。結果をPromiseで返す |

`execute` / `batch` はPromiseを返しません。成功直後の `getWorkbook()` には、Reactの再描画を待たず変更が反映されています。スナップショットは凍結されており、直接書き換えずコマンドを使います。入力中でまだ確定していない文字列は含まれません。

`onEditRequest` を設定した場合は、許可を取得済みでなければ同期操作は `EDIT_REQUIRED` です。通常は `await api.executeAsync(command)` / `batchAsync(commands)` を使います。保存・更新・編集セッションのHandle APIは[保存・編集許可・イベント](./lifecycle.md)を参照してください。


```ts
const result = api.execute({ type: "shapes.insert", sheetId,
  shape: "rectangle", anchor: { row: 4, column: 1 }, width: 160, height: 80 });

if (result.ok) {
  console.log(result.changed); // 実際にブックが変わったか
  const drawingId = result.results[0].drawingId;
  if (drawingId) api.execute({ type: "shapes.update", sheetId, drawingId,
    patch: { width: 240, fill: "#d9eadf" } });
} else {
  console.log(result.code, result.message, result.commandIndex);
}
```

成功時の `results` はコマンド順の `SpreadsheetCommandReceipt[]` です。各要素に `type` / `sheetId` と、対象に応じた `drawingId` / `resourceId` / `commentId` が入ります。`execute` も1要素の配列です。新規IDはライブラリが生成し、既存オブジェクトやコメントの更新ではIDを維持します。

画像などの挿入・更新、セル設定・貼り付け・オートフィル、行列の挿入では、結果に `placement` が付きます。`nextRow` / `nextColumn` で対象の直後へ内容を続けて配置できます。空のセル設定・貼り付けでは省略します。[配置位置と次の行・列](./drawing-placement.md)にコマンドごとの返却内容と、画像の配置IDから再計算するヘルパーをまとめています。

`ref.current` はマウント前・アンマウント後には `null` です。同じインスタンスのhandleは再描画後も同じオブジェクトです。以前取得したhandleでアンマウント後に変更しようとすると `NOT_MOUNTED` を返します。ブック切り替えで `key` を変えた場合、新しいhandleを利用してください。

## 取得時の状態を照合して逐次反映する

エージェントへ作業を依頼する前に `getMutationSnapshot()` を取得し、各編集バッチへ第2引数の `expected` として渡します。編集許可の待機後も、書き込み直前の最新ブックと照合します。1件でも競合するとバッチ全体を適用せず、履歴にも追加しません。

```ts
const expected = api.getMutationSnapshot();
// expectedを基に編集内容を計画する。待機中も利用者は操作できます。
const result = await api.batchAsync([
  { type: "cells.set", sheetId, values: { B2: "120" } },
  { type: "cells.format", sheetId, addresses: ["B2"], format: { bold: true } },
], { expected, signal: abortController.signal });
if (!result.ok && result.code === "PRECONDITION_FAILED") {
  console.log(result.editConflicts); // [{ path, expected, actual, ... }]
  // 最新の状態を取得して計画し直す。expectedだけを更新して盲目的に再送しない。
}
```

`execute` / `batch` / `executeAsync` / `batchAsync` は共通の `SpreadsheetCommandOptions.expected` を受け取ります。非同期APIでは `signal` も指定でき、キャンセル後に遅れて得られた許可で編集を適用しません。成功したバッチごとに1回のUndo単位として画面に反映します。各成功結果を受け取り、新規IDは実際の `results` から取得します。

既定の `expected.scope: "targets"` では、値・個別の書式・入力規則・コメント・寸法・描画の文字と装飾について、コマンドが読む／書く項目を照合します。たとえば値だけの更新は、同じセルの太字変更や別のセルへの入力を保持します。数式としての解釈を変える表示形式や入力規則も値更新の照合対象です。行列挿入、移動、貼り付け、削除、表、名前付き範囲、図形の位置などの複合操作は、参照の波及を考慮してブック全体を照合します。全コマンドが条件付き更新に対応し、未分類の操作も全体照合になります。

AIが別のセルを読んで集計結果などの固定値を書き込む場合は、その推論に使った読取依存をAPI側だけでは判断できません。`expected: { ...snapshot, scope: "workbook" }` でブック全体を照合してください。書き込み先だけが一致していても、計算元の変更があれば再取得させられます。

セッショントークンは同じ表示中コンポーネントで取得したものを使用します。行列・セルのシフト、シートの構成、結合、オブジェクトの追加削除、Undo／Redo、取り込み・再読み込みなどで世代を進めます。空セルのシフトや挿入後の削除でJSONが同じに戻っても、古い座標による編集を拒否します。このトークンは保存対象ではなく、SPON／XLSXの形式は変わりません。既存の `expected` なしのAPIは従来の実行契約を維持します。


## コマンド一覧

`SpreadsheetCommand` は `type` で引数が決まるunion型です。`sheets.add` 以外は `sheetId` が必須です。シート名やシートの順番ではなく、ブックにあるIDを指定します。

| `type` | 主な引数 |
| --- | --- |
| `cells.set` | `values: { A1: "値", B1: "=A1*2" }`、`onConflict?`。数値・数式も文字列 |
| `cells.setByLookup` | `range`, `lookup` と `updates` または `value`。行・列のキーで対象を検索して書き込み。名前付き範囲と交点指定に対応。[キーによる書き込み](./lookup-writing.md) |
| `cells.clear` | `range`, `mode?`。位置を動かさずクリア。[書き込みとクリア](./cell-writing.md) |
| `cells.insert` | `range`, `shift: "down" / "right"`。指定範囲に空白を挿入。[セルの挿入・削除](./cell-shifts.md) |
| `cells.delete` | `range`, `shift?: "up" / "left"`。指定方向へ詰めて削除。`shift` 省略時は従来どおり位置を動かさずすべてクリア。[セルの挿入・削除](./cell-shifts.md) |
| `namedRanges.add` / `update` / `clear` / `delete` | 定義の追加・変更・対象セルのクリア・定義削除。[名前付き範囲](./named-ranges.md) |
| `tables.insert` / `tables.delete` | 1行のヘッダーを持つ構造化テーブルの作成・削除。作成時の `insert` で行・列を挿入可能。[表の書き込み](./tables.md) |
| `cells.writeGrid` | 通常セルへ本文・格子罫線・色を配置。`headers` / `rowHeaders` の階層から上・左の見出しを自動結合し、通常列とマトリクス列も一括配置。`rowGrouping` で連続行の境界を装飾し、`insert` で行・列を挿入可能。[階層見出しとマトリクス](./tables.md#階層見出しとマトリクス) |
| `filters.setRange` / `setValues` / `clear` / `remove` | フィルター範囲・値の条件を保存設定として変更。`setValues.column` は絶対列番号。[フィルター](./filters.md) |
| `print.setArea` / `clearArea` / `setLayout` / `setBreaks` | 印刷範囲の設定・解除、用紙・倍率・余白、手動改ページの変更。[印刷範囲](./print-area.md) |
| `cells.format` | `addresses: ["A1:B1", "D1"]`, `format: { bold: true, ... }` |
| `cells.formatRange` | `range: { top, left, bottom, right }`。末尾は `"end"` も可。`format` の指定属性を空セルへ全件展開せず適用。[範囲書式](./formatting.md#範囲に共通する書式) |
| `cells.borders` | `ranges`, `preset: "all" / "outside" / "inside" / "top" / "bottom" / "left" / "right" / "none"`, `border?`。[範囲の罫線](./formatting.md)を設定／解除 |
| `rows.insert` / `columns.insert` | `index`, `count?`, `values?`。行ごと／列ごとの値を同時に設定。[行列の挿入](#行列を値と一緒に挿入する) |
| `rows.delete` / `columns.delete` | `index`, `count?`（既定1） |
| `rows.resize` | `row`, `height`（px） |
| `dimensions.resize` | `rowHeights`, `columnWidths`。0始まりのインデックスをキーにした寸法マップ。一括変更用 |
| `dimensions.autoFit` | `axis: "row" / "column"`, `indices: number[]`。内容から行高／列幅を推定。[自動調整](./formatting.md#内容に合わせて自動調整するapi) |
| `cells.replace` / `cells.fill` / `cells.paste` | [編集操作](./editing-tools.md)の型と例を参照 |
| `cells.move` | `source: { sheetId, top, left, bottom, right }`, `target: { row, column }`。外側の `sheetId` は移動先。値・参照・コメント・結合を一括で移動 |
| `cells.validation` | `addresses` はセル・範囲の配列。`validation` で[入力規則](./input-validation.md)を設定／解除 |
| `conditionalFormats.set` | `rules`。[条件付き書式](./formatting.md)をシート単位で置換 |
| `sheets.duplicate` | `sheetId`, `name?`。元シートの直後へ複製し、新しいIDを返す |
| `columns.resize` | `column`, `width`（px） |
| `cells.merge` | `range: { top, left, bottom, right }`, `discardContent?` |
| `cells.unmerge` | `range: { top, left, bottom, right }` |
| `images.insert` | `resource`, `anchor`, `width?`, `height?`, `alt?`, `fit?` |
| `shapes.insert` | `shape`, `anchor`, `width?`, `height?`, `fill?`, `stroke?`, `strokeWidth?`, `text?`, `fontSize?`, `color?`, `bold?` |
| `textBoxes.insert` | `anchor`, `text?`, `width?`, `height?`, `fontSize?`, `color?`, `background?`, `bold?` |
| `images.update` / `shapes.update` / `textBoxes.update` | `drawingId`, `patch`。対応する種類のプロパティだけを指定 |
| `drawings.paste` | `payload`, `anchor?`。画像・図形・テキストボックスを新しいIDで複製 |
| `drawings.delete` | `drawingId` |
| `comments.set` | `address`, `comment: { text, author? }`。`null` で削除 |
| `sheets.add` | `name?`。生成した `sheetId` は結果から取得 |
| `sheets.rename` / `sheets.delete` | `sheetId`。名前変更では `name` も指定 |
| `sheets.move` | `sheetId`, `index`。移動後の0始まりの位置（`0` 〜 `sheets.length - 1`） |

`shape` は `SpreadsheetShapeKind` 型です。長方形・角丸長方形・三角形・ひし形・線・ブロック矢印など、[図形の種類](./insertions-and-json.md#図形の種類)に一覧があります。更新ではIDやオブジェクトの種類は変更できません。別の種類のIDを渡した場合も失敗します。画像の `patch.resourceId` は、同じブック内にある既存画像リソースを参照します。

`sheets.move` はシートIDや数式の参照、選択中のシート・セルを維持して順番だけを変えます。同じ位置への移動は変更・編集要求・履歴を発生させません。

行・列・範囲の数値はすべて0始まり、範囲の末尾は含みます。行・列の挿入は `index` の直前に入り、既存行・列の数と同じ `index` なら末尾への追加です。画像・図形の位置は以下のように指定します。

```ts
const anchor = { row: 4, column: 1, offsetX: 12, offsetY: 8 }; // B5から右12px・下8px
```

`offsetX` / `offsetY` は省略時0です。ブラウザのスクロール位置には依存しません。行列の挿入・削除では既存の数式参照、結合、コメント、描画の位置もモデルのルールに従って調整します。

結合で左上以外の内容が失われる場合、既定では失敗します。利用側で内容の破棄を確認した後、`discardContent: true` を指定してください。外部APIは確認ダイアログを自動では開きません。`cells.set` で結合セルを指定するときは左上のアドレスへ値を入れます。

## 行・列を値と一緒に挿入する

`rows.insert` / `columns.insert` の `values` で、挿入する行・列の値をまとめて指定できます。既存の行・列を後ろへずらしてから新しい値を入れます。画面の選択位置には依存しません。

```ts
type SpreadsheetInsertValue = string | number | boolean | null;

type InsertCommand = {
  type: "rows.insert" | "columns.insert";
  sheetId: string;
  index: number;
  count?: number;
  values?: readonly (readonly SpreadsheetInsertValue[])[];
};
```

上は引数の抜粋です。実際のコマンド型には、公開されている `SpreadsheetCommand` を使います。

| 引数 | 動作 |
| --- | --- |
| `index` | 0始まり。指定位置の直前へ挿入。現在の行数／列数と同じ値なら末尾へ追加 |
| `rows.insert.values` | 外側の配列1つが1行。内側はA列から左→右 |
| `columns.insert.values` | 外側の配列1つが1列。内側は1行目から上→下。列優先の配列 |
| `count`（`values` あり） | 省略時は `values.length`。明示する場合も同じ件数にする |
| `count`（`values` なし） | 省略時1。指定した数の空の行・列を挿入 |

### 複数行を挿入する

```ts
const result = await api.executeAsync({
  type: "rows.insert", sheetId, index: 2,
  values: [
    ["商品A", 100, 2, "=B3*C3"], // A3:D3
    ["商品B", 200, 3, "=B4*C4"], // A4:D4
  ],
});
if (!result.ok) throw new Error(result.message);
```

既存の3行目の前へ2行挿入します。新しい数式は挿入後の番地で指定します。既存の数式参照、結合セル、コメント、画像などの位置は通常の行挿入と同じ規則で調整されます。

### 複数列を挿入する

```ts
const result = await api.executeAsync({
  type: "columns.insert", sheetId, index: 1,
  values: [
    ["単価", 100, 200], // 新しいB列。B1:B3
    ["数量", 2, 3],     // 新しいC列。C1:C3
  ],
});
if (!result.ok) throw new Error(result.message);
```

列挿入の内側を行のつもりで並べると、縦に値が入ります。`[["単価", "数量"], [100, 2]]` は、B1=`単価`、B2=`数量`、C1=`100`、C2=`2` になるので、行挿入と配列の向きを区別してください。

### 値の変換と制約

| 入力 | 保存するセル値 |
| --- | --- |
| 文字列 | そのまま。`=SUM(A1:A3)` のように `=` で始まるものは数式 |
| 有限の数値 | `String(value)`。例: `100` → `"100"` |
| `true` / `false` | `"TRUE"` / `"FALSE"` |
| `null` | 空文字 `""` |

この受け付け方は行列挿入の `values` の入力用です。保存JSONの `cell.value` と `cells.set.values` は従来どおり文字列です。`"00100"` など入力の表記を保つ値は文字列で渡します。文字列の解釈は `cells.set` と同じで、数式として渡したくない外部テキストを無条件に連結しないでください。

`values: []`、外側・内側の疎配列、`undefined`、`NaN`、`Infinity`、オブジェクトなどは拒否します。内側の空配列や長さが異なる配列は指定でき、渡していない位置は空のままです。例えば `[[], ["見出し"]]` は2行（列挿入なら2列）を挿入します。

反対軸の自動拡張はしません。行を挿入するときは各配列の長さを現在の列数以内、列を挿入するときは現在の行数以内にしてください。反対軸も広げたい場合は、必要な空の行・列を先に同じバッチで挿入します。現在の行列数は `api.getWorkbook()` などで確認できます。

挿入と値設定は1つの変更です。不正な値、範囲や上限などで失敗した場合、挿入した空行・空列だけが残ることはありません。GUI・編集セッションでは成功した挿入を一度のUndoで戻せます。`features.undoRedo: false` の場合は履歴を記録しません。`ref`、編集セッション、`applySpreadsheetCommands` で同じコマンドを使えます。

行挿入には `features.insertRows`、列挿入には `features.insertColumns` が必要です。`rowColumnOperations: false` は両方を無効にします。`values` に数式を含める場合は `features.formulas` も必要です。

成功時の `results` にある `placement.nextRow` / `nextColumn` は `index + 実際の挿入数` です。上の行の例は `nextRow: 4`、列の例は `nextColumn: 3` になります。後続の配置例は[配置位置と次の行・列](./drawing-placement.md)を参照してください。

## 貼り付け先の行・列が足りない場合

`cells.paste` と `cells.move` は、貼り付け先の行数・列数が足りない場合、必要な大きさまでシートの末尾を自動で広げます。結合を含むコピーも同じです。追加する行・列は空で、既存セルの座標をずらしません。行の高さ・列の幅は通常の既定値です。

```ts
import { createWorkbook, applySpreadsheetCommands } from "@likex/spreadsheet/model";

const workbook = createWorkbook(); // 300行×26列
const sheetId = workbook.sheets[0].id;
const result = applySpreadsheetCommands(workbook, [{
  type: "cells.paste", sheetId,
  target: { row: 299, column: 25 }, // Z300
  payload: {
    values: [["見出し", ""], ["10", "20"]],
    merges: [{ top: 0, left: 0, bottom: 0, right: 1 }],
  },
}]);
if (!result.ok) throw new Error(result.message);
const sheet = result.workbook.sheets[0];
console.log(sheet.rowCount, sheet.columnCount); // 301, 27
// Z300:AA300を結合し、Z301とAA301へ明細を配置します。
```

不足する行の追加には `features.insertRows`、列の追加には `features.insertColumns` が必要です。追加が不要な貼り付けには、この機能設定を要求しません。`features.rowColumnOperations: false` も行列追加を無効にします。最大10,000行・1,000列、一度の貼り付け・移動は10,000セルまでという上限は維持します。コピー範囲はコピー元シート内に収まっている必要があります。

拡張と内容の反映は1つの変更です。入力規則・結合・機能設定などの検証に失敗した場合は、行・列の追加も残しません。`cells.move` が `onConflict: "skip"` で移動全体を見送った場合も、シートを広げず移動元を維持します。GUI・編集セッションでは、成功した拡張と貼り付けを一度のUndoで戻せます。拡張後の寸法は `getWorkbook()` / `getSheet()` で取得できます。

## 画像の準備と一括挿入

`prepareSpreadsheetImage(fileOrBlob, options?)` はブラウザ上で画像を検証し、JSONに保存できる `SpreadsheetImageResource` を返す非同期関数です。`File` の名前を引き継ぎ、通常の `Blob` は既定の名前が `image` になります。`options.name` で指定でき、`options.signal` で準備を中止できます。

```ts
import { prepareSpreadsheetImage } from "@likex/spreadsheet";

const api = spreadsheetRef.current;
if (!api) return;
const sheetId = api.getWorkbook().sheets[0].id;

// 認証、通信、レスポンスの確認は親側で実装します。
const response = await fetch("/api/report-image");
if (!response.ok) throw new Error("画像を取得できませんでした");
const resource = await prepareSpreadsheetImage(await response.blob(), { name: "report.png" });

const result = api.batch([
  { type: "cells.set", sheetId, values: { A1: "月次レポート" } },
  { type: "rows.insert", sheetId, index: 4, count: 2 },
  { type: "images.insert", sheetId, resource, anchor: { row: 4, column: 1 }, width: 240, height: 160 },
  { type: "shapes.insert", sheetId, shape: "rectangle", anchor: { row: 8, column: 1 }, width: 160, height: 80 },
]);
if (!result.ok) console.error(result.message);
```

準備処理はブックを変更せず、URLの取得もしません。PNG・JPEG・WebP・GIFに対応し、サイズ・寸法・ファイル内容を検証します。既存の[画像の上限](./insertions-and-json.md)は外部操作にも適用されます。`File`・`Blob`・一時URLは保存JSONに残りません。すでにJSONの画像リソースを持っている場合は、準備関数を呼ばずコマンドへ渡せます。挿入時にもモデルが検証します。

`images.insert` の表示サイズは次の規則です。JPEGのEXIFが指定する表示方向を考慮した比率を使います。

| サイズの指定 | 動作 |
| --- | --- |
| `width` / `height` を両方省略 | 縦横比を保って最大320×240pxに収め、元画像より拡大しません。 |
| どちらか一辺だけ指定 | 指定した辺に合わせて、もう一辺を同比率で計算します。 |
| 両辺を指定 | 指定した表示枠を保持します。画像内容の収め方は `fit` で指定します。既定は比率を保つ `"contain"` です。 |

`images.insert` の `fit: "fill"` は画像を表示枠いっぱいに縦横それぞれ伸縮します。省略または `"contain"` は元比率を保って中央に収め、比率が違う枠には余白を作ります。変更は `images.update` の `patch: { fit: "fill" }`、解除は `patch: { fit: "contain" }` で行います。`fit` だけの変更も保存とUndo／Redoの対象です。`features.resize: false` は既存画像の表示方法の変更を拒否しますが、同じ方法の再指定と新規挿入時の指定は許可します。

画像の表示サイズには正の小数ピクセルも使えます。`images.update` の寸法patch、低レベルのモデル関数、読み込んだJSONには、この挿入時の自動計算を適用しません。例えば `images.update` に `patch: { width: 240 }` を渡した場合は、幅だけを変更して既存の高さを維持します。GUIの画像リサイズでは現在の表示枠の比率を保ちますが、外部APIは明示された寸法を尊重します。図形とテキストの省略値はGUIで挿入した場合と同じです。

画像・図形・テキストボックスの挿入には `rotation: 30` のように時計回りの角度を指定できます。更新は `patch: { rotation: 45 }`、解除は `patch: { rotation: 0 }` です。負の角度や360°以上は0〜360°未満に正規化し、角度だけの変更もUndo／Redoの対象になります。`features.resize: false` のとき、既存オブジェクトの回転変更は拒否します。

準備中はシートをロックしません。コマンドの対象は実行時点のブックです。通信中に行列が変わった場合も、指定した数値座標を実行時点で解釈します。呼び出し前の画面との一致が必要なら、親で変更通知や `getWorkbook()` を用いて確認してください。

## 図形・画像・テキストボックスの複製

`copySpreadsheetDrawing(workbook, sheetId, drawingId, options?)` は、描画オブジェクト1つを `SpreadsheetDrawingPastePayload` として取得します。ブックとOSクリップボードは変更しません。返すデータは読み取り専用の `drawing` と、画像の場合に必要な `resource` を含むJSON形式です。元の画像が削除された後や、別のブックへの貼り付けにも使えます。

```ts
import {
  createWorkbook, createSpreadsheetSession, copySpreadsheetDrawing,
} from "@likex/spreadsheet/model";

const session = createSpreadsheetSession(createWorkbook());
const sheetId = session.getWorkbook().sheets[0].id;
const inserted = session.execute({ type: "shapes.insert", sheetId,
  shape: "rectangle", anchor: { row: 1, column: 1 }, text: "確認中" });
if (!inserted.ok) throw new Error(inserted.message);
const drawingId = inserted.results[0].drawingId;
if (!drawingId) throw new Error("図形のIDを取得できませんでした");

const payload = copySpreadsheetDrawing(session.getWorkbook(), sheetId, drawingId);
const pasted = session.execute({ type: "drawings.paste", sheetId, payload,
  anchor: { row: 4, column: 1, offsetX: 0, offsetY: 0 } });
if (!pasted.ok) throw new Error(pasted.message);
console.log(pasted.results[0].drawingId); // 複製した新しいID
console.log(pasted.results[0].placement); // 配置位置・次の行と列
```

表示中のコンポーネントでは `session.execute` の代わりに `await api.executeAsync` を使います。`drawings.paste` は通常のコマンドなので、編集許可・入力検証・履歴・変更通知を通ります。OSクリップボードを読む権限は不要です。

| 項目 | 契約 |
| --- | --- |
| コピーの `options` | `SpreadsheetDrawingCopyOptions`。`{ features?: SpreadsheetFeatures }` を渡せます。`copy` と対象の `images` / `shapes` / `textBoxes` を確認します。 |
| `payload` | `SpreadsheetDrawingPastePayload`。`drawing` は必須、画像では `resource` も必須です。コピー関数が検証して取得します。 |
| 貼り付け先 | `sheetId` と任意の `anchor`。位置を指定した場合、`offsetX` / `offsetY` の省略値は0です。 |
| 位置の省略 | コピー元の行・列を保ち、元の `offsetX` / `offsetY` に16pxずつ加えます。オフセットの上限は10,000pxです。 |
| 形状・内容 | 幅・高さ、塗り・線・文字、画像の内容を保持します。 |
| ID | `drawingId` は毎回新規です。画像リソースは同じID・内容のものが貼り付け先にある場合に共有し、ない場合は新しい `resourceId` を付けます。 |
| 結果 | `drawingId` と `placement` を返し、画像では `resourceId` も返します。 |
| 機能設定 | 貼り付けは `paste` と対象の `images` / `shapes` / `textBoxes` が必要です。`mode` や切り取り指定はありません。 |

`copySpreadsheetDrawing`、`SpreadsheetDrawingPastePayload`、`SpreadsheetDrawingCopyOptions` は `@likex/spreadsheet` と `@likex/spreadsheet/model` から公開しています。画面なしのコピー関数には、必要な機能設定を呼び出し側で渡してください。

## 一括処理・履歴・保存のルール

- 全コマンドを順番に検証・計算し、最後に選択範囲との整合性も確認してから一度だけ反映します。後のコマンドの座標は、それまでのコマンドを反映した状態が基準です。
- 1件でも失敗した場合は全体を中止します。ブック・画像リソース・履歴に部分的な変更は残らず、`onChange` も発火しません。コマンドが原因の失敗では、0始まりの `commandIndex` が返ります。
- 成功時は1回の `onChange`、1回のUndo単位になります。`undoRedo: false` の場合は履歴を記録しません。
- 空のバッチ、同じ値の設定、変更して元に戻すバッチなど、最終結果が同じなら `changed: false` です。通知や履歴は増やしません。
- `execute` / `batch` とその非同期版はシートの切り替えやフォーカス移動を行いません。構造の変更で現在の選択が範囲外になる場合は補正します。
- `undo` / `redo` は、GUI操作の履歴なら操作時に記録した選択を復元します。外部APIコマンドの履歴ではGUI選択と操作対象が異なる場合があるため、セルの変更対象へ移動し、構造変更では現在の選択を有効な範囲へ補正します。どちらもコンポーネント外のDOMフォーカスは奪いません。[履歴操作後の選択](./history-session.md#guiとの境界)を参照してください。
- 自動保存はしません。保存ボタンの操作で既存の `onSave` にブック全体が渡ります。実際の変更があれば保存ボタンが有効になります。
- 1回のバッチは1,000コマンドまでです。大量のセル値には1セルずつコマンドを作らず、`cells.set.values` にまとめて指定してください。ブック自体の上限も適用されます。

## 実行できない場合

外部APIの失敗は戻り値で通知し、コンポーネント内にエラー表示を自動追加しません。親が必要なUIを表示できます。

| `code` | 状態 |
| --- | --- |
| `NOT_MOUNTED` | 対象インスタンスが表示されていない |
| `READ_ONLY` | `readOnly: true`、または `onSave` が未指定 |
| `SAVING` | 保存処理中 |
| `REFRESHING` | 再読み込み中 |
| `EDIT_REQUIRED` | 同期操作の前に編集許可の取得が必要 |
| `EDIT_PENDING` | 編集許可を確認中 |
| `EDIT_DENIED` / `EDIT_CANCELLED` | 編集を許可されなかった、または要求を取り消した |
| `STALE_TARGET` | 待機中に操作対象が変わり、再操作が必要 |
| `PENDING_EDIT` | セル・コメント・図形などに未確定の入力がある |
| `BUSY` | 別の変更処理・通知などの実行中に再入した |
| `FEATURE_DISABLED` | 対応する `features` がOFF |
| `INVALID_COMMAND` | コマンドの種類や引数の形式が不正 |
| `INVALID_TARGET` | シート・セル・オブジェクトが存在しない、または種類が不一致 |
| `VALIDATION_FAILED` | 値・範囲・上限・結合・選択などの検証に失敗した |
| `WRITE_CONFLICT` | 既存の非空の値と競合した。`conflicts`に番地一覧。[上書き方針](./cell-writing.md) |
| `PRECONDITION_FAILED` | 取得後に期待した値・対象・構造が変化した。`editConflicts` に変更前と現在の値を最大100件返す。バッチは一切適用しない |

未確定入力は勝手に確定・破棄しません。`PENDING_EDIT` の場合は利用者が確定またはキャンセルした後に再度呼び出します。保存中の操作を自動で予約・再実行する仕組みもありません。

`onChange` の同期通知中に追加の変更を呼び出すと `BUSY` です。追加変更が最初から分かっているなら同じバッチに含めます。外部計算後に行う操作は、親で別の処理として実行してください。

## 初期データ作成との使い分け

`@likex/spreadsheet/model` の `applySpreadsheetCommands` と、`createWorkbook` / `setCellValues` / `insertRows` / `addDrawing` などの公開モデル関数は、表示前のブック作成や、表示と独立した加工に使えます。これらは結果のブックを返すだけで、表示中の下書きを置き換えません。表示中の変更にはhandleを使います。JSONの読み込みから出力までの具体例は[画面なしでJSONを編集する](./headless.md)にまとめています。

任意のブック更新関数や内部のstateを外へ公開せず、追加する操作は `SpreadsheetCommand`、共通の実行処理、モデル操作へ分けて実装します。[内部構成と拡張の方針](./architecture.md)も参照してください。

## 線の始点・終点と接続

`lines.insert` は `sheetId`, `start`, `end`、任意の `routing`, `bends`, `startArrow`, `endArrow`, `stroke`, `strokeWidth` を受け取ります。`lines.update` は `sheetId`, `drawingId` と変更する端点・経路・矢印だけを受け取ります。`routing: "elbow"` は接続先に追従する自動の直角経路、`"straight"` または新規作成時の省略は直線です。`bends` は折れ位置の固定で、`lines.update` に `null` を渡すと自動に戻ります。端点は `{ x, y, binding?: { targetId, port } }`。座標はA1原点のズーム前pxです。接続先は同シートの非線描画に限定し、接続中は対象の輪郭・回転・反転を解決します。[線のGUI・保存・API例](./insertions-and-json.md#直線接続線)も参照してください。

モデルの `updateLineEndpoints(workbook, sheetId, drawingId, { start?, end?, routing?, bends?, startArrow?, endArrow? })` は新しいブックを返します。`getSpreadsheetLinePoints(sheet, drawingId)` は接続先と現在の行列寸法を解決した `{ start, end }` を返します。`getSpreadsheetLineRoute(sheet, drawingId)` は直線／折れ線の全頂点 `points` と経路全体の外接矩形 `bounds: { x, y, width, height }` を返します。保存中の矩形キャッシュから線の現在位置を推測せず、端点・経路APIまたは `getDrawingBounds` を使います。

GUI・表示中API・セッションは同じコマンド処理を使い、編集許可・Undo/Redo・通知を維持します。`features.shapes` が線全体を、`features.resize` が端点位置の編集を制御します。線全体の移動・経路変更・矢印の書式変更はresize無効でも可能です。
