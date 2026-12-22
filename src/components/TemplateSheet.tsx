"use client";

import { Fragment, useState, type CSSProperties } from "react";
import { Printer } from "lucide-react";
import { TRACKS, pad2 } from "@/lib/types";
import { Logo } from "./Logo";

type TemplateSteps = 8 | 16 | 32;

export function TemplateSheet() {
  const [steps, setSteps] = useState<TemplateSteps>(16);
  const numbers = Array.from({ length: steps }, (_, index) => index);

  const style = {
    "--cols": steps,
    "--grid-cols": `17mm repeat(${steps}, minmax(0, 1fr))`,
  } as CSSProperties;
  const configFields = [
    { label: "BPM", hint: "50–180" },
    { label: "SWING", hint: "50–75" },
    { label: "STEPS", hint: String(steps) },
    { label: "PATCH", hint: "A · B · C" },
  ];

  return (
    <div className="template-wrap">
      <div className="template-toolbar no-print">
        <div className="template-tabs" role="group" aria-label="Step count">
          {([8, 16, 32] as TemplateSteps[]).map((option) => (
            <button
              key={option}
              type="button"
              className={steps === option ? "is-active" : ""}
              onClick={() => setSteps(option)}
              aria-pressed={steps === option}
            >
              {option} steps
            </button>
          ))}
        </div>
        <button type="button" className="print-btn" onClick={() => window.print()}>
          <Printer size={16} />
          Print / PDF
        </button>
      </div>

      <p className="template-hint no-print">
        Print the sheet or redraw the layout in your own squared notebook. Write the config
        large: <b>BPM</b>, <b>SWING</b>, <b>PATCH</b>. <b>STEPS</b> is optional; the grid width is detected automatically. Patches:{" "}
        <b>A — DUST</b>, <b>B — GLASS</b>, <b>C — RAIN</b>.
      </p>

      <article className="sheet" data-steps={steps} style={style} aria-label="Page template">
        <header className="sheet-topline">
          <div className="sheet-brand">
            <Logo size={19} />
            <b>paper synth.</b>
            <span>paper drum machine</span>
          </div>
          <span className="sheet-serial">SHEET 01 · {steps} STEPS</span>
        </header>

        <section className="sheet-config" aria-label="Config">
          {configFields.map((field) => (
            <div className="sheet-field" key={field.label}>
              <span className="sheet-field-label">{field.label}</span>
              <span className="sheet-field-line" />
              <span className="sheet-field-hint">{field.hint}</span>
            </div>
          ))}
        </section>

        <div className="sheet-grid">
          <div className="sheet-corner">VOICE</div>
          {numbers.map((index) => (
            <div
              key={`num-${index}`}
              className={`sheet-num ${index % 4 === 0 ? "beat-start" : ""}`}
            >
              {pad2(index + 1)}
            </div>
          ))}

          {TRACKS.map((track) => (
            <Fragment key={track.id}>
              <div className="sheet-track">
                <b>{track.name}</b>
                <span>{track.note}</span>
              </div>
              {numbers.map((index) => (
                <div
                  key={`${track.id}-${index}`}
                  className={`sheet-cell ${index % 4 === 0 ? "beat-start" : ""}`}
                />
              ))}
            </Fragment>
          ))}
        </div>

        <div className="sheet-legend">
          <span>
            <b>8 voices</b> — rows
          </span>
          <span>
            <b>{steps} steps</b> — columns, 4 cells per beat
          </span>
          <span>
            <b>Fill</b> the active cells
          </span>
        </div>

        <section className="sheet-notes" aria-label="Notes">
          <span className="sheet-notes-title">NOTES</span>
          <div className="sheet-notes-lines" />
        </section>

        <footer className="sheet-footer">
          <span>A — DUST · warm sub, grain</span>
          <span>B — GLASS · metal, air</span>
          <span>C — RAIN · soft, long tail</span>
        </footer>
      </article>
    </div>
  );
}
