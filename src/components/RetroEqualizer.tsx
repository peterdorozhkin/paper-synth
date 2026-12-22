"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { DrumEngine } from "@/lib/audio";

const BAND_EDGES = [0, 1, 2, 3, 4, 5, 7, 9, 12, 16, 20, 25, 31, 38, 47, 58, 71, 86, 103, 123, 145, 170, 196, 225, 256];

/** A petrol-cyan VFD-style spectrum display, driven by live audio. */
export function RetroEqualizer({ engineRef, active }: { engineRef: RefObject<DrumEngine | null>; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const bins = new Uint8Array(256);
    const levels = new Float32Array(24), peaks = new Float32Array(24);
    let frame = 0, last = 0, visible = false, dpr = 1, bands = 24;

    const draw = (now: number) => {
      if (active && last && now - last < 30) { frame = requestAnimationFrame(draw); return; }
      const dt = last ? Math.min(.09, (now - last) / 1000) : .033;
      last = now;
      const playing = active && !motion.matches;
      if (playing) engineRef.current?.readSpectrum(bins);
      else { levels.fill(0); peaks.fill(0); bins.fill(0); }
      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const baseline = h * .79;
      const available = baseline - 3 * dpr;
      const xPitch = w / bands, barWidth = Math.max(2 * dpr, xPitch * .37);
      // The soft horizontal graticule and mirrored tail evoke an old VFD display.
      ctx.fillStyle = "#254044";
      for (let i = 0; i <= 4; i++) ctx.fillRect(0, Math.round(available * i / 4), w, dpr * .55);
      ctx.fillStyle = "#477476";
      ctx.globalAlpha = .6;
      ctx.fillRect(0, Math.round(baseline), w, Math.max(1, dpr * .8));
      ctx.globalAlpha = 1;
      for (let band = 0; band < bands; band++) {
        const stride = 24 / bands;
        const lo = BAND_EDGES[band * stride], hi = BAND_EDGES[(band + 1) * stride];
        let energy = 0, strongest = 0;
        for (let i = lo; i < hi; i++) { energy += bins[i]; strongest = Math.max(strongest, bins[i]); }
        const power = playing ? ((.65 * strongest + .35 * energy / (hi - lo)) / 255) ** 1.15 : 0;
        levels[band] += (Math.min(1, power * 1.24) - levels[band]) * (1 - Math.exp(-dt * (power > levels[band] ? 32 : 7)));
        peaks[band] = Math.max(levels[band], peaks[band] - dt * .55);
        const height = levels[band] * available;
        const x = Math.round(band * xPitch + (xPitch - barWidth) / 2);
        if (height < dpr) continue;
        ctx.fillStyle = "#54bec0";
        ctx.fillRect(x, Math.round(baseline - height), barWidth, height);
        ctx.fillStyle = "#b0e8df";
        ctx.fillRect(x - dpr * .4, Math.round(baseline - peaks[band] * available), barWidth + dpr * .8, Math.max(1, dpr * 1.5));
        ctx.fillStyle = "#409a9c";
        ctx.globalAlpha = .34;
        ctx.fillRect(x, baseline + dpr * 1.5, barWidth, Math.min(height * .20, h - baseline - 2 * dpr));
        ctx.globalAlpha = 1;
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
      <div className="retro-eq-head"><span><i className={active ? "active" : ""} /> SPECTRUM</span><span className="retro-eq-model">NT-90 · VFD</span></div>
      <canvas ref={canvasRef} aria-hidden="true" />
      <div className="retro-eq-scale" aria-hidden="true"><span>LOW</span><span>MID</span><span>HIGH</span></div>
    </div>
  );
}
