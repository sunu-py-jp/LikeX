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
    export { resolveExplorerHeaderItems } from './src/model/header-items.ts';`, resolveDir: packageRoot, loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{ name: 'transparent-menu-primitives', setup(builder) {
    builder.onResolve({ filter: /^(react|lucide-react)(\/.*)?$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
    builder.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'portal', namespace: 'header-items' }));
    builder.onResolve({ filter: /^radix-ui$/ }, () => ({ path: 'radix', namespace: 'header-items' }));
    builder.onLoad({ filter: /.*/, namespace: 'header-items' }, ({ path }) => ({ resolveDir: packageRoot, loader: 'tsx', contents: path === 'portal'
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
const { Explorer, ExplorerPicker, resolveExplorerHeaderItems } = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);

const entry = (id, name, kind = 'file', parent = 'root') => ({ id, name, kind, parent, size: kind === 'file' ? 4 : 0,
  mime: kind === 'file' ? 'text/plain' : '', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null,
  createdAt: '2026-09-06T00:00:00.000Z', updatedAt: '2026-09-06T00:00:00.000Z', favorite: 0 });
const initialEntries = () => [entry('folder', '資料', 'folder'), entry('alpha', 'Alpha.txt'), entry('beta', 'Beta.txt')];
const noop = () => {};
const change = async callback => { await act(async () => { await callback(); }); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const textOf = node => typeof node === 'string' ? node : (node?.children ?? []).map(textOf).join('');

// ---- Validation, without a screen ----

test('header items are split by placement, keep provider order and are isolated from later host changes', () => {
  const share = { id: 'share', label: '共有', disabled: true, title: '1件選択してください', onSelect: noop };
  const nested = [{ id: 'csv', label: 'CSV', onSelect: noop }, { id: 'pdf', label: 'PDF', disabled: true, onSelect: noop }];
  const provided = [share, { id: 'export', label: '書き出し', items: nested }, { id: 'audit', label: '操作履歴', placement: 'menu', onSelect: noop },
    { id: 'sync', label: '同期', placement: 'toolbar', onSelect: noop }];
  const seen = [];
  const context = { selectedEntries: [] };
  const resolved = resolveExplorerHeaderItems(received => { seen.push(received); return provided; }, context);
  assert.deepEqual(seen, [context]);
  assert.deepEqual(resolved.toolbar.map(item => item.id), ['share', 'export', 'sync']);
  assert.deepEqual(resolved.menu.map(item => item.id), ['audit']);
  assert.deepEqual(resolved.toolbar[1].items.map(item => [item.id, item.disabled ?? false]), [['csv', false], ['pdf', true]]);
  share.label = '変更後'; nested.push({ id: 'late', label: '後から', onSelect: noop }); provided.length = 0;
  assert.equal(resolved.toolbar[0].label, '共有'); assert.equal(resolved.toolbar[0].title, '1件選択してください');
  assert.equal(resolved.toolbar[1].items.length, 2);
  assert.throws(() => { resolved.toolbar[0].label = 'x'; }, TypeError);
  assert.throws(() => { resolved.toolbar[1].items.push({}); }, TypeError);
  assert.deepEqual(resolveExplorerHeaderItems(undefined, context), { toolbar: [], menu: [] });
  assert.deepEqual(resolveExplorerHeaderItems(() => [], context), { toolbar: [], menu: [] });
  // A dropdown whose list is empty right now stays visible, so the header does not jump around.
  assert.deepEqual(resolveExplorerHeaderItems(() => [{ id: 'empty', label: '書き出し', items: [] }], context).toolbar[0].items, []);
});

test('malformed header items are rejected as a whole', () => {
  const ok = { id: 'ok', label: 'OK', onSelect: noop };
  const invalid = {
    'not an array': { ok },
    'missing item': [null],
    'empty id': [{ ...ok, id: ' ' }],
    'empty label': [{ ...ok, label: '' }],
    'duplicate id': [ok, { ...ok }],
    'duplicate id inside a dropdown': [ok, { id: 'more', label: 'その他', items: [{ ...ok }] }],
    'no handler': [{ id: 'a', label: 'A' }],
    'handler and dropdown at once': [{ ...ok, items: [] }],
    'dropdown in the overflow menu': [{ id: 'more', label: 'その他', placement: 'menu', items: [{ ...ok }] }],
    'nested dropdown': [{ id: 'more', label: 'その他', items: [{ id: 'deep', label: '深い', items: [] }] }],
    'unknown placement': [{ ...ok, placement: 'left' }],
    'placement on a dropdown item': [{ id: 'more', label: 'その他', items: [{ ...ok, placement: 'menu' }] }],
    'non-boolean disabled': [{ ...ok, disabled: 'yes' }],
    'non-string title': [{ ...ok, title: 3 }],
    'non-array dropdown': [{ id: 'more', label: 'その他', items: 'csv' }],
  };
  for (const [label, items] of Object.entries(invalid))
    assert.throws(() => resolveExplorerHeaderItems(() => items, {}), /ヘッダー/, label);
});

// ---- The header itself ----

async function mount(t, supplied = {}) {
  let renderer, api;
  const events = [], saves = [];
  let props = { initialEntries: initialEntries(), onSave: payload => { saves.push(payload); }, onEvent: event => events.push(event),
    ref: value => { api = value; }, ...supplied };
  await change(() => { renderer = create(h(Explorer, props)); });
  t.after(() => act(() => renderer.unmount()));
  const operations = () => renderer.root.find(node => node.type === 'div' && node.props['aria-label'] === 'ファイル操作');
  const overflow = () => operations().findAllByType('mock-dropdown-root').find(root =>
    root.findAllByType('button').some(button => button.props['aria-label'] === 'その他の操作'));
  return { renderer, events, saves, get api() { return api; }, operations, overflow,
    toolbarButton: label => operations().findAllByType('button').find(button => button.props['data-explorer-header-item'] !== undefined && textOf(button) === label),
    toolbarLabels: () => operations().findAllByType('button').filter(button => button.props['data-explorer-header-item'] !== undefined).map(textOf),
    dropdownItems: label => operations().findAllByType('mock-dropdown-root').find(root =>
      root.findAllByType('button').some(button => button.props['data-explorer-header-item'] !== undefined && textOf(button) === label))
      .findAllByType('mock-dropdown-item'),
    overflowTokens: () => overflow().findAll(node => ['mock-dropdown-item', 'mock-dropdown-separator'].includes(node.type))
      .map(node => node.type === 'mock-dropdown-separator' ? '|' : textOf(node)),
    overflowItem: label => overflow().findAllByType('mock-dropdown-item').find(node => textOf(node) === label),
    select: ids => change(() => { assert.equal(api.selectEntries(ids.map(id => ({ id }))).ok, true); }),
    text: () => JSON.stringify(renderer.toJSON()),
    async update(patch) { props = { ...props, ...patch }; await change(() => renderer.update(h(Explorer, props))); },
  };
}

test('buttons, dropdowns and overflow items appear in the header with their enabled state and tooltip', async t => {
  const view = await mount(t, { getHeaderItems: context => [
    { id: 'share', label: '共有', disabled: context.selectedEntries.length !== 1, title: '1件選択すると共有できます', onSelect: noop },
    { id: 'export', label: '書き出し', items: [{ id: 'csv', label: 'CSV', onSelect: noop }, { id: 'pdf', label: 'PDF', disabled: true, title: '準備中', onSelect: noop }] },
    { id: 'audit', label: '操作履歴を開く', placement: 'menu', onSelect: noop },
    { id: 'help-desk', label: '問い合わせ', placement: 'menu', disabled: true, onSelect: noop },
  ] });
  assert.deepEqual(view.toolbarLabels(), ['共有', '書き出し']);
  // Host buttons follow the built-in sort and view commands.
  const labels = view.operations().findAllByType('button').map(textOf).filter(Boolean);
  assert.ok(labels.indexOf('表示') < labels.indexOf('共有') && labels.indexOf('共有') < labels.indexOf('書き出し'), labels.join());
  const share = view.toolbarButton('共有');
  assert.equal(share.props.disabled, true); assert.equal(share.props.title, '1件選択すると共有できます');
  assert.equal(view.toolbarButton('書き出し').props.disabled, false);
  const [csv, pdf] = view.dropdownItems('書き出し');
  assert.deepEqual([textOf(csv), csv.props.disabled, textOf(pdf), pdf.props.disabled, pdf.props.title], ['CSV', false, 'PDF', true, '準備中']);
  assert.deepEqual(view.overflowTokens().slice(-5), ['|', '操作履歴を開く', '問い合わせ', '|', 'キーボードショートカット']);
  assert.equal(view.overflowItem('操作履歴を開く').props.disabled, false);
  assert.equal(view.overflowItem('問い合わせ').props.disabled, true);
  // The provider is asked again when the selection changes.
  await view.select(['alpha']);
  assert.equal(view.toolbarButton('共有').props.disabled, false);
  await view.select(['alpha', 'beta']);
  assert.equal(view.toolbarButton('共有').props.disabled, true);
});

test('a header without host items keeps its standard controls', async t => {
  const view = await mount(t);
  assert.deepEqual(view.toolbarLabels(), []);
  assert.deepEqual(view.overflowTokens().slice(-2), ['|', 'キーボードショートカット']);
  const empty = await mount(t, { getHeaderItems: () => [] });
  assert.deepEqual(empty.overflowTokens(), view.overflowTokens());
});

test('pressing an item calls the host with the current selection, location and a cancellable operation', async t => {
  const calls = [];
  const handler = id => (context, operation) => { calls.push({ id, context, operation }); };
  const view = await mount(t, { getHeaderItems: () => [
    { id: 'share', label: '共有', onSelect: handler('share') },
    { id: 'export', label: '書き出し', items: [{ id: 'csv', label: 'CSV', onSelect: handler('csv') }] },
    { id: 'audit', label: '操作履歴を開く', placement: 'menu', onSelect: handler('audit') },
  ] });
  await view.select(['alpha']);
  await change(() => view.toolbarButton('共有').props.onClick());
  await change(() => view.dropdownItems('書き出し')[0].props.onSelect());
  await change(() => view.overflowItem('操作履歴を開く').props.onSelect());
  assert.deepEqual(calls.map(call => call.id), ['share', 'csv', 'audit']);
  const { context, operation } = calls[0];
  assert.deepEqual(context.selectedEntries.map(item => [item.id, item.path]), [['alpha', '/Alpha.txt']]);
  assert.equal(context.location.kind, 'folder'); assert.equal(context.location.path, '/');
  assert.equal(context.readOnly, false); assert.equal(context.features.uploadFiles, true);
  assert.equal(context.windowId, 'main'); assert.equal(typeof context.tabId, 'string');
  assert.deepEqual(context.getEntries().map(item => item.id), ['folder', 'alpha', 'beta']);
  assert.equal('target' in context, false);
  assert.equal(typeof operation.requestId, 'string'); assert.equal(operation.signal.aborted, true, 'finished operations are released');
  assert.deepEqual(view.events.filter(event => event.type === 'context-menu').map(event => [event.itemId, event.status, event.source]), [
    ['share', 'start', 'header'], ['share', 'success', 'header'], ['csv', 'start', 'header'], ['csv', 'success', 'header'],
    ['audit', 'start', 'header'], ['audit', 'success', 'header'],
  ]);
});

test('a returned change goes through the same gates as a context-menu item, also with the context menu turned off', async t => {
  const view = await mount(t, { ui: { contextMenu: false }, getHeaderItems: context => [{ id: 'add-sheet', label: 'スプレッドシートを追加',
    onSelect: () => ({ change: { type: 'action', action: { action: 'createFile', name: '売上.xlsx',
      parent: context.location.kind === 'folder' ? context.location.id : 'root', attributes: { provider: 'google-sheets' } } } }) }] });
  await change(() => view.toolbarButton('スプレッドシートを追加').props.onClick());
  const entries = view.api.getEntries();
  assert.deepEqual(entries.find(item => item.name === '売上.xlsx').attributes, { provider: 'google-sheets' });
  assert.ok(view.events.some(event => event.type === 'change'));
  // The feature flag of the returned operation still decides.
  await view.update({ features: { createFile: false } });
  await change(() => view.toolbarButton('スプレッドシートを追加').props.onClick());
  assert.equal(view.api.getEntries().length, entries.length);
  assert.equal(view.events.findLast(event => event.type === 'context-menu').status, 'error');
});

test('host items are disabled while another host item, a save or a refresh is running', async t => {
  const pending = deferred(), saving = deferred();
  let signal;
  const view = await mount(t, { onSave: () => saving.promise, getHeaderItems: () => [
    { id: 'slow', label: '集計', onSelect: (_, operation) => { signal = operation.signal; return pending.promise; } },
    { id: 'export', label: '書き出し', items: [{ id: 'csv', label: 'CSV', onSelect: noop }] },
    { id: 'audit', label: '操作履歴を開く', placement: 'menu', onSelect: noop },
  ] });
  let running;
  await change(() => { running = view.toolbarButton('集計').props.onClick(); });
  assert.equal(view.toolbarButton('集計').props.disabled, true);
  assert.equal(view.toolbarButton('書き出し').props.disabled, true);
  assert.equal(view.overflowItem('操作履歴を開く').props.disabled, true);
  await change(async () => { pending.resolve(); await running; });
  assert.equal(signal.aborted, true);
  assert.equal(view.toolbarButton('集計').props.disabled, false);
  await change(() => view.api.execute({ action: 'create', name: '新規' }));
  let save;
  await change(() => { save = view.api.save(); });
  assert.equal(view.toolbarButton('集計').props.disabled, true);
  await change(async () => { saving.resolve(); await save; });
  assert.equal(view.toolbarButton('集計').props.disabled, false);
});

test('a failing provider or handler is reported and leaves the standard header usable', async t => {
  let broken = true;
  const view = await mount(t, { getHeaderItems: () => {
    if (broken) throw new Error('権限情報を取得できません');
    return [{ id: 'fail', label: '失敗する処理', onSelect: () => { throw new Error('外部サービスに接続できません'); } }];
  } });
  assert.deepEqual(view.toolbarLabels(), []);
  assert.match(view.text(), /権限情報を取得できません/);
  assert.deepEqual(view.overflowTokens().slice(-2), ['|', 'キーボードショートカット']);
  broken = false;
  await view.select(['alpha']);
  await change(() => view.toolbarButton('失敗する処理').props.onClick());
  assert.match(view.text(), /外部サービスに接続できません/);
  assert.deepEqual(view.events.filter(event => event.type === 'context-menu').map(event => [event.status, event.source]), [['start', 'header'], ['error', 'header']]);
  assert.equal(view.toolbarButton('失敗する処理').props.disabled, false);
});

test('a read-only Explorer still shows host items and refuses only a returned change', async t => {
  const opened = [];
  const view = await mount(t, { readOnly: true, getHeaderItems: context => [
    { id: 'open', label: '外部で開く', onSelect: () => { opened.push(context.readOnly); } },
    { id: 'add', label: '追加', onSelect: () => ({ change: { type: 'action', action: { action: 'create', name: '新規' } } }) },
  ] });
  await change(() => view.toolbarButton('外部で開く').props.onClick());
  assert.deepEqual(opened, [true]);
  await change(() => view.toolbarButton('追加').props.onClick());
  assert.equal(view.api.getEntries().length, 3);
  assert.equal(view.events.findLast(event => event.type === 'context-menu').status, 'error');
});

test('a host-side header action ends without a completion message, and an applied change is confirmed', async t => {
  const view = await mount(t, { getHeaderItems: () => [
    // Opening the host's own dialog is not something the Explorer completed.
    { id: 'share', label: '共有', onSelect() {} },
    { id: 'add', label: '追加', onSelect: () => ({ change: { type: 'action', action: { action: 'create', name: '新規' } } }) },
  ] });
  await change(() => view.toolbarButton('共有').props.onClick());
  assert.equal(view.events.findLast(event => event.type === 'context-menu').status, 'success');
  assert.doesNotMatch(view.text(), /処理が完了しました/);
  await change(() => view.toolbarButton('追加').props.onClick());
  assert.equal(view.api.getEntries().some(item => item.name === '新規'), true);
  assert.match(view.text(), /処理が完了しました/);
});

test('the read-only picker does not take header items or host drops', async t => {
  let asked = 0, renderer;
  const ATTACHMENT = 'application/x-myapp-attachment';
  // A JavaScript host can pass the props although the picker's type leaves them out.
  await change(() => { renderer = create(h(ExplorerPicker, { initialEntries: initialEntries(), onConfirm: noop,
    getHeaderItems: () => { asked++; return [{ id: 'share', label: '共有', onSelect: noop }]; },
    externalDrop: { types: [ATTACHMENT], onDrop: noop } })); });
  t.after(() => act(() => renderer.unmount()));
  assert.equal(asked, 0);
  assert.equal(renderer.root.findAll(node => node.props['data-explorer-header-item'] !== undefined).length, 0);
  const root = renderer.root.find(node => node.type === 'div' && node.props['data-explorer-root'] !== undefined);
  const drag = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {},
    dataTransfer: { types: [ATTACHMENT], dropEffect: 'none' } };
  await change(() => root.props.onDragOver(drag));
  assert.equal(drag.defaultPrevented, false, 'the drag stays the page\'s business');
});
