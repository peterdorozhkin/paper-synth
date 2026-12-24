export type TrackId =
  | "kick"
  | "snare"
  | "clap"
  | "hat"
  | "open"
  | "rim"
  | "tom"
  | "dust";

export type BaseKitId = "dust" | "glass" | "rain";
export type KitId = BaseKitId | "tunnel" | "chrome" | "hush";

export type PageSource = "seed" | "scan" | "manual";

export interface TrackDef {
  id: TrackId;
  name: string;
  sound: string;
  note: string;
  hint: string;
}

export interface KitDef {
  id: KitId;
  letter: "A" | "B" | "C" | "D" | "E" | "F";
  name: string;
  desc: string;
  bpm: number;
  swing: number;
  drive: number;
  space: number;
}

export interface TrackSettings {
  /** 0..1 */
  level: number;
  /** -1..1, mapped to ±7 semitones */
  tune: number;
  /** -1..1, mapped to 0.5x..2x decay */
  decay: number;
  /** -1..1 */
  pan: number;
}

export type TrackSettingsMap = Record<TrackId, TrackSettings>;
export type Pattern = Record<TrackId, boolean[]>;
export type MuteMap = Record<TrackId, boolean>;

export interface Page {
  id: string;
  number: number;
  title: string;
  bpm: number;
  swing: number;
  steps: number;
  kit: KitId;
  pattern: Pattern;
  /** Optional four rows of sampler triggers (audio buffers stay session-local). */
  sampleSteps?: boolean[][];
  trackSettings: TrackSettingsMap;
  drive: number;
  space: number;
  source: PageSource;
  createdAt: number;
  updatedAt: number;
}

export interface ScanConfig {
  bpm: number;
  swing: number;
  steps: number;
  kit: KitId;
}

export type StudioMode = "live" | "song";

/** One numbered pattern inside a scanned song page. */
export interface SongSection {
  letter: string;
  pattern: Pattern;
  sampleSteps?: boolean[][];
  steps: number;
  /** Legacy patterns are shared when no lane restriction is stored. */
  lanes?: ClipLane[];
}

/** Each arrangement slot has independent references to existing pattern lanes. */
export type ClipLane = "drums" | "sampler";

export interface SongClip {
  drums: string | null;
  sampler: string | null;
}

/**
 * A song made of numbered patterns (1, 2, 3 …) plus an arrangement that says
 * in which order the patterns play. Patterns are assigned top-to-bottom on the
 * scanned page, exactly like the handwritten example.
 */
export interface Song {
  id: string;
  title: string;
  bpm: number;
  swing: number;
  steps: number;
  kit: KitId;
  sections: SongSection[];
  /** Legacy chain retained for older saved songs and readers. */
  arrangement: string[];
  /** When present, each slot independently selects drums and sampler. */
  clips?: SongClip[];
  source: PageSource;
  createdAt: number;
  updatedAt: number;
}

/** Scanner payload for a multi-pattern song page. */
export interface ScanSong {
  title: string;
  config: ScanConfig;
  sections: SongSection[];
  arrangement: string[];
}

export const SONG_LETTERS = "123456789".split("");
// Manual arrangements are not limited by the scanner's single-digit notation.
export const MAX_PATTERN_SOURCES = 128;
export const PATTERN_IDS = Array.from({length:MAX_PATTERN_SOURCES},(_,i)=>String(i+1));

export function letterForIndex(index: number): string {
  return SONG_LETTERS[index] ?? SONG_LETTERS[SONG_LETTERS.length - 1];
}

export const MAX_STEPS = 64;
export const ROWS = 8;
export const BPM_MIN = 50;
export const BPM_MAX = 180;
export const SWING_MIN = 50;
export const SWING_MAX = 75;

/** Step counts offered as one-tap presets in the transport. */
export const STEP_PRESETS = [8, 16, 32, 48, 64] as const;

export const TRACKS: TrackDef[] = [
  { id: "kick", name: "KICK", sound: "SUB", note: "Kick", hint: "Warm sub with a short click attack" },
  { id: "snare", name: "SNARE", sound: "DUST", note: "Snare", hint: "Dusty snare with a papery body" },
  { id: "clap", name: "CLAP", sound: "RAIN", note: "Clap", hint: "Clustered claps with a rainy tail" },
  { id: "hat", name: "HAT", sound: "TICK", note: "Closed hat", hint: "Metallic closed hi-hat tick" },
  { id: "open", name: "OPEN", sound: "AIR", note: "Open hat", hint: "Airy open hi-hat" },
  { id: "rim", name: "RIM", sound: "GLASS", note: "Rimshot", hint: "Glassy FM rim click" },
  { id: "tom", name: "TOM", sound: "BONE", note: "Tom", hint: "Bone-dry tom with a pitch drop" },
  { id: "dust", name: "TOM FX", sound: "SPECTRAL", note: "Spectral tom", hint: "Deep pitch bend, metallic FM resonance and a subtle double-strike" },
];

export const TRACK_IDS: TrackId[] = TRACKS.map((track) => track.id);

export const KITS: Record<KitId, KitDef> = {
  dust: {
    id: "dust",
    letter: "A",
    name: "DUST",
    desc: "Warm sub, tape grain, 2-step",
    bpm: 92,
    swing: 56,
    drive: 0.18,
    space: 0.56,
  },
  glass: {
    id: "glass",
    letter: "B",
    name: "GLASS",
    desc: "Prickly metal, air, broken rhythm",
    bpm: 118,
    swing: 54,
    drive: 0.28,
    space: 0.42,
  },
  rain: {
    id: "rain",
    letter: "C",
    name: "RAIN",
    desc: "Soft attack, long dark tail",
    bpm: 76,
    swing: 60,
    drive: 0.12,
    space: 0.72,
  },
  tunnel: {
    id: "tunnel", letter: "D", name: "TUNNEL",
    desc: "Low-end pressure, tight transients, dry room",
    bpm: 112, swing: 56, drive: 0.30, space: 0.25,
  },
  chrome: {
    id: "chrome", letter: "E", name: "CHROME",
    desc: "Bright drum surfaces, clipped metallic percussion",
    bpm: 130, swing: 52, drive: 0.22, space: 0.36,
  },
  hush: {
    id: "hush", letter: "F", name: "HUSH",
    desc: "Muted transients, wide air and soft tails",
    bpm: 96, swing: 58, drive: 0.08, space: 0.68,
  },
};

export const KIT_LIST: KitDef[] = Object.values(KITS);

export function kitFromLetter(letter: string): KitId | null {
  const normalized = letter.trim().toUpperCase();
  return KIT_LIST.find(kit => kit.letter === normalized)?.id ?? null;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeSteps(value: number): number {
  const stepped = Math.round(value);
  return clamp(stepped, 4, MAX_STEPS);
}

export function pad2(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, "0");
}
