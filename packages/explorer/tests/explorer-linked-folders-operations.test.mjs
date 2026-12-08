import { packageRoot } from './test-paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { act, createElement as h, StrictMode } from 'react';
import { create } from 'react-test-renderer';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const output = await build({ absWorkingDir: packageRoot, stdin: { contents: `
  export { useExplorerWorkspace } from './src/state/use-explorer-workspace.ts';
  export { useExplorerViewController } from './src/state/use-explorer-controller.ts';
  export { ExplorerProvider } from './src/state/explorer-context.tsx';
  export { ExplorerHeader } from './src/ui/explorer-header.tsx';
  export { ExplorerFileList } from './src/ui/explorer-file-list.tsx';
  export { ExplorerSidebar } from './src/ui/explorer-sidebar.tsx';
  export { ExplorerDialogs } from './src/ui/explorer-dialogs.tsx';
  export { classifyExplorerLinkedAction, classifyExplorerLinkedUpload } from './src/model/linked-folders.ts';
  export { ExplorerUploadValidationError } from './src/model/upload.ts';
`, resolveDir: packageRoot, sourcefile: 'explorer-linked-folders-operations.tsx' }, bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{ name: 'shared-react-and-transparent-overlays', setup(builder) {
    builder.onResolve({ filter: /^(react|lucide-react)(\/.*)?$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
    builder.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'portal', namespace: 'linked-operations' }));
    builder.onResolve({ filter: /^radix-ui$/ }, () => ({ path: 'radix', namespace: 'linked-operations' }));
    builder.onLoad({ filter: /.*/, namespace: 'linked-operations' }, ({ path }) => ({ resolveDir: packageRoot, loader: 'tsx', contents: path === 'portal'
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
const { useExplorerWorkspace, useExplorerViewController, ExplorerProvider, ExplorerHeader, ExplorerFileList, ExplorerSidebar, ExplorerDialogs,
  classifyExplorerLinkedAction, classifyExplorerLinkedUpload, ExplorerUploadValidationError } = await import(
  `data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text + '\n//# sourceURL=explorer-linked-folders-operations.mjs').toString('base64')}`);
const change = async callback => { await act(async () => { await callback(); }); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const entry = (id, name, kind = 'file', parent = 'root', extra = {}) => ({ id, name, parent, kind, size: kind === 'file' ? 4 : 0,
  mime: kind === 'file' ? 'text/plain' : '', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null,
  createdAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:00:00Z', favorite: 0, ...extra });
const initialEntries = () => [entry('link', '営業資料', 'folder', 'root', { linked: true, attributes: { site: 'sales' } }),
  entry('docs', '資料', 'folder'), entry('note', 'Note.txt')];
const refusal = 'リンクされたフォルダの中では、この操作は利用できません';
const ids = entries => entries.map(item => item.id);

/** A stand-in for the source a link leads to: it holds its own items and changes them when asked. */
function createSource(only) {
  const items = new Map([['sp-folder', { name: '提案書', kind: 'folder', parent: 'link' }], ['sp-archive', { name: '保管', kind: 'folder', parent: 'link' }],
    ['sp-top', { name: '概要.pdf', kind: 'file', parent: 'link' }], ['sp-file', { name: '見積.xlsx', kind: 'file', parent: 'sp-folder' }]]);
  const calls = [], requests = [];
  let next = 0, gate = null;
  const record = async (name, request, context, summary, apply) => {
    calls.push([name, ...summary]); requests.push({ name, request, context });
    if (gate) await gate.promise;
    apply();
  };
  const add = (parent, name, kind) => { const id = `sp-new-${++next}`; items.set(id, { name, kind, parent }); return id; };
  const operations = {
    rename: (request, context) => record('rename', request, context, [request.entry.id, request.name], () => { items.get(request.entry.id).name = request.name; }),
    delete: (request, context) => record('delete', request, context, [ids(request.entries)], () => { for (const item of request.entries) items.delete(item.id); }),
    move: (request, context) => record('move', request, context, [ids(request.entries), request.folder.id], () => { for (const item of request.entries) items.get(item.id).parent = request.folder.id; }),
    copy: (request, context) => record('copy', request, context, [ids(request.entries), request.folder.id], () => { for (const item of request.entries) add(request.folder.id, items.get(item.id).name, items.get(item.id).kind); }),
    createFolder: (request, context) => record('createFolder', request, context, [request.folder.id, request.name], () => { add(request.folder.id, request.name, 'folder'); }),
    createFile: (request, context) => record('createFile', request, context, [request.folder.id, request.name], () => { add(request.folder.id, request.name, 'file'); }),
    upload: (request, context) => record('upload', request, context, [request.folder.id, request.files.map(file => file.relativePath)], () => { for (const file of request.files) add(request.folder.id, file.name, 'file'); }),
  };
  return { items, calls, requests,
    hold() { gate = deferred(); return gate; }, release() { gate?.resolve(); gate = null; },
    linkedFolders: {
      load: ({ folder }) => { calls.push(['load', folder.id]); return [...items].filter(([, item]) => item.parent === folder.id).map(([id, item]) => entry(id, item.name, item.kind, folder.id)); },
      operations: only ? Object.fromEntries(only.map(name => [name, operations[name]])) : operations,
    } };
}

async function mount(t, source = createSource(), supplied = {}, ui = true) {
  let workspace, controller, renderer;
  const events = [];
  let props = { initialEntries: initialEntries(), onSave() {}, ui: { thumbnails: false }, onEvent: event => events.push(event),
    linkedFolders: source.linkedFolders, ...supplied };
  function App() {
    workspace = useExplorerWorkspace(props);
    controller = useExplorerViewController(props, workspace, 'main', null);
    return ui ? h(ExplorerProvider, { value: controller }, h(ExplorerHeader), h(ExplorerSidebar), h(ExplorerFileList), h(ExplorerDialogs)) : null;
  }
  await change(() => { renderer = create(h(StrictMode, null, h(App))); });
  t.after(async () => { await change(() => renderer.unmount()); });
  const view = { source, events, get current() { return controller; }, get draft() { return workspace.draft; }, get api() { return workspace.commands.handle; },
    get root() { return renderer.root; },
    operations: () => events.filter(event => event.type === 'linked-operation'),
    async update(patch) { props = { ...props, ...patch }; await change(() => renderer.update(h(StrictMode, null, h(App)))); },
    unmount() { renderer.unmount(); },
    async open(id) { await change(() => controller.navigate(id)); await change(() => {}); },
    command: action => classifyExplorerLinkedAction(workspace.draft.getEntries(), action),
    /** Ask the draft directly, as the menus, dialogs and the ref API do in the end. */
    async run(action, execution) { let result; await change(async () => { result = await workspace.draft.prepareLinked(view.command(action), execution).run(); }); return result; },
  };
  await view.open('link');
  source.calls.length = 0;
  return view;
}
const textOf = node => typeof node === 'string' ? node : (node?.children ?? []).map(textOf).join('');
const label = node => node.children.filter(child => typeof child === 'string').join('') || textOf(node);
const toolbar = (view, name) => view.root.findAll(node => node.type === 'button' && node.props['aria-label'] === name)[0];
const contextMenu = (view, id) => {
  let node = view.root.findAll(child => typeof child.type === 'string' && child.props['data-explorer-entry-id'] === id)[0];
  while (node && node.type !== 'mock-context-root') node = node.parent;
  return node;
};
const background = view => view.root.findAll(node => node.type === 'mock-context-content' && 'data-explorer-background-menu' in node.props)[0];
const openBackground = async view => {
  let node = background(view);
  while (node.type !== 'mock-context-root') node = node.parent;
  await change(() => node.props.onOpenChange(true));
};
const item = (menu, name) => {
  const found = menu.findAll(node => node.type === 'mock-context-item' && label(node) === name);
  assert.equal(found.length, 1, `${name} appears once`); return found[0];
};
const disabledIn = (menu, names) => Object.fromEntries(names.map(name => [name, Boolean(item(menu, name).props.disabled)]));
const all = (names, value) => Object.fromEntries(names.map(name => [name, value]));

test('an operation the host takes on is carried out by the host at once, and the folders involved are listed again', async t => {
  const view = await mount(t, createSource(), {}, false);
  const { source } = view;
  await view.open('sp-folder'); source.calls.length = 0;

  assert.equal(await view.run({ action: 'rename', ids: ['sp-top'], name: ' 概要2.pdf ' }), true);
  assert.deepEqual(source.calls, [['rename', 'sp-top', '概要2.pdf'], ['load', 'link']]);
  const { request, context } = source.requests[0];
  assert.deepEqual([request.link.id, request.link.linked, request.link.attributes], ['link', true, { site: 'sales' }]);
  assert.deepEqual([request.entry.id, request.entry.name, request.entry.linkId, request.entry.path], ['sp-top', '概要.pdf', 'link', '/営業資料/概要.pdf']);
  assert.equal(context.signal.aborted, false);
  assert.equal(Object.isFrozen(request) && Object.isFrozen(request.entry), true);
  assert.equal(view.draft.getEntries().find(item => item.id === 'sp-top').name, '概要2.pdf');

  source.calls.length = 0;
  assert.equal(await view.run({ action: 'move', ids: ['sp-top'], parent: 'sp-folder' }), true);
  assert.deepEqual(source.calls[0], ['move', ['sp-top'], 'sp-folder']);
  assert.deepEqual(source.calls.slice(1).sort(), [['load', 'link'], ['load', 'sp-folder']], 'where it came from and where it went');
  assert.equal(view.draft.getEntries().find(item => item.id === 'sp-top').parent, 'sp-folder');

  source.calls.length = 0;
  assert.equal(await view.run({ action: 'copy', ids: ['sp-top'], parent: 'link' }), true);
  assert.deepEqual(source.calls, [['copy', ['sp-top'], 'link'], ['load', 'link']]);
  assert.deepEqual(source.requests.at(-1).request.folder.id, 'link');

  source.calls.length = 0;
  assert.equal(await view.run({ action: 'create', name: '新規', parent: 'sp-folder' }), true);
  assert.equal(await view.run({ action: 'createFile', parent: 'link' }), true);
  assert.deepEqual(source.calls, [['createFolder', 'sp-folder', '新規'], ['load', 'sp-folder'], ['createFile', 'link', '新しいファイル.txt'], ['load', 'link']]);

  source.calls.length = 0;
  assert.equal(await view.run({ action: 'delete', ids: ['sp-folder', 'sp-file'] }), true);
  assert.deepEqual(source.calls, [['delete', ['sp-folder']], ['load', 'link']], 'a folder takes what it holds along');
  assert.equal(view.draft.getEntries().some(item => ['sp-folder', 'sp-file', 'sp-top'].includes(item.id)), false);

  // Nothing of this is a change to the listing.
  assert.equal(view.draft.getDirty(), false);
  assert.deepEqual(ids(view.draft.getListingEntries()), ['link', 'docs', 'note']);
  assert.equal(view.events.some(event => event.type === 'change' || event.type === 'edit-mode'), false);
  const reported = view.operations();
  assert.deepEqual(reported.slice(0, 2).map(event => [event.status, event.operation, event.linkId, event.entryIds, event.name]),
    [['start', 'rename', 'link', ['sp-top'], '概要2.pdf'], ['success', 'rename', 'link', ['sp-top'], '概要2.pdf']]);
  assert.deepEqual(reported.filter(event => event.status === 'success').map(event => [event.operation, event.folderId]),
    [['rename', undefined], ['move', 'sp-folder'], ['copy', 'link'], ['createFolder', 'sp-folder'], ['createFile', 'link'], ['delete', undefined]]);
});

test('what cannot be done is refused before the host is asked', async t => {
  const source = createSource(['rename', 'delete']);
  const view = await mount(t, source, {}, false);
  const prepare = action => view.draft.prepareLinked(view.command(action));
  assert.throws(() => prepare({ action: 'move', ids: ['sp-top'], parent: 'sp-folder' }), { message: refusal });
  assert.throws(() => prepare({ action: 'create', name: 'X', parent: 'link' }), { message: refusal });
  assert.throws(() => view.draft.prepareLinked(classifyExplorerLinkedUpload(view.draft.getEntries(), 'link'), { files: [new File(['x'], 'x.txt')] }), { message: refusal });
  // The host's own answer comes first and keeps its words.
  await view.update({ getEntryPermissions: target => target.id === 'sp-top' ? { rename: { allowed: false, message: '承認済みの文書です' } } : undefined });
  assert.throws(() => prepare({ action: 'rename', ids: ['sp-top'], name: 'x.pdf' }), { message: '承認済みの文書です' });
  assert.equal(typeof prepare({ action: 'delete', ids: ['sp-top'] }).run, 'function');
  // A command prepared for entries that have gone since is not sent.
  const stale = view.command({ action: 'delete', ids: ['sp-top'] });
  source.items.delete('sp-top');
  await change(() => view.draft.reloadLinkedFolder('link'));
  assert.throws(() => view.draft.prepareLinked(stale), /対象の項目が更新されています/);
  await view.update({ readOnly: true });
  assert.throws(() => prepare({ action: 'delete', ids: ['sp-folder'] }), /読み取り専用/);
  assert.deepEqual(source.calls.filter(([name]) => name !== 'load'), []);
  assert.deepEqual(view.operations(), []);
});

test('a failure at the source is reported with its message, and the folders are listed again all the same', async t => {
  const source = createSource();
  source.linkedFolders.operations = { ...source.linkedFolders.operations,
    rename() { source.calls.push(['rename']); source.items.get('sp-top').name = '途中まで.pdf'; throw new Error('同じ名前のファイルがあります'); } };
  const view = await mount(t, source, {}, false);
  await change(async () => assert.rejects(view.draft.prepareLinked(view.command({ action: 'rename', ids: ['sp-top'], name: 'x.pdf' })).run(), { message: '同じ名前のファイルがあります' }));
  assert.deepEqual(source.calls, [['rename'], ['load', 'link']]);
  assert.equal(view.draft.getEntries().find(item => item.id === 'sp-top').name, '途中まで.pdf', 'what the source holds now is shown');
  assert.deepEqual(view.operations().map(event => [event.status, event.message]), [['start', undefined], ['error', '同じ名前のファイルがあります']]);
  assert.equal(view.draft.isImporting(), false);
  assert.equal(await view.run({ action: 'delete', ids: ['sp-top'] }), true, 'the next operation is not held back');
});

test('one operation runs at a time, and saving waits for it', async t => {
  const source = createSource();
  let saves = 0;
  const view = await mount(t, source, { onSave: () => { saves++; } }, false);
  await change(() => view.draft.apply({ action: 'create', name: '下書き', parent: 'root' }));
  const gate = source.hold();
  let first;
  await change(() => { first = view.draft.prepareLinked(view.command({ action: 'rename', ids: ['sp-top'], name: 'a.pdf' })).run(); });
  assert.equal(view.draft.isImporting(), true); assert.equal(view.draft.importing, true);
  assert.throws(() => view.draft.prepareLinked(view.command({ action: 'delete', ids: ['sp-archive'] })), /リンクされたフォルダでの処理が完了するまでお待ちください/);
  await change(async () => assert.equal(await view.current.saveChanges(), false));
  assert.equal(saves, 0);
  // The listing itself stays editable meanwhile.
  await change(() => view.draft.apply({ action: 'rename', ids: ['note'], name: 'Note2.txt' }));
  await change(async () => { source.release(); gate.resolve(); assert.equal(await first, true); });
  assert.equal(view.draft.isImporting(), false);
  await change(async () => assert.equal(await view.current.saveChanges(), true));
  assert.equal(saves, 1);
});

test('a cancelled operation ends at once, even when the host goes on, and shows what the source holds', async t => {
  const source = createSource();
  const view = await mount(t, source, {}, false);
  source.hold();
  const controller = new AbortController();
  let running;
  await change(() => { running = view.draft.prepareLinked(view.command({ action: 'delete', ids: ['sp-top'] }), { signal: controller.signal }).run(); });
  await change(async () => { controller.abort(); assert.equal(await running, false); });
  assert.equal(source.requests[0].context.signal.aborted, true);
  assert.equal(view.draft.isImporting(), false);
  assert.deepEqual(view.operations().map(event => event.status), ['start', 'cancelled']);
  assert.deepEqual(source.calls, [['delete', ['sp-top']], ['load', 'link']]);
  // The host has not answered yet, and the next command is taken all the same.
  const next = view.draft.prepareLinked(view.command({ action: 'rename', ids: ['sp-folder'], name: '提案書2' }));
  await change(() => source.release());
  await change(async () => assert.equal(await next.run(), true, 'a host that ignores the signal holds nothing back'));
});

test('a command that changes nothing asks nothing', async t => {
  const view = await mount(t, createSource(), {}, false);
  assert.equal(view.draft.prepareLinked(view.command({ action: 'move', ids: ['sp-top'], parent: 'link' })), null);
  assert.equal(view.draft.prepareLinked(view.command({ action: 'rename', ids: ['sp-top'], name: '概要.pdf' })), null);
  assert.equal(view.draft.prepareLinked(classifyExplorerLinkedUpload(view.draft.getEntries(), 'link'), { files: [] }), null);
  assert.deepEqual(view.source.calls, []);
});

test('uploaded files are named and limited as for the listing, and handed to the host as they are', async t => {
  const source = createSource();
  const view = await mount(t, source, { upload: { allowedExtensions: ['.txt', '.mp4'], maxFileSizeBytes: 8 } }, false);
  const upload = (files, parent = 'link') => view.draft.prepareLinked(classifyExplorerLinkedUpload(view.draft.getEntries(), parent), { files });
  const nested = new File(['abc'], 'b.txt'); Object.defineProperty(nested, 'webkitRelativePath', { value: '案件 /b.txt' });
  const prepared = upload([new File(['a'], ' a.txt '), nested, new File(['v'], 'clip.mp4')], 'sp-folder');
  assert.deepEqual(prepared.rejections, []);
  await change(async () => assert.equal(await prepared.run(), true));
  assert.deepEqual(source.calls, [['upload', 'sp-folder', ['a.txt', '案件/b.txt', 'clip.mp4']], ['load', 'sp-folder']]);
  const sent = source.requests[0].request;
  assert.deepEqual(sent.files.map(file => [file.name, file.file instanceof File]), [['a.txt', true], ['b.txt', true], ['clip.mp4', true]]);
  assert.deepEqual([sent.folder.id, sent.link.id], ['sp-folder', 'link']);
  assert.deepEqual(view.operations().map(event => [event.status, event.operation, event.folderId, event.fileCount, event.rejections]),
    [['start', 'upload', 'sp-folder', 3, []], ['success', 'upload', 'sp-folder', 3, []]]);
  assert.throws(() => upload([new File(['a'], 'a.exe')]), ExplorerUploadValidationError);
  assert.throws(() => upload([new File(['123456789'], 'big.txt')]), ExplorerUploadValidationError);
  assert.throws(() => upload([new File(['a'], 'a:b.txt')]), /名前/);
  // A refused batch is reported as a refused upload into the listing is.
  assert.deepEqual(view.events.filter(event => event.type === 'upload').map(event => [event.status, event.parentId, event.parentPath, event.attemptedCount, event.rejections.map(rejection => rejection.name)]),
    [['rejected', 'link', '/営業資料', 1, ['a.exe']], ['rejected', 'link', '/営業資料', 1, ['big.txt']]]);
  // Told to leave unsuitable files out, the rest is sent and the omissions are returned.
  await view.update({ upload: { allowedExtensions: ['.txt'], invalidFileBehavior: 'skip' } });
  const partial = upload([new File(['a'], 'ok.txt'), new File(['a'], 'no.exe')]);
  assert.deepEqual(partial.rejections.map(rejection => rejection.name), ['no.exe']);
  await change(async () => assert.equal(await partial.run(), true));
  assert.deepEqual(source.calls.at(-2), ['upload', 'link', ['ok.txt']]);
  assert.deepEqual(view.operations().at(-1).rejections.map(rejection => rejection.name), ['no.exe'], 'what was left out is reported with the operation');
  assert.equal(view.operations().at(-1).fileCount, 1);
  assert.throws(() => upload([new File(['a'], 'no.exe')]), ExplorerUploadValidationError, 'nothing is left to send');
});

test('inside a link, the menus and buttons offer exactly what the host takes on', async t => {
  const view = await mount(t, createSource(['rename', 'delete', 'upload']));
  const menu = contextMenu(view, 'sp-top');
  assert.deepEqual(disabledIn(menu, ['名前を変更', '削除', 'コピー', '切り取り', '移動先を選択', 'コピー先を選択', 'お気に入りに追加']),
    { 名前を変更: false, 削除: false, ...all(['コピー', '切り取り', '移動先を選択', 'コピー先を選択', 'お気に入りに追加'], true) });
  await change(() => view.current.setSelected(['sp-top']));
  assert.equal(Boolean(toolbar(view, '削除').props.disabled), false); assert.equal(Boolean(toolbar(view, '名前の変更').props.disabled), false);
  assert.equal(toolbar(view, 'コピー').props.title, refusal);
  await openBackground(view);
  assert.deepEqual(disabledIn(background(view), ['新しいファイル', '新しいフォルダ', 'ファイルをアップロード', 'フォルダをアップロード']),
    { 新しいファイル: true, 新しいフォルダ: true, ファイルをアップロード: false, フォルダをアップロード: false });
  assert.deepEqual(Object.keys(view.current.emptyStateActions).sort(), ['addFiles', 'addFolders']);
  // Switched off or read-only for the whole Explorer, it is off inside a link as well.
  await view.update({ readOnly: true });
  assert.equal(await view.current.act('delete', ['sp-top']), false);
  assert.deepEqual(view.source.calls, []);
});

test('the dialogs, the inline editor, the clipboard, a drop and the ref API all hand the command to the host', async t => {
  const view = await mount(t);
  const { source } = view;
  const done = async callback => { let result; await change(async () => { result = await callback(); }); await change(() => {}); return result; };
  const last = () => source.calls.filter(([name]) => name !== 'load').at(-1);
  // What a folder of the link holds is known once the folder has been shown.
  await view.open('sp-folder'); await view.open('link');

  // The delete dialog says that this is done at the source, not kept until a save.
  await change(() => view.current.showModal('delete', ['sp-top']));
  assert.match(textOf(view.root.findByType('mock-alert-description')), /リンク先からすぐに削除され/);
  assert.equal(await done(() => view.current.submitModal()), true);
  assert.deepEqual(last(), ['delete', ['sp-top']]);
  assert.equal(view.current.modal, null);
  assert.equal(view.current.notification.message, 'リンク先から削除しました');
  assert.deepEqual(ids(view.current.visible).sort(), ['sp-archive', 'sp-folder']);

  // A new folder is named in the usual dialog; an unsuitable name is refused there.
  await change(() => view.current.showModal('create'));
  await change(() => view.current.setName('a/b'));
  assert.equal(await done(() => view.current.submitModal()), false);
  assert.notEqual(view.current.modalError, ''); assert.equal(view.current.modal.type, 'create');
  await change(() => view.current.setName('議事録'));
  assert.equal(await done(() => view.current.submitModal()), true);
  assert.deepEqual(last(), ['createFolder', 'link', '議事録']);

  // Destinations are the folders of the same link; the listing's folders and the root are not offered.
  await change(() => view.current.showModal('move', ['sp-file']));
  const offered = view.root.findAll(node => node.type === 'button' && 'aria-pressed' in node.props).map(textOf);
  assert.deepEqual(offered.sort(), ['営業資料', '営業資料 / 保管', '営業資料 / 提案書', '営業資料 / 議事録'].sort());
  await change(() => view.current.setDestination('sp-archive'));
  assert.equal(await done(() => view.current.submitModal()), true);
  assert.deepEqual(last(), ['move', ['sp-file'], 'sp-archive']);

  // Renaming in place.
  await view.open('sp-archive');
  await change(() => view.current.startRename(['sp-file']));
  assert.equal(view.current.renamingEntryId, 'sp-file');
  await change(() => view.current.setRenameValue('見積（確定）'));
  assert.equal(await done(() => view.current.commitRename()), true);
  assert.deepEqual(last(), ['rename', 'sp-file', '見積（確定）.xlsx']);
  assert.equal(view.current.renamingEntryId, null);
  assert.equal(view.current.visible[0].name, '見積（確定）.xlsx');

  // Cut and paste inside the link; pasting outside it is refused with the reason.
  await change(() => view.current.copyToClipboard('move', ['sp-file']));
  await view.open('docs');
  assert.equal(await done(() => view.current.paste()), false);
  assert.equal(view.current.notification.message, 'リンクされたフォルダの中の項目は、そのリンクの外へ移動・コピーできません');
  await view.open('sp-folder');
  assert.equal(await done(() => view.current.paste()), true);
  assert.deepEqual(last(), ['move', ['sp-file'], 'sp-folder']);
  assert.equal(view.current.clipboard, null);

  // A drop of files, and of entries of the same link.
  const over = (id, types, ctrlKey = false) => {
    const event = { dataTransfer: { types, dropEffect: 'unset' }, ctrlKey, preventDefault() {}, stopPropagation() {} };
    view.current.allowDrop(event, id);
    return event.dataTransfer.dropEffect;
  };
  assert.equal(over('link', ['Files']), 'copy');
  await change(() => view.current.startDrag({ preventDefault() {}, dataTransfer: { setData() {}, setDragImage() {} }, currentTarget: null }, view.current.visible[0]));
  assert.equal(over('sp-archive', ['application/x-explorer']), 'move');
  assert.equal(over('docs', ['application/x-explorer']), 'none', 'not out of the link');
  await change(() => view.current.endDrag());
  assert.equal(await done(() => view.current.addLocalFiles([new File(['x'], '追加.txt')])), true);
  assert.deepEqual(last(), ['upload', 'sp-folder', ['追加.txt']]);
  assert.equal(view.current.notification.message, 'リンク先に1ファイルを追加しました');

  // The ref API.
  assert.equal(await done(() => view.api.execute({ action: 'copy', ids: ['sp-file'], parent: 'link' })), true);
  assert.deepEqual(last(), ['copy', ['sp-file'], 'link']);
  assert.equal(await done(() => view.api.upload([new File(['y'], 'api.txt')], 'sp-archive')), true);
  assert.deepEqual(last(), ['upload', 'sp-archive', ['api.txt']]);
  assert.equal(await done(() => view.api.execute({ action: 'move', ids: ['sp-file'], parent: 'docs' })), false);
  assert.equal(await done(() => view.api.reloadLinkedFolder('link')), true);
  assert.equal(await done(() => view.api.reloadLinkedFolder('docs')), false);
  assert.equal(view.api.getEntries().find(item => item.id === 'sp-file').linkId, 'link');
  assert.equal(view.current.dirty, false);
});

test('progress is shown with a way to cancel, and a failure is reported with what the host said', async t => {
  const source = createSource();
  const view = await mount(t, source);
  source.hold();
  let running;
  await change(() => { running = view.current.act('delete', ['sp-top']); });
  assert.deepEqual([view.current.notification.kind, view.current.notification.message], ['progress', 'リンク先から削除しています']);
  assert.equal(view.current.importing, true);
  await change(async () => { view.current.notification.cancelImport(); assert.equal(await running, false); });
  assert.deepEqual([view.current.notification.kind, view.current.notification.message], ['info', '処理を中止しました']);
  assert.equal(source.requests[0].context.signal.aborted, true);
  await change(() => source.release());

  source.linkedFolders.operations = { ...source.linkedFolders.operations, rename() { throw new Error('権限がありません'); } };
  await view.update({ linkedFolders: { ...source.linkedFolders } });
  let result;
  await change(async () => { result = await view.current.act('rename', ['sp-archive'], { name: '保管2' }); });
  assert.equal(result, false);
  assert.deepEqual([view.current.notification.kind, view.current.notification.message, view.current.notification.description],
    ['error', 'リンク先で処理できませんでした', '権限がありません']);
});

test('a host menu item’s change on what a link shows goes to the host as well', async t => {
  const source = createSource();
  const view = await mount(t, source, { getContextMenuItems: context => context.target.kind !== 'entry' ? [] : [
    { id: 'archive', label: '保管へ移動', onSelect: () => ({ change: { type: 'action', action: { action: 'move', ids: [context.target.entry.id], parent: 'sp-archive' } } }) },
    { id: 'attach', label: '添付', onSelect: () => ({ change: { type: 'upload', files: [new File(['z'], 'menu.txt')], parentId: 'sp-folder' } }) }] });
  const select = async id => {
    const menu = view.current.getCustomContextMenu(view.current.entries.find(item => item.id === 'sp-top'));
    await change(() => view.current.runCustomContextMenu(menu, menu.items.find(candidate => candidate.id === id)));
    await change(() => {});
  };
  await select('archive');
  assert.deepEqual(source.calls.find(([name]) => name === 'move'), ['move', ['sp-top'], 'sp-archive']);
  assert.equal(view.current.notification.kind, 'success');
  await select('attach');
  assert.deepEqual(source.calls.find(([name]) => name === 'upload'), ['upload', 'sp-folder', ['menu.txt']]);
  assert.equal(view.current.dirty, false);
});

test('turning the Explorer read-only tells the host to stop; discarding the listing’s changes does not', async t => {
  const source = createSource();
  const view = await mount(t, source, {}, false);
  source.hold();
  let running;
  await change(() => { running = view.draft.prepareLinked(view.command({ action: 'delete', ids: ['sp-top'] })).run(); });
  await change(() => view.draft.apply({ action: 'rename', ids: ['note'], name: 'Note2.txt' }));
  await change(() => view.draft.discard());
  assert.equal(view.draft.getDirty(), false);
  assert.equal(source.requests[0].context.signal.aborted, false, 'the listing and the link’s source are changed separately');
  assert.equal(view.draft.isImporting(), true);
  await view.update({ readOnly: true });
  assert.equal(source.requests[0].context.signal.aborted, true);
  await change(async () => assert.equal(await running, false));
  assert.deepEqual(view.operations().map(event => event.status), ['start', 'cancelled']);
  await change(() => source.release());
});

test('an Explorer that is taken off the page while the host works tells it to stop', async t => {
  const source = createSource();
  const view = await mount(t, source);
  source.hold();
  await change(() => { void view.current.act('delete', ['sp-top']); });
  assert.equal(source.requests[0].context.signal.aborted, false);
  await change(() => view.unmount());
  assert.equal(source.requests[0].context.signal.aborted, true);
  source.release();
});

test('files that the upload limits refuse are reported as for the listing, and nothing unsuitable reaches the host', async t => {
  const source = createSource();
  const view = await mount(t, source, { upload: { allowedExtensions: ['.txt'] } });
  const add = async files => { let result; await change(async () => { result = await view.current.addLocalFiles(files); }); await change(() => {}); return result; };
  assert.equal(await add([new File(['a'], 'a.exe'), new File(['a'], 'ok.txt')]), false);
  assert.deepEqual([view.current.notification.kind, view.current.notification.message], ['error', '1ファイルが条件に合わないため、追加を中止しました']);
  assert.equal(view.current.notification.details[0].message, 'a.exe');
  assert.deepEqual(source.calls, []);
  await view.update({ upload: { allowedExtensions: ['.txt'], invalidFileBehavior: 'skip' } });
  assert.equal(await add([new File(['a'], 'ok.txt'), new File(['a'], 'no.exe')]), true);
  assert.deepEqual([view.current.notification.kind, view.current.notification.message], ['info', 'リンク先に1ファイルを追加し、1ファイルを除外しました']);
  assert.equal(view.current.notification.details[0].message, 'no.exe');
  assert.deepEqual(source.calls[0], ['upload', 'link', ['ok.txt']]);
  // The ref API answers false and leaves the same notice.
  let result;
  await change(async () => { result = await view.api.upload([new File(['a'], 'b.exe')], 'sp-folder'); });
  assert.equal(result, false);
  assert.equal(view.current.notification.kind, 'error');
  assert.equal(source.calls.filter(([name]) => name === 'upload').length, 1);
});
