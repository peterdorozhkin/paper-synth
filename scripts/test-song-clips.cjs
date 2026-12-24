/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => {
  const js = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  mod._compile(js, filename);
};
const {
  createSeedSong, emptyPattern, cloneSong, sanitizeStoredSong,
  getSongClips, withSongClips, songPlaybackSections, getInstrumentPatterns, MAX_STORED_SONG_CLIPS,
} = require("../src/lib/patterns.ts");
const { emptySamplePattern, defaultSamplePattern } = require("../src/lib/sampler.ts");

// Exercise the data model using existing seed content, without rendering audio.
const seed = createSeedSong();
const fixture = { ...seed, steps: 4, sections: [
  { ...seed.sections[0], steps: 8, sampleSteps: emptySamplePattern() },
  { letter: "2", steps: 32, pattern: emptyPattern(), sampleSteps: defaultSamplePattern() },
  { letter: "3", steps: 16, pattern: emptyPattern() },
], arrangement: ["1", "2", "3", "1"] };
assert.deepEqual(getSongClips(fixture), fixture.arrangement.map(id => ({ drums: id, sampler: id })));
const slots = [
  { drums: "1", sampler: "2" }, { drums: null, sampler: "2" },
  { drums: "1", sampler: null }, { drums: null, sampler: null },
  { drums: "X", sampler: "A" }, { drums: "3", sampler: "3" },
];
const song = withSongClips(fixture, slots);
assert.deepEqual(song.clips, [
  ...slots.slice(0,4),
  { drums: null, sampler: "1" }, slots[5],
]);
assert.deepEqual(song.arrangement, ["1", "2", "1", "1", "1", "3"]);
assert.equal(fixture.clips, undefined);
assert.equal(song.sections, fixture.sections);
const playback = songPlaybackSections(song);
assert.deepEqual(playback.map(slot => [slot.slotIndex, slot.letter, slot.steps]), [
  [0, "1", 8], [1, "", 32], [2, "1", 8], [4, "", 8], [5, "3",16],
]);
assert.equal(playback[0].pattern, fixture.sections[0].pattern);
assert.deepEqual(playback[1].pattern, emptyPattern());
assert.deepEqual(playback[0].sampleSteps, fixture.sections[1].sampleSteps);
assert.deepEqual(playback[2].sampleSteps, emptySamplePattern());
assert.deepEqual(playback[3].sampleSteps, emptySamplePattern());
assert.deepEqual(playback[4].sampleSteps, defaultSamplePattern());
assert.equal(playback.reduce((count, slot) => count + slot.steps, 0), 72);
const restored = sanitizeStoredSong(JSON.parse(JSON.stringify(song)));
assert.deepEqual(restored.clips, song.clips);
assert.deepEqual(restored.arrangement, song.arrangement);
assert.deepEqual(songPlaybackSections(restored), playback);
const copy = cloneSong(song);
assert.deepEqual(copy.clips, song.clips);
copy.clips[0].drums = null;
assert.equal(song.clips[0].drums, "1");
const older = sanitizeStoredSong({...fixture, arrangement: "ABC"});
assert.deepEqual(getSongClips(older), [{drums:"1",sampler:"1"},{drums:"2",sampler:"2"},{drums:"3",sampler:"3"}]);
const long = sanitizeStoredSong({...fixture, arrangement: Array(90).fill("2")});
assert.equal(getSongClips(long).length,90);
assert.equal(withSongClips(long, getSongClips(long)).arrangement.length,90);
const oversized = sanitizeStoredSong({...fixture, clips:Array(MAX_STORED_SONG_CLIPS+1).fill({ drums: "1", sampler: null })});
assert.equal(oversized.clips.length,MAX_STORED_SONG_CLIPS);
const silent = withSongClips(fixture, []);
assert.deepEqual(getSongClips(silent), [{drums:"4",sampler:"5"}]);
assert.deepEqual(songPlaybackSections(silent).map(slot=>[slot.slotIndex,slot.pattern,slot.sampleSteps]), [[0,emptyPattern(),emptySamplePattern()]]);
assert.equal(silent.sections.length,fixture.sections.length+2);
const blank = { drums: null, sampler: null };
const single = withSongClips(fixture, [{ drums: "1", sampler: "1" }, ...Array(7).fill(blank)]);
assert.equal(getSongClips(single).length, 8);
assert.deepEqual(songPlaybackSections(single).map(slot => [slot.slotIndex, slot.steps]), [[0, 8]]);
const scattered = withSongClips(fixture, [
  blank, { drums: null, sampler: "2" }, blank, { drums: "1", sampler: null },
  blank, { drums: "3", sampler: "1" }, blank, blank,
]);
assert.equal(getSongClips(scattered).length,8);
assert.deepEqual(songPlaybackSections(scattered).map(slot => [slot.slotIndex,slot.letter,slot.steps]),[
  [1,"",32],[3,"1",8],[5,"3",16],
]);
assert.deepEqual(songPlaybackSections(scattered)[0].pattern,emptyPattern());
assert.deepEqual(songPlaybackSections(scattered)[1].sampleSteps,emptySamplePattern());
assert.deepEqual(getSongClips(sanitizeStoredSong(JSON.parse(JSON.stringify(scattered)))),scattered.clips);
const allBlank = withSongClips(fixture,Array(8).fill(blank));
assert.equal(getSongClips(allBlank).length,8);
assert.deepEqual(songPlaybackSections(allBlank).map(slot=>slot.slotIndex),[0]);
const damaged = sanitizeStoredSong({...fixture, clips:[null,{drums:"missing",sampler:"2"},{drums:1,sampler:"X"}]});
assert.deepEqual(damaged.clips, [{drums:null,sampler:null},{drums:"4",sampler:"2"},{drums:null,sampler:null}]);
console.log("Song clips: legacy dual-lane migration, independent rests, skipped empty slots with physical indices, one-slot loop, round-trip storage, clone and bounded legacy chains passed.");
const { DrumEngine } = require("../src/lib/audio.ts");
const engine = new DrumEngine({ song: [] }, () => {});
engine.ensure = async () => { throw new Error("Audio initialization must not run for empty song"); };
engine.ctx = { currentTime: 0 };
engine.playing = true;
engine.scheduleStep = () => { throw new Error("An empty arrangement scheduled a stale pattern"); };
engine.schedulerTick();
assert.equal(engine.isPlaying,false);

(async () => {
  await engine.play();
  assert.equal(engine.isPlaying,false);

  console.log("Low-level empty engine: no playback or audio initialization.");
})().catch(err => { console.error(err); process.exitCode = 1; });

// The instrument shelf is tied to occupied Mix references, not source bank.
const shelfSong=withSongClips(fixture,[{drums:"2",sampler:"1"},{drums:"1",sampler:"3"},{drums:"2",sampler:null}]);
assert.deepEqual(getInstrumentPatterns(shelfSong,"drums").map(p=>p.letter),["2","1"]);
const removed=withSongClips(shelfSong,[{drums:null,sampler:"1"},{drums:"1",sampler:"3"},{drums:null,sampler:null}]);
assert.deepEqual(getInstrumentPatterns(removed,"drums").map(p=>p.letter),["1"]);
assert.deepEqual(getInstrumentPatterns(removed,"sampler").map(p=>p.letter),["1","3"]);
const noDrums=withSongClips(removed,[{drums:null,sampler:"1"},{drums:null,sampler:"3"}]);
assert.deepEqual(getInstrumentPatterns(noDrums,"drums").map(p=>p.letter),["4"]);
assert.deepEqual(getInstrumentPatterns(noDrums,"drums")[0].pattern,emptyPattern());
assert.equal(noDrums.sections.length,removed.sections.length+1);
assert.deepEqual(getInstrumentPatterns(noDrums,"sampler").map(p=>p.letter),["1","3"]);
assert.deepEqual(getSongClips(sanitizeStoredSong(JSON.parse(JSON.stringify(noDrums)))),noDrums.clips);
// Scanner-style independent lane references preserve the complete handwritten order.
const scanStyle=withSongClips(fixture,[{drums:"2",sampler:null},{drums:"1",sampler:null},{drums:"2",sampler:null}]);
assert.deepEqual(scanStyle.clips.map(slot=>slot.drums),["2","1","2"]);
assert.equal(scanStyle.clips[0].sampler,"4");
assert.deepEqual(scanStyle.sections.at(-1).sampleSteps,emptySamplePattern());
assert.equal(getInstrumentPatterns(createSeedSong(),"drums").length,1);
assert.equal(getInstrumentPatterns(createSeedSong(),"sampler").length,1);
console.log("Instrument shelves reflect unique placed clips in playback order; deleting last occurrence replaces it with a new silent source without touching other lane.");

// Live deletion changes the mapped physical slot, never the running clock.
// No AudioContext or sample triggers are used in this structural check.
const runningSections=songPlaybackSections(scattered);
const running=new DrumEngine({song:runningSections},()=>{});
running.playing=true;running.songIndex=1;running.songStep=3;running.nextStepTime=42;
running.setData({song:runningSections.slice(1)});
assert.equal(running.isPlaying,true);assert.equal(running.songIndex,0);assert.equal(running.songStep,3);assert.equal(running.nextStepTime,42);
running.setData({song:runningSections.slice(2)});
assert.equal(running.isPlaying,true);assert.equal(running.songIndex,0);assert.equal(running.songStep,0);assert.equal(running.nextStepTime,42);
console.log("Live deletion preserves transport clock and current position, or advances to the next surviving physical slot.");
