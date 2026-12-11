# ファイル・フォルダごとの操作可否

[ドキュメント一覧](./README.md) / [編集許可・同時編集](./concurrency.md)

`getEntryPermissions` で、親が管理するロック状態や権限に応じて操作を禁止できます。結果は編集セッション中も使い回さず、操作の準備時と反映直前に確認します。GUI、ショートカット、ドラッグ＆ドロップ、表示中のExplorerの `ref` API、カスタムメニューが返した変更に共通の制御です。

フォルダに返した拒否は、既定でその配下すべてに適用します。フォルダ自体だけを保護する、直下への追加だけを禁止する、中の項目は固定してフォルダごとの操作だけを許可する、といったフォルダ単位の権限は、[拒否を適用する場面を絞る](#applies-to)方法で指定します。

拒否される操作は、[メニューとボタンでは無効にして表示](#display)します。

## ロック中のファイルを変更できなくする

```tsx
import Explorer, {
  type ExplorerEntry,
  type ExplorerEntryPermissionsResolver,
  type ExplorerSaveHandler,
} from "@likex/explorer";

type Lock = { ownerId: string; ownerName: string };

function Files({ entries, locks, userId, save }: {
  entries: readonly ExplorerEntry[];
  locks: Readonly<Record<string, Lock | undefined>>;
  userId: string;
  save: ExplorerSaveHandler;
}) {
  const getEntryPermissions: ExplorerEntryPermissionsResolver = entry => {
    if (entry.kind === "root") return;
    const lock = locks[entry.id];
    if (!lock || lock.ownerId === userId) return;

    const denied = {
      allowed: false,
      message: `${lock.ownerName}さんが編集中のため、変更できません。`,
    } as const;

    return {
      rename: denied,
      move: denied,
      delete: denied,
      overwrite: denied,
      favorite: denied,
      save: denied,
      // フォルダがロック対象の場合は、中への追加も禁止する。
      ...(entry.kind === "folder" ? {
        createFile: denied,
        createFolder: denied,
        upload: denied,
      } : {}),
    };
  };

  return <Explorer initialEntries={entries} onSave={save}
    getEntryPermissions={getEntryPermissions} />;
}
```

この例ではプレビュー・ダウンロード・コピーは許可したままです。親が `locks` を更新すると、次の操作は新しい設定で判定します。DBのロックキーとExplorerの `id` が異なる場合は、親で対応づけてください。`source.id` は本体の参照IDで、必ずしも項目IDと同じではありません。

## 型と判定結果

```ts
type ExplorerEntryOperation =
  | "preview" | "download" | "copy" | "move" | "rename" | "delete"
  | "favorite" | "overwrite" | "createFile" | "createFolder" | "upload"
  | "save";

type ExplorerEntryPermissionScope = "self" | "direct" | "destination" | "descendants";

type ExplorerEntryPermission = boolean | Readonly<{
  allowed: boolean;
  message?: string;
  // 拒否を適用する場面。省略するとすべての場面
  appliesTo?: readonly ExplorerEntryPermissionScope[];
}>;

type ExplorerEntryPermissions = Readonly<
  Partial<Record<ExplorerEntryOperation, ExplorerEntryPermission>>
>;

type ExplorerEntryPermissionTarget = ExplorerItemInfo | Readonly<{
  id: "root";
  kind: "root";
  path: "/";
}>;

type ExplorerEntryPermissionsResolver = (
  entry: ExplorerEntryPermissionTarget,
) => ExplorerEntryPermissions | undefined;
```

| 結果 | 扱い |
| --- | --- |
| コールバックを省略 / `undefined` / 対象操作のキーを省略 | 個別制限なし。既存の機能設定・読み取り専用・編集許可は引き続き適用します |
| `true` / `{ allowed: true }` | その項目の操作を許可 |
| `false` / `{ allowed: false }` | 操作を中止し、既定のエラーメッセージを表示 |
| `{ allowed: false, message: "承認待ちのため削除できません" }` | 操作を中止し、指定のメッセージを表示 |
| `{ allowed: false, appliesTo: ["self"] }` | 指定した場面に当たる場合だけ操作を中止。[拒否を適用する場面を絞る](#applies-to)を参照 |
| 不正な戻り値 / throw / Promise | 許可として扱わず、エラーで中止 |

判定は**同期関数**です。サーバーから取得した状態を親が保持し、この関数から返します。非同期通信・ロック取得・ロック延長はここでは行いません。操作の実行時に加えて、メニューやボタンを表示するときにも呼びます。複数回呼ばれるため、副作用のない関数にしてください。渡す項目情報は呼出時点のコピーです。

`true` を返しても、`features` の無効化やExplorer全体の `readOnly` を解除することはできません。個別制限のある操作は[メニューやボタンに残したまま無効にし](#display)、実行された場合はメッセージで伝えます。メニューから項目をなくす機能設定とは別です。

ファイル名とフォルダ名の変更可否を種類だけで分ける場合は、[`features.renameFiles` / `features.renameFolders`](./configuration.md#rename-by-kind) を使います。この設定は直接名前を変える項目だけを判定します。例えば `renameFolders: false` でも配下のファイル名は変更できます。一方、`getEntryPermissions` がフォルダに返す `rename: false` は配下にも継承され、フォルダの名前変更では子孫の許可も確認します。種類別設定を追加しても、この権限の継承規則は変わりません。

## 操作と確認対象

| 操作 | 主な確認対象 |
| --- | --- |
| `preview` | 開くファイル。内蔵・外部プレビュー共通 |
| `download` | ダウンロードするファイル、またはフォルダとその配下 |
| `copy` | コピー元と配下、コピー先。追加先には `createFile` / `createFolder` も適用 |
| `move` | 移動元と配下、移動先。切り取り時と貼り付け時にも確認 |
| `rename` | 名前変更する項目。フォルダならパスが変わる配下も確認 |
| `delete` | 削除する項目と配下 |
| `favorite` | 登録・解除する項目 |
| `createFile` / `createFolder` | 作成先フォルダ。ルートなら `{ id: "root", kind: "root", path: "/" }` |
| `upload` | 取込先と、既存フォルダへマージする場合の追加先 |
| `overwrite` | 同名アップロードで置き換える既存ファイル |
| `save` | 保存する差分の対象項目。保存直前に最新の許可で確認 |

各対象の祖先フォルダとルートにも同じ操作の制限を適用します。たとえばフォルダの `delete: false` は、そこへ移動して中のファイルだけを削除する操作にも適用します。配下へ及ぼしたくない拒否には [`appliesTo`](#applies-to) を指定します。複数選択やフォルダ操作で1件でも拒否された場合、その操作をまとめて中止し、許可された項目だけを部分適用しません。

アップロードの新規追加には、作成する種類に応じた `createFile` / `createFolder` の条件も適用します。上書き確認で許可していても、反映までに対象がロックされた場合は中止します。容量・拡張子などの `invalidFileBehavior: "skip"` は操作権限の拒否を無視する設定ではありません。

保存時は `save` に加え、保存差分から分かる作成・変更・削除の許可も再確認します。削除したフォルダの配下にあった項目は、そのフォルダと一緒に削除したものとして確認します。以前コピーした元ファイルの操作履歴を保存時に再実行する仕組みではありません。拒否時は `onSave` を呼ばず、下書きを保持します。変更の破棄・再読み込みは、拒否状態から回復できるよう個別制限の対象にしません。

[リンクフォルダ](./linked-folders.md)では、リンク自身を `entry.linked`、中の項目を `entry.linkId` で判別できます。リンクの中は、プレビューとファイル1つのダウンロードを除き、親アプリが `linkedFolders.operations` で引き受けた操作だけを許可します。`getEntryPermissions` の拒否はその設定より優先します。リンク自身のコピーとZIPダウンロードは許可できません。

<a id="applies-to"></a>

## フォルダ単位の権限：拒否を適用する場面を絞る

`appliesTo` のない拒否は、その項目自身、直下への追加、配下のすべてに適用します。ロックのように配下ごと止める用途は、この既定のままで足ります。`appliesTo` を指定すると、拒否を次の場面の一部に限定できます。

| `appliesTo` の値 | 拒否を適用する場面 |
| --- | --- |
| `"self"` | その項目自身を操作するとき。上位のフォルダごと操作され、その項目が対象に含まれるときも適用します |
| `"direct"` | その項目を指定して操作するときだけ。上位のフォルダごと操作され、その項目が一緒に名前変更・移動・コピー・削除・ダウンロードされるときには適用しません |
| `"destination"` | その項目を直接の作成先・取込先・移動先・コピー先にするとき |
| `"descendants"` | その項目より下の項目を操作するとき、または下のフォルダを追加先にするとき |

複数の値を指定すると、いずれかの場面に当たれば拒否します。`"self"`・`"destination"`・`"descendants"` をすべて指定すると、省略と同じです。`"direct"` は `"self"` の一部で、両方を指定すると `"self"` だけの指定と同じです。`allowed: true` では `appliesTo` を使いません。空の配列や上記以外の値は不正な戻り値として扱い、操作を中止します。

どの場面として確認するかは操作で決まります。

| 操作 | 確認する場面 |
| --- | --- |
| `createFile` / `createFolder` / `upload` | 追加先のフォルダを `"destination"`、その祖先を `"descendants"` として確認 |
| `move` / `copy` | 移動・コピーする項目とその配下を `"self"`、移動先・コピー先を `"destination"`、それぞれの祖先を `"descendants"` として確認 |
| 上記以外 | 対象の項目を `"self"`、その祖先を `"descendants"` として確認。フォルダの名前変更・削除・ダウンロードでは配下の項目も `"self"` |

`"direct"` として確認するのは、操作で指定した項目だけです。フォルダを操作したときの配下の項目は `"self"` には当たりますが、`"direct"` には当たりません。複数の項目を指定した操作では、指定した項目すべてを `"direct"` として確認します。フォルダとその中の項目を同時に指定した場合も同じです。`favorite`・`overwrite`・`preview`・`save` は項目ごとの操作のため、`"direct"` と `"self"` に違いはありません。

### フォルダ自体は固定し、中身は自由にする

```tsx
import type { ExplorerEntryPermission, ExplorerEntryPermissionsResolver } from "@likex/explorer";

// fixedFolderIds: 構成を固定するフォルダのID。親アプリが管理します。
function protectFolders(fixedFolderIds: ReadonlySet<string>): ExplorerEntryPermissionsResolver {
  const fixed: ExplorerEntryPermission = {
    allowed: false,
    message: "このフォルダは固定されているため、変更できません。",
    appliesTo: ["self"],
  };
  return entry => fixedFolderIds.has(entry.id)
    ? { rename: fixed, move: fixed, delete: fixed }
    : undefined;
}
```

固定したフォルダの名前変更・移動・削除を拒否します。中のファイルや下位フォルダの操作と、固定したフォルダへの作成・アップロード・移動・コピーは制限しません。固定したフォルダを含む上位フォルダの名前変更・移動・削除は、固定したフォルダのパスも変わるため拒否します。

<a id="synced-folder"></a>

### 中の項目は固定し、フォルダごとの操作は許可する

外部の保存先から取り込んだフォルダのように、中身は取り込み元のままにし、フォルダの名前と置き場所は親アプリ側で決める場合の指定です。中の項目に `appliesTo: ["direct"]` の拒否を返します。

```tsx
import type { ExplorerEntry, ExplorerEntryPermission, ExplorerEntryPermissionsResolver } from "@likex/explorer";

// entries: 親アプリが保存先から読み込んだ一覧
// syncedFolderIds: 外部の保存先と同期しているフォルダのID。親アプリが管理します。
function protectSyncedContents(
  entries: readonly ExplorerEntry[],
  syncedFolderIds: ReadonlySet<string>,
): ExplorerEntryPermissionsResolver {
  const parents = new Map(entries.map(entry => [entry.id, entry.parent]));
  const insideSynced = (id: string): boolean => {
    for (let at = parents.get(id); at && at !== "root"; at = parents.get(at)) {
      if (syncedFolderIds.has(at)) return true;
    }
    return false;
  };

  const message = "同期元で管理されているため、変更できません。";
  const own: ExplorerEntryPermission = { allowed: false, message, appliesTo: ["direct"] };
  const into: ExplorerEntryPermission = { allowed: false, message, appliesTo: ["destination"] };

  return entry => {
    if (entry.kind === "root") return;
    const inside = insideSynced(entry.id);
    if (!inside && !syncedFolderIds.has(entry.id)) return;
    return {
      // 中の項目は、個別には名前変更・移動・削除・置き換えをさせない。
      ...(inside ? { rename: own, delete: own, overwrite: own, move: own } : {}),
      // 同期しているフォルダとその下位フォルダには、追加も移動もさせない。
      ...(entry.kind === "folder" ? {
        createFile: into, createFolder: into, upload: into, copy: into,
        move: inside ? { allowed: false, message, appliesTo: ["direct", "destination"] } : into,
      } : {}),
    };
  };
}
```

同期しているフォルダ自体は、名前変更・移動・削除ができます。移動と削除では、中の項目も一緒に移動・削除します。中のファイルと下位フォルダは、個別の名前変更・移動・削除と、同名アップロードでの置き換えを拒否します。プレビュー・ダウンロードと、ほかのフォルダへのコピーは許可したままです。

- フォルダ自体の移動や削除も禁止する場合は、同期しているフォルダに `appliesTo: ["self"]` の拒否を追加します。名前変更だけを許可する、といった組み合わせにできます。
- `"direct"` だけの拒否は、上位のフォルダごとの操作を止めません。たとえば `delete` だけを `"direct"` で拒否した項目は、別のフォルダへ移動してからそのフォルダを削除できます。この変更は保存時の確認で拒否され、下書きが残ります。編集中から止めるには、この例のように `move` も拒否します。
- 保存時は、保存前の一覧を基準に確認します。保存前に入っていたフォルダも削除されている項目だけを、フォルダと一緒に削除したものとして扱います。
- [フォルダ単位の遅延読み込み](./folder-loading.md)では、フォルダの名前変更・移動の前に配下の取得が必要です。同期しているフォルダを読み込まずに名前変更・移動させるには、`folderLoading.canRenameAndMoveUnloaded` で[そのフォルダを指定](./folder-loading.md#rename-move-unloaded)します。

### 最上位への追加だけを禁止する

```tsx
import type { ExplorerEntryPermission, ExplorerEntryPermissionsResolver } from "@likex/explorer";

function restrictTopLevel(isAdmin: boolean): ExplorerEntryPermissionsResolver {
  const adminOnly: ExplorerEntryPermission = {
    allowed: false,
    message: "最上位には管理者だけが追加できます。",
    appliesTo: ["destination"],
  };
  return entry => entry.kind === "root" && !isAdmin
    ? { createFile: adminOnly, createFolder: adminOnly, upload: adminOnly, move: adminOnly }
    : undefined;
}
```

ルート直下への作成・アップロード・移動を拒否し、下位のフォルダへの追加は制限しません。ルート直下へのコピーは新しい項目の追加になるため、`createFile` / `createFolder` の拒否で止まります。すでに最上位にある項目の名前変更・削除・移動も禁止する場合は、`entry.parent === "root"` の項目に `appliesTo: ["self"]` の拒否を返します。

### 閲覧のみのフォルダの中に、編集できるフォルダを置く

上位より下位の権限を広くする場合は、どの設定が下位へ及ぶかを親アプリが決め、項目ごとの結果を `"descendants"` を含めずに返します。次の例は、フォルダごとの設定を親アプリが保持し、設定のない項目はいちばん近い上位フォルダの設定に従う規則です。

```tsx
import Explorer, {
  type ExplorerEntry,
  type ExplorerEntryPermission,
  type ExplorerEntryPermissionsResolver,
  type ExplorerSaveHandler,
} from "@likex/explorer";

type Access = "edit" | "view";

function Files({ entries, folderAccess, save }: {
  // 親アプリが保存先から読み込んだ一覧と、フォルダIDごとの設定
  entries: readonly ExplorerEntry[];
  folderAccess: Readonly<Record<string, Access | undefined>>;
  save: ExplorerSaveHandler;
}) {
  const parents = new Map(entries.map(entry => [entry.id, entry.parent]));
  const accessOf = (id: string): Access => {
    for (let at: string | undefined = id; at && at !== "root"; at = parents.get(at)) {
      const access = folderAccess[at];
      if (access) return access;
    }
    return "edit";
  };

  const getEntryPermissions: ExplorerEntryPermissionsResolver = entry => {
    // 下書きで追加したばかりの項目は、追加先のフォルダの確認で制御する。
    if (entry.kind === "root" || !parents.has(entry.id)) return;
    if (accessOf(entry.id) === "edit") return;

    const message = "このフォルダは閲覧のみです。";
    const own: ExplorerEntryPermission = { allowed: false, message, appliesTo: ["self"] };
    const into: ExplorerEntryPermission = { allowed: false, message, appliesTo: ["destination"] };
    return {
      rename: own,
      delete: own,
      overwrite: own,
      move: { allowed: false, message, appliesTo: ["self", "destination"] },
      copy: into,
      createFile: into,
      createFolder: into,
      upload: into,
    };
  };

  return <Explorer initialEntries={entries} onSave={save}
    getEntryPermissions={getEntryPermissions} />;
}
```

`folderAccess` が `{ 共有: "view", 案件A: "edit" }`（案件Aは共有の下位）の場合、「共有」とその直下のファイルは変更・追加・移動を拒否し、「案件A」の中は自由に編集できます。閲覧のみの項目も、プレビュー・ダウンロードと、編集できるフォルダへのコピーは許可したままです。

- 下書きで作成・アップロードした項目は、保存して親アプリがIDを受け取るまで個別の設定を持ちません。この例では追加先のフォルダで止めるため、閲覧のみのフォルダには新しい項目を作成も移動もできません。
- 親アプリが設定を変更すると、次の操作と保存時の確認から新しい設定で判定します。許可が取り消された変更を含む保存は `onSave` を呼ばずに中止し、下書きを保持します。
- 拒否する操作は、[メニューとボタンでは無効にして表示](#display)します。

<a id="display"></a>

## メニューとボタンでの表示

拒否される操作は、メニューやボタンに残したまま無効（グレーアウト）にします。

| 表示 | 無効にする条件 |
| --- | --- |
| 切り取り、移動先を選択 | 対象とその配下の `move` |
| コピー、コピー先を選択 | 対象とその配下の `copy` |
| 名前の変更 | 対象とその配下の `rename` |
| 削除 | 対象とその配下の `delete` |
| お気に入りの登録・解除 | 対象の `favorite` |
| ダウンロード | 対象とその配下の `download` |
| ファイルの「開く」、詳細パネルの「プレビュー」 | 対象の `preview` |
| 新しいファイル、新しいフォルダ | 表示中のフォルダの `createFile` / `createFolder` |
| ファイル・フォルダの追加（アップロード） | 表示中のフォルダの `upload` |
| 貼り付け | 切り取り・コピーした項目、または貼り付け先の `move` / `copy` |

対象は、それぞれのメニューやボタンが実行時に操作する項目です。ツールバー、「その他の操作」メニュー、項目とサイドバーのフォルダの右クリックメニュー、行の操作メニュー、一覧の余白のメニュー、お気に入りボタン、詳細パネル、プレビューのダウンロードボタンに共通です。

- 無効にするのは、実行すると必ず拒否される操作だけです。`createFile` だけを拒否したフォルダでは、同名ファイルの置き換えができるためアップロードは有効のままにし、新規の追加は実行時に拒否します。
- ボタンには拒否の `message` を `title` として設定します。メニュー項目は無効表示だけです。
- 空のフォルダの追加ボタンと [`renderEmptyState`](./empty-state.md) の `actions` からは、拒否される追加を省きます。
- 配下の項目が `appliesTo: ["direct"]` だけで拒否している操作は、フォルダに対しては有効のままです。
- ショートカット、ドラッグ＆ドロップ、`ref` API、移動先・コピー先を選ぶダイアログで選んだ移動先は、実行時に確認してメッセージで伝えます。

表示のための確認は、一覧・選択・切り取りやコピーをした項目・表示中のフォルダが変わったときと、親がExplorerを再レンダーしたときに行います。親が保持する権限の状態を変えたときは、Reactの更新として通知してください。操作の実行時には、表示とは別に最新の状態で確認します。

表示のために調べる項目数には上限があります。対象とその上位フォルダは必ず調べ、配下は1回の確認につき2,000項目までです。2,000項目を超えて選択した場合は、先頭の2,000項目を調べます。調べなかった範囲だけに拒否がある操作は有効のまま表示し、実行時に拒否します。

## エラーの表示と外部プレビュー

エラーは通常の通知領域、または現在の操作ダイアログ・名前変更欄のエラーとして表示します。拒否された操作の成功通知や変更通知は出しません。

`download` が拒否されたファイルのプレビューでは、[`renderPreview`](./previews.md) に渡す `allowDownload` も `false` にします。

`preview` が拒否された場合は `onPreviewRequest` を呼びません。`ref.previewFile()` / `showFile(..., { mode: "preview" })` では `code: "permission-denied"` の失敗結果を返します。選択だけの操作、フォルダ移動、検索、サムネイル表示はこの `preview` の制限には含みません。

内蔵プレビューダイアログは表示中も再レンダーごとに現在の許可を確認します。親から権限・祖先フォルダの状態を更新して拒否になった場合は内容を取り外して閉じ、読み込み中の結果も表示しません。メイン画面と切り離したウィンドウに共通で、後から許可を戻しても自動では開き直しません。権限の変更は親からReactの更新として通知してください。

すでに開いた親のカード・ダイアログ・別タブを閉じる処理や、親のエディターでの編集禁止は親側の責務です。カスタムメニューが返した変更プランは同じ制限に従いますが、利用側のハンドラーが独自に送信する通信や外部処理をExplorerが取り消すことはできません。

## 編集セッション・サーバーとの分担

| 入口 | 役割 |
| --- | --- |
| `onEditRequest` | Explorer全体の編集セッションを開始する許可。最初の変更時に呼ぶ非同期処理にも対応 |
| `getEntryPermissions` | 毎回の操作で、親が保持する最新の項目別ルールを確認 |
| `onSave` | 保存時のサーバー認可、ロック所有者・期限、バージョンの検証と永続化 |
| `processingEntryIds` | くるくるの表示だけ。操作禁止は `getEntryPermissions` で別に指定 |

個別制限はクライアント上の操作制御です。別ユーザーとの厳密な排他は、サーバーでロック取得・更新を一体として行い、保存時にも検証します。ロック状態の取得待ちを許可とみなしたくない場合は、親が取得完了まで対象操作を拒否してください。

## 画面なしのAPI

`useExplorerDraft` は同じ `getEntryPermissions` を受け取り、`apply`・`add`・`addAsync`・保存でも確認します。

`@likex/explorer/model` の純粋な `applyAction` 等にはホストの認証状態を持たせません。画面なしで同じ条件を使う場合は、公開ヘルパーで明示的に検証できます。

```ts
import {
  assertExplorerEntryPermissions,
  checksForExplorerAction,
  applyAction,
  type ExplorerAction,
} from "@likex/explorer/model";

const action: ExplorerAction = { action: "delete", ids: ["file-a"] };
assertExplorerEntryPermissions(
  snapshot.entries,
  checksForExplorerAction(snapshot.entries, action),
  getEntryPermissions,
);
const next = applyAction(snapshot, action);
```

拒否は `ExplorerOperationDeniedError` で識別でき、`entryId`・`operation`・`message` を取得できます。`checksForExplorerChanges(before, after)` は項目配列の差分から作成・変更・削除の確認対象を求めます。ヘルパー自身は保存・通信・通知・モデル変更を行いません。

### 拒否される操作を事前に調べる

独自のツールバーやメニューで操作を無効にする場合は、`findExplorerEntryPermissionDenials` で、例外を投げずに確認できます。確認対象に含めた操作のうち拒否されるものを、最初の拒否（`entryId`・`operation`・`message`）とともに返します。許可される操作はキーに含みません。項目ごとの判定は、操作の数によらず1回です。

```ts
import {
  checksForExplorerAction,
  findExplorerEntryPermissionDenials,
} from "@likex/explorer/model";

const ids = ["folder-a"];
const refused = findExplorerEntryPermissionDenials(
  snapshot.entries,
  [
    ...checksForExplorerAction(snapshot.entries, { action: "delete", ids }),
    ...checksForExplorerAction(snapshot.entries, { action: "rename", ids }),
  ],
  getEntryPermissions,
  { maxEntriesBelow: 2000 },
);

const deleteDisabled = Boolean(refused.delete);
const deleteReason = refused.delete?.message;
```

`maxEntriesBelow` を指定すると、確認対象のフォルダの配下を調べる数をその値までに抑えます。大きなフォルダを表示するたびに確認する場合の指定で、見つかった拒否は確実ですが、調べなかった範囲に拒否が残る場合があります。省略するとすべて調べます。存在しない項目や未対応の操作を指定した場合は、`assertExplorerEntryPermissions` と同じく例外を投げます。結果は表示のためのもので、操作の実行前には `assertExplorerEntryPermissions` で確認してください。

### 確認対象の形

確認対象は `{ id, operation, recursive?, destination? }` の配列です。`checksForExplorerAction` と `checksForExplorerChanges` は、移動先・コピー先の確認に `destination: true` を付けて返します。確認対象を自分で組み立てる場合も、移動先・コピー先には `{ id: 移動先のID, operation: "move", destination: true }` のように指定してください。省略すると、移動・コピーする項目自身（`"self"`）として確認します。`createFile` / `createFolder` / `upload` は指定がなくても追加先として確認します。

`recursive: true` を付けた確認対象は、`id` の項目を操作で指定した項目（`"direct"`）、その配下を一緒に操作される項目として確認します。`checksForExplorerChanges` は、削除されたフォルダを1件の確認対象として返します。`before` でその配下にあった項目は、この確認対象に含まれます。
