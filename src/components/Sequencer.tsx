"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import {
  KITS,
  TRACKS,
  pad2,
  type MuteMap,
  type Page,
  type TrackId,
} from "@/lib/types";

interface SequencerProps {
  page: Page;
  currentStep: number;
  isPlaying: boolean;
  selectedTrack: TrackId;
  mutes: MuteMap;
  onToggleStep: (track: TrackId, step: number) => void;
  onSelectTrack: (track: TrackId) => void;
  onToggleMute: (track: TrackId) => void;
  onTitleChange: (title: string) => void;
  /** Letter of the pattern being edited when the studio is in song mode. */
  patternLetter?: string | null;
}

export function Sequencer({
  page,
  currentStep,
  isPlaying,
  selectedTrack,
  mutes,
  onToggleStep,
  onSelectTrack,
  onToggleMute,
  onTitleChange,
  patternLetter = null,
}: SequencerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const steps = page.steps;
  const groups = Math.max(1, Math.ceil(steps / 4));
  const compact = steps > 16;
  const activeCount = TRACKS.reduce(
    (sum, track) => sum + page.pattern[track.id].slice(0, steps).filter(Boolean).length,
    0,
  );
  const kit = KITS[page.kit];

  // Keep the playhead group visible when the grid scrolls horizontally.
  useEffect(() => {
    if (currentStep < 0) return;
    const container = scrollRef.current;
    if (!container) return;
    if (container.scrollWidth <= container.clientWidth + 4) return;
    const group = Math.floor(currentStep / 4);
    const head = container.querySelector<HTMLElement>(`[data-group="${group}"]`);
    if (!head) return;
    const labelWidth = 128;
    const left = head.offsetLeft;
    const right = left + head.offsetWidth;
    const viewLeft = container.scrollLeft + labelWidth;
    const viewRight = container.scrollLeft + container.clientWidth;
    if (left < viewLeft || right > viewRight) {
      container.scrollTo({
        left: Math.max(0, left - labelWidth - 18),
        behavior: "smooth",
      });
    }
  }, [currentStep, steps]);

  const innerStyle = {
    "--groups": groups,
    minWidth: compact ? `${128 + groups * 100 + (groups - 1) * 9 + 40}px` : undefined,
  } as CSSProperties;

  return (
    <section className="seq-card card" aria-label="Sequencer">
      <div className="seq-top">
        <div className="seq-heading">
          <span className="eyebrow">
            {patternLetter ? (
              <>
                SONG MODE <span className="eyebrow-sep">/</span> PATTERN {patternLetter}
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
          <span className="meta-chip">
            {activeCount} {activeCount === 1 ? "hit" : "hits"}
          </span>
          <span className="meta-chip">
            {kit.letter} · {kit.name}
          </span>
          <span className={`seq-status ${isPlaying ? "is-playing" : ""}`}>
            <span className="status-dot" aria-hidden="true" />
            {isPlaying ? `STEP ${pad2(currentStep + 1)} / ${pad2(steps)}` : "READY"}
          </span>
        </div>
      </div>

      <div className="seq-scroll" ref={scrollRef}>
        <div
          className={`seq-inner ${compact ? "is-wide" : ""}`}
          style={innerStyle}
        >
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
                    if (step >= steps) return <span key={step} />;
                    const isPlayingStep = currentStep === step;
                    return (
                      <span
                        key={step}
                        className={`step-head-num ${isPlayingStep ? "is-playing" : ""} ${
                          offset === 0 ? "is-beat" : ""
                        }`}
                      >
                        {compact && offset > 0 ? "·" : pad2(step + 1)}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {TRACKS.map((track, trackIndex) => {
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
                    <span className="row-num">{pad2(trackIndex + 1)}</span>
                    <span className="row-text">
                      <span className="row-name">{track.name}</span>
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
                        if (step >= steps) return <span key={step} />;
                        const active = Boolean(page.pattern[track.id][step]);
                        const isPlayingStep = currentStep === step;
                        return (
                          <button
                            type="button"
                            key={step}
                            className={`step ${active ? "is-active" : ""} ${
                              isPlayingStep ? "is-playing" : ""
                            }`}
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
}
