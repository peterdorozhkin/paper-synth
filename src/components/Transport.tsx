"use client";

import { useEffect, useState, type RefObject } from "react";
import { Play, Square } from "lucide-react";
import type { DrumEngine } from "@/lib/audio";
import {
  BPM_MAX,
  BPM_MIN,
  KIT_LIST,
  STEP_PRESETS,
  clamp,
  type KitId,
} from "@/lib/types";
import { Knob } from "./Knob";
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
}: TransportProps) {
  const stepOptions = Array.from(new Set<number>([...STEP_PRESETS, steps])).sort(
    (a, b) => a - b,
  );

  return (
    <section className="transport card" aria-label="Transport">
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

      <div className="ctl ctl-bpm">
        <Knob
          label="BPM"
          value={bpm}
          min={BPM_MIN}
          max={BPM_MAX}
          step={1}
          size="lg"
          valueText={`${bpm} beats per minute`}
          ariaLabel="Tempo in BPM"
          onChange={onBpmChange}
          readout={<BpmInput value={bpm} onChange={onBpmChange} />}
        />
      </div>

      <div className="ctl ctl-swing">
        <Knob
          label="SWING"
          value={swing}
          min={50}
          max={75}
          step={1}
          valueText={`${swing}%`}
          ariaLabel="Swing amount"
          onChange={onSwingChange}
          readout={`${swing}%`}
        />
      </div>

      <div className="ctl ctl-steps">
        <span className="ctl-label">STEPS</span>
        <div className="seg" role="group" aria-label="Step count">
          {stepOptions.map((option) => (
            <button
              key={option}
              type="button"
              className={`seg-btn ${steps === option ? "is-active" : ""}`}
              onClick={() => onStepsChange(option)}
              aria-pressed={steps === option}
            >
              {option}
            </button>
          ))}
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
    </section>
  );
}
