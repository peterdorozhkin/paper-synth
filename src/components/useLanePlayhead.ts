"use client";
import {useEffect, type RefObject} from "react";
import type {DrumEngine} from "@/lib/audio";

/** One composited cursor per lane, driven by the same Web Audio clock as Drums. */
export function useLanePlayhead(
  containerRef: RefObject<HTMLDivElement | null>,
  headRef: RefObject<HTMLDivElement | null>,
  engineRef: RefObject<DrumEngine | null>,
  active: boolean,
  lane: "drums" | "samples",
  columns: number,
  rowSelector: string,
  cellSelector: string,
) {
  useEffect(() => {
    const container = containerRef.current, head = headRef.current;
    if (!active || !container || !head) { head?.classList.remove("is-visible"); return; }
    let positions: number[] = [];
    let frame = 0, lastX = -1;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const measure = () => {
      const row = container.querySelector(rowSelector);
      const cells = Array.from(row?.querySelectorAll(cellSelector) ?? []);
      const origin = container.getBoundingClientRect().left;
      const rects = cells.map(cell => cell.getBoundingClientRect());
      const scroll = container.scrollLeft;
      positions = rects.length ? [...rects.map(rect=>rect.left-origin+scroll),rects[rects.length-1].right-origin+scroll] : [];
      lastX = -1;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    const row = container.querySelector(rowSelector);
    if (row) observer.observe(row);
    const draw = () => {
      const cursor = engineRef.current?.getPlaybackCursor();
      const step = lane === "drums" ? cursor?.step : cursor?.samplerStep;
      if (cursor && step !== undefined && step >= 0 && step+1 < positions.length) {
        const x = positions[step] + (positions[step+1] - positions[step]) * (reduced.matches ? 0 : cursor.progress);
        if (x !== lastX) { head.style.transform = `translate3d(${x}px,0,0)`; lastX=x; }
        if (!head.classList.contains("is-visible")) head.classList.add("is-visible");
      } else head.classList.remove("is-visible");
      frame=requestAnimationFrame(draw);
    };
    frame=requestAnimationFrame(draw);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); head.classList.remove("is-visible"); };
  },[active,containerRef,headRef,engineRef,lane,columns,rowSelector,cellSelector]);
}
