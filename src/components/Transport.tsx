"use client";

import { useEffect, useState, type RefObject } from "react";
import { Play, Square } from "lucide-react";
import type { DrumEngine } from "@/lib/audio";
import {
  BPM_MAX,
  BPM_MIN,
  KIT_LIST,
  MAX_STEPS,
  normalizeSteps,
  clamp,
  type KitId,
} from "@/lib/types";
import { LevelMeter } from "./LevelMeter";

interface TransportProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
  audioLoading?: boolean;
  onAudioIntent?: () => void;
  bpm: number;
  onBpmChange: (bpm: number) => void;
  swing: number;
  onSwingChange: (swing: number) => void;
  steps: number;
  onStepsChange: (steps: number) => void;
  kit: KitId;
  onKitChange: (kit: KitId) => void;
  engineRef: RefObject<DrumEngine | null>;
  variant?: "shared" | "drums";
  instruments?: { drums: boolean; samples: boolean };
  onInstrumentToggle?: (instrument: "drums" | "samples") => void;
}

function BpmInput({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (Number.isFinite(parsed)) {
      onChange(clamp(parsed, BPM_MIN, BPM_MAX));
    } else {
      setDraft(String(value));
    }
  };

  return (
    <input
      className="bpm-input"
      value={draft}
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={3}
      aria-label="Tempo in BPM"
      onChange={(event) => {
        const next = event.target.value.replace(/\D/g, "").slice(0, 3);
        setDraft(next);
        const parsed = Number.parseInt(next, 10);
        if (Number.isFinite(parsed) && parsed >= BPM_MIN && parsed <= BPM_MAX) {
          onChange(parsed);
        }
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          commit();
          event.currentTarget.blur();
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          onChange(clamp(value + 1, BPM_MIN, BPM_MAX));
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          onChange(clamp(value - 1, BPM_MIN, BPM_MAX));
        }
      }}
    />
  );
}

export function Transport({
  isPlaying,
  onTogglePlay,
  audioLoading = false,
  onAudioIntent,
  bpm,
  onBpmChange,
  swing,
  onSwingChange,
  steps,
  onStepsChange,
  kit,
  onKitChange,
  engineRef,
  variant = "shared",
  instruments,
  onInstrumentToggle,
}: TransportProps) {
  const [stepDraft, setStepDraft] = useState<string | null>(null);
  const changeSteps = (value: number) => {
    const next = normalizeSteps(value);
    setStepDraft(null);
    if (next !== steps) onStepsChange(next);
  };

  return (
    <section className={`transport card ${variant === "shared" ? "shared-transport" : "drum-controls"}`} aria-label={variant === "shared" ? "Shared transport" : "Drum pattern controls"}>
      {variant === "shared" && <>
      <div className="transport-play-wrap">
        <button
          type="button"
          className={`play-btn ${isPlaying ? "is-playing" : ""}`}
          onClick={onTogglePlay}
          onPointerEnter={onAudioIntent}
          onFocus={onAudioIntent}
          disabled={audioLoading}
          aria-busy={audioLoading}
          aria-label={audioLoading ? "Starting playback" : isPlaying ? "Stop playback" : "Start playback"}
          aria-pressed={isPlaying}
        >
          <span className="play-btn-icon">
            {isPlaying ? (
              <Square size={14} fill="currentColor" strokeWidth={0} />
            ) : (
              <Play size={15} fill="currentColor" strokeWidth={0} />
            )}
          </span>
          <span className="play-btn-label">{audioLoading ? "WAIT" : isPlaying ? "STOP" : "PLAY"}</span>
          <kbd className="play-btn-kbd">space</kbd>
        </button>
        <LevelMeter engineRef={engineRef} active={isPlaying} />
      </div>

      <span className="transport-divider" aria-hidden="true" />
      <label className="shared-clock-field"><span>BPM</span><BpmInput value={bpm} onChange={onBpmChange}/></label>
      <label className="shared-clock-field"><span>SWING</span>
        <input aria-label="Swing amount" type="number" min={50} max={75} step={1} value={swing} onChange={e => { if(Number.isFinite(e.target.valueAsNumber)) onSwingChange(clamp(e.target.valueAsNumber,50,75)); }}/>
        <span>%</span>
      </label>
      {instruments && onInstrumentToggle && <div className="shared-instruments" role="group" aria-label="Quick instrument controls">
        {([{key:"drums",label:"Drums",short:"D"},{key:"samples",label:"Sampler",short:"S"}] as const).map(({key,label,short}) =>
          <button key={key} type="button" className="shared-instrument-toggle" aria-label={`Toggle ${label} sound`} aria-pressed={instruments[key]}
            onClick={()=>onInstrumentToggle(key)}><i aria-hidden="true"/><span className="shared-instrument-name">{label}</span><span className="shared-instrument-short" aria-hidden="true">{short}</span></button>)}
      </div>}
      <span className="shared-clock-status"><i/> SHARED CLOCK</span>
      </>}
      {variant === "drums" && <>
      <div className="ctl ctl-steps">
        <span className="ctl-label">STEPS</span>
        <div className="seg" role="group" aria-label="Step count">
          <button type="button" className="seg-btn" aria-label="Decrease steps"
            disabled={steps <= 4} onClick={() => changeSteps(steps - 1)}>−</button>
          <input className="step-count" aria-label="Steps" type="number" inputMode="numeric"
            min={4} max={MAX_STEPS} step={1} value={stepDraft ?? steps}
            onFocus={event => event.currentTarget.select()}
            onChange={event => {
              const { value, valueAsNumber, validity } = event.currentTarget;
              setStepDraft(value);
              if (value && validity.valid && valueAsNumber !== steps) onStepsChange(valueAsNumber);
            }}
            onBlur={event => changeSteps(event.currentTarget.value ? event.currentTarget.valueAsNumber : steps)}
            onKeyDown={event => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
          <button type="button" className="seg-btn" aria-label="Increase steps"
            disabled={steps >= MAX_STEPS} onClick={() => changeSteps(steps + 1)}>+</button>
        </div>
      </div>

      <div className="ctl ctl-kit">
        <span className="ctl-label">PATCH</span>
        <div className="seg seg-kit" role="group" aria-label="Sound patch">
          {KIT_LIST.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`seg-btn kit-btn ${kit === item.id ? "is-active" : ""}`}
              onClick={() => onKitChange(item.id)}
              aria-pressed={kit === item.id}
              title={`${item.letter} · ${item.name} — ${item.desc}`}
            >
              <b>{item.letter}</b>
              <span>{item.name}</span>
            </button>
          ))}
        </div>
      </div>
      </>}
    </section>
  );
}
