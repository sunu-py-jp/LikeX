import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement as h, StrictMode } from 'react';
import { create } from 'react-test-renderer';
import { build } from 'esbuild';
import { packageRoot } from './test-paths.mjs';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const output = await build({ absWorkingDir: packageRoot, stdin: { contents: `
  export { useExplorerDraft } from './src/state/use-explorer-draft.ts';
`, sourcefile: 'linked-folders-loading-tests.ts', resolveDir: packageRoot }, bundle: true, platform: 'node', format: 'esm', write: false,
plugins: [{ name: 'shared-react', setup(builder) { builder.onResolve({ filter: /^react(\/.*)?$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true })); } }] });
const { useExplorerDraft } = await import(
  `data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text + '\n//# sourceURL=explorer-linked-folders-loading-tests.mjs').toString('base64')}`);
const change = async callback => { await act(async () => { await callback(); }); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const entry = (id, parent = 'root', kind = 'file', name = kind === 'folder' ? id : `${id}.txt`, extra = {}) => ({ id, parent, kind, name,
  size: kind === 'file' ? 4 : 0, mime: kind === 'file' ? 'text/plain' : '', favorite: 0,
  createdAt: '2026-10-03T00:00:00.000Z', updatedAt: '2026-10-03T00:00:00.000Z', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null, ...extra });
const folder = (id, parent = 'root') => entry(id, parent, 'folder');
const link = (id = 'link', parent = 'root') => entry(id, parent, 'folder', id, { linked: true, attributes: { site: 'sales' } });
const source = { link: () => [folder('sp-folder', 'link'), entry('sp-top', 'link')], 'sp-folder': () => [entry('sp-file', 'sp-folder')] };
const ids = entries => entries.map(item => item.id);
async function mount(t, supplied = {}) {
  let current, renderer, closed = false;
  const events = [];
  let options = { initialEntries: [], onSave: () => {}, onEvent: event => events.push(event), ...supplied };
  function Probe() { current = useExplorerDraft(options); return null; }
  const tree = () => h(StrictMode, null, h(Probe));
  await change(() => { renderer = create(tree()); });
  const unmount = async () => { if (!closed) { closed = true; await change(() => renderer.unmount()); } };
  t.after(unmount);
  return { get current() { return current; }, events, unmount,
    async update(patch) { options = { ...options, ...patch }; await change(() => renderer.update(tree())); } };
}
async function load(hook, id, options) { let result; await change(async () => { result = await hook.current.loadFolder(id, options); }); return result; }
async function reload(hook, id) { let result; await change(async () => { result = await hook.current.reloadLinkedFolder(id); }); return result; }
const loads = hook => hook.events.filter(event => event.type === 'folder-load');

test('opening a link asks the host for its listing and shows it beside the listing, without anything to save', async t => {
  const calls = [], dirty = [];
  const hook = await mount(t, { initialEntries: [link(), entry('note')], onDirtyChange: value => dirty.push(value),
    linkedFolders: { load(request, context) { calls.push({ request, aborted: context.signal.aborted }); return source[request.folder.id](); } } });
  assert.equal(hook.current.folderLoadingEnabled, false); assert.equal(hook.current.onDemandFolders, true);
  assert.equal(hook.current.getFolderLoadState('link').status, 'unloaded');
  assert.equal(hook.current.getFolderLoadState('root').status, 'loaded');
  assert.equal(await load(hook, 'link'), true);
  assert.deepEqual(ids(hook.current.entries), ['link', 'note', 'sp-folder', 'sp-top']);
  assert.deepEqual(ids(hook.current.getEntries()), ['link', 'note', 'sp-folder', 'sp-top']);
  assert.deepEqual(ids(hook.current.listingEntries), ['link', 'note']);
  assert.equal(hook.current.getFolderLoadState('link').status, 'loaded');
  assert.equal(hook.current.getFolderLoadState('sp-folder').status, 'unloaded');
  const { request } = calls[0];
  assert.deepEqual([request.link.id, request.link.linked, request.link.attributes, request.link.path], ['link', true, { site: 'sales' }, '/link']);
  assert.deepEqual([request.folder.id, request.folder.linkId], ['link', undefined]);
  assert.equal(calls[0].aborted, false);
  assert.equal(await load(hook, 'sp-folder'), true); assert.equal(await load(hook, 'sp-folder'), true); assert.equal(await load(hook, 'link', { recursive: true }), true);
  assert.equal(calls.length, 2);
  assert.deepEqual([calls[1].request.link.id, calls[1].request.folder.id, calls[1].request.folder.linkId, calls[1].request.folder.path],
    ['link', 'sp-folder', 'link', '/link/sp-folder']);
  assert.deepEqual(ids(hook.current.entries), ['link', 'note', 'sp-folder', 'sp-top', 'sp-file']);
  assert.deepEqual(loads(hook).map(event => [event.status, event.folderId, event.linkId, event.path, event.addedCount]), [
    ['start', 'link', 'link', '/link', undefined], ['success', 'link', 'link', '/link', 2],
    ['start', 'sp-folder', 'link', '/link/sp-folder', undefined], ['success', 'sp-folder', 'link', '/link/sp-folder', 1]]);
  assert.equal(hook.current.dirty, false); assert.ok(dirty.every(value => value === false));
  assert.ok(!hook.events.some(event => event.type === 'change'));
});

test('a link added in the draft is loaded before it is saved, and saving sends the link and nothing it shows', async t => {
  let saved;
  const hook = await mount(t, { initialEntries: [entry('note')], onSave: payload => { saved = payload; },
    linkedFolders: { load: ({ link: target, folder: listed }) => [entry('inside', listed.id, 'file', 'inside.txt', { attributes: { from: target.attributes.site } })] } });
  assert.equal(hook.current.onDemandFolders, true);
  await change(() => hook.current.apply({ action: 'create', name: 'Shared', linked: true, attributes: { site: 'hr' } }));
  const created = hook.current.entries.find(item => item.name === 'Shared');
  assert.equal(created.linked, true);
  assert.equal(await load(hook, created.id), true);
  assert.deepEqual(hook.current.entries.find(item => item.id === 'inside').attributes, { from: 'hr' });
  await change(async () => assert.equal(await hook.current.save(), true));
  assert.deepEqual(ids(saved.entries), ['note', created.id]); assert.equal(saved.scope, undefined);
  assert.deepEqual(ids(saved.changes.created), [created.id]); assert.deepEqual(saved.changes.updated, []); assert.deepEqual(saved.changes.deleted, []);
  // What was loaded stays after the save, and the link can be removed without reading it.
  assert.deepEqual(ids(hook.current.entries), ['note', created.id, 'inside']);
  await change(() => hook.current.apply({ action: 'delete', ids: [created.id] }));
  assert.deepEqual(ids(hook.current.entries), ['note']);
  await change(async () => assert.equal(await hook.current.save(), true));
  assert.deepEqual(ids(saved.changes.deleted), [created.id]);
});

test('loading again replaces a folder with the host’s current listing; folders below are asked again when they are next opened', async t => {
  let version = 1; const calls = [];
  const hook = await mount(t, { initialEntries: [link()], linkedFolders: { load({ folder: listed }) {
    calls.push(listed.id);
    if (listed.id === 'link') return version === 1 ? [folder('sp-folder', 'link'), entry('sp-top', 'link')] : [folder('sp-folder', 'link'), entry('sp-new', 'link')];
    return [entry(version === 1 ? 'sp-file' : 'sp-file-2', 'sp-folder')];
  } } });
  await load(hook, 'link'); await load(hook, 'sp-folder');
  version = 2;
  assert.equal(await reload(hook, 'link'), true);
  assert.deepEqual(ids(hook.current.entries).sort(), ['link', 'sp-file', 'sp-folder', 'sp-new']);
  assert.equal(hook.current.getFolderLoadState('link').status, 'loaded');
  assert.equal(hook.current.getFolderLoadState('sp-folder').status, 'unloaded');
  assert.equal(await load(hook, 'sp-folder'), true);
  assert.deepEqual(ids(hook.current.entries).sort(), ['link', 'sp-file-2', 'sp-folder', 'sp-new']);
  assert.deepEqual(calls, ['link', 'sp-folder', 'link', 'sp-folder']);
  // Only a link or a folder shown in one can be loaded again.
  assert.equal(await reload(hook, 'root'), false); assert.equal(await reload(hook, 'missing'), false);
  assert.equal(hook.current.dirty, false);
});

test('a failed load is reported and keeps what was shown; a retry can succeed', async t => {
  let attempt = 0;
  const hook = await mount(t, { initialEntries: [link(), entry('note')], linkedFolders: { load() {
    attempt++;
    if (attempt === 1) throw new Error('接続できません');
    if (attempt === 2) return [entry('note', 'link')];
    if (attempt === 4) return Promise.reject(new Error('期限切れ'));
    return [entry('sp-top', 'link')];
  } } });
  assert.equal(await load(hook, 'link'), false);
  assert.deepEqual([hook.current.getFolderLoadState('link').status, hook.current.getFolderLoadState('link').error], ['error', '接続できません']);
  assert.equal(await load(hook, 'link'), false);
  assert.match(hook.current.getFolderLoadState('link').error, /一覧の項目と重複/);
  assert.deepEqual(ids(hook.current.entries), ['link', 'note']);
  assert.equal(await load(hook, 'link'), true);
  assert.deepEqual(ids(hook.current.entries), ['link', 'note', 'sp-top']);
  // Loading again fails: the earlier listing stays, and the folder asks again later.
  assert.equal(await reload(hook, 'link'), false);
  assert.deepEqual(ids(hook.current.entries), ['link', 'note', 'sp-top']);
  assert.deepEqual([hook.current.getFolderLoadState('link').status, hook.current.getFolderLoadState('link').error], ['error', '期限切れ']);
  assert.deepEqual(loads(hook).map(event => event.status), ['start', 'error', 'start', 'error', 'start', 'success', 'start', 'error']);
  assert.equal(loads(hook)[1].message, '接続できません'); assert.equal(loads(hook)[1].linkId, 'link');
});

test('a listing with links but no way to load them says so instead of showing an empty folder', async t => {
  const hook = await mount(t, { initialEntries: [link(), folder('docs')] });
  assert.equal(hook.current.onDemandFolders, true);
  assert.equal(hook.current.getFolderLoadState('docs').status, 'loaded');
  assert.equal(await load(hook, 'link'), false);
  assert.match(hook.current.getFolderLoadState('link').error, /リンクされたフォルダを読み込む機能が設定されていません/);
  const plain = await mount(t, { initialEntries: [folder('docs')] });
  assert.equal(plain.current.onDemandFolders, false);
});

test('consumers of one folder share a request, and a response that arrives after a reload is not used', async t => {
  const calls = [];
  const hook = await mount(t, { initialEntries: [link()], linkedFolders: { load(_, context) { const response = deferred(); calls.push({ response, signal: context.signal }); return response.promise; } } });
  const first = new AbortController(); let one, two;
  await change(() => { one = hook.current.loadFolder('link', { signal: first.signal }); two = hook.current.loadFolder('link'); });
  assert.equal(calls.length, 1); assert.equal(hook.current.getFolderLoadState('link').status, 'loading');
  await change(() => first.abort()); assert.equal(await one, false); assert.equal(calls[0].signal.aborted, false);
  let again; await change(() => { again = hook.current.reloadLinkedFolder('link'); });
  assert.equal(await two, false); assert.equal(calls[0].signal.aborted, true); assert.equal(calls.length, 2);
  await change(() => calls[0].response.resolve([entry('old', 'link')]));
  assert.deepEqual(ids(hook.current.entries), ['link']);
  await change(() => calls[1].response.resolve([entry('new', 'link')])); assert.equal(await again, true);
  assert.deepEqual(ids(hook.current.entries), ['link', 'new']);
});

test('a refresh starts over: what links showed is dropped and loaded again on demand', async t => {
  let calls = 0;
  const hook = await mount(t, { initialEntries: [link(), entry('note')], onRefresh: () => [link(), entry('other')],
    linkedFolders: { load: () => [entry(`sp-${++calls}`, 'link')] } });
  await load(hook, 'link');
  assert.deepEqual(ids(hook.current.entries), ['link', 'note', 'sp-1']);
  await change(async () => assert.equal(await hook.current.refresh(), true));
  assert.deepEqual(ids(hook.current.entries), ['link', 'other']);
  assert.equal(hook.current.getFolderLoadState('link').status, 'unloaded');
  await load(hook, 'link');
  assert.deepEqual(ids(hook.current.entries), ['link', 'other', 'sp-2']);
});

test('saving does not wait for a link, and a link’s listing is not requested while a save is running', async t => {
  const persistence = deferred(), response = deferred(); let pending, signal;
  const hook = await mount(t, { initialEntries: [link(), entry('note')], onSave: () => persistence.promise,
    linkedFolders: { load(_, context) { signal = context.signal; return response.promise; } } });
  await change(() => hook.current.apply({ action: 'favorite', ids: ['note'] }));
  await change(() => { pending = hook.current.loadFolder('link'); });
  let saving; await change(() => { saving = hook.current.save(); });
  assert.equal(await pending, false); assert.equal(signal.aborted, true);
  assert.equal(await load(hook, 'link'), false);
  await change(() => persistence.resolve()); assert.equal(await saving, true);
  assert.equal(hook.current.getFolderLoadState('link').status, 'unloaded');
});

test('step-by-step loading and links live together: the link is never asked of onLoadFolder and is left out of the partial scope', async t => {
  const lazy = [], linked = []; let saved;
  const hook = await mount(t, { initialEntries: [folder('docs'), link('link', 'docs')], folderLoading: { initialLoadedFolderIds: ['root'] },
    onSave: payload => { saved = payload; },
    onLoadFolder: ({ folderId }) => { lazy.push(folderId); return folderId === 'docs' ? [link('link', 'docs'), folder('deep', 'docs')] : []; },
    linkedFolders: { load: ({ folder: listed }) => { linked.push(listed.id); return [entry('sp-top', listed.id)]; } } });
  assert.equal(hook.current.folderLoadingEnabled, true);
  assert.equal(await load(hook, 'docs', { recursive: true }), true);
  assert.deepEqual(lazy, ['docs', 'deep']); assert.deepEqual(linked, []);
  assert.equal(hook.current.getFolderLoadState('link').status, 'unloaded');
  // The link is renamed and moved without reading what it shows.
  await change(() => hook.current.apply({ action: 'rename', ids: ['link'], name: 'Renamed' }));
  await change(() => hook.current.apply({ action: 'move', ids: ['link'], parent: 'root' }));
  assert.equal(await load(hook, 'link'), true); assert.deepEqual(linked, ['link']);
  await change(async () => assert.equal(await hook.current.save(), true));
  assert.deepEqual([...saved.scope.loadedFolderIds].sort(), ['deep', 'docs', 'root']);
  assert.deepEqual(ids(saved.changes.updated), ['link']); assert.equal(saved.entries.some(item => item.id === 'sp-top'), false);
  assert.deepEqual(ids(hook.current.entries).includes('sp-top'), true);
});

test('the draft refuses to change what a link shows, and names the reason', async t => {
  const hook = await mount(t, { initialEntries: [link(), folder('docs'), entry('note')], linkedFolders: { load: ({ folder: listed }) => source[listed.id]() } });
  await load(hook, 'link'); await load(hook, 'sp-folder');
  const refused = /リンクされたフォルダの中では、この操作は利用できません/;
  assert.throws(() => hook.current.apply({ action: 'rename', ids: ['sp-top'], name: 'x.txt' }), refused);
  assert.throws(() => hook.current.apply({ action: 'delete', ids: ['sp-folder'] }), refused);
  assert.throws(() => hook.current.apply({ action: 'create', name: 'New', parent: 'sp-folder' }), refused);
  assert.throws(() => hook.current.apply({ action: 'move', ids: ['note'], parent: 'sp-folder' }), /リンクされたフォルダの中には追加できません/);
  assert.throws(() => hook.current.apply({ action: 'move', ids: ['sp-top'], parent: 'docs' }), /外へ移動・コピーできません/);
  assert.throws(() => hook.current.apply({ action: 'favorite', ids: ['sp-top'] }), /お気に入りにできません/);
  assert.throws(() => hook.current.add([new File(['x'], 'x.txt')], 'sp-folder'), refused);
  assert.throws(() => hook.current.add([new File(['x'], 'x.txt')], 'link'), refused);
  assert.throws(() => hook.current.assertEntryPermissions([{ id: 'sp-top', operation: 'delete', recursive: true }]), refused);
  assert.doesNotThrow(() => hook.current.assertEntryPermissions([{ id: 'sp-top', operation: 'preview' }, { id: 'sp-top', operation: 'download', recursive: true }]));
  assert.throws(() => hook.current.apply({ action: 'copy', ids: ['link'], parent: 'docs' }), /リンクされたフォルダはコピーできません/);
  assert.equal(hook.current.dirty, false);
  // The link itself is an entry like any other.
  await change(() => hook.current.apply({ action: 'move', ids: ['link'], parent: 'docs' }));
  assert.equal(hook.current.dirty, true);
  assert.deepEqual(ids(hook.current.entries).sort(), ['docs', 'link', 'note', 'sp-file', 'sp-folder', 'sp-top']);
});

test('unmounting ends a pending load, and its late answer is ignored', async t => {
  const response = deferred(); let pending, signal;
  const hook = await mount(t, { initialEntries: [link()], linkedFolders: { load(_, context) { signal = context.signal; return response.promise; } } });
  await change(() => { pending = hook.current.loadFolder('link'); });
  await hook.unmount(); assert.equal(await pending, false); assert.equal(signal.aborted, true);
  await change(() => response.resolve([entry('late', 'link')]));
});
