"use client";
import {useEffect,useRef,type RefObject} from "react";
import type {DrumEngine} from "@/lib/audio";

const POINTS=92;
const MID=30;
const FLAT="M0 30H368";

/** A scrolling audio envelope sourced from the instrument bus after its level
 * and mute controls, independently of the other instrument. */
export function InstrumentWave({engine,lane,active}:{engine:RefObject<DrumEngine|null>;lane:"drums"|"samples";active:boolean}) {
  const shape=useRef<SVGPathElement>(null);
  useEffect(()=>{
    const path=shape.current;
    if(!path)return;
    const history=new Float32Array(POINTS), buffer=new Float32Array(512);
    path.setAttribute("d",FLAT);
    if(!active)return;
    let frame=0,last=0;
    const draw=(now:number)=>{
      if(now-last>=33){
        last=now;
        engine.current?.readInstrumentWave(lane,buffer);
        let peak=0,sum=0;
        for(const value of buffer){peak=Math.max(peak,Math.abs(value));sum+=value*value;}
        const rms=Math.sqrt(sum/buffer.length);
        const amplitude=Math.min(26,Math.pow(peak*.7+rms*.3,.67)*33);
        history.copyWithin(0,1);
        history[POINTS-1]=amplitude;
        let d="M0 30";
        for(let i=0;i<POINTS;i++)d+=`L${(i+1)*4} ${(MID-history[i]).toFixed(1)}`;
        for(let i=POINTS-1;i>=0;i--)d+=`L${(i+1)*4} ${(MID+history[i]).toFixed(1)}`;
        path.setAttribute("d",d+"Z");
      }
      frame=requestAnimationFrame(draw);
    };
    frame=requestAnimationFrame(draw);
    return()=>{cancelAnimationFrame(frame);path.setAttribute("d",FLAT);};
  },[active,engine,lane]);
  return <span className={`mix-waveform mix-waveform-${lane}`} aria-label={`Live ${lane==="drums"?"drum":"sampler"} audio signal`}>
    <svg viewBox="0 0 368 60" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 30H368" className="mix-wave-baseline"/>
      <path ref={shape} className="mix-wave-shape" d={FLAT}/>
    </svg>
  </span>;
}
