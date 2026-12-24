"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type RefObject } from "react";
import { AudioLines, Disc3, FileAudio, Link2, Loader2, Shuffle, Volume2, X } from "lucide-react";
import type { DrumEngine } from "@/lib/audio";
import {
  createDemoSample, cropSample, PAD_NAMES, parseSampleTime, sampleBounds, samplePeaks,
  SAMPLE_STEPS, defaultSamplePattern, randomizeSamplePattern, type SamplePattern, type SamplerData, type SampleVoice,
} from "@/lib/sampler";
import "./sampler.css";
import {useLanePlayhead} from "./useLanePlayhead";

interface Pad extends SampleVoice {
  label: string;
  url: string;
  start: string;
  end: string;
  source: "demo" | "youtube" | "file" | "empty";
}
export interface SamplerControls {
  toggleStep: (index: number, step: number) => void;
  toggleMute: (index: number) => void;
  enable: () => void;
  toggleLane: (lane: "drums" | "samples") => void;
  setLaneLevel: (lane: "drums" | "samples", value: number) => void;
}
interface Props {
  controlsRef: RefObject<SamplerControls | null>;
  engineRef: RefObject<DrumEngine | null>;
  getEngine: () => Promise<DrumEngine>;
  onData: (data: SamplerData) => void;
  playing: boolean;
  visible: boolean;
  steps: SamplePattern;
  selectedSection: string;
  sectionLength: number;
  onStepsChange: (updater: (previous: SamplePattern) => SamplePattern) => void;
}
const makePads = (): Pad[] => PAD_NAMES.map((label, index) => ({
  label, buffer: null, steps: defaultSamplePattern()[index],
  gain: [0.48, 0.38, 0.32, 0.38][index], rate: 1, muted: false, url: "", start: "", end: "", source: "demo",
}));

function formatTime(seconds: number) {
  return seconds.toFixed(2);
}

export function Sampler({ engineRef, getEngine, onData, playing, visible, controlsRef, steps, selectedSection, sectionLength, onStepsChange }: Props) {
  const [pads, setPads] = useState<Pad[]>(makePads);
  const [enabled, setEnabled] = useState(false);
  const [drumsEnabled, setDrumsEnabled] = useState(true);
  const [drumGain, setDrumGain] = useState(1);
  const [sampleGain, setSampleGain] = useState(1);
  const activated = useRef(false);
  function activate() { if (!activated.current) { activated.current = true; setEnabled(true); } }

  const [selected, setSelected] = useState(0);
  const [localImporter, setLocalImporter] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const files = useRef<(File | null)[]>([null, null, null, null]);
  const inputRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const loadingRef = useRef(false);
  useImperativeHandle(controlsRef, () => ({
    toggleStep(index, step) {
      onStepsChange(previous => previous.map((row, i) => i === index ? row.map((v, j) => j === step ? !v : v) : row));
      activate();
    },
    toggleMute(index) { setPads(previous => previous.map((voice, i) => i === index ? {...voice, muted: !voice.muted} : voice)); },
    enable() { activate(); },
    toggleLane(lane) { if (lane === "drums") setDrumsEnabled(v => !v); else { activated.current = true; setEnabled(v => !v); } },
    setLaneLevel(lane, value) { if (lane === "drums") setDrumGain(value); else setSampleGain(value); },
  }), [onStepsChange]);

  useEffect(() => {
    mounted.current = true;
    setLocalImporter(location.hostname === "localhost" || location.hostname === "127.0.0.1");
    setPads(previous => previous.map((pad, index) => ({ ...pad, buffer: createDemoSample(index) })));
    return () => { mounted.current = false; };
  }, []);
  const voices = useMemo(() => pads.map((pad,index) => ({...pad, steps: steps[index]})), [pads,steps]);
  useEffect(() => {
    onData({ enabled, drumsEnabled, drumGain, sampleGain, voices });
  }, [enabled, drumsEnabled, drumGain, sampleGain, voices, onData]);

  useLanePlayhead(gridRef, playheadRef, engineRef, playing && visible, "samples", SAMPLE_STEPS, ".sampler-sequence-row:not(.sampler-ruler)", ".sampler-step");

  const pad = pads[selected];
  const peaks = useMemo(() => samplePeaks(pad.buffer), [pad.buffer]);
  function patch(index: number, change: Partial<Pad>) {
    setPads(previous => previous.map((voice, i) => i === index ? { ...voice, ...change } : voice));
  }
  async function audition(index: number) {
    try { await (await getEngine()).previewSample(index); }
    catch { setError("Could not start audio. Check browser audio permissions."); }
  }
  async function importSample(random: boolean, newFile?: File) {
    if (loadingRef.current) return;
    const index = selected, current = pads[index];
    const file = newFile ?? (current.source === "file" ? files.current[index] : null);
    loadingRef.current = true;
    setBusy(index); setError(null);
    try {
      const start = random ? undefined : parseSampleTime(current.start);
      const end = random ? undefined : parseSampleTime(current.end);
      if (start !== undefined && end !== undefined && (end <= start || end - start > 8)) throw new Error("Choose an end after start, with an interval of at most 8 seconds.");
      let buffer: AudioBuffer, a: number, b: number, label: string;
      const engine = await getEngine();
      const context = await engine.ensure();
      if (file) {
        if (file.size > 80 * 1024 * 1024) throw new Error("Choose an audio file smaller than 80 MB.");
        const audio = await context.decodeAudioData(await file.arrayBuffer());
        const bounds = sampleBounds(audio.duration, start, end, random);
        a = bounds.start; b = bounds.end;
        buffer = cropSample(audio, a, b);
        label = file.name.replace(/\.[^.]+$/, "");
        files.current[index] = file;
      } else {
        if (!current.url.trim()) throw new Error("Paste a YouTube link or choose a local audio file.");
        if (location.hostname !== "localhost" && location.hostname !== "127.0.0.1") throw new Error("YouTube import is currently available only in the local prototype.");
        let response;
        try {
          response = await fetch("http://127.0.0.1:38479/sample", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: current.url.trim(), start, end, random, permitted: true }),
            signal: AbortSignal.timeout(115000),
          });
        } catch { throw new Error("Local importer is unavailable or timed out. Use an authorized audio file, or restart the sampler helper."); }
        if (!response.ok) {
          const info = await response.json().catch(() => ({}));
          throw new Error(info.error || "Could not import that video.");
        }
        buffer = await context.decodeAudioData(await response.arrayBuffer());
        a = Number(response.headers.get("X-Sample-Start"));
        b = Number(response.headers.get("X-Sample-End"));
        label = decodeURIComponent(response.headers.get("X-Sample-Title") ?? "YouTube clip");
        files.current[index] = null;
      }
      if (!mounted.current) return;
      patch(index, { buffer, label, start: formatTime(a), end: formatTime(b), source: file ? "file" : "youtube" });
      activate();
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : "Could not load audio.");
    } finally { loadingRef.current = false; if (mounted.current) setBusy(null); }
  }

  function demo() {
    files.current[selected] = null;
    patch(selected, { buffer: createDemoSample(selected), label: PAD_NAMES[selected], start: "", end: "", url: "", source: "demo" });
    setError(null);
  }
  function randomPattern() {
    onStepsChange(randomizeSamplePattern);
    activate();
  }

  return <section className="sampler-deck card" id="sampler" aria-labelledby="sampler-title">
    <div className="sampler-heading">
      <div>
        <span className="eyebrow"><Disc3 size={13} /> MODULE 02 / SAMPLE</span>
        <h2 id="sampler-title">youtube <span>sampler</span></h2>
        <p>Four fragments. One clock. Cut, layer and rearrange.</p>
      </div>
    </div>

    <div className="sampler-pads" aria-label="Sample pads">
      {pads.map((voice, index) => <div key={index} className={selected === index ? "sampler-pad is-selected" : "sampler-pad"}>
        <button type="button" className="sampler-pad-select" aria-pressed={selected === index} onClick={() => {setSelected(index); setError(null);}}>
          <span className="sampler-pad-number">0{index + 1} <i className={voice.buffer ? "has-sample" : ""}/></span>
          <strong>{voice.label}</strong>
          <small>{voice.buffer ? `${voice.buffer.duration.toFixed(2)}s · ${voice.source === "demo" ? "ORIGINAL" : voice.source.toUpperCase()}` : "EMPTY"}</small>
        </button>
        <button className="sampler-audition" type="button" aria-label={`Audition pad ${index + 1}`} title="Audition" disabled={!voice.buffer} onClick={() => void audition(index)}><Volume2 size={17}/></button>
      </div>)}
    </div>

    <div className="sampler-editor">
      <div className="sampler-display">
        <div className="sampler-display-top"><span><AudioLines size={13}/> PAD 0{selected + 1}</span><span>{pad.buffer?.duration.toFixed(2) ?? "0.00"} S</span></div>
        <svg className="sampler-wave" viewBox="0 0 376 74" role="img" aria-label={`Waveform of ${pad.label}`} preserveAspectRatio="none">
          <path d="M0 37H376" stroke="currentColor" opacity=".18" />
          {peaks.map((peak, i) => <line key={i} x1={i * 4 + 2} x2={i * 4 + 2} y1={37 - peak * 33} y2={37 + peak * 33} stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity={0.45 + peak * 0.55}/>)}
        </svg>
        <div className="sampler-display-bottom"><span>{pad.start || "0.00"}</span><span>{pad.source === "demo" ? "SYNTHETIC TEXTURE" : pad.source === "empty" ? "NO SAMPLE" : "SLICE"}</span><span>{pad.end || pad.buffer?.duration.toFixed(2) || "0.00"}</span></div>
      </div>
      <div className="sampler-source">
        <label className="sampler-field"><span><Link2 size={13}/> YOUTUBE SOURCE</span>
          <input type="url" aria-label="YouTube source URL" value={pad.url} placeholder={localImporter?"https://youtu.be/…":"Available in local studio"} disabled={!localImporter || busy !== null} onChange={event => {
            files.current[selected] = null;
            patch(selected, { url: event.target.value, source: pad.source === "file" ? "empty" : pad.source });
          }}/>
        </label>
        <div className="sampler-times">
          <label className="sampler-field"><span>START</span><input aria-label="Sample start" placeholder="Auto" value={pad.start} disabled={busy !== null} onChange={e => patch(selected, { start: e.target.value })}/></label>
          <label className="sampler-field"><span>END</span><input aria-label="Sample end" placeholder="Auto" value={pad.end} disabled={busy !== null} onChange={e => patch(selected, { end: e.target.value })}/></label>
          <button type="button" className="sampler-load" aria-describedby="sampler-import-notice" disabled={busy !== null || (!localImporter && pad.source !== "file")} onClick={() => void importSample(false)}>{busy === selected ? <Loader2 className="sampler-spin" size={15}/> : <AudioLines size={15}/>} {busy === selected ? "Loading" : "Load slice"}</button>
        </div>
        <div className="sampler-import-actions">
          <button type="button" aria-describedby="sampler-import-notice" disabled={busy !== null || (!localImporter && pad.source !== "file")} onClick={() => void importSample(true)}><Shuffle size={14}/> Random slice</button>
          <button type="button" disabled={busy !== null} onClick={() => inputRef.current?.click()}><FileAudio size={14}/> Audio file</button>
          <button type="button" disabled={busy !== null} onClick={demo}>Demo</button>
          <button type="button" title="Clear pad" aria-label="Clear selected sample" disabled={busy !== null} onClick={() => { files.current[selected]=null; patch(selected,{buffer:null,source:"empty",url:"",start:"",end:"",label:"Empty"}); }}><X size={14}/></button>
          <input hidden ref={inputRef} type="file" accept="audio/*,video/mp4,video/webm,audio/wav,.wav,.mp3,.m4a,.flac,.ogg" onChange={e => {const file=e.target.files?.[0]; if(file) void importSample(false,file); e.target.value="";}}/>
        </div>
        <p id="sampler-import-notice" className="sampler-permission">{localImporter?"By loading a YouTube slice, you confirm that its download and reuse are permitted.":"YouTube URL import is available in the local studio. Here, use a permitted audio file or demo."}</p>
      </div>
    </div>
    {error && <p className="sampler-error" role="alert">{error}</p>}
    <div className="sampler-mix">
      <div className="sampler-knobs">
        <label>LEVEL <input type="range" min="0" max="1" step=".01" value={pad.gain} aria-label="Sample level" onChange={e=>patch(selected,{gain:Number(e.target.value)})}/><span>{Math.round(pad.gain*100)}</span></label>
        <label>PITCH <input type="range" min="-12" max="12" step="1" value={Math.round(12*Math.log2(pad.rate))} aria-label="Sample pitch" onChange={e=>patch(selected,{rate:Math.pow(2,Number(e.target.value)/12)})}/><span>{Math.round(12*Math.log2(pad.rate))} st</span></label>
      </div>
      <button type="button" onClick={randomPattern}><Shuffle size={14}/> Random pattern</button>
    </div>

    <p className="eyebrow" style={{margin: "12px 0 0"}}>PATTERN {selectedSection} · SAMPLER</p>
    <div className="sampler-sequence" ref={gridRef} aria-label="Sample sequencer">
      <div className="seq-playhead lane-playhead" ref={playheadRef} aria-hidden="true"/>
      <div className="sampler-sequence-row sampler-ruler"><span>VOICE</span>{Array.from({length:16},(_,i)=><span key={i}>{String(i+1).padStart(2,"0")}</span>)}</div>
      {voices.map((voice, index) => <div className="sampler-sequence-row" key={index}>
        <div className="sampler-row-name"><button type="button" onClick={()=>setSelected(index)}>{`0${index+1}`}</button><button type="button" aria-label={`Mute sample ${index+1}`} aria-pressed={voice.muted} className={voice.muted ? "muted" : ""} onClick={()=>patch(index,{muted:!voice.muted})}>M</button></div>
        {voice.steps.map((on, step) => <button key={step} type="button" aria-label={`Sample ${index+1}, step ${step+1}`} aria-pressed={on} data-sample-step={step} title={step>=sectionLength?"Outside this pattern’s playback length":undefined} className={`sampler-step${on?" is-on":""}${step%4===0?" beat":""}`} onClick={()=>{onStepsChange(previous => previous.map((row,i)=>i===index?row.map((v,j)=>j===step?!v:v):row));activate();}}/>)}
      </div>)}
    </div>
    <p className="sampler-note">16-step sample pattern · {sectionLength < SAMPLE_STEPS ? `only the first ${sectionLength} steps play in this part` : sectionLength > SAMPLE_STEPS ? "repeats within this part" : "follows the shared song"} · audio samples are session-only. WAV export includes both enabled instruments; MIDI exports drums. Use audio you have rights to; short clips are not automatically copyright-free.</p>
  </section>;
}
