/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (mod, filename) => {
  const js = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  mod._compile(js, filename);
};
const { parseSongText, parseConfigText } = require('../src/lib/ocr.ts');
const cases = [
  ['song: 122221123\nBPM: 110', '122221123', 110],
  ['TITLE: TEST BPM: 110 SWING: 58 STEPS: 16 PATCH: B\nSONG: 122221123', '122221123', 110],
  ['S0MG:\n1 2 2 2 2 1 1 2 3\nB P M: 1 1 O', '122221123', 110],
  ['S O W E: IZZZZIIZ3\n8PM: 9Z', '122221123', 92],
  ['SONG: 122821123\nBPM: 120', '122821123', 120],
  ['SONG: 123\nBPM: 1100', '123', undefined],
];
const sheet = parseSongText('TITLE: FIRST SONG\nBPM: 116\nSONG: 11211');
assert.equal(sheet.title, 'FIRST SONG');
assert.equal(sheet.arrangement.join(''), '11211');
assert.deepEqual(sheet.fields, { bpm: 116 });
assert.equal(parseSongText('TITLE: NIGHT SONG SONG: 121').title, 'NIGHT SONG');
for (const label of ['BPM', 'gpM', 'geM']) {
  const printed = parseSongText(`TITLE: FIRST SONG\n${label}: 116\nSWING: PATCH: STEPS:\nSONG: 11211`);
  assert.equal(printed.fields.bpm, 116, label);
  assert.equal(printed.arrangement.join(''), '11211');
}
for (const [source, order, bpm] of cases) {
  const result = parseSongText(source);
  assert.equal(result.arrangement.join(''), order, source);
  assert.equal(result.fields.bpm, bpm, source);
}
assert.deepEqual(parseSongText(cases[1][0]).fields, { bpm: 110, swing: 58, steps: 16, kit: 'glass' });
assert.equal(parseSongText(cases[1][0]).title, 'TEST');
assert.equal(parseConfigText('BPM: 92 SWING: 56 STEPS: 16 PATCH: A').fields.bpm, 92);
assert.equal(parseConfigText('110 58 24').fields.steps, undefined);
assert.equal(parseConfigText('BPM 110 SWING 58 PATCH B').fields.steps, undefined);
assert.equal(parseSongText('BPM 110 STEPS 12 SONG 122221123').fields.steps, 12);
assert.equal(parseConfigText('SHEET 01 16 STEPS SHEET').fields.steps, undefined);
console.log(`${cases.length} song OCR cases and single-pattern config passed.`);
