import type { Point } from "./geometry";

interface Size { width: number; height: number }

/** Map raw normalized camera landmarks onto a centered mirrored object-fit video. */
export function mirroredVideoPoint(point: Point, source: Size, viewport: Size, fit: "cover" | "contain" = "cover"): Point | null {
  if (source.width <= 0 || source.height <= 0 || viewport.width <= 0 || viewport.height <= 0) return null;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const scale = fit === "cover"
    ? Math.max(viewport.width / source.width, viewport.height / source.height)
    : Math.min(viewport.width / source.width, viewport.height / source.height);
  const width = source.width * scale, height = source.height * scale;
  const left = (viewport.width - width) / 2, top = (viewport.height - height) / 2;
  const x = (left + (1 - point.x) * width) / viewport.width;
  const y = (top + point.y * height) / viewport.height;
  return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
}

/** Hand-relative pinch ratio, independent of distance from the camera. */
export function pinchRatio(landmarks: Point[], aspect: number): number {
  if (landmarks.length < 21) return Infinity;
  const dist = (a: Point, b: Point) => Math.hypot((a.x-b.x)*aspect, a.y-b.y);
  // Palm size across the knuckles and from wrist to middle finger base.
  const palm = Math.max(.001, (dist(landmarks[5], landmarks[17]) + dist(landmarks[0], landmarks[9])) / 2);
  return dist(landmarks[4], landmarks[8]) / palm;
}

export class PinchGate {
  private opened = 0;
  private closed = 0;
  private armed = false;
  private held = false;

  /** Two consecutive closes, with hysteresis and intentional re-arm. */
  update(ratio: number): "press" | "hold" | "release" | "idle" {
    if (!Number.isFinite(ratio)) {
      const wasHeld = this.held;
      this.reset();
      return wasHeld ? "release" : "idle";
    }
    if (ratio > .52) {
      this.opened++;
      this.closed = 0;
      if (this.opened >= 2) {
        this.armed = true;
        if (this.held) { this.held = false; return "release"; }
      }
    } else if (ratio < .32) {
      this.closed++;
      this.opened = 0;
      if (this.closed >= 2 && this.armed && !this.held) {
        this.held = true;
        this.armed = false;
        return "press";
      }
    } else {
      this.opened = 0;
      this.closed = 0;
    }
    return this.held ? "hold" : "idle";
  }
  reset() { this.opened = this.closed = 0; this.armed = this.held = false; }
}

/** Cosine of the index-finger joint bend (1 = straight, 0 = right angle).
 * Optional model depth allows taps toward the camera, not just sideways flex. */
export function indexExtension(landmarks: (Point & {z?: number})[], aspect: number): number {
  if (landmarks.length < 21) return NaN;
  const vector = (a: Point & {z?: number}, b: Point & {z?: number}) => [(b.x-a.x)*aspect, b.y-a.y, ((b.z ?? 0)-(a.z ?? 0))*aspect];
  const angle = (a: number[], b: number[]) => {
    const length = Math.hypot(...a)*Math.hypot(...b);
    return length < 1e-6 ? NaN : a.reduce((sum,n,i)=>sum+n*b[i],0)/length;
  };
  const base = vector(landmarks[5], landmarks[6]);
  const middle = vector(landmarks[6], landmarks[7]);
  const tip = vector(landmarks[7], landmarks[8]);
  return Math.min(angle(base,middle), angle(middle,tip));
}

/** An index tap must begin over the same target with a straight finger,
 * bend deliberately, and straighten before any further tap is accepted. */
export class IndexTapGate<T> {
  private target: T | null = null;
  private opened = 0;
  private bent = 0;
  private held = false;

  get pressing() { return this.held; }
  update(extension: number, target: T | null): T | null {
    if (!Number.isFinite(extension) || !target) { this.reset(); return null; }
    if (extension > .93) {
      if (target !== this.target) { this.target = target; this.opened = 0; }
      this.opened++;
      this.bent = 0;
      if (this.opened >= 2) this.held = false;
    } else if (target !== this.target) {
      this.reset();
    } else if (extension < .76 && this.opened >= 2 && !this.held) {
      if (++this.bent >= 2) { this.held = true; this.opened = 0; return this.target; }
    } else {
      this.bent = 0;
    }
    return null;
  }
  reset() { this.target = null; this.opened = this.bent = 0; this.held = false; }
}
