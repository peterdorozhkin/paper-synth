"use client";

import { useEffect, useState, type CSSProperties, type DragEvent, type ReactNode, type RefObject } from "react";
import { ArrowLeft, ArrowRight, Copy, FilePlus2, GripVertical, Plus, Trash2, X } from "lucide-react";
import { TRACK_IDS, MAX_PATTERN_SOURCES, type ClipLane, type Song, type SongClip, type SongSection } from "@/lib/types";
import { samplePatternFor } from "@/lib/sampler";
import "./song-workflow.css";

interface ClipPosition { lane: ClipLane; index: number }
export type PatternClipboard = {lane:ClipLane;source:SongSection;index:number};
interface SongPanelProps {
  song: Song;
  clips: SongClip[];
  selectedClip: ClipPosition | null;
  activeTokenIndex: number;
  onSelectClip: (lane: ClipLane, index: number, letter: string) => void;
  onClipsChange: (clips: SongClip[]) => void;
  onNewPattern: (lane: ClipLane, index?: number) => void;
  onNewSong: () => void;
  onRemovePattern: (letter: string) => void;
  onDuplicateClip: (lane: ClipLane, source: SongSection, at: number) => void;
  notify: (message: string) => void;
  clipboard: RefObject<PatternClipboard|null>;
  toolbar?: ReactNode;
  renderLaneControls?: (lane: ClipLane) => ReactNode;
  renderLaneEditor?: (lane: ClipLane) => ReactNode;
}
const MAX_CHAIN = 64;
const LANES = ["drums", "sampler"] as const;
const NAME = {drums:"Drums",sampler:"Sampler"} as const;
const MARK = {drums:"D",sampler:"S"} as const;
const EMPTY: SongClip = {drums:null,sampler:null};
const EMPTY_SLOTS = [EMPTY];

/** A tiny read-only view of that track's existing trigger grid. */
function ClipPreview({ section, lane }: {section: SongSection; lane: ClipLane}) {
  const steps = section.steps;
  const rows = lane === "drums" ? TRACK_IDS.map(track=>section.pattern[track].slice(0,steps)) : samplePatternFor(section.sampleSteps);
  const height = rows.length*3-1;
  const hits: string[] = [];
  rows.forEach((row,index)=>{
    for(let step=0;step<steps;step++) if(row[step%row.length]) hits.push(`M${step*3} ${index*3}h2v2h-2z`);
  });
  return <svg className="arr-preview" viewBox={`0 0 ${steps*3-1} ${height}`} preserveAspectRatio="none" aria-hidden="true"><path d={hits.join(" ")} fill="currentColor"/></svg>;
}

/** Matching synth-module glyphs, rather than a literal acoustic drum. */
function TrackGlyph({lane}:{lane:ClipLane}) {
  return <svg className="arr-track-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {lane==="drums"?<>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.55" fill="currentColor" stroke="none"/>
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.55"/>
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.55"/>
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.55" opacity=".8"/>
    </>:<>
      <path d="M3 12h3l2.5-5.5 3.5 11 3.5-11 2.5 5.5H21"/>
      <path d="M5 4.5h14M5 19.5h14" opacity=".28" strokeWidth="1.1"/>
    </>}
  </svg>;
}

export function SongPanel({song, clips, selectedClip, activeTokenIndex, onSelectClip, onClipsChange,
  onNewPattern, onNewSong, onRemovePattern, onDuplicateClip, notify, clipboard, toolbar, renderLaneControls, renderLaneEditor}: SongPanelProps) {
  const [drag,setDrag] = useState<ClipPosition|null>(null);
  const [dragTarget,setDragTarget] = useState<ClipPosition|null>(null);
  const [placement,setPlacement] = useState<ClipPosition|null>(null);
  const slots = clips.length ? clips : EMPTY_SLOTS;
  const byLetter = new Map(song.sections.map(section=>[section.letter,section]));
  const selectedLetter = selectedClip ? slots[selectedClip.index]?.[selectedClip.lane] : null;
  const selectedPattern = selectedLetter ? byLetter.get(selectedLetter) : undefined;
  const selected = !placement && selectedClip && selectedPattern ? selectedClip : null;
  const maxed = slots.length >= MAX_CHAIN;
  const canPlace = (lane:ClipLane) => !maxed || slots.some(slot=>!slot[lane]);
  const cloneSlots = () => slots.map(slot=>({...slot}));
  const label = (lane:ClipLane,letter:string) => `${MARK[lane]}${letter}`;
  function select(lane:ClipLane,index:number,letter:string) {
    setPlacement(null); onSelectClip(lane,index,letter);
  }
  function newPattern(lane:ClipLane,index?:number) {
    setPlacement(null);onNewPattern(lane,index);
  }
  function move(lane:ClipLane,from:number,to:number) {
    if(from===to||from<0||to<0||from>=slots.length||to>=slots.length)return;
    const letter=slots[from]?.[lane]; if(!letter)return;
    const next=cloneSlots();
    [next[from][lane],next[to][lane]]=[next[to][lane],next[from][lane]];
    onClipsChange(next); select(lane,to,letter);
  }
  function remove(lane:ClipLane,index:number) {
    if(!slots[index]?.[lane])return;
    const next=cloneSlots(); next[index][lane]=null;
    onClipsChange(next); setPlacement(next.some(slot=>!!slot[lane]) ? {lane,index} : null);
  }
  function dragStart(event:DragEvent,source:ClipPosition) {
    if(!slots[source.index]?.[source.lane])return;
    setDrag(source); event.dataTransfer.effectAllowed="move";
    event.dataTransfer.setData("application/x-paper-synth-clip",JSON.stringify(source));
    event.dataTransfer.setData("text/plain",label(source.lane,slots[source.index][source.lane]!));
  }
  function dragOver(event:DragEvent,lane:ClipLane,index:number) {
    if(drag?.lane!==lane)return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect="move";
    setDragTarget({lane,index});
  }
  function drop(event:DragEvent,lane:ClipLane,index:number) {
    if(drag?.lane!==lane)return;
    event.preventDefault(); event.stopPropagation(); move(lane,drag.index,index);
    setDrag(null);setDragTarget(null);
  }
  // Shared studio clipboard; editable text, browser copy, and
  // paste in inputs/selects continue to use their normal shortcuts.
  useEffect(()=>{
    const keydown=(event:KeyboardEvent)=>{
      if(event.altKey||event.shiftKey||event.repeat||event.defaultPrevented)return;
      const target=event.target;
      if(target instanceof HTMLElement && (target.isContentEditable||target.closest("input,textarea,select,[role='textbox'],dialog[open]")))return;
      if(document.querySelector("dialog[open], [role='dialog'][aria-modal='true']"))return;
      const key=event.code==="KeyD"?"d":event.code==="KeyC"?"c":event.code==="KeyV"?"v":event.key.toLowerCase();
      if(!event.metaKey&&!event.ctrlKey){
        if(key==="escape"&&placement){event.preventDefault();setPlacement(null);return;}
        if((key==="backspace"||key==="delete")&&selected){
          event.preventDefault();
          const next=slots.map(slot=>({...slot}));next[selected.index][selected.lane]=null;
          onClipsChange(next);setPlacement(next.some(slot=>!!slot[selected.lane]) ? {lane:selected.lane,index:selected.index} : null);
        }
        return;
      }
      if(key==="c"&&selected&&selectedPattern){
        if(window.getSelection()?.toString())return;
        event.preventDefault();
        clipboard.current={lane:selected.lane,source:structuredClone(selectedPattern),index:selected.index};
        notify(`Copied ${MARK[selected.lane]}${selectedPattern.letter}`);
      } else if(key==="d"&&selected&&selectedPattern){
        event.preventDefault();
        onDuplicateClip(selected.lane,selectedPattern,selected.index+1);
        setPlacement(null);
      } else if(key==="v"&&clipboard.current){
        event.preventDefault();
        const copied=clipboard.current;
        const focusSlot=target instanceof HTMLElement?target.closest<HTMLElement>("[data-clip-lane][data-clip-index]"):null;
        const focusIndex=focusSlot?Number(focusSlot.dataset.clipIndex):NaN;
        const focusedEmpty=focusSlot?.dataset.clipLane===copied.lane&&Number.isInteger(focusIndex)&&slots[focusIndex]&&!slots[focusIndex][copied.lane];
        const at=focusedEmpty?focusIndex:placement?.lane===copied.lane?placement.index:selected?.lane===copied.lane?selected.index+1:Math.min(copied.index+1,slots.length);
        onDuplicateClip(copied.lane,copied.source,at);
        setPlacement(null);
      }
    };
    window.addEventListener("keydown",keydown);
    return()=>window.removeEventListener("keydown",keydown);
  },[selected,selectedPattern,placement,slots,notify,onDuplicateClip,onClipsChange,clipboard]);
  const gridStyle={"--arr-columns":slots.length} as CSSProperties;
  return <section className="song-panel card song-workflow clip-arrangement" aria-label="Song arrangement">
    <div className="song-panel-head arr-header">
      <div className="song-panel-title"><h2>Arrangement</h2></div>
      <div className="arr-actions">
        {toolbar}
        <button type="button" className="project-action" onClick={()=>{setPlacement(null);onNewSong();}}><FilePlus2 size={14}/> New song</button>
        <button type="button" className="project-action" disabled={maxed} onClick={()=>onClipsChange([...cloneSlots(),{...EMPTY}])}><Plus size={14}/> Add slot</button>
      </div>
    </div>

    <div className="arr-board-scroll" role="region" aria-label="Aligned drum and sampler clip timeline" tabIndex={0} style={gridStyle}>
      <div className="arr-board-grid">
        <div className="arr-da-row arr-ruler" aria-hidden="true">
          <span className="arr-ruler-label">TRACK / POSITION</span>
          {slots.map((_,index)=><span key={index} className={`arr-ruler-tick${activeTokenIndex===index?" is-current":""}`}>{String(index+1).padStart(2,"0")}</span>)}
          <span className="arr-grid-filler"/>
        </div>
        {LANES.map(lane=>{
          return <div key={lane} className={`arr-da-row arr-lane arr-lane-${lane}`} role="group" aria-label={`${NAME[lane]} track`}>
            <div className="arr-lane-label">
              <div className="arr-lane-heading"><TrackGlyph lane={lane}/><strong>{NAME[lane]}</strong><button type="button" className="arr-lane-plus" disabled={!canPlace(lane)||song.sections.length>=MAX_PATTERN_SOURCES} aria-label={`New ${NAME[lane]} clip`} onClick={()=>newPattern(lane)}><Plus size={14} strokeWidth={1.8}/></button></div>
              {renderLaneControls&&<div className="arr-lane-control-slot">{renderLaneControls(lane)}</div>}
            </div>
            {slots.map((slot,index)=>{
              const letter=slot[lane], section=letter?byLetter.get(letter):undefined;
              const current=index===activeTokenIndex;
              const isSelected=!!section&&selected?.lane===lane&&selected.index===index;
              const isTarget=placement?.lane===lane&&placement.index===index;
              const isDrop=dragTarget?.lane===lane&&dragTarget.index===index;
              return <article key={index} className={`arr-clip-cell${section?" has-clip":" is-empty"}${isSelected?" is-selected":""}${current?" is-current":""}${isDrop?" is-drop-target":""}${isTarget?" is-placement":""}`}
                data-clip-lane={lane} data-clip-index={index} draggable={Boolean(section)}
                onDragStart={event=>dragStart(event,{lane,index})} onDragEnd={()=>{setDrag(null);setDragTarget(null);}}
                onDragOver={event=>dragOver(event,lane,index)} onDrop={event=>drop(event,lane,index)}>
                {section&&letter?<button type="button" className="arr-clip-main" aria-label={`${NAME[lane]} clip ${label(lane,letter)} at slot ${index+1}`} aria-pressed={isSelected} aria-current={current?"step":undefined}
                  onClick={()=>select(lane,index,letter)}
                  onKeyDown={event=>{if(event.altKey&&(event.key==="ArrowLeft"||event.key==="ArrowRight")){event.preventDefault();move(lane,index,index+(event.key==="ArrowLeft"?-1:1));}}}>
                  <span className="arr-clip-caption"><GripVertical size={12} aria-hidden="true"/><b>{label(lane,letter)}</b><small>{section.steps}</small></span>
                  <ClipPreview section={section} lane={lane}/>
                  {current&&<i className="arr-clip-play-indicator" aria-hidden="true"/>}
                </button>:<button type="button" className="arr-empty-main" aria-label={`Empty ${NAME[lane]} slot ${index+1}`} disabled={song.sections.length>=MAX_PATTERN_SOURCES} title="Create pattern in this slot" onClick={()=>newPattern(lane,index)}><Plus size={14}/><small>—</small></button>}
              </article>;
            })}
            <span className="arr-grid-filler"/>
          </div>;
        })}
      </div>
    </div>
    <div className="arr-chain-footer">
      {selected&&selectedPattern&&selectedLetter?<>
        <div className="arr-edit-status"><span className="arr-edit-badge">EDITING {label(selected.lane,selectedLetter)}</span><span>{NAME[selected.lane]} · slot {String(selected.index+1).padStart(2,"0")}</span></div>
        <div className="arr-selection-actions" role="group" aria-label="Selected clip actions">
          <button type="button" aria-label="Move selected clip left" title="Move or swap within this track" disabled={selected.index===0} onClick={()=>move(selected.lane,selected.index,selected.index-1)}><ArrowLeft size={14}/></button>
          <button type="button" aria-label="Move selected clip right" title="Move or swap within this track" disabled={selected.index===slots.length-1} onClick={()=>move(selected.lane,selected.index,selected.index+1)}><ArrowRight size={14}/></button>
          <button type="button" aria-label="Duplicate selected clip" aria-keyshortcuts="Meta+D Control+D" title="Duplicate as an independent pattern (⌘D / Ctrl+D)" disabled={song.sections.length>=MAX_PATTERN_SOURCES||(!canPlace(selected.lane))} onClick={()=>onDuplicateClip(selected.lane,selectedPattern,selected.index+1)}><Copy size={14}/> Duplicate</button>
          <button type="button" aria-label="Remove selected clip" title="Remove clip from this position; keep the source pattern" onClick={()=>remove(selected.lane,selected.index)}><X size={14}/> Remove clip</button>
        </div>
      </>:<span className="arr-edit-status">{placement?`Empty ${NAME[placement.lane]} slot ${String(placement.index+1).padStart(2,"0")}.`:"Select to edit · drag to move · ⌘D duplicate · Del remove."}</span>}
      <div className="arr-timeline-meta"><span className="meta-chip">{slots.filter(slot=>slot.drums||slot.sampler).length} IN LOOP</span>{activeTokenIndex>=0&&<span className="arr-playing-label"><i className="arr-playing-dot"/> PLAYING {String(activeTokenIndex+1).padStart(2,"0")}</span>}</div>
    </div>
    {selected&&renderLaneEditor&&<div className="arr-editor-slot">{renderLaneEditor(selected.lane)}</div>}
    <details className="arr-text"><summary>More options</summary>
      {selected&&selectedLetter&&song.sections.length>1&&<button type="button" className="arr-delete-pattern" aria-label={`Delete source pattern ${selectedLetter}`} title="Delete source pattern and all uses in both tracks" onClick={()=>{setPlacement(null);onRemovePattern(selectedLetter);}}><Trash2 size={13}/> Delete source {selectedLetter} from both tracks</button>}
      <button type="button" className="project-action" disabled={slots.length<=1||Boolean(slots.at(-1)?.drums||slots.at(-1)?.sampler)} onClick={()=>{const next=cloneSlots();while(next.length>1&&!next.at(-1)?.drums&&!next.at(-1)?.sampler)next.pop();onClipsChange(next);setPlacement(null);}}>Trim empty end</button>
    </details>
  </section>;
}
