import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { act, createElement as h, createRef } from 'react';
import { create } from 'react-test-renderer';
import { renderToStaticMarkup } from 'react-dom/server';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const mockViewSource = `export { Decoration, DecorationSet } from ${JSON.stringify(new URL('../../../node_modules/prosemirror-view/dist/index.js', import.meta.url).pathname)};
export class EditorView {
  static instances = [];
  constructor(place, props) { this.props = props; this.state = props.state; this.updates = 0; this.dom = place; EditorView.instances.push(this); }
  updateState(state) { this.state = state; this.updates++; }
  setProps(props) { this.props = {...this.props,...props}; }
  dispatch(transaction) { this.props.dispatchTransaction(transaction); }
  coordsAtPos(position) { return {top: position * 24, bottom: position * 24 + 20, left: 20, right: 40}; }
  focus() { this.focused = true; }
  destroy() { this.destroyed = true; }
}`;
const output = await build({ stdin: { contents: `export {default as LikeDocument} from './src/document';export * from './src/model';export {EditorView as TestEditorView} from 'prosemirror-view';`, resolveDir: new URL('../', import.meta.url).pathname }, bundle: true, platform: 'node', format: 'esm', write: false, plugins: [
  { name: 'react-and-view', setup(builder) {
    builder.onResolve({ filter: /^(react|react-dom|lucide-react)(\/.*)?$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
    builder.onResolve({ filter: /^prosemirror-view$/ }, () => ({ path: 'pm-test-view', namespace: 'pm-test-view' }));
    builder.onLoad({ filter: /.*/, namespace: 'pm-test-view' }, () => ({ contents: mockViewSource, loader: 'js', resolveDir: new URL('../', import.meta.url).pathname }));
  } },
] });
const { LikeDocument, createDocument, serializeDocument, getDocumentText, getDocumentPage, getBlocks, getImages, getCanvases, getDocumentCanvasConnectorRoute, TestEditorView } = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text + '\n//# sourceURL=likex-document-ui-tests.js').toString('base64')}`);
const change = async callback => act(async () => { await callback(); });
const body = value => createDocument({ content: { type: 'doc', content: [{ type: 'paragraph', content: value ? [{ type: 'text', text: value }] : [] }] } });
const button = (renderer, label) => renderer.root.findByProps({ 'aria-label': label });
const tab = (renderer, name) => renderer.root.findAllByType('button').find(node => node.props.role === 'tab' && node.props.children === name);
const notice = renderer => renderer.root.findAllByType('span').map(node => typeof node.props.children === 'string' ? node.props.children : '').join(' ');
async function mount(t, props, nodes = false) {
  const ref = createRef(), listeners = new Map(), ownerDocument = { activeElement: null, defaultView: { addEventListener(name, fn) { listeners.set(name, fn); }, removeEventListener(name) { listeners.delete(name); }, confirm: () => true } };
  const observers = [];
  if (typeof nodes === 'object') ownerDocument.defaultView.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
  };
  const viewport = {ownerDocument, clientWidth: nodes.width ?? 800, scrollTop: 0, scrollLeft: 0, clientTop: 0, clientLeft: 0, getBoundingClientRect: () => ({top: 0, left: 0, right: 800})};
  const root = { ownerDocument, clientWidth: nodes.width ?? 800, isConnected: true, addEventListener() {}, removeEventListener() {}, querySelector() { return null; } };
  let renderer;
  await change(() => { renderer = create(h(LikeDocument, { ref, ...props }), nodes ? { createNodeMock: element => {
    if (element.props['data-likex-document'] === '') return root;
    if (element.props.className === 'lxd-document-viewport') return viewport;
    if (element.type === 'div' && Object.keys(element.props).every(key => key === 'ref')) return { ownerDocument, closest: () => viewport };
    return null;
  } } : undefined); });
  t.after(() => change(() => renderer.unmount()));
  return { renderer, ref, root, listeners, viewport, observers, resize: async width => change(() => { root.clientWidth = viewport.clientWidth = width; for (const observer of observers.filter(value => !value.disconnected)) observer.callback([]); }), view: TestEditorView.instances.at(-1) };
}

test('read-only page navigation and repeated search results work across saved boundaries inside a paragraph', async t => {
  const errors = []; t.mock.method(console, 'error', (...args) => errors.push(args.map(String).join(' ')));
  const document = createDocument({ content: { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Alpha' }, { type: 'rendered_page_break' }, { type: 'text', text: 'Alpha' },
  ] }] } });
  const events = [], before = serializeDocument(document);
  const { renderer, ref, view } = await mount(t, { initialDocument: document, initialPageNumber: 2, onEvent: event => events.push(event) }, true);
  assert.deepEqual(ref.current.getSelection(), { from: 7, to: 7 });
  assert.equal(view.props.editable(), false);
  await change(() => assert.equal(ref.current.goToPage(1), true));
  await change(() => ref.current.openSearch('Alpha'));
  assert.deepEqual(ref.current.getSelection(), { from: 1, to: 6 });
  await change(() => button(renderer, '次の検索結果').props.onClick());
  assert.deepEqual(ref.current.getSelection(), { from: 7, to: 12 });
  assert.deepEqual(view.props.decorations(view.state).find().map(value => [value.from, value.to]), [[7, 12]]);
  assert.equal(errors.some(value => /same key|unique.*key/.test(value)), false, 'the same block and fragment offset on different pages must have distinct result keys');
  assert.equal(serializeDocument(ref.current.getDocument()), before);
  assert.deepEqual(events, []);
});

test('server rendering includes home ribbon groups, native extension, text and isolated primary color', () => {
  const html = renderToStaticMarkup(h(LikeDocument, { initialDocument: body('Document consumer text'), primaryColor: '#2563eb' }));
  for (const text of ['data-likex-document', 'Document consumer text', 'クリップボード', 'フォント', '段落', '.dcon', '--lxd-primary:#2563eb']) assert.ok(html.includes(text), text);
  assert.match(html, /aria-selected="true"[^>]*>ホーム/);
  assert.ok(!html.includes('class="lxd-save"'), 'without onSave no editable save action');
});

test('onSave omission and readOnly disable ref writes and rendered editing, while export stays available', async t => {
  for (const options of [{}, { onSave() {}, readOnly: true }]) {
    const { renderer, ref, view } = await mount(t, { initialDocument: body('Original'), ...options }, true);
    assert.equal(view.props.editable(), false);
    await change(async () => { assert.equal(await ref.current.execute({ type: 'text.insert', from: 1, text: 'Changed' }), null); });
    assert.equal(getDocumentText(ref.current.getDocument()), 'Original');
    assert.equal(button(renderer, '太字').props.disabled, true);
    assert.equal(await ref.current.save(), false);
    await change(() => tab(renderer, 'ファイル').props.onClick());
    assert.equal(renderer.root.findAllByProps({ 'aria-label': 'DCONを開く' }).length, 0);
    assert.equal(button(renderer, 'Word (.docx)').props.disabled, false);
  }
});

test('feature flags remove editing groups and cannot be bypassed through the component ref', async t => {
  const { renderer, ref } = await mount(t, { initialDocument: body('Original'), onSave() {}, features: { formatting: false, tables: false, images: false, lists: false, pageLayout: false, import: false, export: false, history: false } });
  assert.equal(renderer.root.findAllByProps({ 'aria-label': '太字' }).length, 0);
  for (const command of [{ type: 'paragraph.set', from: 1, to: 2, align: 'right' }, { type: 'table.insert', at: 1, rows: 2, columns: 2 }, { type: 'list.set', from: 1, to: 2, kind: 'bullet' }, { type: 'pageBreak.insert', at: 1 }]) await change(async () => { assert.equal(await ref.current.execute(command), null); });
  assert.equal(getDocumentText(ref.current.getDocument()), 'Original');
  await change(() => tab(renderer, '挿入').props.onClick());
  for (const label of ['表を挿入', '画像を挿入', '改ページ']) assert.equal(renderer.root.findAllByProps({ 'aria-label': label }).length, 0);
  await assert.rejects(ref.current.exportDocx(), /書き出し/);
});

test('actual change requests permission; denial leaves content, undo history and dirty state unchanged', async t => {
  const changes = [], dirty = [], events = []; let requests = 0, allow = false;
  const { renderer, ref } = await mount(t, { initialDocument: body('Original'), onSave() {}, onEditRequest: () => { requests++; return allow; }, onChange: value => changes.push(value), onDirtyChange: value => dirty.push(value), onEvent: event => events.push(event) });
  await change(() => ref.current.select({ from: 1, to: 4 })); assert.equal(requests, 0);
  await change(async () => { assert.equal(await ref.current.execute({ type: 'text.insert', from: 1, text: 'X' }), null); });
  assert.equal(requests, 1); assert.deepEqual(changes, []); assert.deepEqual(dirty, [false]); assert.match(notice(renderer), /他のユーザー/);
  await change(async () => { assert.equal(await ref.current.undo(), false); }); assert.equal(requests, 1);
  allow = true; await change(() => ref.current.execute({ type: 'text.insert', from: 1, text: 'X' }));
  assert.equal(getDocumentText(ref.current.getDocument()), 'XOriginal'); assert.equal(requests, 2); assert.deepEqual(dirty, [false, true]);
  await change(() => ref.current.execute({ type: 'text.insert', from: 2, text: 'Y' })); assert.equal(requests, 2);
  assert.equal(events.filter(event => event.type === 'change').length, 2);
});

test('native file input and ref share import logic, invalid input is atomic and imports remain undoable', async t => {
  const { renderer, ref } = await mount(t, { initialDocument: body('Original'), onSave() {} });
  const input = renderer.root.findByProps({ 'aria-label': 'DCONファイルを選択' });
  assert.ok(input.props.accept.includes('.dcon'));
  const incoming = createDocument({ title: 'Imported', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'New body' }] }] } });
  const target = { files: [new File([serializeDocument(incoming)], 'example.dcon')], value: 'example.dcon' };
  await change(() => input.props.onChange({ target })); assert.equal(target.value, ''); assert.equal(ref.current.getDocument().title, 'Imported');
  const snapshot = ref.current.getDocument();
  await change(() => ref.current.importNative('{"format":"other","version":1}'));
  assert.deepEqual(ref.current.getDocument(), snapshot);
  await change(async () => { assert.equal(await ref.current.undo(), true); }); assert.equal(getDocumentText(ref.current.getDocument()), 'Original');
  await change(async () => { assert.equal(await ref.current.redo(), true); }); assert.equal(getDocumentText(ref.current.getDocument()), 'New body');
});

test('save hooks preserve undo/redo after completion and clear beforeunload when the baseline matches', async t => {
  let allow = false, saves = 0; const events = [];
  const { renderer, ref, listeners } = await mount(t, { initialDocument: body('Original'), onBeforeSave: () => allow, onSave: async document => { saves++; return document; }, onEvent: event => events.push(event) }, true);
  await change(() => ref.current.execute({ type: 'text.insert', from: 1, text: 'X' })); assert.ok(listeners.has('beforeunload'));
  await change(async () => { assert.equal(await ref.current.save(), false); }); assert.equal(saves, 0);
  allow = true; await change(async () => { assert.equal(await ref.current.save(), true); }); assert.equal(saves, 1); assert.equal(listeners.has('beforeunload'), false);
  assert.equal(button(renderer, '元に戻す').props.disabled, false);
  await change(async () => { assert.equal(await ref.current.undo(), true); }); assert.equal(getDocumentText(ref.current.getDocument()), 'Original'); assert.ok(listeners.has('beforeunload'));
  await change(async () => { assert.equal(await ref.current.redo(), true); }); assert.equal(getDocumentText(ref.current.getDocument()), 'XOriginal'); assert.equal(listeners.has('beforeunload'), false);
  assert.deepEqual(events.filter(event => event.type === 'save').map(event => event.phase), ['start', 'cancelled', 'start', 'success']);
});

test('collapsed-caret mark changes update ribbon indicators without dirtying saved data', async t => {
  const { renderer, ref, view } = await mount(t, { initialDocument: body('Original'), onSave() {} }, true);
  const before = ref.current.getDocument();
  await change(() => button(renderer, '太字').props.onClick());
  assert.ok(view.state.storedMarks.some(mark => mark.type.name === 'strong'));
  assert.equal(button(renderer, '太字').props['aria-pressed'], true);
  assert.deepEqual(ref.current.getDocument(), before);
  await change(async () => { assert.equal(await ref.current.undo(), false); });
});

test('native ProseMirror typing uses commands and history while keeping bold stored marks', async t => {
  const { renderer, ref, view } = await mount(t, { initialDocument: body('Original'), onSave() {} }, true);
  await change(() => button(renderer, '太字').props.onClick());
  await change(() => view.dispatch(view.state.tr.insertText('X')));
  assert.equal(getDocumentText(ref.current.getDocument()), 'XOriginal');
  assert.ok(ref.current.getDocument().content.content[0].content[0].marks.some(mark => mark.type === 'strong'));
  await change(async () => { assert.equal(await ref.current.undo(), true); }); assert.equal(getDocumentText(ref.current.getDocument()), 'Original');
  await change(async () => { assert.equal(await ref.current.redo(), true); }); assert.equal(getDocumentText(ref.current.getDocument()), 'XOriginal');
});

test('programmatic selection updates ribbon formatting to the newly selected content', async t => {
  const initialDocument = createDocument({ content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bold', marks: [{ type: 'strong' }] }, { type: 'text', text: 'Plain' }] }] } });
  const { renderer, ref } = await mount(t, { initialDocument, onSave() {} }, true);
  await change(() => ref.current.select({ from: 7, to: 9 }));
  assert.equal(button(renderer, '太字').props['aria-pressed'], false);
  await change(() => ref.current.select({ from: 1, to: 3 }));
  assert.equal(button(renderer, '太字').props['aria-pressed'], true);
});

test('deferred or denied native typing reconciles the view and never writes before permission', async t => {
  let complete;
  const permission = new Promise(resolve => { complete = resolve; });
  const { ref, view } = await mount(t, { initialDocument: body('Original'), onSave() {}, onEditRequest: () => permission }, true);
  const updates = view.updates;
  await change(() => view.dispatch(view.state.tr.insertText('X')));
  assert.equal(getDocumentText(ref.current.getDocument()), 'Original'); assert.equal(view.state.doc.textContent, 'Original'); assert.ok(view.updates > updates);
  assert.equal(view.props.editable(), false);
  await change(() => complete(false));
  assert.equal(getDocumentText(ref.current.getDocument()), 'Original'); assert.equal(view.state.doc.textContent, 'Original'); assert.equal(view.props.editable(), true);
});

test('Ctrl/Cmd+Z from a ribbon select undoes page settings rather than losing the shortcut', async t => {
  const { renderer, ref } = await mount(t, { initialDocument: body('Text'), onSave() {} });
  await change(() => ref.current.execute({ type: 'document.update', page: { margins: { top: 30 } } }));
  const target = { tagName: 'SELECT', type: 'select-one', closest(selector) { return selector.includes('select') ? this : null; } };
  let prevented = false;
  await change(() => renderer.root.findByProps({ 'data-likex-document': '' }).props.onKeyDownCapture({ target, nativeEvent: { isComposing: false }, ctrlKey: true, metaKey: false, shiftKey: false, key: 'z', preventDefault() { prevented = true; }, stopPropagation() {} }));
  assert.equal(prevented, true); assert.equal(ref.current.getDocument().page.margins.top, 20);
});

test('image API defaults keep intrinsic aspect ratio and UI input excludes unsupported media', async t => {
  const { renderer, ref } = await mount(t, { initialDocument: body('Text'), onSave() {} });
  const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAOElEQVR4nO3NQQEAIAwDsVINSMS/BfhuBm4PGgNZ92xN8MiqxCCTWZUYY67qEmPMVV1ijLlKn8cPnj8Bn7y225YAAAAASUVORK5CYII=';
  const imageInput = renderer.root.findByProps({ 'aria-label': '挿入する画像を選択' }); assert.equal(imageInput.props.accept, 'image/png,image/jpeg');
  await change(() => ref.current.execute({ type: 'image.insert', at: 0, src, alt: 'Landscape', width: 320 }));
  const image = getImages(ref.current.getDocument())[0]; assert.equal(image.node.attrs.height, 160); assert.equal(image.node.attrs.alt, 'Landscape');
});

test('table and whole-document selections include resource nodes in the actual editor view', async t => {
  const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5ncAAAAASUVORK5CYII=';
  const initialDocument = createDocument({ content: { type: 'doc', content: [{ type: 'image', attrs: { src } },
    { type: 'table', content: [{ type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell' }] }] }] }] },
    { type: 'page_break' }] } });
  const { ref, view } = await mount(t, { initialDocument, onSave() {} }, true);
  const table = getBlocks(initialDocument).find(block => block.node.type === 'table');
  await change(() => ref.current.select({ from: table.from, to: table.to }));
  assert.equal(view.state.selection.node.type.name, 'table'); assert.equal(view.state.selection.content().content.firstChild.type.name, 'table');
  await change(() => ref.current.select({ from: 0, to: view.state.doc.content.size }));
  assert.equal(view.state.selection.toJSON().type, 'all');
  assert.equal(view.state.selection.content().content.firstChild.type.name, 'image');
  assert.equal(view.state.selection.content().content.lastChild.type.name, 'page_break');
});

test('insert gallery creates editable bent arrows through the component and opens shape formatting', async t => {
  const { renderer, ref } = await mount(t, { initialDocument: body('Shape demo'), onSave() {} });
  await change(() => tab(renderer, '挿入').props.onClick());
  const gallery = renderer.root.findByProps({ 'aria-label': '図形の種類' });
  const bend = gallery.findAllByType('button').find(node => node.props['aria-label'].includes('カギ') && !node.props['aria-label'].includes('上'));
  assert.ok(bend, 'bent arrow is named and visible in insert gallery');
  await change(() => bend.props.onClick({ currentTarget: { closest: () => ({ removeAttribute() {} }) } }));
  const shape = ref.current.getDocument().content.content.find(node => node.type === 'shape'); assert.ok(shape);
  const format = renderer.root.findAllByType('button').find(node => node.props.children === '図形の書式'); assert.ok(format);
  await change(() => format.props.onClick());
  assert.ok(renderer.root.findByProps({ role: 'dialog' }));
  const controls = renderer.root.findAllByType('input');
  for (const name of ['width', 'height', 'rotation', 'fill', 'stroke', 'flipH', 'flipV']) assert.ok(controls.some(node => node.props.name === name), name);
  const form = renderer.root.findByType('form');
  const FormDataOriginal = globalThis.FormData;
  globalThis.FormData = class { get(key) { return ({ text: '承認へ', width: '260', height: '140', rotation: '0', strokeWidth: '2', fill: '#eeeeff', stroke: '#112233', color: '#123456', fontSize: '14' })[key] ?? null; } };
  try { await change(() => form.props.onSubmit({ preventDefault() {}, currentTarget: {} })); }
  finally { globalThis.FormData = FormDataOriginal; }
  const updated = ref.current.getDocument().content.content.find(node => node.type === 'shape'); assert.equal(updated.attrs.text, '承認へ'); assert.equal(updated.attrs.width, 260);
  await change(() => ref.current.undo()); assert.equal(ref.current.getDocument().content.content.find(node => node.type === 'shape').attrs.text, '');
});

test('shape formatting dialog disables unavailable controls and submits only enabled fields', async t => {
  for (const feature of ['text', 'formatting']) {
    const initial = createDocument({ content: { type: 'doc', content: [{ type: 'shape', attrs: { preset: 'bentArrow', text: 'Keep' } }] } });
    const { renderer, ref } = await mount(t, { initialDocument: initial, onSave() {}, features: { [feature]: false } });
    await change(() => ref.current.select({ from: 0, to: 1 }));
    await change(() => renderer.root.findAllByType('button').find(node => node.props.children === '図形の書式').props.onClick());
    assert.equal(renderer.root.findByType('textarea').props.disabled, feature === 'text');
    for (const input of renderer.root.findAllByType('input').filter(node => node.props.name)) assert.equal(input.props.disabled, feature === 'formatting');
    const Original = globalThis.FormData;
    globalThis.FormData = class { get(key) { return ({ text: 'New text', width: '240', height: '140', rotation: '0', strokeWidth: '1.5', fill: '#dbeafe', stroke: '#2563eb', color: '#172554', fontSize: '14' })[key] ?? null; } };
    try { await change(() => renderer.root.findByType('form').props.onSubmit({ preventDefault() {}, currentTarget: {} })); }
    finally { globalThis.FormData = Original; }
    const shape = ref.current.getDocument().content.content[0]; assert.equal(shape.attrs.text, feature === 'text' ? 'Keep' : 'New text');
  }
});


test('canvas GUI adds and connects shapes, follows drag movement and deletes selected elements with undo', async t => {
  const { renderer, ref } = await mount(t, { initialDocument: body('Canvas demo'), onSave() {} });
  await change(() => tab(renderer, '挿入').props.onClick());
  await change(() => button(renderer, '描画キャンバスを挿入').props.onClick());
  await change(() => button(renderer, '描画キャンバスを編集').props.onClick());
  const action = label => renderer.root.findAllByType('button').find(node => node.props.children === label);
  const canvas = () => getCanvases(ref.current.getDocument())[0].node.attrs;
  await change(() => action('図形を追加').props.onClick());
  await change(() => button(renderer, 'キャンバス図形のテキスト').props.onChange({ target: { value: '受注登録' } }));
  await change(() => action('図形を追加').props.onClick()); assert.equal(canvas().shapes.length, 2);
  await change(() => action('直交コネクタを追加').props.onClick()); assert.equal(canvas().connectors.length, 1);
  const secondId = canvas().shapes[1].id;
  assert.equal(canvas().connectors[0].end.binding.targetId, secondId);
  const drawing = () => button(renderer, 'キャンバス内の図形と接続線');
  const shapeGroup = drawing().findAllByType('g').find(node => node.props.transform && node.props['aria-label'] !== '図形 受注登録');
  const svg = { setPointerCapture() {}, createSVGPoint() { return { x: 0, y: 0, matrixTransform() { return { x: this.x / 2, y: this.y / 2 }; } }; }, getScreenCTM() { return { inverse() { return {}; } }; } };
  await change(() => shapeGroup.props.onPointerDown({ currentTarget: { ownerSVGElement: svg, focus() {} }, pointerId: 2, button: 0, clientX: 420, clientY: 60, preventDefault() {} }));
  await change(() => drawing().props.onPointerMove({ currentTarget: svg, pointerId: 2, clientX: 520, clientY: 220 }));
  assert.equal(canvas().shapes[1].x, 210, 'preview does not write until pointer-up');
  await change(() => drawing().props.onPointerUp({ currentTarget: svg, pointerId: 2, clientX: 520, clientY: 220 }));
  assert.equal(canvas().shapes[1].x, 260); assert.equal(canvas().shapes[1].y, 110);
  const route = getDocumentCanvasConnectorRoute(canvas(), canvas().connectors[0]); assert.equal(route.points.at(-1).x, 260); assert.equal(route.points.at(-1).y, 150);
  await change(() => drawing().props.onKeyDown({ key: 'Delete', preventDefault() {}, stopPropagation() {} }));
  assert.equal(canvas().shapes.length, 1); assert.equal(canvas().connectors[0].end.binding, undefined);
  await change(() => ref.current.undo()); assert.equal(canvas().shapes.length, 2); assert.equal(canvas().connectors[0].end.binding.targetId, secondId);
  const line = drawing().findAllByType('g').find(node => node.props['aria-label']?.startsWith('接続線 '));
  await change(() => line.props.onClick());
  await change(() => drawing().props.onKeyDown({ key: 'Backspace', preventDefault() {}, stopPropagation() {} })); assert.equal(canvas().connectors.length, 0);
});

test('the route setting of a connector names fixed corners and replaces them', async t => {
  const bends = { axis: 'horizontal', positions: [{ ratio: .25 }] };
  const { renderer, ref } = await mount(t, { onSave() {}, initialDocument: createDocument({ content: { type: 'doc', content: [{ type: 'drawing_canvas', attrs: { connectors: [{ id: 'line', start: { x: 20, y: 20 }, end: { x: 220, y: 120 }, bends }] } }] } }) });
  const stored = () => getCanvases(ref.current.getDocument())[0].node.attrs.connectors[0];
  await change(() => ref.current.select({ from: 0, to: 1 })); await change(() => button(renderer, '描画キャンバスを編集').props.onClick());
  await change(() => button(renderer, '接続線 line').props.onClick());
  const select = () => button(renderer, '接続線の経路'), options = () => select().findAllByType('option').map(option => option.props.value);
  assert.equal(select().props.value, 'fixed'); assert.deepEqual(options(), ['elbow', 'straight', 'fixed']); assert.deepEqual(stored().bends, bends);
  await change(() => select().props.onChange({ target: { value: 'elbow' } }));
  assert.deepEqual([stored().routing, stored().bends, select().props.value], ['elbow', undefined, 'elbow']); assert.deepEqual(options(), ['elbow', 'straight']);
  await change(() => ref.current.undo()); assert.deepEqual(stored().bends, bends);
  await change(() => select().props.onChange({ target: { value: 'straight' } })); assert.deepEqual([stored().routing, stored().bends], ['straight', undefined]);
});

test('canvas component permissions and feature flags cover GUI and ref changes', async t => {
  const original = createDocument({ content: { type: 'doc', content: [{ type: 'drawing_canvas', attrs: { shapes: [{ id: 'one', preset: 'rect', x: 0, y: 0 }] } }] } });
  for (const props of [{ readOnly: true }, { onEditRequest: () => false }, { features: { formatting: false, text: false } }]) {
    const { renderer, ref } = await mount(t, { initialDocument: original, onSave() {}, ...props });
    const snapshot = serializeDocument(ref.current.getDocument()), id = getCanvases(ref.current.getDocument())[0].id;
    await change(() => ref.current.select({ from: 0, to: 1 }));
    await change(() => button(renderer, '描画キャンバスを編集').props.onClick());
    const drawing = button(renderer, 'キャンバス内の図形と接続線');
    await change(() => drawing.findAllByType('g').find(node => node.props.transform).props.onClick());
    if (props.readOnly || props.features) {
      assert.equal(button(renderer, 'キャンバス図形のテキスト').props.disabled, true);
      assert.equal(button(renderer, 'キャンバス図形 x').props.disabled, true);
    }
    await change(async () => { assert.equal(await ref.current.execute({ type: 'canvas.shape.update', canvasId: id, id: 'one', patch: { x: 80 } }), null); });
    assert.equal(serializeDocument(ref.current.getDocument()), snapshot);
  }
});

test('Ctrl+F1 toggles Document ribbon locally, leaves hidden mode and dialog shortcuts alone', async t => {
  for (const mode of ['expanded', 'tabs', 'autoHide', 'hidden']) {
    const { renderer, ref } = await mount(t, { initialDocument: body('Text'), initialRibbonDisplayMode: mode });
    const root = renderer.root.findByProps({ 'data-likex-document': '' });
    const key = { key: 'F1', ctrlKey: true, nativeEvent: {}, target: { closest() { return null; } }, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
    await change(() => root.props.onKeyDownCapture(key));
    assert.equal(ref.current.getRibbonDisplayMode(), mode === 'hidden' ? 'hidden' : mode === 'expanded' ? 'tabs' : 'expanded');
    assert.equal(!!key.defaultPrevented, mode !== 'hidden');
    const before = ref.current.getRibbonDisplayMode();
    await change(() => root.props.onKeyDownCapture({ ...key, target: { closest: selector => selector === '.lxd-dialog' ? {} : null } }));
    assert.equal(ref.current.getRibbonDisplayMode(), before);
  }
});

test('Document ribbon presentation keeps active insertion dialog, editor instance and text selection', async t => {
  const { renderer, ref, view } = await mount(t, { initialDocument: body('Retain this selection'), onSave() {} }, true);
  await change(() => ref.current.select({ from: 1, to: 7 }));
  const before = ref.current.getDocument();
  await change(() => tab(renderer, '挿入').props.onClick());
  await change(() => button(renderer, '表を挿入').props.onClick());
  const form = renderer.root.findByType('form'), columns = renderer.root.findByProps({ name: 'columns' });
  await change(() => ref.current.setRibbonDisplayMode('hidden'));
  assert.equal(renderer.root.findByType('form'), form); assert.equal(renderer.root.findByProps({ name: 'columns' }), columns);
  assert.equal(view.destroyed, undefined); assert.equal(ref.current.getDocument(), before);
  assert.deepEqual(ref.current.getSelection(), { from: 1, to: 7 });
  await change(() => ref.current.setRibbonDisplayMode('expanded'));
  assert.equal(renderer.root.findByType('form'), form);
});

test('read-only initial and imperative page targets reveal through the editor view without focus or edits', async t => {
  const document = createDocument({ content: { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'First' }] }, { type: 'page_break' },
    { type: 'paragraph', content: [{ type: 'text', text: 'Second' }] },
  ] } });
  const events = [], { ref, view, viewport } = await mount(t, { initialDocument: document, initialPageNumber: 2, onEvent: event => events.push(event) }, true);
  assert.equal(view.state.scrollToSelection, 1); assert.equal(ref.current.getSelection().from, getDocumentPage(document, 2).from);
  assert.equal(view.state.selection.from, getDocumentPage(document, 2).from + 1);
  assert.equal(view.focused, undefined); assert.ok(viewport.scrollTop > 0);
  await change(() => assert.equal(ref.current.goToPage(1), true));
  assert.equal(view.state.scrollToSelection, 2); assert.equal(view.state.selection.from, 1);
  await change(() => assert.equal(ref.current.goToPage(1), true)); assert.equal(view.state.scrollToSelection, 3);
  await change(() => assert.equal(ref.current.goToPage(3), false)); assert.equal(view.state.scrollToSelection, 3);
  assert.equal(ref.current.getDocument(), document); assert.deepEqual(events, []);
});

test('page reveal targets image-only and empty pages without jumping to a later text page', async t => {
  const document = createDocument({ content: { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'First' }] }, { type: 'page_break' },
    { type: 'shape', attrs: { preset: 'rect', text: 'Second page shape' } }, { type: 'page_break' },
    { type: 'page_break' }, { type: 'paragraph', content: [{ type: 'text', text: 'Fourth' }] },
  ] } });
  const { ref, view } = await mount(t, { initialDocument: document, initialPageNumber: 2 }, true);
  assert.equal(view.state.selection.node.type.name, 'shape');
  assert.equal(view.state.selection.from, getDocumentPage(document, 2).from);
  await change(() => assert.equal(ref.current.goToPage(3), true));
  assert.equal(view.state.selection.node.type.name, 'page_break');
  assert.equal(view.state.selection.from, getDocumentPage(document, 3).from);
});


test('search UI opens from the ribbon and hidden-ribbon shortcut without acquiring edit permission', async t => {
  let requests = 0;
  const { renderer, ref, view } = await mount(t, { initialDocument: body('Alpha beta Alpha'), initialRibbonDisplayMode: 'hidden', readOnly: true, onEditRequest() { requests++; return true; } }, true);
  const before = serializeDocument(ref.current.getDocument());
  const event = { target: { closest: () => null }, nativeEvent: {}, ctrlKey: true, key: 'f', preventDefault() { this.prevented = true; }, stopPropagation() {} };
  await change(() => renderer.root.findByProps({ 'data-likex-document': '' }).props.onKeyDownCapture(event));
  assert.equal(event.prevented, true);
  const input = button(renderer, '検索する文字列');
  await change(() => input.props.onChange({ currentTarget: { value: 'Alpha' } }));
  assert.deepEqual(ref.current.getSelection(), { from: 1, to: 6 });
  assert.equal(view.props.decorations(view.state).find().length, 1);
  await change(() => button(renderer, '次の検索結果').props.onClick());
  assert.deepEqual(ref.current.getSelection(), { from: 12, to: 17 });
  await change(() => button(renderer, '次の検索結果').props.onClick());
  assert.deepEqual(ref.current.getSelection(), { from: 1, to: 6 });
  await change(() => button(renderer, '検索を閉じる').props.onClick());
  assert.equal(view.props.decorations(view.state).find().length, 0);
  assert.equal(view.focused, true);
  assert.equal(serializeDocument(ref.current.getDocument()), before); assert.equal(requests, 0);
  await change(() => renderer.root.findAllByType('button').find(node => node.props['aria-label'] === '検索').props.onClick());
  assert.equal(renderer.root.findAllByProps({ 'aria-label': '文書内を検索' }).length, 1);
});


test('initial document search is present in server markup with a hidden ribbon and disabled by its feature', () => {
  const props = { initialDocument: body('Alpha beta'), readOnly: true, initialRibbonDisplayMode: 'hidden', initialSearchOpen: true, initialSearchQuery: 'Alpha' };
  const html = renderToStaticMarkup(h(LikeDocument, props));
  assert.match(html, /class="lxd-search-panel"/);
  assert.match(html, /aria-label="検索する文字列"[^>]*value="Alpha"/);
  assert.match(html, /class="lxd-ribbon" data-display-mode="hidden" hidden=""/);
  const disabled = renderToStaticMarkup(h(LikeDocument, { ...props, features: { search: false } }));
  assert.doesNotMatch(disabled, /class="lxd-search-panel"/);
});

test('heading navigation arrows move the selection and view while retaining list focus, without adding page navigation', async t => {
  const initialDocument = createDocument({ content: { type: 'doc', content: ['First', 'Second', 'Third'].flatMap((value, index) => [
    { type: 'heading', attrs: { id: `heading-${index}`, level: 1 }, content: [{ type: 'text', text: value }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
  ]) } });
  const headings = getBlocks(initialDocument).filter(block => block.node.type === 'heading');
  const ref = createRef(), calls = [], beforeCss = globalThis.CSS;
  globalThis.CSS = { escape: value => value }; t.after(() => { if (beforeCss === undefined) delete globalThis.CSS; else globalThis.CSS = beforeCss; });
  let renderer, focused;
  const buttons = headings.map((block, index) => ({ focus() { focused = index; }, scrollIntoView() { calls.push(`list:${block.id}`); } }));
  const root = { ownerDocument: { defaultView: null }, clientWidth: 800, addEventListener() {}, removeEventListener() {}, querySelector(selector) { return { scrollIntoView() { calls.push(selector); } }; } };
  await change(() => { renderer = create(h(LikeDocument, { ref, initialDocument, readOnly: true }), { createNodeMock(element) {
    if (element.props['data-likex-document'] === '') return root;
    if (element.props['aria-label'] === '見出しナビゲーション') return { querySelectorAll() { return buttons; } };
    return null;
  } }); });
  t.after(() => change(() => renderer.unmount()));
  const navigation = () => renderer.root.findByProps({ 'aria-label': '見出しナビゲーション' });
  const keyboard = (key, options = {}) => {
    const event = { key, defaultPrevented: false, nativeEvent: {}, ...options, target: { closest(selector) {
      if (selector === '[data-document-heading-index]') return focused === undefined ? null : { dataset: { documentHeadingIndex: String(focused) } };
      return options.input ? {} : null;
    } }, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
    navigation().props.onKeyDown(event); return event;
  };
  await change(() => navigation().findByProps({ 'data-document-heading-index': 0 }).props.onClick()); focused = 0;
  await change(() => assert.equal(keyboard('ArrowDown').defaultPrevented, true));
  assert.deepEqual(ref.current.getSelection(), { from: headings[1].contentFrom, to: headings[1].contentFrom });
  assert.equal(focused, 1); assert.equal(calls.at(-1), 'list:heading-1'); assert.ok(calls.includes('[data-document-id="heading-1"]'));
  await change(() => keyboard('ArrowDown')); await change(() => keyboard('ArrowDown'));
  assert.equal(focused, 2); assert.equal(ref.current.getSelection().from, headings[2].contentFrom);
  await change(() => keyboard('ArrowUp')); await change(() => keyboard('ArrowUp')); await change(() => keyboard('ArrowUp'));
  assert.equal(focused, 0); assert.equal(ref.current.getSelection().from, headings[0].contentFrom);
  for (const options of [{ input: true }, { ctrlKey: true }, { altKey: true }, { nativeEvent: { isComposing: true } }, { keyCode: 229 }]) {
    await change(() => assert.equal(keyboard('ArrowDown', options).defaultPrevented, false));
    assert.equal(focused, 0);
  }
  assert.equal(serializeDocument(ref.current.getDocument()), serializeDocument(initialDocument));
  assert.equal(renderer.root.findAllByProps({ 'aria-label': 'ページ一覧' }).length, 0);
});

test('document search shortcut requires exactly Ctrl or Cmd without Shift, Alt, IME or an already handled event', async t => {
  const { renderer, ref } = await mount(t, { initialDocument: body('Alpha'), readOnly: true, initialRibbonDisplayMode: 'hidden' });
  const send = options => {
    const event = { key: 'f', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, nativeEvent: {}, target: { closest: () => null }, ...options,
      preventDefault() { this.prevented = true; }, stopPropagation() {} };
    renderer.root.findByProps({ 'data-likex-document': '' }).props.onKeyDownCapture(event); return event;
  };
  for (const options of [{ ctrlKey: false }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { nativeEvent: { isComposing: true } }, { keyCode: 229 }, { defaultPrevented: true }]) {
    await change(() => assert.notEqual(send(options).prevented, true));
    assert.equal(renderer.root.findAllByProps({ 'aria-label': '文書内を検索' }).length, 0);
  }
  await change(() => assert.equal(send({ ctrlKey: false, metaKey: true }).prevented, true));
  assert.equal(renderer.root.findAllByProps({ 'aria-label': '文書内を検索' }).length, 1);
  await change(() => ref.current.closeSearch());
});

test('external search renders host descriptions, scrolls the actual document and preserves mounted navigation views', async t => {
  const initialDocument = createDocument({ content: { type: 'doc', content: [
    { type: 'heading', attrs: { id: 'heading' }, content: [{ type: 'text', text: 'Contents' }] },
    { type: 'paragraph', attrs: { id: 'body' }, content: [{ type: 'text', text: 'Alpha beta semantic contents' }] },
  ] } });
  const { renderer, ref, viewport, view } = await mount(t, { initialDocument, readOnly: true, initialSearchOpen: true, initialRibbonDisplayMode: 'hidden', externalSearch: { title: '関連資料の説明', results: [
    { id: 'result', title: '事業計画に関連する節', snippet: '<script>not executable</script>', locationLabel: '本文の説明', target: { blockId: 'body', textFrom: 6, textTo: 10 } },
  ] } }, true);
  const panel = renderer.root.findByProps({ 'aria-label': '外部検索結果' });
  assert.equal(panel.props.hidden, false); assert.ok(viewport.scrollTop > 0, 'initial external target scrolls the real viewport');
  assert.notEqual(view.focused, true, 'navigation does not focus the editable body');
  const local = renderer.root.findByProps({ className: 'lxd-search-local' });
  assert.equal(local.props.hidden, true);
  assert.equal(renderer.root.findAllByType('script').length, 0);
  const nav = renderer.root.findByProps({ 'aria-label': '見出しナビゲーション' });
  const tabs = renderer.root.findByProps({ 'aria-label': '左ペインの表示' });
  await change(() => tabs.findAllByType('button').find(button => button.props.children === '見出し').props.onClick());
  assert.equal(panel.props.hidden, true); assert.equal(nav.props.hidden, false);
  await change(() => ref.current.select({ from: 1, to: 1 })); viewport.scrollTop = 0;
  await change(() => tabs.findAllByType('button').find(button => button.props.children === '検索結果').props.onClick());
  assert.equal(panel, renderer.root.findByProps({ 'aria-label': '外部検索結果' }));
  assert.equal(nav, renderer.root.findByProps({ 'aria-label': '見出しナビゲーション' }));
  assert.deepEqual(ref.current.getSelection(), { from: 1, to: 1 }); assert.equal(viewport.scrollTop, 0);
  await change(() => renderer.root.findAllByType('button').find(button => button.props.children === '選択した結果に戻る').props.onClick());
  assert.ok(viewport.scrollTop > 0); assert.equal(view.props.decorations(view.state).find().length, 1);
});


test('mobile layout fits paper without changing model and keeps search usable with hidden ribbon/read-only', async t => {
  const initialDocument = body('Alpha Beta Alpha'), before = serializeDocument(initialDocument), changes = [];
  const props = { initialDocument, initialRibbonDisplayMode: 'hidden', readOnly: true, onChange: value => changes.push(value) };
  const { renderer, ref, resize, viewport, observers } = await mount(t, props, { width: 390 });
  const layout = () => renderer.root.findByProps({ 'data-likex-document': '' }).props['data-layout'];
  const frame = () => renderer.root.findByProps({ className: 'lxd-page-frame' });
  const zoom = () => button(renderer, 'ズーム').props.value;
  assert.equal(layout(), 'mobile');
  assert.equal(renderer.root.findByProps({ className: 'lxd-left-pane' }).props.hidden, true);
  assert.equal(renderer.root.findByProps({ className: 'lxd-ribbon' }).props.hidden, true);
  assert.equal(zoom(), Math.floor((390 - 16) / (initialDocument.page.width * 96 / 25.4) * 100));
  assert.equal(frame().props.style.zoom, zoom() / 100);
  assert.equal(frame().props.style['--lxd-page-width'], `${initialDocument.page.width}mm`);
  await change(() => button(renderer, '文書を検索').props.onClick());
  assert.equal(renderer.root.findByProps({ className: 'lxd-left-pane' }).props.hidden, false);
  const input = button(renderer, '検索する文字列');
  assert.notEqual(input.props.disabled, true);
  assert.notEqual(input.props.readOnly, true);
  await change(() => input.props.onChange({ currentTarget: { value: 'Alpha' } }));
  assert.deepEqual(ref.current.getSelection(), { from: 1, to: 6 });
  await change(() => button(renderer, '次の検索結果').props.onClick());
  assert.deepEqual(ref.current.getSelection(), { from: 12, to: 17 });
  await change(() => button(renderer, '検索を閉じる').props.onClick());
  assert.equal(renderer.root.findByProps({ className: 'lxd-left-pane' }).props.hidden, true);
  await change(() => button(renderer, '拡大').props.onClick());
  const manualZoom = zoom();
  assert.equal(button(renderer, '幅に合わせる').props['aria-pressed'], false);
  await resize(600);
  assert.equal(zoom(), manualZoom, 'resizing does not override manual zoom');
  await change(() => button(renderer, '幅に合わせる').props.onClick());
  assert.equal(zoom(), Math.floor((600 - 16) / (initialDocument.page.width * 96 / 25.4) * 100));
  await resize(720);
  assert.equal(layout(), 'desktop');
  assert.equal(zoom(), 100, 'desktop zoom is independent from mobile zoom');
  assert.equal(renderer.root.findByProps({ className: 'lxd-left-pane' }).props.hidden, false);
  await resize(390);
  assert.equal(layout(), 'mobile');
  assert.equal(renderer.root.findByProps({ className: 'lxd-left-pane' }).props.hidden, true);
  assert.ok(observers.some(value => value.target === viewport));
  assert.equal(serializeDocument(ref.current.getDocument()), before);
  assert.deepEqual(changes, []);
  await change(() => renderer.unmount());
  assert.ok(observers.every(value => value.disconnected));
});

test('forced document layouts update after mount and mobile navigation respects feature flags', async t => {
  const initialDocument = createDocument({ content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Section' }] }, { type: 'paragraph' }] } });
  const props = { initialDocument, layout: 'desktop', initialRibbonDisplayMode: 'hidden', features: { search: false } };
  const { renderer, ref } = await mount(t, props, { width: 390 });
  assert.equal(renderer.root.findByProps({ 'data-likex-document': '' }).props['data-layout'], 'desktop');
  assert.equal(renderer.root.findAllByProps({ 'aria-label': '文書の表示操作' }).length, 0);
  await change(() => renderer.update(h(LikeDocument, { ref, ...props, layout: 'mobile' })));
  assert.equal(renderer.root.findByProps({ 'data-likex-document': '' }).props['data-layout'], 'mobile');
  assert.equal(renderer.root.findAllByProps({ 'aria-label': '文書を検索' }).length, 0);
  await change(() => button(renderer, '見出しを表示').props.onClick());
  assert.equal(button(renderer, '見出しを表示').props['aria-expanded'], true);
  assert.equal(renderer.root.findByProps({ className: 'lxd-left-pane' }).props.hidden, false);
  // Existing selection commands and history remain unchanged by presentation state.
  assert.equal(getDocumentText(ref.current.getDocument()), 'Section\n');
  await change(() => renderer.update(h(LikeDocument, { ref, ...props, layout: 'desktop' })));
  assert.equal(renderer.root.findByProps({ 'data-likex-document': '' }).props['data-layout'], 'desktop');
});
