"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { DrumEngine } from "@/lib/audio";

export function Signal({ engineRef, active, recording }: { engineRef: RefObject<DrumEngine | null>; active: boolean; recording: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mobile = window.matchMedia("(max-width: 960px)");
    let frame = 0;
    let visible = false;
    const bins = new Uint8Array(256);
    let bass = 0;
    let air = 0;
    let phase = 0;
    let last = 0;
    let level = 0;
    let corePulse = .53;
    let ink = "";
    const sun = "#ffffff";
    let scale = 1;

    function draw(now: number) {
      if (!canvas || !ctx || mobile.matches) return;
      // Keep beat transients crisp, but redraw the quiet spectrum less often.
      if (active && last && now - last < 30) {
        frame = requestAnimationFrame(draw);
        return;
      }
      const elapsed = last ? Math.min(0.06, (now - last) / 1000) : 0;
      last = now;
      const playing = active && !motion.matches;
      const engine = playing ? engineRef.current : null;
      const smooth = (from: number, to: number) =>
        from + (to - from) * (1 - Math.exp(-elapsed * (to > from ? 28 : 5)));
      if (engine) {
        engine.readSpectrum(bins);
        let highs = 0;
        for (let i = 32; i < 160; i++) highs += bins[i];
        level = smooth(level, engine.getLevel());
        bass = smooth(bass, ((bins[0] + bins[1] + bins[2]) / 765) ** 2);
        air = smooth(air, highs / (128 * 255));
        phase += elapsed * (0.36 + level);
      } else {
        level = bass = air = phase = 0;
      }

      const w = canvas.width;
      // Reserve space above the artwork so the halo fades inside the canvas.
      const h = canvas.height / 1.32;
      const inset = canvas.height - h;
      const compact = w / scale < 160;
      const rows = compact ? 10 : 21;
      const samples = compact ? 80 : 180;
      ctx.clearRect(0, 0, w, canvas.height);
      ctx.save();
      ctx.translate(0, inset);
      const cx = w * .67;
      const cy = h * .38;
      const baseRadius = Math.min(w * .115, h * .21);
      const radius = baseRadius * (1 + bass * .23);
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(h * .62, w * .32));
      glow.addColorStop(0, sun);
      glow.addColorStop(1, sun + "00");
      ctx.globalAlpha = .06 + bass * .28 + level * .09;
      ctx.fillStyle = glow;
      ctx.fillRect(0, -inset, w, canvas.height);
      ctx.globalAlpha = 1;
      ctx.fillStyle = sun;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
      ctx.fill();
      // A green core breathes gently with the audio clock. A low-pass
      // envelope keeps the motion soft, even across a short pattern loop.
      const cursor = engine?.getPlaybackCursor();
      const beat = cursor ? .5 + .5 * Math.cos(2 * Math.PI * ((cursor.step % 4 + cursor.progress) / 4)) : 0;
      const targetPulse = .53 + .08 * beat + .04 * Math.min(1, bass + level);
      corePulse = engine ? corePulse + (targetPulse - corePulse) * (1 - Math.exp(-elapsed * 5)) : .53;
      const coreRadius = baseRadius * corePulse;
      if (active || recording) {
        ctx.fillStyle = recording ? "#e63946" : "#82c843";
        ctx.beginPath();
        ctx.arc(cx, cy, coreRadius, 0, 2 * Math.PI);
        ctx.fill();
      }

      // A rotating, mirrored spectrum sits behind the foreground ridges.
      if (playing && engine) {
        const spokes = compact ? 36 : 80;
        const inner = radius + h * .045;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(phase * .7);
        ctx.lineWidth = scale * (compact ? .8 : 1.15);
        ctx.lineCap = "round";
        ctx.strokeStyle = ink;
        for (let i = 0; i < spokes; i++) {
          const band = Math.min(i, spokes - i) * 2 / spokes;
          const bin = Math.floor(155 * band ** 2);
          const power = (bins[bin] + bins[bin + 1]) / 510;
          const length = h * (.018 + .14 * power ** 2);
          ctx.globalAlpha = .14 + power * .53;
          ctx.beginPath();
          ctx.moveTo(0, -inner);
          ctx.lineTo(0, -inner - length);
          ctx.stroke();
          ctx.rotate(2 * Math.PI / spokes);
        }
        ctx.restore();
      }

      // Draw the farthest ridge first. Each nearer ridge masks the lines behind it.
      ctx.lineWidth = scale * (compact ? .75 : .85);
      ctx.lineJoin = "round";
      ctx.strokeStyle = ink;
      ctx.fillStyle = "#000";
      for (let row = 0; row < rows; row++) {
        const depth = row / (rows - 1);
        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const u = i / samples;
          const x = u + depth * .13 + .022 * Math.sin(phase + depth * 4);
          const edge = Math.sin(Math.PI * u);
          const ridge = .47 * Math.exp(-(((x - .44) / .125) ** 2))
            + .26 * Math.exp(-(((x - .8) / .1) ** 2))
            + .14 * Math.exp(-(((x - .24) / .075) ** 2));
          const ripple = .03 * Math.sin(41 * x + phase * 2 + depth * 3)
            + (.012 + air * .036) * Math.sin(92 * x - phase * 3 + depth * 6);
          const height = (ridge + ripple) * (1 - .78 * depth) * (.93 + .25 * level);
          const y = .78 + edge * (.19 * depth - .16 * (1 - depth) - height);
          ctx.lineTo(u * w, y * h);
        }
        ctx.globalAlpha = 1;
        ctx.lineTo(w + scale, h * .78);
        ctx.lineTo(w + scale, h + scale);
        ctx.lineTo(-scale, h + scale);
        // Erase distant lines behind this ridge without painting a solid
        // rectangle over the page's translucent background.
        ctx.globalCompositeOperation = "destination-out";
        ctx.fill();
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = .36 + depth * .46 + .15 * level;
        ctx.stroke();
      }
      ctx.restore();
      if (active && !motion.matches && visible) frame = requestAnimationFrame(draw);
    }

    function refresh() {
      if (!canvas) return;
      cancelAnimationFrame(frame);
      last = 0;
      if (mobile.matches || !visible || !canvas.clientWidth) return;
      scale = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      const style = getComputedStyle(canvas);
      ink = style.color;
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
    mobile.addEventListener("change", refresh);
    return () => {
      cancelAnimationFrame(frame);
      viewport.disconnect();
      resize.disconnect();
      theme.disconnect();
      motion.removeEventListener("change", refresh);
      mobile.removeEventListener("change", refresh);
    };
  }, [engineRef, active, recording]);

  return <canvas className="signal" ref={ref} aria-hidden="true" />;
}
