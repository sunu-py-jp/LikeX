import test from 'node:test';
import assert from 'node:assert/strict';
import { importTypeScript } from './import-typescript.mjs';

const { createDraftSnapshot, createSnapshot, applyAction, addFilesWithResult, getSavePayload, hasChanges, describeEntry,
  resolveExplorerPickerItems, mergeExplorerFolderEntries, mergeExplorerSearchEntries } = await importTypeScript('../src/model/index.ts');

const entry = (id, name, kind = 'file', parent = 'root', extra = {}) => ({ id, name, kind, parent, size: kind === 'file' ? 4 : 0,
  mime: kind === 'file' ? 'text/plain' : '', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null,
  createdAt: '2026-09-06T00:00:00.000Z', updatedAt: '2026-09-06T00:00:00.000Z', favorite: 0, ...extra });
const sheet = () => ({ provider: 'google-sheets', documentId: 'doc-1', tags: ['売上', 2026], options: { shared: true, owner: null } });
const linked = () => [entry('folder', '資料', 'folder'), entry('sheet', '売上.xlsx', 'file', 'root', { attributes: sheet() }), entry('plain', 'Plain.txt')];
const byId = (snapshot, id) => snapshot.entries.find(item => item.id === id);

test('host attributes are copied in, kept read-only and never added to entries without them', () => {
  const source = linked();
  const snapshot = createDraftSnapshot(source);
  assert.deepEqual(byId(snapshot, 'sheet').attributes, sheet());
  source[1].attributes.documentId = 'changed'; source[1].attributes.tags.push('later'); source[1].attributes.options.shared = false;
  assert.deepEqual(byId(snapshot, 'sheet').attributes, sheet());
  assert.throws(() => { byId(snapshot, 'sheet').attributes.documentId = 'x'; }, TypeError);
  assert.throws(() => { byId(snapshot, 'sheet').attributes.tags.push('x'); }, TypeError);
  assert.throws(() => { byId(snapshot, 'sheet').attributes.options.shared = false; }, TypeError);
  assert.equal(Object.hasOwn(byId(snapshot, 'plain'), 'attributes'), false);
  assert.equal(Object.hasOwn(getSavePayload(snapshot, snapshot).entries.find(item => item.id === 'plain'), 'attributes'), false);
  assert.deepEqual(Object.keys(byId(snapshot, 'sheet').attributes), ['provider', 'documentId', 'tags', 'options']);
});

test('attributes that are not bounded JSON-compatible objects are rejected at every boundary', () => {
  const deep = {}; let cursor = deep;
  for (let level = 0; level < 20; level++) { cursor.next = {}; cursor = cursor.next; }
  const cyclic = {}; cyclic.self = cyclic;
  const invalid = [
    ['array', ['a']], ['string', 'text'], ['null', null], ['number', 1],
    ['function value', { run() {} }], ['undefined value', { missing: undefined }], ['non-finite number', { size: Number.NaN }],
    ['bigint', { size: 1n }], ['symbol', { key: Symbol('x') }], ['date', { at: new Date(0) }], ['map', { map: new Map() }],
    ['class instance', new (class Custom { value = 1; })()], ['prototype key', JSON.parse('{"__proto__":{"polluted":true}}')],
    ['too large', { text: 'x'.repeat(70_000) }], ['too deep', deep], ['cyclic', cyclic],
    ['too many values', Object.fromEntries(Array.from({ length: 3_000 }, (_, index) => [`k${index}`, index]))],
  ];
  for (const [label, attributes] of invalid) {
    assert.throws(() => createDraftSnapshot([entry('a', 'A.txt', 'file', 'root', { attributes })]), /属性/, label);
    assert.throws(() => createSnapshot([entry('a', 'A.txt', 'file', 'root', { attributes })]), /属性/, label);
    assert.throws(() => applyAction(createDraftSnapshot(linked()), { action: 'createFile', name: 'New.txt', attributes }), /属性/, label);
  }
  assert.equal({}.polluted, undefined);
  // Explicit undefined means "no attributes", as an omitted optional field does.
  assert.equal(Object.hasOwn(createDraftSnapshot([entry('a', 'A.txt', 'file', 'root', { attributes: undefined })]).entries[0], 'attributes'), false);
});

test('files and folders are created with attributes through the same headless action as the GUI', () => {
  const snapshot = createDraftSnapshot(linked());
  const attributes = { provider: 'google-docs', documentId: 'doc-2' };
  const withFile = applyAction(snapshot, { action: 'createFile', parent: 'folder', name: '議事録.docx', attributes });
  const file = withFile.entries.find(item => item.name === '議事録.docx');
  assert.equal(file.parent, 'folder'); assert.equal(file.kind, 'file'); assert.equal(file.size, 0); assert.equal(file.source.kind, 'local');
  assert.deepEqual(file.attributes, attributes);
  attributes.documentId = 'changed';
  assert.equal(file.attributes.documentId, 'doc-2');
  const withFolder = applyAction(withFile, { action: 'create', name: '共有ドライブ', attributes: { provider: 'google-drive', driveId: 'drive-1' } });
  assert.deepEqual(withFolder.entries.find(item => item.name === '共有ドライブ').attributes, { provider: 'google-drive', driveId: 'drive-1' });
  const created = getSavePayload(snapshot, withFolder).changes.created;
  assert.deepEqual(created.map(item => [item.name, item.attributes?.provider]), [['議事録.docx', 'google-docs'], ['共有ドライブ', 'google-drive']]);
  // Without attributes the created entries keep their existing shape.
  const plain = applyAction(snapshot, { action: 'createFile', name: 'Memo.txt' }).entries.find(item => item.name === 'Memo.txt');
  assert.equal(Object.hasOwn(plain, 'attributes'), false);
  // A rejected creation leaves the caller's snapshot as it was.
  assert.throws(() => applyAction(snapshot, { action: 'createFile', name: '売上.xlsx', attributes: sheet() }), /同じ名前/);
  assert.equal(snapshot.entries.length, 3);
});

test('attributes on an action that creates nothing are refused instead of being silently dropped', () => {
  const snapshot = createDraftSnapshot(linked());
  for (const action of [
    { action: 'rename', ids: ['plain'], name: 'Renamed.txt' }, { action: 'move', ids: ['plain'], parent: 'folder' },
    { action: 'copy', ids: ['plain'], parent: 'folder' }, { action: 'delete', ids: ['plain'] }, { action: 'favorite', ids: ['plain'] },
  ]) assert.throws(() => applyAction(snapshot, { ...action, attributes: sheet() }), /属性/, action.action);
});

test('rename, move, copy, favorite and a same-name overwrite keep the attributes', () => {
  let snapshot = createDraftSnapshot(linked());
  snapshot = applyAction(snapshot, { action: 'rename', ids: ['sheet'], name: '売上管理.xlsx' });
  snapshot = applyAction(snapshot, { action: 'favorite', ids: ['sheet'] });
  snapshot = applyAction(snapshot, { action: 'move', ids: ['sheet'], parent: 'folder' });
  assert.deepEqual(byId(snapshot, 'sheet').attributes, sheet());
  snapshot = applyAction(snapshot, { action: 'copy', ids: ['sheet'], parent: 'root' });
  const copy = snapshot.entries.find(item => item.parent === 'root' && item.name === '売上管理.xlsx');
  assert.notEqual(copy.id, 'sheet'); assert.deepEqual(copy.attributes, sheet());
  const file = new File(['new body'], '売上管理.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const existing = byId(snapshot, 'sheet');
  const overwritten = addFilesWithResult(snapshot, [file], 'folder', undefined, [{ fileIndex: 0, action: 'overwrite', existing }]).snapshot;
  assert.equal(byId(overwritten, 'sheet').source.kind, 'local');
  assert.deepEqual(byId(overwritten, 'sheet').attributes, sheet());
});

test('only a real attribute difference is an unsaved change', () => {
  const baseline = createDraftSnapshot(linked());
  const reordered = { options: { owner: null, shared: true }, tags: ['売上', 2026], documentId: 'doc-1', provider: 'google-sheets' };
  const same = createDraftSnapshot(linked().map(item => item.id === 'sheet' ? { ...item, attributes: reordered } : item));
  assert.equal(hasChanges(baseline, same), false);
  const emptied = createDraftSnapshot(linked().map(item => item.id === 'plain' ? { ...item, attributes: {} } : item));
  assert.equal(hasChanges(baseline, emptied), false);
  for (const attributes of [{ ...sheet(), documentId: 'doc-9' }, { ...sheet(), tags: [2026, '売上'] }, { ...sheet(), extra: false }, undefined]) {
    const changed = createDraftSnapshot(linked().map(item => item.id === 'sheet' ? { ...item, attributes } : item));
    assert.equal(hasChanges(baseline, changed), true);
    assert.deepEqual(getSavePayload(baseline, changed).changes.updated.map(item => item.id), ['sheet']);
  }
});

test('callback information and picker results carry the attributes', () => {
  const snapshot = createDraftSnapshot(linked());
  const info = describeEntry(snapshot.entries, byId(snapshot, 'sheet'));
  assert.equal(info.path, '/売上.xlsx'); assert.deepEqual(info.attributes, sheet());
  assert.equal(Object.hasOwn(describeEntry(snapshot.entries, byId(snapshot, 'plain')), 'attributes'), false);
  const picked = resolveExplorerPickerItems(linked(), ['sheet', 'plain'], { multiple: true });
  assert.equal(picked.ok, true);
  assert.deepEqual(picked.items[0].attributes, sheet());
  assert.equal(Object.hasOwn(picked.items[1], 'attributes'), false);
  const invalid = resolveExplorerPickerItems([entry('a', 'A.txt', 'file', 'root', { attributes: ['x'] })], ['a']);
  assert.equal(invalid.ok, false);
});

test('entries that arrive later through folder loading or search results keep their attributes', () => {
  const cached = createDraftSnapshot([entry('folder', '資料', 'folder')]);
  const loaded = mergeExplorerFolderEntries(cached, cached, 'folder', [entry('sheet', '売上.xlsx', 'file', 'folder', { attributes: sheet() })]);
  assert.deepEqual(byId(loaded.draft, 'sheet').attributes, sheet());
  assert.deepEqual(byId(loaded.baseline, 'sheet').attributes, sheet());
  const found = mergeExplorerSearchEntries(cached, cached, [entry('doc', '議事録.docx', 'file', 'folder', { attributes: { provider: 'google-docs', documentId: 'doc-2' } }),
    entry('plain', 'Plain.txt', 'file', 'folder')]);
  assert.deepEqual(byId(found.draft, 'doc').attributes, { provider: 'google-docs', documentId: 'doc-2' });
  assert.deepEqual(byId(found.baseline, 'doc').attributes, { provider: 'google-docs', documentId: 'doc-2' });
  assert.equal(Object.hasOwn(byId(found.draft, 'plain'), 'attributes'), false);
  // Hydration adds nothing to save: the attributes are part of the cached state on both sides.
  assert.equal(hasChanges(found.baseline, found.draft), false);
  for (const merge of [entries => mergeExplorerFolderEntries(cached, cached, 'folder', entries), entries => mergeExplorerSearchEntries(cached, cached, entries)])
    assert.throws(() => merge([entry('bad', 'Bad.txt', 'file', 'folder', { attributes: ['x'] })]), /属性/);
  // Search metadata is read without running host accessors, attributes included.
  let read = false;
  assert.throws(() => mergeExplorerSearchEntries(cached, cached, [Object.defineProperty(entry('bad', 'Bad.txt', 'file', 'folder'), 'attributes',
    { get() { read = true; return {}; }, enumerable: true })]), /属性/);
  assert.equal(read, false);
});
