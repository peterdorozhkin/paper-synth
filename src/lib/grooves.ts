import { clonePattern, createSeedPage, defaultTrackSettings, emptyMutes, patternFromSteps, sanitizeStoredPage, sanitizeStoredSong, type StepMap } from "./patterns";
import { KITS, TRACK_IDS, type KitId, type MuteMap, type Page, type Pattern, type Song, type TrackId } from "./types";

type Range = [number, number];
type Groove = {
  title: string;
  kit: KitId;
  bpm: Range;
  swing: Range;
  steps: 16 | 32;
  anchor: StepMap;
  ghosts: StepMap;
  drive: number;
  space: number;
};

// Original rhythmic skeletons: off-grid-feeling syncopation, short ghost
// hits, negative space, broken hats and occasional second-bar variations.
const GROOVES: Groove[] = [
  { title: "Night Bus", kit: "dust", bpm: [122, 138], swing: [55, 62], steps: 16,
    anchor: { kick: [0, 7, 10], snare: [4, 12], hat: [2, 6, 9, 14], rim: [3, 11], dust: [0] },
    ghosts: { kick: [3, 14], snare: [15], clap: [4, 12], hat: [1, 5, 11, 13, 15], open: [6, 14], rim: [8, 15], dust: [10] }, drive: .18, space: .71 },
  { title: "Glass Circuit", kit: "glass", bpm: [108, 132], swing: [50, 56], steps: 32,
    anchor: { kick: [0, 5, 11], snare: [4, 12], hat: [0, 3, 6, 10, 13], rim: [2, 9, 15], tom: [7] },
    ghosts: { kick: [3, 14], snare: [7, 15], clap: [12], hat: [1, 5, 8, 11, 15], open: [6, 14], rim: [5, 12], tom: [14], dust: [0, 8] }, drive: .29, space: .42 },
  { title: "Radio Ghost", kit: "rain", bpm: [74, 92], swing: [53, 61], steps: 16,
    anchor: { kick: [0, 6, 11], snare: [8], hat: [2, 5, 10, 14], rim: [3, 13], dust: [0, 12] },
    ghosts: { kick: [14], snare: [15], clap: [8], hat: [1, 7, 11, 15], rim: [7], tom: [5, 14], open: [6, 14] }, drive: .11, space: .75 },
  { title: "Paper Static", kit: "glass", bpm: [126, 158], swing: [50, 55], steps: 32,
    anchor: { kick: [0, 3, 8, 11], snare: [4, 10, 13], hat: [1, 4, 7, 9, 12, 14], rim: [6, 15], tom: [5] },
    ghosts: { kick: [6, 15], snare: [2, 15], clap: [10], hat: [2, 3, 8, 11, 15], open: [3, 13], rim: [0, 9, 11], tom: [12], dust: [7, 15] }, drive: .32, space: .35 },
  { title: "Soft Signal", kit: "rain", bpm: [96, 116], swing: [51, 58], steps: 16,
    anchor: { kick: [0, 9], snare: [4, 12], hat: [3, 7, 11, 15], rim: [5, 14], dust: [0] },
    ghosts: { kick: [6, 13], clap: [12], hat: [2, 6, 10, 14], open: [7], rim: [1, 10], tom: [8, 15], dust: [11] }, drive: .14, space: .66 },
  { title: "Broken Lantern", kit: "dust", bpm: [82, 105], swing: [56, 65], steps: 32,
    anchor: { kick: [0, 5, 10], snare: [4, 12], hat: [2, 4, 7, 10, 14], rim: [9], dust: [0, 13] },
    ghosts: { kick: [7, 15], snare: [3, 15], clap: [4, 12], hat: [1, 3, 8, 11, 13, 15], open: [6, 14], rim: [3, 11, 15], tom: [8] }, drive: .21, space: .61 },
];

function between([min, max]: Range, random: () => number) {
  return min + Math.floor(random() * (max - min + 1));
}

function buildPattern(style: Groove, random: () => number): Pattern {
  const hits: StepMap = {};
  for (const track of TRACK_IDS) {
    hits[track] = [];
    for (let bar = 0; bar < style.steps / 16; bar++) {
      const shift = bar * 16;
      hits[track]!.push(...(style.anchor[track] ?? []).map(n => n + shift));
      const chance = track === "hat" || track === "rim" ? .43 : .26;
      hits[track]!.push(...(style.ghosts[track] ?? []).filter(() => random() < chance).map(n => n + shift));
    }
  }
  return patternFromSteps(hits, style.steps);
}

function varyEnding(pattern: Pattern, style: Groove, random: () => number): Pattern {
  const varied = clonePattern(pattern);
  const start = style.steps - 16;
  const choices: TrackId[] = ["hat", "rim", "tom", "dust", "open"];
  const track = choices[Math.floor(random() * choices.length)];
  const step = start + [7, 11, 14, 15][Math.floor(random() * 4)];
  varied[track][step] = !varied[track][step];
  return varied;
}

/** Generate only after client hydration; keep SSR deterministic. */
export function createStarterGroove(previousTitle?: string | string[], random = Math.random, now = Date.now()): { page: Page; song: Song } {
  const previousTitles = Array.isArray(previousTitle) ? previousTitle : [previousTitle];
  const choices = GROOVES.filter(style => !previousTitles.includes(style.title));
  const style = choices[Math.floor(random() * choices.length)];
  const pattern = buildPattern(style, random);
  const kit = KITS[style.kit];
  const settings = defaultTrackSettings();
  settings.hat = { ...settings.hat, level: .4, pan: -.18 };
  settings.open = { ...settings.open, level: .37, pan: .23 };
  settings.rim = { ...settings.rim, level: .44, tune: random() * .5 - .25, pan: .28 };
  settings.dust = { ...settings.dust, level: .56, tune: -.08, decay: .05 };
  settings.tom = { ...settings.tom, level: .47, tune: -.15 };
  const bpm = between(style.bpm, random);
  const swing = between(style.swing, random);
  const page: Page = {
    ...createSeedPage(), title: style.title, kit: kit.id, bpm, swing, steps: style.steps,
    pattern, trackSettings: settings, drive: style.drive, space: style.space,
    source: "seed", createdAt: now, updatedAt: now,
  };
  // Each song has a main groove, a ghost-hit variation, and a contrasting
  // break/fill. Its structure is selected independently rather than repeating
  // the same fixed four bars on every visit.
  const variation = varyEnding(pattern, style, random);
  const fill = varyEnding(variation, style, random);
  const breakStep = style.steps - 16 + (random() < .5 ? 10 : 14);
  fill.kick[breakStep] = !fill.kick[breakStep];
  const arrangements = [
    ["1", "1", "2", "1", "1", "2", "3", "1"],
    ["1", "2", "1", "2", "3", "3", "2", "1"],
    ["1", "1", "2", "3", "1", "2", "3", "1"],
    ["1", "2", "2", "1", "3", "1", "2", "1"],
    ["1", "1", "1", "2", "3", "2", "1", "3"],
  ];
  const arrangement = arrangements[Math.floor(random() * arrangements.length)];
  return {
    page,
    song: {
      id: "song-01", title: style.title, bpm, swing, steps: style.steps, kit: kit.id,
      sections: [
        { letter: "1", steps: style.steps, pattern: clonePattern(pattern) },
        { letter: "2", steps: style.steps, pattern: variation },
        { letter: "3", steps: style.steps, pattern: fill },
      ],
      arrangement, source: "seed", createdAt: now, updatedAt: now,
    },
  };
}

/** Identify scanned, opened or edited work before replacing a starter. */
export function isUserDraft(entry: Page | Song | null): boolean {
  return Boolean(entry && (entry.source !== "seed" || entry.updatedAt !== entry.createdAt));
}

const PREVIOUS_DRAFT_KEY = "papersynth.previous-live-draft.v1";
export type PreviousLiveDraft = { page: Page; mutes: MuteMap };

/** Retain the last unsaved LIVE drawing separately from the saved collection. */
export function preserveLiveDraft(storage: Pick<Storage, "setItem">, page: Page, mutes: MuteMap) {
  if (isUserDraft(page)) storage.setItem(PREVIOUS_DRAFT_KEY, JSON.stringify({ page, mutes }));
}

export function readPreviousLiveDraft(storage: Pick<Storage, "getItem">): PreviousLiveDraft | null {
  try {
    const value = JSON.parse(storage.getItem(PREVIOUS_DRAFT_KEY) ?? "null");
    const page = sanitizeStoredPage(value?.page);
    if (!page) return null;
    const mutes = emptyMutes();
    for (const id of TRACK_IDS) mutes[id] = value?.mutes?.[id] === true;
    return { page, mutes };
  } catch { return null; }
}

const PREVIOUS_SONG_KEY = "papersynth.previous-song-draft.v1";
export type PreviousSongDraft = { page: Page; song: Song; mutes: MuteMap };

/** A song draft includes the mixer/voice settings from its companion page. */
export function preserveSongDraft(storage: Pick<Storage, "setItem">, page: Page, song: Song, mutes: MuteMap) {
  if (isUserDraft(song)) storage.setItem(PREVIOUS_SONG_KEY, JSON.stringify({ page, song, mutes }));
}

export function readPreviousSongDraft(storage: Pick<Storage, "getItem">): PreviousSongDraft | null {
  try {
    const value = JSON.parse(storage.getItem(PREVIOUS_SONG_KEY) ?? "null");
    const page = sanitizeStoredPage(value?.page);
    const song = sanitizeStoredSong(value?.song);
    if (!page || !song) return null;
    const mutes = emptyMutes();
    for (const id of TRACK_IDS) mutes[id] = value?.mutes?.[id] === true;
    return { page, song, mutes };
  } catch { return null; }
}
