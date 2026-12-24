"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { DrumEngine } from "@/lib/audio";

interface LevelMeterProps {
  engineRef: RefObject<DrumEngine | null>;
  active: boolean;
  bars?: number;
}

/** Tiny live output meter fed by the engine's analyser node. */
export function LevelMeter({ engineRef, active, bars = 5 }: LevelMeterProps) {
  const barsRef = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    const nodes = barsRef.current;
    if (!active) {
      nodes.forEach((node) => {
        if (node) node.style.transform = "scaleY(0.16)";
      });
      return;
    }

    const mobile = window.matchMedia("(max-width: 720px)");
    let raf = 0;
    let smooth = 0;
    const thresholds = [0.04, 0.1, 0.18, 0.3, 0.45, 0.62];
    let last = 0;
    const tick = (now: number) => {
      if (mobile.matches) return;
      if (last && now - last < 30) { raf = requestAnimationFrame(tick); return; }
      last = now;
      const raw = engineRef.current?.getLevel() ?? 0;
      smooth = raw > smooth ? raw * 0.65 + smooth * 0.35 : smooth * 0.86 + raw * 0.14;
      barsRef.current.forEach((node, index) => {
        if (!node) return;
        const threshold = thresholds[index] ?? 0.5;
        const value = Math.min(1, Math.max(0.16, (smooth - threshold * 0.35) / (threshold + 0.28)));
        node.style.transform = `scaleY(${value.toFixed(3)})`;
      });
      raf = requestAnimationFrame(tick);
    };
    const refresh = () => {
      cancelAnimationFrame(raf);
      last = 0;
      if (!mobile.matches) raf = requestAnimationFrame(tick);
    };
    mobile.addEventListener("change", refresh);
    refresh();
    return () => { cancelAnimationFrame(raf); mobile.removeEventListener("change", refresh); };
  }, [active, engineRef]);

  return (
    <span className="meter" aria-hidden="true">
      {Array.from({ length: bars }).map((_, index) => (
        <span
          key={index}
          className="meter-bar"
          ref={(node) => {
            barsRef.current[index] = node;
          }}
        />
      ))}
    </span>
  );
}
