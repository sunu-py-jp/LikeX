import { packageRoot } from './test-paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { act, createElement as h } from 'react';
import { create } from 'react-test-renderer';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const output = await build({ absWorkingDir: packageRoot,
  stdin: { contents: `export { default as Explorer } from './src/explorer.tsx';
    export { ExplorerPicker } from './src/explorer-picker.tsx';
    export { describeExplorerAddItemAction, resolveExplorerAddItems } from './src/model/add-items.ts';`, resolveDir: packageRoot, loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{ name: 'transparent-menu-primitives', setup(builder) {
    builder.onResolve({ filter: /^(react|lucide-react)(\/.*)?$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
    builder.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'portal', namespace: 'add-items' }));
    builder.onResolve({ filter: /^radix-ui$/ }, () => ({ path: 'radix', namespace: 'add-items' }));
    builder.onLoad({ filter: /.*/, namespace: 'add-items' }, ({ path }) => ({ resolveDir: packageRoot, loader: 'tsx', contents: path === 'portal'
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
const { Explorer, ExplorerPicker, describeExplorerAddItemAction, resolveExplorerAddItems } =
  await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);

const entry = (id, name, kind = 'file', parent = 'root') => ({ id, name, kind, parent, size: kind === 'file' ? 4 : 0,
  mime: kind === 'file' ? 'text/plain' : '', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null,
  createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T00:00:00.000Z', favorite: 0 });
const listing = () => [entry('folder', '資料', 'folder'), entry('alpha', 'Alpha.txt')];
const noop = () => {};
const change = async callback => { await act(async () => { await callback(); }); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const textOf = node => typeof node === 'string' ? node : (node?.children ?? []).map(textOf).join('');
/** The element that holds a node; the test renderer also lists the components in between. */
const hostParent = node => { let parent = node.parent; while (parent && typeof parent.type !== 'string') parent = parent.parent; return parent; };
/** The rows of a menu as the user reads them: a side action follows its row in brackets, a separator is a bar. */
const rowsOf = content => content.findAll(node => /^mock-(dropdown|context)-(item|separator)$/.test(node.type))
  .map(node => node.type.endsWith('separator') ? '|' : node.props['data-explorer-add-action'] === undefined ? textOf(node) : `[${textOf(node)}]`);
const provider = (calls = []) => context => {
  calls.push(context);
  return [
    { id: 'import-external', label: '外部サービスから追加', disabled: true, title: '連携すると使えます', onSelect: noop,
      action: { label: '連携', title: '外部アカウントを連携します', onSelect: noop } },
    { id: 'import-template', label: 'テンプレートから追加', onSelect: noop },
  ];
};

// ---- Validation, without a screen ----

test('additions keep provider order, are isolated from later host changes and name their side action', () => {
  const action = { label: '連携', onSelect: noop };
  const external = { id: 'external', label: '外部サービスから追加', disabled: true, title: '連携すると使えます', onSelect: noop, action };
  const provided = [external, { id: 'template', label: 'テンプレートから追加', onSelect: noop }];
  const seen = [], context = { source: 'header', parentId: 'root' };
  const resolved = resolveExplorerAddItems(received => { seen.push(received); return provided; }, context);
  assert.deepEqual(seen, [context]);
  assert.deepEqual(resolved.map(item => [item.id, item.disabled ?? false, item.action?.label]), [['external', true, '連携'], ['template', false, undefined]]);
  external.label = '変更後'; action.label = '変更後'; provided.length = 0;
  assert.equal(resolved.length, 2); assert.equal(resolved[0].label, '外部サービスから追加'); assert.equal(resolved[0].action.label, '連携');
  assert.throws(() => { resolved[0].label = 'x'; }, TypeError);
  assert.throws(() => { resolved[0].action.label = 'x'; }, TypeError);
  assert.throws(() => { resolved.push({}); }, TypeError);
  assert.deepEqual(resolveExplorerAddItems(undefined, context), []);
  assert.deepEqual(resolveExplorerAddItems(() => [], context), []);
  // "連携" alone does not say what is connected.
  assert.equal(describeExplorerAddItemAction(resolved[0]), '連携（外部サービスから追加）');
  assert.equal(describeExplorerAddItemAction(resolved[1]), 'テンプレートから追加');
});

test('malformed additions are rejected as a whole', () => {
  const ok = { id: 'ok', label: 'OK', onSelect: noop };
  const invalid = {
    'not an array': { ok },
    'missing item': [null],
    'empty id': [{ ...ok, id: ' ' }],
    'empty label': [{ ...ok, label: '' }],
    'duplicate id': [ok, { ...ok }],
    'no handler': [{ id: 'a', label: 'A' }],
    'non-boolean disabled': [{ ...ok, disabled: 'yes' }],
    'non-string title': [{ ...ok, title: 3 }],
    'non-boolean separator': [{ ...ok, separatorBefore: 'yes' }],
    'side action that is not an object': [{ ...ok, action: '連携' }],
    'side action without a label': [{ ...ok, action: { label: ' ', onSelect: noop } }],
    'side action without a handler': [{ ...ok, action: { label: '連携' } }],
    'side action with a non-string title': [{ ...ok, action: { label: '連携', title: 3, onSelect: noop } }],
  };
  for (const [label, items] of Object.entries(invalid))
    assert.throws(() => resolveExplorerAddItems(() => items, {}), /追加項目/, label);
});

// ---- The three places ----

async function mount(t, supplied = {}) {
  let renderer, api;
  const events = [], pickers = [];
  let props = { initialEntries: listing(), onSave() {}, onEvent: event => events.push(event), ref: value => { api = value; }, ...supplied };
  await change(() => { renderer = create(h(Explorer, props), { createNodeMock(element) {
    if (element.type === 'input' && element.props.type === 'file') return {
      value: '', click() { pickers.push(element.props.webkitdirectory === undefined ? 'file' : 'folder'); },
      addEventListener() {}, removeEventListener() {},
    };
    return null;
  } }); });
  t.after(() => act(() => renderer.unmount()));
  const root = () => renderer.root;
  const operations = () => root().find(node => node.type === 'div' && node.props['aria-label'] === 'ファイル操作');
  const inHeader = node => { for (let parent = node.parent; parent; parent = parent.parent) if (parent === operations()) return true; return false; };
  const triggers = () => root().findAll(node => node.type === 'button' && node.props['data-explorer-add-trigger'] !== undefined);
  const dropdown = trigger => { let parent = trigger?.parent; while (parent && parent.type !== 'mock-dropdown-root') parent = parent.parent; return parent ?? undefined; };
  const place = name => {
    if (name === 'context-menu') {
      const menu = root().findAllByType('mock-context-root').find(node =>
        node.findAllByType('mock-context-content').some(content => content.props['data-explorer-background-menu']));
      return menu && { root: menu, trigger: undefined, content: menu.findAllByType('mock-context-content').find(content => content.props['data-explorer-background-menu']) };
    }
    const trigger = triggers().find(button => inHeader(button) === (name === 'header'));
    const menu = dropdown(trigger);
    return menu && { root: menu, trigger, content: menu.findByType('mock-dropdown-content') };
  };
  const view = { renderer, events, pickers, get api() { return api; }, root, place,
    /** Open the list of one place; the empty-space menu asks the host when it opens. */
    async open(name) { const found = place(name); assert.ok(found, `${name} offers additions`); await change(() => found.root.props.onOpenChange(true)); return place(name); },
    async rows(name) { return rowsOf((await view.open(name)).content); },
    row(name, id) { return place(name).content.find(node => node.props['data-explorer-add-item'] === id); },
    item(name, id) { return view.row(name, id).findAll(node => /-item$/.test(node.type) && node.props['data-explorer-add-action'] === undefined)[0]; },
    action(name, id) { return view.row(name, id).findAll(node => typeof node.type === 'string' && node.props['data-explorer-add-action'] === id)[0]; },
    /** A place of the sidebar, by its label. */
    async go(label) { await change(() => root().findAllByType('button').find(button => button.props['aria-current'] !== undefined || textOf(button) === label
      ? textOf(button) === label : false).props.onClick()); },
    /** Select a row the way the menu does: the host's handler starts once the menu has closed and released its focus. */
    async press(name, node) {
      await change(async () => {
        node.props.onSelect();
        place(name).content.props.onCloseAutoFocus(new Event('closeAutoFocus', { cancelable: true }));
        await Promise.resolve();
      });
    },
    text: () => JSON.stringify(renderer.toJSON()),
    menuEvents: () => events.filter(event => event.type === 'context-menu').map(event => [event.itemId, event.status, event.source, event.part]),
    async update(patch) { props = { ...props, ...patch }; await change(() => renderer.update(h(Explorer, props))); },
  };
  return view;
}
const PLACES = ['header', 'context-menu', 'empty-state'];
const ADDITIONS = ['外部サービスから追加', '[連携]', 'テンプレートから追加'];

test('the header, the empty-space menu and the empty folder list the same additions in the same order, after the uploads', async t => {
  const calls = [];
  const view = await mount(t, { initialEntries: [], rootLabel: '共有資料', getAddItems: provider(calls) });
  assert.deepEqual(await view.rows('header'), ['ファイルを選択', 'フォルダを選択', '|', ...ADDITIONS]);
  assert.deepEqual(await view.rows('empty-state'), ['ファイルを選択', 'フォルダを選択', '|', ...ADDITIONS]);
  // In the empty-space menu the additions close the upload group: no separator before them.
  assert.deepEqual(await view.rows('context-menu'), ['新しいファイル', '新しいフォルダ', '|',
    'ファイルをアップロード', 'フォルダをアップロード', ...ADDITIONS, '|', '貼り付け']);
  assert.equal(textOf(view.place('header').trigger), 'ファイルを追加');
  assert.equal(textOf(view.place('empty-state').trigger), '追加');
  assert.deepEqual([...new Set(calls.map(context => context.source))].sort(), ['context-menu', 'empty-state', 'header']);
  const context = calls.find(context => context.source === 'context-menu');
  assert.equal(context.parentId, 'root');
  assert.deepEqual(context.location, { kind: 'folder', id: 'root', path: '/', name: '共有資料' });
  assert.equal(context.readOnly, false); assert.equal(context.features.uploadFiles, true);
  assert.equal(context.windowId, 'main'); assert.equal(typeof context.tabId, 'string');
  assert.deepEqual(context.getEntries(), []);
  assert.equal('target' in context, false); assert.equal('selectedEntries' in context, false);
});

test('a separator can be drawn before any addition, without doubling or leading a list', async t => {
  const additions = ['A', '|', 'B', '[連携]', 'C', '|', 'D'];
  const getAddItems = ({ source }) => [{ id: 'a', label: 'A', onSelect: noop, separatorBefore: source === 'context-menu' }, { id: 'b', label: 'B', onSelect: noop, separatorBefore: true, action: { label: '連携', onSelect: noop } },
    { id: 'c', label: 'C', onSelect: noop, separatorBefore: false }, { id: 'd', label: 'D', onSelect: noop, disabled: true, separatorBefore: true }];
  const view = await mount(t, { initialEntries: [], getAddItems });
  for (const name of ['header', 'empty-state']) assert.deepEqual(await view.rows(name), ['ファイルを選択', 'フォルダを選択', '|', ...additions], name);
  // Only here the first addition can ask for a line of its own: the additions otherwise continue the upload group.
  assert.deepEqual(await view.rows('context-menu'), ['新しいファイル', '新しいフォルダ', '|', 'ファイルをアップロード', 'フォルダをアップロード', '|', ...additions, '|', '貼り付け']);

  // Where the Explorer draws the line itself, a separator before the first addition adds no second one.
  await view.update({ getAddItems: context => getAddItems(context).map(item => ({ ...item, separatorBefore: true })) });
  const all = ['A', '|', 'B', '[連携]', '|', 'C', '|', 'D'];
  for (const name of ['header', 'empty-state']) assert.deepEqual(await view.rows(name), ['ファイルを選択', 'フォルダを選択', '|', ...all], name);
  await view.update({ features: { uploadFiles: false, uploadFolders: false } });
  for (const name of ['header', 'empty-state']) assert.deepEqual(await view.rows(name), all, `${name} starts with a row`);
  assert.deepEqual(await view.rows('context-menu'), ['新しいファイル', '新しいフォルダ', '|', ...all, '|', '貼り付け']);
  await view.update({ features: { uploadFiles: false, uploadFolders: false, createFile: false, createFolder: false, copy: false, move: false } });
  assert.deepEqual(await view.rows('context-menu'), all);
});

test('an Explorer without additions keeps its header button, its empty-space menu and the single add button of an empty folder', async t => {
  for (const supplied of [{}, { getAddItems: () => [] }]) await t.test(Object.keys(supplied).join() || 'no provider', async subtest => {
    const view = await mount(subtest, { initialEntries: [], ...supplied });
    assert.deepEqual(await view.rows('header'), ['ファイルを選択', 'フォルダを選択']);
    assert.equal(textOf(view.place('header').trigger), 'ファイルを追加');
    assert.deepEqual(await view.rows('context-menu'), ['新しいファイル', '新しいフォルダ', '|', 'ファイルをアップロード', 'フォルダをアップロード', '|', '貼り付け']);
    // The empty folder keeps a plain button that opens the file dialog at once.
    assert.equal(view.place('empty-state'), undefined);
    const add = view.root().findAllByType('button').find(button => textOf(button) === '追加');
    await change(() => add.props.onClick());
    assert.deepEqual(view.pickers, ['file']);
    assert.equal(view.root().findAll(node => node.props['data-explorer-add-item'] !== undefined).length, 0);
  });
});

test('the add button of an empty folder becomes a dropdown that still starts the built-in uploads', async t => {
  const view = await mount(t, { initialEntries: [], getAddItems: provider() });
  const { content } = await view.open('empty-state');
  const [files, folders] = content.findAllByType('mock-dropdown-item');
  await change(() => files.props.onSelect());
  await change(() => folders.props.onSelect());
  assert.deepEqual(view.pickers, ['file', 'folder']);
  // An empty folder still opens the empty-space menu.
  assert.equal((await view.open('context-menu')).root.props.open, true);
  // Entries arrive: the empty-folder button goes away, the header keeps its list.
  await change(() => view.api.execute({ action: 'create', name: '新規' }));
  assert.equal(view.place('empty-state'), undefined);
  assert.deepEqual(await view.rows('header'), ['ファイルを選択', 'フォルダを選択', '|', ...ADDITIONS]);
});

test('additions stay in all three places when the built-in uploads are turned off', async t => {
  const view = await mount(t, { initialEntries: [], features: { uploadFiles: false, uploadFolders: false }, getAddItems: provider() });
  assert.deepEqual(await view.rows('header'), ADDITIONS);
  assert.deepEqual(await view.rows('empty-state'), ADDITIONS);
  assert.deepEqual(await view.rows('context-menu'), ['新しいファイル', '新しいフォルダ', '|', ...ADDITIONS, '|', '貼り付け']);
  assert.equal(textOf(view.place('header').trigger), '追加');
  assert.equal(textOf(view.place('empty-state').trigger), '追加');
  assert.equal(view.place('header').trigger.props.disabled, false);
  // Nothing else to offer: the additions alone keep the empty-space menu.
  const only = await mount(t, { initialEntries: [], getAddItems: provider(),
    features: { uploadFiles: false, uploadFolders: false, createFile: false, createFolder: false, copy: false, move: false } });
  assert.deepEqual(await only.rows('context-menu'), ADDITIONS);
});

test('with the uploads turned off, an addition that returns files is refused like any other upload', async t => {
  const seen = [];
  const view = await mount(t, { initialEntries: [], features: { uploadFiles: false, uploadFolders: false },
    getAddItems: context => {
      // The host is told, and can switch its own import off together with the uploads.
      seen.push(context.features.uploadFiles || context.features.uploadFolders);
      return [{ id: 'import', label: '外部サービスから追加',
        onSelect: () => ({ change: { type: 'upload', parentId: context.parentId, files: [new File(['外部'], '取り込み.txt', { type: 'text/plain' })] } }) }];
    } });
  for (const name of PLACES) {
    await view.open(name);
    await view.press(name, view.item(name, 'import'));
    assert.deepEqual(view.menuEvents().at(-1), ['import', 'error', name, 'item'], name);
  }
  assert.deepEqual(view.api.getEntries(), []);
  assert.match(view.text(), /このアップロード操作は無効になっています/);
  assert.ok(seen.length && seen.every(enabled => enabled === false));
  // The same addition is applied once the uploads are on.
  await view.update({ features: {} });
  await view.open('header');
  await view.press('header', view.item('header', 'import'));
  assert.deepEqual(view.menuEvents().at(-1), ['import', 'success', 'header', 'item']);
  assert.deepEqual(view.api.getEntries().map(item => item.name), ['取り込み.txt']);
});

test('with the uploads turned off, an addition can still place a link to a folder of another storage', async t => {
  const settings = { provider: 'sharepoint', siteUrl: 'https://example.test/sites/sales', folder: '/提案資料', sync: 'hourly' };
  const loads = [];
  const view = await mount(t, { features: { uploadFiles: false, uploadFolders: false },
    linkedFolders: { load: request => { loads.push(request.link.attributes); return []; } },
    // The host shows its own panel, anywhere on its page, and answers once the user confirms it.
    getAddItems: context => [{ id: 'sharepoint', label: 'SharePointと連携', async onSelect() {
      await Promise.resolve();
      return { change: { type: 'action', action: { action: 'create', parent: context.parentId, name: '営業部の提案資料', linked: true, attributes: settings } } };
    } }] });
  // The host listed it, so it is offered: the header's button is there for it alone.
  assert.deepEqual(await view.rows('header'), ['SharePointと連携']);
  assert.equal(textOf(view.place('header').trigger), '追加');
  await view.press('header', view.item('header', 'sharepoint'));
  assert.deepEqual(view.menuEvents().at(-1), ['sharepoint', 'success', 'header', 'item']);
  // Only the link is placed: nothing of the other storage is fetched or copied until the folder is opened.
  const link = view.api.getEntries().find(item => item.name === '営業部の提案資料');
  assert.equal(link.kind, 'folder');
  assert.equal(link.linked, true);
  assert.deepEqual(link.attributes, settings);
  assert.deepEqual(loads, []);
  assert.equal(view.api.getEntries().length, listing().length + 1);
});

test('a side action is a menu item of its own that stays pressable beside a disabled row', async t => {
  const calls = [];
  const view = await mount(t, { initialEntries: [], getAddItems: context => [{ id: 'external', label: '外部サービスから追加', disabled: true,
    title: '連携すると使えます', onSelect: () => { calls.push('item'); },
    action: { label: '連携', onSelect: (received, operation) => { calls.push({ received, operation, opened: context.source }); } } }] });
  for (const name of PLACES) {
    await view.open(name);
    const item = view.item(name, 'external'), action = view.action(name, 'external'), row = view.row(name, 'external');
    assert.equal(item.props.disabled, true, name); assert.equal(action.props.disabled, false, name);
    // Two siblings of one row, so the arrow keys reach the action when the row itself is skipped.
    assert.ok(hostParent(item) === row && hostParent(action) === row, name); assert.equal(row.props.role, 'none');
    assert.equal(item.type, action.type);
    assert.equal(action.props['aria-label'], '連携（外部サービスから追加）');
    // The row explains a disabled item, which receives no pointer itself; the action does not inherit that tooltip.
    assert.equal(row.props.title, '連携すると使えます'); assert.equal(action.props.title, '');
    // Nothing dims the action but its own lock: neither its row nor the disabled item beside it.
    assert.doesNotMatch(row.props.className, /opacity/);
    assert.doesNotMatch(action.props.className.replace('data-[disabled]:opacity-40', ''), /opacity/);
    calls.length = 0;
    action.props.onSelect();
    assert.deepEqual(calls, [], 'the handler waits until the menu has closed');
    await view.press(name, action);
    assert.equal(calls.length, 1, name);
    const [{ received, operation, opened }] = calls;
    assert.equal(opened, name); assert.equal(received.source, name); assert.equal(received.parentId, 'root');
    assert.equal(typeof operation.requestId, 'string'); assert.equal(operation.signal.aborted, true, 'finished operations are released');
  }
  assert.deepEqual(view.menuEvents(), PLACES.flatMap(name => [['external', 'start', name, 'action'], ['external', 'success', name, 'action']]));
  assert.equal(view.events.find(event => event.type === 'context-menu').label, '連携（外部サービスから追加）');
  // Opening the host's own screen is not something the Explorer completed.
  assert.doesNotMatch(view.text(), /処理が完了しました/);
});

test('an addition runs like a header item: a returned change goes through the usual gates, and events name the place and the part', async t => {
  const view = await mount(t, { getAddItems: context => [
    { id: 'open', label: '取り込み画面を開く', onSelect() {} },
    { id: 'sheet', label: 'スプレッドシートを追加', onSelect: () => ({ change: { type: 'action', action: {
      action: 'createFile', name: `売上-${context.source}.xlsx`, parent: context.parentId, attributes: { provider: 'google-sheets' } } } }),
      // A side action is the host's own business: whatever it returns is not applied.
      action: { label: '設定', onSelect: () => ({ change: { type: 'action', action: { action: 'create', name: '無視される' } } }) } },
  ] });
  await view.open('header');
  await view.press('header', view.item('header', 'open'));
  assert.deepEqual(view.menuEvents(), [['open', 'start', 'header', 'item'], ['open', 'success', 'header', 'item']]);
  assert.doesNotMatch(view.text(), /処理が完了しました/);
  await view.press('header', view.item('header', 'sheet'));
  assert.deepEqual(view.api.getEntries().find(item => item.name === '売上-header.xlsx').attributes, { provider: 'google-sheets' });
  assert.match(view.text(), /処理が完了しました/);
  assert.ok(view.events.some(event => event.type === 'change'));
  await view.press('header', view.action('header', 'sheet'));
  assert.equal(view.api.getEntries().some(item => item.name === '無視される'), false);
  assert.deepEqual(view.menuEvents().slice(-2), [['sheet', 'start', 'header', 'action'], ['sheet', 'success', 'header', 'action']]);
  await view.open('context-menu');
  await view.press('context-menu', view.item('context-menu', 'sheet'));
  assert.ok(view.api.getEntries().some(item => item.name === '売上-context-menu.xlsx'));
  assert.deepEqual(view.menuEvents().slice(-2), [['sheet', 'start', 'context-menu', 'item'], ['sheet', 'success', 'context-menu', 'item']]);
  // The feature flag of the returned operation still decides.
  const count = view.api.getEntries().length;
  await view.update({ features: { createFile: false } });
  await view.open('header');
  await view.press('header', view.item('header', 'sheet'));
  assert.equal(view.api.getEntries().length, count);
  assert.deepEqual(view.menuEvents().at(-1), ['sheet', 'error', 'header', 'item']);
});

test('read-only, a running host item, a save and a refused folder disable the additions and their side actions', async t => {
  const state = async (view, expected, label) => {
    for (const name of PLACES) {
      if (!view.place(name)) continue;
      await view.open(name);
      for (const id of ['import-external', 'import-template'])
        assert.equal(view.item(name, id).props.disabled, id === 'import-external' || expected, `${label}: ${name} ${id}`);
      assert.equal(view.action(name, 'import-external').props.disabled, expected, `${label}: ${name} action`);
    }
  };
  await t.test('read-only', async subtest => {
    const calls = [];
    const view = await mount(subtest, { initialEntries: [], readOnly: true, getAddItems: provider(calls) });
    assert.equal(calls.every(context => context.readOnly), true);
    await state(view, true, 'read-only');
    for (const name of ['header', 'empty-state']) assert.equal(view.place(name).trigger.props.disabled, true, name);
    // A retained row cannot start anything either.
    await view.press('header', view.action('header', 'import-external'));
    assert.deepEqual(view.menuEvents(), []);
  });
  await t.test('another host item', async subtest => {
    const pending = deferred();
    const view = await mount(subtest, { initialEntries: [], contextMenuExecutionMode: 'confirm', getAddItems: provider(),
      getHeaderItems: () => [{ id: 'slow', label: '集計', onSelect: () => pending.promise }] });
    await state(view, false, 'idle');
    let running;
    await change(() => { running = view.root().find(node => node.props['data-explorer-header-item'] === 'slow').props.onClick(); });
    await state(view, true, 'running');
    // The uploads are not locked by a host item that lets edits continue, so their button still opens.
    assert.equal(view.place('header').trigger.props.disabled, false);
    await change(async () => { pending.resolve(); await running; });
    await state(view, false, 'finished');
  });
  await t.test('a save', async subtest => {
    const saving = deferred();
    const view = await mount(subtest, { onSave: () => saving.promise, getAddItems: provider() });
    await change(() => view.api.execute({ action: 'create', name: '新規' }));
    let save;
    await change(() => { save = view.api.save(); });
    await state(view, true, 'saving');
    assert.equal(view.place('header').trigger.props.disabled, true);
    await change(async () => { saving.resolve(); await save; });
    await state(view, false, 'saved');
  });
  await t.test('a folder that refuses uploads', async subtest => {
    let refused = true;
    const rules = target => refused && target.kind === 'root' ? { upload: { allowed: false, message: 'このフォルダには追加できません' } } : undefined;
    const view = await mount(subtest, { initialEntries: [], getEntryPermissions: rules, getAddItems: provider() });
    await state(view, true, 'refused');
    for (const name of ['header', 'empty-state']) {
      assert.equal(view.place(name).trigger.props.disabled, true, name);
      assert.equal(view.place(name).trigger.props.title, 'このフォルダには追加できません', name);
    }
    refused = false;
    await view.update({ getEntryPermissions: target => rules(target) });
    await state(view, false, 'allowed');
    // Refused again after the list was drawn: the folder is asked once more when a row is pressed.
    refused = true;
    await view.press('header', view.item('header', 'import-template'));
    assert.deepEqual(view.menuEvents(), []);
    assert.match(view.text(), /このフォルダには追加できません/);
  });
});

test('a list without a folder to add to does not ask for additions', async t => {
  const calls = [];
  const view = await mount(t, { getAddItems: provider(calls) });
  const asked = () => calls.splice(0).length;
  assert.ok(asked() > 0);
  const quiet = async label => {
    asked();
    // A later render and an opened empty-space menu ask nothing either.
    await view.update({ title: label });
    const menu = view.place('context-menu');
    if (menu) await change(() => menu.root.props.onOpenChange(true));
    assert.equal(asked(), 0, label);
    assert.equal(view.root().findAll(node => node.props['data-explorer-add-item'] !== undefined).length, 0, label);
  };
  await view.go('お気に入り');
  assert.match(view.text(), /お気に入りはまだありません/);
  await quiet('favorites');
  await view.go('最近更新した項目');
  await quiet('recent');
  await change(() => { assert.equal(view.api.navigate('/').ok, true); });
  assert.ok(asked() > 0);
  const search = view.root().find(node => node.type === 'input' && node.props.role === 'searchbox');
  await change(() => search.props.onChange({ target: { value: 'nothing-matches' } }));
  assert.match(view.text(), /一致するファイルがありません/);
  await quiet('search results');
  // The header keeps its upload button during a search, without the additions.
  assert.deepEqual(rowsOf(view.place('header').content), ['ファイルを選択', 'フォルダを選択']);
});

test('a refused list of additions is reported once and leaves the built-in additions usable', async t => {
  let broken = true;
  const duplicate = [{ id: 'same', label: 'A', onSelect: noop }, { id: 'same', label: 'B', onSelect: noop }];
  const view = await mount(t, { initialEntries: [], getAddItems: () => broken ? duplicate : [{ id: 'ok', label: 'テンプレートから追加', onSelect: noop }] });
  // The header and the empty folder were refused the same list: one message.
  assert.equal(view.root().findAllByType('p').filter(node => /^追加項目のID・表示名・処理を正しく指定してください/.test(textOf(node))).length, 1);
  assert.deepEqual(await view.rows('header'), ['ファイルを選択', 'フォルダを選択']);
  assert.equal(view.place('empty-state'), undefined);
  assert.ok(view.root().findAllByType('button').some(button => textOf(button) === '追加'));
  assert.deepEqual(await view.rows('context-menu'), ['新しいファイル', '新しいフォルダ', '|', 'ファイルをアップロード', 'フォルダをアップロード', '|', '貼り付け']);
  broken = false;
  await view.update({ title: '直した後' });
  assert.deepEqual(await view.rows('header'), ['ファイルを選択', 'フォルダを選択', '|', 'テンプレートから追加']);
  assert.deepEqual(await view.rows('empty-state'), ['ファイルを選択', 'フォルダを選択', '|', 'テンプレートから追加']);
});

test('hiding the context menu leaves the additions of the header and of the empty folder', async t => {
  const calls = [];
  const view = await mount(t, { initialEntries: [], ui: { contextMenu: false }, getAddItems: context => [{ id: 'open', label: '取り込み画面を開く',
    onSelect: () => { calls.push(context.source); } }] });
  assert.equal(view.place('context-menu'), undefined);
  for (const name of ['header', 'empty-state']) { await view.open(name); await view.press(name, view.item(name, 'open')); }
  assert.deepEqual(calls, ['header', 'empty-state']);
});

test('a failing handler is reported, and a cancelled one ends quietly', async t => {
  const view = await mount(t, { getAddItems: () => [
    { id: 'fail', label: '失敗する取り込み', onSelect: () => { throw new Error('外部サービスに接続できません'); },
      action: { label: '連携', onSelect: () => { throw new DOMException('閉じました', 'AbortError'); } } },
  ] });
  await view.open('header');
  await view.press('header', view.item('header', 'fail'));
  assert.match(view.text(), /外部サービスに接続できません/);
  await view.press('header', view.action('header', 'fail'));
  assert.deepEqual(view.menuEvents(), [['fail', 'start', 'header', 'item'], ['fail', 'error', 'header', 'item'],
    ['fail', 'start', 'header', 'action'], ['fail', 'cancelled', 'header', 'action']]);
  assert.equal(view.item('header', 'fail').props.disabled, false);
});

test('the read-only picker does not take additions', async t => {
  let asked = 0, renderer;
  // A JavaScript host can pass the prop although the picker's type leaves it out.
  await change(() => { renderer = create(h(ExplorerPicker, { initialEntries: [], onConfirm: noop,
    getAddItems: () => { asked++; return [{ id: 'open', label: '取り込み画面を開く', onSelect: noop }]; } })); });
  t.after(() => act(() => renderer.unmount()));
  assert.equal(asked, 0);
  assert.equal(renderer.root.findAll(node => node.props['data-explorer-add-item'] !== undefined || node.props['data-explorer-add-trigger'] !== undefined).length, 0);
});
