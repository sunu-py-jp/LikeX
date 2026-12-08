import test from 'node:test';
import assert from 'node:assert/strict';
import { importTypeScript } from './import-typescript.mjs';

const { createDraftSnapshot, describeEntry, assertExplorerEntryPermissions, findExplorerEntryPermissionDenials, checksForExplorerAction,
} = await importTypeScript('../src/model/index.ts');
const { mergeExplorerLinkedEntries, prepareExplorerLinkedEntries, replaceExplorerLinkedEntries, composeExplorerLinkedPermissions,
  classifyExplorerLinkedAction, classifyExplorerLinkedUpload, EXPLORER_LINKED_REFUSAL, EXPLORER_LINKED_DOWNLOAD_REFUSAL,
} = await importTypeScript('../src/model/linked-folders.ts');

const entry = (id, name, kind = 'file', parent = 'root', extra = {}) => ({ id, name, kind, parent, size: kind === 'file' ? 4 : 0,
  mime: kind === 'file' ? 'text/plain' : '', source: kind === 'file' ? { kind: 'existing', id: `body-${id}` } : null,
  createdAt: '2026-09-06T00:00:00.000Z', updatedAt: '2026-09-06T00:00:00.000Z', favorite: 0, ...extra });
const link = (id = 'link', name = '営業資料', parent = 'root') => entry(id, name, 'folder', parent, { linked: true, attributes: { provider: 'sharepoint' } });
const listing = () => createDraftSnapshot([entry('docs', '資料', 'folder'), entry('memo', 'Memo.txt', 'file', 'docs'), link(), link('other', '別の共有'), entry('note', 'Note.txt')]).entries;
const frozen = entries => Object.freeze(entries.map(item => Object.freeze(item)));
const inside = () => frozen([entry('sp-folder', '提案書', 'folder', 'link'), entry('sp-file', '見積.xlsx', 'file', 'sp-folder'), entry('sp-top', '概要.pdf', 'file', 'link')]);
const ids = entries => entries.map(item => item.id);

test('what a link shows is laid beside the listing without becoming part of it', () => {
  const own = listing(), none = Object.freeze([]);
  assert.equal(mergeExplorerLinkedEntries(own, none), own);
  const shown = mergeExplorerLinkedEntries(own, inside());
  assert.deepEqual(ids(shown), ['docs', 'memo', 'link', 'other', 'note', 'sp-folder', 'sp-file', 'sp-top']);
  assert.equal(Object.isFrozen(shown), true);
  assert.equal(describeEntry(shown, shown.find(item => item.id === 'sp-file')).linkId, 'link');
  assert.equal(ids(own).includes('sp-top'), false);
});

test('the same listing and the same loaded entries give the same view, so nothing is rebuilt', () => {
  const own = listing(), loaded = inside();
  assert.equal(mergeExplorerLinkedEntries(own, loaded), mergeExplorerLinkedEntries(own, loaded));
  assert.notEqual(mergeExplorerLinkedEntries(own, loaded), mergeExplorerLinkedEntries(listing(), loaded));
});

test('entries of a link that left the listing, or lost their folder, are not shown', () => {
  const loaded = inside();
  const withoutLink = createDraftSnapshot([entry('docs', '資料', 'folder'), entry('note', 'Note.txt')]).entries;
  assert.equal(mergeExplorerLinkedEntries(withoutLink, loaded), withoutLink);
  const orphaned = frozen([entry('sp-file', '見積.xlsx', 'file', 'sp-folder'), entry('sp-top', '概要.pdf', 'file', 'link')]);
  assert.deepEqual(ids(mergeExplorerLinkedEntries(listing(), orphaned)).slice(-1), ['sp-top']);
  // A folder that stopped being a link shows nothing of the former link.
  const unlinked = createDraftSnapshot([entry('link', '営業資料', 'folder'), entry('note', 'Note.txt')]).entries;
  assert.equal(mergeExplorerLinkedEntries(unlinked, loaded), unlinked);
});

test('a loaded folder is checked before it is shown', () => {
  const shown = mergeExplorerLinkedEntries(listing(), inside());
  const prepared = prepareExplorerLinkedEntries(shown, 'sp-folder', [
    entry('new', ' 契約書.docx ', 'file', 'sp-folder', { favorite: 3, attributes: { itemId: 'i-9' } }), entry('sub', '下書き', 'folder', 'sp-folder')]);
  assert.deepEqual(prepared.map(item => [item.id, item.name, item.parent, item.favorite]), [['new', '契約書.docx', 'sp-folder', 0], ['sub', '下書き', 'sp-folder', 0]]);
  assert.deepEqual(prepared[0].attributes, { itemId: 'i-9' });
  assert.equal(Object.isFrozen(prepared), true); assert.equal(Object.isFrozen(prepared[0]), true);
  assert.deepEqual(prepareExplorerLinkedEntries(shown, 'link', []), []);
  const refuse = (response, pattern, folder = 'link') => assert.throws(() => prepareExplorerLinkedEntries(shown, folder, response), pattern);
  refuse(null, /一覧で返してください/);
  refuse({ length: 1 }, /一覧で返してください/);
  refuse([entry('x', 'X.txt', 'file', 'sp-folder')], /直下の項目だけ/);
  refuse([entry('x', 'X.txt', 'file', 'root')], /直下の項目だけ/);
  refuse([null], /直下の項目だけ/);
  refuse([link('x', '入れ子', 'link')], /リンクの中にリンクは置けません/);
  refuse([entry('x', 'X.txt', 'file', 'link', { source: { kind: 'local', file: new File(['x'], 'X.txt') } })], /参照だけ/);
  refuse([entry('x', 'X.txt', 'file', 'link'), entry('y', 'x.TXT', 'file', 'link')], /同じ名前/);
  refuse([entry('x', 'X.txt', 'file', 'link'), entry('x', 'Y.txt', 'file', 'link')], /ID/);
  refuse([entry('x', 'bad/name.txt', 'file', 'link')], /名前/);
  refuse([entry('note', 'Note.txt', 'file', 'link')], /一覧の項目と重複/);
  refuse([entry('root', 'Root.txt', 'file', 'link')], /ID/);
  refuse([entry('x', 'X.txt', 'file', 'docs')], /リンクされたフォルダではありません/, 'docs');
  refuse([], /リンクされたフォルダではありません/, 'missing');
  refuse([], /リンクされたフォルダではありません/, 'sp-top');
  // A folder cannot hold itself or a folder above it.
  refuse([entry('sp-folder', '提案書', 'folder', 'sp-folder')], /上のフォルダと重複/, 'sp-folder');
  refuse([entry('link', '営業資料', 'folder', 'sp-folder')], /一覧の項目と重複/, 'sp-folder');
  const deep = mergeExplorerLinkedEntries(listing(), frozen([...inside(), entry('sp-deep', '深い', 'folder', 'sp-folder')]));
  assert.throws(() => prepareExplorerLinkedEntries(deep, 'sp-deep', [entry('sp-folder', '提案書', 'folder', 'sp-deep')]), /上のフォルダと重複/);
});

test('loading a folder again replaces its listing and keeps what is known below the folders that remain', () => {
  const shown = mergeExplorerLinkedEntries(listing(), inside());
  const children = prepareExplorerLinkedEntries(shown, 'link', [entry('sp-folder', '提案書（改）', 'folder', 'link'), entry('sp-new', '新規.txt', 'file', 'link')]);
  const next = replaceExplorerLinkedEntries(inside(), 'link', children);
  assert.deepEqual(ids(next.entries).sort(), ['sp-file', 'sp-folder', 'sp-new']);
  assert.equal(next.entries.find(item => item.id === 'sp-folder').name, '提案書（改）');
  assert.deepEqual([...next.removedFolderIds], []); assert.deepEqual([...next.staleFolderIds], []);
  assert.equal(next.addedCount, 1);
  // A folder that is gone takes what was loaded below it along.
  const emptied = replaceExplorerLinkedEntries(inside(), 'link', prepareExplorerLinkedEntries(shown, 'link', [entry('sp-top', '概要.pdf', 'file', 'link')]));
  assert.deepEqual(ids(emptied.entries), ['sp-top']); assert.deepEqual([...emptied.removedFolderIds], ['sp-folder']);
  // An ID that became a file is another entry.
  const retyped = replaceExplorerLinkedEntries(inside(), 'link', prepareExplorerLinkedEntries(shown, 'link', [entry('sp-folder', '提案書', 'file', 'link')]));
  assert.deepEqual(ids(retyped.entries), ['sp-folder']); assert.deepEqual([...retyped.removedFolderIds], ['sp-folder']);
});

test('an entry that moved at the source is shown where it is now, and its old folder is loaded again later', () => {
  const shown = mergeExplorerLinkedEntries(listing(), inside());
  const moved = prepareExplorerLinkedEntries(shown, 'link', [entry('sp-folder', '提案書', 'folder', 'link'), entry('sp-top', '概要.pdf', 'file', 'link'),
    entry('sp-file', '見積.xlsx', 'file', 'link')]);
  const next = replaceExplorerLinkedEntries(inside(), 'link', moved);
  assert.deepEqual(next.entries.filter(item => item.id === 'sp-file').map(item => item.parent), ['link']);
  assert.deepEqual([...next.staleFolderIds], ['sp-folder']);
  // The same ID in another link is a conflict of the host's IDs, not a move.
  const second = frozen([...inside(), entry('o-file', '別.txt', 'file', 'other')]);
  assert.throws(() => prepareExplorerLinkedEntries(mergeExplorerLinkedEntries(listing(), second), 'other', [entry('sp-top', '概要.pdf', 'file', 'other')]),
    /別のリンクの項目と重複/);
});

const shown = () => mergeExplorerLinkedEntries(listing(), inside());
const refused = new RegExp(EXPLORER_LINKED_REFUSAL), noZip = new RegExp(EXPLORER_LINKED_DOWNLOAD_REFUSAL);

test('with nothing taken on by the host, the inside of a link can only be looked at', () => {
  const entries = shown(), resolver = composeExplorerLinkedPermissions(undefined, undefined);
  const check = checks => assertExplorerEntryPermissions(entries, checks, resolver);
  for (const operation of ['rename', 'delete', 'move', 'copy']) {
    assert.throws(() => check([{ id: 'sp-top', operation, recursive: true }]), refused, operation);
    assert.throws(() => check([{ id: 'sp-folder', operation, recursive: true }]), refused, operation);
  }
  assert.throws(() => check([{ id: 'sp-top', operation: 'favorite' }]), refused);
  assert.throws(() => check([{ id: 'sp-top', operation: 'overwrite' }]), refused);
  for (const operation of ['createFile', 'createFolder', 'upload'])
    for (const id of ['link', 'sp-folder']) assert.throws(() => check([{ id, operation }]), refused, `${operation} ${id}`);
  for (const operation of ['move', 'copy'])
    for (const id of ['link', 'sp-folder']) assert.throws(() => check([{ id, operation, destination: true }]), refused, `${operation} into ${id}`);
  for (const id of ['sp-top', 'sp-file']) {
    assert.doesNotThrow(() => check([{ id, operation: 'preview' }]));
    assert.doesNotThrow(() => check([{ id, operation: 'download', recursive: true }]));
  }
  for (const id of ['link', 'sp-folder']) assert.throws(() => check([{ id, operation: 'download', recursive: true }]), noZip, `zip ${id}`);
});

test('the link itself and the rest of the listing are not restricted', () => {
  const entries = shown(), resolver = composeExplorerLinkedPermissions(undefined, undefined);
  for (const operation of ['rename', 'delete', 'move'])
    assert.doesNotThrow(() => assertExplorerEntryPermissions(entries, [{ id: 'link', operation, recursive: true }], resolver), operation);
  assert.doesNotThrow(() => assertExplorerEntryPermissions(entries, [{ id: 'link', operation: 'favorite' }], resolver));
  // A link is not duplicated, alone or with the folder that holds it; a ZIP of that folder leaves it out.
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'link', operation: 'copy', recursive: true }], resolver), /リンクされたフォルダはコピーできません/);
  const nested = mergeExplorerLinkedEntries(createDraftSnapshot([entry('docs', '資料', 'folder'), link('link', '営業資料', 'docs')]).entries, inside());
  assert.throws(() => assertExplorerEntryPermissions(nested, [{ id: 'docs', operation: 'copy', recursive: true }], resolver), /リンクされたフォルダはコピーできません/);
  assert.doesNotThrow(() => assertExplorerEntryPermissions(nested, [{ id: 'docs', operation: 'download', recursive: true }], resolver));
  for (const operation of ['rename', 'delete', 'move'])
    assert.doesNotThrow(() => assertExplorerEntryPermissions(nested, [{ id: 'docs', operation, recursive: true }], resolver), operation);
  for (const action of [{ action: 'rename', ids: ['memo'], name: 'X.txt' }, { action: 'delete', ids: ['docs'] }, { action: 'move', ids: ['note'], parent: 'docs' },
    { action: 'copy', ids: ['note'], parent: 'docs' }, { action: 'create', name: 'New', parent: 'docs' }, { action: 'createFile', name: 'N.txt' }])
    assert.doesNotThrow(() => assertExplorerEntryPermissions(entries, checksForExplorerAction(entries, action), resolver), action.action);
  assert.doesNotThrow(() => assertExplorerEntryPermissions(entries, [{ id: 'docs', operation: 'download', recursive: true }, { id: 'root', operation: 'upload' }], resolver));
  assert.deepEqual(findExplorerEntryPermissionDenials(entries, [{ id: 'docs', operation: 'delete', recursive: true }], resolver), {});
});

test('an operation the host takes on is allowed inside the link, and only that one', () => {
  const entries = shown();
  const resolver = composeExplorerLinkedPermissions(undefined, { rename() {}, upload() {}, move() {} });
  const check = checks => assertExplorerEntryPermissions(entries, checks, resolver);
  assert.doesNotThrow(() => check([{ id: 'sp-top', operation: 'rename', recursive: true }]));
  assert.doesNotThrow(() => check([{ id: 'sp-folder', operation: 'upload' }, { id: 'link', operation: 'upload' }, { id: 'sp-top', operation: 'overwrite' }]));
  assert.doesNotThrow(() => check([{ id: 'sp-top', operation: 'move', recursive: true }, { id: 'sp-folder', operation: 'move', destination: true }]));
  assert.throws(() => check([{ id: 'sp-top', operation: 'delete', recursive: true }]), refused);
  assert.throws(() => check([{ id: 'sp-folder', operation: 'createFolder' }]), refused);
  assert.throws(() => check([{ id: 'sp-top', operation: 'copy', recursive: true }]), refused);
  assert.throws(() => check([{ id: 'sp-top', operation: 'favorite' }]), refused);
  // Taking on copies inside the link does not make the link itself something to copy.
  const copying = composeExplorerLinkedPermissions(undefined, { copy() {} });
  assert.doesNotThrow(() => assertExplorerEntryPermissions(entries, [{ id: 'sp-top', operation: 'copy', recursive: true }, { id: 'link', operation: 'copy', destination: true }], copying));
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'link', operation: 'copy', recursive: true }], copying), /リンクされたフォルダはコピーできません/);
  // Only functions count: a stray value does not open an operation.
  const stray = composeExplorerLinkedPermissions(undefined, { rename: true, delete: 'yes' });
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'sp-top', operation: 'rename', recursive: true }], stray), refused);
});

test('the host still narrows what is allowed, with its own message', () => {
  const entries = shown();
  const host = target => target.id === 'sp-top' ? { preview: { allowed: false, message: '閲覧権限がありません' }, rename: { allowed: false, message: '名前は固定です' } }
    : target.id === 'link' ? { delete: { allowed: false, message: '管理者だけが外せます', appliesTo: ['self'] }, rename: true } : undefined;
  const resolver = composeExplorerLinkedPermissions(host, { rename() {} });
  const check = checks => assertExplorerEntryPermissions(entries, checks, resolver);
  assert.throws(() => check([{ id: 'sp-top', operation: 'preview' }]), /閲覧権限がありません/);
  assert.throws(() => check([{ id: 'sp-top', operation: 'rename', recursive: true }]), /名前は固定です/);
  assert.doesNotThrow(() => check([{ id: 'sp-file', operation: 'rename', recursive: true }]));
  assert.throws(() => check([{ id: 'link', operation: 'delete', recursive: true }]), /管理者だけが外せます/);
  // Where both refuse, the host's answer is the one reported; each keeps its own reach.
  const both = composeExplorerLinkedPermissions(target => target.id === 'link'
    ? { download: { allowed: false, message: 'この共有からは取り出せません', appliesTo: ['descendants'] }, upload: { allowed: false, message: '受け付けていません' } } : undefined, undefined);
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'sp-top', operation: 'download', recursive: true }], both), /この共有からは取り出せません/);
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'link', operation: 'download', recursive: true }], both), noZip);
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'link', operation: 'upload' }], both), /受け付けていません/);
  assert.deepEqual(findExplorerEntryPermissionDenials(entries, [{ id: 'link', operation: 'upload' }, { id: 'link', operation: 'createFolder' }], both),
    { upload: { entryId: 'link', operation: 'upload', message: '受け付けていません' }, createFolder: { entryId: 'link', operation: 'createFolder', message: EXPLORER_LINKED_REFUSAL } });
  // Allowing an operation on the link does not open it inside: only taking it on does.
  const open = composeExplorerLinkedPermissions(() => ({ rename: true, delete: true, upload: true }), undefined);
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'sp-top', operation: 'delete', recursive: true }], open), refused);
  // An answer that cannot be read is reported as before, never taken as permission.
  const broken = composeExplorerLinkedPermissions(() => Promise.resolve({}), undefined);
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'sp-top', operation: 'preview' }], broken), /許可を確認できません/);
});

test('handed on through another function, the combined answer still refuses what either side refuses', () => {
  const entries = shown();
  const composed = composeExplorerLinkedPermissions(target => target.id === 'link'
    ? { upload: { allowed: false, message: '受け付けていません', appliesTo: ['destination'] } } : undefined, undefined);
  const wrapped = target => composed(target);
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'sp-top', operation: 'delete', recursive: true }], wrapped), refused);
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'link', operation: 'upload' }], wrapped), /受け付けていません/);
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'sp-folder', operation: 'upload' }], wrapped), refused);
  assert.throws(() => assertExplorerEntryPermissions(entries, [{ id: 'link', operation: 'copy', recursive: true }], wrapped), /コピーできません/);
  assert.doesNotThrow(() => assertExplorerEntryPermissions(entries, [{ id: 'sp-top', operation: 'preview' }, { id: 'note', operation: 'delete', recursive: true },
    { id: 'link', operation: 'rename', recursive: true }], wrapped));
});

test('without links and without a host answer, nothing is restricted and the host is asked as before', () => {
  const own = listing(), asked = [];
  const resolver = composeExplorerLinkedPermissions(target => { asked.push(target.id); return undefined; }, undefined);
  assert.doesNotThrow(() => assertExplorerEntryPermissions(own, [{ id: 'memo', operation: 'rename', recursive: true }], resolver));
  assert.deepEqual(asked, ['memo', 'docs', 'root']);
});

test('a command is sorted into the listing or into one link, and mixtures are refused', () => {
  const entries = shown();
  const sort = action => classifyExplorerLinkedAction(entries, action);
  assert.deepEqual(sort({ action: 'rename', ids: ['memo'], name: 'X.txt' }), { kind: 'listing' });
  assert.deepEqual(sort({ action: 'delete', ids: ['link', 'docs'] }), { kind: 'listing' });
  assert.deepEqual(sort({ action: 'move', ids: ['link'], parent: 'docs' }), { kind: 'listing' });
  assert.deepEqual(sort({ action: 'create', name: 'New' }), { kind: 'listing' });
  assert.deepEqual(sort({ action: 'favorite', ids: ['link'] }), { kind: 'listing' });
  assert.deepEqual(sort({ action: 'rename', ids: ['sp-top'], name: '新.pdf' }),
    { kind: 'linked', linkId: 'link', operation: 'rename', entryIds: ['sp-top'], name: '新.pdf' });
  assert.deepEqual(sort({ action: 'delete', ids: ['sp-folder', 'sp-file', 'sp-top'] }),
    { kind: 'linked', linkId: 'link', operation: 'delete', entryIds: ['sp-folder', 'sp-top'] });
  assert.deepEqual(sort({ action: 'move', ids: ['sp-top'], parent: 'sp-folder' }),
    { kind: 'linked', linkId: 'link', operation: 'move', entryIds: ['sp-top'], folderId: 'sp-folder' });
  assert.deepEqual(sort({ action: 'copy', ids: ['sp-file'], parent: 'link' }),
    { kind: 'linked', linkId: 'link', operation: 'copy', entryIds: ['sp-file'], folderId: 'link' });
  assert.deepEqual(sort({ action: 'create', name: '新しいフォルダ', parent: 'sp-folder' }),
    { kind: 'linked', linkId: 'link', operation: 'createFolder', entryIds: [], folderId: 'sp-folder', name: '新しいフォルダ' });
  assert.deepEqual(sort({ action: 'createFile', name: 'N.txt', parent: 'link' }),
    { kind: 'linked', linkId: 'link', operation: 'createFile', entryIds: [], folderId: 'link', name: 'N.txt' });
  assert.throws(() => sort({ action: 'delete', ids: ['sp-top', 'note'] }), /中と外の項目は、同時に操作できません/);
  const two = mergeExplorerLinkedEntries(listing(), frozen([...inside(), entry('o-file', '別.txt', 'file', 'other')]));
  assert.throws(() => classifyExplorerLinkedAction(two, { action: 'delete', ids: ['sp-top', 'o-file'] }), /別々のリンクの項目は、同時に操作できません/);
  assert.throws(() => sort({ action: 'move', ids: ['sp-folder'], parent: 'sp-folder' }), /フォルダ自身や、その中のフォルダには移動・コピーできません/);
  // A move that leaves everything where it is asks nothing of the host.
  assert.deepEqual(sort({ action: 'move', ids: ['sp-top', 'sp-file'], parent: 'link' }),
    { kind: 'linked', linkId: 'link', operation: 'move', entryIds: ['sp-file'], folderId: 'link' });
  assert.deepEqual(sort({ action: 'move', ids: ['sp-top'], parent: 'link' }), { kind: 'linked', linkId: 'link', operation: 'move', entryIds: [], folderId: 'link' });
  // Names are checked as in the listing before the host sees them.
  assert.deepEqual(sort({ action: 'rename', ids: ['sp-top'], name: ' 概要2.pdf ' }).name, '概要2.pdf');
  assert.throws(() => sort({ action: 'rename', ids: ['sp-top'], name: '概要.txt' }), /拡張子/);
  assert.throws(() => sort({ action: 'rename', ids: ['sp-top', 'sp-file'], name: 'X.pdf' }), /1つ選択/);
  assert.throws(() => sort({ action: 'create', name: 'a/b', parent: 'link' }), /名前/);
  assert.deepEqual(sort({ action: 'createFile', parent: 'link' }).name, '新しいファイル.txt');
  assert.throws(() => sort({ action: 'move', ids: ['sp-top'], parent: 'docs' }), /外へ移動・コピーできません/);
  assert.throws(() => sort({ action: 'copy', ids: ['sp-top'], parent: 'root' }), /外へ移動・コピーできません/);
  assert.throws(() => sort({ action: 'move', ids: ['sp-top'], parent: 'other' }), /外へ移動・コピーできません/);
  assert.throws(() => sort({ action: 'move', ids: ['note'], parent: 'sp-folder' }), /リンクされたフォルダの中には追加できません/);
  assert.throws(() => sort({ action: 'copy', ids: ['docs'], parent: 'link' }), /リンクされたフォルダの中には追加できません/);
  assert.throws(() => sort({ action: 'favorite', ids: ['sp-top'] }), /お気に入りにできません/);
  assert.throws(() => sort({ action: 'create', name: '入れ子', parent: 'link', linked: true }), /リンクの中にリンクは置けません/);
  assert.throws(() => sort({ action: 'create', name: 'X', parent: 'sp-folder', attributes: { a: 1 } }), /属性/);
  // Unknown targets are left to the listing, which reports them.
  assert.deepEqual(sort({ action: 'delete', ids: ['missing'] }), { kind: 'listing' });
});

test('an upload goes to the listing or to the folder of a link that receives it', () => {
  const entries = shown();
  assert.deepEqual(classifyExplorerLinkedUpload(entries, 'docs'), { kind: 'listing' });
  assert.deepEqual(classifyExplorerLinkedUpload(entries, 'root'), { kind: 'listing' });
  assert.deepEqual(classifyExplorerLinkedUpload(entries, 'link'), { kind: 'linked', linkId: 'link', operation: 'upload', entryIds: [], folderId: 'link' });
  assert.deepEqual(classifyExplorerLinkedUpload(entries, 'sp-folder'), { kind: 'linked', linkId: 'link', operation: 'upload', entryIds: [], folderId: 'sp-folder' });
  assert.deepEqual(classifyExplorerLinkedUpload(entries, 'missing'), { kind: 'listing' });
});

test('the items and the archive of a folder leave out the links below it', async () => {
  const { createDownloadItems } = await importTypeScript('../src/model/download.ts');
  const { createFolderArchive } = await importTypeScript('../src/model/archive.ts');
  const listing = createDraftSnapshot([entry('docs', '資料', 'folder'), link('link', '営業資料', 'docs'), entry('memo', 'Memo.txt', 'file', 'docs')]).entries;
  assert.deepEqual(createDownloadItems(listing, 'docs').map(item => item.archivePath), ['資料/', '資料/Memo.txt']);
  const reads = [];
  const archive = await createFolderArchive(listing, 'docs', async id => { reads.push(id); return new Blob(['memo']); });
  const names = new TextDecoder().decode(new Uint8Array(await archive.arrayBuffer()));
  assert.deepEqual(reads, ['body-memo']);
  assert.equal(names.includes('営業資料'), false);
  assert.equal(names.includes('Memo.txt'), true);
});
