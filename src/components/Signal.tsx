"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { DrumEngine } from "@/lib/audio";

export function Signal({ engineRef, active }: { engineRef: RefObject<DrumEngine | null>; active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let visible = false;
    const bins = new Uint8Array(256);
    const peaks = new Float32Array(80);
    const caps = new Float32Array(peaks.length);
    let phase = 0;
    let last = 0;
    let level = 0;
    let ink = "";
    let accent = "";
    let barCount = 0;

    function draw(now: number) {
      if (!canvas || !ctx) return;
      // Keep beat transients crisp, but redraw the quiet spectrum less often.
      if (active && last && now - last < 30) {
        frame = requestAnimationFrame(draw);
        return;
      }
      const elapsed = last ? Math.min(0.06, (now - last) / 1000) : 0;
      last = now;
      const target = motion.matches || !active ? 0 : engineRef.current?.getLevel() ?? 0;
      level += (target - level) * (1 - Math.exp(-elapsed * (target > level ? 28 : 5)));
      if (motion.matches || !active) {
        level = 0;
        peaks.fill(0);
        caps.fill(0);
      } else {
        engineRef.current?.readSpectrum(bins);
        phase += elapsed * (0.48 + level * 0.65);
      }

      const w = canvas.width;
      const h = canvas.height;
      const count = barCount;
      if (!count) return;
      const pitch = w / count;
      const thickness = pitch * 0.49;
      const baseline = h * 0.83;
      ctx.clearRect(0, 0, w, h);
      ctx.save();

      // Average neighbouring frequency bins into progressively wider bands.
      // The separate peak markers fall more slowly than the live bars.
      for (let i = 0; i < count; i++) {
        const u = (i + 0.5) / count;
        const start = Math.floor(190 * Math.pow(i / count, 1.8));
        const end = Math.max(start + 1, Math.floor(190 * Math.pow((i + 1) / count, 1.8)));
        let energy = 0;
        for (let j = start; j < end; j++) energy += bins[j];
        const value = motion.matches ? 0 : (energy / ((end - start) * 255)) ** 1.7;
        peaks[i] += (value - peaks[i]) * (1 - Math.exp(-elapsed * (value > peaks[i] ? 35 : 7)));
        caps[i] = Math.max(peaks[i], caps[i] - elapsed * 0.62);

        const edge = Math.sin(Math.PI * u) ** 0.6;
        const idle = edge * (0.12 + 0.08 * Math.cos(16 * u - phase)
          + 0.055 * Math.sin(34 * u + phase) + 0.025 * Math.sin(81 * u));
        const base = 0.03 + idle * (1 - level);
        const gain = 0.45 + 0.3 * edge;
        const height = h * (base + gain * peaks[i]);
        const x = pitch * (i + 0.5) - thickness / 2;

        ctx.fillStyle = ink;
        ctx.globalAlpha = Math.min(1, 0.22 + 0.42 * edge + peaks[i] * 0.45);
        ctx.fillRect(x, baseline - height, thickness, height);
        if (caps[i] > 0.08) {
          ctx.fillStyle = accent;
          ctx.globalAlpha = Math.min(1, (caps[i] - 0.08) * 5);
          ctx.fillRect(x, baseline - h * (base + gain * caps[i]) - thickness * 1.8,
            thickness, thickness);
        }
      }
      ctx.restore();
      if (active && !motion.matches && visible) frame = requestAnimationFrame(draw);
    }

    function refresh() {
      if (!canvas) return;
      cancelAnimationFrame(frame);
      last = 0;
      if (!visible || !canvas.clientWidth) return;
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const compact = canvas.clientWidth < 120;
      barCount = Math.min(peaks.length, Math.max(9, Math.floor(canvas.clientWidth / (compact ? 4 : 5))));
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      const style = getComputedStyle(canvas);
      ink = style.color;
      accent = style.getPropertyValue("--accent").trim();
      draw(performance.now());
    }

    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    });
    const resize = new ResizeObserver(refresh);
    const theme = new MutationObserver(refresh);
    viewport.observe(canvas);
    resize.observe(canvas);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    motion.addEventListener("change", refresh);
    return () => {
      cancelAnimationFrame(frame);
      viewport.disconnect();
      resize.disconnect();
      theme.disconnect();
      motion.removeEventListener("change", refresh);
    };
  }, [engineRef, active]);

  return <canvas className="signal" ref={ref} aria-hidden="true" />;
}
