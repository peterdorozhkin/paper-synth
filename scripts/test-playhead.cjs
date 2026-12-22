/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (mod, filename) => {
  const js = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  mod._compile(js, filename);
};
const { DrumEngine } = require('../src/lib/audio.ts');
const engine = new DrumEngine({}, () => {});
const sample = (time, step, progress) => {
  engine.ctx.currentTime = time;
  const got = engine.getPlaybackCursor();
  assert.equal(got.step, step);
  assert.ok(Math.abs(got.progress - progress) < 0.00001, `${time}: ${got.progress}`);
};
assert.equal(engine.getPlaybackCursor(), null);
engine.playing = true;
engine.ctx = { currentTime: 0 };
engine.lastUiEvent = { step: 0, time: 1, endTime: 1.18 };
engine.uiQueue = [{ step: 1, time: 1.18, endTime: 1.25 }, { step: 2, time: 1.25, endTime: 1.43 }];
sample(1,0,0);
sample(1.045,0,.25);
sample(1.09,0,.5);
sample(1.135,0,.75);
sample(1.18,1,0);
sample(1.215,1,.5);
sample(1.25,2,0);
sample(1.34,2,.5);
engine.lastUiEvent = { step: 15, time: 2, endTime: 2.08 };
engine.uiQueue = [{ step: 0, time: 2.08, endTime: 2.25 }];
sample(2.04,15,.5);
sample(2.08,0,0);
engine.playing = false;
assert.equal(engine.getPlaybackCursor(),null);
console.log('Audio-clock playhead: continuous progress, swing durations, loop wrap and stop passed.');
// A suspended tab may resume minutes later. Skip old events without rendering
// a backlog of drum nodes or losing the modulo position in a song.
const backlog = new DrumEngine({ bpm: 120, steps: 16, pattern: {} }, () => {});
backlog.playing = true;
backlog.ctx = { currentTime: 100 };
backlog.nextStepTime = 0;
const scheduled = [];
backlog.scheduleStep = (step, time, pattern, steps, section) => scheduled.push({step,time,section});
backlog.schedulerTick();
assert.ok(scheduled.length <= 2);
assert.equal(scheduled[0].step, 800 % 16);
assert.ok(scheduled[0].time >= 100);
const song = new DrumEngine({ bpm: 120, song: [{steps: 12, pattern: {}}, {steps: 16, pattern: {}}] }, () => {});
song.playing = true;
song.ctx = { currentTime: 100 };
song.nextStepTime = 0;
const songScheduled = [];
song.scheduleStep = (step, time, pattern, steps, section) => songScheduled.push({step,time,section});
song.schedulerTick();
assert.ok(songScheduled.length <= 2);
assert.equal(songScheduled[0].section,1);
assert.equal(songScheduled[0].step, 800 % 28 - 12);
console.log('Suspended-tab playback: no burst of missed beats, arrangement position retained.');
