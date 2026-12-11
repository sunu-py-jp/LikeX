import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const output = await build({ stdin: { contents: 'export * from "./src/model-entry"; export { documentSchema } from "./src/model/schema"; export { assertDocumentFeatures, resolveDocumentFeatures } from "./src/state/document-features"; export { createZipArchive } from "./src/core"; export { openOfficePackage } from "./src/ooxml";',
  resolveDir: new URL('../', import.meta.url).pathname }, bundle: true, platform: 'node', format: 'esm', write: false });
const m = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
const EMU = 9525, MM = 36000;
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas"';
const xfrm = ([x, y, width, height], attributes = '') => `<a:xfrm${attributes}><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${width * EMU}" cy="${height * EMU}"/></a:xfrm>`;
const shape = (id, preset, box, { guides = '', paint = '<a:solidFill><a:srgbClr val="4472C4"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="2F528F"/></a:solidFill></a:ln>', style = '' } = {}) =>
  `<wps:wsp><wps:cNvPr id="${id}" name="Shape ${id}"/><wps:cNvSpPr/><wps:spPr>${xfrm(box)}<a:prstGeom prst="${preset}"><a:avLst>${guides}</a:avLst></a:prstGeom>${paint}</wps:spPr>${style}<wps:bodyPr/></wps:wsp>`;
const connector = (id, preset, box, { adjust = [], from, to, attributes = '' } = {}) => `<wps:wsp><wps:cNvPr id="${id}" name="Connector ${id}"/><wps:cNvCnPr>${from ? `<a:stCxn id="${from[0]}" idx="${from[1]}"/>` : ''}${to ? `<a:endCxn id="${to[0]}" idx="${to[1]}"/>` : ''}</wps:cNvCnPr>` +
  `<wps:spPr>${xfrm(box, attributes)}<a:prstGeom prst="${preset}"><a:avLst>${adjust.map((value, index) => `<a:gd name="adj${index + 1}" fmla="val ${value}"/>`).join('')}</a:avLst></a:prstGeom><a:ln w="19050"><a:solidFill><a:srgbClr val="008000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>`;
const graphic = (uri, content) => `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/${uri}">${content}</a:graphicData></a:graphic>`;
const inline = (width, height, content) => `<wp:inline><wp:extent cx="${width * EMU}" cy="${height * EMU}"/><wp:docPr id="90" name="Drawing"/>${content}</wp:inline>`;
/** Offsets in mm from the left margin and from the paragraph, in front of the text: what Word writes for a drawn line. */
const anchor = (x, y, width, height, content) => `<wp:anchor simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>${x * MM}</wp:posOffset></wp:positionH>` +
  `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${y * MM}</wp:posOffset></wp:positionV><wp:extent cx="${width * EMU}" cy="${height * EMU}"/><wp:wrapNone/><wp:docPr id="91" name="Drawing"/>${content}</wp:anchor>`;
const group = (width, height, content) => graphic('wordprocessingGroup', `<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width * EMU}" cy="${height * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${width * EMU}" cy="${height * EMU}"/></a:xfrm></wpg:grpSpPr>${content}</wpg:wgp>`);
const canvasOf = content => graphic('wordprocessingCanvas', `<wpc:wpc><wpc:bg/><wpc:whole/>${content}</wpc:wpc>`);
const paragraph = (drawing, text = '') => `<w:p ${NS}><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>${drawing}</w:drawing></mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent></w:r>${text ? `<w:r><w:t>${text}</w:t></w:r>` : ''}</w:p>`;
const cell = content => `<w:tbl ${NS}><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr><w:tc>${content}</w:tc></w:tr></w:tbl>`;
const blank = (await m.exportDocumentDocx(m.createDocument())).blob;
async function read(body) {
  const archive = await m.openOfficePackage(blank), entries = [];
  for (const path of archive.paths) { const bytes = await archive.read(path); entries.push({ path, content: new Blob([path === 'word/document.xml' ? new TextDecoder().decode(bytes).replace('<w:body>', `<w:body>${body}`) : bytes]) }); }
  return m.importDocumentDocx(await m.createZipArchive(entries));
}
const documentXml = async blob => new TextDecoder().decode(await (await m.openOfficePackage(blob)).read('word/document.xml'));
const canvas = document => m.getCanvases(document)[0].node.attrs;
const corners = attrs => m.getDocumentCanvasConnectorRoute(attrs, attrs.connectors[0]).points.map(point => [point.x, point.y]);
const near = (actual, expected, tolerance = .01) => {
  assert.equal(actual.length, expected.length, JSON.stringify([actual, expected]));
  actual.forEach((point, index) => point.forEach((value, axis) => assert.ok(Math.abs(value - expected[index][axis]) <= tolerance, JSON.stringify([actual, expected]))));
};
const flow = (options = {}) => shape(11, 'rect', [50, 30, 100, 60]) + shape(12, 'flowChartMagneticDisk', [450, 100, 100, 60]) + connector(13, 'bentConnector3', [150, 60, 300, 70], { adjust: [60000], from: [11, 3], to: [12, 2], ...options });
const path = [[150, 60], [330, 60], [330, 130], [450, 130]];
const specs = document => { const found = []; const visit = spec => { if (!Array.isArray(spec)) return; if (String(spec[0]).endsWith(' path')) found.push(spec[1].fill); spec.forEach(visit); };
  m.documentSchema.nodeFromJSON(document.content).descendants(node => { if (node.type.spec.toDOM && node.isAtom && !node.isText) visit(node.type.spec.toDOM(node)); }); return found; };

test('Word groups and drawing canvases keep arrows with two corners attached to a database shape', async () => {
  for (const [name, drawing] of [['group', group(600, 200, flow())], ['canvas', canvasOf(flow())]]) {
    const { document, warnings } = await read(paragraph(inline(600, 200, drawing))), attrs = canvas(document);
    assert.deepEqual(warnings, ['キャンバスの接続線は図形の背面に配置しました'], name);
    assert.deepEqual([attrs.width, attrs.height, attrs.position, attrs.shapes.map(item => item.preset)], [600, 200, undefined, ['rect', 'flowChartMagneticDisk']], name);
    const [line] = attrs.connectors;
    assert.deepEqual([line.routing, line.bends, line.start.binding?.port, line.end.binding?.port], ['elbow', { axis: 'horizontal', positions: [{ ratio: .6 }] }, 'right', 'left'], name);
    near(corners(attrs), path);
    const file = (await m.exportDocumentDocx(document)).blob, xml = await documentXml(file);
    assert.match(xml, /<a:prstGeom prst="bentConnector3"><a:avLst><a:gd name="adj1" fmla="val 60000"\/>/);
    const again = await m.importDocumentDocx(file); assert.deepEqual(again.warnings, []); near(corners(canvas(again.document)), path);
  }
});

test('cylinders become editable shapes with a visible rim and theme-shaded outline', async () => {
  const styled = { paint: '', style: '<wps:style><a:lnRef idx="2"><a:srgbClr val="4472C4"><a:shade val="50000"/></a:srgbClr></a:lnRef><a:fillRef idx="1"><a:srgbClr val="4472C4"/></a:fillRef><a:effectRef idx="0"/></wps:style>' };
  const { document, warnings } = await read(paragraph(inline(90, 120, graphic('wordprocessingShape', shape(1, 'can', [0, 0, 90, 120], styled)))) + paragraph(inline(90, 60, graphic('wordprocessingShape', shape(2, 'flowChartMagneticDisk', [0, 0, 90, 60])))));
  const shapes = document.content.content.filter(node => node.type === 'shape').map(node => node.attrs);
  assert.deepEqual(shapes.map(item => [item.preset, item.width, item.height]), [['can', 90, 120], ['flowChartMagneticDisk', 90, 60]]);
  assert.deepEqual([shapes[0].fill, shapes[0].stroke], ['#4472c4', '#2f528f'], 'the outline is the one Office shows for this theme'); assert.deepEqual(warnings, []);
  assert.deepEqual(specs(document), ['#4472c4', '#8FAADC', 'none', '#4472c4', 'none', 'none']);
});

test('a line drawn straight on the page keeps its corners and its place over the text', async () => {
  const { document, warnings } = await read(paragraph(anchor(20, 10, 300, 70, graphic('wordprocessingShape', connector(1, 'bentConnector3', [0, 0, 300, 70], { adjust: [60000] }))), 'text'));
  assert.deepEqual(warnings, []);
  assert.deepEqual(document.content.content.slice(0, 2).map(node => node.type), ['drawing_canvas', 'paragraph']);
  const attrs = canvas(document), [line] = attrs.connectors, margin = line.start.x;
  assert.ok(margin > 0 && margin === line.start.y, 'the canvas leaves room for the arrowhead');
  assert.deepEqual([attrs.shapes, attrs.width, attrs.height, line.endArrow, line.stroke], [[], 300 + margin * 2, 70 + margin * 2, 'triangle', '#008000']);
  near(corners(attrs), [[0, 0], [180, 0], [180, 70], [300, 70]].map(([x, y]) => [x + margin, y + margin]));
  const { horizontal, vertical } = attrs.position, shift = margin * 25.4 / 96;
  assert.deepEqual([horizontal.from, vertical.from], ['margin', 'paragraph']);
  assert.ok(Math.abs(horizontal.offset - (20 - shift)) < .01 && Math.abs(vertical.offset - (10 - shift)) < .01, JSON.stringify(attrs.position));
  // Saved and written back as the same editable drawing at the same place.
  assert.deepEqual(m.parseDocument(m.serializeDocument(document)), document);
  const again = await m.importDocumentDocx((await m.exportDocumentDocx(document)).blob), next = canvas(again.document);
  assert.deepEqual(again.warnings, []); near(corners(next), corners(attrs));
  assert.ok(Math.abs(next.position.horizontal.offset - horizontal.offset) < .01 && Math.abs(next.position.vertical.offset - vertical.offset) < .01);
});

test('free lines in any direction, without width, and in tables are kept', async () => {
  for (const [preset, box, options, expected] of [
    ['straightConnector1', [0, 0, 0, 80], {}, [[0, 0], [0, 80]]], ['straightConnector1', [0, 0, 120, 0], { attributes: ' flipH="1"' }, [[120, 0], [0, 0]]],
    ['bentConnector3', [0, 0, 200, 100], { attributes: ' rot="5400000"', adjust: [25000] }, [[150, -50], [150, 0], [50, 0], [50, 150]]],
    ['bentConnector3', [0, 0, 100, 40], { adjust: [-30000] }, [[0, 0], [-30, 0], [-30, 40], [100, 40]]]]) {
    const { document, warnings } = await read(paragraph(anchor(40, 40, box[2], box[3], graphic('wordprocessingShape', connector(1, preset, box, options))), 'text')), attrs = canvas(document);
    assert.deepEqual(warnings, [], preset);
    // Coordinates stay relative to the canvas, whose place makes up for the part outside of the original frame.
    const [x, y] = [(attrs.position.horizontal.offset - 40) * 96 / 25.4, (attrs.position.vertical.offset - 40) * 96 / 25.4];
    near(corners(attrs).map(([px, py]) => [px + x, py + y]), expected, .05);
    assert.ok(corners(attrs).every(([px, py]) => px > 0 && py > 0 && px < attrs.width && py < attrs.height));
  }
  const line = graphic('wordprocessingShape', connector(1, 'bentConnector3', [0, 0, 300, 70]));
  const nested = await read(cell(paragraph(anchor(20, 10, 300, 70, line), 'text')));
  assert.equal(canvas(nested.document).connectors.length, 1); assert.equal(canvas(nested.document).position, undefined);
  assert.ok(nested.warnings.some(message => message.includes('浮動配置')));
});

test('floating groups keep their place; tilted and crossing lines are reported', async () => {
  const placed = await read(paragraph(anchor(20, 10, 600, 200, group(600, 200, flow())), 'text'));
  assert.deepEqual(canvas(placed.document).position, { horizontal: { from: 'margin', offset: 20 }, vertical: { from: 'paragraph', offset: 10 } });
  assert.ok(!placed.warnings.some(message => message.includes('浮動配置')));
  for (const options of [{ attributes: ' rot="1800000"', from: undefined, to: undefined }, { adjust: [120000] }]) {
    const { warnings } = await read(paragraph(inline(600, 200, group(600, 200, flow(options)))));
    assert.ok(warnings.some(message => message.includes('自動直交ルート')), JSON.stringify(options));
  }
});

test('commands set, follow and remove fixed corners and the place of a canvas', async () => {
  const { document } = await read(paragraph(inline(600, 200, group(600, 200, flow())))), { id, node } = m.getCanvases(document)[0], [line] = node.attrs.connectors, disk = node.attrs.shapes[1];
  const run = (...commands) => m.executeDocumentCommands(document, commands).document, update = patch => ({ type: 'canvas.connector.update', canvasId: id, id: line.id, patch });
  const stored = (...commands) => canvas(run(...commands)).connectors[0];
  near(corners(canvas(run({ type: 'canvas.shape.update', canvasId: id, id: disk.id, patch: { x: 350, y: 20 } }))), [[150, 60], [270, 60], [270, 50], [350, 50]]);
  assert.deepEqual(stored(update({ stroke: '#ff0000' })).bends, line.bends);
  assert.deepEqual([stored(update({ bends: null })).routing, stored(update({ bends: null })).bends], ['elbow', undefined]);
  assert.deepEqual([stored(update({ routing: 'straight' })).routing, stored(update({ routing: 'straight' })).bends], ['straight', undefined]);
  assert.deepEqual(stored(update({ bends: { axis: 'horizontal', positions: [{ ratio: .25 }] } })).bends.positions, [{ ratio: .25 }]);
  for (const patch of [{ bends: { axis: 'diagonal', positions: [] } }, { bends: { axis: 'horizontal', positions: [{ ratio: 3 }] } }, { routing: 'straight', bends: line.bends }]) assert.throws(() => run(update(patch)), undefined, JSON.stringify(patch));
  const position = { horizontal: { from: 'page', offset: 30 }, vertical: { from: 'page', offset: 40 } }, placed = run({ type: 'canvas.update', id, position });
  assert.deepEqual(canvas(placed).position, position); near(corners(canvas(placed)), path);
  assert.equal(canvas(m.executeDocumentCommands(placed, { type: 'canvas.shape.update', canvasId: id, id: disk.id, patch: { y: 110 } }).document).position.vertical.offset, 40);
  assert.equal(m.serializeDocument(m.executeDocumentCommands(placed, { type: 'canvas.update', id, position: null }).document), m.serializeDocument(document));
  assert.throws(() => run({ type: 'canvas.update', id, position: { horizontal: position.horizontal } }));
  for (const command of [update({ bends: null }), { type: 'canvas.update', id, position }]) assert.throws(() => m.assertDocumentFeatures(document, run(command), [command], m.resolveDocumentFeatures({ formatting: false })), /書式/);
});

test('a placed canvas lies over the text without its frame; one in the text keeps it', async () => {
  const { document } = await read(paragraph(inline(600, 200, group(600, 200, flow())))), id = m.getCanvases(document)[0].id;
  const spec = value => { const node = m.documentSchema.nodeFromJSON(value.content).firstChild.type.name === 'drawing_canvas' ? m.documentSchema.nodeFromJSON(value.content).firstChild : m.documentSchema.nodeFromJSON(value.content).child(1); return node.type.spec.toDOM(node); };
  const [, attributes, svg] = spec(document);
  assert.equal(attributes['data-lxd-float-h'], undefined); assert.match(svg[1].style, /background:#fff/); assert.match(attributes.style, /max-width:100%/);
  const [, over, drawing] = spec(m.executeDocumentCommands(document, { type: 'canvas.update', id, position: { horizontal: { from: 'margin', offset: 5 }, vertical: { from: 'paragraph', offset: 6 } } }).document);
  assert.deepEqual([over['data-lxd-float-h'], over['data-lxd-float-v']], ['margin', 'paragraph']); assert.match(over.style, /--lxd-float-x:5mm;--lxd-float-y:6mm/); assert.doesNotMatch(over.style, /max-width/);
  assert.doesNotMatch(drawing[1].style, /background|border/);
});
