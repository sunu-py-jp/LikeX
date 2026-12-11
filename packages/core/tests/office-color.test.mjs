import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const output = await build({ stdin: { contents: 'export * from "./src/ooxml";', resolveDir: new URL('../', import.meta.url).pathname },
  bundle: true, platform: 'node', format: 'esm', write: false });
const { applyOfficeColorTransforms, officeXml } = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
const adjust = (color, ...transforms) => applyOfficeColorTransforms(color, officeXml.parseXml(new TextEncoder().encode(
  `<a:schemeClr>${transforms.map(([name, value]) => `<a:${name}${value === undefined ? '' : ` val="${value}"`}/>`).join('')}</a:schemeClr>`)).children);
const close = (actual, expected) => {
  const channels = value => value.slice(1).match(/../g).map(part => parseInt(part, 16));
  channels(actual).forEach((value, index) => assert.ok(Math.abs(value - channels(expected)[index]) <= 1, `${actual} ≈ ${expected}`));
};

test('the standard outline and tint variants of a theme colour match the colours Office shows', () => {
  // Outline of a default shape: accent 1 of the Office 2013 theme at half the light.
  close(adjust('#4472C4', ['shade', 50000]).color, '#2F528F');
  // "Lighter 80 %", "Lighter 40 %" and "Darker 25 %" of the colour picker.
  close(adjust('#4472C4', ['lumMod', 20000], ['lumOff', 80000]).color, '#DAE3F3');
  close(adjust('#4472C4', ['lumMod', 60000], ['lumOff', 40000]).color, '#8FAADC');
  close(adjust('#4472C4', ['lumMod', 75000]).color, '#2F5597');
  close(adjust('#FFFFFF', ['lumMod', 85000]).color, '#D9D9D9');
  close(adjust('#000000', ['lumMod', 75000], ['lumOff', 25000]).color, '#404040');
});

test('tints, saturation and the identity values stay inside the RGB range', () => {
  assert.equal(adjust('#4472C4').color, '#4472C4');
  assert.equal(adjust('#4472C4', ['shade', 100000]).color, '#4472C4'); assert.equal(adjust('#4472C4', ['tint', 100000]).color, '#4472C4');
  assert.equal(adjust('#4472C4', ['shade', 0]).color, '#000000'); assert.equal(adjust('#4472C4', ['tint', 0]).color, '#FFFFFF');
  close(adjust('#FF8040', ['satMod', 0]).color, '#A0A0A0'); close(adjust('#FF8040', ['satOff', -100000]).color, '#A0A0A0');
  for (const transform of [['lumMod', 900000], ['lumOff', 900000], ['satMod', 900000], ['lumOff', -900000], ['shade', 900000], ['tint', -900000]])
    assert.match(adjust('#4472C4', transform).color, /^#[0-9A-F]{6}$/);
});

test('adjustments outside the supported set or with invalid values are reported and leave the rest in force', () => {
  assert.deepEqual(adjust('#4472C4', ['lumMod', 75000]).unsupported, false);
  // Transparency is a property of the fill, which each importer reads itself.
  assert.deepEqual(adjust('#4472C4', ['alpha', 50000]), { color: '#4472C4', unsupported: false });
  for (const transform of [['hueMod', 50000], ['inv'], ['gray'], ['shade', 'x'], ['shade']]) {
    const result = adjust('#4472C4', transform, ['lumMod', 75000]);
    assert.equal(result.unsupported, true, transform[0]); close(result.color, '#2F5597');
  }
  for (const value of ['4472C4', '#4472C4FF', '', 'red', null]) assert.throws(() => adjust(value), TypeError);
});
