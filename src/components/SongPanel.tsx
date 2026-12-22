"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Repeat2 } from "lucide-react";
import { countActive } from "@/lib/patterns";
import { pad2, type Song } from "@/lib/types";

interface SongPanelProps {
  song: Song;
  selectedLetter: string;
  playingLetter: string | null;
  activeTokenIndex: number;
  onSelectSection: (letter: string) => void;
  onArrangementChange: (arrangement: string[]) => void;
}

/**
 * Song-mode arrangement editor: lettered patterns (A, B, C …) and the
 * handwritten-style playback order ("A A A A B C A").
 */
export function SongPanel({
  song,
  selectedLetter,
  playingLetter,
  activeTokenIndex,
  onSelectSection,
  onArrangementChange,
}: SongPanelProps) {
  const [draft, setDraft] = useState(() => song.arrangement.join(" "));
  const [invalid, setInvalid] = useState<string[]>([]);
  const songIdRef = useRef(song.id);

  useEffect(() => {
    if (songIdRef.current !== song.id) {
      songIdRef.current = song.id;
      setDraft(song.arrangement.join(" "));
      setInvalid([]);
    }
  }, [song.id, song.arrangement]);

  const available = new Set(song.sections.map((section) => section.letter));

  const handleArrangementInput = (raw: string) => {
    const letters = raw.toUpperCase().match(/[A-Z]/g) ?? [];
    const unknown = Array.from(new Set(letters.filter((letter) => !available.has(letter))));
    const valid = letters.filter((letter) => available.has(letter));
    setDraft(raw.toUpperCase().replace(/[^A-Z\s,.\-|]/g, ""));
    setInvalid(unknown);
    if (valid.length > 0) onArrangementChange(valid);
  };

  const activeLetter = song.arrangement[activeTokenIndex] ?? null;

  return (
    <section className="song-panel card" aria-label="Song structure">
      <div className="song-panel-head">
        <div className="song-panel-title">
          <span className="eyebrow">
            <Repeat2 size={12} aria-hidden="true" /> SONG MODE
          </span>
          <h2>Song from patterns</h2>
        </div>
        <div className="song-panel-stats">
          <span className="meta-chip">{song.sections.length} patterns</span>
          <span className="meta-chip">
            {song.arrangement.length} × {song.steps} steps
          </span>
        </div>
      </div>

      <div className="song-panel-body">
        <label className="song-arrangement-field">
          <span className="song-field-label">PATTERN ORDER</span>
          <input
            className={`song-arrangement-input ${invalid.length > 0 ? "is-invalid" : ""}`}
            value={draft}
            onChange={(event) => handleArrangementInput(event.target.value)}
            placeholder="A A A A B C A"
            spellCheck={false}
            autoComplete="off"
            aria-label="Pattern order as letters"
          />
          <span className="song-field-hint">
            {invalid.length > 0 ? (
              <>
                <AlertCircle size={12} aria-hidden="true" /> Missing patterns:{" "}
                {invalid.join(", ")} — pick from {Array.from(available).join(", ")}
              </>
            ) : (
              "Letters follow the sheet top-to-bottom: A, B, C… Spaces and commas are optional."
            )}
          </span>
        </label>

        <div className="song-sections" role="group" aria-label="Song patterns">
          {song.sections.map((section, index) => {
            const isSelected = section.letter === selectedLetter;
            const isPlaying = section.letter === playingLetter;
            const active = countActive(section.pattern, section.steps);
            return (
              <button
                key={section.letter}
                type="button"
                className={`song-section-btn ${isSelected ? "is-selected" : ""} ${
                  isPlaying ? "is-playing" : ""
                }`}
                onClick={() => onSelectSection(section.letter)}
                aria-pressed={isSelected}
                title={`Pattern ${section.letter}: ${active} ${active === 1 ? "hit" : "hits"}`}
              >
                <b>{section.letter}</b>
                <span>
                  {pad2(index + 1)} · {active} {active === 1 ? "hit" : "hits"}
                </span>
                {isPlaying ? <i className="song-section-live" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="song-timeline" aria-label="Playback sequence">
        {song.arrangement.map((letter, index) => (
          <span
            key={`${letter}-${index}`}
            className={`song-token ${
              index === activeTokenIndex ? "is-current" : ""
            } ${letter === activeLetter && index === activeTokenIndex ? "is-sounding" : ""}`}
          >
            {letter}
          </span>
        ))}
      </div>
    </section>
  );
}
