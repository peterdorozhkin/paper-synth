"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

interface KnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Optional custom readout (for example an editable BPM field). */
  readout?: ReactNode;
  /** Plain value text used for the aria-valuetext. */
  valueText?: string;
  onChange: (value: number) => void;
  onDoubleClick?: () => void;
  size?: "sm" | "md" | "lg";
  ariaLabel?: string;
  className?: string;
}

const SWEEP = 270;
const START_ANGLE = -135;

function clampValue(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function quantize(value: number, min: number, max: number, step: number): number {
  const stepped = Math.round((value - min) / step) * step + min;
  const decimals = (String(step).split(".")[1] ?? "").length;
  return Number(clampValue(stepped, min, max).toFixed(Math.max(2, decimals)));
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  startValue: number;
}

/**
 * Tactile rotary control modelled after vintage analogue synth knobs.
 * Drag vertically (or horizontally), use arrow / Page keys, or scroll while
 * focused. Double click restores the default value when one is supplied.
 */
export function Knob({
  label,
  value,
  min,
  max,
  step = 1,
  readout,
  valueText,
  onChange,
  onDoubleClick,
  size = "md",
  ariaLabel,
  className,
}: KnobProps) {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<DragState | null>(null);
  const controlRef = useRef<HTMLDivElement | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  const range = max - min;
  const norm = range === 0 ? 0 : clampValue((value - min) / range, 0, 1);
  const angle = START_ANGLE + norm * SWEEP;
  const ticks = Array.from({ length: 11 }, (_, index) => START_ANGLE + index * (SWEEP / 10));

  const commit = (next: number) => {
    const quantized = quantize(next, min, max, step);
    if (quantized !== valueRef.current) onChange(quantized);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // Let nested controls (for example the editable BPM readout) handle their
    // own clicks without starting a knob drag.
    if ((event.target as HTMLElement).closest("input, button, select, textarea, a")) {
      return;
    }
    event.preventDefault();
    controlRef.current?.focus();
    controlRef.current?.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startValue: valueRef.current,
    };
    setDragging(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // Fine control with Shift; vertical drags feel most natural on a panel.
    const sensitivity = event.shiftKey ? 620 : 190;
    const delta =
      drag.startY - event.clientY + (event.clientX - drag.startX) * 0.35;
    commit(drag.startValue + (delta / sensitivity) * range);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Only react when the knob itself is focused, not when the nested BPM
    // input is being edited.
    if (event.target !== controlRef.current) return;
    const big = Math.max(step, range / 10);
    let next: number | null = null;
    switch (event.key) {
      case "ArrowUp":
      case "ArrowRight":
        next = value + (event.shiftKey ? step * 4 : step);
        break;
      case "ArrowDown":
      case "ArrowLeft":
        next = value - (event.shiftKey ? step * 4 : step);
        break;
      case "PageUp":
        next = value + big;
        break;
      case "PageDown":
        next = value - big;
        break;
      case "Home":
        next = min;
        break;
      case "End":
        next = max;
        break;
      default:
        break;
    }
    if (next === null) return;
    event.preventDefault();
    commit(next);
  };

  // Wheel adjusts only while the knob is focused so page scrolling stays calm.
  useEffect(() => {
    const element = controlRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (document.activeElement !== element) return;
      event.preventDefault();
      const direction = event.deltaY < 0 ? 1 : -1;
      const amount = event.shiftKey ? step : Math.max(step, range / 40);
      onChange(quantize(valueRef.current + direction * amount, min, max, step));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [max, min, onChange, range, step]);

  return (
    <div className={`knob-param knob-param--${size} ${className ?? ""}`}>
      <span className="knob-label">{label}</span>
      <div
        ref={controlRef}
        className={`knob-control ${dragging ? "is-dragging" : ""}`}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel ?? label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(3))}
        aria-valuetext={valueText}
        aria-orientation="vertical"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={() => {
          if (dragRef.current) {
            dragRef.current = null;
            setDragging(false);
          }
        }}
        onKeyDown={handleKeyDown}
        onDoubleClick={onDoubleClick}
      >
        <span className="knob-ticks" aria-hidden="true">
          {ticks.map((deg, index) => (
            <i
              key={index}
              style={{ transform: `translate(-50%, -50%) rotate(${deg}deg) translateY(calc(-1 * var(--knob-radius)))` }}
            />
          ))}
        </span>
        <span
          className="knob-ring"
          style={{ "--norm": norm } as CSSProperties}
          aria-hidden="true"
        />
        <span className="knob-skirt" aria-hidden="true">
          <span
            className="knob-rotor"
            style={{ "--angle": `${angle}deg` } as CSSProperties}
          >
            <span className="knob-cap">
              <span className="knob-indicator" />
            </span>
          </span>
        </span>
        <span className="knob-gloss" aria-hidden="true" />
      </div>
      <span className="knob-value">{readout ?? (valueText ?? label)}</span>
    </div>
  );
}
