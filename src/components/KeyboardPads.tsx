"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TRACKS, type TrackId } from "@/lib/types";

const keys = ["A", "S", "D", "F", "J", "K", "L", ";"];
const codes = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyJ", "KeyK", "KeyL", "Semicolon"];

interface Props {
  recording: boolean;
  loading: boolean;
  enabled: boolean;
  onTap: (track: TrackId) => void;
  onRecord: () => void;
  onClear: () => void;
  onIntent: () => void;
}

export function KeyboardPads({ recording, loading, enabled, onTap, onRecord, onClear, onIntent }: Props) {
  const [hits, setHits] = useState<Partial<Record<TrackId, boolean>>>({});
  const timers = useRef<Partial<Record<TrackId, ReturnType<typeof setTimeout>>>>({});
  const tap = useCallback((track: TrackId) => {
    if (!enabled) return;
    setHits(previous => ({ ...previous, [track]: true }));
    clearTimeout(timers.current[track]);
    timers.current[track] = setTimeout(() => setHits(previous => ({ ...previous, [track]: false })), 125);
    onTap(track);
  }, [enabled, onTap]);

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const index = codes.indexOf(event.code);
      const recordKey = event.code === "KeyR";
      if ((!recordKey && index < 0) || document.querySelector("dialog[open], [role='dialog'][aria-modal='true']")) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [role='textbox']"))) return;
      if (recordKey) {
        if (loading) return;
        event.preventDefault();
        onRecord();
        return;
      }
      event.preventDefault();
      tap(TRACKS[index].id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, loading, onRecord, tap]);
  useEffect(() => () => { for (const timer of Object.values(timers.current)) clearTimeout(timer); }, []);

  return (
    <section className="keyboard-card card" aria-label="Keyboard drums">
      <div className="keyboard-head">
        <div className="keyboard-caption">
          <span className="eyebrow">PLAY KEYS</span>
          <span className="keyboard-help" aria-live="polite">{recording ? (loading ? "Starting loop…" : "Recording · quantized overdub") : "Tap to play · REC to write steps"}</span>
        </div>
        <div className="keyboard-actions">
          <button type="button" className={`keyboard-record${recording ? " is-recording" : ""}`} aria-pressed={recording}
            aria-label={recording ? "Stop recording" : "Record keyboard drums"} aria-keyshortcuts="R" title="Toggle recording (R)" onClick={onRecord} disabled={loading || !enabled} onPointerEnter={onIntent}>
            <span aria-hidden="true" /> REC <kbd>R</kbd>
          </button>
          <button type="button" className="keyboard-clear" onClick={onClear} disabled={!enabled}>Clear pattern</button>
        </div>
      </div>
      <div className="keyboard-pads">
        {TRACKS.map((track, i) => <button key={track.id} type="button" className={`keyboard-pad${hits[track.id] ? " is-hit" : ""}`}
          aria-label={`Play ${track.name} (${keys[i]})`} aria-keyshortcuts={keys[i]} title={`${track.name} · ${keys[i]}`}
          onPointerDown={event => { if (event.button === 0) tap(track.id); }}
          onClick={event => { if (event.detail === 0) tap(track.id); }} onFocus={onIntent} onPointerEnter={onIntent} disabled={!enabled}>
          <kbd>{keys[i]}</kbd><span>{track.name}</span>
        </button>)}
      </div>
    </section>
  );
}
