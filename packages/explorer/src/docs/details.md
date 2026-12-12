# 詳細パネルのカスタマイズ

[ドキュメント一覧](./README.md)

右クリックの「詳細を表示」やヘッダーの「詳細情報」で開くパネルです。上部の表示、項目、パネルの中身全体を、それぞれ親アプリから差し替えられます。指定しなければ標準の表示のままです。

| 目的 | 設定 |
| --- | --- |
| 拡張子ごとに、上部へ独自の部品を表示する（PDFのページ送り、画像の表示など） | [`renderDetailsMedia`](#上部の表示) |
| 「更新者」などの項目を足す、標準の項目を隠す・並べ替える | [`getDetailsProperties`](#項目) |
| 上の2つでは足りない変更のため、中身全体を差し替える | [`renderDetails`](#中身全体の差し替え) |
| 上部の大きいアイコンだけを変える | [`renderIcon`](./appearance.md) の `location: "details"` |
| パネル自体を使わない | `features.details: false` |

## 標準の表示

| 位置 | 内容 |
| --- | --- |
| 1行目 | 項目の名前。右に「プレビュー」（目のアイコン。フォルダでは「フォルダを開く」）と「ダウンロード」（フォルダでは「ZIPでダウンロード」）のボタン、右端に閉じるボタン |
| 上部 | 大きいアイコン。画像はサムネイルを表示します。クリックすると、1行目のボタンと同じくプレビューを開きます（フォルダは開きます） |
| 項目 | 保存場所・サイズ・作成日時・更新日時。お気に入りを有効にしていれば「お気に入り」も |

1行目のボタンは `features.preview`・`features.download` に従います。[`getEntryPermissions`](./entry-permissions.md) が拒否した操作のボタンは無効になり、拒否の理由をツールチップに表示します。上部のアイコンもクリックできなくなります。読み上げとツールチップでは、ボタンを「プレビュー」「ダウンロード」と伝えます。上部のアイコンはキーボードの移動順に含めず、読み上げからも除いています。同じ操作を1行目のボタンで行えるためです。

## 上部の表示

`renderDetailsMedia` は、上部の大きいアイコンの代わりに表示するReact要素を同期で返します。公開型は `ExplorerDetailsMediaRenderer`、引数の型は `ExplorerDetailsMediaContext` です。拡張子などを見て、ファイルの種類ごとに別の部品を返せます。

```tsx
<Explorer
  initialEntries={entries}
  readFile={readFile}
  renderDetailsMedia={({ entry, defaultPreview }) => {
    // PDFはページ送りできる独自の部品で表示します。
    if (entry.extension === "pdf") return <PdfPager entry={entry} readFile={readFile} />;
    // 画像はExplorerの表示部品をそのまま使います。
    if (["png", "jpg", "jpeg", "webp"].includes(entry.extension)) return defaultPreview;
    // ほかは標準のアイコンです。
    return null;
  }}
/>
```

`PdfPager` は親アプリが用意する部品のサンプルです。本体は `entry.source` から取得します。未保存のファイルは `source.kind === "local"` の `source.file`、保存済みのファイルは `source.id` を親の読み込み処理へ渡してください。

| 戻り値 | 表示 |
| --- | --- |
| React要素など | 上部に表示します。クリックでプレビューを開く動作は付けません。ページ送りなど、部品のクリックをそのまま使えます |
| `null` / `undefined` | 標準のアイコン |
| `false` | 上部を表示しません |

| context | 内容 |
| --- | --- |
| `entry` | `ExplorerItemInfo`。名前・`extension`・`path`・`source`・`attributes` などを持つコピーです |
| `defaultIcon` | 標準の大きいアイコン。`renderIcon` の結果を含みます |
| `defaultPreview` | Explorerに内蔵されたプレビューの表示部品（画像・PDF・テキスト・表・動画）。パネルの幅に合わせた大きさです。返した時だけファイルを読み込みます。`resolvePreviewSource` と `preview` の設定を使います。フォルダ、`features.preview: false`、プレビューを拒否したファイルでは `undefined` です |
| `allowPreview` | プレビューを開けるか（フォルダは開けるか） |
| `allowDownload` | ダウンロードできるか |

非同期の読み込みやHookを使う場合は、`renderDetailsMedia={context => <Media {...context} />}` のように部品を返し、その中で読み込みます。部品の中では、表示対象が変わった時やパネルを閉じた時に古い結果を表示しないようにしてください。関数が例外を投げた場合は、上部に「内容を表示できませんでした。」とエラーの詳細を表示し、項目はそのまま表示します。

## 項目

`getDetailsProperties` は、表示する項目の配列を返します。公開型は `ExplorerDetailsPropertyProvider`、引数の型は `ExplorerDetailsPropertyContext` です。返した順に表示します。標準の項目は `defaultProperties` で受け取るので、絞り込めば隠せ、前後に足せば追加できます。

```tsx
<Explorer
  initialEntries={entries}
  getDetailsProperties={({ entry, defaultProperties }) => [
    // 作成日時は表示しません。
    ...defaultProperties.filter(item => item.id !== "createdAt"),
    // 親アプリが attributes に持たせた値を表示します。
    { id: "updatedBy", label: "更新者", value: String(entry.attributes?.updatedBy ?? "—") },
  ]}
/>
```

| `ExplorerDetailsProperty` | 内容 |
| --- | --- |
| `id` | 一覧の中で重複しない文字列 |
| `label` | 左側に表示する名前。空にはできません |
| `value` | 文字列・数値・React要素・`null`。`null` は「—」と表示します。リンクやアイコン付きの表示はReact要素で返します |

標準の項目の `id`（`ExplorerDetailsPropertyId`）は次のとおりです。

| `id` | 表示名 | 値 |
| --- | --- | --- |
| `location` | 保存場所 | `rootLabel` から親フォルダまでを「 / 」でつないだもの |
| `size` | サイズ | ファイルのサイズ。フォルダは配下のファイルの合計 |
| `createdAt` | 作成日時 | 表示用に整えた日時 |
| `updatedAt` | 更新日時 | 表示用に整えた日時 |
| `favorite` | お気に入り | 「登録済み」「未登録」。`features.favorites` が有効な時だけ含みます |

関数は表示のたびに同期で呼ばれます。後から取得する値は、値にReact要素を入れ、その部品の中で取得してください。配列でない、`id` が重複している、`label` が空、値の型が違う、のいずれかに当たる場合や、関数が例外を投げた場合は、一部だけを表示せず、「詳細の項目を表示できませんでした。」とエラーの詳細を表示します。

## 中身全体の差し替え

`renderDetails` は、パネルの中身全体を差し替えます。公開型は `ExplorerDetailsRenderer`、引数の型は `ExplorerDetailsRenderContext` です。パネルの枠、閉じるボタン、読み上げ用のタイトル（項目の名前）はExplorerが表示します。

```tsx
<Explorer
  initialEntries={entries}
  renderDetails={({ entry, actions, defaultHeader, defaultMedia, defaultPropertyList }) => (
    <Tabs>
      <Tab label="詳細">{defaultHeader}{defaultMedia}{defaultPropertyList}</Tab>
      <Tab label="アクティビティ"><ActivityLog id={entry.id} /></Tab>
      {actions.open && (
        <button type="button" disabled={actions.open.disabled} title={actions.open.reason} onClick={actions.open.run}>
          {actions.open.label}
        </button>
      )}
    </Tabs>
  )}
/>
```

`Tabs`・`Tab`・`ActivityLog` は親アプリの部品のサンプルです。

| context | 内容 |
| --- | --- |
| `entry` | `ExplorerItemInfo` のコピー |
| `properties` | `getDetailsProperties` を反映した項目の配列 |
| `actions.open` | プレビュー（フォルダは「フォルダを開く」）。`features.preview` が無効なファイルにはありません |
| `actions.download` | ダウンロード。`features.download` が無効ならありません |
| `close()` | パネルを閉じます |
| `defaultHeader` | 名前と1行目のボタン |
| `defaultMedia` | `renderDetailsMedia` を反映した上部の表示。上部を隠した場合は `null` |
| `defaultPropertyList` | `getDetailsProperties` を反映した項目の一覧 |
| `defaultContent` | 標準の中身。上の3つを順に並べたもの |

`actions` の各操作（`ExplorerDetailsAction`）は `label`・`disabled`・`reason`・`run()` を持ちます。`reason` は権限で拒否された時の理由です。`disabled` の間、`run()` は何もしません。開く操作はパネルを閉じてから開きます。

`null` / `undefined` を返すと標準の中身、`false` を返すと何も表示しません。関数が例外を投げた場合は、「詳細を表示できませんでした。」とエラーの詳細を表示します。

## ほかの設定との関係

- 3つの関数は表示だけを変えます。保存データ・下書き・選択には影響しません。
- `entry` は表示のたびに作るコピーです。変更してもExplorerのデータは変わりません。
- `features.details: false` の時はパネルを開かないため、関数も呼びません。
- `ExplorerPopup` でも同じpropsを使えます。選択専用の `ExplorerPicker` / `ExplorerPickerDialog` は詳細パネルを表示しないため、受け取りません。
- パネルごと親アプリの画面で表示したい場合は、`features.details: false` にし、[右クリックメニュー](./context-menu.md)や[ヘッダー](./header-items.md)に独自の「詳細」を追加してください。
