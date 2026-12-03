import { packageRoot } from './test-paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { act, createElement as h, StrictMode } from 'react';
import { create } from 'react-test-renderer';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const output = await build({ absWorkingDir: packageRoot, stdin: { contents: `
  export { useExplorerController } from './src/state/use-explorer-controller.ts';
  export { default as Explorer } from './src/explorer.tsx';
  export { resolveExplorerExternalDropTypes, matchExplorerExternalDropTypes } from './src/model/external-drop.ts';
  export { FAVORITES } from './src/state/view-state.ts';
`, resolveDir: packageRoot, sourcefile: 'explorer-external-drop-contract.tsx' }, bundle: true, platform: 'node', format: 'esm', write: false,
plugins: [{ name: 'shared-react-and-transparent-overlays', setup(builder) {
  builder.onResolve({ filter: /^(react|lucide-react)(\/.*)?$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
  builder.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'portal', namespace: 'external-drop' }));
  builder.onResolve({ filter: /^radix-ui$/ }, () => ({ path: 'radix', namespace: 'external-drop' }));
  builder.onLoad({ filter: /.*/, namespace: 'external-drop' }, ({ path }) => ({ resolveDir: packageRoot, loader: 'tsx', contents: path === 'portal'
    ? 'export const createPortal = children => children;'
    : `import { createElement, cloneElement, isValidElement } from 'react';
      function family(kind) {
        return Object.fromEntries(['Root', 'Provider', 'Portal', 'Trigger', 'Content', 'Item', 'Separator', 'ItemIndicator',
          'RadioGroup', 'RadioItem', 'CheckboxItem', 'Title', 'Description', 'Close', 'Overlay', 'Cancel', 'Action'].map(part => [part,
          ({ children, open, asChild, ...props }) => {
            if (part === 'Root' && ['dialog', 'alert'].includes(kind) && open === false) return null;
            if (['Provider', 'Portal'].includes(part) || (part === 'Root' && kind !== 'context')) return children;
            if (asChild && isValidElement(children)) return cloneElement(children, props);
            return createElement('mock-' + kind + '-' + part.toLowerCase(), props, children);
          }
        ]));
      }
      export const Tooltip = family('tooltip'), DropdownMenu = family('dropdown'), ContextMenu = family('context'),
        Dialog = family('dialog'), AlertDialog = family('alert');`,
  }));
} }] });
const { useExplorerController, Explorer, resolveExplorerExternalDropTypes, matchExplorerExternalDropTypes, FAVORITES } = await import(
  `data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text + '\n//# sourceURL=explorer-external-drop-contract.mjs').toString('base64')}`
);

const ATTACHMENT = 'application/x-myapp-attachment';
const change = async callback => { await act(async () => { await callback(); }); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const entry = (id, name, kind = 'folder', parent = 'root') => ({ id, name, kind, parent, size: kind === 'file' ? 4 : 0,
  mime: kind === 'file' ? 'text/plain' : '', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null,
  createdAt: '2026-09-06T00:00:00.000Z', updatedAt: '2026-09-06T00:00:00.000Z', favorite: 0 });
const initialEntries = () => [entry('folder', '資料'), entry('other', '別の資料'), entry('alpha', 'Alpha.txt', 'file')];
const file = (name, body = 'body', options = {}) => new File([body], name, { type: 'text/plain', ...options });
const textOf = node => typeof node === 'string' ? node : (node?.children ?? []).map(textOf).join('');

/** A drag started by a host element: only the types are readable until the drop. */
function hostDrag(data = { [ATTACHMENT]: '{"id":"a1"}' }, { files = [], ctrlKey = false } = {}) {
  const event = { ctrlKey, defaultPrevented: false, stopped: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; },
    dataTransfer: { get types() { return [...Object.keys(data), ...(files.length ? ['Files'] : [])]; },
      files, items: files.map(value => ({ kind: 'file', getAsFile: () => value })),
      effectAllowed: 'all', dropEffect: 'none', getData: type => data[type] ?? '' } };
  return event;
}

async function mount(t, supplied = {}) {
  let latest, renderer, closed = false;
  const events = [], saves = [];
  let props = { initialEntries: initialEntries(), onSave: payload => { saves.push(payload); }, onEvent: event => events.push(event), ...supplied };
  function Controller({ options }) { latest = useExplorerController(options); return null; }
  const tree = () => h(StrictMode, null, h(Controller, { options: props }));
  await change(() => { renderer = create(tree()); });
  events.length = 0;
  async function unmount() { if (closed) return; closed = true; await change(() => renderer.unmount()); }
  t.after(unmount);
  return { get current() { return latest; }, events, saves, unmount,
    names: (parent = 'root') => latest.entries.filter(item => item.parent === parent).map(item => item.name),
    async update(patch) { props = { ...props, ...patch }; await change(() => renderer.update(tree())); },
  };
}

// ---- Registered types, without a screen ----

test('registered drop types are normalized like DataTransfer does, and built-in types cannot be claimed', () => {
  assert.deepEqual(resolveExplorerExternalDropTypes({ types: [' Application/X-MyApp-Attachment ', 'text/uri-list', 'application/x-myapp-attachment'] }),
    ['application/x-myapp-attachment', 'text/uri-list']);
  assert.deepEqual(resolveExplorerExternalDropTypes({ types: ['Files', 'files', 'application/x-explorer', '', '  ', 3, null] }), []);
  for (const options of [undefined, null, {}, { types: 'text/plain' }, { types: null }]) assert.deepEqual(resolveExplorerExternalDropTypes(options), []);
  const registered = ['application/x-myapp-attachment', 'text/uri-list'];
  assert.deepEqual(matchExplorerExternalDropTypes(registered, ['text/plain', 'text/uri-list', ATTACHMENT]), [ATTACHMENT, 'text/uri-list']);
  assert.deepEqual(matchExplorerExternalDropTypes(registered, ['text/plain', 'Files']), []);
  // A drag that started inside the Explorer is never a host drop, whatever else it carries.
  assert.deepEqual(matchExplorerExternalDropTypes(registered, ['application/x-explorer', ATTACHMENT]), []);
  assert.deepEqual(matchExplorerExternalDropTypes([], [ATTACHMENT]), []);
});

// ---- Detection while dragging ----

test('a registered type is detected over a folder exactly like dragged files, and ignored when not registered', async t => {
  const hook = await mount(t, { externalDrop: { types: [ATTACHMENT], onDrop() {} } });
  const drag = hostDrag();
  await change(() => hook.current.allowDrop(drag, 'folder'));
  assert.equal(hook.current.dragOver, 'folder'); assert.equal(drag.dataTransfer.dropEffect, 'copy');
  assert.equal(drag.defaultPrevented, true);
  const unknown = hostDrag({ 'application/x-other-app': 'x', 'text/plain': 'x' });
  await change(() => hook.current.endDrag());
  await change(() => hook.current.allowDrop(unknown, 'folder'));
  assert.equal(hook.current.dragOver, null); assert.equal(unknown.defaultPrevented, false);
  // Without the option nothing but files and Explorer items is accepted.
  const plain = await mount(t);
  const ignored = hostDrag();
  await change(() => plain.current.allowDrop(ignored, 'folder'));
  assert.equal(plain.current.dragOver, null); assert.equal(ignored.defaultPrevented, false);
  let called = false;
  await change(() => plain.current.drop(hostDrag(), 'folder'));
  assert.equal(called, false); assert.deepEqual(plain.names('folder'), []);
});

test('host drags follow the upload switches, read-only state and invalid destinations', async t => {
  let calls = 0;
  const externalDrop = { types: [ATTACHMENT], onDrop: () => { calls++; return [file('Dropped.txt')]; } };
  for (const [label, props] of [
    ['read-only', { readOnly: true }], ['uploads off', { features: { uploadFiles: false, uploadFolders: false } }],
  ]) {
    const hook = await mount(t, { externalDrop, ...props });
    const drag = hostDrag();
    await change(() => hook.current.allowDrop(drag, 'folder'));
    assert.equal(hook.current.dragOver, null, label); assert.equal(drag.dataTransfer.dropEffect, 'none', label);
    await change(() => hook.current.drop(hostDrag(), 'folder'));
    assert.deepEqual(hook.names('folder'), [], label);
  }
  const hook = await mount(t, { externalDrop });
  const overFile = hostDrag();
  await change(() => hook.current.allowDrop(overFile, 'alpha'));
  assert.equal(hook.current.dragOver, null); assert.equal(overFile.dataTransfer.dropEffect, 'none');
  await change(() => hook.current.drop(hostDrag(), 'missing'));
  assert.equal(calls, 0);
});

// ---- The drop ----

test('a drop hands the registered data to the host and adds the returned files to the folder it was dropped on', async t => {
  const seen = [];
  const hook = await mount(t, { externalDrop: { types: [ATTACHMENT, 'text/uri-list'], onDrop(context, operation) {
    seen.push({ context, operation });
    return [file('議事録.txt', 'minutes', { lastModified: Date.parse('2026-01-02T03:04:05.000Z') })];
  } } });
  const drag = hostDrag({ [ATTACHMENT]: '{"id":"a1"}', 'text/plain': '議事録', 'text/uri-list': 'https://example.test/a1' });
  await change(() => hook.current.allowDrop(drag, 'folder'));
  await change(() => hook.current.drop(drag, 'folder'));
  assert.equal(hook.current.dragOver, null);
  assert.equal(seen.length, 1);
  const { context, operation } = seen[0];
  // Only what the host registered is passed on.
  assert.deepEqual(context.data, { [ATTACHMENT]: '{"id":"a1"}', 'text/uri-list': 'https://example.test/a1' });
  assert.equal(context.parentId, 'folder'); assert.equal(context.windowId, 'main'); assert.equal(typeof context.tabId, 'string');
  assert.equal(context.location.kind, 'folder'); assert.equal(context.location.path, '/');
  assert.throws(() => { context.data.extra = 'x'; }, TypeError);
  assert.equal(typeof operation.requestId, 'string');
  const added = hook.current.entries.find(item => item.name === '議事録.txt');
  assert.equal(added.parent, 'folder'); assert.equal(added.source.kind, 'local'); assert.equal(added.size, 7);
  assert.equal(added.updatedAt, '2026-01-02T03:04:05.000Z');
  assert.equal(hook.current.dirty, true);
  assert.ok(hook.events.some(event => event.type === 'change'));
  assert.equal(operation.signal.aborted, true, 'a finished drop releases its signal');
});

test('the destination is fixed at the drop, and saving waits while the host prepares the files', async t => {
  const pending = deferred();
  const hook = await mount(t, { externalDrop: { types: [ATTACHMENT], onDrop: () => pending.promise } });
  await change(() => hook.current.drop(hostDrag(), 'folder'));
  assert.equal(hook.current.importing, true);
  assert.equal(hook.current.notification.kind, 'progress');
  await change(() => hook.current.navigate('other'));
  await change(async () => { assert.equal(await hook.current.saveChanges(), false); });
  await change(async () => { pending.resolve([file('Late.txt')]); await pending.promise; });
  assert.deepEqual(hook.names('folder'), ['Late.txt']); assert.deepEqual(hook.names('other'), []);
  assert.equal(hook.current.importing, false);
  assert.equal(hook.current.location, 'other');
});

test('normal upload limits, same-name confirmation and folder paths apply to host files', async t => {
  const hook = await mount(t, { upload: { allowedExtensions: ['.txt'] },
    externalDrop: { types: [ATTACHMENT], onDrop: context => JSON.parse(context.data[ATTACHMENT]).files.map(name => {
      const value = file(name.split('/').at(-1), 'new!');
      if (name.includes('/')) Object.defineProperty(value, 'webkitRelativePath', { value: name });
      return value;
    }) } });
  const drop = files => change(() => hook.current.drop(hostDrag({ [ATTACHMENT]: JSON.stringify({ files }) }), 'root'));
  await drop(['Blocked.exe']);
  assert.equal(hook.current.entries.some(item => item.name === 'Blocked.exe'), false);
  assert.equal(hook.current.notification.kind, 'error');
  await drop(['Alpha.txt']);
  assert.ok(hook.current.uploadPrompt, 'an existing name asks before overwriting');
  await change(() => hook.current.answerUploadConflict('overwrite', false));
  assert.equal(hook.current.entries.find(item => item.id === 'alpha').source.kind, 'local');
  await drop(['取込/入れ子/Deep.txt']);
  const folder = hook.current.entries.find(item => item.name === '取込');
  const nested = hook.current.entries.find(item => item.name === '入れ子');
  assert.equal(nested.parent, folder.id);
  assert.equal(hook.current.entries.find(item => item.name === 'Deep.txt').parent, nested.id);
});

test('nothing is added when the host returns nothing, an empty list, or something that is not a list of files', async t => {
  let result;
  const hook = await mount(t, { externalDrop: { types: [ATTACHMENT], onDrop: () => result } });
  for (const [value, reported] of [[undefined, false], [null, false], [[], false], ['Dropped.txt', true], [[{ name: 'Fake.txt' }], true], [{ files: [] }, true]]) {
    result = value;
    await change(() => hook.current.setNotification(null));
    await change(() => hook.current.drop(hostDrag(), 'folder'));
    assert.deepEqual(hook.names('folder'), [], JSON.stringify(value));
    assert.equal(hook.current.notification?.kind === 'error', reported, JSON.stringify(value));
    assert.equal(hook.current.importing, false);
  }
  assert.equal(hook.current.dirty, false);
});

test('a failing host handler is reported, and a cancellation by the host is not an error', async t => {
  let failure = new Error('添付ファイルを取得できません');
  const hook = await mount(t, { externalDrop: { types: [ATTACHMENT], onDrop: async () => { throw failure; } } });
  await change(() => hook.current.drop(hostDrag(), 'folder'));
  assert.equal(hook.current.notification.kind, 'error');
  assert.match(`${hook.current.notification.message} ${hook.current.notification.description}`, /添付ファイルを取得できません/);
  assert.equal(hook.current.importing, false);
  failure = new DOMException('キャンセル', 'AbortError');
  await change(() => hook.current.setNotification(null));
  await change(() => hook.current.drop(hostDrag(), 'folder'));
  assert.equal(hook.current.notification, null);
  assert.deepEqual(hook.names('folder'), []);
});

test('cancelling, a newer drop, read-only and unmount abort the host and discard a late result', async t => {
  const runs = [];
  const externalDrop = { types: [ATTACHMENT], onDrop(context, operation) { const run = { ...deferred(), signal: operation.signal, id: context.data[ATTACHMENT] }; runs.push(run); return run.promise; } };
  const hook = await mount(t, { externalDrop });
  const drop = id => change(() => hook.current.drop(hostDrag({ [ATTACHMENT]: id }), 'folder'));
  // The progress message's cancel button.
  await drop('first');
  await change(() => hook.current.notification.cancelImport());
  assert.equal(runs[0].signal.aborted, true); assert.equal(hook.current.importing, false);
  // A host that ignores the signal cannot add files afterwards.
  await change(async () => { runs[0].resolve([file('Cancelled.txt')]); await runs[0].promise; });
  // A newer drop replaces the one still being prepared.
  await drop('second'); await drop('third');
  assert.equal(runs[1].signal.aborted, true); assert.equal(runs[2].signal.aborted, false);
  await change(async () => { runs[1].resolve([file('Second.txt')]); runs[2].resolve([file('Third.txt')]); await runs[2].promise; });
  assert.deepEqual(hook.names('folder'), ['Third.txt']);
  // Switching to read-only ends the preparation.
  await drop('fourth');
  await hook.update({ readOnly: true });
  assert.equal(runs[3].signal.aborted, true);
  await change(async () => { runs[3].resolve([file('ReadOnly.txt')]); await runs[3].promise; });
  await hook.update({ readOnly: false });
  assert.deepEqual(hook.names('folder'), ['Third.txt']);
  // Unmounting ends it as well.
  await drop('fifth');
  await hook.unmount();
  assert.equal(runs[4].signal.aborted, true);
});

test('a destination removed or an upload switch turned off while the host works stops the addition', async t => {
  const runs = [];
  const hook = await mount(t, { externalDrop: { types: [ATTACHMENT], onDrop() { const run = deferred(); runs.push(run); return run.promise; } } });
  await change(() => hook.current.drop(hostDrag(), 'folder'));
  await hook.update({ features: { uploadFiles: false } });
  await change(async () => { runs[0].resolve([file('Disabled.txt')]); await runs[0].promise; });
  assert.deepEqual(hook.names('folder'), []);
  assert.equal(hook.current.notification.kind, 'error');
  await hook.update({ features: {} });
  await change(() => hook.current.drop(hostDrag(), 'folder'));
  await change(() => { assert.equal(hook.current.act('delete', ['folder']), true); });
  await change(() => hook.current.setNotification(null));
  await change(async () => { runs[1].resolve([file('Orphan.txt')]); await runs[1].promise; });
  assert.equal(hook.current.entries.some(item => item.name === 'Orphan.txt'), false);
  assert.equal(hook.current.notification.kind, 'error');
  assert.equal(hook.current.importing, false);
});

test('items dragged inside the Explorer and real files keep their own handling beside a host type', async t => {
  let calls = 0;
  const hook = await mount(t, { externalDrop: { types: [ATTACHMENT, 'text/plain'], onDrop: () => { calls++; return [file('Host.txt')]; } } });
  // A host type wins over a file payload that the browser attached to the same drag (an image, for example).
  await change(() => hook.current.drop(hostDrag({ [ATTACHMENT]: 'x' }, { files: [file('Image.txt')] }), 'folder'));
  assert.equal(calls, 1); assert.deepEqual(hook.names('folder'), ['Host.txt']);
  // Plain files without a host type are imported directly.
  await change(() => hook.current.drop(hostDrag({}, { files: [file('Real.txt')] }), 'other'));
  assert.equal(calls, 1); assert.deepEqual(hook.names('other'), ['Real.txt']);
  // An internal move is never handed to the host, even when it carries a registered type.
  const internal = hostDrag({ 'text/plain': 'Alpha.txt' });
  const data = new Map();
  internal.dataTransfer.setData = (type, value) => data.set(type, value);
  const getHostData = internal.dataTransfer.getData;
  internal.dataTransfer.getData = type => data.get(type) ?? getHostData(type);
  Object.defineProperty(internal.dataTransfer, 'types', { get: () => ['text/plain', ...data.keys()] });
  internal.currentTarget = null;
  await change(() => hook.current.startDrag(internal, hook.current.entries.find(item => item.id === 'alpha')));
  await change(() => hook.current.drop(internal, 'other'));
  assert.equal(calls, 1);
  assert.equal(hook.current.entries.find(item => item.id === 'alpha').parent, 'other');
});

// ---- The list ----

test('the list shows its drop hint for a registered host drag and not for an unrelated one', async t => {
  let renderer;
  await change(() => { renderer = create(h(Explorer, { initialEntries: initialEntries(), onSave() {}, externalDrop: { types: [ATTACHMENT], onDrop() {} } })); });
  t.after(() => act(() => renderer.unmount()));
  const list = () => renderer.root.find(node => node.type === 'div' && node.props['data-explorer-scroll-container'] !== undefined);
  const hint = () => textOf({ children: renderer.root.findAll(node => node.type === 'strong') }).includes('ここにドロップして追加');
  await change(() => list().props.onDragOver(hostDrag({ 'application/x-other-app': 'x' })));
  assert.equal(hint(), false);
  const drag = hostDrag();
  await change(() => list().props.onDragOver(drag));
  assert.equal(hint(), true); assert.equal(drag.dataTransfer.dropEffect, 'copy');
  await change(() => list().props.onDragLeave({ currentTarget: { contains: () => false }, relatedTarget: null }));
  assert.equal(hint(), false);
  // Elsewhere in the Explorer the drag is refused instead of falling through to the page.
  const root = renderer.root.find(node => node.type === 'div' && node.props['data-explorer-root'] !== undefined);
  const outside = hostDrag();
  await change(() => root.props.onDragOver(outside));
  assert.equal(outside.defaultPrevented, true); assert.equal(outside.dataTransfer.dropEffect, 'none');
  const unrelated = hostDrag({ 'text/plain': 'x' });
  await change(() => root.props.onDragOver(unrelated));
  assert.equal(unrelated.defaultPrevented, false);
  void FAVORITES;
});
