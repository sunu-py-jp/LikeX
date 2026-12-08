import test from 'node:test';
import assert from 'node:assert/strict';
import { importTypeScript } from './import-typescript.mjs';

const { createDraftSnapshot, createSnapshot, applyAction, addFilesWithResult, getSavePayload, hasChanges, describeEntry, describeEntries,
  assertExplorerEntryPermissions, findExplorerEntryPermissionDenials, checksForExplorerAction, checksForExplorerChanges,
  mergeExplorerFolderEntries, mergeExplorerSearchEntries, resolveExplorerPickerItems,
} = await importTypeScript('../src/model/index.ts');
const { assertExplorerFoldersLoaded } = await importTypeScript('../src/model/folder-loading.ts');

const entry = (id, name, kind = 'file', parent = 'root', extra = {}) => ({ id, name, kind, parent, size: kind === 'file' ? 4 : 0,
  mime: kind === 'file' ? 'text/plain' : '', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null,
  createdAt: '2026-09-06T00:00:00.000Z', updatedAt: '2026-09-06T00:00:00.000Z', favorite: 0, ...extra });
const sharePoint = () => ({ provider: 'sharepoint', driveId: 'drive-1', itemId: 'item-1' });
const link = (id = 'link', name = '営業資料', parent = 'root') => entry(id, name, 'folder', parent, { linked: true, attributes: sharePoint() });
const workspace = () => [entry('docs', '資料', 'folder'), entry('memo', 'Memo.txt', 'file', 'docs'), link(), entry('note', 'Note.txt')];
const byId = (snapshot, id) => snapshot.entries.find(item => item.id === id);

test('a linked folder is an entry of the listing: it keeps its mark and attributes and is saved like any folder', () => {
  const snapshot = createDraftSnapshot(workspace());
  assert.equal(byId(snapshot, 'link').linked, true);
  assert.deepEqual(byId(snapshot, 'link').attributes, sharePoint());
  assert.equal(Object.hasOwn(byId(snapshot, 'docs'), 'linked'), false);
  const info = describeEntry(snapshot.entries, byId(snapshot, 'link'));
  assert.equal(info.linked, true); assert.equal(info.path, '/営業資料'); assert.equal(Object.hasOwn(info, 'linkId'), false);
  assert.equal(getSavePayload(snapshot, snapshot).entries.find(item => item.id === 'link').linked, true);
  // A value that says "not linked" is the same as leaving the field out.
  for (const linked of [false, undefined])
    assert.equal(Object.hasOwn(createDraftSnapshot([entry('a', 'A', 'folder', 'root', { linked })]).entries[0], 'linked'), false);
});

test('only a folder can be linked, and the listing holds nothing inside a linked folder', () => {
  for (const create of [createDraftSnapshot, createSnapshot]) {
    assert.throws(() => create([entry('a', 'A.txt', 'file', 'root', { linked: true })]), /リンクにできるのはフォルダだけです/);
    for (const linked of ['yes', 1, null, {}])
      assert.throws(() => create([entry('a', 'A', 'folder', 'root', { linked })]), /リンクの指定が正しくありません/);
    assert.throws(() => create([link(), entry('inside', 'Inside.txt', 'file', 'link')]), /リンクされたフォルダの中の項目は、一覧に含められません/);
    assert.throws(() => create([link(), link('nested', '入れ子', 'link')]), /リンクされたフォルダの中の項目は、一覧に含められません/);
  }
});

test('a linked folder is created through the same headless action, with its attributes', () => {
  const snapshot = createDraftSnapshot(workspace());
  const next = applyAction(snapshot, { action: 'create', name: '共有ライブラリ', parent: 'docs', linked: true, attributes: sharePoint() });
  const created = next.entries.find(item => item.name === '共有ライブラリ');
  assert.equal(created.linked, true); assert.equal(created.kind, 'folder'); assert.equal(created.parent, 'docs');
  assert.deepEqual(created.attributes, sharePoint());
  assert.deepEqual(getSavePayload(snapshot, next).changes.created.map(item => [item.name, item.linked]), [['共有ライブラリ', true]]);
  assert.equal(Object.hasOwn(applyAction(snapshot, { action: 'create', name: '通常' }).entries.find(item => item.name === '通常'), 'linked'), false);
  assert.throws(() => applyAction(snapshot, { action: 'create', name: 'X', linked: 'yes' }), /リンクの指定が正しくありません/);
  for (const action of [
    { action: 'createFile', name: 'X.txt', linked: true }, { action: 'rename', ids: ['docs'], name: 'X', linked: true },
    { action: 'move', ids: ['note'], parent: 'docs', linked: true }, { action: 'copy', ids: ['note'], parent: 'docs', linked: true },
    { action: 'delete', ids: ['note'], linked: true }, { action: 'favorite', ids: ['note'], linked: true },
  ]) assert.throws(() => applyAction(snapshot, action), /リンクの指定は、フォルダの作成にだけ使えます/, action.action);
  assert.equal(snapshot.entries.length, 4);
});

test('the link itself is renamed, moved, marked as favorite and removed like a folder', () => {
  const snapshot = createDraftSnapshot(workspace());
  const renamed = applyAction(snapshot, { action: 'rename', ids: ['link'], name: '営業（共有）' });
  assert.equal(byId(renamed, 'link').name, '営業（共有）'); assert.equal(byId(renamed, 'link').linked, true);
  const moved = applyAction(snapshot, { action: 'move', ids: ['link'], parent: 'docs' });
  assert.equal(byId(moved, 'link').parent, 'docs'); assert.deepEqual(byId(moved, 'link').attributes, sharePoint());
  assert.equal(byId(applyAction(snapshot, { action: 'favorite', ids: ['link'] }), 'link').favorite, 1);
  const removed = applyAction(snapshot, { action: 'delete', ids: ['link'] });
  assert.deepEqual(getSavePayload(snapshot, removed).changes.deleted.map(item => item.id), ['link']);
  // A folder is removed together with the links it holds; nothing else is involved.
  const nested = applyAction(snapshot, { action: 'move', ids: ['link'], parent: 'docs' });
  assert.deepEqual(getSavePayload(nested, applyAction(nested, { action: 'delete', ids: ['docs'] })).changes.deleted.map(item => item.id).sort(),
    ['docs', 'link', 'memo']);
});

test('nothing is added into a linked folder and a link is not copied', () => {
  const snapshot = createDraftSnapshot(workspace());
  const into = /リンクされたフォルダの中には追加できません/;
  assert.throws(() => applyAction(snapshot, { action: 'create', name: 'New', parent: 'link' }), into);
  assert.throws(() => applyAction(snapshot, { action: 'createFile', name: 'New.txt', parent: 'link' }), into);
  assert.throws(() => applyAction(snapshot, { action: 'move', ids: ['note'], parent: 'link' }), into);
  assert.throws(() => applyAction(snapshot, { action: 'copy', ids: ['note'], parent: 'link' }), into);
  assert.throws(() => addFilesWithResult(snapshot, [new File(['x'], 'Upload.txt')], 'link'), into);
  assert.throws(() => applyAction(snapshot, { action: 'copy', ids: ['link'], parent: 'docs' }), /リンクされたフォルダはコピーできません/);
  const nested = applyAction(snapshot, { action: 'move', ids: ['link'], parent: 'docs' });
  assert.throws(() => applyAction(nested, { action: 'copy', ids: ['docs'], parent: 'root' }), /リンクされたフォルダはコピーできません/);
  assert.equal(hasChanges(snapshot, snapshot), false);
});

test('changing whether a folder is linked is a change of the entry', () => {
  const before = createDraftSnapshot([entry('a', 'A', 'folder')]);
  const after = createDraftSnapshot([entry('a', 'A', 'folder', 'root', { linked: true })]);
  assert.equal(hasChanges(before, after), true);
  assert.deepEqual(getSavePayload(before, after).changes.updated.map(item => [item.id, item.linked]), [['a', true]]);
});

// The view shows the entries of a link beside the listing. They are described with the link they belong to.
const displayed = () => Object.freeze([...createDraftSnapshot(workspace()).entries,
  ...[entry('sp-folder', '提案書', 'folder', 'link'), entry('sp-file', '見積.xlsx', 'file', 'sp-folder'), entry('sp-top', '概要.pdf', 'file', 'link')]
    .map(item => Object.freeze(item))]);

test('an entry shown inside a link names its link, and the link itself does not', () => {
  const entries = displayed();
  const info = id => describeEntry(entries, entries.find(item => item.id === id));
  assert.equal(info('sp-top').linkId, 'link'); assert.equal(info('sp-file').linkId, 'link'); assert.equal(info('sp-folder').linkId, 'link');
  assert.equal(info('sp-file').path, '/営業資料/提案書/見積.xlsx');
  for (const id of ['link', 'docs', 'memo', 'note']) assert.equal(Object.hasOwn(info(id), 'linkId'), false, id);
  assert.deepEqual(describeEntries(entries).filter(item => item.linkId).map(item => item.id), ['sp-folder', 'sp-file', 'sp-top']);
});

test('operating on a link or on a folder that holds one does not reach into the link', () => {
  const entries = displayed();
  const asked = [];
  const resolver = target => { asked.push(target.id); return target.id === 'sp-file' ? { delete: false, rename: false, move: false, download: false } : undefined; };
  for (const operation of ['delete', 'rename', 'move']) {
    assert.doesNotThrow(() => assertExplorerEntryPermissions(entries, [{ id: 'link', operation, recursive: true }], resolver), operation);
    assert.doesNotThrow(() => assertExplorerEntryPermissions(entries, [{ id: 'root', operation: 'move', destination: true }], resolver));
  }
  assert.equal(asked.includes('sp-file'), false); assert.equal(asked.includes('sp-folder'), false);
  // The link is still asked about itself, so that a host can keep a link in place.
  const fixed = target => target.id === 'link' ? { delete: { allowed: false, message: '外せません', appliesTo: ['self'] } } : undefined;
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'link', operation: 'delete', recursive: true }], fixed), /外せません/);
  assert.deepEqual(findExplorerEntryPermissionDenials(entries, [{ id: 'link', operation: 'delete', recursive: true }], resolver), {});
  // Inside the link, a folder is examined with what is loaded below it.
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'sp-folder', operation: 'delete', recursive: true }], resolver), /見積\.xlsx/);
});

test('a ZIP of a folder leaves its links out, so a link is not asked about that download', () => {
  const moved = [...displayed()].map(item => item.id === 'link' ? Object.freeze({ ...item, parent: 'docs' }) : item);
  const deny = target => target.id === 'link' ? { download: { allowed: false, message: 'リンクは取得できません' } } : undefined;
  assert.doesNotThrow(() => assertExplorerEntryPermissions(moved, [{ id: 'docs', operation: 'download', recursive: true }], deny));
  assert.throws(() => assertExplorerEntryPermissions(moved, [{ id: 'link', operation: 'download', recursive: true }], deny), /リンクは取得できません/);
});

test('a link needs no loaded listing to be renamed, moved or removed in a partly loaded workspace', () => {
  const snapshot = createDraftSnapshot(workspace());
  const loaded = id => id === 'root' || id === 'docs';
  for (const action of [{ action: 'delete', ids: ['link'] }, { action: 'rename', ids: ['link'], name: 'X' }, { action: 'move', ids: ['link'], parent: 'docs' }])
    assert.doesNotThrow(() => assertExplorerFoldersLoaded(snapshot.entries, checksForExplorerAction(snapshot.entries, action), loaded), action.action);
  const removed = applyAction(snapshot, { action: 'delete', ids: ['link'] });
  assert.doesNotThrow(() => assertExplorerFoldersLoaded(snapshot.entries, checksForExplorerChanges(snapshot.entries, removed.entries), loaded));
});

test('a link that arrives later, through folder loading, search results or a picker selection, is still a link', () => {
  const cached = createDraftSnapshot([entry('docs', '資料', 'folder')]);
  const loaded = mergeExplorerFolderEntries(cached, cached, 'docs', [link('link', '営業資料', 'docs')]);
  assert.equal(byId(loaded.draft, 'link').linked, true); assert.equal(byId(loaded.baseline, 'link').linked, true);
  const found = mergeExplorerSearchEntries(cached, cached, [link('link', '営業資料', 'docs')]);
  assert.equal(byId(found.draft, 'link').linked, true); assert.deepEqual(byId(found.draft, 'link').attributes, sharePoint());
  assert.equal(Object.hasOwn(byId(mergeExplorerSearchEntries(cached, cached, [entry('plain', 'Plain', 'folder', 'docs')]).draft, 'plain'), 'linked'), false);
  // Neither path brings in what a link shows.
  assert.throws(() => mergeExplorerFolderEntries(loaded.baseline, loaded.draft, 'link', [entry('inside', 'Inside.txt', 'file', 'link')]), /リンクされたフォルダ/);
  assert.throws(() => mergeExplorerSearchEntries(loaded.baseline, loaded.draft, [entry('inside', 'Inside.txt', 'file', 'link')]), /リンクされたフォルダ/);
  assert.throws(() => mergeExplorerSearchEntries(cached, cached, [Object.defineProperty(link('link', '営業資料', 'docs'), 'linked', { get: () => true, enumerable: true })]),
    /リンクの指定が正しくありません/);
  const picked = resolveExplorerPickerItems(workspace(), ['link'], { kind: 'folder' });
  assert.equal(picked.ok, true); assert.equal(picked.items[0].linked, true);
});
