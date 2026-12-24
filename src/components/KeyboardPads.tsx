"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import "./keyboard-pads.css";
import { TRACKS, type TrackId } from "@/lib/types";

const keys = ["A", "S", "D", "F", "J", "K", "L", ";"];
const codes = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyJ", "KeyK", "KeyL", "Semicolon"];

interface Props {
  recording: boolean;
  loading: boolean;
  enabled: boolean;
  onTap: (track: TrackId) => void;
  onRecord: () => void;
  onIntent: () => void;
}

export function KeyboardPads({ recording, loading, enabled, onTap, onRecord, onIntent }: Props) {
  const [hits, setHits] = useState<Partial<Record<TrackId, number>>>({});
  const strikeCounter = useRef(0);
  const timers = useRef<Partial<Record<TrackId, ReturnType<typeof setTimeout>>>>({});
  // Play on impact, not release. A following native click must not retrigger;
  // keyboard, screen-reader and programmatic clicks without a pointer still play.
  const pointerTaps = useRef<Partial<Record<TrackId, { id: number; at: number }>>>({});
  const tap = useCallback((track: TrackId) => {
    if (!enabled) return;
    const strike = ++strikeCounter.current;
    setHits(previous => ({ ...previous, [track]: strike }));
    clearTimeout(timers.current[track]);
    timers.current[track] = setTimeout(() => setHits(previous => ({ ...previous, [track]: 0 })), 155);
    onTap(track);
  }, [enabled, onTap]);

  const pointerTap = (event: PointerEvent<HTMLButtonElement>, track: TrackId) => {
    if (!enabled || (event.pointerType !== "touch" && event.button !== 0)) return;
    pointerTaps.current[track] = { id: event.pointerId, at: event.timeStamp };
    tap(track);
  };
  const clickTap = (event: MouseEvent<HTMLButtonElement>, track: TrackId) => {
    const native = event.nativeEvent as globalThis.MouseEvent & { pointerType?: string; pointerId?: number };
    const last = pointerTaps.current[track];
    const cameFromPointer = event.detail > 0 || Boolean(native.pointerType);
    // Some mobile browsers emit MouseEvent rather than PointerEvent for click.
    if (cameFromPointer && last && (native.pointerId === last.id || event.timeStamp - last.at < 1500)) return;
    tap(track);
  };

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
    <section className="keyboard-card card" data-recording={recording ? "true" : "false"} aria-label="Performance drum pads">
      <div className="keyboard-head">
        <div className="keyboard-caption">
          <span className="eyebrow">PLAY PADS</span>
          <span className="keyboard-help" aria-live="polite">{recording ? (loading ? "Starting loop…" : "Recording · quantized overdub") : "Tap to play · REC to write steps"}</span>
        </div>
        <div className="keyboard-actions">
          <button type="button" className={`keyboard-record${recording ? " is-recording" : ""}`} aria-pressed={recording}
            aria-label={recording ? "Stop recording" : "Record keyboard drums"} aria-keyshortcuts="R" title="Toggle recording (R)" onClick={onRecord} disabled={loading || !enabled} onPointerEnter={onIntent}>
            <span aria-hidden="true" /> REC <kbd aria-hidden="true">R</kbd>
          </button>
        </div>
      </div>
      <div className="keyboard-pads">
        {TRACKS.map((track, i) => <button key={track.id} type="button" className={`keyboard-pad${hits[track.id] ? " is-hit" : ""}`}
          aria-label={`Play ${track.name}`} aria-keyshortcuts={keys[i]} title={`${track.name} · ${keys[i]}`}
          onPointerDown={event => pointerTap(event, track.id)}
          onClick={event => clickTap(event, track.id)} onFocus={onIntent} onPointerEnter={onIntent} disabled={!enabled}>
          <span className="keyboard-pad-strike" key={`strike-${hits[track.id] ?? 0}`} aria-hidden="true" />
          <kbd aria-hidden="true">{keys[i]}</kbd>
          <span className="keyboard-pad-led" key={`led-${hits[track.id] ?? 0}`} aria-hidden="true" />
          <span className="keyboard-pad-name">{track.name}</span>
        </button>)}
      </div>
    </section>
  );
}
