/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
const { renderTomFx } = require('../src/lib/dust.ts');
const rms = (data, start, end) => Math.sqrt(data.slice(start, end).reduce((sum, x) => sum + x*x, 0) / (end-start));
for (const [center, decay] of [[105,.43],[142,.29],[82,.53]]) {
  const rate=48000;
  const samples = renderTomFx(rate, center, decay);
  assert.ok(samples.every(x => Number.isFinite(x) && Math.abs(x) <= .781));
  const attack=rms(samples,0,Math.floor(rate*.025));
  const texture=rms(samples,Math.floor(rate*.11),Math.floor(rate*.25));
  const tail=rms(samples,samples.length-2400,samples.length);
  assert.ok(attack>.025 && texture>.004 && tail<texture);
  const period=Math.round(rate/center);
  let best=0;
  for(let lag=Math.round(period*.8);lag<=Math.round(period*1.2);lag++){
    let xy=0,xx=0,yy=0;
    for(let i=Math.round(rate*.22);i<Math.round(rate*.32);i++){const x=samples[i],y=samples[i+lag];xy+=x*y;xx+=x*x;yy+=y*y;}
    best=Math.max(best,xy/Math.sqrt(xx*yy));
  }
  assert.ok(best>.6, "late body should resonate at the tom fundamental");
  assert.ok(Math.abs(samples[0])<0.001 && Math.abs(samples.at(-1))<.001);
  console.log(`TOM FX ${center}Hz: ${Math.round(samples.length/rate*1000)}ms, attack ${attack.toFixed(3)}, tonal texture ${texture.toFixed(3)}, tail ${tail.toFixed(4)}`);
}
