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
  export { ExplorerDialogs } from './src/ui/explorer-dialogs.tsx';
`, resolveDir: packageRoot, sourcefile: 'explorer-details.tsx' }, bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{ name: 'shared-react-and-transparent-overlays', setup(builder) {
    builder.onResolve({ filter: /^(react|lucide-react)(\/.*)?$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
    builder.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'portal', namespace: 'explorer-details' }));
    builder.onResolve({ filter: /^radix-ui$/ }, () => ({ path: 'radix', namespace: 'explorer-details' }));
    builder.onLoad({ filter: /.*/, namespace: 'explorer-details' }, ({ path }) => ({ resolveDir: packageRoot, loader: 'tsx', contents: path === 'portal'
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
const { useExplorerController, ExplorerProvider, ExplorerDialogs } = await import(
  `data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text + '\n//# sourceURL=explorer-details.mjs').toString('base64')}`);

const change = async callback => { await act(async () => { await callback(); }); };
const entry = (id, name, kind = 'file', parent = 'root', extra = {}) => ({ id, name, parent, kind, size: kind === 'file' ? 4 : 0,
  mime: kind === 'file' ? 'text/plain' : '', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null,
  createdAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-29T00:00:00Z', favorite: 0, ...extra });
const initialEntries = () => [entry('file', 'Readme.txt', 'file', 'root', { attributes: { updatedBy: '佐藤' } }),
  entry('report', 'Report.pdf', 'file', 'folder', { mime: 'application/pdf' }), entry('locked', 'Locked.txt'),
  entry('folder', 'Documents', 'folder')];
const rules = target => target.id === 'locked' ? { preview: false, download: { allowed: false, message: '保管期間中です' } } : undefined;

async function mount(t, supplied = {}) {
  let controller, renderer;
  let props = { initialEntries: initialEntries(), onSave() {}, ui: { thumbnails: false }, rootLabel: '案件', getEntryPermissions: rules, ...supplied };
  function App() {
    controller = useExplorerController(props);
    return h(ExplorerProvider, { value: controller }, h(ExplorerDialogs));
  }
  await change(() => { renderer = create(h(StrictMode, null, h(App))); });
  t.after(async () => { await change(() => renderer.unmount()); });
  const view = {
    get current() { return controller; },
    get root() { return renderer.root; },
    async update(patch) { props = { ...props, ...patch }; await change(() => renderer.update(h(StrictMode, null, h(App)))); },
    async open(id) { await change(() => controller.setDetailId(id)); return view.panel(); },
    panel: () => renderer.root.findAll(node => node.type === 'mock-dialog-content' &&
      node.findAll(child => child.props['data-explorer-details'] !== undefined).length > 0)[0],
    find: (key, value) => renderer.root.findAll(node => typeof node.type === 'string' && node.props[key] !== undefined &&
      (value === undefined || node.props[key] === value)),
    button: label => renderer.root.findAll(node => node.type === 'button' && node.props['aria-label'] === label)[0],
  };
  return view;
}

const textOf = node => typeof node === 'string' ? node : (node?.children ?? []).map(textOf).join('');
const rows = view => view.find('data-explorer-details-property').map(row =>
  [row.props['data-explorer-details-property'], textOf(row.findByType('dt')), textOf(row.findByType('dd'))]);

test('the details panel is headed by the name, with its preview and download beside it', async t => {
  const view = await mount(t);
  const panel = await view.open('file');
  // The name replaces the generic heading; the sentence under it is gone.
  assert.equal(textOf(panel.findByType('mock-dialog-title')), 'Readme.txt');
  assert.equal(panel.findAllByType('mock-dialog-description').length, 0);
  assert.ok(!textOf(panel).includes('ファイルの詳細'));
  assert.ok(!textOf(panel).includes('選択した項目の情報'));
  const [header] = view.find('data-explorer-details-header');
  assert.equal(textOf(header.findByType('h2')), 'Readme.txt');
  // Icon buttons follow the name: they keep their names for readers and tooltips, but show no text.
  assert.deepEqual(header.findAllByType('button').map(button => [button.props['aria-label'], button.props.title, textOf(button)]),
    [['プレビュー', 'プレビュー', ''], ['ダウンロード', 'ダウンロード', '']]);
  assert.ok(header.findAllByType('button')[0].findAll(node => typeof node.type !== 'string' && /Eye/.test(node.type.displayName ?? node.type.name ?? '')).length > 0,
    'the preview shows an eye, not a folder');
  assert.deepEqual(rows(view), [
    ['location', '保存場所', '案件'],
    ['size', 'サイズ', '4 B'],
    ['createdAt', '作成日時', textOf(view.find('data-explorer-details-property', 'createdAt')[0].findByType('dd'))],
    ['updatedAt', '更新日時', textOf(view.find('data-explorer-details-property', 'updatedAt')[0].findByType('dd'))],
    ['favorite', 'お気に入り', '未登録'],
  ]);
  // No full-width buttons remain below the rows.
  assert.equal(panel.findAll(node => node.type === 'button' && textOf(node) === 'プレビュー').length, 0);

  await view.open('report');
  assert.equal(rows(view)[0][2], '案件 / Documents');
  await view.open('folder');
  assert.deepEqual(view.find('data-explorer-details-header')[0].findAllByType('button').map(button => button.props['aria-label']),
    ['フォルダを開く', 'ZIPでダウンロード']);
  await view.update({ features: { favorites: false, download: false } });
  assert.deepEqual(rows(view).map(([id]) => id), ['location', 'size', 'createdAt', 'updatedAt']);
  assert.deepEqual(view.find('data-explorer-details-header')[0].findAllByType('button').map(button => button.props['aria-label']), ['フォルダを開く']);
});

test('the large icon also opens the preview, and stays out of the keyboard order', async t => {
  const view = await mount(t, { readFile: async () => new Blob(['text']) });
  await view.open('file');
  const [media] = view.find('data-explorer-details-media');
  assert.equal(media.type, 'button');
  assert.equal(media.props.tabIndex, -1);
  await change(() => media.props.onClick());
  assert.equal(view.current.preview?.id, 'file');
  assert.equal(view.current.details, undefined);

  // Refused: neither the icon nor the button opens it, and both say why.
  await change(() => view.current.setPreviewId(null));
  await view.open('locked');
  assert.equal(view.find('data-explorer-details-media')[0].props.disabled, true);
  assert.equal(view.button('プレビュー').props.disabled, true);
  assert.equal(view.button('プレビュー').props.title, '「Locked.txt」のプレビューは許可されていません');
  assert.equal(view.button('ダウンロード').props.disabled, true);
  assert.equal(view.button('ダウンロード').props.title, '保管期間中です');

  // A folder opens where it is.
  await view.open('folder');
  await change(() => view.find('data-explorer-details-media')[0].props.onClick());
  assert.equal(view.current.currentParent, 'folder');
  assert.equal(view.current.details, undefined);
});

test('the top of the panel shows the host component chosen by extension, loading the built-in preview only on request', async t => {
  let reads = 0;
  const seen = [];
  const view = await mount(t, {
    readFile: async () => { reads += 1; return new Blob(['text']); },
    renderDetailsMedia: context => {
      seen.push(context);
      if (context.entry.extension === 'pdf') return h('output', { 'data-pager': context.entry.source.id }, 'ページ 1 / 3');
      if (context.entry.extension === 'txt') return context.defaultPreview;
      if (context.entry.kind === 'folder') return false;
      return null;
    },
  });
  await view.open('report');
  const last = seen.at(-1);
  assert.equal(last.entry.path, '/Documents/Report.pdf');
  assert.ok(Object.isFrozen(last.entry), 'the host gets a copy');
  assert.equal(last.allowPreview, true);
  assert.equal(last.allowDownload, true);
  assert.ok(last.defaultIcon && last.defaultPreview);
  const [area] = view.find('data-explorer-details-media');
  // The host's component is not a button: it may need its own clicks.
  assert.notEqual(area.type, 'button');
  assert.equal(area.findByType('output').props['data-pager'], 'body-report');
  assert.equal(reads, 0, 'an unused built-in preview reads nothing');

  await view.open('file');
  assert.equal(reads, 1);
  assert.ok(view.find('data-explorer-details-media')[0].findAll(node => node.type === 'pre').length > 0 ||
    textOf(view.find('data-explorer-details-media')[0]).includes('読み込み中'));

  await view.open('locked');
  assert.equal(seen.at(-1).defaultPreview, undefined, 'a refused preview is not offered');
  assert.equal(seen.at(-1).allowPreview, false);
  assert.equal(seen.at(-1).allowDownload, false);

  await view.open('folder');
  assert.equal(seen.at(-1).defaultPreview, undefined);
  assert.equal(view.find('data-explorer-details-media').length, 0, 'false hides the area');

  await view.update({ renderDetailsMedia: () => { throw new Error('壊れた表示'); } });
  assert.ok(textOf(view.panel()).includes('表示できませんでした'));
  assert.deepEqual(rows(view).map(([id]) => id).slice(0, 2), ['location', 'size'], 'the rest of the panel stays');
});

test('the host adds, hides and orders the rows', async t => {
  const contexts = [];
  const view = await mount(t, {
    getDetailsProperties: context => {
      contexts.push(context);
      return [
        { id: 'updatedBy', label: '更新者', value: context.entry.attributes?.updatedBy ?? '—' },
        ...context.defaultProperties.filter(item => item.id !== 'createdAt' && item.id !== 'favorite'),
        { id: 'owner', label: '所有者', value: h('a', { href: '#owner' }, '営業部') },
      ];
    },
  });
  await view.open('file');
  assert.deepEqual(contexts.at(-1).defaultProperties.map(item => item.id), ['location', 'size', 'createdAt', 'updatedAt', 'favorite']);
  assert.ok(Object.isFrozen(contexts.at(-1).defaultProperties));
  assert.deepEqual(rows(view).map(([id, label]) => [id, label]),
    [['updatedBy', '更新者'], ['location', '保存場所'], ['size', 'サイズ'], ['updatedAt', '更新日時'], ['owner', '所有者']]);
  assert.equal(rows(view)[0][2], '佐藤');
  assert.equal(view.find('data-explorer-details-property', 'owner')[0].findByType('a').props.href, '#owner');

  for (const [name, provider] of Object.entries({
    'not an array': () => ({}),
    'a duplicate id': () => [{ id: 'a', label: 'A', value: '1' }, { id: 'a', label: 'B', value: '2' }],
    'no label': () => [{ id: 'a', label: ' ', value: '1' }],
    'a function value': () => [{ id: 'a', label: 'A', value: () => '1' }],
    'a plain object value': () => [{ id: 'a', label: 'A', value: { text: '1' } }],
    'a throwing provider': () => { throw new Error('失敗'); },
  })) {
    await view.update({ getDetailsProperties: provider });
    assert.equal(rows(view).length, 0, name);
    assert.ok(textOf(view.panel()).includes('詳細の項目を表示できませんでした'), name);
    assert.equal(textOf(view.panel().findByType('mock-dialog-title')), 'Readme.txt', name);
  }
});

test('the whole panel can be replaced, keeping its title and actions', async t => {
  const downloads = [];
  let context;
  const view = await mount(t, {
    readFile: async () => new Blob(['text']),
    onDownloadRequest: request => { downloads.push(request.id); return { status: 'completed' }; },
    getDetailsProperties: ({ defaultProperties }) => defaultProperties.filter(item => item.id === 'size'),
    renderDetails: value => {
      context = value;
      return value.entry.kind === 'folder' ? null : h('section', { 'data-custom': value.entry.id }, value.defaultPropertyList);
    },
  });
  await view.open('file');
  assert.equal(view.find('data-explorer-details-header').length, 0);
  assert.equal(view.panel().findByType('section').props['data-custom'], 'file');
  // The rows already follow getDetailsProperties, as data and as the built-in list.
  assert.deepEqual(context.properties.map(item => item.id), ['size']);
  assert.deepEqual(rows(view).map(([id]) => id), ['size']);
  assert.ok(context.defaultContent && context.defaultHeader && context.defaultMedia);
  // The title stays for readers even though the visible heading was replaced.
  assert.equal(textOf(view.panel().findByType('mock-dialog-title')), 'Readme.txt');
  assert.deepEqual([context.actions.open.label, context.actions.open.disabled, context.actions.download.label],
    ['プレビュー', false, 'ダウンロード']);
  await change(() => context.actions.download.run());
  assert.deepEqual(downloads, ['file']);
  await change(() => context.actions.open.run());
  assert.equal(view.current.preview?.id, 'file');
  assert.equal(view.current.details, undefined);

  await change(() => view.current.setPreviewId(null));
  await view.open('locked');
  assert.deepEqual([context.actions.open.disabled, context.actions.open.reason], [true, '「Locked.txt」のプレビューは許可されていません']);
  assert.deepEqual([context.actions.download.disabled, context.actions.download.reason], [true, '保管期間中です']);
  await change(() => context.actions.download.run());
  await change(() => context.actions.open.run());
  assert.deepEqual(downloads, ['file'], 'a refused action does nothing');
  assert.equal(view.current.preview, undefined);
  await change(() => context.close());
  assert.equal(view.current.details, undefined);

  // Null keeps the built-in panel.
  await view.open('folder');
  assert.equal(view.find('data-explorer-details-header').length, 1);
  await view.update({ features: { download: false }, renderDetails: value => { context = value; return h('p', null, '独自'); } });
  assert.equal(context.actions.download, undefined);
  await view.update({ renderDetails: () => { throw new Error('失敗'); } });
  assert.ok(textOf(view.panel()).includes('表示できませんでした'));
  assert.equal(textOf(view.panel().findByType('mock-dialog-title')), 'Documents');
});
