import { basePath } from "./site";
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
  L: "1",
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
  return value !== null && value >= 4 && value <= MAX_STEPS;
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
export function parseConfigText(engineText: string, allowFallback = true): OcrParse {
  const upper = normalizeText(engineText);
  const spaced = spaceGluedTokens(upper);
  const haystack = `${upper} ${spaced}`;

  const fields: Partial<ScanConfig> = {};

  const bpmRaw = matchField(upper, /\b(?:(?:[B8]\s*P\s*[MN]|G\s*[PE]\s*M(?=\s*[:.=]))|ВРИ|ТЕМП|TEMPO)\s*[.:\-=]*\s*([0-9OQDIL|!ZSGBT](?:\s*[0-9OQDIL|!ZSGBT]){1,2})(?!\s*[0-9])(?![A-ZА-Я])/);
  const swingRaw = matchField(haystack, /(?:SWING|SWNG|SWINC|СВИНГ|5WING)\s*[.:\-=]*\s*([0-9OQDIL|!ZSGBT]{1,3})/);
  const stepsRaw = matchField(upper, /\b(?:STEPS|STEP|STPS|STFPS|5TEPS|ШАГИ)\s*[.:\-=]*\s*([0-9OQDIL|!ZSGBT](?:\s*[0-9OQDIL|!ZSGBT])?)(?!\s*[0-9])(?![A-ZА-Я])/);
  const patchRaw = matchField(haystack, /(?:PATCH|PACH|PATCN|ПАТЧ)\s*[.:\-=]*\s*([A-F])/);

  if (bpmRaw) {
    const bpm = cleanNumeric(bpmRaw);
    if (bpm !== null && bpm >= BPM_MIN && bpm <= BPM_MAX) fields.bpm = bpm;
  }
  if (swingRaw) {
    const swing = cleanNumeric(swingRaw);
    if (swing !== null && swing >= SWING_MIN && swing <= SWING_MAX) fields.swing = swing;
  }
  if (stepsRaw && /[0-9]/.test(stepsRaw)) {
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
  const ordered = allowFallback && numbers.length <= 6 ? findOrderedAssignment(numbers) : null;
  if (ordered) {
    if (fields.bpm === undefined) fields.bpm = ordered.bpm;
    if (fields.swing === undefined) fields.swing = ordered.swing;
    // STEPS is optional. Only an explicit label may override the detected grid width.
  }

  let patchLetter: string | null = patchRaw ? patchRaw.toUpperCase() : null;
  if (allowFallback && !fields.kit) {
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
  return (parsed.fields.bpm !== undefined ? 1000 : 0) + countParsedFields(parsed.fields) * 100 + confidence;
}

// Shared deadline across all text passes. Grid extraction is independent.
export const OCR_BUDGET_MS = 12000;
export type OcrBudget = { deadline: number; signal?: AbortSignal };
export function createOcrBudget(signal?: AbortSignal): OcrBudget {
  return { deadline: Date.now() + OCR_BUDGET_MS, signal };
}
function hasTime(budget: OcrBudget) {
  return !budget.signal?.aborted && Date.now() < budget.deadline;
}
class OcrInterrupted extends Error {}

function withinBudget<T>(promise: Promise<T>, budget: OcrBudget): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => { cleanup(); reject(new OcrInterrupted("OCR time limit or cancellation")); };
    const timer = setTimeout(stop, Math.max(0, budget.deadline - Date.now()));
    const cleanup = () => { clearTimeout(timer); budget.signal?.removeEventListener("abort", stop); };
    budget.signal?.addEventListener("abort", stop, { once: true });
    if (!hasTime(budget)) stop();
    promise.then(resolve, reject);
    // Clean up listeners on both completion and failure without leaving a rejection unhandled.
    promise.then(cleanup, cleanup);
    // The timer/abort also performs cleanup even if a worker never responds.
    if (!hasTime(budget)) cleanup();
  });
}

let workerPromise: Promise<any> | null = null;

function getOcrWorker(): Promise<any> {
  if (workerPromise) return workerPromise;
  const pending = (async () => {
    const mod: any = await import("tesseract.js");
    const Tesseract = mod.default ?? mod;
    const origin = window.location.origin + basePath;
    return Tesseract.createWorker("eng", 1, {
      langPath: `${origin}/tessdata`,
      corePath: `${origin}/vendor/tesseract-core`,
      workerPath: `${origin}/vendor/tesseract-worker.min.js`,
      workerBlobURL: true,
      gzip: true,
      logger: () => {},
      errorHandler: () => {},
    });
  })();
  workerPromise = pending;
  pending.catch(() => { if (workerPromise === pending) workerPromise = null; });
  return pending;
}

// Cancel a stalled worker and let the next scan start with a clean instance.
function retireWorker(pending: Promise<any>) {
  if (workerPromise !== pending) return;
  workerPromise = null;
  void pending.then(worker => worker.terminate()).catch(() => {});
}

async function readPass(canvas: HTMLCanvasElement, psm: string, budget: OcrBudget) {
  if (!hasTime(budget)) throw new OcrInterrupted();
  const pending = getOcrWorker();
  try {
    const worker = await withinBudget(pending, budget);
    if (!hasTime(budget)) throw new OcrInterrupted();
    return await withinBudget((async () => {
      await worker.setParameters({ tessedit_pageseg_mode: psm, preserve_interword_spaces: "1" });
      if (!hasTime(budget)) throw new OcrInterrupted();
      return worker.recognize(canvas);
    })(), budget) as { data: { text?: string; confidence?: number } };
  } catch (error) {
    if (error instanceof OcrInterrupted) retireWorker(pending);
    throw error;
  }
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
  budget = createOcrBudget(),
): Promise<OcrResult> {
  const attempts: Array<{ canvas: HTMLCanvasElement; psm: string }> = [
    { canvas: strip, psm: "6" },
    { canvas: strip, psm: "11" },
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
      const { data } = await readPass(attempt.canvas, attempt.psm, budget);
      const parsed = parseConfigText(data.text ?? "", false);
      const confidence = Number(data.confidence ?? 0);
      const score = scoreParsed(parsed, confidence);
      if (score > bestScore) {
        bestScore = score;
        best = { ...parsed, confidence, engineText: data.text ?? "" };
      }
      if (parsed.fields.bpm !== undefined) break;
    } catch {
      // Try the next pass; a failed OCR pass should never block the scanner.
    }
  }

  if (best.fields.bpm === undefined && hasTime(budget)) {
    // One more try on a contrast-stretched copy.
    try {
      const enhanced = enhanceStrip(strip);
      const { data } = await readPass(enhanced, "11", budget);
      const parsed = parseConfigText(data.text ?? "", false);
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

export async function recognizePageConfig(
  canvas: HTMLCanvasElement,
  grid: import("./geometry").Quad,
  strip: HTMLCanvasElement | null,
  budget = createOcrBudget(),
): Promise<OcrResult> {
  const local = strip ? await recognizeConfigFromStrip(strip, budget) : null;
  if (local && (local.fields.bpm !== undefined || !hasTime(budget))) return local;
  const page = await recognizeSongFromPage(canvas, grid, true, [grid], budget);
  if (!local) return page;
  // A stray A/B/C in a drawing is not a patch label.
  const labelled = parseConfigText(local.engineText, false);
  return { ...page, fields: { ...labelled.fields, ...page.fields } };
}

export function isOcrResultUseful(result: OcrResult): boolean {
  return countParsedFields(result.fields) >= 1;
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

export function parseSongText(engineText: string): SongParse {
  // Keep the labels and their values together even if OCR inserts a line break.
  const order = /\b[S5]\s*[O0]\s*[NMW]\s*[G6E]\s*[:.=\-]?\s*((?:[0-9Il|!Z]+)(?:[ \t,.-]+[0-9Il|!Z]+)*)(?![a-z0-9])/gi;
  const titles = /\b(?:T[I1]TLE|NAME|TRACK)\s*[:.=\-]?\s*([^\r\n]*?)(?=\s+\b(?:(?:[B8]\s*P\s*[MN]|G\s*[PE]\s*M(?=\s*[:.=]))|TEMPO|SWING|STEPS|PATCH|[S5]\s*[O0]\s*[NMW]\s*[G6E](?=[ \t]*[:.=\-]?[ \t]*[0-9Il|!Z]))\s*[:.=\-]?|\r?\n|$)/gi;
  const title = Array.from(engineText.matchAll(titles), m => m[1].trim().replace(/[^a-zа-яё0-9]+$/i, "").slice(0, 34)).find(Boolean) || null;
  const arrangements = Array.from(engineText.matchAll(order), m => m[1]
    .replace(/[Il|!]/gi, "1").replace(/Z/gi, "2")
    .replace(/[^0-9]/g, "").slice(0, 64).split(""));
  const arrangement = arrangements.sort((a, b) => b.length - a.length)[0] ?? [];
  const config = engineText.replace(order, " ").replace(titles, " ");
  return { ...parseConfigText(config, false), title, arrangement };
}

// Subtract a blurred copy to remove lighting gradients and faint paper lines.
function inkPage(canvas: HTMLCanvasElement) {
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext("2d")!;
  ctx.filter = `blur(${Math.max(5, canvas.width / 110)}px)`;
  ctx.drawImage(canvas, 0, 0);
  ctx.filter = "none";
  const bg = ctx.getImageData(0, 0, out.width, out.height).data;
  const image = canvas.getContext("2d")!.getImageData(0, 0, out.width, out.height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const ink = bg[i+1] - data[i+1] > 17 && bg[i+3] > 245;
    data[i] = data[i+1] = data[i+2] = ink ? 0 : 255;
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

function crop(page: HTMLCanvasElement, x: number, y: number, w: number, h: number, scale = 0.6, stretch = 1) {
  const out = document.createElement("canvas");
  out.width = Math.round(w * scale * stretch);
  out.height = Math.round(h * scale);
  out.getContext("2d")!.drawImage(page, x, y, w, h, 0, 0, out.width, out.height);
  return out;
}

/**
 * Runs OCR on the whole page for multi-pattern song sheets: the config block,
 * the title and the numeric arrangement beside the grids are all read together.
 */
export async function recognizeSongFromPage(
  canvas: HTMLCanvasElement,
  grid?: import("./geometry").Quad,
  configOnly = false,
  grids: import("./geometry").Quad[] = grid ? [grid] : [],
  budget = createOcrBudget(),
): Promise<SongOcrResult> {
  const best: SongOcrResult = {
    fields: {}, numbers: [], patchLetter: null, raw: "", title: null,
    arrangement: [], confidence: 0, engineText: "",
  };
  const quality: Partial<Record<keyof ScanConfig | "title" | "arrangement", number>> = {};
  const runAttempt = async (input: HTMLCanvasElement, psm: string, regionBonus = 0, bpmOnly = false) => {
    if (!hasTime(budget)) return;
    try {
      const { data } = await readPass(input, psm, budget);
      const text = data.text ?? "";
      const parsed = parseSongText(text);
      const confidence = Number(data.confidence ?? 0);
      const score = confidence + regionBonus;
      for (const key of ["bpm", "swing", "steps", "kit"] as const) {
        if (bpmOnly && key !== "bpm") continue;
        const value = parsed.fields[key];
        if (value !== undefined && score > (quality[key] ?? -1)) {
          Object.assign(best.fields, { [key]: value });
          quality[key] = score;
        }
      }
      if (!bpmOnly && parsed.title && score > (quality.title ?? -1)) {
        // Tesseract can read the capital pair NG as “we” on graph paper.
        // Only repair a mixed-case suffix after an all-caps word.
        best.title = parsed.title.replace(/(\b[A-Z]{2,} +)Sowe$/, "$1SONG");
        quality.title = score;
      }
      if (!bpmOnly && parsed.arrangement.length) {
        // A longer, credible read can recover repeated bars omitted by an earlier pass.
        const valid = parsed.arrangement.every(d => Number(d) >= 1 && (!grids.length || Number(d) <= grids.length));
        const orderScore = score + Math.min(parsed.arrangement.length, 32) * 2 + (valid ? 20 : 0);
        if (orderScore > (quality.arrangement ?? -1)) {
          best.arrangement = parsed.arrangement;
          quality.arrangement = orderScore;
        }
      }
      if (confidence > best.confidence) best.confidence = confidence;
      if (text.trim()) best.engineText += `${text}\n`;
    } catch {
      // A failed pass must not block editing the scanned grid.
    }
  };

  const complete = () => best.fields.bpm !== undefined && (configOnly || best.arrangement.length > 0);
  if (grids.length) {
    const points = grids.flat();
    const top = Math.max(0, Math.min(...points.map(p => p.y)) - 4);
    const bottom = Math.min(canvas.height, Math.max(...points.map(p => p.y)) + 4);
    const left = Math.max(0, Math.min(...points.map(p => p.x)) - 4);
    const right = Math.min(canvas.width, Math.max(...points.map(p => p.x)) + 4);
    const regions = [
      [0, 0, canvas.width, top],
      [right, top, canvas.width - right, bottom - top],
      [0, bottom, canvas.width, canvas.height - bottom],
      [0, top, left, bottom - top],
    ].filter(([, , w, h]) => w > 35 && h > 35);
    // Use full-resolution text outside the detected grids before trying the noisy page.
    // Limit each OCR image to ~1600 pixels on its longest edge.
    const strips = regions.map(([x, y, w, h]) => crop(canvas, x, y, w, h, Math.min(1.5, 1600 / Math.max(w, h))));
    for (let index = 0; index < strips.length; index++) {
      await runAttempt(strips[index], "6", 18);
      if (!hasTime(budget) || (complete() && (configOnly || best.title))) return best;
      if (index === 0 && top > 50 && best.fields.bpm === undefined) {
        // Read the large tempo line near the left header before spending time
        // scanning blank margins. Keep the label, not just the digits.
        const x = 0, y = Math.floor(top * .30);
        const w = Math.min(canvas.width, Math.max(left + 45, Math.round(canvas.width * .42)));
        const h = Math.max(20, Math.floor(top * .55));
        await runAttempt(crop(canvas, x, y, w, h, Math.min(2.4, 1600 / Math.max(w, h))), "6", 32, true);
      }
      if (!hasTime(budget) || (complete() && (configOnly || best.title))) return best;
      // A song with the title and order already found does not need OCR of
      // empty bottom/left margins just because an optional tempo was unclear.
      if (!configOnly && best.title && best.arrangement.length) break;
    }
    if (hasTime(budget) && top > 50 && best.fields.bpm === undefined) {
      // A printed or handwritten BPM often sits alone below TITLE at the left.
      // Isolating it from the optional config fields improves recognition of
      // the label without guessing an unlabelled number or replacing SONG/title.
      const headerWidth = Math.min(canvas.width, Math.max(left + 50, Math.round(canvas.width * .55)));
      const scale = Math.min(1.8, 1600 / Math.max(headerWidth, top));
      await runAttempt(crop(canvas, 0, 0, headerWidth, top, scale), "6", 24, true);
      if (best.fields.bpm === undefined) {
        const y = Math.floor(top * .23);
        await runAttempt(crop(canvas, 0, y, headerWidth, top - y, scale), "11", 24, true);
      }
    }
    if (!hasTime(budget) || (!configOnly && best.title && best.arrangement.length)) return best;
    if (!complete() || (!configOnly && !best.title)) {
      for (const strip of strips) {
        await runAttempt(enhanceStrip(strip), "11", 12);
        if (!hasTime(budget) || (complete() && (configOnly || best.title))) break;
      }
    }
    if (!hasTime(budget)) return best;
    if (!complete()) {
      // Lighting gradients and faint ruled paper can obscure the handwritten labels.
      const page = inkPage(canvas);
      if (top > 50 && !best.fields.bpm) {
        // Read the header at two aspect ratios for narrow handwritten digits.
        for (const stretch of [0.85, 1.5, 1]) {
          await runAttempt(crop(page, 0, 0, canvas.width, top - 4, 0.45, stretch), "6", 22);
          if (!hasTime(budget) || (best.fields.bpm && (configOnly || best.title))) break;
        }
      }
      for (const [x, y, w, h] of regions) {
        await runAttempt(crop(page, x, y, w, h, Math.min(1.3, 1600 / Math.max(w, h))), "6", 8);
        if (!hasTime(budget) || complete()) break;
      }
    }
    if (complete() || !hasTime(budget)) return best;
  }
  if (!hasTime(budget)) return best;
  const whole = crop(canvas, 0, 0, canvas.width, canvas.height, Math.min(1, 1800 / Math.max(canvas.width, canvas.height)));
  await runAttempt(whole, "11");
  if (!complete() && hasTime(budget)) await runAttempt(whole, "6");
  if (!complete() && hasTime(budget)) await runAttempt(enhanceStrip(whole), "11");

  return best;
}

export function countSongFields(result: SongOcrResult): number {
  return (
    countParsedFields(result.fields) +
    (result.title ? 1 : 0) +
    (result.arrangement.length > 0 ? 1 : 0)
  );
}
