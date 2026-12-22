"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { DrumEngine } from "@/lib/audio";

const BAND_EDGES = [0, 1, 2, 3, 4, 5, 7, 9, 12, 16, 20, 25, 31, 38, 47, 58, 71, 86, 103, 123, 145, 170, 196, 225, 256];

type Point = [number, number];

// A wireframe frequency analyzer in perspective: prior real spectrum samples
// recede into depth, like a phosphor trace on a vintage instrument display.
function drawSpectrumSpace(ctx: CanvasRenderingContext2D, width: number, height: number,
  levels: Float32Array, peaks: Float32Array, history: Float32Array[], bands: number, playing: boolean) {
  const scale = Math.min(width / 300, height / 100);
  if (scale <= 0) return;
  ctx.save();
  ctx.translate((width - 300 * scale) / 2, (height - 100 * scale) / 2);
  ctx.scale(scale, scale);
  const project = (u: number, amplitude: number, depth: number): Point => {
    const perspective = 1 - .34 * depth;
    return [150 + (u - .5) * 260 * perspective + 6 * depth,
      89 - 45 * depth - amplitude * 61 * perspective];
  };
  const line = (from: Point, to: Point, color: string, thickness = .6) => {
    ctx.beginPath(); ctx.moveTo(...from); ctx.lineTo(...to);
    ctx.strokeStyle = color; ctx.lineWidth = thickness; ctx.stroke();
  };
  for (let i = 0; i <= 6; i++) line(project(i / 6, 0, 0), project(i / 6, 0, 1), "#536c3e42", .5);
  for (let i = 0; i <= 6; i++) line(project(0, 0, i / 6), project(1, 0, i / 6), "#536c3e38", .5);

  const contour = (samples: Float32Array, depth: number, opacity: number, width: number, color = "#9ace65") => {
    ctx.beginPath();
    for (let band = 0; band < bands; band++) {
      const point = project((band + .5) / bands, samples[band], depth);
      if (band === 0) ctx.moveTo(...point); else ctx.lineTo(...point);
    }
    ctx.globalAlpha = opacity; ctx.lineWidth = width; ctx.strokeStyle = color;
    ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke(); ctx.globalAlpha = 1;
  };
  if (playing) {
    // Draw the oldest traces far away, then crisp vertical spectrum needles in front.
    for (let i = history.length - 1; i >= 0; i--) {
      const row = history[i];
      if (!row.some(value => value > .02)) continue;
      const depth = (i + 1) / history.length;
      contour(row, depth, .18 + .52 * (1 - depth), .7 + .45 * (1 - depth));
    }
    // Sparse perspective ties between successive spectra make depth readable
    // without covering the instrument with a solid box or a blur filter.
    for (let band = 1; band < bands; band += 4) {
      let previous = project((band + .5) / bands, levels[band], 0);
      for (let i = 0; i < history.length; i++) {
        if (history[i][band] <= .02) break;
        const next = project((band + .5) / bands, history[i][band], (i + 1) / history.length);
        line(previous, next, "#82c84324", .55); previous = next;
      }
    }
    // A very light green ribbon beneath the actual foreground audio spectrum.
    ctx.beginPath(); ctx.moveTo(...project(.5 / bands, 0, 0));
    for (let band = 0; band < bands; band++) ctx.lineTo(...project((band + .5) / bands, levels[band], 0));
    ctx.lineTo(...project((bands - .5) / bands, 0, 0)); ctx.closePath();
    const ribbon = ctx.createLinearGradient(0, 25, 0, 89);
    ribbon.addColorStop(0, "#82c84324"); ribbon.addColorStop(1, "#82c84300");
    ctx.fillStyle = ribbon; ctx.fill();
    for (let band = 0; band < bands; band++) {
      const u = (band + .5) / bands;
      if (levels[band] < .018) continue;
      const base = project(u, 0, 0), top = project(u, levels[band], 0);
      line(base, top, "#82c84335", 5);
      line(base, top, "#82c843e6", 2.15);
      if (peaks[band] > levels[band] + .02) {
        const [px, py] = project(u, peaks[band], 0);
        line([px - 1.4, py], [px + 1.4, py], "#d0f0aa", 1.3);
      }
    }
    contour(levels, 0, .14, 4.5, "#9ace65");
    contour(levels, 0, .96, 1.45, "#c1eaa0");
  }
  ctx.restore();
}

/** A restrained, perspective spectrum display driven by live audio. */
export function RetroEqualizer({ engineRef, active }: { engineRef: RefObject<DrumEngine | null>; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const bins = new Uint8Array(256);
    const levels = new Float32Array(24), peaks = new Float32Array(24), hold = new Float32Array(24);
    const history = Array.from({ length: 8 }, () => new Float32Array(24));
    let frame = 0, last = 0, lastTrail = 0, visible = false, dpr = 1, bands = 24;

    const draw = (now: number) => {
      if (active && last && now - last < 30) { frame = requestAnimationFrame(draw); return; }
      const dt = last ? Math.min(.09, (now - last) / 1000) : .033;
      last = now;
      const playing = active && !motion.matches;
      if (playing) engineRef.current?.readSpectrum(bins);
      else { levels.fill(0); peaks.fill(0); hold.fill(0); bins.fill(0); history.forEach(row => row.fill(0)); lastTrail = 0; }
      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      for (let band = 0; band < bands; band++) {
        const stride = 24 / bands;
        const lo = BAND_EDGES[band * stride], hi = BAND_EDGES[(band + 1) * stride];
        let energy = 0, strongest = 0;
        for (let i = lo; i < hi; i++) { energy += bins[i]; strongest = Math.max(strongest, bins[i]); }
        const power = playing ? ((.65 * strongest + .35 * energy / (hi - lo)) / 255) ** 1.03 : 0;
        // A little high-frequency compensation makes percussive transients legible.
        const target = Math.min(1, Math.pow(power, .86) * (.93 + .48 * band / bands));
        levels[band] += (target - levels[band]) * (1 - Math.exp(-dt * (target > levels[band] ? 30 : 6)));
        if (levels[band] >= peaks[band]) { peaks[band] = levels[band]; hold[band] = .18; }
        else if (hold[band] > 0) hold[band] -= dt;
        else peaks[band] = Math.max(levels[band], peaks[band] - dt * .63);
      }
      if (playing && now - lastTrail > 70) {
        const row = history.pop()!;
        row.set(levels); history.unshift(row); lastTrail = now;
      }
      drawSpectrumSpace(ctx, w, h, levels, peaks, history, bands, playing);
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
