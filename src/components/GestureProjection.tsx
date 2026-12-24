"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Camera, CameraOff, ChevronLeft, ChevronRight, Hand, Maximize, Minimize, Play, Square, X } from "lucide-react";
import { LocalGestureTracker } from "@/lib/gesture-tracker";
import type { DrumEngine } from "@/lib/audio";
import { BPM_MIN, BPM_MAX, SWING_MIN, SWING_MAX, TRACKS, type Page, type TrackId, type TrackSettings } from "@/lib/types";
import type { Point } from "@/lib/geometry";
import { mirroredVideoPoint, pinchRatio, PinchGate, indexExtension, IndexTapGate } from "@/lib/projection-gestures";
import { Knob } from "./Knob";
import "./gesture-projection.css";

export interface GestureProjectionProps {
  page: Page;
  isPlaying: boolean;
  patternPlaying?: boolean;
  engineRef: RefObject<DrumEngine | null>;
  onClose: () => void;
  onToggleStep: (track: TrackId, step: number) => void;
  onTogglePlay: () => void;
  onBpmChange: (value: number) => void;
  onSwingChange: (value: number) => void;
  onTrackSettingChange: (track: TrackId, key: keyof TrackSettings, value: number) => void;
  onDriveChange: (value: number) => void;
  onSpaceChange: (value: number) => void;
}

type CameraState = "off" | "starting" | "ready" | "error";
type Rotary = "bpm" | "swing" | "level" | "tune" | "decay" | "pan" | "drive" | "space";
interface RotaryValue { value: number; min: number; max: number; step: number; change: (n: number) => void; valueText?: string }
const DESKTOP_BANK_SIZE = 16;
const bounded = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const pad = (n: number) => String(n).padStart(2, "0");

/** Mirrored camera instrument. The interface sits over the feed; frames stay local. */
export function GestureProjection(props: GestureProjectionProps) {
  const { page, isPlaying, patternPlaying = isPlaying, engineRef, onClose, onToggleStep, onTogglePlay } = props;
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<LocalGestureTracker | null>(null);
  const stageRectRef = useRef<DOMRect | null>(null);
  const lastHandRef = useRef(0);
  const requestRef = useRef(0);
  const gateRef = useRef(new PinchGate());
  const tapRef = useRef(new IndexTapGate<HTMLButtonElement>());
  const pointRef = useRef<Point | null>(null);
  const dragRef = useRef<{ key: Rotary; y: number; value: number } | null>(null);
  const [camera, setCamera] = useState<CameraState>("off");
  const [error, setError] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [hasHand, setHasHand] = useState(false);
  const [trackingMode, setTrackingMode] = useState<"worker" | "compatibility" | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<TrackId>("kick");
  const [bank, setBank] = useState(0);
  const [compact, setCompact] = useState(false);
  const [facing, setFacing] = useState<"environment" | "user">("user");
  const hasHandRef = useRef(false);

  const bankSize = compact ? 8 : DESKTOP_BANK_SIZE;
  const banks = Math.ceil(page.steps / bankSize);
  const activeBank = Math.min(bank, banks - 1);
  const offset = activeBank * bankSize;
  const visibleSteps = Math.min(bankSize, page.steps - offset);
  const settings = page.trackSettings[selectedTrack];
  const controls: Record<Rotary, RotaryValue> = {
    bpm: { value: page.bpm, min: BPM_MIN, max: BPM_MAX, step: 1, change: props.onBpmChange },
    swing: { value: page.swing, min: SWING_MIN, max: SWING_MAX, step: 1, change: props.onSwingChange, valueText: `${page.swing}%` },
    level: { value: settings.level, min: 0, max: 1, step: .01, change: n => props.onTrackSettingChange(selectedTrack, "level", n), valueText: `${Math.round(settings.level*100)}%` },
    tune: { value: settings.tune, min: -1, max: 1, step: .01, change: n => props.onTrackSettingChange(selectedTrack, "tune", n), valueText: `${Math.round(settings.tune*7)} st` },
    decay: { value: settings.decay, min: -1, max: 1, step: .01, change: n => props.onTrackSettingChange(selectedTrack, "decay", n), valueText: `${Math.round(100*Math.pow(2,settings.decay))}%` },
    pan: { value: settings.pan, min: -1, max: 1, step: .01, change: n => props.onTrackSettingChange(selectedTrack, "pan", n), valueText: Math.abs(settings.pan)<.03 ? "C" : `${settings.pan < 0 ? "L" : "R"} ${Math.round(100*Math.abs(settings.pan))}` },
    drive: { value: page.drive, min: 0, max: 1, step: .01, change: props.onDriveChange, valueText: `${Math.round(page.drive*100)}%` },
    space: { value: page.space, min: 0, max: 1, step: .01, change: props.onSpaceChange, valueText: `${Math.round(page.space*100)}%` },
  };
  const controlsRef = useRef(controls);
  controlsRef.current = controls;

  const resetPointer = useCallback(() => {
    gateRef.current.reset();
    tapRef.current.reset();
    pointRef.current = null;
    dragRef.current = null;
    lastHandRef.current = 0;
    if (cursorRef.current?.style.visibility === "visible") cursorRef.current.style.visibility = "hidden";
    if (hasHandRef.current) { hasHandRef.current = false; setHasHand(false); }
  }, []);
  const stopCamera = useCallback(() => {
    requestRef.current++;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    trackerRef.current?.stop();
    trackerRef.current = null;
    setTrackingMode(null);
    resetPointer();
    setCamera("off");
  }, [resetPointer]);

  useEffect(() => () => {
    requestRef.current++;
    streamRef.current?.getTracks().forEach(track => track.stop());
    trackerRef.current?.stop();
    if (stageRef.current && document.fullscreenElement === stageRef.current) void document.exitFullscreen().catch(() => undefined);
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 740px)");
    const sync = () => setCompact(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  // Clear a held gesture across screen rotation or size changes. Geometry is
  // measured from the displayed video on each analysis, so no calibration.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => { stageRectRef.current = stage.getBoundingClientRect(); resetPointer(); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [resetPointer]);

  useEffect(() => {
    const marker = playheadRef.current;
    if (!marker || !patternPlaying) return;
    let id = 0;
    let lastStep = -1;
    const update = () => {
      const current = engineRef.current?.getPlaybackCursor()?.step;
      const step = current === undefined || current < offset || current >= offset + visibleSteps ? -1 : current;
      if (step !== lastStep) {
        marker.style.visibility = step < 0 ? "hidden" : "visible";
        if (step >= 0) marker.style.left = `${100*(step-offset+.5)/visibleSteps}%`;
        lastStep = step;
      }
      id = requestAnimationFrame(update);
    };
    id = requestAnimationFrame(update);
    return () => { cancelAnimationFrame(id); marker.style.visibility = "hidden"; };
  }, [engineRef, patternPlaying, offset, visibleSteps]);

  const startCamera = async () => {
    if (camera === "starting" || camera === "ready") return;
    const request = ++requestRef.current;
    setCamera("starting"); setError("");
    let stream: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera requires HTTPS or localhost.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } } });
      if (request !== requestRef.current) { stream.getTracks().forEach(t => t.stop()); return; }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("Camera preview is unavailable.");
      video.srcObject = stream;
      await video.play();
      if (request !== requestRef.current) return;
      const tracker = new LocalGestureTracker(video, {
        onMode: mode => { if (request === requestRef.current) setTrackingMode(mode); },
        onError: message => {
          if (request !== requestRef.current) return;
          stopCamera(); setCamera("error"); setError(message);
        },
        onResult: landmarks => {
          if (request !== requestRef.current) return;
          const stage = stageRef.current;
          const cursor = cursorRef.current;
          if (!landmarks || !stage || !cursor) {
            // Avoid flashing on an isolated weak detection; stale frames are
            // never allowed to execute a pinch action.
            if (performance.now()-lastHandRef.current > 95) resetPointer();
            return;
          }
          // The full-screen video rectangle and stage are identical by CSS.
          // Cache bounds on resize to avoid forced layout on every video frame.
          const rect = stageRectRef.current ?? stage.getBoundingClientRect();
          const mapped = mirroredVideoPoint(landmarks[8], {width: video.videoWidth, height: video.videoHeight}, rect);
          if (!mapped) { resetPointer(); return; }
          lastHandRef.current = performance.now();
          const prior = pointRef.current;
          const distance = prior ? Math.hypot(mapped.x-prior.x, mapped.y-prior.y) : 1;
          // Fast movement catches up immediately, while small tremors are damped.
          const alpha = bounded(.68 + distance*3, .68, .95);
          const point = prior ? { x: prior.x*(1-alpha)+mapped.x*alpha, y: prior.y*(1-alpha)+mapped.y*alpha } : mapped;
          pointRef.current = point;
          if (!hasHandRef.current) {
            cursor.style.visibility = "visible";
            hasHandRef.current = true; setHasHand(true);
          }
          cursor.style.transform = `translate3d(${Math.round(point.x*rect.width)}px, ${Math.round(point.y*rect.height)}px, 0) translate(-50%, -50%)`;
          const aspect = video.videoWidth/video.videoHeight;
          const ratio = pinchRatio(landmarks, aspect);
          const gesture = gateRef.current.update(ratio);
          const element = document.elementFromPoint(rect.left+point.x*rect.width, rect.top+point.y*rect.height);
          const cell = element?.closest<HTMLButtonElement>("button.projection-cell") ?? null;
          const wasTapping = tapRef.current.pressing;
          const extension = indexExtension(landmarks, aspect);
          if (ratio > .52 && gesture === "idle") {
            // Deliberate index flex toggles a hovered pad once; pinch remains
            // available as an alternative and for the rotary controls.
            const tapped = tapRef.current.update(extension, cell && stage.contains(cell) ? cell : null);
            if (tapped && !tapped.disabled) tapped.click();
          } else tapRef.current.reset();
          cursor.classList.toggle("is-pinched", gesture === "press" || gesture === "hold" || tapRef.current.pressing);
          if (gesture === "press") {
            const knob = element?.closest<HTMLElement>("[data-project-knob]");
            if (knob && stage.contains(knob)) {
              const key = knob.dataset.projectKnob as Rotary;
              dragRef.current = { key, y: point.y, value: controlsRef.current[key].value };
            } else {
              const button = element?.closest<HTMLButtonElement>("button[data-project-action]");
              if (button && stage.contains(button) && !button.disabled && !(cell && (wasTapping || (Number.isFinite(extension) && extension < .76)))) button.click();
            }
          } else if (gesture === "hold" && dragRef.current) {
            const drag = dragRef.current;
            const control = controlsRef.current[drag.key];
            const delta = (drag.y-point.y)/.35*(control.max-control.min);
            const value = bounded(Math.round((drag.value+delta-control.min)/control.step)*control.step+control.min, control.min, control.max);
            if (Math.abs(value-control.value) >= control.step*.9) control.change(Number(value.toFixed(3)));
          } else if (gesture === "release" || gesture === "idle") dragRef.current = null;
        },
      });
      trackerRef.current = tracker;
      await tracker.start();
      if (request !== requestRef.current) { tracker.stop(); return; }
      setCamera("ready"); resetPointer();
    } catch (reason) {
      stream?.getTracks().forEach(t => t.stop());
      if (request !== requestRef.current) return;
      stopCamera(); setCamera("error");
      setError(reason instanceof Error && reason.name === "NotAllowedError" ? "Camera access denied. Allow camera in your browser and retry." : reason instanceof Error ? reason.message : "Unable to start hand tracking.");
    }
  };
  // Opening Gesture mode is the user's explicit camera intent. Scheduling
  // after mount avoids duplicate permission prompts during React StrictMode.
  const startCameraRef = useRef(startCamera);
  startCameraRef.current = startCamera;
  useEffect(() => {
    const timer = window.setTimeout(() => { void startCameraRef.current(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (stageRef.current?.requestFullscreen) await stageRef.current.requestFullscreen();
      else setError("Fullscreen is managed by your browser. Use its fullscreen command.");
    } catch { setError("Fullscreen is managed by your browser. Use its fullscreen command."); }
  };
  const close = () => { stopCamera(); onClose(); };

  return (
    <div className={`gesture-projection ${camera === "ready" || camera === "starting" ? "has-camera" : ""}`} ref={stageRef} role="dialog" aria-modal="true" aria-label="Paper Synth gesture mode" data-tracking-mode={trackingMode ?? undefined}>
      <video className="gesture-camera-feed" ref={videoRef} autoPlay muted playsInline aria-label="Mirrored local camera preview"/>
      <div className="gesture-camera-shade" aria-hidden="true"/>
      <div className="projection-deck">
        <header className="projection-header">
          <div className="projection-brand"><span className="projection-index">NEON TIBET / GESTURE</span><strong>paper<span> synth</span></strong></div>
          <div className="projection-title"><span>DRUM PATTERN</span><strong>{page.title}</strong></div>
          <div className="projection-actions">
            <button type="button" title="Toggle playback" className={`projection-play ${isPlaying ? "is-playing" : ""}`} data-project-action onClick={onTogglePlay}>{isPlaying ? <Square size={20}/> : <Play size={20}/>}<span>{isPlaying ? "Stop" : "Play"}</span></button>
            <button type="button" onClick={toggleFullscreen} title="Fullscreen gesture mode" aria-label="Fullscreen gesture mode">{fullscreen ? <Minimize size={20}/> : <Maximize size={20}/>}</button>
            <button type="button" onClick={close} title="Close gesture mode" aria-label="Close gesture mode"><X size={23}/></button>
          </div>
        </header>
        <div className="projection-status">
          <div className="projection-camera-actions">
            <button type="button" onClick={camera === "ready" || camera === "starting" ? stopCamera : startCamera}>{camera === "ready" || camera === "starting" ? <CameraOff size={17}/> : <Camera size={17}/>} {camera === "starting" ? "Cancel camera" : camera === "ready" ? "Stop camera" : "Start camera"}</button>
            {camera !== "ready" && camera !== "starting" && <label className="projection-camera-select"><select value={facing} onChange={event => setFacing(event.target.value as "user" | "environment")} aria-label="Camera direction"><option value="user">Front camera</option><option value="environment">Rear / external</option></select></label>}
            {camera === "ready" && <span className="gesture-live-badge"><i/> LIVE · LOCAL{trackingMode === "compatibility" ? " · ECO" : ""}</span>}
          </div>
          <span className="projection-guide"><Hand size={17}/>{camera === "ready" ? hasHand ? "Point · bend index to tap · pinch + move to turn" : "Show your hand · point and bend index to tap" : camera === "starting" ? "Starting on-device hand tracking…" : "Start camera · point and bend index to tap"}</span>
        </div>
        <section className="projection-sequence" aria-label="Gesture sequencer">
          <div className="projection-voice-labels">
            <span className="projection-label">VOICE</span>
            {TRACKS.map(track => <button type="button" className={selectedTrack === track.id ? "is-selected" : ""} data-project-action onClick={() => setSelectedTrack(track.id)} key={track.id}>{track.name}</button>)}
          </div>
          <div className="projection-matrix" style={{"--projection-steps":visibleSteps} as CSSProperties}>
            {Array.from({ length: visibleSteps }, (_, step) => <span className="projection-step-index" key={`heading-${step}`}>{pad(offset+step+1)}</span>)}
            {TRACKS.map(track => Array.from({ length: visibleSteps }, (_, step) => {
              const number = offset+step; const active = Boolean(page.pattern[track.id]?.[number]);
              return <button type="button" data-project-action key={`${track.id}-${number}`} className={`projection-cell ${active ? "is-active" : ""} ${number%4===0 ? "is-downbeat" : ""}`} aria-label={`${track.name} step ${number+1}`} aria-pressed={active} onClick={() => { setSelectedTrack(track.id); onToggleStep(track.id, number); }}><span/></button>;
            }))}
            <div className="projection-playhead" ref={playheadRef}/>
          </div>
        </section>
        <div className="projection-bank">
          <span><i/> {camera === "ready" ? "GESTURE CONTROL" : "MOUSE / TOUCH"}</span>
          <div><button type="button" data-project-action disabled={activeBank === 0} onClick={() => setBank(activeBank-1)} aria-label="Previous steps"><ChevronLeft size={17}/></button><span>STEPS {pad(offset+1)}–{pad(offset+visibleSteps)} / {pad(page.steps)}</span><button type="button" data-project-action disabled={activeBank >= banks-1} onClick={() => setBank(activeBank+1)} aria-label="Next steps"><ChevronRight size={17}/></button></div>
          <span>{TRACKS.find(t=>t.id===selectedTrack)?.name} / SOUND</span>
        </div>
        <section className="projection-knobs" aria-label="Gesture rotary controls">
          {(Object.keys(controls) as Rotary[]).map(key => {
            const c=controls[key];
            return <div key={key} className="projection-knob" data-project-knob={key}><Knob label={key.toUpperCase()} value={c.value} min={c.min} max={c.max} step={c.step} onChange={c.change} valueText={c.valueText} readout={c.valueText ?? c.value} size="lg"/></div>;
          })}
        </section>
      </div>
      {error && <div className="projection-error" role="alert">{error}<button onClick={()=>setError("")} type="button" aria-label="Dismiss message"><X size={17}/></button></div>}
      <div className="projection-gesture-cursor" ref={cursorRef} aria-hidden="true"/>
    </div>
  );
}
