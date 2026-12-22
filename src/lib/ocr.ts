import {
  BPM_MAX,
  BPM_MIN,
  MAX_STEPS,
  SWING_MAX,
  SWING_MIN,
  kitFromLetter,
  type KitId,
  type ScanConfig,
} from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface OcrParse {
  fields: Partial<ScanConfig>;
  numbers: number[];
  patchLetter: string | null;
  raw: string;
}

export interface OcrResult extends OcrParse {
  confidence: number;
  engineText: string;
}

const DIGIT_FIXES: Record<string, string> = {
  O: "0",
  o: "0",
  Q: "0",
  D: "0",
  I: "1",
  l: "1",
  "|": "1",
  "!": "1",
  Z: "2",
  z: "2",
  S: "5",
  s: "5",
  G: "6",
  b: "6",
  T: "7",
  B: "8",
  g: "9",
};

function cleanNumeric(raw: string): number | null {
  const cleaned = raw
    .split("")
    .map((char) => (/[0-9]/.test(char) ? char : (DIGIT_FIXES[char] ?? char)))
    .join("")
    .replace(/[^0-9]/g, "");
  if (!cleaned) return null;
  return Number.parseInt(cleaned, 10);
}

function isValidSteps(value: number | null): value is number {
  return value !== null && value >= 4 && value <= MAX_STEPS && value % 4 === 0;
}

function normalizeText(text: string): string {
  return text
    .toUpperCase()
    .replace(/Ё/g, "Е")
    .replace(/[№#]/g, " N ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Adds spaces between glued letters and digits: "BPM092" -> "BPM 092". */
function spaceGluedTokens(text: string): string {
  return text
    .replace(/([A-ZА-Я])(\d)/g, "$1 $2")
    .replace(/(\d)([A-ZА-Я])/g, "$1 $2");
}

function matchField(text: string, pattern: RegExp): string | null {
  const match = pattern.exec(text);
  return match ? match[1] : null;
}

/**
 * Parses Tesseract output. It first looks for labelled fields (PAGE, BPM,
 * SWING, STEPS, PATCH) and then falls back to the canonical field order used
 * by the printable template, which is resilient to Tesseract dropping labels.
 */
export function parseConfigText(engineText: string): OcrParse {
  const upper = normalizeText(engineText);
  const spaced = spaceGluedTokens(upper);
  const haystack = `${upper} ${spaced}`;

  const fields: Partial<ScanConfig> = {};

  const bpmRaw = matchField(haystack, /(?:BPM|BPN|ВРИ|ТЕМП|TEMPO)\s*[.:\-=]*\s*([0-9OoQDIl|!ZzSsGbT]{2,3})/);
  const swingRaw = matchField(haystack, /(?:SWING|SWNG|SWINC|СВИНГ|5WING)\s*[.:\-=]*\s*([0-9OoQDIl|!ZzSsGbT]{1,3})/);
  const stepsRaw = matchField(haystack, /(?:STEPS|STEP|STPS|STFPS|5TEPS|ШАГИ)\s*[.:\-=]*\s*([0-9OoQDIl|!ZzSsGbT]{1,2})/);
  const patchRaw = matchField(haystack, /(?:PATCH|PACH|PATCN|ПАТЧ)\s*[.:\-=]*\s*([ABC])/);

  if (bpmRaw) {
    const bpm = cleanNumeric(bpmRaw);
    if (bpm !== null && bpm >= BPM_MIN && bpm <= BPM_MAX) fields.bpm = bpm;
  }
  if (swingRaw) {
    const swing = cleanNumeric(swingRaw);
    if (swing !== null && swing >= SWING_MIN && swing <= SWING_MAX) fields.swing = swing;
  }
  if (stepsRaw) {
    const steps = cleanNumeric(stepsRaw);
    if (isValidSteps(steps)) fields.steps = steps;
  }
  if (patchRaw) {
    const kit = kitFromLetter(patchRaw);
    if (kit) fields.kit = kit;
  }

  const numberTokens = Array.from(spaced.matchAll(/(?:^|\s)(\d{1,3})(?=\s|$)/g)).map((m) =>
    Number.parseInt(m[1], 10),
  );
  const numbers = numberTokens.filter((n) => n > 0 && n <= 999);

  // Canonical order fallback: BPM, SWING, STEPS (the order printed on the template).
  const ordered = findOrderedAssignment(numbers);
  if (ordered) {
    if (fields.bpm === undefined) fields.bpm = ordered.bpm;
    if (fields.swing === undefined) fields.swing = ordered.swing;
    if (fields.steps === undefined) fields.steps = ordered.steps;
  }

  let patchLetter: string | null = patchRaw ? patchRaw.toUpperCase() : null;
  if (!fields.kit) {
    // Standalone A/B/C near the end of the header is almost always the patch.
    const letters = Array.from(spaced.matchAll(/(?:^|\s)([ABC])(?=\s|$)/g)).map((m) => m[1]);
    if (letters.length > 0) {
      const candidate = letters[letters.length - 1];
      const kit = kitFromLetter(candidate);
      if (kit) {
        fields.kit = kit;
        patchLetter = candidate;
      }
    }
  }

  return { fields, numbers, patchLetter, raw: upper };
}

function findOrderedAssignment(numbers: number[]): {
  bpm: number;
  swing: number;
  steps: number;
} | null {
  const n = numbers.length;
  if (n < 3) return null;

  let best: { bpm: number; swing: number; steps: number; score: number } | null = null;

  // Pick three numbers in order: BPM, SWING, STEPS. Extra numbers (for example
  // a page number) are skipped automatically because they fail the validation.
  for (let a = 0; a < n; a += 1) {
    for (let b = a + 1; b < n; b += 1) {
      for (let c = b + 1; c < n; c += 1) {
        const bpm = numbers[a];
        const swing = numbers[b];
        const steps = numbers[c];
        if (bpm < BPM_MIN || bpm > BPM_MAX) continue;
        if (swing < SWING_MIN || swing > SWING_MAX) continue;
        if (!isValidSteps(steps)) continue;
        const score = 100 - a * 3 - b * 2 - c;
        if (!best || score > best.score) {
          best = { bpm, swing, steps, score };
        }
      }
    }
  }

  return best ? { bpm: best.bpm, swing: best.swing, steps: best.steps } : null;
}

export function countParsedFields(fields: Partial<ScanConfig>): number {
  return (["bpm", "swing", "steps", "kit"] as const).filter(
    (key) => fields[key] !== undefined,
  ).length;
}

export function mergeConfig(base: ScanConfig, fields: Partial<ScanConfig>): ScanConfig {
  return {
    bpm: fields.bpm ?? base.bpm,
    swing: fields.swing ?? base.swing,
    steps: fields.steps ?? base.steps,
    kit: (fields.kit ?? base.kit) as KitId,
  };
}

function scoreParsed(parsed: OcrParse, confidence: number): number {
  return countParsedFields(parsed.fields) * 100 + confidence;
}

let workerPromise: Promise<any> | null = null;

async function getOcrWorker(): Promise<any> {
  if (workerPromise) return workerPromise;
  workerPromise = (async () => {
    const mod: any = await import("tesseract.js");
    const Tesseract = mod.default ?? mod;
    const origin = window.location.origin;
    return Tesseract.createWorker("eng", 1, {
      langPath: `${origin}/tessdata`,
      corePath: `${origin}/vendor/tesseract-core`,
      workerPath: `${origin}/vendor/tesseract-worker.min.js`,
      workerBlobURL: true,
      gzip: true,
      logger: () => {},
    });
  })();
  workerPromise.catch(() => {
    workerPromise = null;
  });
  return workerPromise;
}

/** Creates a high-contrast copy of the header strip to help OCR on photos. */
function enhanceStrip(source: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext("2d");
  if (!ctx) return source;
  ctx.drawImage(source, 0, 0);
  const image = ctx.getImageData(0, 0, out.width, out.height);
  const data = image.data;
  // Estimate paper brightness from a coarse histogram, then stretch contrast.
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 16) {
    const gray = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    hist[gray] += 1;
  }
  let total = 0;
  for (let i = 0; i < 256; i += 1) total += hist[i];
  let acc = 0;
  let paper = 220;
  for (let i = 0; i < 256; i += 1) {
    acc += hist[i];
    if (acc >= total * 0.8) {
      paper = Math.max(80, i);
      break;
    }
  }
  let ink = 32;
  acc = 0;
  for (let i = 0; i < 256; i += 1) {
    acc += hist[i];
    if (acc >= Math.max(1, total * 0.015)) {
      ink = i;
      break;
    }
  }
  const range = Math.max(30, paper - ink);
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    let stretched = ((gray - ink) / range) * 255;
    stretched = Math.max(0, Math.min(255, (stretched - 128) * 2.2 + 190));
    data[i] = stretched;
    data[i + 1] = stretched;
    data[i + 2] = stretched;
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

/**
 * Runs OCR on a pre-warped header strip. Two segmentation passes are tried,
 * and the one with more valid config fields wins.
 */
export async function recognizeConfigFromStrip(
  strip: HTMLCanvasElement,
): Promise<OcrResult> {
  const worker = await getOcrWorker();
  const attempts: Array<{ canvas: HTMLCanvasElement; psm: string }> = [
    { canvas: strip, psm: "11" },
    { canvas: strip, psm: "6" },
  ];

  let best: OcrResult = {
    fields: {},
    numbers: [],
    patchLetter: null,
    raw: "",
    confidence: 0,
    engineText: "",
  };
  let bestScore = -1;

  for (const attempt of attempts) {
    try {
      await worker.setParameters({
        tessedit_pageseg_mode: attempt.psm,
        preserve_interword_spaces: "1",
      });
      const { data } = await worker.recognize(attempt.canvas);
      const parsed = parseConfigText(data.text ?? "");
      const confidence = Number(data.confidence ?? 0);
      const score = scoreParsed(parsed, confidence);
      if (score > bestScore) {
        bestScore = score;
        best = { ...parsed, confidence, engineText: data.text ?? "" };
      }
      if (countParsedFields(parsed.fields) === 4) break;
    } catch {
      // Try the next pass; a failed OCR pass should never block the scanner.
    }
  }

  if (countParsedFields(best.fields) < 3) {
    // One more try on a contrast-stretched copy.
    try {
      await worker.setParameters({
        tessedit_pageseg_mode: "11",
        preserve_interword_spaces: "1",
      });
      const enhanced = enhanceStrip(strip);
      const { data } = await worker.recognize(enhanced);
      const parsed = parseConfigText(data.text ?? "");
      const confidence = Number(data.confidence ?? 0);
      const score = scoreParsed(parsed, confidence);
      if (score > bestScore) {
        best = { ...parsed, confidence, engineText: data.text ?? "" };
      }
    } catch {
      // Keep the best previous result.
    }
  }

  return best;
}

export function isOcrResultUseful(result: OcrResult): boolean {
  return countParsedFields(result.fields) >= 2;
}

/* --------------------------------------------------------------- songs --- */

export interface SongParse extends OcrParse {
  title: string | null;
  arrangement: string[];
}

export interface SongOcrResult extends SongParse {
  confidence: number;
  engineText: string;
}

const ARRANGEMENT_STOP_WORDS = new Set([
  "SONG",
  "SONGS",
  "TEST",
  "BPM",
  "BPN",
  "TEMPO",
  "SWING",
  "SWNG",
  "STEPS",
  "STEP",
  "PATCH",
  "PAGE",
  "NAME",
  "TITLE",
  "TRACK",
  "KICK",
  "SNARE",
  "CLAP",
  "HAT",
  "OPEN",
  "RIM",
  "TOM",
  "DUST",
  "GLASS",
  "RAIN",
  "DRUM",
  "MACHINE",
  "PAPER",
  "SYNTH",
  "LIVE",
  "LOOP",
  "INTRO",
  "VERSE",
  "CHORUS",
  "OUTRO",
  "BRIDGE",
]);

const ARRANGEMENT_CHAR_FIXES: Record<string, string> = {
  "4": "A",
  "8": "B",
  "6": "C",
};

function arrangementFromLine(line: string): string[] | null {
  const upper = line
    .toUpperCase()
    .replace(/[«»"'`]/g, " ")
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!upper || upper.length > 80) return null;
  const words = upper.split(" ");
  if (words.some((word) => ARRANGEMENT_STOP_WORDS.has(word))) return null;
  // Lines with numbers like "16 STEPS" or "BPM 110" are never arrangements.
  if (/\b\d{2,}\b/.test(upper)) return null;
  if (words.some((word) => /\d/.test(word) && !/^[486]+$/.test(word))) return null;
  const tokens = words.map((word) =>
    word
      .split("")
      .map((char) => ARRANGEMENT_CHAR_FIXES[char] ?? char)
      .join(""),
  );
  const joined = tokens.join("");
  if (joined.length < 2 || joined.length > 64) return null;
  if (!/^[A-Z]+$/.test(joined)) return null;
  const letters = joined.split("");
  // Accept only letters that can be pattern labels (A..H) and avoid random
  // single words from headings.
  if (letters.some((letter) => letter < "A" || letter > "H")) return null;
  if (tokens.length === 1 && tokens[0].length < 2) return null;
  if (tokens.length === 1 && !/(.)\1/.test(tokens[0]) && tokens[0].length < 5) return null;
  return letters;
}

/** Parses full-page OCR text from a song sheet: config, title and A–H sequence. */
export function parseSongText(engineText: string): SongParse {
  const base = parseConfigText(engineText);
  const rawLines = engineText.split(/\r?\n/);
  const lines = rawLines.map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);

  let title: string | null = null;
  const titleLine = lines.find((line) =>
    /^(?:SONG|ПЕСНЯ|TITLE|TRACK|NAME)\s*[.:\-=]/i.test(line),
  );
  if (titleLine) {
    const match = /^(?:SONG|ПЕСНЯ|TITLE|TRACK|NAME)\s*[.:\-=]\s*(.+)$/i.exec(titleLine);
    if (match) {
      const cleaned = match[1]
        .replace(/[^A-Za-zА-Яа-яЁё0-9 _-]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 34);
      if (cleaned.length >= 2) title = cleaned;
    }
  }

  let arrangement: string[] = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    // A title line ("SONG: TEST") is not an arrangement.
    if (/^(?:SONG|ПЕСНЯ|TITLE|TRACK|NAME)\s*[.:\-=]/i.test(lines[i])) continue;
    const candidate = arrangementFromLine(lines[i]);
    if (candidate && candidate.length > arrangement.length) {
      arrangement = candidate;
    }
  }
  if (arrangement.length === 0) {
    // Sometimes Tesseract glues the arrangement onto one line with symbols.
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const compact = lines[i].toUpperCase().replace(/[^A-H\s]/g, " ");
      const candidate = arrangementFromLine(compact);
      if (candidate && candidate.length > arrangement.length) arrangement = candidate;
    }
  }

  return { ...base, title, arrangement };
}

function scoreSongParse(parsed: SongParse, confidence: number): number {
  return (
    countParsedFields(parsed.fields) * 100 +
    (parsed.arrangement.length > 0 ? 80 + Math.min(30, parsed.arrangement.length) : 0) +
    (parsed.title ? 25 : 0) +
    confidence * 0.1
  );
}

/**
 * Runs OCR on the whole page for multi-pattern song sheets: the config block,
 * the title and the letter arrangement below the grids are all read together.
 */
export async function recognizeSongFromPage(
  canvas: HTMLCanvasElement,
): Promise<SongOcrResult> {
  const worker = await getOcrWorker();
  const attempts: Array<{ canvas: HTMLCanvasElement; psm: string }> = [
    { canvas, psm: "6" },
    { canvas, psm: "11" },
  ];

  let best: SongOcrResult = {
    fields: {},
    numbers: [],
    patchLetter: null,
    raw: "",
    title: null,
    arrangement: [],
    confidence: 0,
    engineText: "",
  };
  let bestScore = -1;

  const runAttempt = async (input: HTMLCanvasElement, psm: string) => {
    try {
      await worker.setParameters({
        tessedit_pageseg_mode: psm,
        preserve_interword_spaces: "1",
      });
      const { data } = await worker.recognize(input);
      const text = data.text ?? "";
      const parsed = parseSongText(text);
      const confidence = Number(data.confidence ?? 0);
      const score = scoreSongParse(parsed, confidence);
      if (score > bestScore) {
        bestScore = score;
        best = { ...parsed, confidence, engineText: text };
      }
    } catch {
      // Try the next pass; OCR failure should never block the scanner.
    }
  };

  for (const attempt of attempts) {
    await runAttempt(attempt.canvas, attempt.psm);
  }

  const complete =
    countParsedFields(best.fields) >= 3 && best.arrangement.length > 0;
  if (!complete) {
    const enhanced = enhanceStrip(canvas);
    for (const attempt of attempts) {
      await runAttempt(enhanced, attempt.psm);
    }
  }

  return best;
}

export function countSongFields(result: SongOcrResult): number {
  return (
    countParsedFields(result.fields) +
    (result.title ? 1 : 0) +
    (result.arrangement.length > 0 ? 1 : 0)
  );
}
