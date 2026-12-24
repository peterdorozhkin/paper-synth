import type { SamplerData, SamplePattern } from "./sampler";
import { renderTomFx } from "./dust";
import {
  clamp,
  TRACK_IDS,
  type BaseKitId,
  type KitId,
  type MuteMap,
  type Pattern,
  type TrackId,
  type TrackSettingsMap,
} from "./types";

export interface EngineSongSection {
  /** Physical column in the arrangement editor, not the compact playback index. */
  slotIndex?: number;
  letter: string;
  steps: number;
  pattern: Pattern;
  sampleSteps?: SamplePattern;
}

export interface EngineData {
  bpm: number;
  swing: number;
  steps: number;
  kit: KitId;
  pattern: Pattern;
  sampleSteps?: SamplePattern;
  trackSettings: TrackSettingsMap;
  mutes: MuteMap;
  drive: number;
  space: number;
  /** When present, the engine plays this letter sequence instead of `pattern`. */
  song?: EngineSongSection[] | null;
}

interface KitSynth {
  kickF: number;
  kickPitch: number;
  kickDecay: number;
  snareF: number;
  snareDecay: number;
  snareTone: number;
  clapF: number;
  clapDecay: number;
  hatCut: number;
  hatDecay: number;
  openDecay: number;
  rimF: number;
  rimMod: number;
  rimDecay: number;
  tomF: number;
  tomDecay: number;
  tomFxF: number;
  tomFxDecay: number;
  masterCut: number;
  reverbSeconds: number;
  reverbDecay: number;
  reverbLift: number;
  delayMix: number;
  humanize: number;
}

const BASE_KIT_SYNTH: Record<BaseKitId, KitSynth> = {
  dust: {
    kickF: 48,
    kickPitch: 3.3,
    kickDecay: 0.36,
    snareF: 178,
    snareDecay: 0.15,
    snareTone: 0.92,
    clapF: 1180,
    clapDecay: 0.2,
    hatCut: 7100,
    hatDecay: 0.034,
    openDecay: 0.27,
    rimF: 560,
    rimMod: 2.16,
    rimDecay: 0.085,
    tomF: 88,
    tomDecay: 0.32,
    tomFxF: 105,
    tomFxDecay: 0.43,
    masterCut: 13200,
    reverbSeconds: 2.6,
    reverbDecay: 2.6,
    reverbLift: 1,
    delayMix: 0.85,
    humanize: 0.004,
  },
  glass: {
    kickF: 53,
    kickPitch: 3.9,
    kickDecay: 0.27,
    snareF: 218,
    snareDecay: 0.1,
    snareTone: 1.16,
    clapF: 1620,
    clapDecay: 0.13,
    hatCut: 8800,
    hatDecay: 0.022,
    openDecay: 0.19,
    rimF: 760,
    rimMod: 2.74,
    rimDecay: 0.06,
    tomF: 112,
    tomDecay: 0.2,
    tomFxF: 142,
    tomFxDecay: 0.29,
    masterCut: 16800,
    reverbSeconds: 1.8,
    reverbDecay: 3.1,
    reverbLift: 0.72,
    delayMix: 1.1,
    humanize: 0.0025,
  },
  rain: {
    kickF: 44,
    kickPitch: 2.8,
    kickDecay: 0.44,
    snareF: 152,
    snareDecay: 0.22,
    snareTone: 0.76,
    clapF: 980,
    clapDecay: 0.28,
    hatCut: 5900,
    hatDecay: 0.042,
    openDecay: 0.36,
    rimF: 490,
    rimMod: 1.72,
    rimDecay: 0.14,
    tomF: 78,
    tomDecay: 0.42,
    tomFxF: 82,
    tomFxDecay: 0.53,
    masterCut: 9800,
    reverbSeconds: 3.6,
    reverbDecay: 2.15,
    reverbLift: 1.42,
    delayMix: 0.62,
    humanize: 0.007,
  },
};

/** Curated remixes of the existing instrument voices. Only pre-existing voice
 * definitions are used; per-kit knob presets are applied in patterns.ts. */
const { dust, glass, rain } = BASE_KIT_SYNTH;
const KIT_SYNTH: Record<KitId, KitSynth> = {
  ...BASE_KIT_SYNTH,
  tunnel: { ...dust, kickF: rain.kickF, kickPitch: rain.kickPitch, kickDecay: rain.kickDecay,
    snareF: glass.snareF, snareDecay: glass.snareDecay, snareTone: glass.snareTone,
    hatCut: glass.hatCut, hatDecay: glass.hatDecay, openDecay: glass.openDecay,
    reverbSeconds: glass.reverbSeconds, reverbDecay: glass.reverbDecay, reverbLift: glass.reverbLift },
  chrome: { ...glass, kickF: dust.kickF, kickPitch: dust.kickPitch, kickDecay: dust.kickDecay,
    clapF: dust.clapF, clapDecay: dust.clapDecay, tomF: dust.tomF, tomDecay: dust.tomDecay },
  hush: { ...rain, kickF: dust.kickF, kickPitch: dust.kickPitch, kickDecay: dust.kickDecay,
    rimF: dust.rimF, rimMod: dust.rimMod, rimDecay: dust.rimDecay,
    tomFxF: dust.tomFxF, tomFxDecay: dust.tomFxDecay },
};

const REVERB_SEND: Record<TrackId, number> = {
  kick: 0.035,
  snare: 0.22,
  clap: 0.34,
  hat: 0.045,
  open: 0.3,
  rim: 0.42,
  tom: 0.16,
  dust: 0.32,
};

const DELAY_SEND: Record<TrackId, number> = {
  kick: 0,
  snare: 0.07,
  clap: 0.1,
  hat: 0.015,
  open: 0.05,
  rim: 0.32,
  tom: 0.06,
  dust: 0.2,
};

const VELOCITY: Record<TrackId, number> = {
  kick: 1,
  snare: 0.9,
  clap: 0.92,
  hat: 0.94,
  open: 0.9,
  rim: 0.9,
  tom: 0.88,
  dust: 0.86,
};

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.11;

function makeWhiteNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
  }
  return buffer;
}

function makeImpulse(
  ctx: BaseAudioContext,
  seconds: number,
  decayPower: number,
): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let smooth = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      // Darkening tail: the low-pass closes as the impulse decays.
      const cutoff = 0.55 * Math.pow(1 - t, 1.5) + 0.035;
      const white = Math.random() * 2 - 1;
      smooth += cutoff * (white - smooth);
      const envelope = Math.pow(1 - t, decayPower);
      // A small pre-delay keeps the reverb from smearing transients.
      const preDelay = Math.floor(ctx.sampleRate * 0.012);
      if (i >= preDelay) {
        data[i] = smooth * envelope * 1.4;
      }
    }
  }
  return buffer;
}

function makeDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const size = 2048;
  const curve = new Float32Array(new ArrayBuffer(size * 4));
  const k = 0.8 + amount * 3.6;
  const norm = Math.tanh(k);
  for (let i = 0; i < size; i += 1) {
    const x = (i / (size - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x) / norm;
  }
  return curve;
}

export class DrumEngine {
  private ctx: AudioContext | OfflineAudioContext | null = null;
  private data: EngineData;
  private onStep: (step: number, section?: number, slotIndex?: number) => void;

  private mixIn: GainNode | null = null;
  private drumBus: GainNode | null = null;
  private sampleBus: GainNode | null = null;
  private drumAnalyser: AnalyserNode | null = null;
  private sampleAnalyser: AnalyserNode | null = null;
  private sampleVoiceGains: GainNode[] = [];
  private drivePre: GainNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private drivePost: GainNode | null = null;
  private tone: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private master: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private levelBuffer: Float32Array<ArrayBuffer> | null = null;

  private reverbIn: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private reverbReturn: GainNode | null = null;
  private delayIn: GainNode | null = null;
  private delay: DelayNode | null = null;
  private delayFilter: BiquadFilterNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayReturn: GainNode | null = null;

  private trackIn = {} as Record<TrackId, GainNode>;
  private trackLevel = {} as Record<TrackId, GainNode>;
  private trackPan = {} as Record<TrackId, StereoPannerNode>;

  private noiseBuffer: AudioBuffer | null = null;
  private tomFxBuffers: Partial<Record<KitId, AudioBuffer>> = {};
  private impulseBuffers: Partial<Record<KitId, AudioBuffer>> = {};
  private currentKit: KitId | null = null;

  private sampler: SamplerData | null = null;
  private samplerStep = 0;
  private sampleSources = new Set<AudioBufferSourceNode>();
  private playing = false;
  private nextStep = 0;
  private nextStepTime = 0;
  private songIndex = 0;
  private songStep = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private raf: number | null = null;
  private uiQueue: Array<{ step: number; time: number; endTime: number; section?: number; samplerStep: number; slotIndex?: number; drumLetter?:string }> = [];
  private lastUiEvent: (typeof this.uiQueue)[number] | null = null;
  private lastDrive = -1;

  constructor(data: EngineData, onStep: (step: number, section?: number, slotIndex?: number) => void) {
    this.data = data;
    this.onStep = onStep;
  }

  /** Render the same voices and effects as live playback, without touching its clock. */
  static async render(data: EngineData, sampler?: SamplerData | null) {
    if (data.song?.length === 0) throw new Error("No clips in the arrangement.");
    const rate = 44100;
    const sections = data.song ?? [data];
    const stepDuration = 15 / data.bpm;
    const duration = sections.reduce((sum, section) => sum + section.steps, 0) * stepDuration;
    // Pre-roll a cycle for loops, so delay and reverb carry across the seam.
    const start = data.song ? 0.2 : duration + 0.2;
    const sampleTail = sampler?.enabled ? Math.max(0, ...sampler.voices.map(voice => (voice.buffer?.duration ?? 0) / voice.rate)) : 0;
    const tail = data.song ? Math.max(2, KIT_SYNTH[data.kit].reverbSeconds, sampleTail) : 0;
    const offset = Math.round(start * rate);
    const length = Math.round((duration + tail) * rate);
    const context = new OfflineAudioContext(2, offset + length, rate);
    const engine = new DrumEngine(data, () => {});
    engine.ctx = context;
    if (sampler) engine.sampler = sampler;
    engine.buildGraph(context);
    const schedule = (base: number) => {
      let cursor = 0;
      for (const section of sections) {
        for (let step = 0; step < section.steps; step++) {
          engine.scheduleStep(step, base + cursor * stepDuration, section.pattern, section.steps, undefined, section.sampleSteps);
          cursor++;
        }
      }
    };
    if (!data.song) schedule(0.2);
    schedule(start);
    return { audio: await context.startRendering(), offset, length };
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Fractional grid position from the actual audio clock, not a UI timer. */
  getPlaybackCursor(): { step: number; progress: number; samplerStep: number } | null {
    if (!this.playing || !this.ctx) return null;
    const now = this.ctx.currentTime;
    let event = this.lastUiEvent;
    let next = this.uiQueue[0];
    // The animation frame may run just before the UI event queue is flushed.
    for (let i = 0; i < this.uiQueue.length && this.uiQueue[i].time <= now; i++) {
      event = this.uiQueue[i];
      next = this.uiQueue[i + 1];
    }
    if (!event) return null;
    const end = next?.time ?? event.endTime;
    return { step: event.step, samplerStep: event.samplerStep, progress: clamp((now - event.time) / Math.max(0.001, end - event.time), 0, 1) };
  }

  /** Quantize a live drum tap to the nearest actual swung step onset. */
  getRecordingTarget(): { step: number; letter?: string } | null {
    if (!this.playing || !this.ctx) return null;
    const now = this.ctx.currentTime;
    let previous = this.lastUiEvent;
    let upcoming: (typeof this.uiQueue)[number] | undefined;
    for (const event of this.uiQueue) {
      if (event.time <= now) previous = event;
      else { upcoming = event; break; }
    }
    const song = this.data.song;
    const indexOf = (event: {section?:number;slotIndex?:number}) => event.slotIndex!==undefined
      ? song?.findIndex(section=>section.slotIndex===event.slotIndex) : event.section;
    const result = (event: { step: number; section?: number; slotIndex?:number;drumLetter?:string }) => {
      const index=indexOf(event);
      const letter=index===undefined||index<0?undefined:song?.[index]?.letter;
      return {step:event.step,...(letter && (event.drumLetter===undefined||event.drumLetter===letter)?{letter}:{})};
    };
    if (!previous) return upcoming ? result(upcoming) : null;
    if (!upcoming) {
      // The next onset can be outside the scheduler lookahead at low BPM.
      // Project it from the previous event, preserving odd lengths and song wraps.
      const section = indexOf(previous);
      const length = song && section !== undefined ? song[section]?.steps : this.data.steps;
      if (!length || now > previous.endTime + 15 / this.data.bpm) return null;
      const step = (previous.step + 1) % length;
      const nextSection = section !== undefined && song?.length && step === 0
        ? (section + 1) % song.length : section;
      return result(now - previous.time < previous.endTime - now
        ? previous : { step, section: nextSection });
    }
    return result(now - previous.time < upcoming.time - now ? previous : upcoming);
  }

  setData(data: EngineData): void {
    const previous = this.data;
    const kitChanged = data.kit !== previous.kit;
    // Keep the scheduling clock running during live arrangement edits. The
    // old compact array index can change when a physical slot is removed.
    if(this.playing && previous.song?.length && data.song?.length && previous.song!==data.song){
      const old=previous.song[this.songIndex];
      if(old?.slotIndex!==undefined){
        const same=data.song.findIndex(section=>section.slotIndex===old.slotIndex);
        if(same>=0){
          this.songIndex=same;
          if(this.songStep>=data.song[same].steps) this.songStep=0;
        }else{
          const next=data.song.findIndex(section=>(section.slotIndex??-1)>old.slotIndex!);
          this.songIndex=next>=0?next:0;this.songStep=0;
        }
      } else if(this.songIndex>=data.song.length){this.songIndex=0;this.songStep=0;}
    }
    this.data = data;
    // Pattern, mute and arrangement updates are read by the scheduler. They
    // do not need to rewrite every AudioParam in the mixer on each pad click.
    if (this.ctx && (kitChanged || data.trackSettings !== previous.trackSettings ||
      data.drive !== previous.drive || data.space !== previous.space || data.bpm !== previous.bpm)) {
      this.applyData(kitChanged);
    }
  }

  async ensure(): Promise<AudioContext> {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error("Web Audio API is not available in this browser");
      this.ctx = new Ctor({ latencyHint: "interactive" });
      this.buildGraph(this.ctx);
    }
    if (!("close" in this.ctx)) throw new Error("Offline engine");
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  async play(): Promise<void> {
    if (this.data.song?.length === 0) return;
    const ctx = await this.ensure();
    if (this.playing || this.data.song?.length === 0) return;
    this.playing = true;
    this.nextStep = 0;
    this.samplerStep = 0;
    this.songIndex = 0;
    this.songStep = 0;
    this.nextStepTime = ctx.currentTime + 0.075;
    this.uiQueue = [];
    this.lastUiEvent = null;
    this.timer = setInterval(() => this.schedulerTick(), LOOKAHEAD_MS);
    this.schedulerTick();
    this.raf = requestAnimationFrame(() => this.flushUiQueue());
  }

  setSampler(data: SamplerData): void {
    this.sampler = data;
    this.applySamplerMix();
  }

  private applySamplerMix(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const data = this.sampler;
    this.drumBus?.gain.setTargetAtTime(data?.drumsEnabled === false ? 0 : clamp(data?.drumGain ?? 1, 0, 1), t, 0.015);
    this.sampleBus?.gain.setTargetAtTime(data?.enabled === false ? 0 : clamp(data?.sampleGain ?? 1, 0, 1), t, 0.015);
    this.sampleVoiceGains.forEach((node, i) => {
      const voice = data?.voices[i];
      node.gain.setTargetAtTime(voice?.muted ? 0 : clamp(voice?.gain ?? 1, 0, 1), t, 0.015);
    });
  }

  private stopSamples(): void {
    for (const source of this.sampleSources) {
      try { source.stop(); } catch { /* already stopped */ }
    }
    this.sampleSources.clear();
  }

  async previewSample(index: number): Promise<void> {
    const ctx = await this.ensure();
    this.triggerSample(index, ctx.currentTime + 0.015, true);
  }

  private triggerSample(index: number, time: number, preview = false): void {
    const ctx = this.ctx;
    const voice = this.sampler?.voices[index];
    const channel = this.sampleVoiceGains[index];
    if (!ctx || !channel || !voice?.buffer || (!preview && voice.muted)) return;
    if ("close" in ctx && this.sampleSources.size >= 24) {
      const oldest = this.sampleSources.values().next().value;
      if (oldest) { try { oldest.stop(); } catch {} this.sampleSources.delete(oldest); }
    }
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = voice.buffer;
    source.playbackRate.value = voice.rate;
    const start = Math.max(ctx.currentTime, time);
    const duration = voice.buffer.duration / voice.rate;
    const volume = 0.65;
    const fade = Math.min(0.012, duration / 4);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + fade);
    gain.gain.setValueAtTime(volume, start + duration - fade);
    gain.gain.linearRampToValueAtTime(0, start + duration);
    source.connect(gain).connect(channel);
    this.sampleSources.add(source);
    source.onended = () => { this.sampleSources.delete(source); source.disconnect(); gain.disconnect(); };
    source.start(start);
  }

  stop(): void {
    this.playing = false;
    this.stopSamples();
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.raf !== null) {
      cancelAnimationFrame(this.raf);
      this.raf = null;
    }
    this.uiQueue = [];
    this.lastUiEvent = null;
    this.onStep(-1);
  }

  async preview(track: TrackId, delay = 0.025): Promise<void> {
    const ctx = await this.ensure();
    const t = ctx.currentTime + delay;
    this.triggerTrack(track, t, 1, true);
  }

  readInstrumentWave(lane: "drums" | "samples", data: Float32Array<ArrayBuffer>): void {
    const analyser = lane === "drums" ? this.drumAnalyser : this.sampleAnalyser;
    if (analyser) analyser.getFloatTimeDomainData(data);
    else data.fill(0);
  }

  readSpectrum(bins: Uint8Array<ArrayBuffer>): void {
    if (this.analyser) this.analyser.getByteFrequencyData(bins);
    else bins.fill(0);
  }

  getLevel(): number {
    if (!this.analyser || !this.levelBuffer) return 0;
    this.analyser.getFloatTimeDomainData(this.levelBuffer);
    let sum = 0;
    for (let i = 0; i < this.levelBuffer.length; i += 1) {
      sum += this.levelBuffer[i] * this.levelBuffer[i];
    }
    const rms = Math.sqrt(sum / this.levelBuffer.length);
    return clamp(Math.pow(rms * 5.2, 0.72), 0, 1);
  }

  destroy(): void {
    this.stop();
    if (this.ctx) {
      if ("close" in this.ctx) void this.ctx.close();
      this.ctx = null;
    }
  }

  // ---------------------------------------------------------------- graph ---

  private buildGraph(ctx: BaseAudioContext): void {
    this.noiseBuffer = makeWhiteNoise(ctx, 4);
    this.levelBuffer = new Float32Array(new ArrayBuffer(512 * 4));

    this.mixIn = ctx.createGain();
    this.mixIn.gain.value = 1;
    this.drumBus = ctx.createGain();
    this.sampleBus = ctx.createGain();
    this.drumBus.gain.value = this.sampler?.drumsEnabled === false ? 0 : (this.sampler?.drumGain ?? 1);
    this.sampleBus.gain.value = this.sampler?.enabled === false ? 0 : (this.sampler?.sampleGain ?? 1);
    this.drumAnalyser = ctx.createAnalyser();
    this.sampleAnalyser = ctx.createAnalyser();
    this.drumAnalyser.fftSize = 512;
    this.sampleAnalyser.fftSize = 512;
    this.drumBus.connect(this.drumAnalyser).connect(this.mixIn);
    this.sampleBus.connect(this.sampleAnalyser).connect(this.mixIn);
    this.sampleVoiceGains = Array.from({length: 4}, () => {
      const gain = ctx.createGain();
      gain.connect(this.sampleBus!);
      return gain;
    });

    this.drivePre = ctx.createGain();
    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = "2x";
    this.drivePost = ctx.createGain();
    this.tone = ctx.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.Q.value = 0.35;
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -13;
    this.compressor.knee.value = 16;
    this.compressor.ratio.value = 3.2;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.16;
    this.master = ctx.createGain();
    this.master.gain.value = 0.86;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.4;

    this.mixIn
      .connect(this.drivePre)
      .connect(this.shaper)
      .connect(this.drivePost)
      .connect(this.tone)
      .connect(this.compressor)
      .connect(this.master)
      .connect(this.analyser)
      .connect(ctx.destination);

    // Dark plate-ish convolution reverb.
    this.reverbIn = ctx.createGain();
    const reverbHighpass = ctx.createBiquadFilter();
    reverbHighpass.type = "highpass";
    reverbHighpass.frequency.value = 190;
    this.convolver = ctx.createConvolver();
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = 0.3;
    this.reverbIn
      .connect(reverbHighpass)
      .connect(this.convolver)
      .connect(this.reverbReturn)
      .connect(this.drumBus);

    // Dotted-eighth delay with a darkened feedback path.
    this.delayIn = ctx.createGain();
    this.delay = ctx.createDelay(2);
    this.delayFilter = ctx.createBiquadFilter();
    this.delayFilter.type = "lowpass";
    this.delayFilter.frequency.value = 2600;
    this.delayFilter.Q.value = 0.4;
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0.33;
    this.delayReturn = ctx.createGain();
    this.delayReturn.gain.value = 0.26;
    const delayHighpass = ctx.createBiquadFilter();
    delayHighpass.type = "highpass";
    delayHighpass.frequency.value = 260;
    this.delayIn
      .connect(this.delay)
      .connect(delayHighpass)
      .connect(this.delayFilter)
      .connect(this.delayReturn)
      .connect(this.drumBus);
    this.delayFilter.connect(this.delayFeedback).connect(this.delay);

    for (const id of TRACK_IDS) {
      const input = ctx.createGain();
      const level = ctx.createGain();
      const pan = ctx.createStereoPanner();
      const revSend = ctx.createGain();
      const delSend = ctx.createGain();
      revSend.gain.value = REVERB_SEND[id];
      delSend.gain.value = DELAY_SEND[id];
      level.gain.value = 0;

      input.connect(level).connect(pan).connect(this.drumBus);
      pan.connect(revSend).connect(this.reverbIn);
      pan.connect(delSend).connect(this.delayIn);

      this.trackIn[id] = input;
      this.trackLevel[id] = level;
      this.trackPan[id] = pan;
    }

    this.applyData(true);
    this.applySamplerMix();
  }

  private applyData(kitChanged = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.mixIn) return;

    const kit = KIT_SYNTH[this.data.kit];
    const now = ctx.currentTime;

    // Mixer levels and panning.
    for (const id of TRACK_IDS) {
      const settings = this.data.trackSettings[id];
      this.trackLevel[id].gain.setTargetAtTime(clamp(settings.level, 0, 1), now, 0.025);
      this.trackPan[id].pan.setTargetAtTime(clamp(settings.pan, -1, 1), now, 0.025);
    }

    // Drive and master tone.
    const drive = clamp(this.data.drive, 0, 1);
    if (drive !== this.lastDrive && this.shaper && this.drivePre && this.drivePost) {
      this.lastDrive = drive;
      this.shaper.curve = makeDriveCurve(drive);
      this.drivePre.gain.setTargetAtTime(1 + drive * 1.25, now, 0.03);
      this.drivePost.gain.setTargetAtTime(0.9 / (1 + drive * 0.72), now, 0.03);
    }
    this.tone?.frequency.setTargetAtTime(kit.masterCut, now, 0.04);

    // Space: one macro controls both reverb return and echo return.
    const space = clamp(this.data.space, 0, 1);
    this.reverbReturn?.gain.setTargetAtTime(space * 0.88 * kit.reverbLift, now, 0.04);
    this.delayReturn?.gain.setTargetAtTime(space * 0.6 * kit.delayMix, now, 0.04);

    const stepSeconds = 60 / clamp(this.data.bpm, 40, 220) / 4;
    this.delay?.delayTime.setTargetAtTime(stepSeconds * 3, now, 0.04);

    if (kitChanged || this.currentKit !== this.data.kit) {
      this.currentKit = this.data.kit;
      this.getTomFxBuffer(ctx, kit);
      if (this.convolver) {
        let impulse = this.impulseBuffers[this.data.kit];
        if (!impulse) {
          impulse = makeImpulse(ctx, kit.reverbSeconds, kit.reverbDecay);
          this.impulseBuffers[this.data.kit] = impulse;
        }
        this.convolver.buffer = impulse;
      }
    }
  }

  // ------------------------------------------------------------ scheduler ---

  private schedulerTick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    const song = this.data.song ?? null;
    // Explicitly empty song data must never fall back to the currently edited pattern.
    if (song?.length === 0) { this.stop(); return; }

    const stepSeconds = 60 / clamp(this.data.bpm, 40, 220) / 4;
    // Background tabs or a slow device can suspend timers. Skip missed beats
    // rather than synthesizing a burst of hundreds of overdue drum hits.
    if (this.nextStepTime < ctx.currentTime - stepSeconds) {
      const missed = Math.ceil((ctx.currentTime - this.nextStepTime) / stepSeconds);
      this.nextStepTime += missed * stepSeconds;
      this.samplerStep = (this.samplerStep + missed) % 16;
      if (song) {
        const lengths = song.map(section => clamp(Math.round(section.steps), 4, 64));
        const total = lengths.reduce((sum, length) => sum + length, 0);
        const sectionIndex = clamp(this.songIndex, 0, song.length - 1);
        const absolute = lengths.slice(0, sectionIndex).reduce((sum, length) => sum + length, 0) + this.songStep;
        let position = (absolute + missed) % total;
        this.songIndex = 0;
        while (position >= lengths[this.songIndex]) position -= lengths[this.songIndex++];
        this.songStep = position;
      } else {
        const steps = clamp(Math.round(this.data.steps), 4, 64);
        this.nextStep = (this.nextStep + missed) % steps;
      }
      this.uiQueue = this.uiQueue.filter(event => event.time >= ctx.currentTime);
    }

    while (this.nextStepTime < ctx.currentTime + SCHEDULE_AHEAD) {

      if (song) {
        if (this.songIndex >= song.length) this.songIndex = 0;
        if (this.songIndex < 0) this.songIndex = 0;
        const section = song[this.songIndex];
        const sectionSteps = clamp(Math.round(section.steps), 4, 64);
        if (this.songStep >= sectionSteps) this.songStep = 0;

        this.scheduleStep(
          this.songStep,
          this.nextStepTime,
          section.pattern,
          sectionSteps,
          this.songIndex,
          section.sampleSteps,
        );
        this.nextStepTime += stepSeconds;
        this.songStep += 1;
        if (this.songStep >= sectionSteps) {
          this.songStep = 0;
          this.songIndex = (this.songIndex + 1) % song.length;
        }
      } else {
        const steps = clamp(Math.round(this.data.steps), 4, 64);
        if (this.nextStep >= steps) this.nextStep = 0;
        this.scheduleStep(this.nextStep, this.nextStepTime, this.data.pattern, steps);
        this.nextStepTime += stepSeconds;
        this.nextStep = (this.nextStep + 1) % steps;
      }
    }
  }

  private scheduleStep(
    step: number,
    baseTime: number,
    pattern: Pattern,
    steps: number,
    section?: number,
    sampleSteps?: SamplePattern,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (step >= steps) return;

    const stepSeconds = 60 / clamp(this.data.bpm, 40, 220) / 4;
    const swingDelay = Math.max(0, (this.data.swing / 100) * 2 - 1) * stepSeconds;
    const time = baseTime + (step % 2 === 1 ? swingDelay : 0);

    const onBeat = step % 4 === 0;
    const accent = onBeat ? 1 : 0.87;

    for (const id of TRACK_IDS) {
      if (this.sampler && !this.sampler.drumsEnabled) break;
      if (this.data.mutes[id]) continue;
      if (!pattern[id]?.[step]) continue;
      this.triggerTrack(id, time + this.humanizeOffset(id), accent * VELOCITY[id], false);
    }

    const sampleStep = section !== undefined || sampleSteps ? step % 16 : this.samplerStep;
    if (this.sampler?.enabled) {
      this.sampler.voices.forEach((voice, index) => {
        if ((sampleSteps?.[index] ?? voice.steps)[sampleStep]) this.triggerSample(index, time);
      });
    }
    this.samplerStep = (sampleStep + 1) % 16;
    const nextStep = (step + 1) % steps;
    const endTime = baseTime + stepSeconds + (nextStep % 2 === 1 ? swingDelay : 0);
    const scheduled=section!==undefined?this.data.song?.[section]:undefined;
    this.uiQueue.push({ step, time, endTime, section, samplerStep: sampleStep, slotIndex:scheduled?.slotIndex, drumLetter:scheduled?.letter });
  }

  private humanizeOffset(id: TrackId): number {
    const kit = KIT_SYNTH[this.data.kit];
    if (id === "kick") return 0;
    const amount = id === "hat" ? 0.7 : 1;
    return (Math.random() * 2 - 1) * kit.humanize * amount;
  }

  private flushUiQueue(): void {
    if (!this.playing || !this.ctx) {
      this.raf = null;
      return;
    }
    const now = this.ctx.currentTime;
    while (this.uiQueue.length > 0 && this.uiQueue[0].time <= now) {
      const event = this.uiQueue.shift();
      if (event) {
        this.lastUiEvent = event;
        this.onStep(event.step, event.section, event.slotIndex);
      }
    }
    this.raf = requestAnimationFrame(() => this.flushUiQueue());
  }

  // -------------------------------------------------------------- voices ---

  private triggerTrack(track: TrackId, time: number, velocity: number, preview: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const safeTime = Math.max(time, ctx.currentTime + 0.005);
    const settings = this.data.trackSettings[track];
    const kit = KIT_SYNTH[this.data.kit];
    const pitch = Math.pow(2, (clamp(settings.tune, -1, 1) * 7) / 12);
    const decayMul = Math.pow(2, clamp(settings.decay, -1, 1));
    // Previews ignore the mixer, but should still be audible when level is low.
    const vel = preview ? Math.max(0.82, velocity) : velocity;

    switch (track) {
      case "kick":
        this.voiceKick(safeTime, vel, kit, pitch, decayMul);
        break;
      case "snare":
        this.voiceSnare(safeTime, vel, kit, pitch, decayMul);
        break;
      case "clap":
        this.voiceClap(safeTime, vel, kit, pitch, decayMul);
        break;
      case "hat":
        this.voiceHat(safeTime, vel, kit, pitch, decayMul, false);
        break;
      case "open":
        this.voiceHat(safeTime, vel, kit, pitch, decayMul, true);
        break;
      case "rim":
        this.voiceRim(safeTime, vel, kit, pitch, decayMul);
        break;
      case "tom":
        this.voiceTom(safeTime, vel, kit, pitch, decayMul);
        break;
      case "dust":
        this.voiceTomFx(safeTime, vel, kit, pitch, decayMul);
        break;
    }
  }

  private noiseSource(time: number, duration: number): AudioBufferSourceNode {
    const ctx = this.ctx as BaseAudioContext;
    const buffer = this.noiseBuffer as AudioBuffer;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const maxOffset = Math.max(0, buffer.duration - duration - 0.05);
    source.start(time, Math.random() * maxOffset, duration);
    return source;
  }

  private voiceKick(
    t: number,
    vel: number,
    kit: KitSynth,
    pitch: number,
    decayMul: number,
  ): void {
    const ctx = this.ctx as BaseAudioContext;
    const out = this.trackIn.kick;
    const f = kit.kickF * pitch;
    const duration = Math.max(0.14, kit.kickDecay * decayMul);

    const body = ctx.createOscillator();
    body.type = "sine";
    body.frequency.setValueAtTime(f * kit.kickPitch, t);
    body.frequency.exponentialRampToValueAtTime(f * 1.22, t + 0.045);
    body.frequency.exponentialRampToValueAtTime(f, t + 0.15);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, t);
    bodyGain.gain.exponentialRampToValueAtTime(0.95 * vel, t + 0.006);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    body.connect(bodyGain).connect(out);
    body.start(t);
    body.stop(t + duration + 0.05);

    // Second harmonic gives the sub some definition on small speakers.
    const knock = ctx.createOscillator();
    knock.type = "triangle";
    knock.frequency.setValueAtTime(f * 2 * kit.kickPitch, t);
    knock.frequency.exponentialRampToValueAtTime(f * 2, t + 0.06);
    const knockGain = ctx.createGain();
    knockGain.gain.setValueAtTime(0.0001, t);
    knockGain.gain.exponentialRampToValueAtTime(0.17 * vel, t + 0.004);
    knockGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09 * Math.sqrt(decayMul));
    knock.connect(knockGain).connect(out);
    knock.start(t);
    knock.stop(t + 0.16);

    const click = this.noiseSource(t, 0.05);
    const clickHighpass = ctx.createBiquadFilter();
    clickHighpass.type = "highpass";
    clickHighpass.frequency.value = 1600;
    const clickLowpass = ctx.createBiquadFilter();
    clickLowpass.type = "lowpass";
    clickLowpass.frequency.value = 5600;
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.24 * vel, t);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
    click
      .connect(clickHighpass)
      .connect(clickLowpass)
      .connect(clickGain)
      .connect(out);
  }

  private voiceSnare(
    t: number,
    vel: number,
    kit: KitSynth,
    pitch: number,
    decayMul: number,
  ): void {
    const ctx = this.ctx as BaseAudioContext;
    const out = this.trackIn.snare;
    const f = kit.snareF * pitch;
    const bodyDecay = Math.max(0.07, kit.snareDecay * 0.72 * decayMul);
    const noiseDecay = Math.max(0.09, kit.snareDecay * 1.45 * decayMul);

    // Two detuned shells: a hollow triangle and a rounder sine.
    const shell = ctx.createOscillator();
    shell.type = "triangle";
    shell.frequency.setValueAtTime(f * 1.45, t);
    shell.frequency.exponentialRampToValueAtTime(f, t + 0.055);
    const shellGain = ctx.createGain();
    shellGain.gain.setValueAtTime(0.0001, t);
    shellGain.gain.exponentialRampToValueAtTime(0.5 * vel, t + 0.004);
    shellGain.gain.exponentialRampToValueAtTime(0.0001, t + bodyDecay);
    shell.connect(shellGain).connect(out);
    shell.start(t);
    shell.stop(t + bodyDecay + 0.05);

    const shell2 = ctx.createOscillator();
    shell2.type = "sine";
    shell2.frequency.setValueAtTime(f * 1.92, t);
    shell2.frequency.exponentialRampToValueAtTime(f * 1.78, t + 0.04);
    const shell2Gain = ctx.createGain();
    shell2Gain.gain.setValueAtTime(0.0001, t);
    shell2Gain.gain.exponentialRampToValueAtTime(0.22 * vel, t + 0.004);
    shell2Gain.gain.exponentialRampToValueAtTime(0.0001, t + bodyDecay * 0.65);
    shell2.connect(shell2Gain).connect(out);
    shell2.start(t);
    shell2.stop(t + bodyDecay + 0.05);

    // Rattle: filtered noise with a presence lift.
    const noise = this.noiseSource(t, noiseDecay + 0.06);
    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 520;
    const presence = ctx.createBiquadFilter();
    presence.type = "peaking";
    presence.frequency.value = 2300 * kit.snareTone;
    presence.Q.value = 0.7;
    presence.gain.value = 5;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 7200 * kit.snareTone;
    lowpass.Q.value = 0.5;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.62 * vel, t + 0.004);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, t + noiseDecay);
    noise
      .connect(highpass)
      .connect(presence)
      .connect(lowpass)
      .connect(noiseGain)
      .connect(out);

    // A tiny bright snap for the transient.
    const snap = this.noiseSource(t, 0.06);
    const snapHighpass = ctx.createBiquadFilter();
    snapHighpass.type = "highpass";
    snapHighpass.frequency.value = 4600;
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.2 * vel, t);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    snap.connect(snapHighpass).connect(snapGain).connect(out);
  }

  private voiceClap(
    t: number,
    vel: number,
    kit: KitSynth,
    pitch: number,
    decayMul: number,
  ): void {
    const ctx = this.ctx as BaseAudioContext;
    const out = this.trackIn.clap;
    const tailDecay = Math.max(0.12, kit.clapDecay * decayMul);
    const bursts = [0, 0.011, 0.023, 0.036];

    bursts.forEach((offset, index) => {
      const isTail = index === bursts.length - 1;
      const burstTime = t + offset;
      const decay = isTail ? tailDecay : 0.014 + index * 0.002;
      const noise = this.noiseSource(burstTime, decay + 0.05);

      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 520;
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = "bandpass";
      bandpass.frequency.value = kit.clapF * pitch * (isTail ? 1.08 : 1 + index * 0.035);
      bandpass.Q.value = isTail ? 0.75 : 1.15;

      const gain = ctx.createGain();
      const peak = (isTail ? 0.5 : 0.32) * vel;
      gain.gain.setValueAtTime(0.0001, burstTime);
      gain.gain.exponentialRampToValueAtTime(peak, burstTime + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, burstTime + decay);

      noise.connect(highpass).connect(bandpass).connect(gain).connect(out);
    });

    // Sparse dust particles inside the clap tail.
    const air = this.noiseSource(t + 0.02, tailDecay);
    const airHighpass = ctx.createBiquadFilter();
    airHighpass.type = "highpass";
    airHighpass.frequency.value = 2900;
    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, t + 0.02);
    airGain.gain.linearRampToValueAtTime(0.1 * vel, t + 0.045);
    airGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.02 + tailDecay);
    air.connect(airHighpass).connect(airGain).connect(out);
  }

  private voiceHat(
    t: number,
    vel: number,
    kit: KitSynth,
    pitch: number,
    decayMul: number,
    open: boolean,
  ): void {
    const ctx = this.ctx as BaseAudioContext;
    const out = this.trackIn[open ? "open" : "hat"];
    const decay = Math.max(
      open ? 0.1 : 0.02,
      (open ? kit.openDecay : kit.hatDecay) * decayMul,
    );

    const sum = ctx.createGain();
    sum.gain.value = 1;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, t);
    envelope.gain.exponentialRampToValueAtTime((open ? 0.72 : 0.7) * vel, t + 0.0025);
    envelope.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    sum.connect(envelope).connect(out);

    // Metallic cluster of inharmonic square waves.
    const ratios = open ? [2, 3.72, 5.43, 7.31] : [2, 3, 4.16, 5.43, 6.79, 8.21];
    const cutoff = kit.hatCut * (open ? 0.86 : 1);

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = "bandpass";
    bandpass.frequency.value = open ? 7600 : 9100 * Math.sqrt(pitch);
    bandpass.Q.value = 0.85;
    const metallicGain = ctx.createGain();
    metallicGain.gain.value = open ? 0.34 : 0.3;
    bandpass.connect(metallicGain).connect(sum);

    const base = 410 * pitch;
    const oscGain = 0.115 / Math.sqrt(ratios.length / 6);
    for (const ratio of ratios) {
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.value = base * ratio;
      const gain = ctx.createGain();
      gain.gain.value = oscGain;
      osc.connect(gain).connect(bandpass);
      osc.start(t);
      osc.stop(t + decay + 0.06);
    }

    // Sizzle layer.
    const noise = this.noiseSource(t, decay + 0.06);
    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = cutoff;
    highpass.Q.value = 0.6;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = open ? 0.62 : 0.55;
    noise.connect(highpass).connect(noiseGain).connect(sum);

    if (open) {
      // A touch of octave shimmer makes open hats feel like air, not noise.
      const shimmer = ctx.createOscillator();
      shimmer.type = "sine";
      shimmer.frequency.value = 6200 * pitch;
      const shimmerGain = ctx.createGain();
      shimmerGain.gain.setValueAtTime(0.0001, t);
      shimmerGain.gain.exponentialRampToValueAtTime(0.028 * vel, t + 0.004);
      shimmerGain.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.85);
      shimmer.connect(shimmerGain).connect(sum);
      shimmer.start(t);
      shimmer.stop(t + decay + 0.05);
    }
  }

  private voiceRim(
    t: number,
    vel: number,
    kit: KitSynth,
    pitch: number,
    decayMul: number,
  ): void {
    const ctx = this.ctx as BaseAudioContext;
    const out = this.trackIn.rim;
    const f = kit.rimF * pitch;
    const decay = Math.max(0.04, kit.rimDecay * decayMul);

    // FM glass: a fast decaying modulator sweeps sidebands around the carrier.
    const carrier = ctx.createOscillator();
    carrier.type = "sine";
    carrier.frequency.setValueAtTime(f * 1.03, t);
    carrier.frequency.exponentialRampToValueAtTime(f, t + 0.04);

    const modulator = ctx.createOscillator();
    modulator.type = "sine";
    modulator.frequency.value = f * kit.rimMod;

    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(0.001, t);
    modGain.gain.exponentialRampToValueAtTime(f * 2.4 * (0.6 + vel * 0.4), t + 0.003);
    modGain.gain.exponentialRampToValueAtTime(f * 0.05, t + decay);
    modulator.connect(modGain).connect(carrier.frequency);

    const carrierGain = ctx.createGain();
    carrierGain.gain.setValueAtTime(0.0001, t);
    carrierGain.gain.exponentialRampToValueAtTime(0.5 * vel, t + 0.002);
    carrierGain.gain.exponentialRampToValueAtTime(0.0001, t + decay);

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = "bandpass";
    bandpass.frequency.value = 1750 * pitch;
    bandpass.Q.value = 0.75;

    carrier.connect(carrierGain).connect(bandpass).connect(out);
    carrier.start(t);
    carrier.stop(t + decay + 0.06);
    modulator.start(t);
    modulator.stop(t + decay + 0.06);

    // High inharmonic partial — the "glass" tink.
    const partial = ctx.createOscillator();
    partial.type = "sine";
    partial.frequency.value = f * 2.76;
    const partialGain = ctx.createGain();
    partialGain.gain.setValueAtTime(0.0001, t);
    partialGain.gain.exponentialRampToValueAtTime(0.12 * vel, t + 0.002);
    partialGain.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.55);
    partial.connect(partialGain).connect(out);
    partial.start(t);
    partial.stop(t + decay + 0.05);

    // Tiny noise transient so it reads on small speakers.
    const tick = this.noiseSource(t, 0.04);
    const tickHighpass = ctx.createBiquadFilter();
    tickHighpass.type = "highpass";
    tickHighpass.frequency.value = 3800;
    const tickGain = ctx.createGain();
    tickGain.gain.setValueAtTime(0.12 * vel, t);
    tickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);
    tick.connect(tickHighpass).connect(tickGain).connect(out);
  }

  private voiceTom(
    t: number,
    vel: number,
    kit: KitSynth,
    pitch: number,
    decayMul: number,
  ): void {
    const ctx = this.ctx as BaseAudioContext;
    const out = this.trackIn.tom;
    const f = kit.tomF * pitch;
    const duration = Math.max(0.12, kit.tomDecay * decayMul);

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f * 1.85, t);
    osc.frequency.exponentialRampToValueAtTime(f * 1.08, t + 0.045);
    osc.frequency.exponentialRampToValueAtTime(f, t + 0.16);
    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.0001, t);
    oscGain.gain.exponentialRampToValueAtTime(0.7 * vel, t + 0.006);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(oscGain).connect(out);
    osc.start(t);
    osc.stop(t + duration + 0.05);

    const overtone = ctx.createOscillator();
    overtone.type = "triangle";
    overtone.frequency.setValueAtTime(f * 2.7, t);
    overtone.frequency.exponentialRampToValueAtTime(f * 2.1, t + 0.07);
    const overtoneGain = ctx.createGain();
    overtoneGain.gain.setValueAtTime(0.0001, t);
    overtoneGain.gain.exponentialRampToValueAtTime(0.13 * vel, t + 0.005);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, t + duration * 0.4);
    overtone.connect(overtoneGain).connect(out);
    overtone.start(t);
    overtone.stop(t + duration + 0.05);

    const skin = this.noiseSource(t, 0.08);
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = "bandpass";
    bandpass.frequency.value = 460 * pitch;
    bandpass.Q.value = 0.9;
    const skinGain = ctx.createGain();
    skinGain.gain.setValueAtTime(0.18 * vel, t);
    skinGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    skin.connect(bandpass).connect(skinGain).connect(out);
  }

  private getTomFxBuffer(ctx: BaseAudioContext, kit: KitSynth): AudioBuffer {
    let buffer = this.tomFxBuffers[this.data.kit];
    if (!buffer) {
      const samples = renderTomFx(ctx.sampleRate, kit.tomFxF, kit.tomFxDecay);
      buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.copyToChannel(samples, 0);
      this.tomFxBuffers[this.data.kit] = buffer;
    }
    return buffer;
  }

  private voiceTomFx(t: number, vel: number, kit: KitSynth, pitch: number, decayMul: number): void {
    const ctx = this.ctx as BaseAudioContext;
    const buffer = this.getTomFxBuffer(ctx, kit);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const rate = pitch * (.992 + Math.random() * .016);
    source.playbackRate.setValueAtTime(rate, t);
    const duration = Math.min(buffer.duration / rate, .085 + kit.tomFxDecay * 1.9 * decayMul);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(.84 * vel, t);
    gain.gain.setValueAtTime(.84 * vel, t + duration * .5);
    gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
    source.connect(gain).connect(this.trackIn.dust);
    source.start(t);
    source.stop(t + duration);
  }
}
