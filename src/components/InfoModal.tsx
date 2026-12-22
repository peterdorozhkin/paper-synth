"use client";

import { useEffect } from "react";
import { ArrowUpRight, Download, Printer, X } from "lucide-react";
import { Logo } from "./Logo";

interface InfoModalProps {
  onClose: () => void;
}

export function InfoModal({ onClose }: InfoModalProps) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="info-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="info-title"
      >
        <div className="info-head">
          <div className="info-brand">
            <Logo size={22} />
            <span>paper synth</span>
            <em>/ инструкция</em>
          </div>
          <button
            type="button"
            className="round-close"
            onClick={onClose}
            aria-label="Закрыть инструкцию"
            autoFocus
          >
            <X size={18} />
          </button>
        </div>

        <h2 id="info-title" className="info-title">
          Как это работает
        </h2>
        <p className="info-lead">
          Одна страница в клеточку — это и рисунок бита, и конфиг. Никаких MIDI и плагинов:
          только бумага, камера и браузер.
        </p>

        <ol className="info-steps">
          <li>
            <span className="info-num">01</span>
            <div>
              <h3>Нарисуйте бит</h3>
              <p>
                Сетка 8 × 16 клеток (можно 32, 48 или 64): строки — голоса от KICK до DUST,
                столбцы — шаги. Закрасьте активные клетки. Над сеткой подпишите конфиг:{" "}
                <code>BPM 092</code>, <code>SWING 56</code>, <code>STEPS 16</code>,{" "}
                <code>PATCH A</code>.
              </p>
            </div>
          </li>
          <li>
            <span className="info-num">02</span>
            <div>
              <h3>Сканируйте страницу</h3>
              <p>
                Наведите камеру или загрузите фото. Приложение найдёт сетку, посчитает
                закрашенные клетки и попробует прочитать рукописный конфиг. Углы разметки и
                поля можно поправить вручную.
              </p>
            </div>
          </li>
          <li>
            <span className="info-num">03</span>
            <div>
              <h3>Слушайте и правьте</h3>
              <p>
                Нажмите <kbd>space</kbd> или PLAY. Клик по клетке включает шаг, клик по
                названию голоса — прослушивает его. В панели «Звук» настраиваются уровень,
                тюн, декей, панорама, drive и space.
              </p>
            </div>
          </li>
        </ol>

        <div className="info-patches">
          <div>
            <b>A · DUST</b>
            <span>тёплый саб, зерно, 2-step</span>
          </div>
          <div>
            <b>B · GLASS</b>
            <span>колкий металл, воздух, ломаный ритм</span>
          </div>
          <div>
            <b>C · RAIN</b>
            <span>мягкая атака, длинный тёмный хвост</span>
          </div>
        </div>

        <div className="info-actions">
          <a className="info-btn info-btn--dark" href="/template" target="_blank" rel="noreferrer">
            <Printer size={16} />
            Шаблон для печати
            <ArrowUpRight size={15} />
          </a>
          <a className="info-btn" href="/demo-page.png" download>
            <Download size={15} />
            Скачать демо-страницу
          </a>
        </div>

        <p className="info-foot">
          Страница и настройки сохраняются в этом браузере (localStorage). Звук
          синтезируется на устройстве, фото никуда не отправляется.
        </p>
      </div>
    </div>
  );
}
