"use client";

import { RotateCcw, Volume2 } from "lucide-react";
import { TRACKS, type TrackId, type TrackSettings } from "@/lib/types";

interface SoundPanelProps {
  trackId: TrackId;
  settings: TrackSettings;
  trackDefault: TrackSettings;
  drive: number;
  space: number;
  driveDefault: number;
  spaceDefault: number;
  onSettingChange: (key: keyof TrackSettings, value: number) => void;
  onDriveChange: (value: number) => void;
  onSpaceChange: (value: number) => void;
  onResetTrack: () => void;
  onAudition: () => void;
}

interface ParamSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  display: string;
  onChange: (value: number) => void;
}

function ParamSlider({
  label,
  value,
  min,
  max,
  step = 0.01,
  display,
  onChange,
}: ParamSliderProps) {
  const percent = `${((value - min) / (max - min)) * 100}%`;
  return (
    <label className="param">
      <span className="param-head">
        <span className="param-label">{label}</span>
        <span className="param-value">{display}</span>
      </span>
      <input
        className="range range-light"
        style={{ ["--fill" as string]: percent }}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
      />
    </label>
  );
}

function formatPan(pan: number): string {
  const amount = Math.round(Math.abs(pan) * 100);
  if (amount < 3) return "C";
  return `${pan < 0 ? "L" : "R"} ${amount}`;
}

export function SoundPanel({
  trackId,
  settings,
  trackDefault,
  drive,
  space,
  driveDefault,
  spaceDefault,
  onSettingChange,
  onDriveChange,
  onSpaceChange,
  onResetTrack,
  onAudition,
}: SoundPanelProps) {
  const index = TRACKS.findIndex((track) => track.id === trackId);
  const track = TRACKS[index] ?? TRACKS[0];
  const tuneSemitones = Math.round(settings.tune * 7);
  const decayPercent = Math.round(Math.pow(2, settings.decay) * 100);
  const isEdited =
    Math.abs(settings.tune - trackDefault.tune) > 0.02 ||
    Math.abs(settings.decay - trackDefault.decay) > 0.02 ||
    Math.abs(settings.pan - trackDefault.pan) > 0.02 ||
    Math.abs(settings.level - trackDefault.level) > 0.02;

  return (
    <aside className="sound-card card" aria-label="Настройки звука">
      <div className="card-head">
        <span className="eyebrow">ЗВУК</span>
        <span className="card-index">
          ГОЛОС {String(index + 1).padStart(2, "0")} / 08
        </span>
      </div>

      <div className="sound-title-row">
        <div>
          <h2 className="sound-name">{track.name}</h2>
          <p className="sound-sub">
            {track.ru} <span>·</span> {track.sound}
          </p>
        </div>
        <div className="sound-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={onResetTrack}
            title="Сбросить настройки голоса"
            aria-label="Сбросить настройки голоса"
            disabled={!isEdited}
          >
            <RotateCcw size={14} />
          </button>
          <button
            type="button"
            className="audition-btn"
            onClick={onAudition}
            title="Прослушать голос"
            aria-label={`Прослушать голос ${track.name}`}
          >
            <Volume2 size={15} />
            <span>Слушать</span>
          </button>
        </div>
      </div>
      <p className="sound-hint">{track.hint}</p>

      <div className="params">
        <ParamSlider
          label="УРОВЕНЬ"
          value={settings.level}
          min={0}
          max={1}
          display={`${Math.round(settings.level * 100)}`}
          onChange={(value) => onSettingChange("level", value)}
        />
        <ParamSlider
          label="ТЮН"
          value={settings.tune}
          min={-1}
          max={1}
          display={`${tuneSemitones > 0 ? "+" : ""}${tuneSemitones} st`}
          onChange={(value) => onSettingChange("tune", value)}
        />
        <ParamSlider
          label="ДЕКЕЙ"
          value={settings.decay}
          min={-1}
          max={1}
          display={`${decayPercent}%`}
          onChange={(value) => onSettingChange("decay", value)}
        />
        <ParamSlider
          label="ПАНОРАМА"
          value={settings.pan}
          min={-1}
          max={1}
          display={formatPan(settings.pan)}
          onChange={(value) => onSettingChange("pan", Math.abs(value) < 0.04 ? 0 : value)}
        />
      </div>

      <div className="master-block">
        <div className="card-head master-head">
          <span className="eyebrow">ХАРАКТЕР</span>
          <span className="card-index">ОБЩИЙ BUS</span>
        </div>
        <div className="params params-master">
          <ParamSlider
            label="DRIVE"
            value={drive}
            min={0}
            max={1}
            display={`${Math.round(drive * 100)}`}
            onChange={onDriveChange}
          />
          <ParamSlider
            label="SPACE"
            value={space}
            min={0}
            max={1}
            display={`${Math.round(space * 100)}`}
            onChange={onSpaceChange}
          />
        </div>
        <div className="master-legend">
          <span>сухо</span>
          <span>
            {drive === driveDefault && space === spaceDefault
              ? "патч по умолчанию"
              : "настроено вручную"}
          </span>
          <span>просторно</span>
        </div>
      </div>
    </aside>
  );
}
