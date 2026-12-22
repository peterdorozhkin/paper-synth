"use client";

import { useEffect, useState, type RefObject } from "react";
import { Minus, Play, Plus, Square } from "lucide-react";
import type { DrumEngine } from "@/lib/audio";
import {
  BPM_MAX,
  BPM_MIN,
  KIT_LIST,
  STEP_PRESETS,
  clamp,
  type KitId,
} from "@/lib/types";
import { LevelMeter } from "./LevelMeter";

interface TransportProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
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
      aria-label="Темп в BPM"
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
  const swingFill = `${((swing - 50) / 25) * 100}%`;

  return (
    <section className="transport card" aria-label="Транспорт">
      <div className="transport-play-wrap">
        <button
          type="button"
          className={`play-btn ${isPlaying ? "is-playing" : ""}`}
          onClick={onTogglePlay}
          aria-label={isPlaying ? "Остановить воспроизведение" : "Запустить воспроизведение"}
          aria-pressed={isPlaying}
        >
          <span className="play-btn-icon">
            {isPlaying ? (
              <Square size={14} fill="currentColor" strokeWidth={0} />
            ) : (
              <Play size={15} fill="currentColor" strokeWidth={0} />
            )}
          </span>
          <span className="play-btn-label">{isPlaying ? "STOP" : "PLAY"}</span>
          <kbd className="play-btn-kbd">space</kbd>
        </button>
        <LevelMeter engineRef={engineRef} active={isPlaying} />
      </div>

      <span className="transport-divider" aria-hidden="true" />

      <div className="ctl ctl-bpm">
        <span className="ctl-label">BPM</span>
        <div className="bpm-stepper">
          <button
            type="button"
            className="step-btn"
            onClick={() => onBpmChange(clamp(bpm - 1, BPM_MIN, BPM_MAX))}
            aria-label="Уменьшить темп"
          >
            <Minus size={13} />
          </button>
          <BpmInput value={bpm} onChange={onBpmChange} />
          <button
            type="button"
            className="step-btn"
            onClick={() => onBpmChange(clamp(bpm + 1, BPM_MIN, BPM_MAX))}
            aria-label="Увеличить темп"
          >
            <Plus size={13} />
          </button>
        </div>
      </div>

      <div className="ctl ctl-swing">
        <div className="ctl-head">
          <span className="ctl-label">SWING</span>
          <span className="ctl-value">{swing}%</span>
        </div>
        <input
          className="range range-light"
          style={{ ["--fill" as string]: swingFill }}
          type="range"
          min={50}
          max={75}
          step={1}
          value={swing}
          onChange={(event) => onSwingChange(Number(event.target.value))}
          aria-label="Свинг"
        />
      </div>

      <div className="ctl ctl-steps">
        <span className="ctl-label">STEPS</span>
        <div className="seg" role="group" aria-label="Количество шагов">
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
        <div className="seg seg-kit" role="group" aria-label="Набор звуков">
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
