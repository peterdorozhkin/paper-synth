/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
require.extensions['.ts'] = (mod, filename) => {
  const js = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  mod._compile(js, filename);
};
const { createStarterGroove, isUserDraft } = require('../src/lib/grooves.ts');
const { sanitizeStoredPage, sanitizeStoredSong, countActive, createSeedPage } = require('../src/lib/patterns.ts');
const { TRACK_IDS } = require('../src/lib/types.ts');
const rng = (state) => () => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state / 4294967296;
};
const names = new Set(), fingerprints = new Set(), arrangements = new Set();
let prev;
for (let i = 0; i < 500; i++) {
  const { page, song } = createStarterGroove(prev, rng(i * 1237 + 7), 1000 + i);
  assert.notEqual(page.title, prev);
  prev = page.title;
  names.add(page.title);
  fingerprints.add(JSON.stringify(page.pattern));
  assert.ok(page.pattern.dust.every(hit => !hit));
  assert.ok(song.sections.every(section => section.pattern.dust.every(hit => !hit)));
  assert.ok(page.bpm >= 50 && page.bpm <= 180);
  assert.ok(page.swing >= 50 && page.swing <= 75);
  assert.ok([16,32].includes(page.steps));
  assert.ok(countActive(page.pattern,page.steps) >= 8);
  for (const track of TRACK_IDS) {
    assert.equal(page.pattern[track].length,64);
    assert.ok(page.pattern[track].slice(page.steps).every(hit => !hit));
  }
  assert.equal(song.sections.length, 3);
  assert.notDeepEqual(song.sections[0].pattern, song.sections[1].pattern);
  assert.notDeepEqual(song.sections[0].pattern, song.sections[2].pattern);
  assert.notDeepEqual(song.sections[1].pattern, song.sections[2].pattern);
  assert.equal(song.arrangement.length,8);
  assert.equal(new Set(song.arrangement).size,3);
  arrangements.add(song.arrangement.join(""));
  assert.equal(song.sections[0].pattern.kick[0], true);
  assert.deepEqual(song.sections[0].pattern, page.pattern);
  assert.ok(song.arrangement.every(n => song.sections.some(s => s.letter === n)));
  assert.equal(isUserDraft(sanitizeStoredPage(JSON.parse(JSON.stringify(page)))), false);
  assert.equal(isUserDraft(sanitizeStoredSong(JSON.parse(JSON.stringify(song)))), false);
  assert.equal(isUserDraft(sanitizeStoredPage({...page, source:'manual'})), true);
  assert.equal(isUserDraft(sanitizeStoredPage({...page, source:'scan'})), true);
  assert.equal(isUserDraft(sanitizeStoredSong({...song, source:'manual'})), true);
  assert.equal(isUserDraft(sanitizeStoredPage({...page, updatedAt:page.createdAt+1})), true);
}
assert.equal(isUserDraft(createSeedPage()), false);
assert.equal(names.size,6);
assert.ok(fingerprints.size > 450);
assert.ok(arrangements.size >= 4);
console.log(`Passed: 500 fresh grooves, ${names.size} families, ${fingerprints.size} unique patterns; drafts survive storage.`);
const { preserveLiveDraft, readPreviousLiveDraft } = require('../src/lib/grooves.ts');
const storage = new Map();
const mockStorage={setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)??null};
const first=createStarterGroove(undefined,rng(11),1000).page;
const mutes=Object.fromEntries(TRACK_IDS.map(id=>[id,id==='dust']));
const draft={...first, title:'My editable beat',source:'manual'};
preserveLiveDraft(mockStorage,draft,mutes);
const next=createStarterGroove(first.title,rng(12),2000).page;
assert.notEqual(first.title,next.title);
preserveLiveDraft(mockStorage,next,mutes);
assert.equal(readPreviousLiveDraft(mockStorage).page.title,draft.title);
assert.equal(readPreviousLiveDraft(mockStorage).mutes.dust,true);
assert.deepEqual(readPreviousLiveDraft(mockStorage).page.pattern,draft.pattern);
console.log('Previous unsaved LIVE beat retained through subsequent fresh grooves.');

const { preserveSongDraft, readPreviousSongDraft } = require('../src/lib/grooves.ts');
const original = createStarterGroove(first.title, rng(31), 3000);
const editedSong = {...original.song,title:'My song',source:'manual',arrangement:['1','3','2','3']};
preserveSongDraft(mockStorage,original.page,editedSong,mutes);
const freshSong = createStarterGroove([original.page.title,editedSong.title],rng(32),4000);
assert.notEqual(freshSong.song.title,original.page.title);
preserveSongDraft(mockStorage,freshSong.page,freshSong.song,mutes);
assert.deepEqual(readPreviousSongDraft(mockStorage).song.arrangement,editedSong.arrangement);
assert.equal(readPreviousSongDraft(mockStorage).song.title,'My song');
assert.deepEqual(readPreviousSongDraft(mockStorage).page.trackSettings,original.page.trackSettings);
assert.equal(readPreviousSongDraft(mockStorage).mutes.dust,true);
console.log('Previous SONG draft retained, three distinct variations and five arrangements.');
