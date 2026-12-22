export interface Point {
  x: number;
  y: number;
}

/** [top-left, top-right, bottom-right, bottom-left] */
export type Quad = [Point, Point, Point, Point];

export function clampPoint(point: Point, width: number, height: number): Point {
  return {
    x: Math.min(width, Math.max(0, point.x)),
    y: Math.min(height, Math.max(0, point.y)),
  };
}

/** Sorts four arbitrary corners into TL, TR, BR, BL order. */
export function orderCorners(points: Point[]): Quad {
  const bySum = [...points].sort((a, b) => a.x + a.y - (b.x + b.y));
  const tl = bySum[0];
  const br = bySum[bySum.length - 1];
  const rest = points.filter((p) => p !== tl && p !== br);
  const byDiff = rest.sort((a, b) => a.y - b.y);
  const tr = byDiff[0];
  const bl = byDiff[1];
  return [tl, tr, br, bl];
}

export function defaultQuad(width: number, height: number, inset = 0.08): Quad {
  const dx = width * inset;
  const dy = height * inset;
  return [
    { x: dx, y: dy },
    { x: width - dx, y: dy },
    { x: width - dx, y: height - dy },
    { x: dx, y: height - dy },
  ];
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Computes the homography mapping the unit square (0..1, 0..1) to the quad
 * [tl, tr, br, bl]. Returns 9 coefficients (row-major, h8 = 1) or null when
 * the quad is degenerate.
 */
export function homographyFromUnitQuad(quad: Quad): number[] | null {
  const [tl, tr, br, bl] = quad;
  const src: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const dst: Point[] = [tl, tr, br, bl];
  const a: number[][] = [];

  for (let i = 0; i < 4; i += 1) {
    const [u, v] = src[i];
    const { x, y } = dst[i];
    a.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
    a.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
  }

  // Gaussian elimination with partial pivoting.
  for (let col = 0; col < 8; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < 8; row += 1) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-10) return null;
    if (pivot !== col) {
      const tmp = a[col];
      a[col] = a[pivot];
      a[pivot] = tmp;
    }
    const div = a[col][col];
    for (let k = col; k < 9; k += 1) a[col][k] /= div;
    for (let row = 0; row < 8; row += 1) {
      if (row === col) continue;
      const factor = a[row][col];
      if (factor === 0) continue;
      for (let k = col; k < 9; k += 1) a[row][k] -= factor * a[col][k];
    }
  }

  return [
    a[0][8],
    a[1][8],
    a[2][8],
    a[3][8],
    a[4][8],
    a[5][8],
    a[6][8],
    a[7][8],
    1,
  ];
}

export function applyHomography(h: number[], u: number, v: number): Point {
  const w = h[6] * u + h[7] * v + h[8];
  const safeW = Math.abs(w) < 1e-9 ? 1e-9 : w;
  return {
    x: (h[0] * u + h[1] * v + h[2]) / safeW,
    y: (h[3] * u + h[4] * v + h[5]) / safeW,
  };
}

export function bilinear(quad: Quad, u: number, v: number): Point {
  const [tl, tr, br, bl] = quad;
  const top = { x: tl.x + (tr.x - tl.x) * u, y: tl.y + (tr.y - tl.y) * u };
  const bottom = { x: bl.x + (br.x - bl.x) * u, y: bl.y + (br.y - bl.y) * u };
  return { x: top.x + (bottom.x - top.x) * v, y: top.y + (bottom.y - top.y) * v };
}
