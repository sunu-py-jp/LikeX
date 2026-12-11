# @likex/core

LikeXコンポーネントの保存・編集許可・通知・機能設定に使う共通の型と小さなヘルパーです。React、Provider、継承用の抽象クラスには依存しません。文字列検索はMITライセンスのRE2JSを利用し、通常の入口と専用の `/text-search` の両方から使えます。

`@likex/core/connectors` はReact・DOM・ホスト連携を含まない純粋な幾何専用の公開入口です。同じAPIを通常の `@likex/core` からも使えます。

`readOfficeRelationships(archive, part, { onMissingTarget? })` は、通常の入口と `@likex/core/ooxml` から使えます。既定では参照先の欠損をエラーにします。任意の補助データを回復して読む場合は `onMissingTarget(relationship)` で欠損を通知し、その参照だけを省略できます。必須の参照はコールバックからthrowして停止できます。パス・重複ID・XMLの検証は常に実行し、外部参照の取得は行いません。SpreadsheetのXLSX取り込みはこのオプションを使い、欠損した補助データを警告付きで省略します。LikeSlide・LikeDocumentの既定動作は変わりません。

`createOfficePackageFromParts(parts, { signal?, limits? })` は、メモリ上のパーツ（パスとバイト列の組）から `openOfficePackageReader` と同じ契約の読み取り元を作ります。パスの検証・重複の拒否・件数とサイズの上限はZIPと同じ規則です。ZIPを経由せずに組み立てたパッケージを各モジュールの取り込み処理へ渡す用途で、Office 97–2003形式の取り込みが使います。`detectOfficeContainer(input, signal?)` / `detectOfficeContainerBytes(bytes)` は先頭の署名から `"zip"`（OOXML）・`"cfb"`（97–2003形式の複合ファイル）・`"unknown"` を返します。`File` / `Blob` は先頭8バイトだけを読み、ファイル名や拡張子は判定に使いません。

Office 97–2003形式（`.xls`・`.doc`・`.ppt`）に共通の読み取りも通常の入口から公開します。`openCompoundFile(input, signal?, limits?)` は複合ファイルを開き、`paths` / `has` / `size` / `read` でストリームを返します。開く時点でセクターの連鎖をすべて解決し、循環・共有・範囲外・宣言サイズの不足を拒否します。既定の上限は入力32 MiB・エントリ16,384件です。`ByteReader` は境界チェック付きのリトルエンディアン読み取り、`decodeCodePage(bytes, codePage)` は旧文字コードの変換、`readCompoundFileTitle(file)` は文書タイトルの取得、`officeArtRecords` / `officeArtRecordAt` / `readOfficeArtDrawing` / `readOfficeArtImages` などは図形・画像レコードの読み取りです。`convertDibToPng(dib, limits?)` は、Office 97が貼り付け画像に使うビットマップ（ファイルヘッダーなしのDIB）を8ビットRGBのPNGへ変換します。非圧縮の1・4・8・16・24・32ビットに対応し、読めないデータ・ランレングス圧縮・上限超過（既定は一辺16,384px、2,500万画素）では `undefined` を返します。いずれも読み取り専用で、内容を実行・取得しません。

`openOfficePackageReader(input, signal?, limits?)` は通常の入口と `@likex/core/ooxml` から使える逐次展開用のZIP読み取りAPIです。`limits` は `inputBytes` / `entries` / `entryBytes` / `totalBytes` の部分指定で、未指定は従来の32 MiB入力・4,096項目・1項目16 MiB・合計64 MiBです。ZIPの構造と宣言サイズを先に検証し、展開後のデータは内部にキャッシュしません。`stream(path)` は最大64 KiBずつ返し、最後まで読むと実際のサイズとCRCを確認します。`read(path, maxBytes?)` は1項目を配列で返し、`maxBytes` でメタデータ用の低い上限も指定できます。取り込み成功を確定する前に **`await archive.validate()` を必ず呼び**、未読・途中で読むのをやめた項目もCRCを確認してください。キャンセルは入力取得・展開・検証に共通で適用します。既存の `openOfficePackage` / `openOfficePackageMetadata` の契約・上限は変更しません。

`parseXmlStream(chunks, { signal?, limits?, onElement? })` はバイト列を順次解析してXMLツリーを返します。`onElement(node, parent)` が `false` を返すと、閉じた要素をツリーに保持しません。省略する要素も構文・深さ・入力ノード数などの検証を通ります。入力全体の上限と保持するノード数の上限を分け、大量の空セルなどを完全なツリーにする前に省略できます。宣言・実際のサイズやCRCはZIP側、XMLの妥当性はこのAPIで検証します。

XMLの通常解析と逐次解析は、DTD・外部エンティティを受け付けません。本文・属性の文字参照は前から1回ずつ検証し、不正な参照を検出した時点で停止します。大量の未完了の `&` が含まれる入力も、残りの文字列を繰り返し検索しません。従来のXML文字参照と読み込み上限は維持します。

`ConnectorEndpoint` / `ConnectorBinding` と `getConnectorPortPoint` / `findNearestConnectorPort` は、線の2端点と図形の8接続点を扱います。未ズームの文書座標、中心回転、左右・上下反転、最短吸着、2点の外接矩形と座標変換を共通化します。[線の端点と接続点](https://github.com/sunu-py-jp/LikeX/blob/main/packages/core/docs/connectors.md)を参照してください。

`@likex/core/office-shapes`（通常の入口からも利用可能）の `OFFICE_SHAPE_PRESETS` / `getOfficeShapeGeometry` / `getOfficeShapeOutline` は、カギ矢印・Uターン矢印・円柱など42種類のOffice標準図形のパス・文字領域・接続輪郭を提供します。[Office標準図形](https://github.com/sunu-py-jp/LikeX/blob/main/packages/core/docs/office-shapes.md)を参照してください。定義データのApache-2.0表記は[NOTICE](NOTICE)に保持しています。

`createPrimaryColorPalette(color, "light" | "dark")` は `#RGB` / `#RRGGBB` のUI色から `{ primary, onPrimary, primaryHover, accent, selection }` を返します。未指定・不正な色は `undefined` です。SpreadsheetとLikeSlideでは `primaryColor` Propsに指定すると内部で適用され、文書の配色は変更しません。

`RibbonDisplayMode` はSpreadsheet・LikeSlide・LikeDocument共通の表示契約（`expanded` / `tabs` / `autoHide` / `hidden`）です。`isRibbonDisplayMode(value)` は値を検証し、`normalizeRibbonDisplayMode(value)` は未指定・不正値を `expanded` に揃えます。文書データやOfficeファイルへ保存せず、表示中の状態は各UIのpropsとHandleで管理します。

`ExternalSearchOptions<TTarget>` / `ExternalSearchResult<TTarget>` はSpreadsheet・LikeSlide・LikeDocument・PDFの外部検索結果の共通契約です。結果は安定した `id` と資料固有の `target`、任意の `title` / `snippet` / `locationLabel` を持ち、渡された順番で表示します。検索・ランキング・結果の更新は利用側が担当します。`initialSearchOpen` / `initialSearchMode` と `openExternalSearch(resultId?)` で表示でき、`openSearch(query)` は通常検索へ切り替えます。表示を閉じても結果は保持し、編集・保存データには含めません。

`serializeStableJson(value, { maxLength?, compareKeys?, space? })` は、オブジェクトのキーを全階層でUTF-16昇順に揃え、配列順を保ってJSON文字列を返します。`@likex/core/json` からも読み込めます。`space` は0〜10の整数で、既定の0はコンパクト、2は2スペースのインデントです。書式上の改行はLF、BOM・末尾改行は追加せず、文字列の内容も変えません。`compareKeys(left, right, path)` でドメイン固有のキー順を指定でき、0または非有限の戻り値はUTF-16順になります。`path` は対象オブジェクトまでのキー・配列添字です。`maxLength` は正の整数のUTF-16文字数（インデントを含む）で、上限超過は全体文字列の生成前に `RangeError` になります。循環参照、非有限数、BigInt、関数、Symbolの値・キー、Date等の通常のJSONでない値は拒否します。`undefined` はオブジェクト内なら省略し、配列内なら `null`、ルートならエラーです。LikeXの保存用ルールであり、RFC 8785への完全準拠は表明していません。

```ts
import { notifyHost, resolveFeatureFlags } from "@likex/core";
import type { SaveHandler, EditRequestHandler, EventHandler } from "@likex/core";

type Document = { id: string; content: string };
const onSave: SaveHandler<Document> = async document => {
  // 利用側で認証・検証・永続化し、失敗時はthrowする。
  console.log(document.id);
};
const onEditRequest: EditRequestHandler<{ action: string }, Document> =
  async (_request, { signal }) => !signal.aborted;
const onEvent: EventHandler<{ type: "saved" }> = event => console.log(event.type);
notifyHost(onEvent, { type: "saved" });
const features = resolveFeatureFlags({ download: true, edit: true }, { edit: false });
```

`notifyHost` は観測用通知の例外・Promise rejectionを隔離します。保存や許可判定をこの関数で呼ばないでください。それらは呼び出し側が結果を待って処理します。

`OperationContext` は `requestId` と `signal`、`EditMode` は `view / requesting / edit` です。`EditPermission<Baseline>` は `boolean | { allowed: true; data?: Baseline }`。第2型引数でデータのキーを変更でき、Explorerは `entries`、Spreadsheetは `workbook` を使います。`SaveHandler<Payload, Result>` と `RefreshHandler<Result>` は同期・非同期の両方を許容します。

`createUnsavedChangesGuard()` は登録されたWindowの `beforeunload` をdirty時だけ有効にします。ネイティブ確認文言はブラウザが決めます。SPA内の遷移確認・サーバーロック・認証・永続化自体は扱いません。

`createModelEditorController(adapter, initialModel, options)` はJSON編集コンポーネント向けの履歴・未保存状態・編集許可・保存を共有します。`requestEdit()` / `cancelEditRequest()` / `endEdit()` / `getEditState()` で `view / requesting / edit` を制御できます。`endEdit()` は未保存変更や実行中の処理がある場合に `false` を返し、変更を消しません。`discard()` は保存済みの状態へ戻し履歴を消します。履歴は最大100回分です。adapterが任意の `getHistoryWeight(model)` でモデルのおおよそのバイト数を返す場合は、現在のモデルと履歴の合計が `MODEL_EDITOR_HISTORY_LIMITS.weight`（64 MiB）を超える編集で古い履歴から削除し、直近5回分は保持します。`save()` は `onBeforeSave(model, context)` と `onSave(model, context)` に同じ `OperationContext` を渡します。キャンセルや編集可否の変更後に返った結果は反映しません。

同コントローラーの `refresh({ discardChanges?: boolean })` は `onRefresh(context)` から文書を取得し、検証できた場合だけ現在の文書と保存済みの基準を置き換えて履歴を消します。閲覧専用でも使えます。未保存変更がある場合は既定で拒否し、明示的な `discardChanges: true` が必要です。読み込み失敗時は変更も履歴も保持します。`onEvent` は `save` / `refresh` の `start / success / cancelled / error` と、`change` の `refresh` 発生元を通知します。`save` / `refresh` / `editing` がアダプターの機能一覧に登録されている場合は、それぞれの機能フラグも確認します。画面に入力途中の文字が残っている場合の保護やページ離脱確認はUI層で接続します。

`ContextMenuProvider<Context, Change, Icon>` と `ContextMenuItem` は、条件付きの右クリックメニューを定義します。項目の `onSelect(context, { signal, requestId })` は `{ change, description? }` を返し、実際の書き込みはコンポーネントに委譲します。`undefined` を返すとローカル変更なしで終了します。CoreはReactやファイル・セル固有の型に依存しません。

親の入力ダイアログをキャンセルした場合は `throw new DOMException("キャンセル", "AbortError")` で中止を通知できます。通常のエラー・成功と区別して `cancelled` イベントが発火します。

`createContextMenuExecutor()` は準備・確認・反映を管理します。`block` は準備中の変更を禁止、`confirm` は変更を許可して結果反映前に確認、`reject-if-changed` は開始後にデータが変わっていれば中止します。表示と変更ガード、計画の隔離、対象検証、反映処理は各UIが接続します。非同期の編集許可を待った場合も、コミット直前に `apply` の `guard.isCurrent()` を確認します。キャンセル後の応答は破棄します。

`createZipArchive(entries, { signal?, type? })` は汎用の無圧縮ZIPを `Promise<Blob>` で返します。`entries` は通常・非同期のIterableで、ファイルは `{ path, content: Blob | (() => MaybePromise<Blob>), updatedAt? }`、フォルダは `{ path, directory: true, updatedAt? }` です。MIMEの既定値は `application/zip` で、ZIPをコンテナーにする形式では `type` を変更できます。

```ts
import { createZipArchive } from "@likex/core";
const zip = await createZipArchive([
  { path: "reports", directory: true },
  { path: "reports/summary.txt", content: new Blob(["Summary"]) },
]);
```

全パスを検証してから本体を順番に読み、1件でも失敗した場合は全体を中止します。絶対パス・`..`・バックスラッシュ・NUL・不正Unicode・重複・ファイルと親フォルダの衝突を拒否します。ZIP64や圧縮には未対応で、全体は4 GiB未満、65,534項目まで、各パスはUTF-8で65,535バイトまでです。未指定・無効な日時は1980年1月1日、範囲外の将来日時は2107年末に丸めます。端末メモリ内で生成し、ダウンロード開始やストレージ通信は行いません。`signal` による中止は処理境界で確認するため、中止できない外部読込の完了は待ちます。

各UIは通常のnpm依存として `@likex/core` を利用します。tarballで導入する際はcoreとUIの両tarballをnpmに渡してください。コピー導入では `core/src/` とUIの `src/` の全体を隣接フォルダへ置き、UI側の `core.ts` を `export * from "../core";` へ変更し、Coreの実行時依存 `re2js@2.8.6` をインストールします。すべてのUIで変更するCoreの参照はこの1か所だけです。各UIの `browser.ts`・`json.ts`・`ooxml.ts`・`model/core-*.ts`（存在するもの）は内部で `core.ts` を参照します。別のフォルダ配置では `core.ts` の相対パスを配置先に合わせます。自動生成や特殊な解決設定はありません。core単体も `src/` のコピーで利用できます。

[MITライセンス](LICENSE)です。コピーする場合は`src/LICENSE`と`src/THIRD_PARTY_NOTICES.md`も保持してください。npm公開は未実施で、`private: true`は誤公開防止のため維持しています。

## ブラウザー用のメニュー

`openContextMenu` と `ContextMenuAction` / `ContextMenuSurfaceOptions` 型は、通常の `@likex/core` と `@likex/core/browser` の両方から使えます。両入口は同じメニュー実装を共有します。Reactには依存せず、import時にDOMへアクセスしません。メニューを表示するときはDOMが必要で、純粋モデルからは呼び出しません。各UIの `browser.ts` は `core.ts` を参照するため、コピー時の変更は不要です。

## 文字列検索

`TextSearchMatcher.find(text, maxMatches = 10000)` は `{ from, to }[]` を返します。位置は元文字列のUTF-16・0始まり・終端を含まない範囲です。件数超過は切り捨てず例外にします。大量の一致を順番に処理する場合は `matches(text)` の遅延イテレーターを使えます。各イテレーターは独立し、一致配列を先に生成しません。範囲の型 `TextSearchMatch` も両入口から公開します。


複数の通常文字列には `createKeywordSearchMatcher({ keywords, operator?: "and" | "or", matchCase?: boolean })` を使います。型は `KeywordSearchQuery` / `KeywordSearchMatcher` / `KeywordTextMatch` で、通常の入口と `/text-search` の両方から公開します。既定はAND・大文字小文字を区別しない部分一致です。正規表現やスペース区切りの解析はせず、キーワードの空白もそのまま検索します。`test(string | string[])` は配列を同じ検索単位として判定しますが、文字列の境界をまたいで1語を一致させません。

`find(text)` はAND/ORの成立とは独立して、その文字列にある各キーワードの位置 `{ keyword, from, to }[]` を返します。位置は元文字列のUTF-16・0始まり・終端を含まない範囲です。同一語の重複は除去し、同じ語の出現は非重複で数え、異なる語の範囲は重なりを許します。返り値は凍結した独立データです。キーワードは最大64個・各1〜4,096文字・合計16,384文字、空配列は一致なし、空文字のキーワードはエラーです。1文字列で位置が10,000件を超えると例外にします。

`@likex/core` と `@likex/core/text-search` の両方から、`createTextSearchMatcher` と `TextSearchMatcher` / `TextSearchQuery` 型を利用できます。`createTextSearchMatcher({ text, matchCase?, wholeText?, useRegex? })` は、部分一致・全体一致・大文字小文字の区別・正規表現を共通化します。返り値の `test(text)` と `replace(text, replacement, maxOutputLength?)` は繰り返し呼べ、置換後の文字列は `$1` 等もリテラルとして扱います。空の検索語は一致せず、置換も行いません。置換結果は既定で16,777,216 UTF-16文字までです。第3引数に0以上の安全な整数を指定すると、セル等の用途に合わせて上限を変更できます。大量の一致で置換後の文字列が膨らむ場合も、上限を超える部分を生成する前に `RangeError` にします。既存の呼び出しはそのまま利用でき、従来この上限を超える結果を扱っていた場合のみ明示的な上限指定が必要です。

通常文字列は100,000文字、正規表現は4,096文字までです。コンパイル前に繰り返しの展開コストを20,000命令相当までに制限し、短い式でも巨大なグループの繰り返しはエラーにします。独立した繰り返しや選択肢のコストは足し合わせ、入れ子やグループに付く回数だけを掛け合わせます。コンパイル後も命令数を検証します。正規表現は [RE2JS](https://github.com/le0pard/re2js) のRE2形式で、グループ・選択・量指定・文字クラス・アンカー・Unicode文字クラスに対応し、先読み・後読み・後方参照には対応しません。不正な構文・未対応構文・過大なパターンは例外になり、UI側でエラーとして表示します。バックトラッキングにより指数時間を要するJavaScriptの正規表現を、未検証の検索語から直接実行しません。標準の検索条件は表示状態で、OfficeやLikeXの保存ファイルには書き込みません。

ソースコピー導入ではcoreの依存 `re2js@2.8.6` をインストールします。Explorer・Spreadsheetのテキスト検索はそれぞれの `core.ts` を経由するため、上記の導入手順に加えて `model/core-text-search.ts` を変更する必要はありません。


## コンポーネント幅によるレイアウト

`ResponsiveLayout` は `"auto" | "desktop" | "mobile"`、解決後の `ResolvedResponsiveLayout` は `"desktop" | "mobile"` です。Explorer・Spreadsheet・LikeSlide・LikeDocumentの公開prop `layout` で共通利用します。`resolveResponsiveLayout(layout, width)` は純粋関数で、`auto` または未指定では正の幅が720 CSS px未満ならmobile、それ以外はdesktopを返します。明示モードは幅より優先し、未計測/非有限/0以下の幅はdesktopです。境界値は `MOBILE_LAYOUT_BREAKPOINT` で公開します。保存モデルや履歴へ書き込みません。

UI向けの `observeResponsiveLayout(element, layout, listener)` は初回とモード切り替え時にlistenerを呼び、監視解除関数を返します。`element.clientWidth` と `ResizeObserver` を使い、ウィンドウ内の狭い埋め込み領域にも追従します。ResizeObserver非対応時はwindowのresize通知へフォールバックします。明示モードでは監視を作りません。React依存やimport時のDOM参照はなく、通常入口と `@likex/core/browser` から利用できます。純粋モデルからDOM監視を呼び出さないでください。
