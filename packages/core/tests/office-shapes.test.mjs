import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const output = await build({ stdin: { contents: 'export * from "./src/index";', resolveDir: new URL('../', import.meta.url).pathname },
  bundle: true, platform: 'node', format: 'esm', write: false });
const { OFFICE_SHAPE_PRESETS, isOfficeShapePreset, getOfficeShapeGeometry, getOfficeShapeOutline,
  getConnectorPortPoints, getOfficeShapePathFill, getOfficePresetConnectorPort, createOfficeConnectorGeometry, readOfficeConnectorShapeTag, officeXml } =
  await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
const { parseXml, child, children } = officeXml;
const parse = value => parseXml(new TextEncoder().encode(value));

test('Office catalog validates every preset and renders finite geometry for portrait, landscape and collapsed boxes', () => {
  assert.equal(OFFICE_SHAPE_PRESETS.length, 42);
  assert.equal(new Set(OFFICE_SHAPE_PRESETS.map(item => item.preset)).size, 42);
  for (const { preset, label, category } of OFFICE_SHAPE_PRESETS) {
    assert.equal(isOfficeShapePreset(preset), true);
    assert.ok(label);
    assert.ok(['basic', 'arrows', 'flowchart'].includes(category));
    for (const [width, height] of [[200, 100], [100, 200], [12, 1], [1, 12], [0, 0], [0, 100], [100, 0]]) {
      const geometry = getOfficeShapeGeometry(preset, width, height), outline = getOfficeShapeOutline(preset, width, height);
      assert.ok(geometry.paths.every(path => path.d.startsWith('M')));
      assert.doesNotMatch(JSON.stringify([geometry, outline]), /NaN|Infinity/);
      assert.equal(getConnectorPortPoints({ x: 0, y: 0, width, height }, outline).length, 8);
      assert.doesNotThrow(() => createOfficeConnectorGeometry(preset, outline));
    }
  }
  for (const value of ['__proto__', 'constructor', 'line', 'bentArrow<script>', null, 1, {}]) {
    assert.equal(isOfficeShapePreset(value), false);
    assert.throws(() => getOfficeShapeGeometry(value, 100, 100), TypeError);
  }
  for (const value of [-1, NaN, Infinity, 1e100]) assert.throws(() => getOfficeShapeGeometry('rect', value, 100), RangeError);
});

test('bent arrow default coordinates and curves match DrawingML on non-square boxes', () => {
  const geometry = getOfficeShapeGeometry('bentArrow', 200, 100);
  assert.match(geometry.paths[0].d, /^M0 100 L0 56\.25 C/);
  assert.match(geometry.paths[0].d, /L175 0 L200 25 L175 50 L175 37\.5/);
  assert.match(geometry.paths[0].d, /L25 100 Z$/);
  assert.equal(geometry.paths[0].d.split('C').length - 1, 2);
  // The U-shaped interior does not contain the box centre. Eight valid boundary
  // ports must still be available, including after rotation and reflection.
  const outline = getOfficeShapeOutline('uturnArrow', 100, 100);
  const ports = getConnectorPortPoints({ x: 10, y: 20, width: 100, height: 100, rotation: 90, flipX: true }, outline);
  assert.ok(ports.every(({ point }) => Number.isFinite(point.x) && Number.isFinite(point.y)));
  assert.ok(new Set(ports.map(({ point }) => `${point.x},${point.y}`)).size >= 6);
});

test('multi-path flowcharts retain open strokes and native text rectangles in SVG and connected Office geometry', () => {
  const shape = getOfficeShapeGeometry('flowChartPredefinedProcess', 240, 120);
  assert.ok(shape.paths.some(path => path.fill === false));
  assert.ok(shape.textRect.left > 0);
  const outline = getOfficeShapeOutline('flowChartMultidocument', 240, 120);
  const geometry = parse(createOfficeConnectorGeometry('flowChartMultidocument', outline));
  assert.equal(readOfficeConnectorShapeTag(geometry), 'flowChartMultidocument');
  assert.equal(children(child(geometry, 'pathLst'), 'path').length, outline.paths.length);
  assert.equal(children(child(geometry, 'cxnLst'), 'cxn').length, 8);
  assert.equal(child(geometry, 'rect').attributes.t, 'lxText1');
  const guides = children(child(geometry, 'gdLst'), 'gd');
  assert.ok(guides.some(guide => guide.attributes.name === 'lxText1' && guide.attributes.fmla !== '*/ h 0 100000'));
  const paths = children(child(geometry, 'pathLst'), 'path');
  assert.ok(paths.some(path => path.attributes.fill === 'none'));
  assert.ok(paths.some(path => children(path, 'cubicBezTo').length > 0));
});

test('connector custom paths reject malformed coordinates, commands and ports before XML output', () => {
  const outline = getOfficeShapeOutline('bentArrow', 200, 100);
  for (const invalid of [
    { ...outline, ports: [] },
    { ...outline, ports: outline.ports.map(() => ({ x: Infinity, y: 0 })) },
    { ...outline, textRect: { left: 0, top: 0, width: NaN, height: 1 } },
    { ...outline, paths: [{ commands: [{ type: 'move', x: 0, y: 0 }, { type: 'cubic', x: 1, y: 1, x1: '0"/>', y1: 0, x2: 1, y2: 1 }] }] },
    { ...outline, paths: [{ commands: [{ type: 'move', x: 0, y: 0 }, { type: 'execute', value: '<xml/>' }] }] },
  ]) assert.throws(() => createOfficeConnectorGeometry('bentArrow', invalid), TypeError);
  assert.throws(() => createOfficeConnectorGeometry('bentArrow', { ...outline,
    paths: [{ commands: [{ type: 'move', x: 0, y: 0 }, { type: 'line', x: 1e308, y: 0 }] }] }), RangeError);
});

test('cylinders draw the body, the visible rim and the text area of their DrawingML presets', () => {
  const can = getOfficeShapeGeometry('can', 120, 80), disk = getOfficeShapeGeometry('flowChartMagneticDisk', 120, 60), drum = getOfficeShapeGeometry('flowChartMagneticDrum', 120, 60);
  // The rim of a can takes a quarter of the shorter side; half of it lies above the body.
  assert.match(can.paths[0].d, /^M0 10 C0 15\.52\d* 26\.86\d* 20 60 20 C93\.13\d* 20 120 15\.52\d* 120 10 L120 70 C/);
  assert.deepEqual(can.textRect, { left: 0, top: 20, width: 120, height: 50 });
  assert.deepEqual(disk.textRect, { left: 0, top: 20, width: 120, height: 30 });
  assert.deepEqual(drum.textRect, { left: 20, top: 0, width: 60, height: 60 });
  assert.match(disk.paths[0].d, /^M0 10 C0 4\.47\d* 26\.86\d* 0 60 0 C93\.13\d* 0 120 4\.47\d* 120 10 L120 50 C120 55\.52\d* 93\.13\d* 60 60 60 C26\.86\d* 60 0 55\.52\d* 0 50 Z$/);
  assert.match(disk.paths[1].d, /^M120 10 C120 15\.52\d* 93\.13\d* 20 60 20 C/);
  assert.match(drum.paths[1].d, /^M100 60 C/);
  for (const shape of [can, disk, drum]) {
    assert.equal(shape.paths[0].stroke, false); assert.equal(shape.paths.at(-1).fill, false);
    assert.ok(shape.paths.filter(path => path.stroke !== false).length >= 1);
  }
  // Only the rim of a can is drawn in a lighter tone of its fill.
  assert.deepEqual(can.paths.map(path => path.fillTone), [undefined, 'lighten', undefined]);
  assert.ok([...disk.paths, ...drum.paths].every(path => !Object.hasOwn(path, 'fillTone')));
});

test('connected cylinders keep their rim in Office geometry and use the outer Office connection sites', () => {
  const outline = getOfficeShapeOutline('can', 120, 80), geometry = parse(createOfficeConnectorGeometry('can', outline));
  assert.deepEqual(children(child(geometry, 'pathLst'), 'path').map(path => [path.attributes.fill, path.attributes.stroke]), [[undefined, '0'], ['lighten', '0'], ['none', undefined]]);
  for (const preset of ['can', 'flowChartMagneticDisk', 'flowChartMagneticDrum']) {
    const ports = Object.fromEntries(getConnectorPortPoints({ x: 0, y: 0, width: 120, height: 60 }, getOfficeShapeOutline(preset, 120, 60)).map(item => [item.port, [item.point.x, item.point.y]]));
    for (const [port, [x, y]] of Object.entries({ top: [60, 0], right: [120, 30], bottom: [60, 60], left: [0, 30] }))
      assert.ok(Math.hypot(ports[port][0] - x, ports[port][1] - y) < 1e-6, `${preset} ${port}`);
  }
  for (const preset of ['can', 'flowChartMagneticDisk'])
    assert.deepEqual([0, 1, 2, 3, 4, 5].map(index => getOfficePresetConnectorPort(preset, index)), [undefined, 'top', 'left', 'bottom', 'right', undefined]);
  assert.deepEqual([0, 1, 2, 3, 4].map(index => getOfficePresetConnectorPort('flowChartMagneticDrum', index)), ['top', 'left', 'bottom', undefined, 'right']);
});

test('a lighter face follows the fill of its shape, including none and transparent fills', () => {
  assert.equal(getOfficeShapePathFill({}, '#4472C4'), '#4472C4');
  assert.equal(getOfficeShapePathFill({ fill: false, fillTone: 'lighten' }, '#4472C4'), 'none');
  assert.equal(getOfficeShapePathFill({ fillTone: 'lighten' }, '#4472C4'), '#8FAADC');
  assert.equal(getOfficeShapePathFill({ fillTone: 'lighten' }, '#4472C480'), '#8FAADC80');
  assert.equal(getOfficeShapePathFill({ fillTone: 'lighten' }, '#000'), '#666666');
  // Colours that cannot be mixed here stay as they are; the outline still separates the rim.
  for (const fill of ['transparent', 'none', 'red', 'currentColor']) assert.equal(getOfficeShapePathFill({ fillTone: 'lighten' }, fill), fill);
});
