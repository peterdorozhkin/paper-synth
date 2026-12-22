/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
const { renderDustGrain } = require('../src/lib/dust.ts');
const rms = (data, start, end) => Math.sqrt(data.slice(start, end).reduce((sum, x) => sum + x*x, 0) / (end-start));
for (const [center, decay] of [[1120,.46],[1850,.3],[840,.58]]) {
  const rate=48000;
  const samples = renderDustGrain(rate, center, decay);
  assert.ok(samples.every(x => Number.isFinite(x) && Math.abs(x) <= .781));
  const attack=rms(samples,0,Math.floor(rate*.025));
  const texture=rms(samples,Math.floor(rate*.11),Math.floor(rate*.25));
  const tail=rms(samples,samples.length-2400,samples.length);
  assert.ok(attack>.025 && texture>.004 && tail<texture);
  assert.ok(Math.abs(samples[0])<0.001 && Math.abs(samples.at(-1))<.001);
  console.log(`DUST ${center}Hz: ${Math.round(samples.length/rate*1000)}ms, attack ${attack.toFixed(3)}, tonal texture ${texture.toFixed(3)}, tail ${tail.toFixed(4)}`);
}
