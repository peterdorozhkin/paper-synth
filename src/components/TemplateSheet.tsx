"use client";

import { Fragment, useState, type CSSProperties } from "react";
import { Printer } from "lucide-react";
import { TRACKS, pad2 } from "@/lib/types";
import { Logo } from "./Logo";

type TemplateSteps = 16 | 32;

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
        <div className="template-tabs" role="group" aria-label="Количество шагов">
          {([16, 32] as TemplateSteps[]).map((option) => (
            <button
              key={option}
              type="button"
              className={steps === option ? "is-active" : ""}
              onClick={() => setSteps(option)}
              aria-pressed={steps === option}
            >
              {option} шагов
            </button>
          ))}
        </div>
        <button type="button" className="print-btn" onClick={() => window.print()}>
          <Printer size={16} />
          Печать / PDF
        </button>
      </div>

      <p className="template-hint no-print">
        Распечатайте лист или перерисуйте раскладку в свою тетрадь. Заполняйте конфиг
        крупно: <b>BPM</b>, <b>SWING</b>, <b>STEPS</b>, <b>PATCH</b>. Патчи:{" "}
        <b>A — DUST</b>, <b>B — GLASS</b>, <b>C — RAIN</b>.
      </p>

      <article className="sheet" data-steps={steps} style={style} aria-label="Шаблон страницы">
        <header className="sheet-topline">
          <div className="sheet-brand">
            <Logo size={19} />
            <b>paper synth</b>
            <span>paper drum machine</span>
          </div>
          <span className="sheet-serial">SHEET 01 · {steps} STEPS</span>
        </header>

        <section className="sheet-config" aria-label="Конфиг">
          {configFields.map((field) => (
            <div className="sheet-field" key={field.label}>
              <span className="sheet-field-label">{field.label}</span>
              <span className="sheet-field-line" />
              <span className="sheet-field-hint">{field.hint}</span>
            </div>
          ))}
        </section>

        <div className="sheet-grid">
          <div className="sheet-corner">ГОЛОС</div>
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
                <span>{track.ru}</span>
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
            <b>8 голосов</b> — строки
          </span>
          <span>
            <b>{steps} шагов</b> — столбцы, по 4 клетки в доле
          </span>
          <span>
            <b>Закрасьте</b> активные клетки
          </span>
        </div>

        <section className="sheet-notes" aria-label="Заметки">
          <span className="sheet-notes-title">ЗАМЕТКИ</span>
          <div className="sheet-notes-lines" />
        </section>

        <footer className="sheet-footer">
          <span>A — DUST · тёплый саб, зерно</span>
          <span>B — GLASS · металл, воздух</span>
          <span>C — RAIN · мягко, длинный хвост</span>
        </footer>
      </article>
    </div>
  );
}
