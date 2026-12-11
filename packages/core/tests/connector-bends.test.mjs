import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const output = await build({ stdin: { contents: 'export * from "./src/index";', resolveDir: new URL('../', import.meta.url).pathname },
  bundle: true, platform: 'node', format: 'esm', write: false });
const { getConnectorRoute, getConnectorPortPoint, connectorLocalToWorld, normalizeConnectorBends,
  readOfficeBentConnector, createOfficeBentConnector, officeXml } =
  await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
const parse = value => officeXml.parseXml(new TextEncoder().encode(value));
const route = (start, end, bends, extra) => getConnectorRoute(start, end, { routing: 'elbow', bends, ...extra });
const corners = result => result.points.map(point => [point.x, point.y]);
const horizontal = (...positions) => ({ axis: 'horizontal', positions });
const vertical = (...positions) => ({ axis: 'vertical', positions });
const near = (actual, expected, tolerance = 1e-3) => {
  assert.equal(actual.length, expected.length, JSON.stringify([actual, expected]));
  actual.forEach((point, index) => point.forEach((value, axis) => assert.ok(Math.abs(value - expected[index][axis]) <= tolerance, JSON.stringify([actual, expected]))));
};

test('fixed bends place each corner between the ends, in both starting directions', () => {
  const start = { x: 100, y: 50 }, end = { x: 500, y: 250 };
  assert.deepEqual(corners(route(start, end, horizontal())), [[100, 50], [500, 50], [500, 250]]);
  assert.deepEqual(corners(route(start, end, vertical())), [[100, 50], [100, 250], [500, 250]]);
  assert.deepEqual(corners(route(start, end, horizontal({ ratio: .25 }))), [[100, 50], [200, 50], [200, 250], [500, 250]]);
  assert.deepEqual(corners(route(start, end, vertical({ ratio: .25 }))), [[100, 50], [100, 100], [500, 100], [500, 250]]);
  assert.deepEqual(corners(route(start, end, horizontal({ ratio: .25 }, { ratio: 1, offset: 40 }))), [[100, 50], [200, 50], [200, 290], [500, 290], [500, 250]]);
  assert.deepEqual(corners(route(start, end, horizontal({ ratio: 0, offset: -30 }, { ratio: .5 }, { ratio: 1, offset: 30 }))),
    [[100, 50], [70, 50], [70, 150], [530, 150], [530, 250], [500, 250]]);
});

test('a route reports the bends it follows, and its bounds contain corners outside both ends', () => {
  const bends = horizontal({ ratio: 1, offset: 40 }), result = route({ x: 100, y: 50 }, { x: 100, y: 250 }, bends);
  assert.deepEqual(corners(result), [[100, 50], [140, 50], [140, 250], [100, 250]]);
  assert.deepEqual(result.bounds, { x: 100, y: 50, width: 40, height: 200 });
  assert.deepEqual(result.bends, bends);
  assert.equal(Object.hasOwn(route({ x: 0, y: 0 }, { x: 9, y: 9 }, undefined), 'bends'), false);
  assert.equal(Object.hasOwn(getConnectorRoute({ x: 0, y: 0 }, { x: 9, y: 9 }, { bends }), 'bends'), false, 'a straight line has no bends');
  assert.deepEqual(corners(route({ x: 5, y: 5 }, { x: 5, y: 5 }, horizontal({ ratio: .5 }))), [[5, 5]]);
});

const target = (id, x, y, extra = {}) => ({ id, box: { x, y, width: 100, height: 60, ...extra } });
const bound = (shape, port) => ({ ...getConnectorPortPoint(shape.box, port), binding: { targetId: shape.id, port } });
const between = (a, ap, b, bp, bends) => route(bound(a, ap), bound(b, bp), bends, { startTarget: a, endTarget: b });

test('bends follow a moved shape while the line still leaves and enters the shapes from outside', () => {
  const a = target('a', 0, 0), bends = horizontal({ ratio: .25 });
  assert.deepEqual(corners(between(a, 'right', target('b', 500, 200), 'left', bends)), [[100, 30], [200, 30], [200, 230], [500, 230]]);
  assert.deepEqual(corners(between(a, 'right', target('b', 900, 100), 'left', bends)), [[100, 30], [300, 30], [300, 130], [900, 130]]);
});

test('bends that would run through a connected shape give way to the automatic route, and return with the shape', () => {
  const a = target('a', 600, 0), b = target('b', 100, 200), bends = horizontal({ ratio: .25 });
  const automatic = route(bound(a, 'right'), bound(b, 'left'), undefined, { startTarget: a, endTarget: b });
  const moved = between(a, 'right', b, 'left', bends);
  assert.deepEqual(moved, automatic); assert.equal(Object.hasOwn(moved, 'bends'), false);
  // The line leaves the right side sideways, so a first segment along that side does not fit either.
  assert.equal(Object.hasOwn(between(a, 'right', target('c', 900, 200), 'left', vertical({ ratio: .5 })), 'bends'), false);
  // A quarter turn carries the port to another side of the shape.
  assert.equal(Object.hasOwn(between(target('a', 0, 0, { rotation: 90 }), 'right', target('b', 500, 200), 'left', bends), 'bends'), false);
  assert.ok(between(target('a', 0, 0, { rotation: 90 }), 'top', target('b', 500, 200), 'left', bends).bends);
  // A corner point can be left in either of its two directions.
  for (const shape of [horizontal({ ratio: .5 }), vertical()]) assert.ok(between(target('a', 0, 300), 'topRight', target('b', 500, 0), shape.axis === 'horizontal' ? 'left' : 'topLeft', shape).bends);
});

test('rounding in a file does not turn a segment of no length into a conflict', () => {
  const a = target('a', 0, 0), b = target('b', 100.4, 300), level = horizontal({ ratio: .5 });
  // The ends lie 0.4 px on the wrong side of each other, as after converting between units.
  assert.ok(between(a, 'right', { ...b, box: { ...b.box, x: 99.6 } }, 'left', level).bends);
  assert.equal(Object.hasOwn(between(a, 'right', { ...b, box: { ...b.box, x: 90 } }, 'left', level), 'bends'), false);
});

test('untrusted bends are checked, copied and frozen', () => {
  const input = { axis: 'horizontal', positions: [{ ratio: .5, offset: 0 }, { ratio: 1, offset: 12 }] }, result = normalizeConnectorBends(input);
  assert.deepEqual(result, { axis: 'horizontal', positions: [{ ratio: .5 }, { ratio: 1, offset: 12 }] });
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.positions) && Object.isFrozen(result.positions[0]));
  for (const value of [null, 1, [], {}, { axis: 'horizontal' }, { axis: 'diagonal', positions: [] }, { axis: 'vertical', positions: [{}] }, { axis: 'vertical', positions: [{ ratio: '0.5' }] },
    { axis: 'vertical', positions: [{ ratio: 1.01 }] }, { axis: 'vertical', positions: [{ ratio: -.01 }] }, { axis: 'vertical', positions: [{ ratio: NaN }] },
    { axis: 'vertical', positions: [{ ratio: .5, offset: Infinity }] }, { axis: 'vertical', positions: [{ ratio: .5, offset: 1e9 }] }, { axis: 'vertical', positions: [{ ratio: .5, extra: 1 }] },
    { axis: 'vertical', positions: [], extra: 1 }, { axis: 'vertical', positions: Array(4).fill({ ratio: .5 }) }])
    assert.throws(() => normalizeConnectorBends(value), TypeError, JSON.stringify(value));
  assert.throws(() => route({ x: 0, y: 0 }, { x: 9, y: 9 }, { axis: 'vertical', positions: [{ ratio: 2 }] }), TypeError);
});

const preset = (name, ...adjustments) => parse(`<a:prstGeom prst="${name}"><a:avLst>${adjustments.map((value, index) => `<a:gd name="adj${index + 1}" fmla="val ${value}"/>`).join('')}</a:avLst></a:prstGeom>`);
/** The path DrawingML defines for a bent connector, after the flips and the turn of its frame. */
function officePath(name, [a = 50000, b = 50000, c = 50000], box) {
  const x1 = box.width * a / 1e5, y2 = box.height * b / 1e5, x3 = box.width * c / 1e5, { width: w, height: h } = box;
  const local = { bentConnector2: [[0, 0], [w, 0], [w, h]], bentConnector3: [[0, 0], [x1, 0], [x1, h], [w, h]],
    bentConnector4: [[0, 0], [x1, 0], [x1, y2], [w, y2], [w, h]], bentConnector5: [[0, 0], [x1, 0], [x1, y2], [x3, y2], [x3, h], [w, h]] }[name];
  return local.map(([x, y]) => connectorLocalToWorld({ x, y }, box)).map(point => [point.x, point.y]);
}
const CONNECTORS = [['bentConnector2'], ['bentConnector3'], ['bentConnector3', 22000], ['bentConnector3', -12000], ['bentConnector3', 131000],
  ['bentConnector4', 30000, 70000], ['bentConnector4', 140000, -20000], ['bentConnector5', 120000, 45000, -15000], ['bentConnector5', 20000, 50000, 80000]];

test('every Office bent connector keeps its drawn corners through each flip and quarter turn', () => {
  for (const [name, ...adjustments] of CONNECTORS) for (const rotation of [0, 90, 180, 270]) for (const flipX of [false, true]) for (const flipY of [false, true]) {
    const box = { x: 120, y: 80, width: 300, height: 140, rotation, flipX, flipY }, expected = officePath(name, adjustments, box);
    const [start, end] = [expected[0], expected.at(-1)].map(([x, y]) => ({ x, y }));
    const bends = readOfficeBentConnector(preset(name, ...adjustments), start, end, rotation);
    assert.ok(bends, name); assert.doesNotThrow(() => normalizeConnectorBends(bends));
    near(corners(route(start, end, bends)), expected);
  }
});

test('written connectors are Office presets that draw the same corners and read back unchanged', () => {
  // Offsets point away from the line, where a ratio alone cannot place a corner.
  for (const [dx, dy] of [[300, 140], [-300, 140], [300, -140], [-300, -140]]) for (const bends of [horizontal(), vertical(), horizontal({ ratio: .22 }), vertical({ ratio: .22 }),
    horizontal({ ratio: .3 }, { ratio: 1, offset: 25 * Math.sign(dy) }), vertical({ ratio: 0, offset: -25 * Math.sign(dy) }, { ratio: .5 }, { ratio: .75 })]) {
    const start = { x: 500, y: 400 }, end = { x: 500 + dx, y: 400 + dy }, written = createOfficeBentConnector(start, end, bends), geometry = parse(written.geometry);
    assert.equal(geometry.attributes.prst, `bentConnector${bends.positions.length + 2}`);
    const adjustments = officeXml.children(officeXml.child(geometry, 'avLst'), 'gd').map(node => Number(node.attributes.fmla.slice(4)));
    near(officePath(geometry.attributes.prst, adjustments, { ...written.box, rotation: written.rotation, flipX: written.flipX, flipY: written.flipY }), corners(route(start, end, bends)), .01);
    const again = readOfficeBentConnector(geometry, start, end, written.rotation);
    assert.equal(again.axis, bends.axis);
    again.positions.forEach((position, index) => { assert.ok(Math.abs(position.ratio - bends.positions[index].ratio) < 1e-5); assert.ok(Math.abs((position.offset ?? 0) - (bends.positions[index].offset ?? 0)) < .01); });
  }
});

test('a connector around two level ends keeps its detour even though one side of its frame has no length', () => {
  const start = { x: 100, y: 50 }, end = { x: 100, y: 250 }, bends = horizontal({ ratio: 1, offset: 40 });
  const written = createOfficeBentConnector(start, end, bends), geometry = parse(written.geometry);
  assert.ok(written.box.width > 0 && written.box.width <= 2, 'the frame is widened just enough to hold the ratio');
  near(officePath('bentConnector3', [Number(officeXml.child(officeXml.child(geometry, 'avLst'), 'gd').attributes.fmla.slice(4))], { ...written.box }).slice(0, 3), [[100, 50], [140, 50], [140, 250]], .01);
  // Office itself stores such a connector as a one point wide frame with a large ratio.
  const office = readOfficeBentConnector(preset('bentConnector3', 1800000), { x: 100, y: 50 }, { x: 100 + 12700 / 9525, y: 250 });
  near(corners(route(start, end, office)), [[100, 50], [100 + 17 * 12700 / 9525, 50], [100 + 17 * 12700 / 9525, 250], [100, 250]]);
  for (const offset of [10_000, 1_000_000]) {
    const value = Number(/val (-?\d+)/.exec(createOfficeBentConnector(start, end, horizontal({ ratio: 0, offset })).geometry)[1]);
    assert.ok(Math.abs(value) <= 2147483647, `${value} fits the adjustment range of Office`);
  }
});

test('connectors that cannot be held as fixed bends are refused instead of being guessed', () => {
  const start = { x: 0, y: 0 }, end = { x: 100, y: 100 };
  for (const name of ['line', 'straightConnector1', 'curvedConnector3', 'bentConnector6']) assert.equal(readOfficeBentConnector(preset(name), start, end), undefined);
  assert.equal(readOfficeBentConnector(preset('bentConnector3'), start, end, 30), undefined, 'segments of a tilted connector are not axis-aligned');
  assert.equal(readOfficeBentConnector(parse('<a:custGeom/>'), start, end), undefined);
  assert.equal(readOfficeBentConnector(undefined, start, end), undefined);
  for (const formula of ['*/ w 1 2', 'val 1e400', 'val x', 'val', ''])
    assert.equal(readOfficeBentConnector(parse(`<a:prstGeom prst="bentConnector3"><a:avLst><a:gd name="adj1" fmla="${formula}"/></a:avLst></a:prstGeom>`), start, end), undefined, formula);
  assert.equal(readOfficeBentConnector(preset('bentConnector3', 2147483647), start, { x: 9000, y: 9 }), undefined, 'a corner far outside the document');
  assert.deepEqual(readOfficeBentConnector(parse('<a:prstGeom prst="bentConnector3"/>'), start, end), horizontal({ ratio: .5 }));
  assert.deepEqual(readOfficeBentConnector(preset('bentConnector3', 25000), start, end, -270), vertical({ ratio: .25 }));
});
