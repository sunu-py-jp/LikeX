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
  export { RECENT } from './src/state/view-state.ts';
`, resolveDir: packageRoot, sourcefile: 'explorer-linked-folders-ui.tsx' }, bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{ name: 'shared-react-and-transparent-overlays', setup(builder) {
    builder.onResolve({ filter: /^(react|lucide-react)(\/.*)?$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
    builder.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'portal', namespace: 'linked-folders-ui' }));
    builder.onResolve({ filter: /^radix-ui$/ }, () => ({ path: 'radix', namespace: 'linked-folders-ui' }));
    builder.onLoad({ filter: /.*/, namespace: 'linked-folders-ui' }, ({ path }) => ({ resolveDir: packageRoot, loader: 'tsx', contents: path === 'portal'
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
const { useExplorerController, ExplorerProvider, ExplorerHeader, ExplorerFileList, ExplorerSidebar, ExplorerDialogs, RECENT } = await import(
  `data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text + '\n//# sourceURL=explorer-linked-folders-ui.mjs').toString('base64')}`);
const change = async callback => { await act(async () => { await callback(); }); };
const entry = (id, name, kind = 'file', parent = 'root', extra = {}) => ({ id, name, parent, kind, size: kind === 'file' ? 4 : 0,
  mime: kind === 'file' ? 'text/plain' : '', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null,
  createdAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:00:00Z', favorite: 0, ...extra });
const link = (parent = 'root') => entry('link', '営業資料', 'folder', parent, { linked: true, attributes: { site: 'sales' } });
const initialEntries = () => [link(), entry('docs', '資料', 'folder'), entry('note', 'Note.txt'), entry('memo', 'Memo.txt', 'file', 'docs')];
const source = () => ({
  link: [entry('sp-folder', '提案書', 'folder', 'link'), entry('sp-top', '概要.pdf', 'file', 'link', { updatedAt: '2026-12-01T00:00:00Z' })],
  'sp-folder': [entry('sp-file', '見積.xlsx', 'file', 'sp-folder')],
});
const refusal = 'リンクされたフォルダの中では、この操作は利用できません';

async function mount(t, supplied = {}) {
  let controller, renderer;
  const calls = [], listings = source();
  let props = { initialEntries: initialEntries(), onSave() {}, ui: { thumbnails: false },
    linkedFolders: { load: ({ folder }) => { calls.push(folder.id); return listings[folder.id] ?? []; } }, ...supplied };
  function App() {
    controller = useExplorerController(props);
    return h(ExplorerProvider, { value: controller }, h(ExplorerHeader), h(ExplorerSidebar), h(ExplorerFileList), h(ExplorerDialogs));
  }
  await change(() => { renderer = create(h(StrictMode, null, h(App))); });
  t.after(async () => { await change(() => renderer.unmount()); });
  return { get current() { return controller; }, get root() { return renderer.root; }, calls, listings,
    async update(patch) { props = { ...props, ...patch }; await change(() => renderer.update(h(StrictMode, null, h(App)))); },
    async open(id) { await change(() => controller.navigate(id)); await change(() => {}); },
  };
}

const textOf = node => typeof node === 'string' ? node : (node?.children ?? []).map(textOf).join('');
const label = node => node.children.filter(child => typeof child === 'string').join('') || textOf(node);
const toolbar = (view, name) => view.root.findAll(node => node.type === 'button' && node.props['aria-label'] === name)[0];
const menuOf = (view, trigger) => view.root.findAllByType('mock-dropdown-root').find(node =>
  node.findAll(child => child.type === 'button' && trigger(child)).length > 0);
const rowMenu = (view, name) => menuOf(view, button => button.props['aria-label'] === `${name}の操作`);
const contextMenu = (view, id, tree = false) => {
  let node = view.root.findAll(child => typeof child.type === 'string' &&
    child.props[tree ? 'data-explorer-tree-entry' : 'data-explorer-entry-id'] === id)[0];
  while (node && node.type !== 'mock-context-root') node = node.parent;
  return node;
};
const background = view => view.root.findAll(node => node.type === 'mock-context-content' && 'data-explorer-background-menu' in node.props)[0];
const openBackground = async view => {
  let node = background(view);
  while (node.type !== 'mock-context-root') node = node.parent;
  await change(() => node.props.onOpenChange(true));
};
const items = (menu, name) => menu.findAll(node => node.type === (menu.type.startsWith('mock-context') ? 'mock-context-item' : 'mock-dropdown-item') && label(node) === name);
const item = (menu, name) => { const found = items(menu, name); assert.equal(found.length, 1, `${name} appears once`); return found[0]; };
const off = (menu, name) => Boolean(item(menu, name).props.disabled);
const disabledIn = (menu, names) => Object.fromEntries(names.map(name => [name, off(menu, name)]));
const all = (names, value) => Object.fromEntries(names.map(name => [name, value]));
const ids = entries => entries.map(item => item.id);
const changing = ['コピー', '切り取り', '移動先を選択', 'コピー先を選択', '名前を変更', 'お気に入りに追加', '削除'];

test('opening a link lists it from the host; what it shows is displayed, but is not counted, recent or unsaved', async t => {
  const view = await mount(t);
  assert.deepEqual(view.calls, []);
  assert.deepEqual([view.current.fileCount, view.current.totalSize], [2, 8]);
  await view.open('link');
  assert.deepEqual(view.calls, ['link']);
  assert.deepEqual(ids(view.current.visible), ['sp-folder', 'sp-top']);
  assert.deepEqual([view.current.fileCount, view.current.totalSize, view.current.dirty], [2, 8, false]);
  assert.equal(view.current.folderPending, false); assert.equal(view.current.folderError, null);
  await view.open('sp-folder');
  assert.deepEqual(view.calls, ['link', 'sp-folder']);
  assert.deepEqual(ids(view.current.visible), ['sp-file']);
  assert.equal(view.current.addressPath, '/営業資料/提案書');
  await change(() => view.current.navigate(RECENT));
  assert.deepEqual(ids(view.current.visible).sort(), ['memo', 'note']);
  // A search covers what has been loaded so far.
  await change(() => view.current.navigate('root'));
  await change(() => view.current.setQuery('見積'));
  assert.deepEqual(ids(view.current.visible), ['sp-file']);
});

test('a failed listing is shown as an error of that folder and can be retried', async t => {
  let fail = true;
  const view = await mount(t, { linkedFolders: { load: () => { if (fail) throw new Error('接続できません'); return source().link; } } });
  await view.open('link');
  assert.equal(view.current.folderError, '接続できません');
  fail = false;
  await change(() => view.current.retryFolder()); await change(() => {});
  assert.equal(view.current.folderError, null);
  assert.deepEqual(ids(view.current.visible), ['sp-folder', 'sp-top']);
});

test('inside a link the menus offer viewing and a single file’s download, and nothing that changes it', async t => {
  const view = await mount(t);
  await view.open('link');
  for (const menu of [contextMenu(view, 'sp-top'), rowMenu(view, '概要.pdf')]) {
    assert.deepEqual(disabledIn(menu, changing), all(changing, true));
    assert.deepEqual(disabledIn(menu, ['開く', 'ダウンロード']), { 開く: false, ダウンロード: false });
    assert.deepEqual(items(menu, '配下を読み込む').length + items(menu, '最新の状態に更新').length, 0);
  }
  const folderMenu = contextMenu(view, 'sp-folder');
  assert.deepEqual(disabledIn(folderMenu, [...changing, '開く', 'ZIPでダウンロード']), { ...all(changing, true), 開く: false, ZIPでダウンロード: true });
  assert.equal(off(folderMenu, '最新の状態に更新'), false);
  await change(() => view.current.setSelected(['sp-top']));
  for (const name of ['切り取り', 'コピー', '名前の変更', '削除']) {
    assert.equal(toolbar(view, name).props.disabled, true, name);
    assert.equal(toolbar(view, name).props.title, refusal, name);
  }
  await openBackground(view);
  const adding = ['新しいファイル', '新しいフォルダ', 'ファイルをアップロード', 'フォルダをアップロード'];
  assert.deepEqual(disabledIn(background(view), adding), all(adding, true));
  assert.equal(off(background(view), '最新の状態に更新'), false);
  assert.deepEqual(view.current.emptyStateActions, {});
});

test('the link itself is renamed and moved like a folder; it is unlinked rather than deleted, and is not copied or packed', async t => {
  const view = await mount(t);
  for (const menu of [contextMenu(view, 'link'), rowMenu(view, '営業資料'), contextMenu(view, 'link', true)]) {
    assert.equal(items(menu, '削除').length, 0);
    assert.deepEqual(disabledIn(menu, ['開く', '切り取り', '移動先を選択', '名前を変更', 'リンクを解除', '最新の状態に更新', 'コピー', 'コピー先を選択']),
      { 開く: false, 切り取り: false, 移動先を選択: false, 名前を変更: false, リンクを解除: false, 最新の状態に更新: false, コピー: true, コピー先を選択: true });
  }
  assert.equal(off(rowMenu(view, '営業資料'), 'ZIPでダウンロード'), true);
  assert.equal(items(contextMenu(view, 'docs'), '最新の状態に更新').length, 0);
  assert.equal(items(contextMenu(view, 'docs'), 'リンクを解除').length, 0);
  await change(() => view.current.setSelected(['link']));
  assert.equal(toolbar(view, '削除'), undefined); assert.equal(Boolean(toolbar(view, 'リンクを解除').props.disabled), false);
  await change(() => view.current.setSelected(['link', 'note']));
  assert.equal(toolbar(view, 'リンクを解除'), undefined); assert.equal(Boolean(toolbar(view, '削除').props.disabled), false);

  await view.open('link'); await change(() => view.current.navigate('root'));
  await change(() => item(rowMenu(view, '営業資料'), 'リンクを解除').props.onSelect());
  assert.equal(view.current.modal.type, 'delete');
  const dialog = view.root.findByType('mock-alert-title');
  assert.equal(textOf(dialog), '「営業資料」のリンクを解除しますか？');
  assert.match(textOf(view.root.findByType('mock-alert-description')), /リンク先のファイルやフォルダは削除されません/);
  await change(() => view.current.submitModal());
  assert.deepEqual(ids(view.current.entries), ['docs', 'note', 'memo']);
  assert.equal(view.current.notification.message, 'リンクを解除しました');
  assert.equal(view.current.dirty, true);
});

test('a command on what a link shows is refused with its reason before any editor or dialog opens', async t => {
  const view = await mount(t);
  await view.open('link');
  const refused = async (run, message = refusal) => {
    await change(() => view.current.setNotification(null));
    let result; await change(async () => { result = await run(); });
    assert.ok(!result, 'nothing happens');
    assert.equal(view.current.notification?.message, message);
    assert.equal(view.current.modal, null); assert.equal(view.current.renamingEntryId, null);
  };
  await refused(() => view.current.act('rename', ['sp-top'], { name: 'x.pdf' }));
  await refused(() => view.current.act('delete', ['sp-folder']));
  await refused(() => view.current.act('favorite', ['sp-top']), 'リンクされたフォルダの中の項目は、お気に入りにできません');
  await refused(() => view.current.act('move', ['sp-top'], { parent: 'docs' }), 'リンクされたフォルダの中の項目は、そのリンクの外へ移動・コピーできません');
  await refused(() => view.current.act('copy', ['note'], { parent: 'sp-folder' }), 'リンクされたフォルダの中には追加できません');
  await refused(() => view.current.showModal('delete', ['sp-top']));
  await refused(() => view.current.showModal('move', ['sp-top']));
  await refused(() => view.current.showModal('create'));
  await refused(() => view.current.showModal('createFile'));
  await refused(() => view.current.startRename(['sp-top']));
  await refused(() => view.current.copyToClipboard('copy', ['sp-top']));
  await refused(() => view.current.addLocalFiles([new File(['x'], 'x.txt')]));
  assert.equal(view.current.dirty, false);
  assert.deepEqual(view.calls, ['link'], 'a refused command asks nothing of the host');
});

test('nothing can be dropped into a link, and what it shows is not dragged out', async t => {
  const view = await mount(t);
  await view.open('link');
  const over = (id, types) => {
    const event = { dataTransfer: { types, dropEffect: 'unset' }, ctrlKey: false, preventDefault() {}, stopPropagation() {} };
    view.current.allowDrop(event, id);
    return event.dataTransfer.dropEffect;
  };
  for (const id of ['link', 'sp-folder']) assert.equal(over(id, ['Files']), 'none', `files onto ${id}`);
  assert.equal(over('docs', ['Files']), 'copy');
  let prevented = false;
  await change(() => view.current.startDrag({ preventDefault() { prevented = true; }, dataTransfer: { setData() {}, setDragImage() {} }, currentTarget: null },
    view.current.entries.find(item => item.id === 'sp-top')));
  assert.equal(prevented, true);
});

test('the tree offers to expand a link before it is listed, and lists it when it is expanded', async t => {
  const view = await mount(t);
  const expander = name => view.root.findAll(node => node.type === 'button' && node.props['aria-label']?.startsWith(`${name}を`))[0];
  assert.equal(expander('営業資料').props['aria-expanded'], false);
  assert.equal(expander('資料').props['aria-expanded'], undefined, 'an ordinary empty folder has nothing to expand');
  await change(() => expander('営業資料').props.onClick()); await change(() => {});
  assert.deepEqual(view.calls, ['link']);
  assert.equal(expander('営業資料').props['aria-expanded'], true);
  assert.equal(expander('提案書').props['aria-expanded'], false);
});

test('“最新の状態に更新” asks the host again for the folder', async t => {
  const view = await mount(t);
  await view.open('link');
  view.listings.link = [entry('sp-new', '新着.txt', 'file', 'link')];
  await openBackground(view);
  await change(() => item(background(view), '最新の状態に更新').props.onSelect()); await change(() => {});
  assert.deepEqual(view.calls, ['link', 'link']);
  assert.deepEqual(ids(view.current.visible), ['sp-new']);
  assert.equal(view.current.notification.message, '最新の状態に更新しました');
  view.listings.link = null;
  const failing = await mount(t, { linkedFolders: { load: (() => { let count = 0; return () => { if (count++) throw new Error('期限切れ'); return source().link; }; })() } });
  await failing.open('link');
  await change(() => item(contextMenu(failing, 'link', true), '最新の状態に更新').props.onSelect()); await change(() => {});
  assert.equal(failing.current.notification.kind, 'error'); assert.equal(failing.current.notification.message, '期限切れ');
});

test('a download of a folder leaves the links it holds out, and a file inside a link is downloaded on its own', async t => {
  const requests = [];
  const view = await mount(t, { initialEntries: [entry('docs', '資料', 'folder'), link('docs'), entry('memo', 'Memo.txt', 'file', 'docs')],
    onDownloadRequest(request, context) { requests.push({ request, items: context.items }); return { status: 'handed-off' }; } });
  await view.open('link');
  await change(async () => assert.equal(await view.current.download({ id: 'docs' }), true));
  assert.deepEqual(requests[0].items.map(value => value.archivePath), ['資料/', '資料/Memo.txt']);
  await change(async () => assert.equal(await view.current.download({ id: 'sp-top' }), true));
  assert.deepEqual(requests[1].items.map(value => [value.id, value.archivePath, value.linkId, value.path]), [['sp-top', '概要.pdf', 'link', '/資料/営業資料/概要.pdf']]);
  assert.equal(requests[1].request.linkId, 'link');
  for (const id of ['link', 'sp-folder']) {
    await change(async () => assert.equal(await view.current.download({ id }), false));
    assert.equal(view.current.notification.message, 'リンクされたフォルダとその中のフォルダは、まとめてダウンロードできません');
  }
  assert.equal(requests.length, 2);
});

test('a host’s icon and menu items are told which entries are links and which are shown inside one', async t => {
  const icons = new Map(), menus = [];
  const view = await mount(t, { renderIcon: ({ entry: target, defaultIcon }) => { icons.set(target.id, [target.linked, target.linkId]); return defaultIcon; },
    getContextMenuItems: context => {
      menus.push([context.target.entry?.linkId, context.selectedEntries.map(target => [target.id, target.linked, target.linkId])]);
      return [];
    } });
  await view.open('link');
  assert.deepEqual(icons.get('link'), [true, undefined]); assert.deepEqual(icons.get('sp-top'), [undefined, 'link']); assert.deepEqual(icons.get('note'), [undefined, undefined]);
  await change(() => view.current.getCustomContextMenu(view.current.entries.find(item => item.id === 'sp-top')));
  assert.deepEqual(menus.at(-1), ['link', [['sp-top', undefined, 'link']]]);
  await change(() => view.current.navigate('root'));
  await change(() => view.current.getCustomContextMenu(view.current.entries.find(item => item.id === 'link')));
  assert.deepEqual(menus.at(-1), [undefined, [['link', true, undefined]]]);
  // Without a host icon, the link's folder carries a mark of its own.
  const plain = await mount(t);
  const marked = id => plain.root.findAll(node => node.props?.['data-explorer-entry-id'] === id)[0].findAll(node => 'data-explorer-linked-icon' in (node.props ?? {})).length > 0;
  assert.equal(marked('link'), true); assert.equal(marked('docs'), false);
});
