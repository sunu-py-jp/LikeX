import test from 'node:test';
import assert from 'node:assert/strict';
import { importTypeScript } from './import-typescript.mjs';

const { assertExplorerEntryPermissions: check, checksForExplorerAction: forAction,
  checksForExplorerChanges: forChanges, findExplorerEntryPermissionDenials: find, checksForExplorerEntries: forEntries,
  ExplorerOperationDeniedError } = await importTypeScript('../src/model/entry-permissions.ts');
const { explorerOperationDenials: greyedOut } = await importTypeScript('../src/model/operation-denials.ts');

const entry = (id, parent = 'root', kind = 'folder') => ({
  id, parent, name: kind === 'file' ? `${id}.txt` : id, kind,
  size: kind === 'file' ? 5 : 0, mime: kind === 'file' ? 'text/plain' : '',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', favorite: 0,
  source: kind === 'file' ? { kind: 'existing', id: `source-${id}` } : null,
});
const tree = () => [entry('folder'), entry('nested', 'folder'), entry('file', 'nested', 'file'), entry('target')];
const denied = (fn, id, operation, message) => assert.throws(fn, error => {
  assert.ok(error instanceof ExplorerOperationDeniedError);
  assert.equal(error.name, 'ExplorerOperationDeniedError');
  assert.equal(error.entryId, id); assert.equal(error.operation, operation);
  if (message) assert.equal(error.message, message);
  else assert.match(error.message, /許可/);
  return true;
});

test('omitted resolver, result and operation preserve allowed operations', () => {
  const entries = tree(), checks = [{ id: 'file', operation: 'preview' }];
  assert.doesNotThrow(() => check(entries, checks));
  assert.doesNotThrow(() => check(entries, checks, () => undefined));
  assert.doesNotThrow(() => check(entries, checks, () => ({ delete: false })));
  assert.doesNotThrow(() => check(entries, checks, () => ({ preview: { allowed: true, message: 'unused' } })));
  assert.doesNotThrow(() => check(entries, checks, () => Object.assign(Object.create(null), { preview: true })));
});

test('host denials expose operation and entry plus custom or useful default messages', () => {
  const entries = tree(), checks = [{ id: 'file', operation: 'delete' }];
  denied(() => check(entries, checks, () => ({ delete: { allowed: false, message: '別の利用者が編集中です' } })),
    'file', 'delete', '別の利用者が編集中です');
  denied(() => check(entries, checks, () => ({ delete: false })), 'file', 'delete', '「file.txt」の削除は許可されていません');
  denied(() => check(entries, checks, () => ({ delete: { allowed: false, message: '   ' } })), 'file', 'delete');
});

test('every execution reads current host state without retaining permissions', () => {
  const entries = tree(), checks = [{ id: 'file', operation: 'rename' }];
  let locked = false;
  const resolver = target => target.id === 'file' ? { rename: !locked } : undefined;
  check(entries, checks, resolver);
  locked = true;
  denied(() => check(entries, checks, resolver), 'file', 'rename');
  locked = false;
  check(entries, checks, resolver);
});

test('ancestor and virtual root permissions prevent descendant bypass', () => {
  const entries = tree(), checks = [{ id: 'file', operation: 'download' }];
  denied(() => check(entries, checks, target => target.id === 'folder' ? { download: false } : undefined), 'folder', 'download');
  denied(() => check(entries, checks, target => target.id === 'root' ? { download: false } : undefined), 'root', 'download',
    'ルートフォルダのダウンロードは許可されていません');
});

test('recursive folder checks inspect descendants and direct checks do not', () => {
  const entries = tree();
  const resolver = target => target.id === 'file' ? { copy: false, favorite: false } : undefined;
  denied(() => check(entries, [{ id: 'folder', operation: 'copy', recursive: true }], resolver), 'file', 'copy');
  check(entries, [{ id: 'folder', operation: 'favorite' }], resolver);
});

test('repeated targets and overlapping recursive checks resolve each entry once', () => {
  const calls = [];
  check(tree(), [
    { id: 'folder', operation: 'copy', recursive: true },
    { id: 'nested', operation: 'copy', recursive: true },
    { id: 'file', operation: 'copy' }, { id: 'file', operation: 'save' },
  ], target => { calls.push(target.id); return undefined; });
  assert.deepEqual(calls.sort(), ['file', 'folder', 'nested', 'root']);
});

test('appliesTo limits a denial to the entry itself, including when a containing folder is operated on', () => {
  const entries = tree();
  const only = { allowed: false, message: '固定フォルダです', appliesTo: ['self'] };
  const fixed = target => target.id === 'nested' ? { rename: only, delete: only, move: only, favorite: only } : undefined;
  for (const operation of ['rename', 'delete', 'move']) {
    const parent = operation === 'move' ? { parent: 'target' } : {};
    denied(() => check(entries, forAction(entries, { action: operation, ids: ['nested'], ...parent }), fixed), 'nested', operation, '固定フォルダです');
    check(entries, forAction(entries, { action: operation, ids: ['file'], ...parent }), fixed);
    denied(() => check(entries, forAction(entries, { action: operation, ids: ['folder'], ...parent }), fixed), 'nested', operation, '固定フォルダです');
  }
  denied(() => check(entries, forAction(entries, { action: 'favorite', ids: ['nested'] }), fixed), 'nested', 'favorite', '固定フォルダです');
  check(entries, forAction(entries, { action: 'favorite', ids: ['file'] }), fixed);
  // A folder that cannot be moved still receives entries.
  check(entries, forAction(entries, { action: 'move', ids: ['target'], parent: 'nested' }), fixed);
  check(entries, forAction(entries, { action: 'createFile', parent: 'nested' }), fixed);
});

test('appliesTo destination stops direct additions without covering the folders below', () => {
  const entries = tree();
  const here = { allowed: false, appliesTo: ['destination'] };
  const topLevel = target => target.kind === 'root'
    ? { createFile: here, createFolder: here, upload: here, move: here, copy: here } : undefined;
  denied(() => check(entries, forAction(entries, { action: 'create' }), topLevel), 'root', 'createFolder', 'ルートフォルダのフォルダの作成は許可されていません');
  denied(() => check(entries, forAction(entries, { action: 'createFile' }), topLevel), 'root', 'createFile');
  denied(() => check(entries, [{ id: 'root', operation: 'upload' }], topLevel), 'root', 'upload');
  denied(() => check(entries, forAction(entries, { action: 'move', ids: ['file'] }), topLevel), 'root', 'move');
  denied(() => check(entries, forAction(entries, { action: 'copy', ids: ['file'] }), topLevel), 'root', 'copy');
  check(entries, forAction(entries, { action: 'create', parent: 'folder' }), topLevel);
  check(entries, forAction(entries, { action: 'createFile', parent: 'nested' }), topLevel);
  check(entries, [{ id: 'target', operation: 'upload' }], topLevel);
  // Entries already at that level can leave it or be changed.
  check(entries, forAction(entries, { action: 'move', ids: ['target'], parent: 'folder' }), topLevel);
  check(entries, forAction(entries, { action: 'rename', ids: ['target'] }), topLevel);
  const into = target => target.id === 'folder' ? { move: here, copy: here } : undefined;
  for (const action of ['move', 'copy']) {
    denied(() => check(entries, forAction(entries, { action, ids: ['target'], parent: 'folder' }), into), 'folder', action);
    check(entries, forAction(entries, { action, ids: ['target'], parent: 'nested' }), into);
    check(entries, forAction(entries, { action, ids: ['folder'], parent: 'target' }), into);
    check(entries, forAction(entries, { action, ids: ['file'], parent: 'target' }), into);
  }
});

test('appliesTo descendants covers entries below a folder but not the folder itself', () => {
  const entries = tree();
  const below = { allowed: false, appliesTo: ['descendants'] };
  const resolver = target => target.id === 'folder' ? { favorite: below, createFile: below, delete: below } : undefined;
  check(entries, forAction(entries, { action: 'favorite', ids: ['folder'] }), resolver);
  denied(() => check(entries, forAction(entries, { action: 'favorite', ids: ['nested'] }), resolver), 'folder', 'favorite');
  denied(() => check(entries, forAction(entries, { action: 'favorite', ids: ['file'] }), resolver), 'folder', 'favorite');
  check(entries, forAction(entries, { action: 'createFile', parent: 'folder' }), resolver);
  denied(() => check(entries, forAction(entries, { action: 'createFile', parent: 'nested' }), resolver), 'folder', 'createFile');
  // Deleting the folder would delete what is below it.
  denied(() => check(entries, forAction(entries, { action: 'delete', ids: ['folder'] }), resolver), 'folder', 'delete');
  check([entry('folder')], [{ id: 'folder', operation: 'delete', recursive: true }], resolver);
});

test('appliesTo direct refuses an entry that the operation names and lets it go along with a folder above it', () => {
  const entries = tree();
  const own = { allowed: false, message: '同期元で管理されています', appliesTo: ['direct'] };
  const synced = target => target.id === 'nested' || target.id === 'file'
    ? { rename: own, delete: own, move: own, copy: own, download: own, favorite: own } : undefined;
  for (const operation of ['rename', 'delete', 'move', 'copy']) {
    const parent = operation === 'move' || operation === 'copy' ? { parent: 'target' } : {};
    denied(() => check(entries, forAction(entries, { action: operation, ids: ['file'], ...parent }), synced), 'file', operation, '同期元で管理されています');
    denied(() => check(entries, forAction(entries, { action: operation, ids: ['nested'], ...parent }), synced), 'nested', operation, '同期元で管理されています');
    // The folder that holds them is changed as a whole, and takes them along.
    check(entries, forAction(entries, { action: operation, ids: ['folder'], ...parent }), synced);
  }
  denied(() => check(entries, forEntries(['file'], 'download'), synced), 'file', 'download', '同期元で管理されています');
  check(entries, forEntries(['folder'], 'download'), synced);
  // An operation on one entry always names it.
  denied(() => check(entries, forAction(entries, { action: 'favorite', ids: ['file'] }), synced), 'file', 'favorite', '同期元で管理されています');
  // Named together with the folder above it, an entry is still named, in either order.
  for (const ids of [['folder', 'file'], ['file', 'folder']])
    denied(() => check(entries, forAction(entries, { action: 'delete', ids }), synced), 'file', 'delete', '同期元で管理されています');
  // Receiving entries is another use, and so is what lies below.
  check(entries, forAction(entries, { action: 'move', ids: ['target'], parent: 'nested' }), synced);
  check(entries, forAction(entries, { action: 'createFile', parent: 'nested' }), synced);
  check(entries, [{ id: 'nested', operation: 'move', destination: true, recursive: true }], synced);
  assert.deepEqual(find(entries, forEntries(['folder'], 'rename'), synced), {});
  assert.equal(find(entries, forEntries(['file'], 'rename'), synced).rename.entryId, 'file');
});

test('self keeps covering an entry that goes along with a folder, with or without direct beside it', () => {
  const entries = tree();
  const remove = forAction(entries, { action: 'delete', ids: ['folder'] });
  for (const appliesTo of [['self'], ['self', 'direct'], ['direct', 'self']]) {
    const resolver = target => target.id === 'file' ? { delete: { allowed: false, appliesTo } } : undefined;
    denied(() => check(entries, remove, resolver), 'file', 'delete');
    denied(() => check(entries, forAction(entries, { action: 'delete', ids: ['file'] }), resolver), 'file', 'delete');
  }
  // Every use but going along with a folder.
  const others = target => target.id === 'file' ? { delete: { allowed: false, appliesTo: ['direct', 'destination', 'descendants'] } } : undefined;
  check(entries, remove, others);
  // A folder that refuses for what is below it is asked whenever something below it is reached.
  const below = target => target.id === 'folder' ? { delete: { allowed: false, appliesTo: ['descendants'] } } : undefined;
  denied(() => check(entries, remove, below), 'folder', 'delete');
});

test('a denial without appliesTo, or one that names every use, applies everywhere', () => {
  const entries = tree();
  const move = forAction(entries, { action: 'move', ids: ['file'], parent: 'target' });
  for (const denial of [false, { allowed: false }, { allowed: false, appliesTo: ['self', 'destination', 'descendants'] },
    { allowed: false, appliesTo: ['descendants', 'descendants', 'destination', 'self'] }]) {
    for (const id of ['file', 'nested', 'folder', 'root', 'target'])
      denied(() => check(entries, move, target => target.id === id ? { move: denial } : undefined), id, 'move');
  }
  // An allowed decision is never a denial, whatever it names.
  check(entries, move, () => ({ move: { allowed: true, appliesTo: ['self'] } }));
});

test('checks ask about a destination only for additions and marked move or copy destinations', () => {
  const entries = tree();
  const scoped = (operation, appliesTo) => target => target.id === 'nested' ? { [operation]: { allowed: false, appliesTo } } : undefined;
  for (const operation of ['createFile', 'createFolder', 'upload']) {
    denied(() => check(entries, [{ id: 'nested', operation }], scoped(operation, ['destination'])), 'nested', operation);
    check(entries, [{ id: 'nested', operation }], scoped(operation, ['self', 'descendants']));
  }
  for (const operation of ['preview', 'download', 'copy', 'move', 'rename', 'delete', 'favorite', 'overwrite', 'save']) {
    denied(() => check(entries, [{ id: 'nested', operation }], scoped(operation, ['self'])), 'nested', operation);
    check(entries, [{ id: 'nested', operation }], scoped(operation, ['destination', 'descendants']));
  }
  for (const operation of ['move', 'copy']) {
    denied(() => check(entries, [{ id: 'nested', operation, destination: true }], scoped(operation, ['destination'])), 'nested', operation);
    check(entries, [{ id: 'nested', operation, destination: true }], scoped(operation, ['self', 'descendants']));
    denied(() => check(entries, [{ id: 'nested', operation, destination: false }], scoped(operation, ['self'])), 'nested', operation);
  }
  let calls = 0;
  const count = () => { calls++; };
  for (const destination of ['yes', 1, null, {}])
    assert.throws(() => check(entries, [{ id: 'nested', operation: 'move', destination }], count), /対応していない/);
  for (const operation of ['preview', 'download', 'rename', 'delete', 'favorite', 'overwrite', 'save'])
    assert.throws(() => check(entries, [{ id: 'nested', operation, destination: true }], count), /対応していない/);
  assert.equal(calls, 0);
});

test('resolver descriptions include paths, extensions and isolated nested source data', () => {
  const entries = tree(), original = structuredClone(entries), targets = [];
  check(entries, [{ id: 'file', operation: 'preview' }], target => {
    targets.push(structuredClone(target));
    target.name = 'changed'; target.path = 'changed';
    if (target.source) target.source.id = 'changed';
  });
  assert.deepEqual(entries, original);
  assert.equal(targets[0].path, '/folder/nested/file.txt');
  assert.equal(targets[0].extension, 'txt');
  assert.deepEqual(targets.at(-1), { id: 'root', kind: 'root', path: '/' });
});

test('malformed and asynchronous permission results fail closed', async () => {
  const entries = tree(), checks = [{ id: 'file', operation: 'preview' }];
  for (const result of [null, false, [], 'yes', new Map(), new Date(),
    { preview: null }, { preview: 1 }, { preview: { allowed: 'yes' } },
    { preview: { allowed: false, message: 2 } }, { unexpected: true },
    { preview: { allowed: false, appliesTo: 'self' } }, { preview: { allowed: false, appliesTo: [] } },
    { preview: { allowed: false, appliesTo: ['parent'] } }, { preview: { allowed: false, appliesTo: ['self', 1] } },
    { preview: { allowed: false, appliesTo: { 0: 'self', length: 1 } } }, { preview: { allowed: true, appliesTo: null } },
    { then() {} }, { preview: { allowed: true, then() {} } }, Promise.resolve({ preview: true })]) {
    denied(() => check(entries, checks, () => result), 'file', 'preview');
  }
  denied(() => check(entries, checks, async () => { throw new Error('unavailable'); }), 'file', 'preview');
  await new Promise(resolve => setImmediate(resolve));
});

test('an answer that cannot be read fails closed for ancestors and destinations as well', () => {
  const entries = tree();
  const move = forAction(entries, { action: 'move', ids: ['file'], parent: 'target' });
  for (const id of ['folder', 'root', 'target']) {
    denied(() => check(entries, move, target => target.id === id ? { move: { allowed: false, appliesTo: ['none'] } } : undefined), id, 'move');
    denied(() => check(entries, move, target => { if (target.id === id) throw new Error('unavailable'); }), id, 'move');
  }
});

test('resolver exceptions and throwing permission getters fail closed', () => {
  const entries = tree(), checks = [{ id: 'file', operation: 'save' }];
  denied(() => check(entries, checks, () => { throw new Error('backend unavailable'); }), 'file', 'save');
  denied(() => check(entries, checks, () => ({ get save() { throw new Error('bad getter'); } })), 'file', 'save');
});

test('stale targets and malformed ancestor chains fail before querying the host', () => {
  let calls = 0;
  assert.throws(() => check(tree(), [{ id: 'missing', operation: 'delete' }], () => { calls++; }), /見つかりません/);
  assert.throws(() => check([entry('file', 'missing', 'file')], [{ id: 'file', operation: 'delete' }]), /見つかりません/);
  assert.throws(() => check([entry('a', 'b'), entry('b', 'a')], [{ id: 'a', operation: 'move' }]), /循環/);
  assert.equal(calls, 0);
});

test('action checks enforce recursive rename, copy, move and delete plus destinations', () => {
  const entries = tree();
  for (const operation of ['rename', 'copy', 'move', 'delete']) {
    const checks = forAction(entries, { action: operation, ids: ['folder'], parent: 'target' });
    assert.deepEqual(checks[0], { id: 'folder', operation, recursive: true });
    assert.deepEqual(checks.slice(1), operation === 'copy' || operation === 'move' ? [{ id: 'target', operation, destination: true }] : []);
    denied(() => check(entries, checks, target => target.id === 'file' ? { [operation]: false } : undefined), 'file', operation);
    if (operation === 'copy' || operation === 'move') {
      denied(() => check(entries, checks, target => target.id === 'target' ? { [operation]: false } : undefined), 'target', operation);
    }
  }
});

test('favorite checks only selected entries and creation checks destination kinds', () => {
  const entries = tree();
  assert.deepEqual(forAction(entries, { action: 'favorite', ids: ['folder', 'folder'] }), [
    { id: 'folder', operation: 'favorite', recursive: false },
  ]);
  assert.deepEqual(forAction(entries, { action: 'create' }), [{ id: 'root', operation: 'createFolder' }]);
  assert.deepEqual(forAction(entries, { action: 'createFile', parent: 'folder' }), [{ id: 'folder', operation: 'createFile' }]);
  assert.throws(() => forAction(entries, { action: 'delete', ids: ['missing'] }), /見つかりません/);
  assert.throws(() => forAction(entries, { action: 'delete' }), /見つかりません/);
});

test('net changes classify rename, move, favorite, overwrite and deleted subtrees', () => {
  const before = tree();
  const after = before.filter(item => item.id !== 'nested').map(item => item.id === 'file'
    ? { ...item, name: 'renamed.txt', parent: 'target', favorite: 1, source: { kind: 'existing', id: 'replacement' } } : item);
  assert.deepEqual(forChanges(before, after), [
    { id: 'nested', operation: 'delete', recursive: true },
    { id: 'file', operation: 'rename', recursive: true },
    { id: 'file', operation: 'move', recursive: true }, { id: 'target', operation: 'move', destination: true },
    { id: 'file', operation: 'favorite' }, { id: 'file', operation: 'overwrite' },
  ]);
});

test('net changes report a deleted folder once, so that what was in it goes along with it', () => {
  const before = tree();
  const without = (...ids) => before.filter(item => !ids.includes(item.id));
  assert.deepEqual(forChanges(before, without('folder', 'nested', 'file')), [{ id: 'folder', operation: 'delete', recursive: true }]);
  assert.deepEqual(forChanges(before, without('nested', 'file')), [{ id: 'nested', operation: 'delete', recursive: true }]);
  // Deleted from a folder that stays, an entry is deleted on its own.
  assert.deepEqual(forChanges(before, without('file')), [{ id: 'file', operation: 'delete', recursive: true }]);
  assert.deepEqual(forChanges(before, without('file', 'target')),
    [{ id: 'file', operation: 'delete', recursive: true }, { id: 'target', operation: 'delete', recursive: true }]);

  const own = { allowed: false, appliesTo: ['direct'] };
  const synced = target => target.id === 'nested' || target.id === 'file' ? { delete: own } : undefined;
  check(before, forChanges(before, without('folder', 'nested', 'file')), synced);
  denied(() => check(before, forChanges(before, without('nested', 'file')), synced), 'nested', 'delete');
  denied(() => check(before, forChanges(before, without('file')), synced), 'file', 'delete');
  // Moved into another folder and deleted with it: the folder it was saved in is still there.
  denied(() => check(before, forChanges(before, without('file', 'target')), synced), 'file', 'delete');
  // A chain of deleted folders that does not end, or a link holding entries, takes nothing along.
  const loop = [{ ...entry('a'), parent: 'b' }, { ...entry('b'), parent: 'a' }];
  assert.deepEqual(forChanges(loop, []).map(item => item.id), ['a', 'b']);
  assert.throws(() => check(loop, forChanges(loop, []), () => undefined), /循環/);
  const held = [{ ...entry('link'), linked: true }, entry('inside', 'link', 'file')];
  assert.deepEqual(forChanges(held, []).map(item => item.id), ['link', 'inside']);
  // The same entries as before are asked, whatever was moved out first.
  const asked = [];
  check(before, forChanges(before, without('folder', 'nested')), target => { asked.push(target.id); });
  assert.deepEqual(asked.sort(), ['file', 'folder', 'nested', 'root']);
});

test('created nested uploads check each kind on the nearest existing destination', () => {
  const before = tree();
  const after = [...before, entry('newFolder', 'target'), entry('newNested', 'newFolder'), entry('newFile', 'newNested', 'file')];
  const checks = forChanges(before, after);
  assert.deepEqual(checks, [
    { id: 'target', operation: 'createFolder' }, { id: 'target', operation: 'createFolder' },
    { id: 'target', operation: 'createFile' },
  ]);
  denied(() => check(before, checks, target => target.id === 'target' ? { createFile: false } : undefined), 'target', 'createFile');
});

test('net changes ignore timestamps, extension metadata and equal source copies', () => {
  const before = tree();
  const after = before.map(item => ({ ...item, updatedAt: 'later', extension: 'stale', source: item.source ? { ...item.source } : null }));
  assert.deepEqual(forChanges(before, after), []);
  const file = new File(['one'], 'file.txt');
  const local = [{ ...entry('file', 'root', 'file'), source: { kind: 'local', file } }];
  assert.deepEqual(forChanges(local, [{ ...local[0], source: { kind: 'local', file } }]), []);
  assert.deepEqual(forChanges(local, [{ ...local[0], source: { kind: 'local', file: new File(['one'], 'file.txt') } }]), [
    { id: 'file', operation: 'overwrite' },
  ]);
});

test('large overlapping subtree checks keep resolver calls proportional to entry count', () => {
  const entries = Array.from({ length: 500 }, (_, index) => entry(`item-${index}`, index ? `item-${index - 1}` : 'root'));
  let calls = 0;
  check(entries, entries.map(item => ({ id: item.id, operation: 'delete', recursive: true })), () => { calls++; });
  assert.equal(calls, entries.length + 1);
});

test('denials report the first refusal of each operation and leave allowed operations out', () => {
  const entries = tree(), calls = [];
  const resolver = target => {
    calls.push(target.id);
    if (target.id === 'file') return { delete: { allowed: false, message: '保管期間中です' }, rename: false };
    if (target.id === 'folder') return { rename: false, move: true };
    return undefined;
  };
  const checks = ['copy', 'move', 'rename', 'delete', 'download'].flatMap(operation => forEntries(['folder'], operation));
  assert.deepEqual(find(entries, checks, resolver), {
    rename: { entryId: 'folder', operation: 'rename', message: '「folder」の名前の変更は許可されていません' },
    delete: { entryId: 'file', operation: 'delete', message: '保管期間中です' },
  });
  assert.deepEqual(calls.sort(), ['file', 'folder', 'nested', 'root'], 'one answer per entry serves every operation');
  assert.deepEqual(find(entries, checks), {});
  assert.deepEqual(find(entries, checks, () => undefined), {});
  assert.deepEqual(find(entries, [], resolver), {});
});

test('denials name the refusal that the operation itself reports', () => {
  const entries = tree();
  const resolvers = [
    target => target.id === 'nested' ? { delete: false } : undefined,
    target => target.kind === 'root' ? { delete: { allowed: false, message: '全体が保護されています' } } : undefined,
    target => target.id === 'folder' ? { delete: { allowed: false, appliesTo: ['descendants'] } } : undefined,
    target => target.id === 'file' ? Promise.resolve({ delete: true }) : undefined,
    target => { if (target.id === 'nested') throw new Error('host'); },
  ];
  for (const resolver of resolvers) {
    const checks = forEntries(['folder'], 'delete');
    let thrown;
    try { check(entries, checks, resolver); } catch (error) { thrown = error; }
    assert.ok(thrown instanceof ExplorerOperationDeniedError);
    assert.deepEqual(find(entries, checks, resolver),
      { delete: { entryId: thrown.entryId, operation: 'delete', message: thrown.message } });
  }
});

test('denials follow appliesTo, fail closed for unreadable answers and reject unknown targets', () => {
  const entries = tree();
  const own = target => target.id === 'target' ? { move: { allowed: false, appliesTo: ['self'] } } : undefined;
  assert.deepEqual(find(entries, [{ id: 'target', operation: 'move', destination: true }], own), {});
  assert.equal(find(entries, [{ id: 'target', operation: 'move' }], own).move.entryId, 'target');
  const unreadable = find(entries, [{ id: 'file', operation: 'preview' }, { id: 'file', operation: 'download' }],
    target => target.id === 'file' ? { preview: 'no' } : undefined);
  assert.deepEqual(Object.keys(unreadable).sort(), ['download', 'preview']);
  assert.match(unreadable.preview.message, /確認できません/);
  assert.throws(() => find(entries, [{ id: 'missing', operation: 'delete' }], () => undefined), /見つかりません/);
  assert.throws(() => find(entries, [{ id: 'file', operation: 'open' }], () => undefined), /対応していない/);
});

test('entry checks include what is below a folder except for single-entry operations', () => {
  assert.deepEqual(forEntries(['a', 'b'], 'delete'),
    [{ id: 'a', operation: 'delete', recursive: true }, { id: 'b', operation: 'delete', recursive: true }]);
  for (const operation of ['copy', 'move', 'rename', 'download'])
    assert.deepEqual(forEntries(['a'], operation), [{ id: 'a', operation, recursive: true }]);
  for (const operation of ['favorite', 'preview'])
    assert.deepEqual(forEntries(['a'], operation), [{ id: 'a', operation, recursive: false }]);
});

test('menus disable the operations that the host refuses for their entries and destination', () => {
  const entries = tree();
  const resolver = target => ({
    folder: { delete: { allowed: false, message: '固定フォルダです', appliesTo: ['self'] }, favorite: false },
    file: { preview: false },
    target: { upload: { allowed: false, message: '受け取れません' }, createFolder: false },
  })[target.id];
  assert.deepEqual(greyedOut(entries, {
    copy: ['folder'], delete: ['folder'], favorite: ['folder'], rename: ['nested'], preview: ['file'], download: ['file'], parent: 'target',
  }, resolver), {
    delete: '固定フォルダです', favorite: '「folder」のお気に入りの変更は許可されていません',
    preview: '「file.txt」のプレビューは許可されていません', upload: '受け取れません',
    createFolder: '「target」のフォルダの作成は許可されていません',
  });
  assert.deepEqual(greyedOut(entries, { delete: ['nested'], parent: 'folder' }, resolver), {},
    'a folder protected only as itself leaves its contents and additions available');
  assert.deepEqual(greyedOut(entries, { delete: ['folder'], parent: 'target' }), {});
  assert.deepEqual(greyedOut(entries, {}, resolver), {});
});

test('menus leave a folder available when its contents refuse only being named themselves', () => {
  const entries = tree();
  const own = { allowed: false, message: '同期元で管理されています', appliesTo: ['direct'] };
  const synced = target => target.id === 'nested' || target.id === 'file' ? { rename: own, delete: own, move: own } : undefined;
  assert.deepEqual(greyedOut(entries, { rename: ['folder'], delete: ['folder'], move: ['folder'], copy: ['folder'] }, synced), {});
  assert.deepEqual(greyedOut(entries, { rename: ['file'], delete: ['file'], move: ['file'], copy: ['file'] }, synced),
    { rename: '同期元で管理されています', delete: '同期元で管理されています', move: '同期元で管理されています' });
  assert.deepEqual(greyedOut(entries, { delete: ['nested'] }, synced), { delete: '同期元で管理されています' });
  assert.deepEqual(greyedOut(entries, { parent: 'target', clipboard: { action: 'move', ids: ['folder'] } }, synced), {});
  assert.deepEqual(greyedOut(entries, { parent: 'target', clipboard: { action: 'move', ids: ['file'] } }, synced),
    { paste: '同期元で管理されています' });
});

test('uploading stays available when only new files are refused, because replacing a file is a different operation', () => {
  const entries = tree();
  assert.deepEqual(greyedOut(entries, { parent: 'target' }, target => target.id === 'target' ? { createFile: false } : undefined),
    { createFile: '「target」のファイルの作成は許可されていません' });
});

test('paste is disabled by the copied entries or by the folder that would receive them', () => {
  const entries = tree(), clipboard = { action: 'move', ids: ['file'] };
  const rule = (id, permission) => target => target.id === id ? permission : undefined;
  const paste = (resolver, copied = clipboard) => greyedOut(entries, { parent: 'target', clipboard: copied }, resolver).paste;
  assert.equal(paste(rule('target', { move: { allowed: false, appliesTo: ['self'] } })), undefined);
  assert.equal(paste(rule('target', { move: { allowed: false, message: '受け取れません', appliesTo: ['destination'] } })), '受け取れません');
  assert.equal(paste(rule('file', { move: false })), '「file.txt」の移動は許可されていません');
  assert.equal(paste(rule('file', { move: false }), { action: 'copy', ids: ['file'] }), undefined);
  assert.equal(paste(rule('target', { copy: false }), { action: 'copy', ids: ['file'] }), '「target」のコピーは許可されていません');
  assert.equal(paste(rule('target', { move: false }), null), undefined);
  assert.equal(greyedOut(entries, { clipboard }, rule('file', { move: false })).paste, undefined, 'no destination, nothing to paste into');
});

test('entries that no longer exist leave the menu to the operation, which reports them', () => {
  const entries = tree(), resolver = target => target.id === 'file' ? { delete: false } : undefined;
  assert.deepEqual(greyedOut(entries, { delete: ['file', 'missing'], rename: ['file'], parent: 'gone',
    clipboard: { action: 'copy', ids: ['missing'] } }, target => target.id === 'file' ? { delete: false, rename: false } : undefined), {});
  assert.deepEqual(greyedOut(entries, { delete: ['file'] }, resolver), { delete: '「file.txt」の削除は許可されていません' });
});

test('a limit on the entries below the targets keeps the nearest refusals and leaves the rest to the operation', () => {
  const entries = [entry('big'), ...Array.from({ length: 50 }, (_, index) => entry(`f${index}`, 'big', 'file')), entry('other')];
  const calls = [];
  const rules = denied => target => { calls.push(target.id); return denied[target.id]; };
  const checks = [...forEntries(['big'], 'delete'), ...forEntries(['big'], 'rename'), ...forEntries(['other'], 'delete')];
  const everywhere = { f0: { delete: false }, f49: { delete: false, rename: false }, big: { rename: false } };
  assert.deepEqual(Object.keys(find(entries, checks, rules(everywhere))).sort(), ['delete', 'rename']);
  calls.length = 0;
  const limited = find(entries, checks, rules({ f0: { delete: false }, big: { rename: false } }), { maxEntriesBelow: 10 });
  assert.deepEqual(Object.keys(limited), ['rename'], 'a refusal beyond the limit is not looked for');
  assert.equal(limited.rename.entryId, 'big');
  assert.equal(new Set(calls).size, calls.length, 'each entry is still asked once');
  assert.deepEqual(calls.filter(id => !id.startsWith('f')).sort(), ['big', 'other', 'root'], 'targets and ancestors are always asked');
  assert.equal(calls.filter(id => id.startsWith('f')).length, 10);
  const last = find(entries, checks, rules({ f49: { delete: false } }), { maxEntriesBelow: 10 });
  assert.equal(last.delete.entryId, 'f49', 'what lies within the limit is found');
  assert.deepEqual(find(entries, checks, rules({ other: { delete: false } }), { maxEntriesBelow: 0 }).delete.entryId, 'other');
  for (const maxEntriesBelow of [-1, 1.5, Number.NaN, '10'])
    assert.throws(() => find(entries, checks, () => undefined, { maxEntriesBelow }), /maxEntriesBelow/);
  assert.deepEqual(Object.keys(find(entries, checks, rules(everywhere), { maxEntriesBelow: Infinity })).sort(), ['delete', 'rename']);
  denied(() => check(entries, checks, rules({ f0: { delete: false } })), 'f0', 'delete');
});

test('menus look at a bounded number of entries, starting with the entries themselves', () => {
  const files = Array.from({ length: 5000 }, (_, index) => entry(`f${index}`, 'big', 'file'));
  const entries = Object.freeze([entry('big'), ...files, entry('target')].map(Object.freeze));
  const calls = [];
  const rules = denied => target => { calls.push(target.id); return denied[target.id]; };
  const targets = { copy: ['big'], move: ['big'], rename: ['big'], delete: ['big'], download: ['big'], favorite: ['big'], parent: 'target',
    clipboard: { action: 'move', ids: ['big'] } };
  assert.deepEqual(greyedOut(entries, targets, rules({ big: { rename: false }, f0: { delete: false }, target: { move: { allowed: false, appliesTo: ['destination'] } } })), {
    rename: '「big」の名前の変更は許可されていません', paste: '「target」の移動は許可されていません' },
  'the folder and the destination answer first; a refusal far below is left to the operation');
  assert.ok(calls.length < 3 * 2100, `asked ${calls.length} times`);
  assert.equal(greyedOut(entries, targets, rules({ f4999: { delete: false } })).delete, '「f4999.txt」の削除は許可されていません');
  calls.length = 0;
  const selected = files.map(file => file.id);
  assert.deepEqual(greyedOut(entries, { delete: selected, favorite: selected }, rules({ f0: { favorite: false }, f4999: { delete: false } })),
    { favorite: '「f0.txt」のお気に入りの変更は許可されていません' }, 'a selection larger than the bound is examined from its start');
  assert.ok(calls.length < 2100, `asked ${calls.length} times`);
});
