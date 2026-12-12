# 公開APIリファレンス

[ドキュメント一覧](./README.md)

ExplorerとExplorerPopupに共通するpropsと公開型の契約です。具体例は各機能のガイドを参照してください。

選択専用の `ExplorerPicker`・`ExplorerPickerDialog` は、表示・取得propsを共有し、`kind`・`multiple`・`onConfirm`・`onCancel` を追加します。`initialSelectedIds` と `onSelectionChange` は通常のExplorerでも利用でき、Pickerでは仮想ルートを含む専用の選択契約を使います。`ExplorerPickerProps`・`ExplorerPickerDialogProps`・`ExplorerPickerHandle` と結果型、読み取り専用の契約は[選択画面のAPI](./picker.md)を参照してください。

`ExplorerPreviewError` は `error: unknown`、`message?: string`、`className?: string` を受け取り、案内文とエラー詳細のアイコンを表示します。公開型は `ExplorerPreviewErrorProps` です。Explorerの外でも利用できます。[エラー表示の使い方](./previews.md#読み込みエラーの詳細を表示する)を参照してください。

## 公開props一覧

<a id="explorer-props"></a>

以下は両コンポーネントに共通するpropsです。

| prop | 契約 |
| --- | --- |
| `initialEntries` | 初回マウント時の保存済み一覧。`readonly ExplorerEntry[]`。`onLoadFolder` 使用時は祖先を含む部分キャッシュでも利用できます。後からのprop変更で編集中の内容を上書きしません。別のワークスペースへ切り替える場合は `key` を変えて再マウントします。 |
| `ref` | 任意の `React.Ref<ExplorerHandle>`。[移動・選択](#external-navigation)、[表示中の一覧取得・編集](#mounted-commands)、[通知](./notifications.md)を操作できます。 |
| `onSave` | 保存時に `ExplorerSavePayload` を受け取る任意のコールバック。省略すると読み取り専用になります。`void` または保存後の `readonly ExplorerEntry[]` を返します。どちらもPromiseにできます。遅延取得時は `scope: { kind: "partial", loadedFolderIds }` 付きで、`entries` はキャッシュ範囲のみのため `changes` による差分保存が必要です。 |
| `onRefresh` | 任意の `() => readonly ExplorerEntry[] \| Promise<readonly ExplorerEntry[]>`。アドレスバー直前の更新ボタンから最新一覧を取得します。未指定ならボタンを隠します。初回の自動読込は行わず、読み取り専用でも利用できます。 |
| `onLoadFolder` | `ExplorerFolderLoadHandler`。`{ folderId, path }` と `{ signal }` を受け取り、フォルダ直下の完全な `readonly ExplorerEntry[]` またはPromiseを返します。初回表示・移動・ツリー展開で必要分を取得し、既読キャッシュを再利用します。[遅延読み込み](./folder-loading.md) |
| `folderLoading` | `ExplorerFolderLoadingOptions`。`initialLoadedFolderIds` は初期一覧に直下をすべて含めてあるフォルダIDの配列。省略時はルートも未取得です。指定は初回マウント時に読みます。`canRenameAndMoveUnloaded` は、[未取得のまま名前変更・移動できるフォルダ](./folder-loading.md#rename-move-unloaded)に `true` を返す任意の関数で、操作のたびに呼びます。 |
| `linkedFolders` | `ExplorerLinkedFoldersOptions`。`linked: true` のフォルダの中身を返す `load` と、中身の変更を親アプリが引き受ける任意の `operations`。中身は開いたときに取得し、下書きと保存データには入れません。`onLoadFolder` とは独立しています。[リンクフォルダ](./linked-folders.md) |
| `onEditRequest` | `ExplorerEditHandler`。最初の有効な変更を適用する直前に親へ許可を求めます。入力欄やダイアログを開くだけでは呼びません。許可後は保存・破棄等までセッションを共有し、未指定なら同期で許可します。 |
| `getEntryPermissions` | `ExplorerEntryPermissionsResolver`。操作のたびにファイル・フォルダごとの許可を同期的に返します。拒否時のメッセージを指定でき、確認後の反映直前にも再確認します。フォルダへの拒否は配下にも適用し、`appliesTo` で適用する場面を絞れます。拒否される操作はメニューとボタンで無効にして表示するため、表示時にも呼びます。[操作と指定例](./entry-permissions.md) |
| `readOnly` | 任意の `boolean`。`true` なら `onSave` があっても読み取り専用です。`false` でも `onSave` がなければ編集できません。 |
| `readFile` | 既存のファイル本体を読み出す任意の `(sourceId: string) => Promise<Blob>`。内蔵プレビュー・内蔵ダウンロード・画像サムネイルに利用します。ローカル追加ファイルには不要です。 |
| `onPreviewRequest` | `ExplorerPreviewHandler`。ファイル情報を親へ渡します。`"default"` は内蔵ダイアログ、`"handled"` または戻り値なしは親の表示を使います。Promiseにも対応します。[プレビュー](./previews.md) |
| `renderPreview` | `ExplorerPreviewRenderer`。内蔵ダイアログの中身だけを差し替えます。`null` / `undefined` は既定の本文を使い、`false` は本文を表示しません。 |
| `resolvePreviewSource` | `ExplorerPreviewSourceResolver`。表示専用のBlob・URL・準備中状態を指定します。`null` / `undefined` は元ファイルの内蔵読込です。ダウンロード対象は変更しません。 |
| `preview` | `ExplorerPreviewOptions`。`formatsByExtension` で内蔵表示の形式を追加・上書きし、`pdfSandbox` でPDF iframeのsandboxを設定します。 |
| `getProcessingLabel` | 処理中のファイル情報からプレビューに表示する文字列を返します。`processingEntryIds` と組み合わせます。 |
| `onDownloadRequest` | `ExplorerDownloadHandler`。指定時はファイル・フォルダのダウンロードを親へ委譲します。要求情報と進捗通知・取消し用contextを受け取り、結果を明示して返します。未指定なら内蔵処理です。 |
| `onSearchRequest` | `ExplorerSearchHandler`。従来の項目ID／hit配列、`ExplorerSearchBatch`（`{ hits, entries }`）、またはそれらをyieldする `ExplorerSearchStream` を受け取ります。`search.pageSize` 指定時は `ExplorerSearchPage`（`{ hits, entries?, nextCursor }`）を返して続きのページ取得もできます。いずれもPromiseで返せます。部分キャッシュでは未取得のヒットと祖先メタデータを渡せます。逐次応答は完了まで `searching: true`、ページ方式は初回が `searching`・追加取得が `loadingMore`。途中エラーは正常な受信済み結果を保持し、中断後は反映しません。未指定ならキャッシュ内の名前を内蔵検索します。[結果・逐次検索・ページ取得の契約](./search.md) |
| `getContextMenuItems` | `ExplorerContextMenuProvider`。ファイル・フォルダ・空白の右クリック時の情報から、条件付きの追加メニューを返します。ハンドラーは変更プランを返し、反映はExplorerが担当します。[使い方](./context-menu.md) |
| `getHeaderItems` | `ExplorerHeaderItemProvider`。ヘッダーの操作行にボタン・ドロップダウン付きボタンを、「…」メニューに項目を追加します。現在の選択と場所を受け取って `disabled` などを返し、押した時は `onSelect` を呼びます。変更プランを返すと右クリックメニューの追加項目と同じ経路で反映します。`ui.contextMenu` の影響は受けません。[使い方](./header-items.md) |
| `getAddItems` | `ExplorerAddItemProvider`。親アプリ独自の追加方法を、ヘッダーの「ファイルを追加」・一覧の空白の右クリックメニュー・空のフォルダの「追加」の3か所に同じ順で表示します。追加先（`parentId`）と場所（`source`）を受け取って `ExplorerAddItem` の配列を同期で返します。項目の `onSelect` は変更プランを返せ、行の右端の補助ボタン（`action`）は項目が無効でも押せます。`separatorBefore` で項目の前に区切り線を引けます。追加先のない一覧（検索結果・お気に入り・最近更新した項目）では呼びません。`Explorer` と `ExplorerPopup` で使えます。[使い方](./add-items.md) |
| `contextMenuExecutionMode` | Core共通の `"block"`（既定） / `"confirm"` / `"reject-if-changed"`。処理中の変更禁止・完了時の反映確認・データ変更時の中止を選べます。右クリックメニュー・ヘッダーの追加項目・「追加」の項目に共通です。 |
| `externalDrop` | `ExplorerExternalDropOptions`。親アプリの要素からのドラッグを受け取ります。`types` に登録した `DataTransfer` の種類をファイルのドラッグと同じように検知し、ドロップ時に `onDrop` が返した `File` を通常のアップロードと同じ検証で追加します。[使い方](./uploads.md#external-drop) |
| `renderSearch` | `ExplorerSearchRenderer`。標準は大小文字を区別しない部分一致の入力欄だけを表示します。利用側が詳細条件や任意UIを追加でき、既存の条件メニューは `defaultOptions` を明示的に配置して再利用できます。`conditions` / `setConditions` と `inputProps` のIME・Enter・フォーカス操作も利用できます。ページ方式では `hasMore` / `loadingMore` / `loadMoreError` / `loadMoreSearchResults()` で追加取得UIを組み立てられます。 |
| `renderSearchResult` | `ExplorerSearchResultRenderer`。外部検索結果の名前の下の補足領域を差し替えます。確定検索語・項目・hit・選択状態・表示モード・標準補足を受け取り、null/undefinedは標準、falseは内容を非表示にします。[結果の表示](./search.md) |
| `renderEmptyState` | `ExplorerEmptyStateRenderer`。空フォルダ・検索結果0件・お気に入り／最近0件の案内を差し替えます。場所・理由・標準操作・標準表示を受け取り、null/undefinedは標準、falseは案内を非表示にします。読み込み中とエラー時は呼びません。[例とcontext](./empty-state.md) |
| `search` | `ExplorerSearchOptions`。`trigger` は `"input"`（既定）または `"submit"`。`debounceMs` は外部の入力検索だけに適用する待機時間で、既定は `0`。`params` はJSON互換の外部条件で、input時は内容変更で再検索、submit時はEnterで確定します。`pageSize` を指定すると外部検索へcursor / limitを渡し、末尾付近で続きを取得します。正の整数を最大1,000件に収め、不正値は100件、省略は従来方式です。`resultDetailsMaxLines` は補足領域の最大行数（既定1、有限値を整数化して1〜30行）。超えた内容は省略記号で表示し、枠内の縦スクロールはありません。`resultDetailsHeight` に有限の数値を指定すると行数指定より優先し、24〜480pxの固定高さと枠内スクロールを使います。全表示モードで仮想スクロールを維持します。 |
| `previewTrigger` | `ExplorerPreviewTrigger`。`"doubleClick"`（既定）または `"click"`。後者はファイル名の単クリックでプレビューします。モバイル表示は名前1タップで開きます。 |
| `onEvent` | `ExplorerEventHandler`。ローカル操作・選択・移動・表示状態・保存等を親へ通知します。通知の戻り値や例外は操作の成否を変えません。 |
| `onSelectionChange` | 任意の `(items: readonly ExplorerItemInfo[]) => void`。メイン領域の初期選択と、その後の選択ID・項目情報の変化を通知します。無選択・選択解除は `[]`。子・孫ウィンドウの選択は `onEvent` で観測します。[選択の通知](./events.md#selection-change) |
| `renderIcon` | `ExplorerIconRenderer`。項目情報・描画箇所・選択状態等から独自アイコンを返します。`null` / `undefined` は既定表示、`false` は枠だけを残します。 |
| `renderDetailsMedia` | `ExplorerDetailsMediaRenderer`。詳細パネルの上部に、拡張子などで選んだ独自の部品を表示します。`defaultIcon` と、返した時だけ読み込む内蔵プレビュー `defaultPreview` を受け取ります。`null` / `undefined` は既定のアイコン、`false` は上部を隠します。[使い方](./details.md#上部の表示) |
| `getDetailsProperties` | `ExplorerDetailsPropertyProvider`。詳細パネルの項目を、標準の項目（`defaultProperties`）を基に追加・非表示・並べ替えして返します。項目は `{ id, label, value }` です。[使い方](./details.md#項目) |
| `renderDetails` | `ExplorerDetailsRenderer`。詳細パネルの中身全体を差し替えます。パネルの枠・閉じるボタン・読み上げ用のタイトルは残ります。標準の部品と、プレビュー・ダウンロードの操作（`actions`）を受け取ります。[使い方](./details.md#中身全体の差し替え) |
| `processingEntryIds` | 任意の `readonly string[]`。親の処理中項目と祖先フォルダにインジケーターを表示します。マウント後の変更に追従し、保存・未保存判定や操作の可否には影響しません。[使い方](./appearance.md#processing-entries) |
| `title` | 任意の `string`。`title="資料管理"` のようにタブバー右上の表示名を指定します。前後の空白を除去し、省略・空文字・空白のみなら非表示です。 |
| `footerMessage` | 任意の `ReactNode`。件数・選択状況・エラー等の下に、全幅の独立した行で補足メッセージを表示します。文字列とJSXを渡せ、propの更新に追従します。省略・`null`・`undefined`・`false`・空文字では非表示です。読み取り専用でも利用できます。[装飾と動的な更新](./appearance.md#footer-message) |
| `rootLabel` | ルートの表示名。省略時・空白のみの場合は「ファイル」。タブ、パンくず、サイドバー、保存場所表示へ適用します。 |
| `defaultPath` | 「＋」の新規タブで開く仮想フォルダのパス。初期位置の指定がなければ最初のタブにも使います。省略・空白のみなら `/`。初回に解決したフォルダIDを保持します。 |
| `initialPath` | 任意の `string`。最初のタブだけで開く仮想フォルダのパス。明示した場合は `defaultPath` より優先し、空白のみなら `/`。新規タブには再適用しません。 |
| `initialSelectedIds` | 任意の `readonly string[]`。初回だけ選択するファイル・フォルダのID。同じ親の取得済み項目を指定し、`selection.kind` / `mode` に従います。重複は先頭順に除き、不正な指定は全件を選択せず通知します。`[]` を含め、指定時は `selectedFile` と初期プレビューより優先します。[初期位置との関係](./getting-started.md#initial-selection) |
| `selectedFile` | 任意の `string`。初回に選択するファイルの `ExplorerEntry.id`。`initialPath` 未指定なら対象の親フォルダを開き、指定時はその直下にあるファイルだけを選択します。ファイル名や `source.id` ではありません。`initialSelectedIds` 指定時は使いません。 |
| `selectedFileMode` | `ExplorerSelectedFileMode`。`"select"`（既定）または `"preview"`。後者は `selectedFile` の初期選択に加え、内蔵プレビューまたは `onPreviewRequest` を一度起動します。`initialSelectedIds` 指定時は初期プレビューを行いません。 |
| `features` | `ExplorerFeatures`。機能ごとに `false` を指定すると、関連UIとその実行経路を無効にします。名前変更は `rename` が全体設定、`renameFiles` / `renameFolders` が種類別設定です（既定はすべて `true`）。[指定例と優先順位](./configuration.md#rename-by-kind) |
| `upload` | `ExplorerUploadOptions`。許可拡張子・容量・件数・再生時間・PDFページ数・PPTXスライド数・違反時の扱いを指定します。`pdfInspectionLimits` で内蔵PDF検査の展開量・処理時間等も調整できます。動画は既定で4時間以下です。違反時は既定でその回の追加をすべて中止します。[内容制限](./upload-content-limits.md) |
| `selection` | `ExplorerSelectionOptions`。選択方式（`none` / `single` / `multiple`）、選択する種類（`kind: file` / `folder` / `both`、既定 `both`）、チェックボックス表示。対象外のフォルダも移動のために表示します。 |
| `ui` | `ExplorerUIOptions`。サイドバー、右クリックメニュー、項目メニュー、サムネイルの表示。`loadFolderAction: false` は遅延読み込み時の「配下を読み込む」だけを非表示にします。既定は `true`。自動読み込みと公開 `loadFolder()` は維持します。[表示設定](./configuration.md) |
| `view` | `ExplorerViewOptions`。使える表示形式と初期表示。`defaultColumnWidths?: Partial<ExplorerDetailsColumnWidths>` で詳細表示の `name` / `location` / `updatedAt` / `extension` / `size` の初期幅（px）を指定します。`location` は検索中だけ表示する場所列です。初回マウント時だけ読みます。[幅変更の操作と設定](./configuration.md#details-column-widths) |
| `onDirtyChange` | 未保存の変更の有無を通知する任意の `(dirty: boolean) => void`。親画面の保存状態表示や、SPA遷移・ワークスペース切替前の確認に利用できます。 |
| `warnOnUnsavedChanges` | 任意の `boolean`。既定は `true`。未保存の変更がある間、親画面とExplorerの別ウィンドウでブラウザ標準の離脱確認を有効にします。`false` で無効化でき、マウント後の変更にも反映します。 |
| `layout` | `ResponsiveLayout`。`"auto"`（既定）/ `"desktop"` / `"mobile"`。自身の幅720px未満で自動切替。[モバイル表示](./appearance.md#スマートフォン狭い領域で表示する) |
| `className` / `style` | 外枠のサイズや配置を調整します。 |
| `colorMode` | `ExplorerColorMode`。`"light"` / `"dark"` / `"system"`。未指定はライト（既存の `theme.colorScheme` 指定は維持）。 |
| `theme` | `ExplorerThemeOptions`。ベースカラー、共通・モード別の配色、フォントを上書きします。従来の `Partial<ExplorerTheme>` も渡せます。 |
| `aria-label` | Explorer領域のアクセシブルな名前。複数配置する場合は識別できる名前を指定します。 |

`title` はマウント後の変更にも追従し、子・孫ウィンドウにも同じ表示名を使います。現在地のタブ名、`rootLabel`、ブラウザの `document.title`、`aria-label` とは独立しています。タブバーを非表示にした場合や表示幅が狭い場合は表示しません。[指定例](./getting-started.md#右上のタイトルを指定する) を参照してください。

`initialPath`・`initialSelectedIds`・`selectedFile`・`selectedFileMode` は初回マウント時のみ評価します。表示後の移動・選択には `ref` のAPIを使い、`key` による再マウントは不要です。初期指定で無効なパスはルート表示と通知になります。`selectedFile` に無効なID・フォルダID・指定先にないファイルIDを渡した場合は無選択と通知です。`features.preview: false` なら初期プレビューを行わず、`selection.mode: "none"` なら初期選択を行いません。`initialSelectedIds` 未指定で `selectedFileMode: "preview"` の場合は、選択を無効にしていてもプレビューを有効にできます。[優先順位と指定例](./getting-started.md#initial-file)

保存成功時は、返された一覧を次の編集の基準にします。戻り値を省略した場合は、送信した一覧を基準にします。新しく保存したファイルは `source` を既存ファイル参照に正規化した一覧を返すと、次の保存でローカルファイルとして再送する必要がなくなります。保存コールバックが例外を投げる・Promiseをrejectする場合、下書きと選択したローカルファイルを保持して再試行できます。

`onRefresh` は親が認証・取得した最新の一覧を返します。初期表示の取得関数をそのまま共用でき、更新専用のAPIエンドポイントは不要です。成功時に下書きと保存の比較元を最新一覧へ置き換え、未保存状態を解除して子・孫にも共有します。未保存の変更があれば、実行前に「未保存の変更を破棄して、再読み込みしますか？」と確認します。取り消した場合は呼び出さず、取得に失敗した場合も下書きとローカル `File` を保持します。更新中はスピナーを表示し、再更新・保存・変更を無効にします。ページ全体の再読み込みやルーターには依存しません。[型付きの取得関数共用例](./saving.md#refresh-entries)

未保存の変更がある間は、親画面・子・孫・`ExplorerPopup` の最初の表示で、ウィンドウを閉じる・再読み込み・別の文書への移動をブラウザ標準の確認で保護します。保存成功や変更の破棄で差分がなくなると解除し、保存失敗時は継続します。確認の表示にはユーザー操作が必要で、文言はブラウザが決めます。モバイルでの強制終了など、確認を保証できない操作もあります。[MDN: beforeunload](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event)

Next.js等のSPA遷移やReactの `key` 差し替えは、親が `onDirtyChange` を受けて**操作前に**確認します。アンマウント後に引き止めることはできません。Explorer内のフォルダ移動・タブ切替では下書きを保持するため警告しません。`ExplorerPopup` の `close()` は未保存時に確認し、取り消すと表示を維持します。閉じることを許可しても、親にマウントされた下書きは保持します。[確認の範囲とNext.jsの例](./saving.md#unsaved-changes)

### 読み込み・保存・更新の公開型名

ホストが渡す関数は `ExplorerFileReader`、`ExplorerSaveHandler`、`ExplorerRefreshHandler` で型付けできます。ブラウザ標準の `FileReader` クラスと紛らわしくならないよう、Explorerの型であることを名前に含めています。

旧公開名の `FileReader`、`SaveHandler`、`RefreshHandler` は同じ型の非推奨エイリアスとして残しています。既存の公開入口からのimportは動きますが、新規コードではExplorer接頭辞付きの名前を使ってください。`initialEntries`、`onSave`、`onRefresh`、`readFile` などのprops名や挙動は変更していません。

<a id="external-navigation"></a>

## 外部からの移動・選択

`ExplorerHandle` は通知APIと編集APIに加え、次の `ExplorerNavigationHandle` を含みます。この節の操作はいずれも読み取り専用で利用でき、下書き・ファイルID・保存の比較元を変更しません。

```ts
type ExplorerEntryTarget =
  | Readonly<{ id: string; path?: never }>
  | Readonly<{ path: string; id?: never }>;
type ExplorerFileTarget = ExplorerEntryTarget;

type ExplorerShowFileOptions = Readonly<{
  mode?: "select" | "preview";
}>;

type ExplorerNavigationErrorCode =
  | "not-ready" | "invalid-target" | "invalid-path"
  | "not-found" | "not-file" | "not-folder" | "ambiguous-path"
  | "different-folders" | "invalid-hierarchy"
  | "selection-disabled" | "selection-limit" | "selection-kind"
  | "preview-disabled" | "permission-denied" | "invalid-mode" | "not-visible";

type ExplorerNavigationResult =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; code: ExplorerNavigationErrorCode; message: string }>;

type ExplorerNavigationHandle = Readonly<{
  navigate(path: string): ExplorerNavigationResult;
  selectFiles(targets: readonly ExplorerFileTarget[]): ExplorerNavigationResult;
  selectEntries(targets: readonly ExplorerEntryTarget[]): ExplorerNavigationResult;
  openContainingFolder(target: ExplorerEntryTarget): ExplorerNavigationResult;
  showFile(target: ExplorerFileTarget, options?: ExplorerShowFileOptions): ExplorerNavigationResult;
  previewFile(target: ExplorerFileTarget): ExplorerNavigationResult;
}>;
```

上記の型は `@likex/explorer` からimportできます。

| メソッド | 動作 |
| --- | --- |
| `navigate("/記事/画像")` | 現在のタブで既存フォルダを開きます。`"/"` はルートです。 |
| `selectFiles([{ id: "file-a" }, { path: "/記事/画像/表紙.png" }])` | 対象の親フォルダを開き、指定ファイルを選択します。複数指定は同じ親フォルダにあるファイルに限ります。 |
| `selectFiles([])` | 選択だけを解除します。現在地は変えません。 |
| `selectEntries([{ id: "folder-a" }, { id: "file-a" }])` | ファイル・フォルダを選択します。全対象が現在の一覧にあれば検索・お気に入り表示を保ちます。表示外の項目があれば、同じ親の項目に限りその親へ移動します。別々の親を持つ対象は、全件が現在の検索結果等に見えている場合に限ります。 |
| `openContainingFolder({ id: "file-a" })` | ファイルまたはフォルダの親フォルダへ移動し、対象を選択して見える位置へスクロールします。フォルダを指定した場合も、そのフォルダの中ではなく親へ移動します。`selection.mode: "none"` では選択せず移動します。 |
| `showFile({ id: "file-a" })` | 対象の親フォルダを開き、1ファイルを選択します。`mode` の既定は `"select"` です。 |
| `showFile({ path: "/記事/画像/表紙.png" }, { mode: "preview" })` | 対象の親フォルダを開き、ファイルを選択してプレビューを要求します。`onPreviewRequest` があれば親へ渡し、未指定または `"default"` が返った場合は内蔵プレビューを開きます。 |
| `previewFile({ id: "file-a" })` | `showFile(target, { mode: "preview" })` と同じです。選択を無効にしている場合もプレビューできます。 |

`id` は `ExplorerEntry.id` の完全一致です。ファイル名だけや本体参照の `source.id` は指定しません。`path` は**現在の下書き上の絶対パス**です。`/` から始まる表記を推奨し、アドレスバーと同様に `\` 区切りも受け付けます。Blobキー・URL・ローカルPCのパスではありません。`initialPath` と異なり、相対パスや `rootLabel` を先頭に置く表記は受け付けません。改名や移動を追いたい場合はIDを使います。同じファイルをIDとパス等で重複指定した場合は、先頭の順序を保って1件として選択します。

対象はメイン表示領域のアクティブなタブです。新しいタブは作らず、切り離した子・孫ウィンドウの表示も操作しません。`ExplorerPopup` では開いているメインポップアップを操作し、未起動なら `not-ready` を返します。

`onLoadFolder` 使用時も、パスやIDは現在のキャッシュから同期解決します。未取得のパスを自動探索せず、祖先を順に `loadFolder` するか初期キャッシュに含めてから移動します。`navigate` の成功はフォルダ取得完了ではなく、取得の成功・失敗は `folder-load` イベントで観測します。

移動や対象ファイルの表示では検索を解除し、最初の選択対象が見える位置までスクロールします。現在地が変わるときに加え、検索結果から同じフォルダの通常一覧へ移るときも履歴を追加します。「戻る」で検索語・詳細条件・選択を復元し、外部検索は当時の確定条件で再実行します。ホストが持つ `search.params` の入力UIは書き換えません。[検索履歴の扱い](./search.md#containing-folder)も参照してください。表示が変われば既存の `onEvent` の移動・選択等のイベントで通知します。保存や編集許可は発生しません。

### 結果とエラー

戻り値はPromiseではなく、同期の `ExplorerNavigationResult` です。`ok: true` は要求が受け付けられたことを表し、画面はReactの次の描画で反映されます。外部プレビューの完了は待ちません。その後のプレビュー失敗は通常の通知領域に表示します。

```ts
const result = explorerRef.current?.selectFiles([
  { id: "file-a" },
  { id: "file-b" },
]);
if (result && !result.ok) {
  setError(result.message);
}
```

対象と設定をすべて検証してから反映します。1件でも不正なら、フォルダ・検索・選択・プレビューを途中まで変更することはありません。

`selectFiles()`・`selectEntries()`・選択モードの `showFile()` は、`selection.mode: "none"` なら `selection-disabled` です。空配列による選択解除は利用できます。`showFile(..., { mode: "preview" })` と `previewFile()` はGUIと同様に、選択を無効にしていてもプレビューできます。`openContainingFolder()` も選択の有効・無効にかかわらず親フォルダへ移動します。いずれも選択を無効にしている場合は選択を空のままにします。`ExplorerEntryTarget` は `ExplorerFileTarget` と同じ `{ id }` / `{ path }` の形式で、フォルダも指定できます。ルートには親がないため、`openContainingFolder({ id: "root" })` や `{ path: "/" }` は `invalid-target` を返します。

| `code` | 原因 |
| --- | --- |
| `not-ready` | 操作対象の表示領域が準備されていない、またはポップアップが開いていない。 |
| `invalid-target` / `invalid-path` / `invalid-mode` | 対象・絶対パス・表示モードの指定が不正。 |
| `not-found` | 指定したIDまたはパスが現在の下書きにない。 |
| `not-file` / `not-folder` | ファイルを指定する操作にフォルダを渡した、またはフォルダ移動にファイルを指定した。 |
| `ambiguous-path` / `invalid-hierarchy` | パスから対象を一意に解決できない、または親子関係が不正。 |
| `different-folders` | 複数選択の対象が異なる親フォルダにある。 |
| `not-visible` | `selectEntries()` の対象が別々の親を持ち、現在の一覧に全件が表示されていない。 |
| `selection-disabled` | 選択する操作が `selection.mode: "none"` で無効。 |
| `selection-limit` | `selection.mode: "single"` で複数ファイルを選択しようとした。 |
| `selection-kind` | `selection.kind` で許可していない種類の項目を選択しようとした。 |
| `preview-disabled` | `features.preview: false` でプレビューを要求した。選択だけに切り替えず、操作全体を行いません。 |
| `permission-denied` | `getEntryPermissions` がプレビューを拒否した。親の指定メッセージまたは既定の説明を返します。 |

[`ref` を接続する利用例](./getting-started.md#dynamic-navigation)も参照してください。

<a id="mounted-commands"></a>

## 表示中の一覧取得・編集

`ExplorerHandle` の `ExplorerCommandHandle` 部分は、表示中のメイン領域が持つ下書きを操作します。独自に `useExplorerDraft` を呼び出して別の下書きを作る必要はありません。GUIと同じ機能設定・読み取り専用・編集許可・保存中の制御・通知・イベントを使います。保存先や認証は引き続き親が担当します。

| メソッド | 契約 |
| --- | --- |
| `getEntries(): readonly ExplorerItemInfo[] \| null` | 現在の全項目を、パスを含む独立したメタデータとして取得します。遅延読み込み時は取得済みキャッシュの範囲です。配列・項目・`source` の変更は内部へ反映しません。`File` 本体は共有します。 |
| `loadFolder(folderId: string, options?: ExplorerFolderLoadOptions): Promise<boolean>` | 直下を取得します。`recursive: true` は配下全体、`signal` は利用側からの取消し。取得済みは再通信せず、取消しや取得失敗はfalse。表示の移動や未保存化はしません。[必要な配下を先に取得する](./folder-loading.md) |
| `reloadLinkedFolder(folderId: string): Promise<boolean>` | リンクフォルダ、またはその中のフォルダの直下を親アプリから取得し直します。成功でtrue。対象外のフォルダ、取得の失敗、未マウントはfalse。未保存にはなりません。[中身を取得する](./linked-folders.md) |
| `loadMoreSearchResults(): boolean` | メイン領域のアクティブな検索で次のページを要求します。失敗後は同じカーソルを再試行し、既存結果・選択を保ちます。`true` は受付、検索外・続きなし・処理中・未マウント等はfalse。取得の完了を待つPromiseではありません。[検索のページ取得](./search.md#search-paging) |
| `execute(action: ExplorerAction): Promise<boolean>` | `create` / `createFile` / `rename` / `move` / `copy` / `delete` / `favorite` を実行します。対象の `ids` と作成・移動先の `parent` を指定します。`create` / `createFile` には、作成する項目の [`attributes`](./data-model.md#entry-attributes) も指定できます。`ids` を省略してもGUIの現在選択は使いません。作成先の省略はモデルと同じ `root` です。`rename` には `features.rename` と対象の `renameFiles` / `renameFolders` も適用し、無効なら変更せず `false` を返します。 |
| `upload(files: readonly File[], parentId: string): Promise<boolean>` | 指定フォルダへ取り込みます。`webkitRelativePath` のある `File` はフォルダ取込です。サイズ・拡張子・件数制限、同名競合の確認、処理中表示、取消しはGUIと共通です。 |
| `save(): Promise<boolean>` | 変更を `onSave` へ渡します。同じワークスペースで取り込み中なら `false` を返し、取り込み・編集セッションを維持します。取り込みがなく変更なしの場合は保存先を呼ばず編集セッションを終了します。 |
| `discard(): Promise<boolean>` | 未保存の変更をすべて破棄し、選択・クリップボード・プレビュー等を解除します。この明示コマンド自体は追加の確認を表示しないため、ホストが確認を必要とする場合は呼ぶ前に行います。Undo/Redoではありません。 |
| `refresh(): Promise<boolean>` | `onRefresh` で一覧を再取得します。未保存の変更がある場合は通常の確認ダイアログを開き、その呼出しは `false` を返します。ユーザーが確認するとGUIの経路で再取得し、結果は `onEvent` で通知します。 |
| `download(target: ExplorerEntryTarget): Promise<boolean>` | 指定ファイルを取得します。フォルダは内蔵ZIP、`onDownloadRequest` 指定時は親へ委譲します。認証・進捗・取消し・イベントの契約は[ダウンロード](./downloads.md)と共通です。 |

`execute` / `upload` の `true` は下書きへの変更、`save` / `discard` / `refresh` の `true` は処理の成功、`download` の `true` は完了またはブラウザ・ホストへの引き渡しを意味します。変更なし、機能無効、編集不許可、処理中、取消し、検証・保存・取得エラーは `false` です。エラーの説明は通常の通知／既存イベントを利用します。`upload` は競合確認の回答または取消しまで待機し、全件スキップ・全件除外なら `false` です。対象が[リンクフォルダ](./linked-folders.md)の中にある `execute` / `upload` は下書きを変更せず、親アプリのハンドラーの完了を待ってその成否を返します。表示されていないポップアップへ操作を予約せず、メイン領域が未マウント・閉じている間は取得が `null`、処理が `false` になります。切り離した子・孫領域の選択は操作対象にしません。

```ts
const api = explorerRef.current;
if (api) {
  const file = api.getEntries()?.find(entry => entry.path === "/資料/旧名.txt");
  if (file && await api.execute({ action: "rename", ids: [file.id], name: "新名.txt" })) {
    await api.save();
  }
}
```

`execute` による改名も拡張子を保ちます。ファイル名全体を渡しますが、拡張子の変更・追加・除去は拒否します。編集許可を待つ間に操作元のタブ・場所・編集対象が変わった場合は古い結果を反映しません。取込はGUIと同様、閲覧先を変えても呼出し時の取込先を保持します。アンマウント・読み取り専用化・破棄等で取り消される取込は反映しません。取り込み中の保存は開始せず、すべての取り込みが終了した後に再度 `save()` を呼び出せます。

Reactも画面も用意しない処理は、別の[公開モデルAPI](./model-api.md)を使います。
