"use client";
import { useRef, useState, type CSSProperties, type RefObject } from "react";
import { ArrowUpRight, Layers3, ChevronDown, Power } from "lucide-react";
import { TRACKS, type Page, type MuteMap, type TrackId } from "@/lib/types";
import { PAD_NAMES, SAMPLE_STEPS, type SamplerData } from "@/lib/sampler";
import type { DrumEngine } from "@/lib/audio";
import type { SamplerControls } from "./Sampler";
import {useLanePlayhead} from "./useLanePlayhead";
import {Knob} from "./Knob";
import {InstrumentWave} from "./InstrumentWave";

type Props = {
  page: Page;
  mutes: MuteMap;
  sampleData: SamplerData | null;
  controls: RefObject<SamplerControls | null>;
  engine: RefObject<DrumEngine | null>;
  playing: boolean;
  onStep: (track: TrackId, step: number) => void;
  onMute: (track: TrackId) => void;
  onInstrument: (instrument: "drums" | "sampler") => void;
  songLetter?: string | null;
};

export function MixView({page,mutes,sampleData,controls,engine,playing,onStep,onMute,onInstrument,songLetter}: Props) {
  const drumsLane = useRef<HTMLDivElement>(null), samplesLane = useRef<HTMLDivElement>(null);
  const drumHead = useRef<HTMLDivElement>(null), sampleHead = useRef<HTMLDivElement>(null);
  const columns = Math.max(page.steps, SAMPLE_STEPS);
  const [drumsExpanded, setDrumsExpanded] = useState(false);
  const [samplesExpanded, setSamplesExpanded] = useState(false);
  useLanePlayhead(drumsLane, drumHead, engine, playing && drumsExpanded, "drums", columns, ".mix-row", ".mix-step");
  useLanePlayhead(samplesLane, sampleHead, engine, playing && samplesExpanded, "samples", columns, ".mix-row", ".mix-step");

  const drumsOn=sampleData?.drumsEnabled ?? true, samplesOn=sampleData?.enabled ?? false;
  const instrumentControl = (key: "drums" | "samples", name: string, active: boolean, gain: number) => (
    <div className="mix-inline-controls">
      <div className="mix-selector-param"><span className="knob-label">POWER</span>
      <button type="button" className="mix-channel-switch" aria-label={`Toggle ${name} instrument`} aria-pressed={active}
        onClick={()=>controls.current?.toggleLane(key)}>
        <span className="mix-power-switch" aria-hidden="true"><span className="mix-power-face"><Power size={17} strokeWidth={2}/></span></span>
      </button><span className="knob-value">{active?"ON":"OFF"}</span></div>
      <Knob label="LEVEL" ariaLabel={`${name} volume`} value={Math.round(gain*100)} valueText={`${Math.round(gain*100)}%`}
        min={0} max={100} step={1} size="sm" onChange={value=>controls.current?.setLaneLevel(key,value/100)}
        onDoubleClick={()=>controls.current?.setLaneLevel(key,1)}/>
    </div>
  );
  const sequenceStyle={"--mix-columns": columns, "--mix-min": drumsExpanded || samplesExpanded ? `${columns*18+112}px` : "0px"} as CSSProperties;
  return <section className="mix-deck card" aria-labelledby="mix-title">
    <div className="sampler-heading">
      <div>
        <span className="eyebrow"><Layers3 size={14}/> MODULE 03 / BOTH INSTRUMENTS</span>
        <h2 id="mix-title">paper <span>mix</span></h2>
        <p>One session. Two instruments. Edit both patterns here.</p>
      </div>
    </div>
    <div className="mix-timeline" style={sequenceStyle} aria-label="Combined drum and sample timeline">
      <div className="mix-grid-inner">
        <section className="mix-instrument mix-instrument-drums" aria-label="Drum instrument">
        <div className="mix-lane-heading">
          <button type="button" className="mix-track-overview" aria-label="Drum machine pattern" aria-expanded={drumsExpanded}
            aria-controls="mix-drums-pattern" onClick={()=>setDrumsExpanded(v=>!v)}>
            <span className="mix-instrument-title"><i className={drumsOn?"on":""}/><span><strong>DRUM MACHINE</strong><small>{page.steps} steps {songLetter ? `· Pattern ${songLetter}` : ""} · {page.title}</small></span></span>
            <InstrumentWave engine={engine} lane="drums" active={playing && drumsOn}/>
          </button>
          {instrumentControl("drums","Drums",drumsOn,sampleData?.drumGain??1)}
          <div className="mix-instrument-actions">
            <button type="button" className="mix-open" aria-label="Open drums" onClick={()=>onInstrument("drums")}>Edit <ArrowUpRight size={13}/></button>
            <button type="button" className="mix-disclosure" aria-label={drumsExpanded?"Collapse drum pattern":"Expand drum pattern"} aria-expanded={drumsExpanded} aria-controls="mix-drums-pattern" onClick={()=>setDrumsExpanded(v=>!v)}><ChevronDown size={16}/></button>
          </div>
        </div>
        <div id="mix-drums-pattern" className="mix-pattern-body" hidden={!drumsExpanded}>
        <div className="mix-row mix-ruler"><span>STEP</span>{Array.from({length:columns},(_,i)=><span key={i}>{i+1}</span>)}</div>
        <div ref={drumsLane} className={drumsOn?"mix-lane":"mix-lane is-muted"}>
          <div className="seq-playhead lane-playhead" ref={drumHead} aria-hidden="true"/>
          {TRACKS.map(track=><div className="mix-row" key={track.id}>
            <div className="mix-label"><span>{track.name}</span><button type="button" title={mutes[track.id]?"Unmute":"Mute"} aria-label={`Mute ${track.name}`} aria-pressed={mutes[track.id]} onClick={()=>onMute(track.id)}>M</button></div>
            {Array.from({length:columns},(_,step)=><button type="button" key={step} data-lane="drums" data-column={step}
              className={`mix-step${page.pattern[track.id][step % page.steps]?" is-on":""}${step%4===0?" downbeat":""}${step>=page.steps?" repeat":""}`}
              aria-label={`${track.name} mix step ${step+1}`} aria-pressed={Boolean(page.pattern[track.id][step % page.steps])} onClick={()=>onStep(track.id,step%page.steps)}/>)}
          </div>)}
        </div>
        </div></section>
        <section className="mix-instrument mix-instrument-samples" aria-label="Sampler instrument">
        <div className="mix-lane-heading">
          <button type="button" className="mix-track-overview" aria-label="Sampler pattern" aria-expanded={samplesExpanded}
            aria-controls="mix-samples-pattern" onClick={()=>setSamplesExpanded(v=>!v)}>
            <span className="mix-instrument-title"><i className={samplesOn?"on":""}/><span><strong>SAMPLER</strong><small>16 steps · 4 voices</small></span></span>
            <InstrumentWave engine={engine} lane="samples" active={playing && samplesOn}/>
          </button>
          {instrumentControl("samples","Sampler",samplesOn,sampleData?.sampleGain??1)}
          <div className="mix-instrument-actions">
            <button type="button" className="mix-open" aria-label="Open sampler" onClick={()=>onInstrument("sampler")}>Edit <ArrowUpRight size={13}/></button>
            <button type="button" className="mix-disclosure" aria-label={samplesExpanded?"Collapse sampler pattern":"Expand sampler pattern"} aria-expanded={samplesExpanded} aria-controls="mix-samples-pattern" onClick={()=>setSamplesExpanded(v=>!v)}><ChevronDown size={16}/></button>
          </div>
        </div>
        <div id="mix-samples-pattern" className="mix-pattern-body" hidden={!samplesExpanded}>
        <div className="mix-row mix-ruler"><span>STEP</span>{Array.from({length:columns},(_,i)=><span key={i}>{i+1}</span>)}</div>
        <div ref={samplesLane} className={samplesOn?"mix-lane mix-sample-lane":"mix-lane mix-sample-lane is-muted"}>
          <div className="seq-playhead lane-playhead" ref={sampleHead} aria-hidden="true"/>
          {PAD_NAMES.map((name,index)=>{const voice=sampleData?.voices[index];return <div className="mix-row" key={name}>
            <div className="mix-label"><span title={voice?.label??name}>{voice?.label??name}</span><button type="button" aria-label={`Mute sample ${index+1} in mix`} aria-pressed={voice?.muted??false} onClick={()=>controls.current?.toggleMute(index)}>M</button></div>
            {Array.from({length:columns},(_,step)=><button type="button" key={step} data-lane="samples" data-column={step}
              className={`mix-step${voice?.steps[step%16]?" is-on":""}${step%4===0?" downbeat":""}${step>=16?" repeat":""}`}
              aria-label={`Sample ${index+1} mix step ${step+1}`} aria-pressed={Boolean(voice?.steps[step%16])} onClick={()=>controls.current?.toggleStep(index,step%16)}/>)}
          </div>;})}
        </div>
        </div></section>
      </div>
    </div>
    <p className="sampler-note">Both instruments share the same BPM and swing. Click either track to open its pattern and follow the playhead.</p>
  </section>;
}
