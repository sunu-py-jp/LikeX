import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { zip, fixture, rel } from './helpers/xlsx-import-fixtures.mjs';

const output = await build({ stdin: { contents: `export * from './model-entry'; export { prepareWorksheetDrawings } from './export/xlsx/drawings';`,
  resolveDir: new URL('../src/', import.meta.url).pathname }, bundle: true, platform: 'node', format: 'esm', write: false });
const m = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
const EMU = 9525;
const anchored = (x, y, width, height, body) => `<xdr:absoluteAnchor><xdr:pos x="${x * EMU}" y="${y * EMU}"/><xdr:ext cx="${Math.round(width * EMU)}" cy="${Math.round(height * EMU)}"/>${body}<xdr:clientData/></xdr:absoluteAnchor>`;
const frame = (x, y, width, height, attributes = '') => `<a:xfrm${attributes}><a:off x="${Math.round(x * EMU)}" y="${Math.round(y * EMU)}"/><a:ext cx="${Math.round(width * EMU)}" cy="${Math.round(height * EMU)}"/></a:xfrm>`;
const shape = (id, preset, [x, y, width, height], { paint = '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="008000"/></a:solidFill></a:ln>', style = '', text = `Node ${id}`, guides = '' } = {}) =>
  anchored(x, y, width, height, `<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="${id}" name="Shape ${id}"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr>${frame(x, y, width, height)}<a:prstGeom prst="${preset}"><a:avLst>${guides}</a:avLst></a:prstGeom>${paint}</xdr:spPr>${style}<xdr:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></xdr:txBody></xdr:sp>`);
const connector = (id, preset, [x, y, width, height], { adjust = [], from, to, attributes = '' } = {}) =>
  anchored(x, y, width, height, `<xdr:cxnSp><xdr:nvCxnSpPr><xdr:cNvPr id="${id}" name="Connector ${id}"/><xdr:cNvCxnSpPr>${from ? `<a:stCxn id="${from[0]}" idx="${from[1]}"/>` : ''}${to ? `<a:endCxn id="${to[0]}" idx="${to[1]}"/>` : ''}</xdr:cNvCxnSpPr></xdr:nvCxnSpPr>` +
    `<xdr:spPr>${frame(x, y, width, height, attributes)}<a:prstGeom prst="${preset}"><a:avLst>${adjust.map((value, index) => `<a:gd name="adj${index + 1}" fmla="val ${value}"/>`).join('')}</a:avLst></a:prstGeom><a:ln w="19050"><a:solidFill><a:srgbClr val="008000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln></xdr:spPr></xdr:cxnSp>`);
const workbookFile = (...drawings) => zip(fixture({ sheets: [{ name: 'Flow', xml: '<sheetData/><drawing r:id="drawing"/>' }], parts: {
  'xl/worksheets/_rels/sheet1.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="drawing" Type="${rel}drawing" Target="../drawings/drawing1.xml"/></Relationships>`,
  'xl/drawings/drawing1.xml': `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${drawings.join('')}</xdr:wsDr>` } }));
const read = async (...drawings) => { const { workbook, warnings } = await m.importSpreadsheetXlsx(workbookFile(...drawings)); return { workbook, sheet: workbook.sheets[0], messages: warnings.map(warning => warning.message) }; };
const line = sheet => sheet.drawings.find(drawing => drawing.line);
const corners = (sheet, id = line(sheet).id) => m.getSpreadsheetLineRoute(sheet, id).points.map(point => [point.x, point.y]);
const near = (actual, expected, tolerance = .01) => {
  assert.equal(actual.length, expected.length, JSON.stringify([actual, expected]));
  actual.forEach((point, index) => point.forEach((value, axis) => assert.ok(Math.abs(value - expected[index][axis]) <= tolerance, JSON.stringify([actual, expected]))));
};
const apply = (workbook, ...commands) => { const result = m.applySpreadsheetCommands(workbook, commands); assert.equal(result.ok, true, result.message); return result.workbook; };
const drawingXml = async sheet => (await m.prepareWorksheetDrawings(sheet, undefined, { sheetIndex: 1 })).parts.find(part => part.path === 'xl/drawings/drawing1.xml').content.text();
/** A process box with an arrow that turns down halfway and then enters a database from the left. */
const flow = (options = {}) => [shape(2, 'rect', [100, 50, 100, 60]), shape(3, 'flowChartMagneticDisk', [600, 120, 100, 60]),
  connector(4, 'bentConnector3', [200, 80, 400, 70], { adjust: [60000], from: [2, 3], to: [3, 2], ...options })];

test('an arrow with two corners keeps them and stays attached to an imported database shape', async () => {
  const { sheet, messages } = await read(...flow());
  const [box, disk, arrow] = sheet.drawings;
  assert.deepEqual(messages, []);
  assert.deepEqual([box.shape, disk.shape, disk.text, arrow.shape, arrow.routing, arrow.endArrow], ['rectangle', 'flowChartMagneticDisk', 'Node 3', 'line', 'elbow', 'triangle']);
  assert.deepEqual([arrow.line.start.binding, arrow.line.end.binding], [{ targetId: box.id, port: 'right' }, { targetId: disk.id, port: 'left' }]);
  assert.deepEqual(arrow.bends, { axis: 'horizontal', positions: [{ ratio: .6 }] });
  near(corners(sheet), [[200, 80], [440, 80], [440, 150], [600, 150]], 1);
});

test('can, magnetic disk and magnetic drum import with text and connections, also at a customised rim', async () => {
  const guides = '<a:gd name="adj" fmla="val 40000"/>';
  const { sheet, messages } = await read(shape(2, 'can', [50, 40, 90, 120]), shape(3, 'flowChartMagneticDisk', [250, 40, 120, 60]), shape(5, 'flowChartMagneticDrum', [450, 40, 120, 60]),
    shape(6, 'can', [50, 250, 90, 120], { guides }), connector(7, 'straightConnector1', [95, 160, 0, 90], { from: [2, 3], to: [6, 1] }));
  assert.deepEqual(sheet.drawings.map(drawing => drawing.shape), ['can', 'flowChartMagneticDisk', 'flowChartMagneticDrum', 'can', 'line']);
  assert.deepEqual(sheet.drawings.slice(0, 4).map(drawing => drawing.text), ['Node 2', 'Node 3', 'Node 5', 'Node 6']);
  // The rim height of one cylinder is simplified; neither that nor the cylinder itself costs the connection.
  assert.deepEqual(messages, ['図形の細かな変形を標準の形状へ近似しました']);
  assert.deepEqual([line(sheet).line.start.binding.port, line(sheet).line.end.binding.port], ['bottom', 'top']);
});

/** Corners of the DrawingML presets inside their frame, before flips and rotation. */
function officePath(preset, [a = 50000, b = 50000, c = 50000], width, height) {
  const x1 = width * a / 1e5, y2 = height * b / 1e5, x3 = width * c / 1e5;
  return { bentConnector2: [[0, 0], [width, 0], [width, height]], bentConnector3: [[0, 0], [x1, 0], [x1, height], [width, height]],
    bentConnector4: [[0, 0], [x1, 0], [x1, y2], [width, y2], [width, height]], bentConnector5: [[0, 0], [x1, 0], [x1, y2], [x3, y2], [x3, height], [width, height]] }[preset];
}
test('free bent connectors keep every corner through flips, quarter turns, export and another import', async () => {
  const x = 400, y = 300, width = 240, height = 100;
  for (const [preset, ...adjust] of [['bentConnector2'], ['bentConnector3'], ['bentConnector3', 25000], ['bentConnector3', 130000], ['bentConnector4', -20000, 60000], ['bentConnector5', 115000, 40000, -15000]])
    for (const [attributes, turn, flipX, flipY] of [['', 0, 1, 1], [' flipH="1"', 0, -1, 1], [' rot="5400000"', 1, 1, 1], [' rot="16200000" flipH="1"', 3, -1, 1], [' rot="10800000" flipV="1"', 2, 1, -1]]) {
      const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][turn];
      const expected = officePath(preset, adjust, width, height).map(([px, py]) => { const dx = (px - width / 2) * flipX, dy = (py - height / 2) * flipY; return [x + width / 2 + dx * cos - dy * sin, y + height / 2 + dx * sin + dy * cos]; });
      const first = await read(connector(4, preset, [x, y, width, height], { adjust, attributes }));
      assert.deepEqual(first.messages, [], preset + attributes); near(corners(first.sheet), expected);
      const xml = await drawingXml(first.sheet);
      assert.match(xml, new RegExp(`<a:prstGeom prst="${preset}">`)); assert.doesNotMatch(xml, /custGeom/);
      const again = await m.importSpreadsheetXlsx(await m.exportSpreadsheetXlsx(first.workbook));
      assert.deepEqual(again.warnings, []); near(corners(again.workbook.sheets[0]), expected);
    }
});

test('the cell anchor of a turned connector holds the box that Excel shows, not the unturned frame', async () => {
  const { sheet } = await read(connector(4, 'bentConnector3', [400, 300, 240, 100], { adjust: [25000], attributes: ' rot="5400000"' }));
  const xml = await drawingXml(sheet);
  assert.match(xml, /<a:xfrm rot="5400000"><a:off x="3810000" y="2857500"\/><a:ext cx="2286000" cy="952500"\/>/);
  assert.match(xml, /<\/xdr:from><xdr:ext cx="952500" cy="2286000"\/>/);
});

test('connectors tilted by other angles still warn and fall back to an automatic route', async () => {
  const { sheet, messages } = await read(connector(4, 'bentConnector3', [400, 300, 240, 100], { adjust: [25000], attributes: ' rot="1800000"' }));
  assert.equal(line(sheet).routing, 'elbow'); assert.equal(line(sheet).bends, undefined);
  assert.ok(messages.some(message => message.includes('自動経路')));
});

test('a connector drawn through its own shape keeps the connection and reports the automatic route', async () => {
  // The stored path enters the target from the right although it is attached to the left side.
  const { sheet, messages } = await read(...flow({ adjust: [120000] }));
  assert.equal(line(sheet).line.end.binding.port, 'left');
  assert.equal(Object.hasOwn(m.getSpreadsheetLineRoute(sheet, line(sheet).id), 'bends'), false);
  assert.ok(messages.some(message => message.includes('自動経路')), JSON.stringify(messages));
});

test('corners follow a moved target and survive JSON, copy, undo and unrelated edits', async () => {
  const { workbook, sheet } = await read(...flow()), arrow = line(sheet), disk = sheet.drawings[1];
  assert.deepEqual(m.parseWorkbook(m.serializeWorkbook(workbook)), workbook);
  const moved = apply(workbook, { type: 'shapes.update', sheetId: sheet.id, drawingId: disk.id, patch: { anchor: { ...disk.anchor, row: disk.anchor.row + 5 } } });
  const before = corners(sheet), after = corners(moved.sheets[0]);
  assert.equal(after.length, 4); assert.ok(Math.abs(after[1][0] - before[1][0]) < .01); assert.ok(after[2][1] > before[2][1] + 50);
  const payload = m.copySpreadsheetDrawing(workbook, sheet.id, arrow.id);
  const pasted = apply(workbook, { type: 'drawings.paste', sheetId: sheet.id, payload, anchor: { row: 20, column: 1 } }).sheets[0].drawings.at(-1);
  assert.deepEqual(pasted.bends, arrow.bends);
  const restyled = apply(workbook, { type: 'lines.update', sheetId: sheet.id, drawingId: arrow.id, startArrow: 'oval' });
  assert.deepEqual(line(restyled.sheets[0]).bends, arrow.bends);
  const session = m.createSpreadsheetSession(workbook);
  assert.equal(session.execute({ type: 'lines.update', sheetId: sheet.id, drawingId: arrow.id, bends: null }).ok, true);
  assert.equal(line(session.getWorkbook().sheets[0]).bends, undefined); assert.equal(line(session.getWorkbook().sheets[0]).routing, 'elbow');
  session.undo(); assert.deepEqual(session.getWorkbook(), workbook);
});

test('commands set, replace and remove fixed corners and reject invalid ones without partial changes', async () => {
  const { workbook, sheet } = await read(...flow()), arrow = line(sheet), update = extra => ({ type: 'lines.update', sheetId: sheet.id, drawingId: arrow.id, ...extra });
  const bends = { axis: 'horizontal', positions: [{ ratio: 0, offset: 30 }] };
  const changed = apply(workbook, update({ bends })); assert.deepEqual(line(changed.sheets[0]).bends, bends); assert.ok(Math.abs(corners(changed.sheets[0])[1][0] - corners(changed.sheets[0])[0][0] - 30) < .01);
  assert.equal(line(apply(workbook, update({ routing: 'straight' })).sheets[0]).bends, undefined);
  assert.equal(line(apply(workbook, { type: 'shapes.update', sheetId: sheet.id, drawingId: arrow.id, patch: { bends: null } }).sheets[0]).bends, undefined);
  assert.deepEqual(line(apply(workbook, update({ routing: 'straight' }), update({ routing: 'elbow', bends })).sheets[0]).bends, bends);
  const inserted = apply(workbook, { type: 'lines.insert', sheetId: sheet.id, start: { x: 10, y: 10 }, end: { x: 110, y: 60 }, routing: 'elbow', bends: { axis: 'vertical', positions: [{ ratio: .5 }] } }).sheets[0];
  assert.deepEqual(corners(inserted, inserted.drawings.at(-1).id), [[10, 10], [10, 35], [110, 35], [110, 60]]);
  for (const command of [update({ bends: { axis: 'horizontal', positions: [{ ratio: 2 }] } }), update({ bends: 'none' }), update({ routing: 'straight', bends }),
    { type: 'lines.insert', sheetId: sheet.id, start: { x: 0, y: 0 }, end: { x: 9, y: 9 }, bends },
    { type: 'shapes.update', sheetId: sheet.id, drawingId: sheet.drawings[0].id, patch: { bends } }]) {
    const result = m.applySpreadsheetCommands(workbook, [update({ startArrow: 'oval' }), command]);
    assert.equal(result.ok, false, JSON.stringify(command)); assert.equal(line(workbook.sheets[0]).startArrow, 'none');
  }
  assert.throws(() => m.normalizeWorkbook({ ...workbook, sheets: [{ ...sheet, drawings: sheet.drawings.map(drawing => drawing === arrow ? { ...drawing, bends: { axis: 'x' } } : drawing) }] }));
});

test('theme colours keep their lighter and darker variants, so the rim of a default cylinder stays visible', async () => {
  const style = '<xdr:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef></xdr:style>';
  const tinted = '<a:solidFill><a:srgbClr val="4472C4"><a:lumMod val="20000"/><a:lumOff val="80000"/></a:srgbClr></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="4472C4"><a:shade val="50000"/><a:alpha val="50000"/></a:srgbClr></a:solidFill></a:ln>';
  const { sheet, messages } = await read(shape(2, 'flowChartMagneticDisk', [50, 40, 120, 60], { paint: '', style }), shape(3, 'rect', [250, 40, 120, 60], { paint: tinted }));
  const [disk, box] = sheet.drawings;
  assert.notEqual(disk.stroke, disk.fill); assert.match(disk.stroke, /^#[0-9A-F]{6}$/);
  assert.deepEqual([box.fill, box.stroke], ['#DAE3F3', '#2F528F80']);
  assert.deepEqual(messages, []);
  const unusual = await read(shape(2, 'rect', [50, 40, 120, 60], { paint: '<a:solidFill><a:srgbClr val="4472C4"><a:hueMod val="50000"/></a:srgbClr></a:solidFill>' }));
  assert.ok(unusual.messages.some(message => message.includes('色変換')));
});
