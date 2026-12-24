"use client";

import { ChevronDown, Eraser } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import type { DrumEngine } from "@/lib/audio";
import {
  KITS, KIT_LIST, MAX_STEPS, normalizeSteps, type KitId,
  TRACKS,
  pad2,
  type MuteMap,
  type Page,
  type TrackId,
} from "@/lib/types";

interface SequencerProps {
  page: Pick<Page, "title" | "kit" | "steps" | "pattern">;
  isPlaying: boolean;
  engineRef: RefObject<DrumEngine | null>;
  selectedTrack: TrackId;
  mutes: MuteMap;
  onToggleStep: (track: TrackId, step: number) => void;
  onSelectTrack: (track: TrackId) => void;
  onToggleMute: (track: TrackId) => void;
  onTitleChange: (title: string) => void;
  onClear: () => void;
  onStepsChange: (steps: number) => void;
  onKitChange: (kit: KitId) => void;
  /** Letter of the pattern being edited when the studio is in song mode. */
  patternLetter?: string | null;
}

export const Sequencer = memo(function Sequencer({
  page,
  isPlaying,
  engineRef,
  selectedTrack,
  mutes,
  onToggleStep,
  onSelectTrack,
  onToggleMute,
  onTitleChange,
  onClear,
  onStepsChange,
  onKitChange,
  patternLetter = null,
}: SequencerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const stepLabelRef = useRef<HTMLSpanElement | null>(null);
  const positionsRef = useRef<number[]>([]);
  const steps = page.steps;
  const groups = Math.max(1, Math.ceil(steps / 4));
  const compact = steps > 16;
  const maxPad = Math.max(28, Math.min(44, 48 - Math.floor(steps / 2)));
  const activeCount = TRACKS.reduce(
    (sum, track) => sum + page.pattern[track.id].slice(0, steps).filter(Boolean).length,
    0,
  );
  const kit = KITS[page.kit];

  // Measure the real grid (including responsive group gaps) only on layout
  // changes. The animation then updates one composited transform per frame.
  const measureGrid = useCallback(() => {
    const inner = innerRef.current;
    if (!inner) return;
    const cells = Array.from(inner.querySelectorAll<HTMLElement>(".step-head-num[data-step]"));
    if (!cells.length) { positionsRef.current = []; return; }
    const origin = inner.getBoundingClientRect().left;
    const bounds = cells.map(cell => cell.getBoundingClientRect());
    positionsRef.current = [...bounds.map(rect => rect.left - origin), bounds[bounds.length - 1].right - origin];
  }, []);
  useLayoutEffect(measureGrid, [steps, measureGrid]);
  useEffect(() => {
    const inner = innerRef.current;
    if (!inner) return;
    const observer = new ResizeObserver(measureGrid);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [measureGrid]);

  // Keep the 8 × N pad tree out of the animation loop. The audio clock
  // drives one transform per frame and one text update per sixteenth note.
  useEffect(() => {
    const playhead = playheadRef.current;
    if (!playhead) return;
    if (!isPlaying) { playhead.classList.remove("is-visible"); return; }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let lastStep = -1;
    let lastGroup = -1;
    let lastX = -1;
    let visible = false;
    const draw = () => {
      const cursor = engineRef.current?.getPlaybackCursor();
      const positions = positionsRef.current;
      if (cursor && cursor.step >= 0 && cursor.step + 1 < positions.length) {
        const start = positions[cursor.step];
        const end = positions[cursor.step + 1];
        const x = start + (end - start) * (reduced.matches ? 0 : cursor.progress);
        if (x !== lastX) {
          playhead.style.transform = `translate3d(${x}px, 0, 0)`;
          lastX = x;
        }
        if (!visible) { playhead.classList.add("is-visible"); visible = true; }
        if (lastStep !== cursor.step) {
          lastStep = cursor.step;
          if (stepLabelRef.current) stepLabelRef.current.textContent = `STEP ${pad2(cursor.step + 1)} / ${pad2(positions.length - 1)}`;
        }
        const group = Math.floor(cursor.step / 4);
        if (group !== lastGroup) {
          lastGroup = group;
          const container = scrollRef.current;
          if (container && container.scrollWidth > container.clientWidth + 4) {
            const groupLeft = positions[group * 4];
            const groupRight = positions[Math.min(group * 4 + 4, positions.length - 1)];
            const viewLeft = container.scrollLeft + positions[0];
            const viewRight = container.scrollLeft + container.clientWidth;
            if (groupLeft < viewLeft || groupRight > viewRight) {
              container.scrollTo({ left: Math.max(0, groupLeft - positions[0]), behavior: group === 0 || reduced.matches ? "instant" : "smooth" });
            }
          }
        }
      } else if (visible) {
        playhead.classList.remove("is-visible"); visible = false;
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); playhead.classList.remove("is-visible"); };
  }, [isPlaying, engineRef]);

  const innerStyle = {
    "--group-widths": Array.from({ length: groups }, (_, index) => {
      const count = Math.min(4, steps - index * 4);
      return `minmax(0, calc((100% - ${groups - 1} * var(--seq-group-gap) - ${(steps - groups) * 4}px) * ${count / steps} + ${(count - 1) * 4}px))`;
    }).join(" "),
    "--last-count": steps % 4 || 4,
    "--grid-max-width": `calc(${steps * maxPad + (steps - groups) * 4}px + ${groups - 1} * var(--seq-group-gap))`,
    "--mobile-width": `${84 + steps * 24 + (groups - 1) * 6}px`,
    "--desktop-width": `${158 + steps * 22 + (groups - 1) * 9}px`,
  } as CSSProperties;

  return (
    <section className="seq-card card" aria-label="Sequencer">
      <div className="seq-top">
        <div className="seq-heading">
          <span className="eyebrow">
            {patternLetter ? (
              <>
                SONG <span className="eyebrow-sep">/</span> PATTERN {patternLetter}
              </>
            ) : (
              <>
                PAGE 01 <span className="eyebrow-sep">/</span> PATTERN
              </>
            )}
          </span>
          <div className="seq-title-line">
            <input
              className="title-input"
              value={page.title}
              onChange={(event) => onTitleChange(event.target.value.slice(0, 34))}
              aria-label={patternLetter ? "Song title" : "Pattern title"}
              spellCheck={false}
              style={{ width: `${Math.max(8, page.title.length + 1)}ch` }}
            />
            <span className="title-edit-mark" aria-hidden="true">
              ✎
            </span>
          </div>
        </div>

        <div className="seq-meta">
          <button type="button" className="seq-clear project-action" onClick={onClear} disabled={activeCount===0}><Eraser size={13}/> Clear pattern</button>
          <span className="meta-chip">
            {activeCount} {activeCount === 1 ? "hit" : "hits"}
          </span>
          <label className="seq-inline-steps"><input key={steps} type="number" inputMode="numeric" min={4} max={MAX_STEPS} defaultValue={steps} aria-label="Steps" onFocus={event=>event.currentTarget.select()} onBlur={event=>{const n=event.currentTarget.valueAsNumber; const next=Number.isFinite(n)?normalizeSteps(n):steps; event.currentTarget.value=String(next); if(next!==steps) onStepsChange(next);}} onKeyDown={event=>{if(event.key==="Enter")event.currentTarget.blur();}}/><span>steps</span></label>
          <label className="seq-inline-patch"><span>PATCH</span><select aria-label="Sound patch" title={kit.desc} value={page.kit} onChange={event=>onKitChange(event.target.value as KitId)}>{KIT_LIST.map(item=><option key={item.id} value={item.id}>{item.letter} · {item.name}</option>)}</select><ChevronDown size={12} aria-hidden="true"/></label>
          <span className={`seq-status ${isPlaying ? "is-playing" : ""}`}>
            <span className="status-dot" aria-hidden="true" />
            <span ref={stepLabelRef}>{isPlaying ? `STEP 01 / ${pad2(steps)}` : "READY"}</span>
          </span>
        </div>
      </div>

      <div className="seq-scroll" ref={scrollRef}>
        <div
          className={`seq-inner ${compact ? "is-wide" : ""}`}
          style={innerStyle}
          ref={innerRef}
        >
          <div className="seq-playhead" ref={playheadRef} aria-hidden="true" />
          <div className="seq-row seq-head" aria-hidden="true">
            <div className="row-label row-label-head">
              <span>VOICE</span>
            </div>
            <div className="step-groups">
              {Array.from({ length: groups }).map((_, group) => (
                <div
                  className="step-group head-group"
                  key={group}
                  data-group={group}
                >
                  {Array.from({ length: 4 }).map((_, offset) => {
                    const step = group * 4 + offset;
                    if (step >= steps) return null;
                    return (
                      <span
                        key={step}
                        data-step={step}
                        className={`step-head-num ${offset === 0 ? "is-beat" : ""}`}
                      >
                        {compact && offset > 0 ? "·" : pad2(step + 1)}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {TRACKS.map((track) => {
            const isSelected = selectedTrack === track.id;
            const isMuted = mutes[track.id];
            return (
              <div
                className={`seq-row track-row ${isSelected ? "is-selected" : ""} ${
                  isMuted ? "is-muted" : ""
                }`}
                key={track.id}
              >
                <div className="row-label">
                  <button
                    type="button"
                    className="row-main"
                    onClick={() => onSelectTrack(track.id)}
                    aria-label={`Select voice ${track.name} and preview`}
                    title={`${track.note} — ${track.hint}`}
                  >
                    <span className="row-text">
                      <span className="row-name">{track.name}</span>
                      <span className="row-name row-short" aria-hidden="true">
                        {track.id === "dust" ? "FX" : track.name.slice(0, 2)}
                      </span>
                      <span className="row-sound">{track.sound}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`mute-btn ${isMuted ? "is-on" : ""}`}
                    onClick={() => onToggleMute(track.id)}
                    aria-pressed={isMuted}
                    aria-label={`${isMuted ? "Unmute" : "Mute"} voice ${track.name}`}
                    title={isMuted ? "Unmute voice" : "Mute voice"}
                  >
                    M
                  </button>
                </div>

                <div className="step-groups">
                  {Array.from({ length: groups }).map((_, group) => (
                    <div className="step-group" key={group}>
                      {Array.from({ length: 4 }).map((_, offset) => {
                        const step = group * 4 + offset;
                        if (step >= steps) return null;
                        const active = Boolean(page.pattern[track.id][step]);
                        return (
                          <button
                            type="button"
                            key={step}
                            className={`step ${active ? "is-active" : ""}`}
                            onClick={() => onToggleStep(track.id, step)}
                            aria-pressed={active}
                            aria-label={`${track.name}, step ${step + 1}: ${
                              active ? "on" : "off"
                            }`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="seq-foot">
        <span className="seq-foot-patch">
          <b>
            {kit.letter} · {kit.name}
          </b>{" "}
          — {kit.desc}
        </span>
        <span className="seq-foot-hint">
          Click a cell to toggle a step · click a voice to preview
        </span>
      </div>
    </section>
  );
});
