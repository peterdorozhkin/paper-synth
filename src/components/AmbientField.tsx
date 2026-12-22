"use client";

import { useEffect, useRef } from "react";

/** A composited wash that moves only on pointer input, never on a render loop. */
export function AmbientField() {
  const plane = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = plane.current;
    if (!element) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0, x = 0, y = 0;
    const draw = () => {
      frame = 0;
      element.style.setProperty("--cursor-x", `${x}px`);
      element.style.setProperty("--cursor-y", `${y}px`);
    };
    const move = (event: PointerEvent) => {
      if (motion.matches || event.pointerType === "touch" || document.documentElement.dataset.theme === "dark") return;
      x = (event.clientX / Math.max(1, window.innerWidth) - .5) * 110;
      y = (event.clientY / Math.max(1, window.innerHeight) - .5) * 85;
      if (!frame) frame = requestAnimationFrame(draw);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => { window.removeEventListener("pointermove", move); if (frame) cancelAnimationFrame(frame); };
  }, []);
  return <div className="ambient-field" aria-hidden="true"><div className="ambient-plane" ref={plane} /></div>;
}
