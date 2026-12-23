"use client";

import { useState, type CSSProperties } from "react";
import { Printer } from "lucide-react";
import { TRACKS, MAX_STEPS, normalizeSteps, pad2, type TrackId } from "@/lib/types";
import { Logo } from "./Logo";

type Layout = "live" | "song";

// A legible adaptation of the notebook reference: two numbered eight-step
// patterns, title FIRST SONG, BPM 116 and the handwritten order 11211.
const exampleHits: Partial<Record<TrackId, number[]>>[] = [
  { kick: [0, 3] },
  { kick: [0, 4], snare: [0, 2], hat: [5, 7] },
];

function Field({ label, value, className = "" }: { label: string; value?: string; className?: string }) {
  return <div className={`print-field ${className}`}><b>{label}:</b><span>{value || "\u00a0"}</span></div>;
}

function PatternGrid({ steps, index, mode, example }: { steps: number; index: number; mode: Layout; example: boolean }) {
  const numbers = Array.from({ length: steps }, (_, i) => i);
  return (
    <section className="print-pattern" aria-label={`Pattern ${index + 1}`}>
      {mode === "song" && <div className="print-pattern-number">PATTERN <b>{index + 1}</b></div>}
      <div className="print-grid-layout">
        <span className="print-grid-corner">VOICE</span>
        <div className="print-col-numbers" aria-hidden="true">
          {numbers.map(i => <span key={i}>{steps <= 32 || i % 4 === 0 ? pad2(i + 1) : "·"}</span>)}
        </div>
        <div className="print-row-names">
          {TRACKS.map(track => <span key={track.id}>{track.name}</span>)}
        </div>
        {/* The border contains only actual cells; row and column labels are outside. */}
        <div className="print-grid" role="img" aria-label={`${steps} steps by eight voices`}>
          {TRACKS.flatMap((track, row) => numbers.map(i => {
            const filled = example && Boolean(exampleHits[index]?.[track.id]?.includes(i));
            return <div key={`${track.id}-${i}`} className={`print-cell${row ? " row-line" : ""}${i ? " col-line" : ""}${i && i % 4 === 0 ? " beat-line" : ""}${filled ? " filled" : ""}`} />;
          }))}
        </div>
      </div>
    </section>
  );
}

export function TemplateSheet() {
  const [steps, setSteps] = useState(8);
  const [draft, setDraft] = useState<string | null>(null);
  const [layout, setLayout] = useState<Layout>("song");
  const [patternCount, setPatternCount] = useState(2);
  const [example, setExample] = useState(false);
  const wide = steps > 32;
  const song = layout === "song";
  const sideOrder = song && steps <= 16;
  const gridWidth = Math.min(sideOrder ? 112 : wide ? 250 : 165, steps * (song ? 10 : 12));
  const cellWidth = gridWidth / steps;
  const cellHeight = Math.min(song ? 7.5 : 12, cellWidth, gridWidth / 7.6);
  const style = { "--cols": steps, "--cell-width": `${cellWidth}mm`, "--cell-height": `${cellHeight}mm`, "--cell-area": `${gridWidth}mm` } as CSSProperties;
  const changeSteps = (value: number) => { setSteps(normalizeSteps(value)); setDraft(null); setExample(false); };
  const orderField = <Field label="SONG" value={example ? "11211" : undefined} className="print-song-order" />;

  return (
    <div className="template-wrap">
      <div className="template-controls no-print" data-layout={layout}>
        <div className="template-controls-group template-layout-control"><span className="eyebrow">LAYOUT</span>
          <div className="template-tabs" role="group" aria-label="Layout">
            <button type="button" className={layout === "live" ? "is-active" : ""} aria-pressed={layout === "live"} onClick={() => { setLayout("live"); setExample(false); }}>Pattern</button>
            <button type="button" className={song ? "is-active" : ""} aria-pressed={song} onClick={() => { setLayout("song"); setExample(false); }}>Song</button>
          </div>
        </div>
        <div className="template-controls-group template-steps-control"><span className="eyebrow">STEPS</span>
          <div className="template-step-fields">
            <div className="template-tabs template-step-options" role="group" aria-label="Step count">
              {[8, 16, 32, 64].map(value => <button key={value} type="button" aria-pressed={steps === value} className={steps === value ? "is-active" : ""} onClick={() => changeSteps(value)}>{value}</button>)}
            </div>
            <input className="template-step-input" type="number" min="4" max={MAX_STEPS} step="1" inputMode="numeric" aria-label="Custom step count" value={draft ?? steps}
              onChange={event => { setDraft(event.currentTarget.value); if (event.currentTarget.validity.valid && event.currentTarget.value) { setSteps(event.currentTarget.valueAsNumber); setExample(false); } }}
              onBlur={event => changeSteps(event.currentTarget.value ? event.currentTarget.valueAsNumber : steps)} />
          </div>
        </div>
        {song && <div className="template-controls-group template-patterns-control"><span className="eyebrow">PATTERNS</span><div className="template-tabs" role="group" aria-label="Pattern count">
          {[2, 3].map(value => <button key={value} type="button" className={patternCount === value ? "is-active" : ""} aria-pressed={patternCount === value} onClick={() => { setPatternCount(value); setExample(false); }}>{value}</button>)}
        </div></div>}
        <div className="template-controls-group template-preview-control"><span className="eyebrow">PREVIEW</span>
          <div className="template-tabs" role="group" aria-label="Template preview">
            <button type="button" className={!example ? "is-active" : ""} aria-pressed={!example} onClick={() => setExample(false)}>Blank</button>
            <button type="button" className={example ? "is-active" : ""} aria-pressed={example} onClick={() => { setLayout("song"); setSteps(8); setDraft(null); setPatternCount(2); setExample(true); }}>Example</button>
          </div>
        </div>
        <div className="template-controls-group template-print-control"><span className="eyebrow">A4 · {wide ? "LANDSCAPE" : "PORTRAIT"}</span><button type="button" className="print-btn" onClick={() => window.print()}><Printer size={16} /> Print / PDF</button></div>
      </div>
      <p className="template-hint no-print">{song ? "Number the patterns from top to bottom. Write SONG: followed by the order, e.g. 11211. " : "Fill the active cells in the pattern. "}Write <b>TITLE</b> and <b>BPM</b> clearly; <b>SWING</b>, <b>PATCH</b> and <b>STEPS</b> are optional. The scanner can count the grid columns automatically. {steps < 8 && "Short grids may benefit from manually adjusting the scanner's corners. "} {wide && "Landscape keeps the narrow cells as large as possible."}</p>
      <div className="sheet-preview">
        <article className="sheet print-sheet" data-layout={layout} data-wide={wide} data-steps={steps} style={style} aria-label="Printable page template">
          <header className="sheet-topline"><div className="sheet-brand"><b><Logo /></b><span>paper synth</span></div><span className="sheet-serial">{song ? "ARRANGEMENT" : "PATTERN"} SHEET · A4</span></header>
          <section className="print-config" aria-label="Config">
            <Field label="TITLE" value={example ? "FIRST SONG" : undefined} className="print-title-field" />
            <Field label="BPM" value={example ? "116" : undefined} className="print-bpm-field" />
            <div className="print-config-row print-optional-row">
              <Field label="SWING" /><Field label="PATCH" /><Field label="STEPS" />
            </div>
          </section>
          {song && !sideOrder && orderField}
          {Array.from({ length: song ? patternCount : 1 }, (_, index) => (
            <div className={`print-pattern-row${sideOrder && index === 0 ? " with-order" : ""}`} key={index}>
              <PatternGrid steps={steps} index={index} mode={layout} example={example} />
              {sideOrder && index === 0 && orderField}
            </div>
          ))}
          <div className="sheet-legend print-legend"><span><b>8 voices</b> · {steps} steps</span><span>Fill active cells with a dark pen.</span>{song && <span>Patterns read from top to bottom.</span>}</div>
          {!song && <section className="sheet-notes" aria-label="Notes"><span className="sheet-notes-title">NOTES</span><div className="sheet-notes-lines" /></section>}
          <footer className="sheet-footer print-footer"><span>A — DUST · warm sub, grain</span><span>B — GLASS · metal, air</span><span>C — RAIN · soft, long tail</span></footer>
        </article>
      </div>
    </div>
  );
}
