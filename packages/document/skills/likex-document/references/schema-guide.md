# DCONの構造

標準拡張子は `.dcon`、UTF-8のJSON。`DocumentModel` が保存構造で、`format: "likex.document"` と `version: 1` が必須。専用のparse／serialize APIを使う。

```json
{
  "format": "likex.document",
  "version": 1,
  "id": "document-1",
  "title": "企画書",
  "page": {
    "width": 210,
    "height": 297,
    "margins": { "top": 20, "right": 20, "bottom": 20, "left": 20 }
  },
  "content": {
    "type": "doc",
    "content": [
      { "type": "heading", "attrs": { "id": "heading-1", "level": 1, "align": "left" }, "content": [{ "type": "text", "text": "企画書" }] },
      { "type": "paragraph", "attrs": { "id": "body-1", "align": "left" }, "content": [{ "type": "text", "text": "本文" }] }
    ]
  }
}
```

本文の順序は `content` 配列で保持する。段落・見出し・リスト・表・画像・図形・改ページを含み、ブロックのIDは `attrs.id` にある。新規ブロックにIDを省略した場合は正規化で割り当てられる。既存のIDと文書構造は編集コマンドで維持する。

上の見出しは `from: 0`、文字範囲は `contentFrom: 1` から `contentTo: 4`。段落は `from: 5`、本文範囲は `6` から `8`。この位置は例だけに対応するため、実ファイルではinspectし直す。

用紙・余白はmm、文字の `text_style.attrs.fontSize` はpt、画像の幅・高さはpx。文字書式は `marks`、段落の揃えは `attrs.align`。画像はPNG／JPEGの埋め込みdata URLで、外部URLを自動取得しない。

表の列幅 `table_cell.attrs.colwidth` とセル余白はpx。表の `attrs.width` とセルの `attrs.preferredWidth` は `{ unit: "px" | "percent", value }` またはnullで、pxは0.01〜5000、percentは0.01〜500。表の `layout` は `fixed` / `auto` / null、`cellMargins` は `{ top?, right?, bottom?, left? }` またはnull。セルの `margins` が指定された辺だけを上書きする。余白の各辺は0〜5000px。

セルの `noWrap` / `fitText` はbooleanまたはnull。`noWrap` はautoレイアウトの幅決定にのみ使い、空の隣セルへの文字の溢れを意味しない。`fitText` はDOCXの文字間隔伸縮設定を保持するが、ブラウザー表示の自動伸縮は未対応。表の新属性は未指定なら従来表示を維持するversion 1への追加で、新属性非対応の旧版へ渡す場合はライブラリ更新が必要。詳細は [DOCX入出力](../../../src/docs/docx.md) を確認する。

読み取りAPI `collectDocumentImages` の `imageId` は画像バイト列のSHA-256で、ブロックの `attrs.id` とは別物。DCONにハッシュや画像カタログを追加せず、画像本体と全配置を読み取り結果として返す。重複をまとめても保存モデルのサイズ上限は変更しない。[画像収集の参照](image-analysis.md)を確認する。

全ノード・書式・属性は [DCON JSON Schema](dcon.schema.json) を参照する。JSON Schemaは位置の有効性・文書スキーマの親子関係・画像の実体を保証しないため、最後にCLIの `validate` か `parseDocument` で確認する。選択・履歴・未保存状態・UI設定はファイルに保存しない。

図形は `{ "type": "shape", "attrs": { "preset": "bentArrow", "text": "承認", "width": 240, "height": 140 } }`。`content` を持たず、安定IDを `attrs.id` に保持する。`fill` / `stroke` はRGBまたはnull、`strokeWidth` はpx、`rotation` は度、`flipH` / `flipV` はboolean、`color` は文字色、`fontSize` はpt。未指定属性は既定値を補う。既存version 1への追加ノードで、図形非対応の旧版へ渡す場合は利用側の更新が必要。

画像・図形・描画キャンバスの `attrs.position` は任意で、`{ "horizontal": { "from": "page" | "margin", "offset": 15 }, "vertical": { "from": "page" | "margin" | "paragraph", "offset": 5 } }`（オフセットはmm、-1200〜1200）。指定したブロックは本文の流れから外れ、ページ上の位置に表示される。本文の高さを取らず、文字は回り込まない。本文直下のブロックだけに使い、表・箇条書きの中とキャンバス内の図形には指定しない。本文中のブロックには `position` を書かない（nullも保存しない）ので、位置を使わない文書の保存結果は従来と変わらない。version 1への追加属性で、`position` を持つファイルを非対応の旧版へ渡す場合はライブラリ更新が必要。


描画キャンバスは `{ "type": "drawing_canvas", "attrs": { "id": "canvas-1", "width": 600, "height": 360, "shapes": [], "connectors": [] } }`。本文中のatomブロックで `content` は持たない。`shapes` は通常図形の属性にキャンバス内の `id` / `x` / `y` を加えた配列。`connectors` は `id`、`start` / `end` の `{x,y,binding?}`、`routing`、線色・幅・矢印を保存する。曲がる位置を固定した線だけが任意の `bends: { axis, positions: [{ ratio, offset? }] }` を持つ（最大3件、elbow専用）。`binding` は同じキャンバス内の図形IDと接続点を参照する。`position` を持つキャンバスは白い下地と枠を描かず、図形と線だけをページに重ねる。折れ線の頂点自体は保存せず、現在の図形の位置から共通ルーターで再計算する。既存のインライン `shape` は従来通り使える。version 1への追加であり、キャンバス非対応の旧版には利用側の更新が必要。

## 保存済みの自動改ページ位置

DOCXの `w:lastRenderedPageBreak` は `{ "type": "rendered_page_break" }` として保持する。段落内のatomノードで `attrs`・子の `content`・ブロックIDを持たない。文字書式の `marks` は許可するが、DOCXの改ページ記録には書式を出力しない。次は同じ段落内に保存された境界の例。

```json
{
  "type": "paragraph",
  "attrs": { "id": "body-1" },
  "content": [
    { "type": "text", "text": "前のページ" },
    { "type": "rendered_page_break" },
    { "type": "text", "text": "次のページ" }
  ]
}
```

ページ取得・検索・移動・サムネイルはこのノードも境界として数える。モデルの段落やリストは分割せず、`getDocumentText` は追加の文字・改行を生成しない。DOCX出力は `w:lastRenderedPageBreak` に戻し、手動 `page_break` へ変換しない。保存時点の位置を保持するだけで、編集後の自動改ページは再計算せず、記録のない境界も補完しない。

通常UIは保存された境界で用紙を分け、本文が用紙高を超えた区間は縦に伸ばす。ページ間の余白・背景は表示専用で、保存JSONやUndo履歴へ追加しない。表セル内の境界では用紙を分けず目印を残すため、画面の用紙枚数と、表内も数えるAPIのページ番号は一致しない場合がある。

このノードもversion 1の追加拡張で、従来DCONの形式名・バージョンは変更しない。新ノードを含まない既存文書は従来どおり読み込めるが、新ノード入りDCONは非対応の旧ライブラリでは読めない。受け渡し先を対応版へ更新する。

DOCXの手動 `w:br`、段落スタイルの継承・既定値を含む `pageBreakBefore`、次セクションの開始種別から作る `page_break` と、自動改ページ記録は別物として扱う。同じ位置の境界を二重に検知せず、連続した手動改ページは保持する。`oddPage` / `evenPage` は1境界に近似、`nextColumn` は省略し警告する。用紙・余白は最後のセクションに統一する。変換警告を確認し、Wordの `keepNext` / `widowControl` 等のレイアウト再計算や完全なページ一致を約束しない。詳細は [DOCX入出力](../../../src/docs/docx.md#改ページの読み込みとページ番号) を確認する。
