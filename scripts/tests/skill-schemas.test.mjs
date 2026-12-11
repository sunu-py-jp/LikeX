import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import ts from 'typescript';
import { buildSkillSchemas, generateSkillSchemas, schemaTargets } from '../build-skill-schemas.mjs';
import { exportedType, schemaFromType } from '../skills/schema-generator.mjs';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// ESLint already depends on Ajv 6. Reuse it through its owner instead of adding a
// production dependency or relying on npm's incidental hoisting layout.
const require = createRequire(import.meta.url);
const Ajv = createRequire(require.resolve('eslint/package.json'))('ajv');

// The generated 2020-12 schemas use only draft-07 validation keywords plus
// $defs and prefixItems. Translate those two keywords losslessly for Ajv 6.
function draft7(schema) {
  if (Array.isArray(schema)) return schema.map(draft7);
  if (!schema || typeof schema !== 'object') return schema;
  const converted = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === '$schema') converted.$schema = 'http://json-schema.org/draft-07/schema#';
    else if (key === '$defs') converted.definitions = draft7(value);
    else if (key === '$ref') converted.$ref = value.replace('#/$defs/', '#/definitions/');
    else if (key === 'prefixItems') { converted.items = draft7(value); converted.additionalItems = draft7(schema.items); }
    else if (key !== 'items' || !schema.prefixItems) converted[key] = draft7(value);
  }
  return converted;
}
const compile = schema => new Ajv({ allErrors: true, schemaId: 'auto', logger: false }).compile(draft7(schema));
const schemaFile = (module, file) => `packages/${module}/skills/likex-${module}/references/${file}.schema.json`;
const readSchema = async (module, file) => JSON.parse(await readFile(path.join(repository, schemaFile(module, file)), 'utf8'));
const valid = (validator, value) => assert.equal(validator(value), true, JSON.stringify(validator.errors));
const invalid = (validator, value) => assert.equal(validator(value), false, `Unexpectedly accepted ${JSON.stringify(value).slice(0, 500)}`);

test('committed schemas reproduce from current TypeScript types, package versions, and command limits', async () => {
  const outputs = await buildSkillSchemas({ check: true });
  assert.equal(outputs.size, schemaTargets.length);
  for (const text of outputs.values()) {
    const schema = JSON.parse(text);
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.match(schema.$comment, /generator v1; TypeScript [\d.]+; @likex\//);
    assert.match(schema.$comment, /runtime parsers and command APIs are authoritative/);
    assert.ok(Object.keys(schema.$defs).length > 0);
    compile(schema);
    if (schema.title.endsWith('[]')) { assert.equal(schema.type, 'array'); assert.ok(Number.isInteger(schema.maxItems) && schema.maxItems >= 1000); }
  }
});

test('SPON validates stored rows, nested definitions, literal formats, and numeric Record keys', async () => {
  const validate = compile(await readSchema('spreadsheet', 'spon'));
  const file = { format: 'likex.spreadsheet', schemaVersion: 2, sheets: [{
    id: 'sheet-1', name: 'Sheet', rowCount: 20, columnCount: 10,
    columnWidths: { 0: 120, 2: 200 },
    formatRanges: [{ range: { top: 4, left: 4, bottom: 'end', right: 8 }, format: { background: '#eeeeee', align: 'center' } }],
    rows: [{ height: 28, cells: { A: { value: 'Title', format: { bold: true, borders: { bottom: { width: 2, style: 'solid' } } } },
      B: { value: 'Yes', validation: { type: 'list', values: ['Yes', 'No'] } } } }, {}, { cells: { C: { value: '=A1' } } }],
    conditionalFormats: [{ id: 'rule', type: 'colorScale', ranges: [{ top: 0, left: 0, bottom: 2, right: 2 }], colors: ['#ff0000', '#00ff00'] }],
    tables: [{ id: 't', name: 'Table', range: { top: 0, left: 0, bottom: 2, right: 0 }, columns: [{ id: 'c', name: 'Title' }] }],
  }] };
  valid(validate, file);
  const rejectChange = change => { const changed = structuredClone(file); change(changed); invalid(validate, changed); };
  rejectChange(value => { delete value.format; });
  rejectChange(value => { value.format = 'likex.slide'; });
  rejectChange(value => { value.schemaVersion = 1; }); // Schema describes new v2 output; the runtime also reads v1.
  rejectChange(value => { value.schemaVersion = 3; });
  rejectChange(value => { value.sheets[0].cells = {}; });
  rejectChange(value => { value.sheets[0].rowHeights = { 0: 28 }; });
  rejectChange(value => { delete value.sheets[0].rows; });
  rejectChange(value => { value.sheets[0].formatRanges[0].range.bottom = 'last'; });
  rejectChange(value => { value.sheets[0].formatRanges[0].format.align = 'diagonal'; });
  rejectChange(value => { value.sheets[0].rows[0].extra = true; });
  rejectChange(value => { value.sheets[0].rows[0].cells.A.value = 42; });
  rejectChange(value => { value.sheets[0].rows[0].cells.A.format.align = 'diagonal'; });
  rejectChange(value => { value.sheets[0].rows[0].cells.A.format.borders.bottom.width = 4; });
  rejectChange(value => { value.sheets[0].rows[0].cells.A.format.borders.middle = {}; });
  rejectChange(value => { value.sheets[0].rows[0].cells.B.validation.values = [42]; });
  rejectChange(value => { value.sheets[0].columnWidths = { A: 100 }; });
  rejectChange(value => { value.sheets[0].columnWidths = { 0: '100' }; });
  rejectChange(value => { value.sheets[0].conditionalFormats[0].colors.push('#ffffff', '#000000'); });
  rejectChange(value => { delete value.sheets[0].tables[0].columns[0].name; });
});

test('SLON requires explicit stackOrder for each discriminated stored element', async () => {
  const validate = compile(await readSchema('slide', 'slon'));
  const base = { id: 'text-1', name: 'Text', x: 10, y: 20, width: 300, height: 100, rotation: 0, opacity: 1, locked: false };
  const file = { format: 'likex.slide', version: 1, id: 'deck', title: 'Deck', width: 1280, height: 720, slides: [{
    id: 'page-1', name: 'Page', background: '#ffffff', notes: '', elements: [
      { ...base, type: 'text', text: 'Hello', fontSize: 32, fontFamily: 'Arial', color: '#000000', bold: false,
        italic: false, align: 'left', verticalAlign: 'top', fill: 'none', stackOrder: 0 },
      { ...base, id: 'shape-1', type: 'shape', shape: 'rect', fill: '#ffffff', stroke: '#000000', strokeWidth: 1,
        text: '', fontSize: 20, textColor: '#000000', stackOrder: 1 },
      { ...base, id: 'image-1', type: 'image', src: 'data:image/png;base64,AAAA', alt: 'Image', stackOrder: 2 },
    ],
  }] };
  valid(validate, file);
  const rejectChange = change => { const changed = structuredClone(file); change(changed); invalid(validate, changed); };
  rejectChange(value => { delete value.format; });
  rejectChange(value => { value.version = 2; });
  rejectChange(value => { delete value.slides[0].elements[0].stackOrder; });
  rejectChange(value => { value.slides[0].elements[0].stackOrder = '0'; });
  rejectChange(value => { value.slides[0].elements[0].type = 'image'; });
  rejectChange(value => { value.slides[0].elements[0].align = 'justify'; });
  rejectChange(value => { value.slides[0].elements[1].shape = 'star'; });
  rejectChange(value => { value.slides[0].elements[2].remote = true; });
});

test('spreadsheet command arrays preserve nested readonly inputs and optional/null distinctions', async () => {
  const validate = compile(await readSchema('spreadsheet', 'commands'));
  valid(validate, [
    { type: 'cells.set', sheetId: 's', values: { A1: '1', B1: 'Hello' }, onConflict: 'overwrite' },
    { type: 'rows.insert', sheetId: 's', index: 1, values: [[1, '2', true, null]] },
    { type: 'cells.paste', sheetId: 's', target: { row: 0, column: 0 }, payload: { values: [['Hello']], formats: [[null]], validations: [[null]] } },
    { type: 'cells.format', sheetId: 's', addresses: ['A1'], format: { bold: true, align: 'left' } },
    { type: 'conditionalFormats.set', sheetId: 's', rules: [{ id: 'r', type: 'colorScale', ranges: [], colors: ['red', 'green', 'blue'] }] },
    { type: 'cells.validation', sheetId: 's', addresses: ['A1'], validation: null },
    { type: 'cells.validation', sheetId: 's', addresses: ['A1'], validation: { type: 'number', min: 1, integer: true } },
    { type: 'comments.set', sheetId: 's', address: 'A1', comment: null },
    { type: 'dimensions.resize', sheetId: 's', rowHeights: { 0: 20 } },
    { type: 'tables.insert', sheetId: 's', name: 'Table', target: { row: 0, column: 0 }, headers: ['Item'], data: { type: 'rows', values: [['Item']] }, rowNumbers: false },
    { type: 'cells.writeGrid', sheetId: 's', target: { row: 0, column: 0 }, headers: ['Item'], data: { type: 'rows', values: [['Item']] }, headerStyle: { background: '#17365d' }, border: { style: 'solid', width: 1 } },
    { type: 'cells.borders', sheetId: 's', ranges: [{ top: 1, left: 1, bottom: 3, right: 4 }], preset: 'outside', border: { color: '#334155', width: 2 } },
    { type: 'shapes.insert', sheetId: 's', shape: 'rectangle', anchor: { row: 0, column: 0 } },
    { type: 'images.update', sheetId: 's', drawingId: 'd', patch: { anchor: { row: 2, column: 1 }, alt: 'Image' } },
  ]);
  for (const commands of [
    { type: 'sheets.add' },
    [{ type: 'unknown' }],
    [{ type: 'cells.set', values: { A1: '1' } }],
    [{ type: 'cells.set', sheetId: 's', values: { A1: 1 } }],
    [{ type: 'sheets.add', unexpected: true }],
    [{ type: 'rows.insert', sheetId: 's', index: 0, values: [[{}]] }],
    [{ type: 'cells.validation', sheetId: 's', addresses: ['A1'], validation: { type: 'list' } }],
    [{ type: 'cells.validation', sheetId: 's', addresses: ['A1'], validation: { type: 'checkbox', values: ['yes'] } }],
    [{ type: 'cells.format', sheetId: 's', addresses: ['A1'], format: { align: 'diagonal' } }],
    [{ type: 'cells.borders', sheetId: 's', ranges: [], preset: 'diagonal' }],
    [{ type: 'cells.writeGrid', sheetId: 's', target: { row: 0, column: 0 }, headers: ['Item'], data: { type: 'rows', values: [] }, border: { width: 9 } }],
    [{ type: 'comments.set', sheetId: 's', address: 'A1' }],
    [{ type: 'shapes.insert', sheetId: 's', shape: 'rect', anchor: { row: 0, column: 0 } }],
    [{ type: 'dimensions.resize', sheetId: 's', rowHeights: { zero: 20 } }],
    [{ type: 'images.update', sheetId: 's', drawingId: 'd', patch: { id: 'other' } }],
    Array.from({ length: 1001 }, () => ({ type: 'sheets.add' })),
  ]) invalid(validate, commands);
  valid(validate, []);
});

test('spreadsheet grouped grid schema accepts recursive axes and retains strict flat table contracts', async () => {
  const validate = compile(await readSchema('spreadsheet', 'commands'));
  const grid = { type: 'cells.writeGrid', sheetId: 's', target: { row: 0, column: 0 },
    headers: ['商品名', { label: '2026年', children: [{ label: '上期', children: ['売上', '利益'] }, '備考'] }],
    rowHeaders: [{ label: '東日本', children: ['東京', '横浜'] }, '大阪'],
    corner: { label: '地域', style: { background: '#eeeeee' } },
    headerLayout: 'protruding', rowHeaderLayout: 'merged', rowHeaderStyle: { color: '#17365d' },
    data: { type: 'rows', values: [['A', '100', '20', ''], ['B', '200', '40', ''], ['C', '300', '60', '']] } };
  valid(validate, [grid]);
  for (const corner of [{}, { label: null }, { label: '' }, { merge: true }, { label: '地域', merge: false }, { border: { width: 2, color: '#123456' } },
    { label: '実績', style: { background: '#eeeeee' }, border: { style: 'none' } }])
    valid(validate, [{ ...grid, corner }]);
  valid(validate, [{ type: 'cells.writeGrid', sheetId: 's', target: grid.target, data: grid.data }]);
  for (const change of [
    value => { value.headers[1].children[0].children[0] = { label: '売上', unexpected: true }; },
    value => { value.rowHeaders[0].children[0] = { label: '東京', style: { bold: true } }; },
    value => { value.headerLayout = 'auto'; },
    value => { value.corner.extra = 'no'; },
    value => { value.corner.label = 123; },
    value => { value.corner.merge = 'false'; },
    value => { value.corner.merge = null; },
    value => { value.corner.border = { width: 9 }; },
    value => { value.corner.border = { unknown: true }; },
  ]) { const changed = structuredClone(grid); change(changed); invalid(validate, [changed]); }
  invalid(validate, [{ type: 'tables.insert', sheetId: 's', name: 'Sales', target: grid.target,
    headers: grid.headers, data: grid.data }]);
});

test('slide command schemas derive Partial/Omit/Pick inputs without allowing fields from other variants', async () => {
  const validate = compile(await readSchema('slide', 'commands'));
  valid(validate, [
    { type: 'deck.rename', title: 'New title' },
    { type: 'slide.add', slide: { name: 'Page', notes: '' } },
    { type: 'slide.update', slideId: 'p', patch: { background: '#ffffff' } },
    { type: 'element.add', slideId: 'p', element: { type: 'text', text: 'Hi', x: 10, y: 20 } },
    { type: 'element.add', slideId: 'p', element: { type: 'shape', shape: 'ellipse' } },
    { type: 'element.add', slideId: 'p', element: { type: 'image', src: 'data:image/png;base64,AAAA' } },
    { type: 'element.update', slideId: 'p', elementId: 'e', patch: { x: 100, fill: '#00ff00' } },
    { type: 'element.order', slideId: 'p', elementIds: ['e'], direction: 'front' },
  ]);
  for (const commands of [
    { type: 'deck.rename', title: 'Title' },
    [{ type: 'deck.rename' }],
    [{ type: 'deck.resize', width: 'wide', height: 720 }],
    [{ type: 'slide.update', slideId: 'p', patch: { id: 'other' } }],
    [{ type: 'element.add', slideId: 'p', element: { type: 'image' } }],
    [{ type: 'element.add', slideId: 'p', element: { type: 'text', src: 'data:image/png;base64,AAAA' } }],
    [{ type: 'element.update', slideId: 'p', elementId: 'e', patch: { stackOrder: 1 } }],
    [{ type: 'element.order', slideId: 'p', elementIds: ['e'], direction: 'up' }],
    Array.from({ length: 1001 }, () => ({ type: 'deck.rename', title: 'Title' })),
  ]) invalid(validate, commands);
  valid(validate, []);
});

test('DCON preserves recursive block/mark structure and command arrays include JSON-only Steps', async () => {
  const document = compile(await readSchema('document', 'dcon'));
  const file = { format: 'likex.document', version: 1, id: 'document-1', title: 'Document',
    page: { width: 210, height: 297, margins: { top: 20, right: 20, bottom: 20, left: 20 } },
    content: { type: 'doc', content: [{ type: 'paragraph', attrs: { id: 'paragraph-1', align: 'left' },
      content: [{ type: 'text', text: 'Hello', marks: [{ type: 'strong' }] }] }] } };
  valid(document, file);
  invalid(document, { ...file, version: 2 });
  invalid(document, { ...file, format: 'likex.slide' });
  invalid(document, { ...file, content: { type: 'doc', content: [{ type: 'video', src: 'remote' }] } });
  invalid(document, { ...file, page: { ...file.page, width: '210' } });
  const commands = compile(await readSchema('document', 'commands'));
  valid(commands, [
    { type: 'text.insert', from: 1, text: 'New text' },
    { type: 'mark.set', from: 1, to: 3, mark: 'text_style', attrs: { fontSize: 14 } },
    { type: 'document.update', page: { margins: { left: 25 } } },
    { type: 'transaction.apply', steps: [{ stepType: 'replace', from: 1, to: 1,
      slice: { content: [{ type: 'text', text: 'A' }], openStart: 0, openEnd: 0 } }] },
  ]);
  invalid(commands, { type: 'text.insert', from: 1, text: 'No array' });
  invalid(commands, [{ type: 'text.insert', from: '1', text: 'Wrong position type' }]);
  invalid(commands, [{ type: 'mark.set', from: 1, to: 3, mark: 'script' }]);
  invalid(commands, [{ type: 'document.update', page: { margins: { sideways: 25 } } }]);
});

function sourceSchema(source) {
  const file = path.join(repository, '__schema_test__.ts');
  const options = { strict: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    paths: { '@likex/core': [path.join(repository, 'packages/core/src/index.ts')],
      '@likex/core/*': [path.join(repository, 'packages/core/src/*')] } };
  const host = ts.createCompilerHost(options);
  const readSource = host.getSourceFile;
  host.getSourceFile = (name, ...args) => name === file ? ts.createSourceFile(file, source, options.target, true) : readSource(name, ...args);
  const program = ts.createProgram({ rootNames: [file], options, host });
  return schemaFromType(program.getTypeChecker(), exportedType(program, file, 'Example'), { title: 'Example', comment: 'Test fixture' });
}

test('generator rejects unsupported/unresolved types instead of silently emitting permissive schemas', () => {
  for (const type of ['any', 'unknown', 'object', '{}', 'bigint', 'symbol', '() => void', 'Date', '`id-${string}`', '[string, ...string[]]', 'Record<symbol, string>'])
    assert.throws(() => sourceSchema(`export type Example = ${type};`), /Cannot generate JSON Schema/);
});

test('generator uses current field and enum declarations, supports recursion, and enforces tuple lengths', () => {
  const schema = sourceSchema(`export type Example = {
    state: 'draft' | 'done'; pair: readonly [string, number];
    nested?: Example; optional?: never;
    variants: readonly ({ type: 'text'; value: string } | { type: 'number'; value: number })[];
  };`);
  const validate = compile(schema);
  valid(validate, { state: 'draft', pair: ['value', 1], variants: [{ type: 'number', value: 1 }] });
  invalid(validate, { state: 'old', pair: ['value', 1], variants: [] });
  invalid(validate, { state: 'done', pair: ['value', 1, 2], variants: [] });
  invalid(validate, { state: 'done', pair: ['value'], variants: [] });
  invalid(validate, { state: 'done', pair: ['value', 1], variants: [{ type: 'text', value: 1 }] });
  invalid(validate, { state: 'done', pair: ['value', 1], variants: [], optional: null });
  valid(validate, { state: 'done', pair: ['value', 1], variants: [], nested: { state: 'draft', pair: ['nested', 2], variants: [] } });
});

test('numeric JSDoc bounds survive Partial/Pick/Omit and preserve optional nullable values', () => {
  const schema = sourceSchema(`type Formatting = {
    /** @minimum 1
     * @maximum 1000 */
    fontSize: number;
    /** @minimum 0
     * @maximum 1 */
    opacity: number;
    /** @minimum -1.5
     * @maximum 2e2 */
    offset: number | null;
  };
  export type Example = { source: Formatting; patch: Partial<Omit<Formatting, 'offset'>>; selected: Readonly<Pick<Formatting, 'opacity'>>; };`);
  const validate = compile(schema), value = { source: { fontSize: 1, opacity: 0, offset: null }, patch: {}, selected: { opacity: 1 } };
  valid(validate, value);
  valid(validate, { ...value, source: { fontSize: 1000, opacity: 1, offset: -1.5 }, patch: { fontSize: 1.5, opacity: .5 } });
  valid(validate, { ...value, source: { ...value.source, offset: 200 } });
  for (const patch of [{ fontSize: 0 }, { fontSize: 1000.1 }, { opacity: -0.1 }, { opacity: 1.1 }]) {
    invalid(validate, { ...value, source: { ...value.source, ...patch } });
    invalid(validate, { ...value, patch });
  }
  invalid(validate, { ...value, selected: { opacity: 2 } });
  invalid(validate, { ...value, source: { ...value.source, offset: -2 } });
  invalid(validate, { ...value, source: { ...value.source, offset: 201 } });
});

test('numeric JSDoc rejects malformed, contradictory, or nonnumeric annotations at generation time', () => {
  for (const [annotation, type, message] of [
    ['@minimum Infinity', 'number', /finite JSON number/], ['@minimum NaN', 'number', /finite JSON number/],
    ['@minimum 1px', 'number', /finite JSON number/], ['@maximum', 'number', /finite JSON number/],
    ['@minimum 0\n * @maximum -1', 'number', /must not exceed/],
    ['@minimum 0\n * @minimum 1', 'number', /conflicting/],
    ['@minimum 0', 'string', /numeric property/], ['@maximum 1', 'number | string', /numeric property/],
  ]) assert.throws(() => sourceSchema(`export type Example = {\n/** ${annotation} */\nvalue: ${type};\n};`), message);
});

test('a JSDoc length limit reaches array properties and rejects other annotations', () => {
  const validate = compile(sourceSchema(`export type Example = {
    /** Middle points.
     * @maxItems 2 */
    points: readonly number[];
  };`));
  valid(validate, { points: [] }); valid(validate, { points: [1, 2] }); invalid(validate, { points: [1, 2, 3] });
  for (const [annotation, type, message] of [
    ['@maxItems -1', 'number[]', /whole number/], ['@maxItems two', 'number[]', /whole number/], ['@maxItems 2', 'number', /array property/], ['@maxItems 1\n * @maxItems 2', 'number[]', /conflicting/],
  ]) assert.throws(() => sourceSchema(`export type Example = {\n/** ${annotation} */\nvalue: ${type};\n};`), message);
});

test('Slide public source bounds reject zero-font shapes and invalid opacity/strokes in generated creation and patch schemas', () => {
  // Generate into memory from the actual public source: this test neither reads
  // stale generated files nor writes artifacts before build:skills runs.
  // Import in place so the public source's relative core imports keep their original base directory.
  const validate = compile(sourceSchema(`import type { SlideCommand } from './packages/slide/src/model/types';\nexport type Example = SlideCommand[];`));
  for (const type of ['text', 'shape']) {
    const element = { type, text: '', fontSize: 1, opacity: 0, ...(type === 'shape' ? { strokeWidth: 0 } : {}) };
    const add = element => [{ type: 'element.add', slideId: 'page', element }];
    const replace = element => [{ type: 'slide.replaceContent', slideId: 'page', elements: [element] }];
    for (const command of [add, replace]) {
      valid(validate, command(element));
      valid(validate, command({ ...element, fontSize: 1000, opacity: 1, ...(type === 'shape' ? { strokeWidth: 100 } : {}) }));
      for (const patch of [{ fontSize: 0 }, { fontSize: 1001 }, { opacity: -1 }, { opacity: 1.01 }, ...(type === 'shape' ? [{ strokeWidth: -1 }, { strokeWidth: 101 }] : [])])
        invalid(validate, command({ ...element, ...patch }));
    }
  }
  for (const patch of [{ fontSize: 0 }, { fontSize: 1001 }, { opacity: -1 }, { opacity: 1.01 }, { strokeWidth: -1 }, { strokeWidth: 101 }])
    invalid(validate, [{ type: 'element.update', slideId: 'page', elementId: 'element', patch }]);
  valid(validate, [{ type: 'element.update', slideId: 'page', elementId: 'element', patch: { fontSize: 24, opacity: .5, strokeWidth: 2 } }]);
});

test('--check reports drift and never rewrites a stale schema', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'likex-skill-schemas-'));
  try {
    await symlink(path.join(repository, 'tsconfig.base.json'), path.join(directory, 'tsconfig.base.json'));
    await symlink(path.join(repository, 'node_modules'), path.join(directory, 'node_modules'));
    for (const packageName of new Set(['core', ...schemaTargets.map(target => target.package)])) {
      const destination = path.join(directory, 'packages', packageName);
      await mkdir(destination, { recursive: true });
      await symlink(path.join(repository, 'packages', packageName, 'src'), path.join(destination, 'src'));
      await symlink(path.join(repository, 'packages', packageName, 'package.json'), path.join(destination, 'package.json'));
    }
    const outputs = await generateSkillSchemas({ root: directory });
    for (const [file, text] of outputs) {
      await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await writeFile(path.join(directory, file), text);
    }
    const changed = path.join(directory, schemaFile('slide', 'slon'));
    await writeFile(changed, '{}\n');
    await assert.rejects(buildSkillSchemas({ root: directory, check: true }), /Skill schemas are stale.*\npackages\/slide\/skills\/likex-slide\/references\/slon.schema.json/);
    assert.equal(await readFile(changed, 'utf8'), '{}\n');
  } finally { await rm(directory, { recursive: true, force: true }); }
});
