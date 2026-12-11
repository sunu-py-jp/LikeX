# 文書コマンド

`commands.json` はコマンド配列。`executeDocumentCommands(document, commands)` を使い、結果の `document` を `serializeDocument` で保存する。CLIは同じAPIを呼び、書き込み前に文書全体を検証する。

下の例は [DCONの例](schema-guide.md) の文書をそれぞれ初期値として使う。実際のブロックIDと位置は `inspect` で取得する。

## 文字と書式

`text.insert` は `from` に挿入し、`to` を指定するとその範囲を置き換える。`text.delete` は `from` から `to` までを削除。`mark.set` は `strong`、`em`、`underline`、`strike`、`text_style`、`link` を設定し、`enabled: false` で解除する。

```json
[
  { "type": "text.insert", "from": 6, "text": "新しい" },
  { "type": "mark.set", "from": 1, "to": 4, "mark": "strong", "enabled": true },
  { "type": "mark.set", "from": 6, "to": 11, "mark": "text_style", "attrs": { "fontSize": 14, "color": "#2563EB" } }
]
```

## 段落・見出し・リスト

`paragraph.set` は選択範囲の段落・見出しレベル・揃えを変更する。`list.set.kind` は `bullet`、`ordered`、`none`。リスト構造を変更すると後続の位置が変わるので、続けて編集する場合は変更後の位置を取得する。

```json
[
  { "type": "paragraph.set", "from": 1, "to": 4, "nodeType": "heading", "level": 2, "align": "center" },
  { "type": "list.set", "from": 6, "to": 8, "kind": "bullet" }
]
```

## 表・画像・改ページ

`table.insert` は `at`、`rows`、`columns` と `header` で作る。セルの本文は作成後のブロック位置から編集する。画像の `image.insert` は `at` とPNG／JPEGの `src`、必要なら `alt`・`width`・`height` を指定する。作成した画像のIDをinspectで取得し、`image.update` に `id` と変更属性を渡す。`pageBreak.insert` は指定位置に明示的な `page_break` を挿入する。DOCXの保存済み自動改ページ位置の `rendered_page_break` をこのコマンドで置き換えない。

画像と図形は `position` でページ上の位置に置ける。`{ "horizontal": { "from": "page" | "margin", "offset": mm }, "vertical": { "from": "page" | "margin" | "paragraph", "offset": mm } }` を `image.insert` / `image.update` / `shape.insert` / `shape.update` に渡す。置いたブロックは本文の高さを取らず、文字は回り込まない。`position: null` で本文中へ戻し、省略すると現在の位置を保つ。使えるのは本文直下のブロックだけで、表・箇条書きの中とキャンバス内の図形では使わない。

画像を複製する場合は `getImage(document, id)` の `to` を挿入位置とし、画像の `src`・`alt`・`width`・`height` を `image.insert` に渡す。新しいIDは実行後に取得する。`image.update` に幅だけ渡すと現在の縦横比を維持するため、GUIの縮小・拡大と同様に現在の幅へ0.8または1.25を掛けられる。表全体・画像の削除は `block.delete` を使う。表の行列変更・複製の専用コマンドはない。

```json
[
  { "type": "table.insert", "at": 9, "rows": 3, "columns": 2, "header": true }
]
```

## 文書・ブロック

`document.update` はタイトルと用紙設定を変更する。`document.replace` は検証済み文書全体へ置き換える。`block.delete` はIDで対象を指定する。

```json
[
  { "type": "document.update", "title": "企画書・改訂版", "page": { "margins": { "left": 25, "right": 25 } } },
  { "type": "block.delete", "id": "heading-1" }
]
```

## 戻り値と低水準の操作

公開APIの戻り値は `{ document, selection? }`。CLIのapply応答は文書全体や各コマンドのreceiptを返さず、保存状態・件数・概要を返す。新規IDと現在位置は適用後のinspectで取得する。例外や `ok: false` のときは結果を保存しない。

`transaction.apply` はProseMirrorのJSON Step配列と任意の `selection` を受け取る。JSON SchemaがJSONとしての構造を許容しても、実行可能なStepと文書ノードはランタイムで検証する。全引数は [commands JSON Schema](commands.schema.json) にある。

## 図形

`shape.insert` は現在位置の `at` とOfficeプリセット名を指定する。カギ矢印 `bentArrow`、上向きカギ矢印 `bentUpArrow`、Uターン矢印 `uturnArrow`、円柱 `can`、基本図形・方向矢印・フローチャートを含む42種類。全列挙はcommands JSON Schemaの `preset`、ラベルは `@likex/core/office-shapes` の `OFFICE_SHAPE_PRESETS` を使う。図形は本文中のブロックで、自由なページ座標配置ではない。

```json
[
  { "type": "shape.insert", "at": 0, "preset": "bentArrow", "text": "審査から承認", "width": 260, "height": 140, "fill": "#dbeafe", "stroke": "#2563eb", "strokeWidth": 2 }
]
```

新しいIDは適用後のinspectまたは `getShapes` で取得する。`shape.update` は `id` で指定した図形の属性だけを変更する。幅・高さ・線幅はpx、回転は度、`fontSize` はpt。塗りつぶしと線の非表示は `fill: null` / `stroke: null`、反転は `flipH` / `flipV`。`getShape(document,id)` は図形と現在位置を返す。複製は取得したattrsからidを除いて `shape.insert`、削除は `block.delete`。

DOCXではWord 2010の編集可能なDrawingMLプリセットへ変換する。浮動配置は、余白にあるものと「前面」のものだけ `position` に保持し、それ以外はインライン化、調整値・複雑な書式は標準化、自由図形・入れ子グループは省略の警告が出るため、import/exportの `warnings` を確認する。

## キャンバス内の図形と接続線

フロー図は `canvas.insert` で1つのキャンバスを作る。既存の本文中の図形とは別に、キャンバス内部の共通px座標で図形を配置する。

```json
[{
  "type": "canvas.insert", "at": 0, "width": 600, "height": 360,
  "shapes": [
    { "id": "entry", "preset": "roundRect", "text": "受注登録", "x": 30, "y": 40, "width": 150, "height": 80 },
    { "id": "approval", "preset": "diamond", "text": "承認", "x": 360, "y": 200, "width": 150, "height": 90 }
  ],
  "connectors": [{
    "id": "approval-route", "routing": "elbow",
    "start": { "x": 0, "y": 0, "binding": { "targetId": "entry", "port": "right" } },
    "end": { "x": 0, "y": 0, "binding": { "targetId": "approval", "port": "left" } }
  }]
}]
```

内部要素IDは同じキャンバス内で一意。キャンバスのブロックIDは適用後のinspect、`getCanvases` / `getCanvas` で取得する。`canvas.shape.insert` は `canvasId` と `shape`、`canvas.connector.insert` は `canvasId` と `connector`。両者とも内部IDの省略時は生成する。変更は `canvas.shape.update` / `canvas.connector.update` に `canvasId`、内部 `id` と `patch` を指定する。削除は同名の `.delete`、キャンバス全体は `block.delete`。キャンバス寸法は `canvas.update` の `id` / `width` / `height`。`canvas.update` の `position` はキャンバスをページ上の位置に置き（値は[図形と同じ](schema-guide.md)）、`null` で本文中へ戻す。

端点の `binding` は同じキャンバス内の図形だけを参照する。`port` は上下左右と四隅の `top` / `topRight` / `right` / `bottomRight` / `bottom` / `bottomLeft` / `left` / `topLeft`。座標は接続先から自動更新される。`routing` は `elbow`（既定の自動直交）または `straight`。曲がる位置を固定する場合は `elbow` の線に `bends: { axis: "horizontal" | "vertical", positions: [{ ratio, offset? }] }` を加える。`axis` は始点から出る向き、`positions`（0〜3件）は途中の区間の位置で、1件目は `axis` の方向、2件目はもう一方の方向と交互に続く。`ratio` は始点0〜終点1の割合、端点の外側は `ratio` を0か1にして `offset`（px）を加える。`patch` で省略すると維持し、`null` で自動に戻す。接続先を横切る位置になった間は自動経路で表示する。`startArrow` / `endArrow` は `none` / `triangle` / `openArrow` / `diamond` / `oval` / `stealth`。色と線幅は `stroke` / `strokeWidth`。接続先を削除すると線端の位置を保って関連だけ解除する。

図形・線はそれぞれ最大500個。直交経路は接続先の輪郭に合わせるが、第三の図形を避けることは保証しない。`getDocumentCanvasConnectorRoute` は現在の描画頂点を返す。DOCXでは編集可能なWordグループ図形・ネイティブ接続参照として出力し、折れ位置を固定した線はWordの折れ線コネクターになる。Wordの描画キャンバス・グループと、本文に直接描いた線は `drawing_canvas` として読み込む。外部Wordの未対応接続点などは解除を警告する。

## ページ境界の取得と表示

`getDocumentPage(document, pageNumber = 1)` は明示的な `page_break` と保存済み自動改ページの `rendered_page_break` で区切る `{ pageNumber, from, to }` を返す。表・リスト内も文書順に数え、連続／末尾の手動改ページによる空白ページを含む。`from` / `to` は境界ノードを除くProseMirror位置で、同じ段落の途中で区切られる場合もある。存在しないページは `undefined`、1以上の安全な整数でない番号は例外。保存済み境界を編集後に再計算せず、記録のないWordの自動改ページや印刷ページ数を推測しない。

ページ移動は文書編集コマンドではない。通常UIは `initialPageNumber` / `ref.goToPage(number)`、サムネイルはcontrolledな `pageNumber` を使い、保存JSONや履歴を変更しない。refの `importNative` / `importDocx` は第2引数 `{ pageNumber }` を適用前に検証し、失敗時に旧draftを保持する。画面なしの `importDocumentDocx` は文書を変換するだけで、表示ページは返されたモデルを使うUI側で指定する。

通常UIは1つの `EditorView` のまま保存済み境界に表示用の余白・背景を置き、編集時も読み取り専用でも用紙ごとに表示する。元の段落・リストを分割せず、ページ間の空間をDCON・DOCX・Undo履歴に含めない。本文が用紙高を超えた区間は表示領域を伸ばし、新しい改ページやページ番号を自動追加しない。

表セル内の境界は隣接セルを含む分断を復元できず、用紙を分けず目印を残す。API・検索は表内の境界も数えるため、通常UIの用紙枚数とAPIのページ番号が一致する保証はない。ページ移動は対応する本文位置へ行い、Wordの印刷ページへの移動とは限らない。サムネイルは指定ページの用紙1枚分を切り取るので、伸びた通常表示の全体を表示するものでもない。
