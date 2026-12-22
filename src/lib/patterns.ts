import {
  KITS,
  MAX_STEPS,
  TRACKS,
  TRACK_IDS,
  letterForIndex,
  type KitId,
  type MuteMap,
  type Page,
  type Pattern,
  type ScanConfig,
  type ScanSong,
  type Song,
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

export function defaultTrackSettings(): TrackSettingsMap {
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

  return TRACK_IDS.reduce((acc, id) => {
    acc[id] = {
      level: levels[id],
      tune: 0,
      decay: 0,
      pan: 0,
    };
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
    trackSettings: defaultTrackSettings(),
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

export function cloneSong(song: Song): Song {
  return {
    ...song,
    sections: song.sections.map((section) => ({
      ...section,
      pattern: clonePattern(section.pattern),
    })),
    arrangement: [...song.arrangement],
  };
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
    trackSettings: defaultTrackSettings(),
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
  const settings = defaultTrackSettings();
  for (const id of TRACK_IDS) {
    const s = candidate.trackSettings[id];
    if (s) {
      settings[id] = {
        level: typeof s.level === "number" ? Math.min(1, Math.max(0, s.level)) : settings[id].level,
        tune: typeof s.tune === "number" ? Math.min(1, Math.max(-1, s.tune)) : 0,
        decay: typeof s.decay === "number" ? Math.min(1, Math.max(-1, s.decay)) : 0,
        pan: typeof s.pan === "number" ? Math.min(1, Math.max(-1, s.pan)) : 0,
      };
    }
  }
  const kit = (["dust", "glass", "rain"] as const).includes(candidate.kit as KitId)
    ? (candidate.kit as KitId)
    : base.kit;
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
  const sections: SongSection[] = candidate.sections.slice(0, 9).map((raw, index) => {
    const section = (raw ?? {}) as Partial<SongSection>;
    const letter = letterForIndex(index);
    return {
      letter,
      pattern: sanitizePattern(section.pattern),
      steps: normalizeStoredSteps(section.steps, steps),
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
    .map((letter) => (typeof letter === "string" ? letter.toUpperCase().replace(/[A-I]/g, c => String(c.charCodeAt(0) - 64)) : ""))
    .filter((letter) => available.has(letter));
  const kit = (["dust", "glass", "rain"] as const).includes(candidate.kit as KitId)
    ? (candidate.kit as KitId)
    : base.kit;
  return {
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
}

function normalizeStoredSteps(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  return Math.min(MAX_STEPS, Math.max(4, rounded));
}
