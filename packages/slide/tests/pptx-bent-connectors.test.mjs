import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const output = await build({ stdin: { contents: `export * from "./src/model"; export { importSlidePptx, exportSlidePptx, parseSlideDeck, serializeSlideDeck } from "./src/model-entry";
  export { SlideElementContent } from "./src/ui/slide-artwork"; export { getSlideShapeGeometry } from "./src/render/render-style"; export { openOfficePackage } from "./src/ooxml"; export { createZipArchive } from "./src/core";`,
  resolveDir: new URL('../', import.meta.url).pathname }, bundle: true, platform: 'node', format: 'esm', write: false, jsx: 'automatic', plugins: [{ name: 'shared-react', setup(builder) {
  builder.onResolve({ filter: /^react(?:-dom)?(?:\/.*)?$/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
} }] });
const m = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
const EMU = 9525;
const xfrm = ([x, y, width, height], attributes = '') => `<a:xfrm${attributes}><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${width * EMU}" cy="${height * EMU}"/></a:xfrm>`;
const shape = (id, preset, box, guides = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(box)}<a:prstGeom prst="${preset}"><a:avLst>${guides}</a:avLst></a:prstGeom><a:solidFill><a:srgbClr val="4472C4"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="2F528F"/></a:solidFill></a:ln></p:spPr></p:sp>`;
const connector = (id, preset, box, { adjust = [], from, to, attributes = '' } = {}) => `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="Connector ${id}"/><p:cNvCxnSpPr>${from ? `<a:stCxn id="${from[0]}" idx="${from[1]}"/>` : ''}${to ? `<a:endCxn id="${to[0]}" idx="${to[1]}"/>` : ''}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>` +
  `<p:spPr>${xfrm(box, attributes)}<a:prstGeom prst="${preset}"><a:avLst>${adjust.map((value, index) => `<a:gd name="adj${index + 1}" fmla="val ${value}"/>`).join('')}</a:avLst></a:prstGeom><a:ln w="19050"><a:solidFill><a:srgbClr val="008000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>`;
const blank = await m.exportSlidePptx(m.createSlideDeck({ slides: [{ id: 'page', name: 'Flow', background: '#ffffff', notes: '', elements: [] }] }));
const slideXml = async blob => new TextDecoder().decode(await (await m.openOfficePackage(blob)).read('ppt/slides/slide1.xml'));
async function read(...elements) {
  const archive = await m.openOfficePackage(blank), entries = [];
  for (const path of archive.paths) { const bytes = await archive.read(path);
    entries.push({ path, content: new Blob([path === 'ppt/slides/slide1.xml' ? new TextDecoder().decode(bytes).replace('</p:spTree>', `${elements.join('')}</p:spTree>`) : bytes]) }); }
  const { deck, warnings } = await m.importSlidePptx(await m.createZipArchive(entries));
  return { deck, warnings, elements: deck.slides[0].elements, slideId: deck.slides[0].id };
}
const line = elements => elements.find(element => element.shape === 'line');
const corners = elements => m.getSlideLineRoute(line(elements), elements).points.map(point => [point.x, point.y]);
const near = (actual, expected, tolerance = .01) => {
  assert.equal(actual.length, expected.length, JSON.stringify([actual, expected]));
  actual.forEach((point, index) => point.forEach((value, axis) => assert.ok(Math.abs(value - expected[index][axis]) <= tolerance, JSON.stringify([actual, expected]))));
};
const flow = (options = {}) => [shape(2, 'rect', [100, 50, 100, 60]), shape(3, 'flowChartMagneticDisk', [600, 120, 100, 60]), connector(4, 'bentConnector3', [200, 80, 400, 70], { adjust: [60000], from: [2, 3], to: [3, 2], ...options })];

test('PowerPoint arrows with two corners keep them and stay attached to a database shape', async () => {
  const { elements, warnings } = await read(...flow()), [box, disk, arrow] = elements;
  assert.deepEqual(warnings, []);
  assert.deepEqual([box.shape, disk.shape, arrow.routing, arrow.bends], ['rect', 'flowChartMagneticDisk', 'elbow', { axis: 'horizontal', positions: [{ ratio: .6 }] }]);
  assert.deepEqual([arrow.line.start.binding, arrow.line.end.binding], [{ targetId: box.id, port: 'right' }, { targetId: disk.id, port: 'left' }]);
  near(corners(elements), [[200, 80], [440, 80], [440, 150], [600, 150]]);
  // The drawn artwork follows the same corners, not only the route helper.
  const geometry = m.getSlideShapeGeometry(arrow, elements);
  near(geometry.points.map(([x, y]) => [x + arrow.x, y + arrow.y]), [[200, 80], [440, 80], [440, 150], [600, 150]]);
});

test('cylinders keep their own outline and connections, also with a customised rim', async () => {
  const { elements, warnings } = await read(shape(2, 'can', [50, 40, 90, 120], '<a:gd name="adj" fmla="val 40000"/>'), shape(3, 'flowChartMagneticDisk', [50, 260, 90, 60]), shape(5, 'flowChartMagneticDrum', [300, 40, 120, 60]),
    connector(6, 'straightConnector1', [95, 160, 0, 100], { from: [2, 3], to: [3, 1] }));
  assert.deepEqual(elements.map(element => element.shape), ['can', 'flowChartMagneticDisk', 'flowChartMagneticDrum', 'line']);
  assert.deepEqual([line(elements).line.start.binding.port, line(elements).line.end.binding.port], ['bottom', 'top']);
  assert.equal(warnings.length, 1); assert.match(warnings[0], /調整値/);
  const fills = [...renderToStaticMarkup(createElement(m.SlideElementContent, { element: elements[0] })).matchAll(/<path[^>]* fill="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(fills, ['#4472c4', '#8FAADC', 'none']);
});

test('free connectors keep every corner through flips, quarter turns, export and another import', async () => {
  const [x, y, width, height] = [400, 300, 240, 100];
  for (const [preset, count, adjust, path] of [['bentConnector2', 0, [], [[0, 0], [240, 0], [240, 100]]], ['bentConnector3', 1, [25000], [[0, 0], [60, 0], [60, 100], [240, 100]]],
    ['bentConnector4', 2, [-20000, 60000], [[0, 0], [-48, 0], [-48, 60], [240, 60], [240, 100]]], ['bentConnector5', 3, [115000, 40000, -15000], [[0, 0], [276, 0], [276, 40], [-36, 40], [-36, 100], [240, 100]]]])
    for (const [attributes, turn, flipX, flipY] of [['', 0, 1, 1], [' flipH="1"', 0, -1, 1], [' rot="5400000"', 1, 1, 1], [' rot="16200000" flipH="1"', 3, -1, 1], [' rot="10800000" flipV="1"', 2, 1, -1]]) {
      const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][turn];
      const expected = path.map(([px, py]) => { const dx = (px - width / 2) * flipX, dy = (py - height / 2) * flipY; return [x + width / 2 + dx * cos - dy * sin, y + height / 2 + dx * sin + dy * cos]; });
      const first = await read(connector(4, preset, [x, y, width, height], { adjust, attributes }));
      assert.deepEqual(first.warnings, [], preset + attributes); near(corners(first.elements), expected); assert.equal(line(first.elements).bends.positions.length, count);
      const file = await m.exportSlidePptx(first.deck), xml = await slideXml(file);
      assert.match(xml, new RegExp(`<a:prstGeom prst="${preset}">`)); assert.doesNotMatch(xml, /custGeom/);
      const again = await m.importSlidePptx(file); assert.deepEqual(again.warnings, []); near(corners(again.deck.slides[0].elements), expected);
    }
});

test('tilted connectors and paths through their own shape fall back to an automatic route with a notice', async () => {
  const tilted = await read(connector(4, 'bentConnector3', [400, 300, 240, 100], { adjust: [25000], attributes: ' rot="1800000"' }));
  assert.equal(line(tilted.elements).bends, undefined); assert.ok(tilted.warnings.some(message => message.includes('自動の直交経路')));
  const crossing = await read(...flow({ adjust: [120000] }));
  assert.equal(line(crossing.elements).line.end.binding.port, 'left'); assert.ok(crossing.warnings.some(message => message.includes('自動の直交経路')));
});

test('commands move, set and remove fixed corners; JSON and copies keep them', async () => {
  const { deck, elements, slideId } = await read(...flow()), arrow = line(elements), disk = elements[1];
  const run = (...commands) => m.applySlideCommands(deck, commands).deck.slides[0].elements, update = extra => ({ type: 'line.update', slideId, elementId: arrow.id, ...extra });
  assert.deepEqual(m.parseSlideDeck(m.serializeSlideDeck(deck)), deck);
  near(corners(run({ type: 'element.update', slideId, elementId: disk.id, patch: { x: 800, y: 320 } })), [[200, 80], [560, 80], [560, 350], [800, 350]]);
  const copies = run({ type: 'element.duplicate', slideId, elementIds: elements.map(element => element.id) });
  assert.deepEqual(copies.filter(element => element.shape === 'line').map(element => element.bends), [arrow.bends, arrow.bends]);
  assert.deepEqual(line(run(update({ startArrow: 'oval' }))).bends, arrow.bends);
  for (const command of [update({ bends: null }), { type: 'element.update', slideId, elementId: arrow.id, patch: { bends: null } }]) { const result = line(run(command)); assert.deepEqual([result.routing, result.bends], ['elbow', undefined]); }
  for (const command of [update({ routing: 'straight' }), { type: 'element.update', slideId, elementId: arrow.id, patch: { routing: 'straight' } }]) { const result = line(run(command)); assert.deepEqual([result.routing, result.bends], ['straight', undefined]); }
  const bends = { axis: 'vertical', positions: [{ ratio: .5 }] };
  const added = run({ type: 'line.add', slideId, id: 'added', start: { x: 10, y: 10 }, end: { x: 110, y: 60 }, routing: 'elbow', bends }).at(-1);
  assert.deepEqual(m.getSlideLineRoute(added).points.map(point => [point.x, point.y]), [[10, 10], [10, 35], [110, 35], [110, 60]]);
  for (const command of [update({ bends: { axis: 'horizontal', positions: [{ ratio: 2 }] } }), update({ bends: 'none' }), update({ routing: 'straight', bends }),
    { type: 'line.add', slideId, start: { x: 0, y: 0 }, end: { x: 9, y: 9 }, bends }, { type: 'element.update', slideId, elementId: disk.id, patch: { bends } }])
    assert.throws(() => run(command), undefined, JSON.stringify(command));
});
