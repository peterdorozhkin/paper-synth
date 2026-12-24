"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { DrumEngine } from "@/lib/audio";

const BAND_EDGES = [0, 1, 2, 3, 4, 5, 7, 9, 12, 16, 20, 25, 31, 38, 47, 58, 71, 86, 103, 123, 145, 170, 196, 225, 256];

type Point = [number, number];

// A continuous spectral sculpture rather than a bank of meters. The
// contours are live frequency samples; successive traces form a flowing
// topographic surface with soft perspective, like the Winter landscape.
function drawSpectrumSpace(ctx: CanvasRenderingContext2D, width: number, height: number,
  levels: Float32Array, history: Float32Array[], bands: number, playing: boolean, dark: boolean) {
  const scale = Math.min(width / 300, height / 108);
  if (scale <= 0) return;
  ctx.save();
  ctx.translate((width - 300 * scale) / 2, (height - 108 * scale) / 2);
  ctx.scale(scale, scale);
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  const rows = history.length + 1;
  const count = 64;
  const sample = (row: Float32Array, u: number) => {
    const at = u * (bands - 1), left = Math.floor(at), t = at - left;
    return row[left] * (1 - t) + row[Math.min(bands - 1, left + 1)] * t;
  };
  const shape = (u: number) => .52 * Math.exp(-(((u - .27) / .16) ** 2))
    + .30 * Math.exp(-(((u - .64) / .19) ** 2))
    + .10 * Math.exp(-(((u - .86) / .08) ** 2));
  const points = (index: number): Point[] => {
    const depth = index / (rows - 1);
    const perspective = 1 - .34 * depth;
    const row = index === 0 ? levels : history[index - 1];
    return Array.from({ length: count + 1 }, (_, i) => {
      const u = i / count, edge = Math.sin(Math.PI * u) ** .45;
      const energy = playing ? sample(row, u) : 0;
      const ripple = .045 * Math.sin(u * 23 + depth * 2.4);
      const lift = edge * (shape(u) * (.41 + .37 * depth) + ripple + energy * .68);
      return [150 + (u - .5) * 278 * perspective + 6 * depth,
        99 - 53 * depth - lift * 56 * perspective];
    });
  };
  const surface = Array.from({ length: rows }, (_, index) => points(index));
  const contourPath = (row: Point[]) => {
    ctx.moveTo(...row[0]);
    for (let i = 1; i < row.length - 1; i++) {
      const [x, y] = row[i], [nx, ny] = row[i + 1];
      ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    }
    ctx.lineTo(...row[row.length - 1]);
  };
  // Render back to front, with a translucent ribbon under each crest. The
  // volume stays crisp on light paper as well as a dark dashboard.
  for (let index = rows - 1; index >= 0; index--) {
    const depth = index / (rows - 1), row = surface[index];
    if (index < rows - 1) {
      ctx.beginPath(); contourPath(row);
      const behind = surface[index + 1];
      for (let i = behind.length - 1; i >= 0; i--) ctx.lineTo(...behind[i]);
      ctx.closePath();
      ctx.fillStyle = dark ? "#82c8430b" : "#467a2808";
      ctx.fill();
    }
    ctx.beginPath(); contourPath(row);
    ctx.globalAlpha = .26 + .66 * (1 - depth);
    ctx.strokeStyle = dark ? (index === 0 ? "#c2eaa1" : "#82c843") : (index === 0 ? "#315c26" : "#548639");
    ctx.lineWidth = index === 0 ? 1.65 : .69 + .38 * (1 - depth);
    ctx.stroke();
  }
  // A sparse cross-section makes it read as a single sculptural model,
  // rather than disconnected bars or a receding road.
  ctx.globalAlpha = dark ? .19 : .14;
  ctx.strokeStyle = dark ? "#a5d775" : "#426c2d";
  ctx.lineWidth = .55;
  for (let i = 8; i < count; i += 8) {
    ctx.beginPath(); ctx.moveTo(...surface[0][i]);
    for (let j = 1; j < rows; j++) ctx.lineTo(...surface[j][i]);
    ctx.stroke();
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
    const mobile = window.matchMedia("(max-width: 960px)");
    const bins = new Uint8Array(256);
    const levels = new Float32Array(24);
    const history = Array.from({ length: 12 }, () => new Float32Array(24));
    let frame = 0, last = 0, lastTrail = 0, visible = false, dpr = 1, bands = 24;

    const draw = (now: number) => {
      if (mobile.matches) return;
      if (active && last && now - last < 30) { frame = requestAnimationFrame(draw); return; }
      const dt = last ? Math.min(.09, (now - last) / 1000) : .033;
      last = now;
      const playing = active && !motion.matches;
      if (playing) engineRef.current?.readSpectrum(bins);
      else { levels.fill(0); bins.fill(0); history.forEach(row => row.fill(0)); lastTrail = 0; }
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
      }
      if (playing && now - lastTrail > 70) {
        const row = history.pop()!;
        row.set(levels); history.unshift(row); lastTrail = now;
      }
      drawSpectrumSpace(ctx, w, h, levels, history, bands, playing, document.documentElement.dataset.theme === "dark");
      if (playing && visible) frame = requestAnimationFrame(draw);
    };
    const refresh = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (mobile.matches || !visible || !canvas.clientWidth || !canvas.clientHeight) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      bands = canvas.clientWidth < 150 ? 12 : 24;
      draw(performance.now());
    };
    const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; refresh(); });
    const resize = new ResizeObserver(refresh);
    const theme = new MutationObserver(refresh);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    intersection.observe(canvas); resize.observe(canvas);
    motion.addEventListener("change", refresh);
    mobile.addEventListener("change", refresh);
    return () => { cancelAnimationFrame(frame); intersection.disconnect(); resize.disconnect(); theme.disconnect(); motion.removeEventListener("change", refresh); mobile.removeEventListener("change", refresh); };
  }, [active, engineRef]);

  return (
    <div className="signal retro-equalizer" aria-label="Retro spectrum analyzer" role="img">
      <div className="retro-eq-head"><span><i className={active ? "active" : ""} /> SPECTRUM</span><span className="retro-eq-model">NT-90</span></div>
      <canvas ref={canvasRef} aria-hidden="true" />
      <div className="retro-eq-scale" aria-hidden="true"><span>LOW</span><span>MID</span><span>HIGH</span></div>
    </div>
  );
}
