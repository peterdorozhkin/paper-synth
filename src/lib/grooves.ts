import { clonePattern, createSeedPage, defaultTrackSettings, emptyMutes, patternFromSteps, sanitizeStoredPage, sanitizeStoredSong, type StepMap } from "./patterns";
import { KITS, TRACK_IDS, type BaseKitId, type MuteMap, type Page, type Pattern, type Song, type TrackId } from "./types";

type Range = [number, number];
type Groove = {
  kit: BaseKitId;
  bpm: Range;
  swing: Range;
  steps: 8 | 16 | 32;
  anchor: StepMap;
  ghosts: StepMap;
  drive: number;
  space: number;
};

// Original rhythmic skeletons: off-grid-feeling syncopation, short ghost
// hits, negative space, broken hats and occasional second-bar variations.
const GROOVES: Groove[] = [
  { kit: "dust", bpm: [110, 132], swing: [55, 62], steps: 8,
    anchor: { kick: [0, 5], snare: [4], hat: [2, 6], rim: [7] },
    ghosts: { kick: [3, 7], snare: [1], clap: [4], hat: [0, 1, 3, 5, 7], open: [2, 6], rim: [1, 3], tom: [6] }, drive: .23, space: .48 },
  { kit: "glass", bpm: [118, 148], swing: [50, 54], steps: 8,
    anchor: { kick: [0, 3], clap: [4], hat: [1, 5, 7], tom: [6] },
    ghosts: { kick: [2, 6], snare: [4, 7], clap: [2], hat: [0, 2, 4, 6], open: [3, 7], rim: [1, 5], tom: [3] }, drive: .28, space: .32 },
  { kit: "dust", bpm: [122, 138], swing: [55, 62], steps: 16,
    anchor: { kick: [0, 7, 10], snare: [4, 12], hat: [2, 6, 9, 14], rim: [3, 11] },
    ghosts: { kick: [3, 14], snare: [15], clap: [4, 12], hat: [1, 5, 11, 13, 15], open: [6, 14], rim: [8, 15] }, drive: .18, space: .71 },
  { kit: "glass", bpm: [108, 132], swing: [50, 56], steps: 32,
    anchor: { kick: [0, 5, 11], snare: [4, 12], hat: [0, 3, 6, 10, 13], rim: [2, 9, 15], tom: [7] },
    ghosts: { kick: [3, 14], snare: [7, 15], clap: [12], hat: [1, 5, 8, 11, 15], open: [6, 14], rim: [5, 12], tom: [14] }, drive: .29, space: .42 },
  { kit: "rain", bpm: [74, 92], swing: [53, 61], steps: 16,
    anchor: { kick: [0, 6, 11], snare: [8], hat: [2, 5, 10, 14], rim: [3, 13] },
    ghosts: { kick: [14], snare: [15], clap: [8], hat: [1, 7, 11, 15], rim: [7], tom: [5, 14], open: [6, 14] }, drive: .11, space: .75 },
  { kit: "glass", bpm: [126, 158], swing: [50, 55], steps: 32,
    anchor: { kick: [0, 3, 8, 11], snare: [4, 10, 13], hat: [1, 4, 7, 9, 12, 14], rim: [6, 15], tom: [5] },
    ghosts: { kick: [6, 15], snare: [2, 15], clap: [10], hat: [2, 3, 8, 11, 15], open: [3, 13], rim: [0, 9, 11], tom: [12] }, drive: .32, space: .35 },
  { kit: "rain", bpm: [96, 116], swing: [51, 58], steps: 16,
    anchor: { kick: [0, 9], snare: [4, 12], hat: [3, 7, 11, 15], rim: [5, 14] },
    ghosts: { kick: [6, 13], clap: [12], hat: [2, 6, 10, 14], open: [7], rim: [1, 10], tom: [8, 15] }, drive: .14, space: .66 },
  { kit: "dust", bpm: [82, 105], swing: [56, 65], steps: 32,
    anchor: { kick: [0, 5, 10], snare: [4, 12], hat: [2, 4, 7, 10, 14], rim: [9] },
    ghosts: { kick: [7, 15], snare: [3, 15], clap: [4, 12], hat: [1, 3, 8, 11, 13, 15], open: [6, 14], rim: [3, 11, 15], tom: [8] }, drive: .21, space: .61 },
];

function between([min, max]: Range, random: () => number) {
  return min + Math.floor(random() * (max - min + 1));
}

function buildPattern(style: Groove, random: () => number): Pattern {
  const hits: StepMap = {};
  for (const track of TRACK_IDS) {
    if (track === "dust") continue; // TOM FX is a manual accent voice only.
    hits[track] = [];
    for (let shift = 0; shift < style.steps; shift += 16) {
      hits[track]!.push(...(style.anchor[track] ?? []).map(n => n + shift));
      const chance = track === "hat" || track === "rim" ? .43 : .26;
      hits[track]!.push(...(style.ghosts[track] ?? []).filter(() => random() < chance).map(n => n + shift));
    }
  }
  return patternFromSteps(hits, style.steps);
}

function varyEnding(pattern: Pattern, style: Groove, random: () => number): Pattern {
  const varied = clonePattern(pattern);
  const offsets = style.steps === 8 ? [5, 3, 2, 1] : [9, 5, 2, 1];
  const choices: TrackId[] = ["hat", "rim", "tom", "open"];
  const track = choices[Math.floor(random() * choices.length)];
  const step = style.steps - offsets[Math.floor(random() * offsets.length)];
  varied[track][step] = !varied[track][step];
  return varied;
}

const vocabulary = {
  dust: {
    texture: "Pirate Hollow Sub Low Rust Tape Dub Feral Concrete Loose Static Half".split(" "),
    pulse: "Relay Shift Echo Cut Swing Step Drift Pressure Wire Roll Motor Hiss".split(" "),
    places: ["the Flyover", "the Night Bus", "the Estate", "the Ring Road", "the Yard", "the Underpass", "the Last Train", "the Canal"],
  },
  glass: {
    texture: "Phase Split Chrome Micro Cold Twin Quartz Dry Binary Mono Zero Tilt".split(" "),
    pulse: "Fold Grid Lock Index Flux Gate Splice Servo Mesh Array Pulse Latch".split(" "),
    places: ["the Array", "Room 12", "the Terminal", "the Glasshouse", "the Tower", "the Lab", "Sector 9", "the Exchange"],
  },
  rain: {
    texture: "Pale Distant Soft Blue Salt Slow Ghost Night Faint Lost Warm Grey".split(" "),
    pulse: "Bloom Trace Wash Return Tide Loop Vapour Flutter Fade Shimmer Wake Delay".split(" "),
    places: ["the Pier", "the Coast", "the Reservoir", "the Harbour", "the Floodplain", "the Island", "the Ferry", "the Seawall"],
  },
};

function grooveTitles(kit: BaseKitId, previous: (string | undefined)[], random: () => number) {
  const { texture, pulse, places } = vocabulary[kit];
  const pick = (items: string[]) => items[Math.floor(random() * items.length)];
  // Walk the combinations on collision, even with a constant random source.
  function choose(first: string[], last: string[]) {
    const start = Math.floor(random() * first.length * last.length);
    for (let i = 0; i < first.length * last.length; i++) {
      const n = (start + i) % (first.length * last.length);
      const title = first[Math.floor(n / last.length)] + " " + last[n % last.length];
      if (!previous.includes(title)) return title;
    }
    return pick(first) + " " + pick(last);
  }
  return {
    pattern: choose(texture, pulse),
    song: choose(["After Hours at", "No Signal from", "Lights over", "Last Call from",
      "Rain on", "Someone at", "Leaving", "Voices from", "Static from", "Back to",
      "A Tape from", "Dawn at", "Silence at", "Beyond", "Notes from", "Fog over"], places),
  };
}

/** Generate only after client hydration; keep SSR deterministic. */
export function createStarterGroove(previousTitle?: string | string[], random = Math.random, now = Date.now()): { page: Page; song: Song } {
  const previousTitles = Array.isArray(previousTitle) ? previousTitle : [previousTitle];
  // Favour a full 16-step bar, with longer variations and an occasional short loop.
  const roll = random();
  const steps = roll < .10 ? 8 : roll < .70 ? 16 : 32;
  const styles = GROOVES.filter(groove => groove.steps === steps);
  const position = steps === 8 ? roll / .10 : steps === 16 ? (roll - .10) / .60 : (roll - .70) / .30;
  const style = styles[Math.min(styles.length - 1, Math.floor(position * styles.length))];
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
  const titles = grooveTitles(style.kit, previousTitles, random);
  const page: Page = {
    ...createSeedPage(), title: titles.pattern, kit: kit.id, bpm, swing, steps: style.steps,
    pattern, trackSettings: settings, drive: style.drive, space: style.space,
    source: "seed", createdAt: now, updatedAt: now,
  };
  // Each song has a main groove, a ghost-hit variation, and a contrasting
  // break/fill. Its structure is selected independently rather than repeating
  // the same fixed four bars on every visit.
  const variation = varyEnding(pattern, style, random);
  const fill = varyEnding(variation, style, random);
  const breakStep = style.steps - (random() < .5 ? 6 : 2);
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
      id: "song-01", title: titles.song, bpm, swing, steps: style.steps, kit: kit.id,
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
