# 線の端点と接続点

SlideとSpreadsheetなどで使う、端点・8接続点・座標変換の純粋な型と関数です。React・DOM・通信には依存しません。実際の文書編集、選択、吸着プレビュー、履歴、参照の保持は各モジュールが担当します。

```ts
import { getConnectorPortPoint, findNearestConnectorPort, getConnectorBounds } from "@likex/core/connectors";
import type { ConnectorEndpoint, ConnectorBox } from "@likex/core/connectors";

const box: ConnectorBox = { x: 100, y: 60, width: 200, height: 100, rotation: 90 };
const point = getConnectorPortPoint(box, "top"); // { x: 250, y: 110 }
const end: ConnectorEndpoint = { ...point, binding: { targetId: "diagram-node", port: "top" } };
const bounds = getConnectorBounds({ x: 20, y: 110 }, end);
const snap = findNearestConnectorPort({ x: 247, y: 110 }, [{ id: "diagram-node", box }], 12);
// snap: { point: { x: 250, y: 110 }, binding: { targetId: "diagram-node", port: "top" }, distance: 3 }
```

## 座標と型

`ConnectorPoint` は `{ x, y }`、`ConnectorEndpoint` は `{ x, y, binding? }`、`ConnectorBinding` は `{ targetId, port }` です。座標は表示倍率を適用する前の文書座標です。文書の原点やシートの行・列アンカーとの変換は利用モジュールが決めます。

`ConnectorArrowhead` と `CONNECTOR_ARROWHEADS` は `none / triangle / openArrow / diamond / oval / stealth` を定義します。`isConnectorArrowhead` で検証でき、両端の装飾の保存と描画は各モジュールが担当します。DrawingMLの `arrow` は `openArrow` に対応し、それ以外は同名です。

`ConnectorBox` は `{ x, y, width, height, rotation?, flipX?, flipY? }` です。`x/y` は変形前の左上、`rotation` は中心を基準に画面上で時計回りの度数です。左右・上下反転をローカル座標へ適用してから回転します。幅・高さは0以上で、水平線や垂直線に必要な0幅・0高さを許可します。

`ConnectorPort` と公開配列 `CONNECTOR_PORTS` は次の順序を固定しています。`isConnectorPort(value)` で未知の値を検証できます。

| port | 変形前の位置 |
| --- | --- |
| `top` | 上辺の中央 |
| `topRight` | 右上隅 |
| `right` | 右辺の中央 |
| `bottomRight` | 右下隅 |
| `bottom` | 下辺の中央 |
| `bottomLeft` | 左下隅 |
| `left` | 左辺の中央 |
| `topLeft` | 左上隅 |

省略時の接続点は外接矩形上の位置です。任意の `ConnectorOutline` で図形の輪郭へ合わせられます。

- `{ type: "ellipse" }`: 上下左右と正規化座標の45°方向にある楕円の輪郭上の点。
- `{ type: "polygon", points: [{ x, y }, ...] }`: 0〜1で正規化した単純多角形。中心から各方向へ進んだ最初の辺との交点。3点以上、非ゼロ面積、外接矩形の中心を内部か辺上に含む形状を指定します。
- `{ type: "roundedRect", radiusX, radiusY }`: 各軸0〜0.5で正規化した角丸半径。角の接続点はその楕円弧の45°位置になります。

輪郭の計算後に幅高さ・反転・回転を適用します。多角形の中心が辺上の場合、外向きの接続点は中心の境界位置、内向きは次の辺、辺に沿う方向は正方向の頂点まで進みます。0サイズや細長い図形も扱えます。

名前は回転・反転前のローカル位置を表すため、回転後も同じ接続先を追従できます。Officeの既定図形の接続点番号は図形により異なるため、この配列の添字を既定図形の番号として直接使いません。独自の8接続点を同じ順序で保存する場合に限り、添字と接続点番号を一致させられます。

## 計算関数

| 関数 | 戻り値・挙動 |
| --- | --- |
| `getConnectorPortPoint(box, port, outline?)` | 回転と反転を適用した文書座標 `{ x, y }` |
| `getConnectorPortPoints(box, outline?)` | `CONNECTOR_PORTS` 順の `{ port, point }[]` |
| `connectorLocalToWorld(point, box)` | 変形前の左上を原点とするローカル座標から文書座標へ変換 |
| `connectorWorldToLocal(point, box)` | 上記の逆変換。外接矩形の外の点も変換可能 |
| `getConnectorBounds(start, end)` | 2端点の `{ x, y, width, height }`。端点の向きは入れ替えず、余白は追加しない |
| `findNearestConnectorPort(point, targets, maxDistance)` | 最短の `{ point, binding, distance }`。対象がなければ `undefined` |

`targets` は `{ id, box, outline? }[]`、しきい値は文書座標の距離です。表示上12px以内で吸着させる場合、利用UIで `12 / zoom` のように表示倍率を除いて渡します。距離がしきい値と等しい点も対象にし、同距離なら対象配列順、次に `CONNECTOR_PORTS` 順で決めます。非表示・接続不可・自分自身などの対象除外も利用側で行います。

関数は入力を変更しません。非有限数・負の幅高さ・不正な回転や反転・未知のport・負のしきい値・空の対象IDは `TypeError`、計算結果が有限数に収まらない場合は `RangeError` になります。0サイズの矩形は受け入れ、重なる接続点も省略しません。

接続先の移動・サイズ変更・回転時は、保存済み `binding` を使って `getConnectorPortPoint` を再計算します。接続先の削除、複製時のID置換、切断、循環接続、保存形式の検証はドメイン固有の処理なので、各モジュールの公開モデルAPIで扱います。

## Office用の8接続点

`@likex/core/ooxml` の `createOfficeConnectorGeometry(shapeTag, outline?, options?)` は、輪郭の標準DrawingMLパスと8接続点を持つ `a:custGeom` を返します。座標guideが実際の図形の幅・高さへ比例するので、パスの座標単位を接続点の実座標と混同しません。`shapeTag` は48文字以内の英数字識別子（先頭英字、以降は `_` も可）です。

`options: OfficeConnectorGeometryOptions` の `cornerRadiusRatio` は、角丸半径を短辺に対する比率（0〜0.5の有限数）として保持するための任意指定です。0も保存し、10万分の1に丸めて書き出します。対応する丸みの `outline` は呼び出し元で渡してください。この設定単体では輪郭を変更しません。`readOfficeConnectorCornerRadiusRatio(custGeom)` は認識済み8点図形の定数guideから比率を読み、未指定・重複・範囲外・非定数の式には `undefined` を返します。各モジュールで図形tagが角丸長方形であることも確認します。

`readOfficeConnectorShapeTag(custGeom)` は標準 `gdLst` のバージョン識別guideと8点の存在を確認し、元のtagを返します。各モジュールでtagを自分の対応図形と照合します。外部画像参照やスクリプトの実行、任意のguide数式の評価はしません。

`getOfficePresetConnectorPort(preset, index)` は、変更されていない既定のrect/roundRect/diamond/ellipse/triangle、フロー図のprocess/decision/terminator/predefinedProcess/preparation/delay/magneticDisk/magneticDrum、円柱（can）と矢印の左右端の接続点番号を変換します。未対応の番号は `undefined` です。丸みだけを調整したroundRectの上下左右の接続点は同じ番号を使えます。高さの縁だけを調整した円柱（`can`）も、外側の接続点の番号は同じです。それ以外の調整値つきの図形や任意のcustom geometryには使わず、利用側で端点を維持して未対応の接続を通知します。番号順は[Apache POIのDrawingML図形定義](https://raw.githubusercontent.com/apache/poi/trunk/poi/src/main/resources/org/apache/poi/sl/draw/geom/presetShapeDefinitions.xml)に沿います。

モデル層で使う場合は純粋な専用入口 `@likex/core/connectors` を読み込みます。この入口はReact・DOM・ブラウザーイベント・Office処理へ依存しません。通常の `@likex/core` からも同じ型・関数を公開します。コピー導入では `core/connectors.ts` を参照します。

## 折れ線の経路

`ConnectorRouting` は `straight | elbow` です。`getConnectorRoute(start, end, options?)` は `{ points, bounds }` を返します。省略時は従来の直線です。`points` は始点から終点の順、`bounds` は途中の折れ点を含む外接矩形です。

```ts
const route = getConnectorRoute(start, end, {
  routing: "elbow",
  startTarget: { id: "source", box: sourceBox },
  endTarget: { id: "destination", box: destinationBox },
  clearance: 16,
});
```

端点の座標は、呼び出し側で接続先の現在の位置から解決して渡します。対象IDが `binding.targetId` と一致する対象だけを経路計算に使います。折れ線は水平・垂直の線分で構成し、接続点の向きと図形の回転・反転から出口方向を決めます。向かい合う接続点は中央で折り、近接する図形では余白を縮めます。再計算は同じ入力から同じ結果を返し、保存モデルを変更しません。

接続した図形の外接矩形を可能な範囲で避けます。接続していない第三の図形を避ける経路探索は対象外です。重なっている図形では、その重なりを通過する区間が残る場合があります。0サイズ・同じ端点・同じ図形への接続でも有限の経路を返します。`clearance` は0以上の有限数です。

### 折れ位置の固定

`bends` を渡すと、経路を自動で選ばずに指定した位置で曲がります。Officeで調整した折れ線を同じ形で表示するための指定です。

```ts
const route = getConnectorRoute(start, end, {
  routing: "elbow",
  bends: { axis: "horizontal", positions: [{ ratio: 0.25 }] },
});
```

`axis` は始点から出る向き（`horizontal` / `vertical`）です。`positions` は途中の区間の位置を描画順に並べたもので、0〜3件です。最初の区間は `axis` の方向、次の区間はもう一方の方向の位置を表し、交互に続きます。0件なら角は1つです。`ratio` は始点（0）から終点（1）までの割合なので、端点が動くと区間も追従します。端点の外側を通る区間は `ratio` を0か1にし、`offset`（文書座標の距離）を加えて表します。

線の最初か最後の区間が接続先の図形を横切る位置になった場合は、自動の経路へ切り替えます。固定した位置を使った経路だけが、返り値に `bends` を持ちます。元の指定は変更しないので、図形を戻せば固定した位置に戻ります。`normalizeConnectorBends(value)` は未検証の値を検査し、変更できない複製を返します。不正な値は `TypeError` です。

### Officeの折れ線との変換

`@likex/core/ooxml` の `readOfficeBentConnector(prstGeom, start, end, rotation?)` は、`bentConnector2`〜`bentConnector5` と調整値 `adj1`〜`adj3` を `bends` へ変換します。`start` / `end` は反転と回転を適用した後の端点、`rotation` は図形の回転（度）です。90度単位でない回転や、定数でない調整値は `undefined` を返します。`createOfficeBentConnector(start, end, bends)` は逆に、標準の `bentConnector2`〜`bentConnector5` の形状 `geometry` と、配置の `box` / `rotation` / `flipX` / `flipY` を返します。

`applyOfficeColorTransforms("#RRGGBB", children)` は、Officeの色に付く `shade` / `tint` / `lumMod` / `lumOff` などの調整を適用し、`{ color, unsupported }` を返します。透明度（`alpha`）は色に含めず、`unsupported` にも数えません。

### 自動経路のOffice出力

Office出力用の `createOfficeElbowConnectorGeometry(points, bounds)` は、最大64点の開いた標準DrawingMLパスを返します。各モジュールが線書式、矢印、変形、接続先参照を組み合わせます。`readOfficeElbowConnectorEndpoints(custGeom)` は、対応識別guideと数値パスを検証した場合だけ、0〜1の正規化座標で `{ start, end }` を返します。任意の数式やcustom geometryは評価しません。折れ位置を読めない場合や、自動の経路へ切り替えた場合の通知は各モジュールが行います。
