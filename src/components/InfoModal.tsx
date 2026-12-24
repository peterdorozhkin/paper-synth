"use client";

import { GESTURE_ENABLED } from "@/lib/features";
import { useEffect } from "react";
import { ArrowUpRight, Download, Printer, X } from "lucide-react";
import { withBasePath } from "@/lib/site";
import { Logo } from "./Logo";
import { KIT_LIST } from "@/lib/types";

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
            <Logo />
            <em>/ guide</em>
          </div>
          <button
            type="button"
            className="round-close"
            onClick={onClose}
            aria-label="Close guide"
            autoFocus
          >
            <X size={18} />
          </button>
        </div>

        <h2 id="info-title" className="info-title">
          How it works
        </h2>
        <p className="info-lead">
          One squared notebook page is both the beat drawing and the settings. No MIDI, no
          plugins — just paper, a camera and your browser.
        </p>

        <ol className="info-steps">
          <li>
            <span className="info-num">01</span>
            <div>
              <h3>Draw a beat</h3>
              <p>
                Draw up to 8 rows. Rows are voices from KICK to TOM FX,
                columns are steps. Fill the active cells. Above the grid write the config:{" "}
                <code>BPM 092</code>, <code>SWING 56</code>, <code>PATCH A</code>. Steps are detected
                automatically; write <code>STEPS 16</code> only to override the count.
              </p>
            </div>
          </li>
          <li>
            <span className="info-num">02</span>
            <div>
              <h3>Scan the page</h3>
              <p>
                Point your camera or upload a photo. The app finds the grid, counts the filled
                cells and reads the handwritten config. Corner handles and fields can be fixed
                by hand. Stack several grids on one sheet, number them from the top and write
                <code>SONG: 11211</code> to build a song.
              </p>
            </div>
          </li>
          <li>
            <span className="info-num">03</span>
            <div>
              <h3>Listen and tweak</h3>
              <p>
                Press <kbd>space</kbd> or PLAY. Add and arrange patterns in Mix, click a cell to
                toggle a step, click a voice name to preview it. In the Sound panel, drag the
                analogue knobs to shape level, tune, decay, pan, drive and space; double-click
                any knob to reset it. Use New song and New pattern in Mix to start without paper, and
                drag clips independently along the two tracks. Empty slots are silent.
              </p>
            </div>
          </li>
          {GESTURE_ENABLED && <li>
            <span className="info-num">04</span>
            <div>
              <h3>Play with gestures</h3>
              <p>Open Gesture mode and allow the camera. The grid and knobs appear over your mirrored
                camera feed. Point at a step, bend your index finger to toggle it, then straighten to tap again. Pinch and move over a knob
                to adjust it. Camera frames stay on your device.</p>
            </div>
          </li>}
        </ol>

        <div className="info-patches">
          {KIT_LIST.map(kit => <div key={kit.id}><b>{kit.letter} · {kit.name}</b><span>{kit.desc}</span></div>)}
        </div>

        <div className="info-actions">
          <a className="info-btn info-btn--dark" href={withBasePath("/template/")} target="_blank" rel="noreferrer">
            <Printer size={16} />
            Printable template
            <ArrowUpRight size={15} />
          </a>
          <a className="info-btn" href={withBasePath("/demo-page.png")} download>
            <Download size={15} />
            Download demo page
          </a>
          <a className="info-btn" href={withBasePath("/demo-song.png")} download>
            <Download size={15} />
            Download demo song
          </a>
        </div>

        <p className="info-foot">
          The page and settings are stored in this browser (localStorage). Sound is synthesised
          on your device and photos never leave it.
        </p>
      </div>
    </div>
  );
}
