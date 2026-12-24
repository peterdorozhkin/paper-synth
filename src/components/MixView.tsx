"use client";
import {useRef, type CSSProperties, type RefObject, type ReactNode} from "react";
import {TRACKS, type Page, type MuteMap, type TrackId, type Song, type SongClip, type ClipLane, type SongSection} from "@/lib/types";
import {PAD_NAMES, SAMPLE_STEPS, type SamplerData} from "@/lib/sampler";
import type {DrumEngine} from "@/lib/audio";
import type {SamplerControls} from "./Sampler";
import {useLanePlayhead} from "./useLanePlayhead";
import {SongPanel,type PatternClipboard} from "./SongPanel";

type Props = {
  song:Song; clips:SongClip[]; selectedClip:{lane:ClipLane;index:number}|null; selectedLetter:string;
  activeTokenIndex:number; page:Page; mutes:MuteMap; sampleData:SamplerData|null;
  controls:RefObject<SamplerControls|null>; engine:RefObject<DrumEngine|null>; playing:boolean; patternPlaying:boolean;
  onStep:(track:TrackId,step:number)=>void; onMute:(track:TrackId)=>void; onSampleStep:(index:number,step:number)=>void;
  onSelectClip:(lane:ClipLane,index:number,letter:string)=>void; onClipsChange:(clips:SongClip[])=>void;
  onNewPattern:(lane:ClipLane,index?:number)=>void; toolbar?:ReactNode; onNewSong:()=>void; onRemovePattern:(letter:string)=>void;
  onDuplicateClip:(lane:ClipLane,source:SongSection,at:number)=>void; notify:(message:string)=>void; clipboard:RefObject<PatternClipboard|null>;
};

function LaneEditor({lane,page,mutes,engine,patternPlaying,onStep,onMute,onSampleStep,sampleData,controls,letter}:Pick<Props,"page"|"mutes"|"engine"|"patternPlaying"|"onStep"|"onMute"|"onSampleStep"|"sampleData"|"controls"> & {lane:ClipLane;letter:string}) {
  const ref=useRef<HTMLDivElement>(null), head=useRef<HTMLDivElement>(null);
  const drums=lane==="drums", columns=drums?page.steps:SAMPLE_STEPS;
  useLanePlayhead(ref,head,engine,patternPlaying,drums?"drums":"samples",columns,".mix-row",".mix-step");
  const style={"--mix-columns":columns,"--mix-min":`${columns*18+112}px`} as CSSProperties;
  return <section className="mix-clip-editor" aria-label={`Edit ${drums?"drum":"sampler"} pattern ${letter}`} style={style}>
    <div className="mix-tracks-header"><span className="eyebrow">EDITING {drums?"D":"S"}{letter}</span><span>{columns} steps</span></div>
    <div className="mix-pattern-body"><div className="mix-pattern-grid">
      <div className="mix-row mix-ruler"><span>STEP</span>{Array.from({length:columns},(_,i)=><span key={i}>{i+1}</span>)}</div>
      <div ref={ref} className={`mix-lane${drums?"":" mix-sample-lane"}`}>
        <div className="seq-playhead lane-playhead" ref={head} aria-hidden="true"/>
        {drums ? TRACKS.map(track=><div className="mix-row" key={track.id}>
          <div className="mix-label"><span>{track.name}</span><button type="button" aria-label={`Mute ${track.name}`} aria-pressed={mutes[track.id]} onClick={()=>onMute(track.id)}>M</button></div>
          {Array.from({length:columns},(_,step)=><button type="button" key={step} data-lane="drums" className={`mix-step${page.pattern[track.id][step]?" is-on":""}${step%4===0?" downbeat":""}`} aria-label={`${track.name} mix step ${step+1}`} aria-pressed={Boolean(page.pattern[track.id][step])} onClick={()=>onStep(track.id,step)}/>)}
        </div>) : PAD_NAMES.map((name,index)=>{const voice=sampleData?.voices[index]; return <div className="mix-row" key={name}>
          <div className="mix-label"><span title={voice?.label??name}>{voice?.label??name}</span><button type="button" aria-label={`Mute sample ${index+1} in mix`} aria-pressed={voice?.muted??false} onClick={()=>controls.current?.toggleMute(index)}>M</button></div>
          {Array.from({length:columns},(_,step)=><button type="button" key={step} data-lane="samples" className={`mix-step${page.sampleSteps?.[index]?.[step]?" is-on":""}${step%4===0?" downbeat":""}`} aria-label={`Sample ${index+1} mix step ${step+1}`} aria-pressed={Boolean(page.sampleSteps?.[index]?.[step])} onClick={()=>onSampleStep(index,step)}/>)}
        </div>;})}
      </div>
    </div></div>
  </section>;
}
export function MixView(props:Props) {
  const {song,clips,selectedClip,selectedLetter,activeTokenIndex,onSelectClip,onClipsChange,onNewPattern,onNewSong,onRemovePattern,onDuplicateClip,notify,clipboard,toolbar,sampleData,controls}=props;
  const laneControl=(lane:ClipLane)=>{
    const drums=lane==="drums", key=drums?"drums":"samples", name=drums?"Drums":"Sampler";
    const active=drums?(sampleData?.drumsEnabled??true):(sampleData?.enabled??false);
    const gain=drums?(sampleData?.drumGain??1):(sampleData?.sampleGain??1);
    const level=Math.round(gain*100);
    return <div className="mix-web-controls">
      <div className="mix-web-switch-row"><span className="mix-web-caption">Power</span>
        <button type="button" className="mix-web-switch" role="switch" aria-label={`Toggle ${name} instrument`} aria-checked={active} onClick={()=>controls.current?.toggleLane(key)}><span aria-hidden="true"/></button>
      </div>
      <label className="mix-web-level"><span className="mix-web-caption">Level</span><output>{level}%</output>
        <input type="range" min={0} max={100} step={1} value={level} aria-label={`${name} volume`} aria-valuetext={`${level}%`}
          style={{"--mix-level":`${level}%`} as CSSProperties} onChange={event=>controls.current?.setLaneLevel(key,Number(event.target.value)/100)}
          onDoubleClick={()=>controls.current?.setLaneLevel(key,1)}/>
      </label>
    </div>;
  };
  return <div className="mix-workspace card"><div className="shared-arrangement">
    <SongPanel key={song.id} song={song} clips={clips} selectedClip={selectedClip} activeTokenIndex={activeTokenIndex}
      onSelectClip={onSelectClip} onClipsChange={onClipsChange} onNewPattern={onNewPattern} onNewSong={onNewSong} onRemovePattern={onRemovePattern} toolbar={toolbar} onDuplicateClip={onDuplicateClip} notify={notify} clipboard={clipboard}
      renderLaneControls={laneControl} renderLaneEditor={lane=>selectedClip?.lane===lane && clips[selectedClip.index]?.[lane]===selectedLetter ? <LaneEditor key={lane+selectedLetter} {...props} lane={lane} letter={selectedLetter}/> : null}/>
  </div></div>;
}
