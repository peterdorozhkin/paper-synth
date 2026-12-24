import { emptySamplePattern, samplePatternFor, sanitizeSamplePattern } from "./sampler";
import type { EngineSongSection } from "./audio";
import {
  KITS,
  MAX_STEPS, MAX_PATTERN_SOURCES, PATTERN_IDS,
  TRACKS,
  TRACK_IDS,
  letterForIndex,
  type KitId,
  type ClipLane,
  type MuteMap,
  type Page,
  type Pattern,
  type ScanConfig,
  type ScanSong,
  type Song,
  type SongClip,
  type SongSection,
  type TrackId,
  type TrackSettings,
  type TrackSettingsMap,
} from "./types";

export type StepMap = Partial<Record<TrackId, number[]>>;

export function emptyPattern(): Pattern {
  return TRACK_IDS.reduce((acc, id) => {
    acc[id] = new Array<boolean>(MAX_STEPS).fill(false);
    return acc;
  }, {} as Pattern);
}

export function patternFromSteps(stepMap: StepMap, steps = MAX_STEPS): Pattern {
  const pattern = emptyPattern();
  for (const track of TRACK_IDS) {
    for (const step of stepMap[track] ?? []) {
      if (step >= 0 && step < Math.min(steps, MAX_STEPS)) {
        pattern[track][step] = true;
      }
    }
  }
  return pattern;
}

export function clonePattern(pattern: Pattern): Pattern {
  return TRACK_IDS.reduce((acc, id) => {
    acc[id] = [...(pattern[id] ?? new Array<boolean>(MAX_STEPS).fill(false))].slice(0, MAX_STEPS);
    while (acc[id].length < MAX_STEPS) acc[id].push(false);
    return acc;
  }, {} as Pattern);
}

/** Converts the scanner's 8 x steps matrix into the 64-step internal pattern. */
export function patternFromMatrix(matrix: boolean[][], steps: number): Pattern {
  const pattern = emptyPattern();
  TRACK_IDS.forEach((id, row) => {
    for (let step = 0; step < Math.min(steps, MAX_STEPS); step += 1) {
      pattern[id][step] = Boolean(matrix[row]?.[step]);
    }
  });
  return pattern;
}

export function matrixFromPattern(pattern: Pattern, steps: number): boolean[][] {
  return TRACK_IDS.map((id) => pattern[id].slice(0, steps));
}

export function defaultTrackSettings(kit?: KitId): TrackSettingsMap {
  const levels: Record<TrackId, number> = {
    kick: 0.9,
    snare: 0.78,
    clap: 0.68,
    hat: 0.56,
    open: 0.52,
    rim: 0.56,
    tom: 0.7,
    dust: 0.6,
  };

  // These are reusable knob snapshots for the existing voices, not rendered music.
  const presets: Partial<Record<KitId, Partial<Record<TrackId, Partial<TrackSettings>>>>> = {
    tunnel: {
      kick: { level: .94, tune: -.18 }, snare: { level: .76, decay: -.28 },
      clap: { level: .56, decay: -.3, pan: -.12 }, hat: { level: .5, decay: -.22, pan: .18 },
      open: { level: .44, decay: -.32, pan: -.16 }, rim: { level: .5, tune: -.3 },
      tom: { level: .65, tune: -.24 }, dust: { level: .5, decay: -.2 },
    },
    chrome: {
      kick: { level: .87, decay: -.2 }, snare: { tune: .18, decay: -.36 },
      clap: { level: .61, pan: .18, decay: -.18 }, hat: { level: .62, pan: -.2, tune: .24 },
      open: { level: .46, pan: .26, decay: -.25 }, rim: { level: .67, tune: .32, pan: -.12 },
      tom: { decay: -.36, tune: .2 }, dust: { level: .48, decay: -.15 },
    },
    hush: {
      kick: { level: .86, tune: -.15 }, snare: { level: .63, tune: -.18, decay: .24 },
      clap: { level: .52, pan: -.26, decay: .28 }, hat: { level: .44, pan: .3, tune: -.2 },
      open: { level: .49, pan: -.32, decay: .44 }, rim: { level: .45, tune: -.28, pan: .35 },
      tom: { level: .63, tune: -.2, decay: .16 }, dust: { level: .43, decay: .25 },
    },
  };
  return TRACK_IDS.reduce((acc, id) => {
    acc[id] = { level: levels[id], tune: 0, decay: 0, pan: 0, ...presets[kit ?? "dust"]?.[id] };
    return acc;
  }, {} as TrackSettingsMap);
}

export function cloneTrackSettings(settings: TrackSettingsMap): TrackSettingsMap {
  return TRACK_IDS.reduce((acc, id) => {
    acc[id] = { ...(settings[id] ?? { level: 0.7, tune: 0, decay: 0, pan: 0 }) };
    return acc;
  }, {} as TrackSettingsMap);
}

export function emptyMutes(): MuteMap {
  return TRACK_IDS.reduce((acc, id) => {
    acc[id] = false;
    return acc;
  }, {} as MuteMap);
}

export function countActive(pattern: Pattern, steps: number): number {
  return TRACK_IDS.reduce(
    (sum, id) => sum + pattern[id].slice(0, steps).filter(Boolean).length,
    0,
  );
}

export function settingsForTrack(
  settings: TrackSettingsMap,
  id: TrackId,
): TrackSettings {
  return settings[id] ?? { level: 0.7, tune: 0, decay: 0, pan: 0 };
}

export function isTrackId(value: string): value is TrackId {
  return (TRACK_IDS as string[]).includes(value);
}

export const TRACK_COUNT = TRACKS.length;

const seedTime = Date.UTC(2026, 11, 1, 12, 0, 0);

function makePage(
  title: string,
  kit: KitId,
  stepMap: StepMap,
  steps = 16,
): Page {
  const profile = KITS[kit];
  return {
    id: "page-01",
    number: 1,
    title,
    bpm: profile.bpm,
    swing: profile.swing,
    steps,
    kit,
    pattern: patternFromSteps(stepMap),
    trackSettings: defaultTrackSettings(kit),
    drive: profile.drive,
    space: profile.space,
    source: "seed",
    createdAt: seedTime,
    updatedAt: seedTime,
  };
}

/** The single notebook page the whole studio is built around. */
export const SEED_PAGE: Page = makePage("Soft Focus", "dust", {
  kick: [0, 10],
  snare: [4, 12, 15],
  clap: [4, 12],
  hat: [0, 2, 3, 8, 10, 11, 13],
  open: [6, 14],
  rim: [2, 5, 9],
  tom: [7],
  dust: [0, 8],
});

export function createSeedPage(): Page {
  return {
    ...SEED_PAGE,
    pattern: clonePattern(SEED_PAGE.pattern),
    trackSettings: cloneTrackSettings(SEED_PAGE.trackSettings),
  };
}

/** A small starter song so the SONG tab is never empty. */
export function createSeedSong(): Song {
  return {
    id: "song-01",
    title: "Soft Focus",
    bpm: SEED_PAGE.bpm,
    swing: SEED_PAGE.swing,
    steps: 16,
    kit: "dust",
    sections: [
      {
        letter: "1",
        pattern: clonePattern(SEED_PAGE.pattern),
        steps: 16,
      },
    ],
    arrangement: ["1"],
    source: "seed",
    createdAt: seedTime,
    updatedAt: seedTime,
  };
}

/** Adopt a legacy single-page pattern without changing any existing notes. */
export function songFromPage(page: Page): Song {
  return {
    id: `song-${page.id}-${page.createdAt}`,
    title: page.title, bpm: page.bpm, swing: page.swing, steps: page.steps, kit: page.kit,
    sections: [{letter: "1", steps: page.steps, pattern: clonePattern(page.pattern), sampleSteps: sanitizeSamplePattern(page.sampleSteps)}],
    arrangement: ["1"], source: page.source, createdAt: page.createdAt, updatedAt: page.updatedAt,
  };
}

// New chains use the UI's 64-slot limit; older saved chains may be longer.
// The larger storage ceiling prevents malformed data from allocating unbounded
// timeline and playback arrays without truncating normal legacy arrangements.
export const MAX_STORED_SONG_CLIPS = 1024;

function normalizeSectionId(value: unknown): string {
  return typeof value === "string"
    ? value.toUpperCase().replace(/[A-I]/g, c => String(c.charCodeAt(0) - 64))
    : "";
}

function sanitizeClips(song: Song, clips: unknown[]): SongClip[] {
  const available = new Set(song.sections.map(section => section.letter));
  const resolve = (value: unknown) => {
    const id = normalizeSectionId(value);
    return available.has(id) ? id : null;
  };
  const clean = Array.from(clips.slice(0, MAX_STORED_SONG_CLIPS), raw => {
    const slot = raw && typeof raw === "object" ? raw as Partial<SongClip> : {};
    return { drums: resolve(slot.drums), sampler: resolve(slot.sampler) };
  });
  // Keep at least one editable slot, even when the playback chain is empty.
  return clean.length ? clean : [{ drums: null, sampler: null }];
}

/** Restore old combined chains without changing the saved pattern contents. */
export function getSongClips(song: Song): SongClip[] {
  if (Array.isArray(song.clips)) return sanitizeClips(song, song.clips);

  const available = new Set(song.sections.map(section => section.letter));
  const arrangement = Array.isArray(song.arrangement) ? song.arrangement
    .slice(0, MAX_STORED_SONG_CLIPS)
    .map(normalizeSectionId)
    .filter(id => available.has(id)) : [];
  const ids = arrangement.length ? arrangement : song.sections.map(section => section.letter);
  return sanitizeClips(song, ids.map(id => ({ drums: id, sampler: id })));
}

/** The instrument editor shows only patterns actually placed on its track. */
export function getInstrumentPatterns(song:Song,lane:ClipLane):SongSection[] {
  const sources=new Map(song.sections.map(section=>[section.letter,section]));
  const ids=Array.from(new Set(getSongClips(song).flatMap(slot=>slot[lane]?[slot[lane]!]:[])));
  return ids.flatMap(id=>{const section=sources.get(id);return section?[section]:[];});
}

/** Update lane references and their backwards-compatible single-chain projection. */
export function withSongClips(song: Song, clips: SongClip[]): Song {
  const clean = sanitizeClips(song, clips);
  let sections = song.sections;
  // Deleting the final occurrence must never revive an old, audible source.
  // Reserve one fresh, silent editable clip for each missing instrument.
  for (const lane of ["drums", "sampler"] as const) {
    if (clean.some(slot => slot[lane] !== null)) continue;
    const letter = PATTERN_IDS.find(id => !sections.some(section => section.letter === id));
    const firstOccupied = clean.findIndex(slot => slot.drums || slot.sampler);
    const index = firstOccupied >= 0 ? firstOccupied : 0;
    const other = lane === "drums" ? "sampler" : "drums";
    const otherSource = sections.find(section => section.letter === clean[index][other]);
    const steps = otherSource?.steps ?? song.steps;
    if (letter) {
      sections = [...sections, {letter, steps, pattern:emptyPattern(), sampleSteps:emptySamplePattern(), lanes:[lane]}];
      clean[index][lane] = letter;
    } else {
      // At the storage limit, attach a silent lane to an existing source
      // without changing its opposite instrument or moving the timeline.
      const source = otherSource ?? sections[0];
      if (!source) continue;
      sections = sections.map(section => section.letter !== source.letter ? section : {
        ...section,
        ...(lane === "drums" ? {pattern:emptyPattern()} : {sampleSteps:emptySamplePattern()}),
        ...(section.lanes ? {lanes:Array.from(new Set([...section.lanes,lane]))} : {}),
      });
      clean[index][lane] = source.letter;
    }
  }
  const first = sections[0]?.letter ?? "1";
  return {
    ...song,
    sections,
    clips: clean,
    arrangement: clean.map(slot => slot.drums ?? slot.sampler ?? first),
  };
}

/** Empty editor slots never consume time. Retain the physical index for playback highlighting. */
export function songPlaybackSections(song: Song): (EngineSongSection & { slotIndex: number })[] {
  const sections = new Map(song.sections.map(section => [section.letter, section]));
  return getSongClips(song).flatMap((slot, slotIndex) => {
    const drums = slot.drums === null ? undefined : sections.get(slot.drums);
    const sampler = slot.sampler === null ? undefined : sections.get(slot.sampler);
    if (!drums && !sampler) return [];
    return [{
      slotIndex,
      letter: drums?.letter ?? "",
      // Drums define the bar when present; the existing sampler grid loops
      // modulo its 16 steps within that bar. A sampler-only bar keeps its own length.
      steps: drums?.steps ?? sampler?.steps ?? song.steps,
      pattern: drums?.pattern ?? emptyPattern(),
      sampleSteps: sampler ? samplePatternFor(sampler.sampleSteps) : emptySamplePattern(),
    }];
  });
}

export function cloneSong(song: Song): Song {
  const clone = {
    ...song,
    sections: song.sections.map((section) => ({
      ...section,
      ...(section.lanes ? {lanes:[...section.lanes]} : {}),
      pattern: clonePattern(section.pattern),
      sampleSteps: sanitizeSamplePattern(section.sampleSteps),
    })),
    arrangement: [...song.arrangement],
  };
  return Array.isArray(song.clips) ? withSongClips(clone, song.clips) : clone;
}

export function songFromScan(scan: ScanSong): Song {
  const now = Date.now();
  const sections: SongSection[] = scan.sections.map((section, index) => ({
    letter: section.letter || letterForIndex(index),
    pattern: clonePattern(section.pattern),
    steps: section.steps,
  }));
  const available = new Set(sections.map((section) => section.letter));
  const arrangement = scan.arrangement.filter((letter) => available.has(letter));
  return {
    id: `song-${now}`,
    title: scan.title.trim() || "Untitled",
    bpm: scan.config.bpm,
    swing: scan.config.swing,
    steps: scan.config.steps,
    kit: scan.config.kit,
    sections,
    arrangement: arrangement.length > 0 ? arrangement : sections.map((section) => section.letter),
    source: "scan",
    createdAt: now,
    updatedAt: now,
  };
}

/** Keeps only numbers that actually exist as patterns. */
export function parseArrangement(text: string, available: string[]): string[] {
  const allowed = new Set(available);
  return Array.from(text.toUpperCase().matchAll(/[1-9]/g))
    .map((match) => match[0])
    .filter((letter) => allowed.has(letter));
}

export function arrangementText(arrangement: string[]): string {
  return arrangement.join(" ");
}

/** The beat printed on /demo-page.png — used by the scanner demo. */
export const DEMO_PAGE_CONFIG: ScanConfig = {
  bpm: 92,
  swing: 56,
  steps: 16,
  kit: "dust",
};

export const DEMO_PAGE_STEPS: StepMap = {
  kick: [0, 10],
  snare: [4, 12],
  clap: [4, 7, 12],
  hat: [0, 2, 3, 6, 8, 10, 14],
  open: [6, 14],
  rim: [5, 9, 15],
  tom: [11],
  dust: [0, 8],
};

export const DEMO_PAGE_PATTERN: Pattern = patternFromSteps(DEMO_PAGE_STEPS);

/** Applies a scanned drawing + handwritten config to the single page. */
export function applyScanToPage(page: Page, config: ScanConfig, pattern: Pattern): Page {
  const kit = KITS[config.kit];
  return {
    ...page,
    bpm: config.bpm,
    swing: config.swing,
    steps: config.steps,
    kit: config.kit,
    pattern: clonePattern(pattern),
    trackSettings: defaultTrackSettings(config.kit),
    drive: kit.drive,
    space: kit.space,
    source: "scan",
    updatedAt: Date.now(),
  };
}

export function clonePage(page: Page): Page {
  return {
    ...page,
    pattern: clonePattern(page.pattern),
    sampleSteps: sanitizeSamplePattern(page.sampleSteps),
    trackSettings: cloneTrackSettings(page.trackSettings),
  };
}

function sanitizePattern(value: unknown): Pattern {
  const pattern = emptyPattern();
  if (!value || typeof value !== "object") return pattern;
  const rows = value as Partial<Record<TrackId, unknown>>;
  for (const id of TRACK_IDS) {
    const row = rows[id];
    if (Array.isArray(row)) {
      for (let i = 0; i < MAX_STEPS; i += 1) pattern[id][i] = Boolean(row[i]);
    }
  }
  return pattern;
}

/** Validates a page loaded from localStorage. */
export function sanitizeStoredPage(value: unknown): Page | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<Page>;
  if (!candidate.pattern || !candidate.trackSettings) return null;
  const base = createSeedPage();
  const pattern = sanitizePattern(candidate.pattern);
  const kit = Object.hasOwn(KITS, candidate.kit ?? "")
    ? (candidate.kit as KitId)
    : base.kit;
  const settings = defaultTrackSettings(kit);
  for (const id of TRACK_IDS) {
    const s = candidate.trackSettings[id];
    if (s) {
      settings[id] = {
        level: typeof s.level === "number" ? Math.min(1, Math.max(0, s.level)) : settings[id].level,
        tune: typeof s.tune === "number" ? Math.min(1, Math.max(-1, s.tune)) : settings[id].tune,
        decay: typeof s.decay === "number" ? Math.min(1, Math.max(-1, s.decay)) : settings[id].decay,
        pan: typeof s.pan === "number" ? Math.min(1, Math.max(-1, s.pan)) : settings[id].pan,
      };
    }
  }

  const num = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(max, Math.max(min, value))
      : fallback;
  const steps = normalizeStoredSteps(candidate.steps, base.steps);
  return {
    ...base,
    title: typeof candidate.title === "string" && candidate.title.trim() ? candidate.title.slice(0, 40) : base.title,
    bpm: Math.round(num(candidate.bpm, base.bpm, 50, 180)),
    swing: Math.round(num(candidate.swing, base.swing, 50, 75)),
    steps,
    kit,
    pattern,
    sampleSteps: sanitizeSamplePattern(candidate.sampleSteps),
    trackSettings: settings,
    drive: num(candidate.drive, base.drive, 0, 1),
    space: num(candidate.space, base.space, 0, 1),
    source: candidate.source === "scan" || candidate.source === "manual" ? candidate.source : "seed",
    createdAt: typeof candidate.createdAt === "number" ? candidate.createdAt : base.createdAt,
    updatedAt: typeof candidate.updatedAt === "number" ? candidate.updatedAt : base.updatedAt,
  };
}

/** Validates a song loaded from localStorage. */
export function sanitizeStoredSong(value: unknown): Song | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<Song>;
  if (!Array.isArray(candidate.sections) || candidate.sections.length === 0) return null;

  const base = createSeedSong();
  const num = (input: unknown, fallback: number, min: number, max: number) =>
    typeof input === "number" && Number.isFinite(input)
      ? Math.min(max, Math.max(min, input))
      : fallback;
  const steps = normalizeStoredSteps(candidate.steps, base.steps);
  const used = new Set<string>();
  const sections: SongSection[] = candidate.sections.slice(0, MAX_PATTERN_SOURCES).map((raw) => {
    const section = (raw ?? {}) as Partial<SongSection>;
    const proposed = typeof section.letter === "string" ? section.letter.toUpperCase().replace(/[A-I]/g, c => String(c.charCodeAt(0) - 64)) : "";
    const letter = PATTERN_IDS.includes(proposed) && !used.has(proposed) ? proposed : PATTERN_IDS.find(id=>!used.has(id))!;
    used.add(letter);
    return {
      letter,
      pattern: sanitizePattern(section.pattern),
      sampleSteps: sanitizeSamplePattern(section.sampleSteps),
      steps: normalizeStoredSteps(section.steps, steps),
      ...(Array.isArray(section.lanes) && section.lanes.some(lane=>lane==="drums"||lane==="sampler")
        ? { lanes: Array.from(new Set(section.lanes.filter(lane=>lane==="drums"||lane==="sampler"))) } : {}),
    };
  });
  const available = new Set(sections.map((section) => section.letter));
  const rawArrangement = candidate.arrangement as unknown;
  const arrangementSource: unknown[] = Array.isArray(rawArrangement)
    ? rawArrangement
    : typeof rawArrangement === "string"
      ? rawArrangement.split("")
      : [];
  const arrangement = arrangementSource
    .slice(0, MAX_STORED_SONG_CLIPS)
    .map(normalizeSectionId)
    .filter((letter) => available.has(letter));
  const kit = Object.hasOwn(KITS, candidate.kit ?? "") ? candidate.kit as KitId : base.kit;
  const song: Song = {
    id: typeof candidate.id === "string" ? candidate.id : base.id,
    title:
      typeof candidate.title === "string" && candidate.title.trim()
        ? candidate.title.slice(0, 40)
        : base.title,
    bpm: Math.round(num(candidate.bpm, base.bpm, 50, 180)),
    swing: Math.round(num(candidate.swing, base.swing, 50, 75)),
    steps,
    kit,
    sections,
    arrangement:
      arrangement.length > 0 ? arrangement : sections.map((section) => section.letter),
    source: candidate.source === "scan" || candidate.source === "manual" ? candidate.source : "seed",
    createdAt: typeof candidate.createdAt === "number" ? candidate.createdAt : base.createdAt,
    updatedAt: typeof candidate.updatedAt === "number" ? candidate.updatedAt : base.updatedAt,
  };
  return withSongClips(song, Array.isArray(candidate.clips) ? candidate.clips : getSongClips(song));
}

function normalizeStoredSteps(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  return Math.min(MAX_STEPS, Math.max(4, rounded));
}
