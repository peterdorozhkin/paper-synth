"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { DrumEngine } from "@/lib/audio";

const BAND_EDGES = [0, 1, 2, 3, 4, 5, 7, 9, 12, 16, 20, 25, 31, 38, 47, 58, 71, 86, 103, 123, 145, 170, 196, 225, 256];

/** A dashboard-green VFD-style spectrum display, driven by live audio. */
export function RetroEqualizer({ engineRef, active }: { engineRef: RefObject<DrumEngine | null>; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const bins = new Uint8Array(256);
    const levels = new Float32Array(24), peaks = new Float32Array(24), hold = new Float32Array(24);
    let frame = 0, last = 0, visible = false, dpr = 1, bands = 24;

    const draw = (now: number) => {
      if (active && last && now - last < 30) { frame = requestAnimationFrame(draw); return; }
      const dt = last ? Math.min(.09, (now - last) / 1000) : .033;
      last = now;
      const playing = active && !motion.matches;
      if (playing) engineRef.current?.readSpectrum(bins);
      else { levels.fill(0); peaks.fill(0); hold.fill(0); bins.fill(0); }
      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const baseline = h - 2 * dpr;
      const available = baseline - 3 * dpr;
      const xPitch = w / bands, barWidth = Math.max(1.7 * dpr, xPitch * .28);
      // Restrained horizontal markings instead of a boxed grid.
      ctx.fillStyle = "#293d2d";
      ctx.globalAlpha = .32;
      for (let i = 1; i < 4; i++) ctx.fillRect(0, Math.round(available * i / 4), w, dpr * .55);
      ctx.fillStyle = "#49684c";
      ctx.globalAlpha = .65;
      ctx.fillRect(0, Math.round(baseline), w, Math.max(1, dpr * .8));
      ctx.globalAlpha = 1;
      const phosphor = ctx.createLinearGradient(0, baseline, 0, 0);
      phosphor.addColorStop(0, "#3c6b2b");
      phosphor.addColorStop(.55, "#76b94a");
      phosphor.addColorStop(1, "#b4e89a");
      for (let band = 0; band < bands; band++) {
        const stride = 24 / bands;
        const lo = BAND_EDGES[band * stride], hi = BAND_EDGES[(band + 1) * stride];
        let energy = 0, strongest = 0;
        for (let i = lo; i < hi; i++) { energy += bins[i]; strongest = Math.max(strongest, bins[i]); }
        const power = playing ? ((.65 * strongest + .35 * energy / (hi - lo)) / 255) ** 1.03 : 0;
        // A little high-frequency compensation makes percussive transients legible.
        const target = Math.min(1, power * (1.02 + .28 * band / bands));
        levels[band] += (target - levels[band]) * (1 - Math.exp(-dt * (target > levels[band] ? 30 : 6)));
        if (levels[band] >= peaks[band]) { peaks[band] = levels[band]; hold[band] = .13; }
        else if (hold[band] > 0) hold[band] -= dt;
        else peaks[band] = Math.max(levels[band], peaks[band] - dt * .63);
        const height = levels[band] * available;
        const x = Math.round(band * xPitch + (xPitch - barWidth) / 2);
        if (height >= dpr) {
          ctx.fillStyle = phosphor;
          ctx.fillRect(x, Math.round(baseline - height), barWidth, height);
        }
        if (playing && peaks[band] * available > dpr * 2) {
          ctx.fillStyle = "#d0f1b6";
          ctx.fillRect(x - dpr * .45, Math.round(baseline - peaks[band] * available), barWidth + dpr * .9, Math.max(1, dpr * 1.35));
        }
      }
      ctx.globalAlpha = 1;
      if (playing && visible) frame = requestAnimationFrame(draw);
    };
    const refresh = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (!visible || !canvas.clientWidth || !canvas.clientHeight) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      bands = canvas.clientWidth < 150 ? 12 : 24;
      draw(performance.now());
    };
    const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; refresh(); });
    const resize = new ResizeObserver(refresh);
    intersection.observe(canvas); resize.observe(canvas);
    motion.addEventListener("change", refresh);
    return () => { cancelAnimationFrame(frame); intersection.disconnect(); resize.disconnect(); motion.removeEventListener("change", refresh); };
  }, [active, engineRef]);

  return (
    <div className="signal retro-equalizer" aria-label="Retro spectrum analyzer" role="img">
      <div className="retro-eq-head"><span><i className={active ? "active" : ""} /> SPECTRUM</span><span className="retro-eq-model">NT-90</span></div>
      <canvas ref={canvasRef} aria-hidden="true" />
      <div className="retro-eq-scale" aria-hidden="true"><span>LOW</span><span>MID</span><span>HIGH</span></div>
    </div>
  );
}
