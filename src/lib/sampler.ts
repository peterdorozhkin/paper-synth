export const SAMPLE_STEPS = 16;
export const DEFAULT_SAMPLE_SECONDS = 1.5;
export const MAX_SAMPLE_SECONDS = 8;
export const PAD_NAMES = ["Haze", "Fragment", "Metal", "Drift"] as const;
export type SamplePattern = boolean[][];
const EXISTING_DEMO_HITS = [[0, 10], [4, 13], [7, 15], [2, 12]];
export const emptySamplePattern = (): SamplePattern => PAD_NAMES.map(() => Array<boolean>(SAMPLE_STEPS).fill(false));
export function randomizeSamplePattern(): SamplePattern {
  return PAD_NAMES.map((_, index) => Array.from({length: SAMPLE_STEPS}, (_, step) =>
    step === (index * 3) % 16 || Math.random() < (index === 0 ? 0.11 : 0.075)));
}
export const defaultSamplePattern = (): SamplePattern => EXISTING_DEMO_HITS.map(row => Array.from({length: SAMPLE_STEPS}, (_,step) => row.includes(step)));
export function sanitizeSamplePattern(value: unknown): SamplePattern | undefined {
  if (!Array.isArray(value) || value.length !== PAD_NAMES.length) return undefined;
  return value.map(row => Array.from({length:SAMPLE_STEPS}, (_, step) => Array.isArray(row) && row[step] === true));
}
export function samplePatternFor(value?: SamplePattern): SamplePattern {
  return sanitizeSamplePattern(value) ?? defaultSamplePattern();
}


export interface SampleVoice {
  label?: string;
  buffer: AudioBuffer | null;
  steps: boolean[];
  gain: number;
  rate: number;
  muted: boolean;
}
export interface SamplerData {
  enabled: boolean;
  drumsEnabled: boolean;
  drumGain: number;
  sampleGain: number;
  voices: SampleVoice[];
}

export function parseSampleTime(value: string): number | undefined {
  const clean = value.trim();
  if (!clean) return undefined;
  if (!/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(clean)) throw new Error("Use seconds or mm:ss (e.g. 1:24.5).");
  const parts = clean.split(":").map(Number);
  if (parts.slice(1).some(n => n >= 60)) throw new Error("Use a valid timestamp.");
  const number = parts.reduce((total, part) => total * 60 + part, 0);
  if (!Number.isFinite(number) || number < 0) throw new Error("Use a valid timestamp.");
  return number;
}

export function sampleBounds(duration: number, start?: number, end?: number, random = false) {
  if (!Number.isFinite(duration) || duration < 0.05) throw new Error("No usable audio in this source.");
  const length = Math.min(DEFAULT_SAMPLE_SECONDS, duration);
  const a = random || (start === undefined && end === undefined)
    ? Math.random() * Math.max(0, duration - length)
    : start ?? Math.max(0, (end ?? length) - length);
  const b = random || end === undefined ? Math.min(duration, a + length) : Math.min(duration, end);
  if (a < 0 || a >= duration || b - a < 0.05 || b - a > MAX_SAMPLE_SECONDS + 0.001) {
    throw new Error("Choose a slice between 0.05 and 8 seconds, inside the source.");
  }
  return { start: a, end: b };
}

export function cropSample(source: AudioBuffer, start: number, end: number): AudioBuffer {
  const from = Math.floor(start * source.sampleRate);
  const length = Math.min(source.length - from, Math.floor((end - start) * source.sampleRate));
  if (length < 1) throw new Error("Empty sample.");
  const result = new AudioBuffer({ numberOfChannels: Math.min(2, source.numberOfChannels), length, sampleRate: source.sampleRate });
  for (let channel = 0; channel < result.numberOfChannels; channel++) {
    result.getChannelData(channel).set(source.getChannelData(channel).subarray(from, from + length));
  }
  return result;
}

/** Four original, synthesized textures for instant audition without fetching copyrighted material. */
export function createDemoSample(index: number): AudioBuffer {
  const sampleRate = 22050;
  const length = Math.round(sampleRate * [1.35, 0.93, 0.48, 1.8][index]);
  const buffer = new AudioBuffer({ length, sampleRate, numberOfChannels: 1 });
  const samples = buffer.getChannelData(0);
  let seed = 41 + index * 149, smooth = 0;
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate, phase = t / (length / sampleRate);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    smooth += (noise - smooth) * (index === 2 ? 0.22 : 0.025);
    const envelope = Math.min(1, t / 0.025) * Math.pow(1 - phase, index === 2 ? 4 : 1.7);
    const osc = (hz: number) => Math.sin(2 * Math.PI * hz * t);
    const sound = index === 0 ? (osc(146.83) + osc(220.0 + 1.2 * osc(0.6)) + osc(293.66)) * 0.12 + smooth * 0.4
      : index === 1 ? Math.sin(2 * Math.PI * 196 * t + 2.4 * osc(302)) * 0.22 * (0.65 + 0.35 * osc(7)) + smooth * 0.23
      : index === 2 ? (osc(863) + osc(1317) + osc(2083)) * 0.10 + smooth * 0.32
      : (osc(110) + osc(164.81 + 2 * osc(0.85)) + osc(261.63)) * 0.09 + smooth * 0.5;
    samples[i] = envelope * sound;
  }
  return buffer;
}

export function samplePeaks(buffer: AudioBuffer | null, count = 94): number[] {
  if (!buffer) return Array(count).fill(0.035);
  const samples = buffer.getChannelData(0), stride = Math.max(1, Math.floor(samples.length / count));
  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    let peak = 0;
    for (let j = i * stride; j < Math.min(samples.length, (i + 1) * stride); j++) peak = Math.max(peak, Math.abs(samples[j]));
    result.push(peak);
  }
  const max = Math.max(0.02, ...result);
  return result.map(p => Math.max(0.028, p / max));
}
