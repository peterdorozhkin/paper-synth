"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import {
  applyHomography,
  bilinear,
  clampPoint,
  homographyFromUnitQuad,
  type Point,
  type Quad,
} from "@/lib/geometry";

interface ScanOverlayProps {
  imageUrl: string;
  width: number;
  height: number;
  quad: Quad;
  rows: number;
  cols: number;
  pattern: boolean[][] | null;
  frameRef: RefObject<HTMLDivElement | null>;
  onCornerMove: (index: number, point: Point) => void;
  /** Other grids on a song sheet, shown as clickable outlines. */
  otherQuads?: Array<{ quad: Quad; label: string; index: number }>;
  onSelectQuad?: (index: number) => void;
}

function fmt(point: Point): string {
  return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
}

/**
 * Shows the captured page with a perspective-correct grid overlay and four
 * draggable corner handles. The overlay updates as soon as the extracted
 * pattern changes.
 */
export function ScanOverlay({
  imageUrl,
  width,
  height,
  quad,
  rows,
  cols,
  pattern,
  frameRef,
  onCornerMove,
  otherQuads,
  onSelectQuad,
}: ScanOverlayProps) {
  const dragRef = useRef<number | null>(null);
  const [fit, setFit] = useState<{ width: number; height: number } | null>(null);

  // Fit the page image inside the available stage area without distortion.
  useEffect(() => {
    const frame = frameRef.current;
    const parent = frame?.parentElement;
    if (!frame || !parent) return;

    const measure = () => {
      const rect = parent.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const ratio = width / height;
      let w = rect.width;
      let h = w / ratio;
      if (h > rect.height) {
        h = rect.height;
        w = h * ratio;
      }
      setFit({
        width: Math.max(1, Math.floor(w)),
        height: Math.max(1, Math.floor(h)),
      });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [frameRef, width, height]);

  const { gridPath, cells, outerPoints } = useMemo(() => {
    const h = homographyFromUnitQuad(quad);
    const project = (u: number, v: number): Point =>
      h ? applyHomography(h, u, v) : bilinear(quad, u, v);

    const lines: string[] = [];
    for (let r = 0; r <= rows; r += 1) {
      const v = r / rows;
      const a = project(0, v);
      const b = project(1, v);
      lines.push(`M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
    }
    for (let c = 0; c <= cols; c += 1) {
      const u = c / cols;
      const a = project(u, 0);
      const b = project(u, 1);
      lines.push(`M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
    }

    const activeCells: string[] = [];
    if (pattern) {
      for (let r = 0; r < Math.min(rows, pattern.length); r += 1) {
        for (let c = 0; c < Math.min(cols, pattern[r].length); c += 1) {
          if (!pattern[r][c]) continue;
          const u0 = c / cols;
          const u1 = (c + 1) / cols;
          const v0 = r / rows;
          const v1 = (r + 1) / rows;
          const p1 = project(u0, v0);
          const p2 = project(u1, v0);
          const p3 = project(u1, v1);
          const p4 = project(u0, v1);
          activeCells.push(`${fmt(p1)} ${fmt(p2)} ${fmt(p3)} ${fmt(p4)}`);
        }
      }
    }

    return {
      gridPath: lines.join(" "),
      cells: activeCells,
      outerPoints: quad.map(fmt).join(" "),
    };
  }, [quad, rows, cols, pattern]);

  const handlePointerDown = (index: number, event: React.PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = index;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current === null) return;
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const point = {
      x: ((event.clientX - rect.left) / rect.width) * width,
      y: ((event.clientY - rect.top) / rect.height) * height,
    };
    onCornerMove(dragRef.current, clampPoint(point, width, height));
  };

  const endDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const frameStyle = {
    width: fit ? `${fit.width}px` : "min(100%, 640px)",
    height: fit ? `${fit.height}px` : undefined,
    aspectRatio: `${width} / ${height}`,
  } as CSSProperties;

  const labels = ["Левый верх", "Правый верх", "Правый низ", "Левый низ"];

  return (
    <div className="review-frame" ref={frameRef} style={frameStyle}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl}
        alt="Снятая страница тетради"
        width={width}
        height={height}
        draggable={false}
      />
      <svg
        className="scan-svg"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {otherQuads?.map((item) => {
          const center = item.quad.reduce(
            (acc, point) => ({ x: acc.x + point.x / 4, y: acc.y + point.y / 4 }),
            { x: 0, y: 0 },
          );
          return (
            <g key={`other-${item.index}`}>
              <polygon
                points={item.quad.map(fmt).join(" ")}
                className="scan-extra-quad"
                vectorEffect="non-scaling-stroke"
                onClick={() => onSelectQuad?.(item.index)}
              />
              <g transform={`translate(${center.x} ${center.y})`} className="scan-extra-label">
                <circle r={15} />
                <text textAnchor="middle" dominantBaseline="central">
                  {item.label}
                </text>
              </g>
            </g>
          );
        })}
        {cells.map((points, index) => (
          <polygon key={index} points={points} className="scan-active-cell" />
        ))}
        <path d={gridPath} className="scan-grid-lines" vectorEffect="non-scaling-stroke" />
        <polygon
          points={outerPoints}
          className="scan-outer-quad"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {quad.map((point, index) => (
        <button
          key={index}
          type="button"
          className="corner-handle"
          style={{ left: `${(point.x / width) * 100}%`, top: `${(point.y / height) * 100}%` }}
          aria-label={`Угол сетки: ${labels[index]}. Перетащите или двигайте стрелками.`}
          onPointerDown={(event) => handlePointerDown(index, event)}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={() => {
            dragRef.current = null;
          }}
          onKeyDown={(event) => {
            const stepPx = (event.shiftKey ? 0.04 : 0.008) * Math.max(width, height);
            const delta: Record<string, Point> = {
              ArrowLeft: { x: -stepPx, y: 0 },
              ArrowRight: { x: stepPx, y: 0 },
              ArrowUp: { x: 0, y: -stepPx },
              ArrowDown: { x: 0, y: stepPx },
            };
            const move = delta[event.key];
            if (!move) return;
            event.preventDefault();
            onCornerMove(
              index,
              clampPoint({ x: point.x + move.x, y: point.y + move.y }, width, height),
            );
          }}
        >
          <span>{index + 1}</span>
        </button>
      ))}
    </div>
  );
}
