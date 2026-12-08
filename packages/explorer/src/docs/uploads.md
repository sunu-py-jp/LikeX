# 作成・アップロードと上書き

[ドキュメント一覧](./README.md)

ファイル・フォルダの新規作成、アップロード制限、フォルダのマージと同名ファイルの確認を扱います。コピーした項目の追加は[貼り付けのガイド](./clipboard.md)を参照してください。

[リンクフォルダ](./linked-folders.md)の中への作成・アップロードは下書きに入れず、親アプリのハンドラーへ渡します。適用するのは名前・拡張子・サイズの制限だけで、件数の上限、内容の検査、同名の確認は行いません。[中身の変更を親アプリへ任せる](./linked-folders.md#linked-operations)

<a id="create-items"></a>

## 一覧の空白からファイル・フォルダを作成する

ファイル・フォルダの項目がない**一覧の空白部分**を右クリックすると、次の4項目を表示します。追加先は現在開いているフォルダです。ファイル行・フォルダ行の右クリックや各行の操作メニューには、この4項目を追加しません。お気に入り・最近更新した項目の一覧や、検索文字を入力している間は表示しません。

| メニュー | 対応する機能 | 動作 |
| --- | --- | --- |
| 新しいファイル | `features.createFile` | 名前を入力して0バイトの空ファイルを作成します。 |
| 新しいフォルダ | `features.createFolder` | 名前を入力して空フォルダを作成します。 |
| ファイルをアップロード | `features.uploadFiles` | PC上のファイルを選択して下書きへ追加します。 |
| フォルダをアップロード | `features.uploadFolders` | PC上のフォルダを選択し、ファイルと階層を下書きへ追加します。 |

4つの機能は独立しており、既定はすべて `true` です。無効にした項目はメニューから消え、読み取り専用ではすべて表示しません。`ui.contextMenu: false` でもこのメニューを隠します。左ツリーのフォルダ追加ボタンとヘッダーの「新規作成」は表示せず、ヘッダーの「ファイルを追加」は通常のアップロード入口として残します。

ファイル・フォルダの選択画面を開いた時点のフォルダを追加先にします。選択中にExplorerで移動しても追加先は変えず、破棄・公開フックによる編集終了、読み取り専用への変更、対応機能の無効化、選択のキャンセル後に遅れて届いた結果は追加しません。

フォルダの貼り付け・ドロップでは、右下に回転するインジケーターと検出済みのファイル数を表示します。階層を調べている間は「35ファイルを検出」、総数が分かってからの大量ファイルの確認・追加準備では「35 / 100ファイル」のように更新します。追加準備の分母は、拡張子・サイズの条件を満たしたファイル数です。フォルダ選択も、ブラウザーからファイル一覧を受け取った後の確認・追加準備で同じ進捗を表示します。OSの選択画面内でブラウザーが調べている段階の件数は取得できません。

フォルダの貼り付け・ドロップでは、ブラウザーが返す同じ階層のファイル情報を最大16件まで並行して先読みします。サブフォルダは1つずつたどり、取り込むファイルの順序、検出通知の順序、`File.webkitRelativePath` は先読みの完了順に左右されません。読み取りに失敗した場合は相対パスを含むエラーを表示し、その回の取り込みを中止します。通常のファイル・フォルダ選択は、ブラウザーからすでに `File` の一覧を受け取るため、この先読みを行いません。内容検査の並列処理は別に行います。[動画・音声などの検査](./upload-content-limits.md#inspection-concurrency)を参照してください。

ファイル・フォルダの選択中から、検出・内容検査・同名競合の確認・編集許可の待機・下書きへの追加が終わるまで、同じワークスペースの全ウィンドウで保存ボタンを無効にします。Ctrl / ⌘ + Sや公開APIの `save()` でも保存を開始せず、取り込みと編集セッションを維持します。複数の取り込みがある場合は、すべてが完了・中止・失敗してから保存できる状態に戻ります。取り込みの完了だけで自動保存は行いません。

進捗メッセージの「中止」で、そのウィンドウの取り込みを取り消せます。検出・確認・追加準備や編集許可の待機を終了し、今回の仮表示だけを削除します。既存のファイルや、それまでの未保存の変更は保持します。別ウィンドウの取り込みは継続します。「×」はメッセージを閉じるだけで、取り込みは中止しません。ブラウザーですでに始まったファイル読み取りを止められない場合も、中止後に届いた結果は追加しません。保存先へのアップロードを親が `onSave` で行っている間の通信中止は、このボタンの対象外です。

読み込めた項目から、取り込みを始めたウィンドウに元のフォルダ階層を保って仮表示します。追加先には直下のフォルダ・ファイルだけを並べ、取り込み中のフォルダも開いて行き来できます。同名の既存フォルダにはまとめて表示し、別のフォルダ行を追加しません。処理中のファイルと、そのファイルを含む親フォルダのアイコン上には回転するインジケーターを重ねます。一覧には「取り込み中」という文字を付けず、件数や進捗はメッセージ領域で確認できます。

仮表示のファイルは選択・編集・プレビュー・右クリック操作・保存の対象には含めず、検索結果にも表示しません。既存ファイルを上書きする場合も、確認が終わるまで元のファイルを保持します。取り込みが完了すると、開いているフォルダをそのまま確定後のフォルダへ引き継ぎます。途中で中止・失敗した場合、仮のフォルダを開いていれば、残っている最も近い親フォルダへ戻ります。

仮フォルダ内への新規作成・追加アップロードは、取り込みが完了してから利用できます。仮フォルダを開いたタブも、取り込みが終わってから別ウィンドウへ分離できます。

進捗と仮表示はローカルのファイル情報と階層の取り込み状況です。内容の転送や保存は行わず、すべての検証・上書き確認・編集許可が終わってから、ドラフトへ一括反映して他のウィンドウにも共有します。途中で中止・失敗した場合は、その回の仮表示を取り消し、既存データを保持します。破棄・再読み込みなどで取り込みが中止された場合も同様です。ブラウザーがフォルダの情報を提供しない場合は、フォルダ選択から追加してください。

取り込みを確定した未保存のファイルには、アイコンの右上に青い点を表示します。対象は、ローカルの `File` を持つもののうち、保存の比較元から新規追加された、または本体が変わったファイルと、現在の階層の祖先フォルダ・ルートです。移動・名前変更・お気に入りだけの変更では表示しません。保存の完了待ちや失敗時は残り、保存に成功すると `onSave` が一覧を返さない場合も消えます。設定用のpropは不要です。[青い点と処理中インジケーターの違い](./appearance.md#unsaved-local-files)を参照してください。

アップロード後など、親側で実行する処理にも回転するインジケーターを使いたい場合は、[`processingEntryIds`](./appearance.md#processing-entries) に処理中のファイルIDを渡します。祖先フォルダへの表示もExplorerが計算するため、親側でフォルダのフラグを管理する必要はありません。

例えば、PCからのアップロードを使わず、空ファイルだけを作れるようにする設定です。

```tsx
<Explorer
  initialEntries={entries}
  onSave={save}
  features={{
    createFile: true,
    createFolder: false,
    uploadFiles: false,
    uploadFolders: false,
  }}
/>
```

「新しいファイル」の初期名は `新しいファイル.txt` です。作成時は拡張子も含めて名前全体を入力できます。前後の空白を除去しUnicodeをNFCに正規化して、通常の名前規則で検証します。同じフォルダに大小文字を区別しない同名の項目があれば入力エラーになり、自動連番は付けません。作成後の通常の名前変更UIでは、既存ファイルと同じく拡張子を固定します。

本体は0バイトのブラウザー `File` で、`source: { kind: "local", file }` として保持します。作成時の `entry.name` と `File.name` は一致し、`.txt` は大小文字を問わずMIMEが `text/plain`、それ以外は `application/octet-stream` です。拡張子を `.xlsx`・`.docx`・`.pptx`・`.pdf` 等にしても、Office文書やPDFの中身を生成する機能ではありません。

空ファイル作成にも `upload.allowedExtensions` と、共通・拡張子別のサイズ上限、総ファイル数の `maxTotalFiles` を適用します。本体は0バイトなのでサイズ上限が0でも作成できますが、総数には1件として数えます。1回のアップロード件数を制限する `maxFilesPerUpload` は手動作成には適用しません。単一ファイルの作成なので、`invalidFileBehavior: "skip"` であっても違反時は入力エラーにし、黙って作成を省略する扱いにはしません。失敗時は下書きを変えず、`change` / `upload` イベントも発行しません。入力が不正な段階では編集許可を要求せず、名前を修正して再試行できます。ほかの変更で既に取得した編集セッションがあれば保持します。

作成は保存までクライアント内の下書きです。ダイアログを開く時点では許可を要求せず、有効な名前で作成を確定した時点に `onEditRequest` の `request.action: "createFile"` で要求します。成功時の変更通知は `change.action: "createFile"` です。`onSave` を自動では呼ばず、保存時に `entries` と `changes.created` にローカルFileを含む項目を渡します。フォルダ作成の操作名は従来どおり `"create"` です。

公開フックでは `apply({ action: "createFile", name, parent })` を使えます。`name` を省略すると `新しいファイル.txt`、`parent` を省略すると `"root"` です。空文字の名前は拒否します。外部編集許可を使う場合は、ほかの操作と同じく `prepareAction()` で入力を検証してから `requestEdit()` を待ち、準備した変更を確定してください。制約違反は `ExplorerUploadValidationError` をthrowするため、独自の操作UIではcatchして入力エラーとして表示できます。

<a id="uploaded-file-timestamps"></a>

## 元ファイルの更新日時を引き継ぐ

新規追加・同名上書きとも、取り込み元の `File.lastModified` をUTCのISO 8601文字列へ変換し、`entry.updatedAt` に設定します。一覧の「更新日時」と日付順の並べ替えにもこの値を使います。ファイル選択、ドロップ、フォルダ取り込み、OSからの貼り付け、公開APIからの追加に共通する動作です。元の `File` 自体は変更しません。

`createdAt` は新規追加では取り込み時刻、上書きでは既存の値を使います。元ファイルの作成日時は `File` から取得できません。フォルダについても元の更新日時は取得できないため、取り込みで新しく作るフォルダには取り込み時刻を使います。`lastModified` がない、数値でない、または有効な日時へ変換できない場合は、その取り込みセッションの時刻を `updatedAt` に使い、同名確認後の再試行でも同じ時刻を保ちます。

引き継いだ日時は `onSave` の `entries` と `changes.created` / `changes.updated` に含まれます。保存後も保持するには、親側でこのメタデータを保存し、返却一覧や再取得一覧の `updatedAt` に戻してください。ストレージのアップロード時刻で置き換えると、元ファイルの更新日時は一覧から失われます。[保存の契約](./saving.md)も参照してください。

<a id="local-file-paste"></a>

## コピーしたファイル・フォルダの貼り付け

OSからの追加とExplorer内のコピー・切り取りは、[コピー・切り取り・貼り付け](./clipboard.md)にまとめています。

<a id="external-drop"></a>

## 親アプリの要素からドロップで追加する

PCのファイル・フォルダのドロップは標準で取り込めます。これに加えて `externalDrop` を指定すると、親アプリが自分で描画している要素（添付ファイルの一覧、検索結果のカード、メールの添付など）からのドラッグも、ファイルのドロップと同じように受け取れます。`Explorer` と `ExplorerPopup` で使えます。

仕組みは次のとおりです。

1. 親アプリのドラッグ元が、`dragstart` で独自の種類（MIMEタイプ形式の名前）のデータを `DataTransfer` に入れる
2. その種類を `externalDrop.types` に登録する
3. Explorerが、ドラッグ中に登録済みの種類を検知し、ファイルのドラッグと同じ表示・判定を行う
4. ドロップされたら `externalDrop.onDrop` を呼び、親が追加する `File` の配列を返す
5. 返したファイルを、通常のアップロードと同じ検証・確認を通して下書きへ追加する

```tsx
import { Explorer, type ExplorerExternalDropOptions } from "@likex/explorer";

const ATTACHMENT = "application/x-myapp-attachment";

// 親アプリ側のドラッグ元
function AttachmentChip({ attachment }: { attachment: { id: string; name: string } }) {
  return <div draggable onDragStart={event => {
    event.dataTransfer.setData(ATTACHMENT, JSON.stringify({ id: attachment.id }));
    event.dataTransfer.effectAllowed = "copy";
  }}>{attachment.name}</div>;
}

const externalDrop: ExplorerExternalDropOptions = {
  types: [ATTACHMENT],
  async onDrop(context, { signal }) {
    const { id } = JSON.parse(context.data[ATTACHMENT]) as { id: string };
    // 本体の取得と認証は利用側が担当します。
    const response = await fetch(`/api/attachments/${encodeURIComponent(id)}`, { signal });
    if (!response.ok) throw new Error("添付ファイルを取得できませんでした");
    const name = decodeURIComponent(response.headers.get("X-File-Name") ?? "添付ファイル");
    return [new File([await response.blob()], name, { type: response.headers.get("Content-Type") ?? "" })];
  },
};

<Explorer initialEntries={initialEntries} onSave={save} externalDrop={externalDrop} />;
```

`/api/attachments` は利用側で実装するサンプルです。ドラッグ元の要素・本体の取得・認証はライブラリに含まれません。

### ドラッグ中の検知

ブラウザーは、ドラッグ中には `DataTransfer` に入っている**種類の名前**だけを公開し、中身はドロップの瞬間まで読めません。そのため、検知の手掛かりは `types` に登録した名前です。

- 登録した種類を含むドラッグは、PCのファイルと同じように扱います。一覧では「ここにドロップして追加」を表示し、フォルダの行・カード、左のツリー、パンくずを追加先として強調します。カーソルはコピーの表示になり、表示領域の端では自動スクロールします。
- 読み取り専用、`features.uploadFiles` と `uploadFolders` の両方が無効、お気に入り・最近の一覧では受け付けません。ファイルの上など追加先にならない場所でも受け付けません。
- 登録していない種類のドラッグには反応せず、親ページの通常の動作に任せます。
- Explorerはドロップの効果を「コピー」として受け付けます。ドラッグ元で `effectAllowed` を指定する場合は `"copy"`・`"copyMove"`・`"all"` など、コピーを含む値にしてください。`"move"` や `"link"` だけを許可すると、ブラウザーがドロップを禁止します。
- 種類の名前は、ブラウザーの扱いに合わせて小文字で比較します。`"Files"` とExplorer内部の `"application/x-explorer"` は登録しても無視します。
- `"text/plain"` や `"text/uri-list"` のような一般的な種類を登録すると、ページ内のテキスト選択やリンクのドラッグにも反応します。親アプリ専用の名前（`application/x-<アプリ名>-<対象>`）を使ってください。

1回のドラッグに複数の種類が含まれる場合の優先順位は次のとおりです。

| ドラッグに含まれるもの | 扱い |
| --- | --- |
| Explorer内の項目のドラッグ | 常に通常の移動・コピー。登録した種類が一緒に入っていても `onDrop` は呼びません。 |
| 登録した種類（＋ブラウザーが付けたファイル） | `onDrop` を呼びます。画像要素のドラッグなどでブラウザーが自動的に付けるファイルは使いません。 |
| PCのファイル・フォルダだけ | 従来どおり直接取り込みます。 |

### onDropの契約

```ts
type ExplorerExternalDropOptions = {
  types: readonly string[];
  onDrop(context: ExplorerExternalDropContext, operation: { requestId: string; signal: AbortSignal }):
    readonly File[] | void | Promise<readonly File[] | void>;
};
```

| `context` | 内容 |
| --- | --- |
| `data` | 登録した種類のうち、ドロップに含まれていたものの文字列。`{ [種類]: string }`。登録していない種類は渡しません。 |
| `parentId` | 追加先。`"root"` またはフォルダのID。フォルダの上にドロップした場合はそのフォルダ、一覧の空白では開いているフォルダです。 |
| `location` | ドロップ時に表示していた一覧。ツリーやパンくずへのドロップでは追加先と異なります。 |
| `tabId` / `windowId` | ドロップを受けたタブとウィンドウ。 |
| `container` | ドロップを受けたExplorerのDOM要素。親の確認ダイアログの表示先に使えます。 |

- 追加する `File` の配列を返します。`webkitRelativePath` を持つ `File` はフォルダ取り込みとして階層を作ります。
- 何も追加しない場合は、戻り値なし（`void`）または `[]` を返します。通知は出しません。
- `File` の配列以外を返した場合と、例外・Promiseのrejectは、エラーとして通知し、何も追加しません。親のダイアログがキャンセルされた場合は `throw new DOMException("キャンセル", "AbortError")` とすると、通知なしで終了します。
- 追加先はドロップした時点で固定します。準備中に利用者が別のフォルダへ移動しても変わりません。

返されたファイルは [`ref.upload()`](./api-reference.md#mounted-commands) と同じ経路で追加します。拡張子・サイズ・件数の制限、再生時間やページ数の内容検査、同名ファイルの上書き確認、編集許可（`onEditRequest`）、`getEntryPermissions`、`upload` / `change` イベントを通常のアップロードと共用します。追加は保存までクライアント内の下書きです。

`onDrop` が返す直前にも、現在の設定を確認します。準備中に読み取り専用になった・対応するアップロード機能が無効になった・追加先のフォルダが削除された場合は、追加せずエラーを通知します。フォルダ階層を持つファイルには `features.uploadFolders`、それ以外には `features.uploadFiles` が必要です。

### 準備中の表示と中止

`onDrop` がPromiseを返している間は、右下に「ドロップした項目を準備しています」と「中止」を表示します。この間は、ほかの取り込みと同じく同じワークスペースの保存を待たせます（`save()` は `false`）。フォルダの移動や選択は続けられます。

次の場合は `signal` をabortし、遅れて届いた結果は追加しません。通信には `signal` を渡してください。

- 進捗メッセージの「中止」
- 準備中の新しいドロップ・貼り付け・アップロード（新しい方を優先します）
- 読み取り専用への変更、保存・破棄・再読み込みによる編集セッションの終了
- Explorerのアンマウント、ウィンドウを閉じる操作

処理が正常に終わった後も `signal` はabort済みになります。`onDrop` を抜けた後に続ける処理へ `signal` を使い回さないでください。

選択専用の `ExplorerPicker` / `ExplorerPickerDialog` は `externalDrop` を受け取りません。

<a id="upload-restrictions"></a>

## アップロードの拡張子・サイズ・件数を制限する

`Explorer`、`ExplorerPopup`、`useExplorerDraft` に共通の `upload?: ExplorerUploadOptions` を渡します。制限はクライアントの下書きへ追加する前に適用し、ストレージとの通信は行いません。次の例はCSV・PDF・Word・Excelを許可し、CSVは2 MiB、Excelは30 MiB、ほかは10 MiBを1ファイルの上限にします。1回の取り込みは新規・上書き合わせて20件、下書き全体は200ファイルまでに制限します。

```tsx
import Explorer, { type ExplorerUploadOptions } from "@/components/explorer";

const upload = {
  allowedExtensions: [".csv", ".pdf", ".docx", ".xlsx"],
  maxFileSizeBytes: 10 * 1024 * 1024,
  maxFileSizeBytesByExtension: {
    ".csv": 2 * 1024 * 1024,
    ".xlsx": 30 * 1024 * 1024,
  },
  maxFilesPerUpload: 20,
  maxTotalFiles: 200,
} satisfies ExplorerUploadOptions;

// entriesとsaveは親が用意した一覧と保存関数です。
<Explorer initialEntries={entries} onSave={save} upload={upload} />;
```

公開型は次のとおりです。

```ts
type ExplorerUploadInvalidFileBehavior = "reject-batch" | "skip";

type ExplorerUploadOptions = Readonly<{
  allowedExtensions?: readonly `.${string}`[];
  maxFileSizeBytes?: number;
  maxFileSizeBytesByExtension?: Readonly<Record<`.${string}`, number>>;
  contentLimitsByExtension?: ExplorerUploadContentLimitsByExtension;
  pdfInspectionLimits?: ExplorerPdfInspectionLimits;
  inspectFile?: ExplorerUploadInspectFile;
  maxFilesPerUpload?: number;
  maxTotalFiles?: number;
  invalidFileBehavior?: ExplorerUploadInvalidFileBehavior;
}>;
```

| 設定 | 動作 |
| --- | --- |
| `upload` または制限の項目を省略 | 許可拡張子・サイズ・件数は省略した条件を適用しません。動画の再生時間は既定で4時間以下です。[内容制限](./upload-content-limits.md) |
| `allowedExtensions` | `.pdf` のように先頭にピリオドを付けます。前後の空白を除去し、UnicodeをNFCに正規化し、大小文字を区別せず判定します。重複指定はまとめます。 |
| `allowedExtensions: []` | すべてのファイルが拡張子の条件に違反します。アップロードは既定で全体を拒否、`"skip"` では全件を除外します。空ファイル作成は入力エラーです。機能自体を隠す場合は `features.createFile` / `uploadFiles` / `uploadFolders` を無効にします。 |
| 複合拡張子 | `.tar.gz` のような指定も可能です。正規化した取り込み元の名前がその末尾と一致するか判定します。 |
| 拡張子なし | 許可リストを指定した場合、`README` や `.env` は拒否します。サイズだけの制限なら追加できます。 |
| `maxFileSizeBytes` | バイト単位の、0以上の安全な整数を指定します。上限と同じサイズは許可し、0なら空ファイルだけを許可します。負数・小数・NaN・Infinityは設定エラーです。 |
| `maxFileSizeBytesByExtension` | 拡張子ごとの上限を指定します。一致する指定があれば共通の `maxFileSizeBytes` を上書きし、小さくも大きくもできます。未一致なら共通上限を使い、共通上限もなければサイズは無制限です。値の単位・有効範囲は共通上限と同じです。 |
| `contentLimitsByExtension` | 動画・音声の `maxDurationSeconds`、PDFの `maxPages`、PPTXの `maxSlides`。動画の既定値は14,400秒で、拡張子に `false` を指定するとその内容制限を解除します。[型と例](./upload-content-limits.md) |
| `inspectFile` | 内容検査のためのメタデータ取得を差し替えます。秒数・ページ数・スライド数を返し、上限比較は共通処理が担当します。 |
| `pdfInspectionLimits` | 内蔵PDF検査の元ファイル容量・展開量・参照件数・深さ・処理時間などの上限。省略項目は既定値を継承し、値の変更時は再検査します。指定だけではページ数検査を有効にしません。[設定例と全項目](./upload-content-limits.md#pdf-inspection-limits) |
| `maxFilesPerUpload` | 1回の選択・ドロップ・貼り付け・API追加で取り込む、新規と上書きの合計件数。フォルダや除外・競合スキップしたファイルは数えません。 |
| `maxTotalFiles` | 下書き全階層の `kind: "file"` の上限。保存済み・未保存を合算します。上書き・移動は増えず、削除すると空きができます。空ファイル作成や内部コピー・複製にも適用します。 |
| `invalidFileBehavior: "reject-batch"` | 既定値。1件でも拡張子・サイズ・件数に違反すれば、その回の取り込みをすべて中止します。 |
| `invalidFileBehavior: "skip"` | 拡張子・サイズ・件数に違反したファイルを除外し、残りを一括で取り込みます。件数は入力順で判定します。指定できる型は `ExplorerUploadInvalidFileBehavior` です。 |

MIME指定や `image/*` のようなワイルドカードはこの設定では受け付けません。許可拡張子はファイル名、容量は `File.size` で判定します。この2条件だけでは本体を読みません。再生時間・ページ数等の内容制限がある場合は、必要な情報を非同期で取得してから取り込みます。

拡張子別上限のキーも先頭にピリオドを付け、前後の空白を除去・NFC正規化・小文字化して比較します。`.tar.gz` と `.gz` の両方を設定した場合は、名前の末尾に一致する最も長いキーを優先します。`README` や `.env` のような拡張子のない名前には共通上限を使います。空のマップ `{}` は個別指定なしと同じです。

`allowedExtensions` は独立した条件です。例えば `.xlsx` のサイズ上限を設定しても、許可リストに `.xlsx` がなければ追加できません。キーの形式やマップ・サイズが不正な場合は設定エラーです。`.CSV` と `.csv` のように正規化後のキーが重なる場合、上限も同じならまとめ、異なる上限なら設定エラーにします。

件数上限も0以上の安全な整数を指定します。省略時は無制限で、負数・小数・NaN・Infinityは設定エラーです。`maxFilesPerUpload: 0` では新規・上書きとも取り込めず、`maxTotalFiles: 0` ではファイル数を増やせません。どちらもフォルダ自体は数えません。

`maxFilesPerUpload` で数えるのは実際に取り込む `addedCount + overwrittenCount` です。拡張子・サイズの違反や、同名確認でのスキップは枠を使いません。例えば上限2件で「新規A・上書きB・新規C」の順に取り込むと、既定では全体を中止します。`"skip"` ならAとBを反映し、Cを件数違反として除外します。Bの上書きをスキップした場合は、AとCを取り込めます。

これはクライアントへの取り込み件数です。同じ内容のファイルでも承諾した上書きとして取り込めば1件と数え、親の保存処理がハッシュ比較でストレージへの送信を省略するかどうかには依存しません。同じ操作内に同じ保存先への新規追加と上書きがあれば、取り込みは2件、総ファイル数の増加は1件です。

`maxTotalFiles` は現在表示中のフォルダや検索結果ではなく、下書き全体で判定します。すでに上限以上の一覧を `initialEntries` や `onRefresh` から受け取っても読込を拒否せず、既存項目を削除しません。件数が増えない上書き・移動や、件数を減らす削除は行えます。判定できるのは親から渡された一覧だけで、サーバーにある未取得ファイルの数は分かりません。サーバー全体の上限も必要なら保存処理側で検証してください。

内部コピー・複製・その貼り付けでは `maxTotalFiles` だけを件数制限として使い、1回の操作で増える全ファイルをまとめて確認します。フォルダ配下を含めて上限を超える場合は、`"skip"` でも操作全体を拒否し、一部だけを複製しません。手動の空ファイル作成も同じ総数制限を使います。

ファイル選択・フォルダ追加・外部ファイルのドロップ・OSからのファイルやフォルダの貼り付け・公開フックからの追加は、すべて同じ追加処理で検証します。フォルダ追加では `webkitRelativePath` の各部分を通常の名前規則で正規化し、その末尾のファイル名で判定します。サイズと件数のどちらの上限にも `invalidFileBehavior` を適用します。既定の `"reject-batch"` では、違反があればその回のファイルもフォルダも一切追加せず、既存の下書き・未保存状態を保持します。拒否は保存コールバックや成功の `change` イベントを発生させません。

「新しいファイル」の空ファイルも同じ拡張子・サイズ制限で検証します。ただし単一作成のため、違反時は `"skip"` でも入力エラーとし、以下の一括アップロード用 `upload` 通知は発行しません。

違反ファイルを除外して続ける例です。PDF以外や20 MiBを超えるファイルを除外し、条件を満たすファイルだけを追加します。

```tsx
<Explorer
  initialEntries={entries}
  onSave={save}
  upload={{
    allowedExtensions: [".pdf"],
    maxFileSizeBytes: 20 * 1024 * 1024,
    invalidFileBehavior: "skip",
  }}
/>
```

`"skip"` で作るフォルダは、追加対象のファイルに必要な階層だけです。空フォルダや、配下の全ファイルが除外されたフォルダは作りません。全件除外の場合は一覧・未保存状態を変えず、`change` イベントも発行しません。全件拒否・全件除外では `onEditRequest` も呼ばず、有効な追加対象がある場合だけ適用直前に要求します。

除外できるのは拡張子・サイズ・件数の違反です。不正なパス、壊れた `File`、フォルダ列挙やファイルの読取エラーは、`"skip"` でもその回の追加をすべて中止します。また、追加対象のファイルに必要な階層で、フォルダと同じ名前のファイルが存在する場合も全体を中止します。拡張子・サイズの検証で除外したファイルだけが使う階層は、作成も衝突確認もしません。同名ファイルについては、下記の上書き確認で扱います。

通常のファイル選択には `accept` も反映します。フォルダ選択ではブラウザーに対象を部分的に除外させないよう `accept` を指定せず、受け取った全ファイルを検証します。`accept` は選択の補助であり、検証そのものではありません。[MDNの説明](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/accept)も参照してください。

制約違反は右下の通知パネルに、ファイル名と理由を一覧で表示します。`"skip"` では追加・上書き・スキップ・条件違反による除外の件数もまとめます。許可拡張子の一覧は各行に繰り返さず、情報アイコンにマウスを重ねるかフォーカスを当てると確認できます。長い一覧はパネル内でスクロールでき、この制約違反の通知は自動では消えません。

親へ渡すエラーの `message` と `rejections[].reasons` は、許可拡張子を含む詳しい情報を維持します。画面の短い文言と、親が受け取る情報は別です。内蔵の通知を再表示する必要はありませんが、親が行ったサーバーへの転送結果などを同じ領域に出す場合は、[通知の表示](./notifications.md)を使えます。親でも次のイベントを受け取れます。

```ts
import type { ExplorerEventHandler } from "@/components/explorer";

const onEvent: ExplorerEventHandler = event => {
  if (event.type !== "upload") return;
  if (event.status === "skipped") {
    console.info({
      parentPath: event.parentPath,
      added: event.addedCount,
      overwritten: event.overwrittenCount,
      skippedConflicts: event.skippedCount,
      rejectedByRules: event.rejections.length,
    });
  } else {
    console.warn(`${event.attemptedCount}件の追加を中止: ${event.parentPath}`);
  }
  for (const rejection of event.rejections) {
    console.warn(rejection.relativePath, rejection.reasons.map(reason => reason.message));
  }
};
```

`onEvent={onEvent}` として渡します。通知の型 `ExplorerUploadRejectedEvent`・`ExplorerUploadSkippedEvent` と、各ファイルの `ExplorerUploadRejection`、理由の `ExplorerUploadRejectionReason` も公開入口からimportできます。

| イベントの項目 | 内容 |
| --- | --- |
| `type` / `status` | `"upload"` / `"rejected"` または `"skipped"`。 |
| `parentId` / `parentPath` | 追加先フォルダのIDと、その操作時点の下書き上の絶対パス。 |
| `attemptedCount` | その回に追加しようとした全ファイル数。 |
| `addedCount` | `status: "skipped"` の場合に存在する、新しく追加したファイル数。上書きや作成フォルダは含めません。 |
| `overwrittenCount` | `status: "skipped"` の場合に存在する、同名確認で上書きを承諾して実際に取り込んだファイル数。件数制限などで除外したものは含めません。 |
| `skippedCount` | `status: "skipped"` の場合に存在する、同名確認でスキップを選んだファイル数。条件違反の除外は含めません。 |
| `rejections` | 拡張子・サイズ・件数の条件に違反したファイルだけの一覧。`"rejected"` では正常なファイルも含め全体を中止します。競合のスキップだけなら空配列です。 |
| `message` | 該当ファイルと理由をまとめた説明。 |

一部をスキップ・除外して変更を適用した場合は、通常の `change`（`action: "upload"`）を1回通知し、その後に `upload` の `skipped` を通知します。全件スキップ・除外なら `skipped` だけです。スキップも条件違反もなければ、追加・上書きによる `change` だけを通知します。

各 `rejections` には元の `file: File`、正規化後の `name` / `relativePath`、最後の拡張子を小文字・ピリオドなしにした `extension`、バイト数の `size`、理由一覧の `reasons` を含みます。1ファイルに拡張子とサイズの両方の違反がある場合は、両方の理由を渡します。

- `code: "extension-not-allowed"` の理由は `allowedExtensions` と `message` を持ちます。
- `code: "file-too-large"` の理由は、そのファイルに適用した実効上限の `maxFileSizeBytes` と `message` を持ちます。拡張子別の上限を使った場合、通知とイベントにもその値を渡します。
- `code: "upload-file-count-exceeded"` の理由は、1回の取り込み上限の `maxFilesPerUpload` と `message` を持ちます。
- `code: "total-file-count-exceeded"` の理由は、下書き全体の上限の `maxTotalFiles` と `message` を持ちます。

`rejections` のファイルは下書きへ追加していないため、ファイルの項目IDや保存済みの `source.id` はありません。`File` 以外の通知オブジェクトは内部の結果と別のコピーです。子・孫ウィンドウからの拒否・除外も共有ワークスペースから1回だけ通知します。

`upload` はマウント後の変更に対応し、追加時点の最新設定を全ウィンドウで使います。貼り付けのフォルダ読込中に設定を変えた場合も、読込完了後の追加時に判定します。取り込み済みの項目を遡って拒否したり、削除したりはしません。内部コピーにも `maxTotalFiles` は適用しますが、拡張子・サイズ・1回のアップロード件数の制限は適用しません。親のプログラムによる名前変更や保存時の検証へ、これらの設定を自動適用することもありません。保存先での制限が必要な場合は、親から呼ぶサーバー側の保存処理で実際の内容・サイズ・保存名・件数を検証します。

`useExplorerDraft` を直接使う場合、正常に完了した `add()` は次の `ExplorerUploadResult` を返します。全件スキップ・除外でも結果が返り、新規追加・上書きは0件です。アンマウント後の呼び出しは何もせず `undefined` を返します。`ExplorerUploadInvalidFileBehavior` と `ExplorerUploadResult` は公開入口からimportできます。

```ts
type ExplorerUploadResult = Readonly<{
  attemptedCount: number;
  addedCount: number;
  overwrittenCount: number;
  skippedCount: number;
  rejections: readonly ExplorerUploadRejection[];
}>;
```

`"reject-batch"` で条件に違反した場合は、従来どおり `add()` が `ExplorerUploadValidationError` をthrowします。`onEvent` への通知後もthrowするため、親の操作ハンドラーでcatchしてください。画面への拒否・除外理由の表示は `Explorer` / `ExplorerPopup` に内蔵しています。全ファイルの合計バイト数を制限する設定は、現在は設けていません。

<a id="upload-conflicts"></a>

## 同名ファイルの上書き確認

追加先の同じ親フォルダに、正規化後の名前が同じファイルがあると確認ダイアログを表示します。名前の比較はNFC正規化・大小文字を区別しない既存の規則を使います。`Explorer` / `ExplorerPopup` では追加のpropsは不要で、ファイル選択・フォルダ選択・外部ファイルのドロップ・OS貼り付けに共通です。

| 選択 | 下書きへの反映 |
| --- | --- |
| 「上書きする」 | 既存の `id`・名前・親・`createdAt`・お気に入りを維持し、`source` を取り込み元のローカル `File`、`size` / `mime` をそのFileの値へ置き換えます。`updatedAt` は元ファイルの `lastModified` を引き継ぎます。 |
| 「スキップ」 | その既存ファイルを変更せず、今回の対応するFileだけを取り込みません。 |
| 「残りのすべての競合に、この回答を適用する」 | 同じ取り込みバッチ内の残りの同名競合へ、選んだ上書き／スキップを適用します。次のアップロードへは引き継ぎません。 |
| ダイアログを閉じる・取り込みを取り消す | その回の取り込み全体を中止し、既存の下書きを保持します。途中まで回答したファイルも反映しません。 |

確認中は `1 / 5` のように、同名競合の現在位置と総数を表示します。アップロード全件数ではありません。残りの競合が1件だけなら、一括回答用のチェックボックスは表示しません。

フォルダを丸ごと取り込む場合、同名フォルダは既存の階層へまとめ、その中の同名ファイルを確認します。今回の取り込みに含まれない既存ファイルは削除しません。新しいファイルだけに新IDを割り当て、空フォルダは作りません。ファイルとフォルダが同じ名前で衝突する場合は、この確認で置き換えず全体を中止します。内部のコピー・複製や「新しいファイル」の作成は、このアップロード確認とは別の操作です。

条件違反の検証と競合の回答を済ませてから、実変更がある場合だけ編集許可を求め、一括で反映します。確認待ちや全件スキップの段階では `onEditRequest` を呼びません。反映後も保存まではローカルの下書きで、`onSave` を自動で呼びません。

上書きされた保存済み項目は、保存時に同じIDの `changes.updated` へ入ります。前回保存以降に作った未保存の項目を上書きした場合は、同じIDの `changes.created` に最終本体が入ります。ハッシュ照合は行わないため、別の `File` として同じバイト列を再選択しても上書き候補になります。親は既存IDの本体と比較し、同じ内容なら保存先への本体書込みを省略できます。その場合も、元ファイルから引き継いだ `updatedAt` はメタデータとして保存してください。日時と `existing` 参照は、親が返す保存後の一覧で確定します。[固定Blobを使った保存の分岐](./azure-cosmos-sample.md#azure-reference-sample)も参照してください。

### 独自UIからuseExplorerDraftで確認する

`prepareAdd(files, parent, decisions?, session?)` / `add(files, parent, decisions?, session?)` は、未回答の競合があると `ExplorerUploadConflictError` をthrowし、下書きを変更しません。次の型・クラス・作成関数は公開入口からimportできます。

```ts
type ExplorerUploadConflict = Readonly<{
  fileIndex: number;
  relativePath: string;
  file: File;
  existing: ExplorerEntry;
}>;

type ExplorerUploadDecision = Readonly<{
  fileIndex: number;
  existing: ExplorerEntry;
  action: "overwrite" | "skip";
}>;

// ExplorerUploadSessionは不透明なトークンです。自作せず、この関数で生成します。
const session = createExplorerUploadSession();
```

`error.conflict` は確認対象、`error.session` はその取り込みのセッションです。`error.conflicts` は現在未解決の競合をまとめた読み取り専用の配列で、先頭が `error.conflict` です。一括回答にも使えます。`error.conflictIndex` は1から始まる競合の位置、`error.conflictCount` は競合総数です。`conflict.fileIndex` は条件違反を含む元のFile配列の添字で、進捗表示の番号とは異なります。`existing` は確認した既存項目のスナップショットで、IDだけへ置き換えず回答に含めます。

独自UIでは同じFile配列・追加先・セッションを保ち、確認するたびに `{ fileIndex, existing, action }` を回答配列へ追加して `prepareAdd()` をやり直します。以前の回答対象が変更されて再確認になった場合は、その添字の回答を置き換えます。すべて解決したら `prepared.changed` を確認し、変更があれば `requestEdit({ action: "upload", parent })` の許可と同じ編集セッションが有効なことを確認して `prepared.commit()` を呼びます。許可取得後の再検証でも競合が変われば、再び確認へ戻ります。

大量ファイルを扱う独自UIでは `await prepareAddAsync(files, parent, decisions, session, { signal, onProgress })` も使えます。同じ検証と確認結果を使い、画面の描画へ定期的に処理を譲りながら準備します。戻り値と競合エラーは `prepareAdd()` と共通で、`commit()` までは一覧を変更しません。`signal` で中止でき、準備完了後でも中止された結果の `commit()` は何も変更しません。反映済みの変更は中止によって取り消しません。

`addAsync()` の実行中は `importing` / `isImporting()` が `true` になり、フックの `save()` は `false` を返します。準備だけを行う `prepareAddAsync()` はこの状態を自動で変更しないため、独自UIでの検出や確認待ちを含めた保存の制御は呼び出し側が担当します。標準画面と同じ確認・取り込み・保存制御を使う場合は `ref.upload()` を利用してください。

`onProgress` には公開型 `ExplorerImportProgress` の `{ phase, completed, total? }` を渡します。`prepareAddAsync()` の `phase` は情報確認の `"checking"` と追加準備の `"preparing"`、`completed` と `total` はその段階のファイル件数です。標準のフォルダ取り込みで使う同じ型には、フォルダ列挙の `"discovering"` もあり、総数が分かるまで `total` を省略します。更新は間引くため、すべての件数をコールバックするわけではありません。

セッションは同じ取り込みの仮IDを維持するために使い、別バッチへ流用しません。確認をキャンセルしたら確定せず、回答とセッションを破棄します。独自UIで保存・破棄・ビュー終了・機能の無効化を行った後に古い回答を適用しない制御も、呼び出し側に必要です。標準のExplorerは取り込み中の保存を禁止し、破棄・ビュー終了・機能の無効化に伴う中止と確認を内蔵しています。
