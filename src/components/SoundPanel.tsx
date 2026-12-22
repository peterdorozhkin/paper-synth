"use client";

import { RotateCcw, Volume2 } from "lucide-react";
import { TRACKS, type TrackId, type TrackSettings } from "@/lib/types";
import { Knob } from "./Knob";

interface SoundPanelProps {
  silver: boolean;
  onSkinChange: (silver: boolean) => void;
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

function formatPan(pan: number): string {
  const amount = Math.round(Math.abs(pan) * 100);
  if (amount < 3) return "C";
  return `${pan < 0 ? "L" : "R"} ${amount}`;
}

function differs(a: number, b: number): boolean {
  return Math.abs(a - b) > 0.02;
}

export function SoundPanel({
  silver,
  onSkinChange,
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
    differs(settings.tune, trackDefault.tune) ||
    differs(settings.decay, trackDefault.decay) ||
    differs(settings.pan, trackDefault.pan) ||
    differs(settings.level, trackDefault.level);
  const masterEdited = differs(drive, driveDefault) || differs(space, spaceDefault);

  return (
    <aside className="sound-card card" aria-label="Voice and master controls">
      <div className="card-head">
        <span className="eyebrow">SOUND</span>
        <span className="card-index">
          VOICE {String(index + 1).padStart(2, "0")} / 08
        </span>
      </div>

      <div className="sound-title-row">
        <div>
          <h2 className="sound-name">{track.name}</h2>
          <p className="sound-sub">
            {track.note} <span>·</span> {track.sound}
          </p>
        </div>
        <div className="sound-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={onResetTrack}
            title="Reset voice settings"
            aria-label="Reset voice settings"
            disabled={!isEdited}
          >
            <RotateCcw size={14} />
          </button>
          <button
            type="button"
            className="audition-btn"
            onClick={onAudition}
            title="Audition voice"
            aria-label={`Audition voice ${track.name}`}
          >
            <Volume2 size={15} />
            <span>Audition</span>
          </button>
        </div>
      </div>
      <p className="sound-hint">{track.hint}</p>

      <div className="params knobs-grid">
        <Knob
          label="LEVEL"
          value={settings.level}
          min={0}
          max={1}
          step={0.01}
          valueText={`${Math.round(settings.level * 100)}`}
          onChange={(value) => onSettingChange("level", value)}
          onDoubleClick={() => onSettingChange("level", trackDefault.level)}
        />
        <Knob
          label="TUNE"
          value={settings.tune}
          min={-1}
          max={1}
          step={0.02}
          valueText={`${tuneSemitones > 0 ? "+" : ""}${tuneSemitones} st`}
          onChange={(value) => onSettingChange("tune", value)}
          onDoubleClick={() => onSettingChange("tune", trackDefault.tune)}
        />
        <Knob
          label="DECAY"
          value={settings.decay}
          min={-1}
          max={1}
          step={0.02}
          valueText={`${decayPercent}%`}
          onChange={(value) => onSettingChange("decay", value)}
          onDoubleClick={() => onSettingChange("decay", trackDefault.decay)}
        />
        <Knob
          label="PAN"
          value={settings.pan}
          min={-1}
          max={1}
          step={0.02}
          valueText={formatPan(settings.pan)}
          onChange={(value) => onSettingChange("pan", Math.abs(value) < 0.04 ? 0 : value)}
          onDoubleClick={() => onSettingChange("pan", trackDefault.pan)}
        />
      </div>

      <div className="master-block">
        <div className="card-head master-head">
          <span className="eyebrow">CHARACTER</span>
          <span className="card-index">MASTER BUS</span>
        </div>
        <div className="params params-master knobs-grid">
          <Knob
            label="DRIVE"
            value={drive}
            min={0}
            max={1}
            step={0.01}
            valueText={`${Math.round(drive * 100)}`}
            onChange={onDriveChange}
            onDoubleClick={() => onDriveChange(driveDefault)}
          />
          <Knob
            label="SPACE"
            value={space}
            min={0}
            max={1}
            step={0.01}
            valueText={`${Math.round(space * 100)}`}
            onChange={onSpaceChange}
            onDoubleClick={() => onSpaceChange(spaceDefault)}
          />
        </div>
        <div className="master-legend">
          <span>dry</span>
          <span>{masterEdited ? "hand-tuned" : "at patch default"}</span>
          <span>spacious</span>
        </div>
      </div>
      <div className="card-head knob-skin">
        <span className="eyebrow">THEME</span>
        <div className="seg" role="group" aria-label="Instrument theme">
          {["Default", "Midnight"].map(finish => {
            const isSilver = finish === "Default";
            const selected = silver === isSilver;
            return (
              <button
                key={finish}
                type="button"
                className={`seg-btn ${selected ? "is-active" : ""}`}
                aria-pressed={selected}
                onClick={() => onSkinChange(isSilver)}
              >
                {finish}
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
