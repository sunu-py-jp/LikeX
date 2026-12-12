import { packageRoot } from './test-paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { act, createElement as h, StrictMode } from 'react';
import { create } from 'react-test-renderer';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const output = await build({ absWorkingDir: packageRoot, stdin: { contents: `
  export { useExplorerController } from './src/state/use-explorer-controller.ts';
  export { ExplorerProvider } from './src/state/explorer-context.tsx';
  export { ExplorerHeader } from './src/ui/explorer-header.tsx';
  export { ExplorerFileList } from './src/ui/explorer-file-list.tsx';
  export { ExplorerSidebar } from './src/ui/explorer-sidebar.tsx';
  export { ExplorerDialogs } from './src/ui/explorer-dialogs.tsx';
`, resolveDir: packageRoot, sourcefile: 'explorer-entry-permission-ui.tsx' }, bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{ name: 'shared-react-and-transparent-overlays', setup(builder) {
    builder.onResolve({ filter: /^(react|lucide-react)(\/.*)?$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
    builder.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'portal', namespace: 'entry-permission-ui' }));
    builder.onResolve({ filter: /^radix-ui$/ }, () => ({ path: 'radix', namespace: 'entry-permission-ui' }));
    builder.onLoad({ filter: /.*/, namespace: 'entry-permission-ui' }, ({ path }) => ({ resolveDir: packageRoot, loader: 'tsx', contents: path === 'portal'
      ? 'export const createPortal = children => children;'
      : `import { createElement, cloneElement, isValidElement } from 'react';
        function family(kind) {
          return Object.fromEntries(['Root', 'Provider', 'Portal', 'Trigger', 'Content', 'Item', 'Separator', 'ItemIndicator',
            'RadioGroup', 'RadioItem', 'CheckboxItem', 'Title', 'Description', 'Close', 'Overlay', 'Cancel', 'Action'].map(part => [part,
            ({ children, asChild, ...props }) => {
              if (part === 'Root' && ['dialog', 'alert'].includes(kind) && props.open === false) return null;
              if (['Provider', 'Portal'].includes(part)) return children;
              if (asChild && isValidElement(children)) return cloneElement(children, props);
              return createElement('mock-' + kind + '-' + part.toLowerCase(), props, children);
            }
          ]));
        }
        export const Tooltip = family('tooltip'), DropdownMenu = family('dropdown'), ContextMenu = family('context'),
          Dialog = family('dialog'), AlertDialog = family('alert');`,
    }));
  } }],
});
const { useExplorerController, ExplorerProvider, ExplorerHeader, ExplorerFileList, ExplorerSidebar, ExplorerDialogs } = await import(
  `data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text + '\n//# sourceURL=explorer-entry-permission-ui.mjs').toString('base64')}`);
const change = async callback => { await act(async () => { await callback(); }); };
const entry = (id, name, kind = 'file', parent = 'root') => ({ id, name, parent, kind, size: kind === 'file' ? 4 : 0,
  mime: kind === 'file' ? 'text/plain' : '', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null,
  createdAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:00:00Z', favorite: 0 });
const initialEntries = () => [entry('file', 'Readme.txt'), entry('locked', 'Locked.txt'), entry('folder', 'Documents', 'folder'),
  entry('fixed', 'Fixed', 'folder'), entry('closed', 'Closed', 'folder'), entry('inside', 'Inside.txt', 'file', 'fixed')];
const own = { allowed: false, appliesTo: ['self'] }, into = { allowed: false, appliesTo: ['destination'] };
const rules = target => ({
  locked: { preview: false, download: false, copy: false, move: false, rename: false, delete: { allowed: false, message: '保管期間中です' }, favorite: false },
  fixed: { rename: own, move: own, delete: own },
  closed: { createFile: false, createFolder: false, upload: false, move: into, copy: into },
})[target.id];

async function mount(t, supplied = {}) {
  let controller, renderer;
  let props = { initialEntries: initialEntries(), onSave() {}, ui: { thumbnails: false }, getEntryPermissions: rules, ...supplied };
  function App() {
    controller = useExplorerController(props);
    return h(ExplorerProvider, { value: controller }, h(ExplorerHeader), h(ExplorerSidebar), h(ExplorerFileList), h(ExplorerDialogs));
  }
  await change(() => { renderer = create(h(StrictMode, null, h(App))); });
  t.after(async () => { await change(() => renderer.unmount()); });
  return { get current() { return controller; }, get root() { return renderer.root; },
    async update(patch) { props = { ...props, ...patch }; await change(() => renderer.update(h(StrictMode, null, h(App)))); },
  };
}

const textOf = node => typeof node === 'string' ? node : (node?.children ?? []).map(textOf).join('');
const label = node => node.children.filter(child => typeof child === 'string').join('') || textOf(node);
const toolbar = (view, name) => view.root.findAll(node => node.type === 'button' && node.props['aria-label'] === name)[0];
const menuOf = (view, trigger) => view.root.findAllByType('mock-dropdown-root').find(node =>
  node.findAll(child => child.type === 'button' && trigger(child)).length > 0);
const more = view => menuOf(view, button => button.props['aria-label'] === 'その他の操作');
const upload = view => menuOf(view, button => textOf(button).includes('を追加'));
const uploadButton = view => upload(view).findAll(node => node.type === 'button')[0];
const rowMenu = (view, name) => menuOf(view, button => button.props['aria-label'] === `${name}の操作`);
const contextMenu = (view, id, tree = false) => {
  let node = view.root.findAll(child => typeof child.type === 'string' &&
    child.props[tree ? 'data-explorer-tree-entry' : 'data-explorer-entry-id'] === id)[0];
  while (node && node.type !== 'mock-context-root') node = node.parent;
  return node;
};
const background = view => view.root.findAll(node => node.type === 'mock-context-content' && 'data-explorer-background-menu' in node.props)[0];
// The background menu acts on the folder that is displayed when it opens.
const openBackground = async view => {
  let node = background(view);
  while (node.type !== 'mock-context-root') node = node.parent;
  await change(() => node.props.onOpenChange(true));
};
const item = (menu, name) => {
  // A row's context menu contains the row, and with it the items of that row's own actions menu.
  const type = menu.type.startsWith('mock-context') ? 'mock-context-item' : 'mock-dropdown-item';
  const found = menu.findAll(node => node.type === type && label(node) === name);
  assert.equal(found.length, 1, `${name} appears once`);
  return found[0];
};
const off = (menu, name) => Boolean(item(menu, name).props.disabled);
const disabledIn = (menu, names) => Object.fromEntries(names.map(name => [name, off(menu, name)]));
const all = (names, value) => Object.fromEntries(names.map(name => [name, value]));
const star = (view, id) => view.root.findAll(node => typeof node.type === 'string' && node.props['data-explorer-entry-id'] === id)[0]
  .findAll(node => node.type === 'button' && /お気に入り/.test(node.props['aria-label'] ?? ''))[0];

const toolbarNames = ['切り取り', 'コピー', '名前の変更', '削除'];
const moreNames = ['切り取り', 'コピー', '名前の変更', '移動先を選択', 'コピー先を選択', 'お気に入りを切り替え', 'ダウンロード', '削除'];
const entryNames = ['開く', 'コピー', '切り取り', '移動先を選択', 'コピー先を選択', '名前を変更', 'お気に入りに追加', 'ダウンロード', '削除'];
const toolbarState = view => Object.fromEntries(toolbarNames.map(name => [name, Boolean(toolbar(view, name).props.disabled)]));

test('the toolbar and its menu disable what the host refuses for the selection', async t => {
  const view = await mount(t);
  await change(() => view.current.setSelected(['file']));
  assert.deepEqual(toolbarState(view), all(toolbarNames, false));
  assert.deepEqual(disabledIn(more(view), moreNames), all(moreNames, false));
  assert.equal(toolbar(view, '削除').props.title, undefined);

  await change(() => view.current.setSelected(['locked']));
  assert.deepEqual(toolbarState(view), all(toolbarNames, true));
  assert.deepEqual(disabledIn(more(view), moreNames), all(moreNames, true));
  assert.equal(off(more(view), '詳細情報'), false, 'operations without a permission stay available');
  assert.equal(toolbar(view, '削除').props.title, '保管期間中です', 'the reason is available on the disabled button');
  assert.equal(toolbar(view, 'コピー').props.title, '「Locked.txt」のコピーは許可されていません');

  await change(() => view.current.setSelected(['file', 'locked']));
  assert.deepEqual(toolbarState(view), all(toolbarNames, true), 'one refused entry stops the operation for the whole selection');

  await change(() => view.current.setSelected(['fixed']));
  assert.deepEqual(toolbarState(view), { 切り取り: true, コピー: false, 名前の変更: true, 削除: true });
  assert.deepEqual(disabledIn(more(view), ['移動先を選択', 'コピー先を選択', 'お気に入りを切り替え']),
    { 移動先を選択: true, コピー先を選択: false, お気に入りを切り替え: false });
});

test('entry menus in the list, the row actions and the tree disable refused operations', async t => {
  const view = await mount(t);
  for (const menu of [contextMenu(view, 'locked'), rowMenu(view, 'Locked.txt')]) {
    assert.deepEqual(disabledIn(menu, entryNames), all(entryNames, true));
    assert.equal(off(menu, '詳細を表示'), false);
  }
  for (const menu of [contextMenu(view, 'file'), rowMenu(view, 'Readme.txt')])
    assert.deepEqual(disabledIn(menu, entryNames), all(entryNames, false));
  const fixed = { 開く: false, コピー: false, 切り取り: true, 移動先を選択: true, コピー先を選択: false, 名前を変更: true, 削除: true };
  for (const menu of [contextMenu(view, 'fixed'), contextMenu(view, 'fixed', true), rowMenu(view, 'Fixed')])
    assert.deepEqual(disabledIn(menu, Object.keys(fixed)), fixed);
  assert.deepEqual(disabledIn(contextMenu(view, 'folder', true), ['切り取り', '名前を変更', '削除']),
    { 切り取り: false, 名前を変更: false, 削除: false });
});

test('a folder keeps its operations when what it holds refuses only being named itself', async t => {
  const named = { allowed: false, message: '同期元で管理されています', appliesTo: ['direct'] };
  const view = await mount(t, { getEntryPermissions: target => target.id === 'inside' ? { rename: named, move: named, delete: named } : undefined });
  const whole = { 切り取り: false, 移動先を選択: false, 名前を変更: false, 削除: false };
  await change(() => view.current.setSelected(['fixed']));
  assert.deepEqual(toolbarState(view), all(toolbarNames, false));
  const inMore = ['切り取り', '名前の変更', '移動先を選択', '削除'];
  assert.deepEqual(disabledIn(more(view), inMore), all(inMore, false));
  for (const menu of [contextMenu(view, 'fixed'), contextMenu(view, 'fixed', true), rowMenu(view, 'Fixed')])
    assert.deepEqual(disabledIn(menu, Object.keys(whole)), whole);

  await change(() => view.current.navigate('fixed'));
  const held = { 開く: false, コピー: false, 切り取り: true, 移動先を選択: true, コピー先を選択: false, 名前を変更: true, 削除: true };
  for (const menu of [contextMenu(view, 'inside'), rowMenu(view, 'Inside.txt')])
    assert.deepEqual(disabledIn(menu, Object.keys(held)), held);
  await change(() => view.current.setSelected(['inside']));
  assert.deepEqual(toolbarState(view), { 切り取り: true, コピー: false, 名前の変更: true, 削除: true });
  assert.equal(toolbar(view, '削除').props.title, '同期元で管理されています');
  await change(() => {
    assert.equal(view.current.startRename(['inside']), false);
    assert.equal(view.current.act('delete', ['inside']), false);
    assert.equal(view.current.copyToClipboard('move', ['inside']), false);
  });
  assert.equal(view.current.dirty, false);
  // The folder is removed as a whole, and what it holds with it.
  await change(() => { assert.equal(view.current.act('delete', ['fixed']), true); });
  assert.deepEqual(view.current.entries.filter(item => item.id === 'fixed' || item.id === 'inside'), []);
});

test('a context menu on a selected row answers for the whole selection', async t => {
  const view = await mount(t);
  await change(() => view.current.setSelected(['file', 'locked']));
  assert.deepEqual(disabledIn(contextMenu(view, 'file'), ['コピー', '切り取り', '削除', 'お気に入りに追加', 'ダウンロード', '開く']),
    { コピー: true, 切り取り: true, 削除: true, お気に入りに追加: false, ダウンロード: false, 開く: false });
  assert.deepEqual(disabledIn(rowMenu(view, 'Readme.txt'), ['コピー', '切り取り', '削除']), { コピー: false, 切り取り: false, 削除: false },
    'the row actions act on their own row');
});

test('the favorite button of a row follows the permission of that row', async t => {
  const view = await mount(t);
  assert.equal(Boolean(star(view, 'locked').props.disabled), true);
  assert.equal(Boolean(star(view, 'file').props.disabled), false);
  assert.equal(Boolean(star(view, 'fixed').props.disabled), false);
});

test('adding and pasting are disabled where the displayed folder refuses them', async t => {
  const view = await mount(t);
  const adding = ['新しいファイル', '新しいフォルダ', 'ファイルをアップロード', 'フォルダをアップロード'];
  assert.deepEqual(disabledIn(background(view), adding), all(adding, false));
  assert.equal(Boolean(uploadButton(view).props.disabled), false);

  await change(() => view.current.navigate('closed'));
  await openBackground(view);
  assert.deepEqual(disabledIn(background(view), adding), all(adding, true));
  assert.equal(uploadButton(view).props.disabled, true);
  assert.equal(uploadButton(view).props.title, '「Closed」のアップロードは許可されていません');
  assert.deepEqual(view.current.emptyStateActions, {}, 'an empty folder offers no addition that would be refused');
  let open = false;
  await view.update({ getEntryPermissions: target => open ? undefined : rules(target) });
  assert.deepEqual(view.current.emptyStateActions, {});
  open = true;
  await view.update({});
  assert.deepEqual(Object.keys(view.current.emptyStateActions).sort(), ['addFiles', 'addFolders', 'createFolder'],
    'the same resolver is asked again when the host renders');
  await view.update({ getEntryPermissions: rules });

  const show = async id => { await change(() => view.current.navigate(id)); await openBackground(view); };
  await show('root');
  await change(() => view.current.copyToClipboard('move', ['file']));
  const pasting = () => [Boolean(toolbar(view, '貼り付け').props.disabled), off(more(view), '貼り付け'), off(background(view), '貼り付け')];
  assert.deepEqual(pasting(), [false, false, false]);
  await show('closed');
  assert.deepEqual(pasting(), [true, true, true]);
  assert.equal(toolbar(view, '貼り付け').props.title, '「Closed」の移動は許可されていません');
  await show('fixed');
  assert.deepEqual(pasting(), [false, false, false], 'a folder fixed only as itself still receives entries');
  assert.deepEqual(disabledIn(background(view), adding), all(adding, false));
});

test('uploading stays available where only new files are refused', async t => {
  const view = await mount(t, { getEntryPermissions: target => target.kind === 'root' ? { createFile: false } : undefined });
  assert.deepEqual(disabledIn(background(view), ['新しいファイル', '新しいフォルダ', 'ファイルをアップロード']),
    { 新しいファイル: true, 新しいフォルダ: false, ファイルをアップロード: false });
  assert.equal(Boolean(uploadButton(view).props.disabled), false);
});

test('what is disabled follows the resolver the host passes now', async t => {
  const view = await mount(t);
  await change(() => view.current.setSelected(['locked']));
  assert.equal(toolbar(view, '削除').props.disabled, true);
  await view.update({ getEntryPermissions: () => undefined });
  assert.deepEqual(toolbarState(view), all(toolbarNames, false));
  assert.deepEqual(disabledIn(contextMenu(view, 'locked'), entryNames), all(entryNames, false));
  assert.equal(Boolean(star(view, 'locked').props.disabled), false);
  await view.update({ getEntryPermissions: target => target.id === 'file' ? { rename: false } : undefined });
  assert.equal(off(contextMenu(view, 'file'), '名前を変更'), true);
  await view.update({ getEntryPermissions: undefined });
  assert.equal(off(contextMenu(view, 'file'), '名前を変更'), false);
});

test('the same resolver is asked again whenever the host renders, as an open preview is', async t => {
  let locked = true;
  const view = await mount(t, { getEntryPermissions: target => target.id === 'file' && locked ? { delete: false, favorite: false } : undefined });
  await change(() => view.current.setSelected(['file']));
  assert.equal(toolbar(view, '削除').props.disabled, true);
  assert.equal(star(view, 'file').props.disabled, true);
  locked = false;
  await view.update({});
  assert.equal(Boolean(toolbar(view, '削除').props.disabled), false);
  assert.equal(Boolean(star(view, 'file').props.disabled), false);
  assert.equal(off(contextMenu(view, 'file'), '削除'), false);
});

test('an operation shown as disabled is refused when it is run another way', async t => {
  const view = await mount(t);
  await change(() => {
    assert.equal(view.current.copyToClipboard('copy', ['locked']), false);
    assert.equal(view.current.copyToClipboard('move', ['fixed']), false);
    assert.equal(view.current.startRename(['locked']), false);
    assert.equal(view.current.act('favorite', ['locked']), false);
    assert.equal(view.current.act('delete', ['fixed']), false);
  });
  assert.equal(view.current.clipboard, null);
  assert.equal(view.current.dirty, false);
});

const dialogButton = (view, name) => view.root.findAll(node => node.type === 'button' && textOf(node) === name)[0];

test('the details panel disables the preview and download the host refuses', async t => {
  const view = await mount(t);
  // The panel's actions are icon buttons beside the name, named for readers and tooltips.
  const action = name => view.root.findAll(node => node.props['data-explorer-details-header'] !== undefined)[0]
    .findAll(node => node.type === 'button' && node.props['aria-label'] === name)[0];
  await change(() => view.current.setDetailId('locked'));
  assert.equal(action('プレビュー').props.disabled, true);
  assert.equal(action('プレビュー').props.title, '「Locked.txt」のプレビューは許可されていません');
  assert.equal(action('ダウンロード').props.disabled, true);
  await change(() => view.current.setDetailId('file'));
  assert.equal(action('プレビュー').props.disabled, false);
  assert.equal(action('ダウンロード').props.disabled, false);
  await change(() => view.current.setDetailId('fixed'));
  assert.equal(action('フォルダを開く').props.disabled, false, 'opening a folder is navigation');
});

test('an open preview does not offer a download the host refuses', async t => {
  const rules = target => target.id === 'file' ? { download: false } : undefined;
  const view = await mount(t, { getEntryPermissions: rules, readFile: async () => new Blob(['text']),
    renderPreview: ({ allowDownload }) => h('output', { 'data-allow-download': String(allowDownload) }) });
  await change(() => view.current.openEntry(view.current.entries.find(item => item.id === 'file')));
  assert.equal(view.current.preview?.id, 'file');
  assert.equal(dialogButton(view, 'ダウンロード').props.disabled, true);
  assert.equal(view.root.findByType('output').props['data-allow-download'], 'false');
  await view.update({ getEntryPermissions: () => undefined });
  assert.equal(dialogButton(view, 'ダウンロード').props.disabled, false);
  assert.equal(view.root.findByType('output').props['data-allow-download'], 'true');
});

test('the favorite button of a tile follows the permission of its entry', async t => {
  const view = await mount(t);
  await change(() => view.current.changeView('medium'));
  const tileStar = id => view.root.findAll(node => typeof node.type === 'string' && node.props['data-explorer-entry-id'] === id)[0]
    .findAll(node => node.type === 'button' && node.props['aria-label'] === 'お気に入りを切り替え')[0];
  assert.equal(tileStar('locked').props.disabled, true);
  assert.equal(tileStar('locked').props.title, '「Locked.txt」のお気に入りの変更は許可されていません');
  assert.equal(tileStar('file').props.disabled, false);
});
