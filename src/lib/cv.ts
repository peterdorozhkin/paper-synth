/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  applyHomography,
  homographyFromUnitQuad,
  orderCorners,
  type Point,
  type Quad,
} from "./geometry";

export type CvModule = any;

let cvPromise: Promise<CvModule> | null = null;

/** Loads the self-hosted OpenCV.js build on demand (only when the scanner opens). */
export function loadOpenCV(): Promise<CvModule> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("OpenCV is only available in the browser"));
  }
  if (cvPromise) return cvPromise;

  cvPromise = new Promise<CvModule>((resolve, reject) => {
    const finish = async () => {
      try {
        const maybePromise = (window as unknown as { cv?: any }).cv;
        let mod = maybePromise;
        if (mod && typeof mod.then === "function") {
          mod = await mod;
        }
        if (mod?.Mat) {
          resolve(mod);
          return;
        }
        if (typeof mod?.onRuntimeInitialized === "object" || mod) {
          await new Promise<void>((res) => {
            const previous = mod.onRuntimeInitialized;
            mod.onRuntimeInitialized = () => {
              previous?.();
              res();
            };
            setTimeout(res, 4000);
          });
          if (mod?.Mat) {
            resolve(mod);
            return;
          }
        }
        reject(new Error("Could not initialize OpenCV"));
      } catch (error) {
        reject(error instanceof Error ? error : new Error("OpenCV failed to load"));
      }
    };

    const existing = (window as unknown as { cv?: any }).cv;
    const scriptId = "papersynth-opencv";
    if (existing || document.getElementById(scriptId)) {
      if (existing) {
        void finish();
      } else {
        const wait = () => {
          if ((window as unknown as { cv?: any }).cv) void finish();
          else setTimeout(wait, 60);
        };
        wait();
      }
      return;
    }

    const script = document.createElement("script");
    script.id = scriptId;
    script.src = "/vendor/opencv.js";
    script.async = true;
    script.onload = () => void finish();
    script.onerror = () => reject(new Error("Could not load OpenCV.js"));
    document.head.appendChild(script);
  });

  cvPromise.catch(() => {
    cvPromise = null;
  });

  return cvPromise;
}

/** Draws an image or video frame into a canvas capped at maxDim on the long side. */
export function prepareCanvas(
  source: CanvasImageSource & { width?: number; height?: number },
  width: number,
  height: number,
  maxDim = 1600,
): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is not available");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not open the image"));
    img.src = src;
  });
}

interface Candidate {
  quad: Quad;
  areaRatio: number;
  aspect: number;
  coverage: number;
  inkFraction: number;
  aspectScore: number;
  score: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function quadSides(quad: Quad): { width: number; height: number } {
  const [tl, tr, br, bl] = quad;
  const top = distanceBetween(tl, tr);
  const right = distanceBetween(tr, br);
  const bottom = distanceBetween(br, bl);
  const left = distanceBetween(bl, tl);
  return {
    width: (top + bottom) / 2,
    height: (left + right) / 2,
  };
}

function quadArea(quad: Quad): number {
  let area = 0;
  for (let i = 0; i < 4; i += 1) {
    const current = quad[i];
    const next = quad[(i + 1) % 4];
    area += current.x * next.y - next.x * current.y;
  }
  return Math.abs(area) / 2;
}

function isConvexQuad(quad: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    const c = quad[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    const current = Math.sign(cross);
    if (sign === 0) sign = current;
    else if (current !== sign) return false;
  }
  return true;
}

/** Fraction of sampled edge points that have ink within `radius` pixels. */
function edgeCoverage(
  maskData: Uint8Array,
  width: number,
  height: number,
  quad: Quad,
  radius: number,
): number {
  const [tl, tr, br, bl] = quad;
  const edges: Array<[Point, Point]> = [
    [tl, tr],
    [tr, br],
    [br, bl],
    [bl, tl],
  ];
  const samples = 56;
  let total = 0;
  let hits = 0;

  for (const [from, to] of edges) {
    let edgeHits = 0;
    for (let i = 1; i < samples; i += 1) {
      const t = i / samples;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      let found = false;
      for (let dy = -radius; dy <= radius && !found; dy += 1) {
        const yy = Math.round(y) + dy;
        if (yy < 0 || yy >= height) continue;
        const rowOffset = yy * width;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const xx = Math.round(x) + dx;
          if (xx < 0 || xx >= width) continue;
          if (maskData[rowOffset + xx]) {
            found = true;
            break;
          }
        }
      }
      if (found) {
        hits += 1;
        edgeHits += 1;
      }
      total += 1;
    }
    if (edgeHits < samples * 0.5) return hits / Math.max(1, total);
  }
  return hits / Math.max(1, total);
}

function findProfilePeak(
  profile: Float32Array,
  start: number,
  end: number,
  minValue: number,
): { position: number; value: number } | null {
  const from = Math.max(0, start);
  const to = Math.min(profile.length, end);
  let best = -1;
  let bestValue = 0;
  for (let i = from; i < to; i += 1) {
    if (profile[i] > bestValue) {
      bestValue = profile[i];
      best = i;
    }
  }
  if (best < 0 || bestValue < minValue) return null;

  let weighted = 0;
  let weights = 0;
  for (let i = Math.max(from, best - 4); i <= Math.min(to - 1, best + 4); i += 1) {
    if (profile[i] >= bestValue * 0.5) {
      weighted += profile[i] * i;
      weights += profile[i];
    }
  }
  return { position: weighted / Math.max(1e-6, weights), value: bestValue };
}

/**
 * The printable template puts its header row (column numbers) and the voice
 * label column inside the outer table border. Hand-drawn grids keep labels
 * outside the border, so this only crops when a full-width line near the top
 * AND a full-height line near the left edge are both present.
 */
function trimPrintedTemplateFrame(
  cv: CvModule,
  canvas: HTMLCanvasElement,
  quad: Quad,
): { quad: Quad; template: boolean } {
  const { width, height } = quadSides(quad);
  if (width < 80 || height < 40) return { quad, template: false };

  const aspect = width / Math.max(1, height);
  if (aspect < 0.4 || aspect > 9) return { quad, template: false };

  const normalizedWidth = 800;
  const normalizedHeight = Math.max(80, Math.min(1400, Math.round(normalizedWidth / aspect)));
  let src: any = null;
  let warped: any = null;
  let gray: any = null;
  let blurred: any = null;
  let binary: any = null;
  let srcQuad: any = null;
  let dstQuad: any = null;
  let transform: any = null;

  try {
    const [tl, tr, br, bl] = quad;
    src = cv.imread(canvas);
    srcQuad = cv.matFromArray(4, 1, cv.CV_32FC2, [
      tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y,
    ]);
    dstQuad = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0, 0, normalizedWidth, 0, normalizedWidth, normalizedHeight, 0, normalizedHeight,
    ]);
    transform = cv.getPerspectiveTransform(srcQuad, dstQuad);
    warped = new cv.Mat();
    cv.warpPerspective(
      src,
      warped,
      transform,
      new cv.Size(normalizedWidth, normalizedHeight),
      cv.INTER_LINEAR,
      cv.BORDER_REPLICATE,
    );
    gray = new cv.Mat();
    cv.cvtColor(warped, gray, cv.COLOR_RGBA2GRAY);
    blurred = new cv.Mat();
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    binary = new cv.Mat();
    const block = Math.max(21, Math.round(normalizedWidth * 0.04) | 1);
    cv.adaptiveThreshold(
      blurred,
      binary,
      255,
      cv.ADAPTIVE_THRESH_GAUSSIAN_C,
      cv.THRESH_BINARY_INV,
      block,
      9,
    );
    const data = binary.data as Uint8Array;

    const xStart = Math.round(normalizedWidth * 0.05);
    const xEnd = Math.round(normalizedWidth * 0.95);
    const rowProfile = new Float32Array(normalizedHeight);
    for (let y = 0; y < normalizedHeight; y += 1) {
      let dark = 0;
      const rowOffset = y * normalizedWidth;
      for (let x = xStart; x < xEnd; x += 1) {
        if (data[rowOffset + x]) dark += 1;
      }
      rowProfile[y] = dark / Math.max(1, xEnd - xStart);
    }

    const headerPeak = findProfilePeak(
      rowProfile,
      Math.round(normalizedHeight * 0.03),
      Math.round(normalizedHeight * 0.115),
      0.5,
    );
    if (!headerPeak) return { quad, template: false };
    const headerFraction = headerPeak.position / normalizedHeight;

    const columnProfile = new Float32Array(normalizedWidth);
    const yStart = Math.max(0, Math.round(headerPeak.position + normalizedHeight * 0.02));
    const yEnd = Math.round(normalizedHeight * 0.985);
    for (let x = 0; x < normalizedWidth; x += 1) {
      let dark = 0;
      for (let y = yStart; y < yEnd; y += 1) {
        if (data[y * normalizedWidth + x]) dark += 1;
      }
      columnProfile[x] = dark / Math.max(1, yEnd - yStart);
    }

    const labelPeak = findProfilePeak(
      columnProfile,
      Math.round(normalizedWidth * 0.045),
      Math.round(normalizedWidth * 0.14),
      0.5,
    );
    if (!labelPeak) return { quad, template: false };
    const labelFraction = labelPeak.position / normalizedWidth;

    if (headerFraction < 0.03 || headerFraction > 0.13) return { quad, template: false };
    if (labelFraction < 0.04 || labelFraction > 0.16) return { quad, template: false };

    const homography = homographyFromUnitQuad(quad);
    if (!homography) return { quad, template: false };
    const cropped: Quad = [
      applyHomography(homography, labelFraction, headerFraction),
      applyHomography(homography, 1, headerFraction),
      applyHomography(homography, 1, 1),
      applyHomography(homography, labelFraction, 1),
    ];
    if (!cropped.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) {
      return { quad, template: false };
    }
    return { quad: cropped, template: true };
  } catch {
    return { quad, template: false };
  } finally {
    for (const mat of [src, warped, gray, blurred, binary, srcQuad, dstQuad, transform]) {
      try {
        mat?.delete?.();
      } catch {
        // Ignore cleanup failures.
      }
    }
  }
}

export interface GridDetection {
  /** Quad around the 8 × steps cell area (labels outside the border). */
  quad: Quad;
  /** True when a printed-template frame (header row + voice labels) was cropped. */
  template: boolean;
}

/**
 * Finds the hand-drawn or printed sequencer frame automatically. The frame is
 * a closed quadrilateral of dark ink; the best candidate is the large
 * landscape quad whose four sides are actually drawn with ink.
 */
interface CandidateOptions {
  minAreaRatio: number;
  maxAreaRatio: number;
  minShortestSide: number;
  minAspect: number;
  maxAspect: number;
  minCoverage: number;
}

function collectGridCandidates(
  cv: CvModule,
  canvas: HTMLCanvasElement,
  options: CandidateOptions,
): Candidate[] | null {
  const originalWidth = canvas.width;
  const originalHeight = canvas.height;
  if (originalWidth < 40 || originalHeight < 40) return null;

  const maxDim = 1200;
  const scale = Math.min(1, maxDim / Math.max(originalWidth, originalHeight));
  const w = Math.max(1, Math.round(originalWidth * scale));
  const h = Math.max(1, Math.round(originalHeight * scale));
  const imageArea = w * h;

  const candidates: Candidate[] = [];

  let src0: any = null;
  let src: any = null;
  let gray: any = null;
  let background: any = null;
  let paper: any = null;
  let paperMask: any = null;
  let inkStrong: any = null;
  let inkSoft: any = null;
  let coverage: any = null;
  let blurred: any = null;
  const adaptiveVariants: any[] = [];

  try {
    src0 = cv.imread(canvas);
    if (scale < 1) {
      src = new cv.Mat();
      cv.resize(src0, src, new cv.Size(w, h), 0, 0, cv.INTER_AREA);
    } else {
      src = src0.clone();
    }

    gray = new cv.Mat();
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    const grayData = gray.data as Uint8Array;

    // Paper brightness and a blurred background estimate for uneven light.
    const hist = new Uint32Array(256);
    for (let i = 0; i < grayData.length; i += 1) hist[grayData[i]] += 1;
    const paperPercentile = percentileFromHistogram(hist, 0.85);

    background = new cv.Mat();
    const backgroundKernel = Math.max(31, Math.round(Math.min(w, h) * 0.07) | 1);
    cv.blur(
      gray,
      background,
      new cv.Size(backgroundKernel, backgroundKernel),
      new cv.Point(-1, -1),
      cv.BORDER_REPLICATE,
    );

    // The page itself is the largest connected bright region. It lets us
    // ignore a dark desk, page edges and the notebook's printed border.
    paper = new cv.Mat();
    cv.threshold(gray, paper, Math.max(45, paperPercentile * 0.34), 255, cv.THRESH_BINARY);
    paperMask = cv.Mat.zeros(h, w, cv.CV_8UC1);
    {
      const contours = new cv.MatVector();
      const hierarchy = new cv.Mat();
      cv.findContours(paper, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      let largest = -1;
      let largestArea = 0;
      for (let i = 0; i < contours.size(); i += 1) {
        const contour = contours.get(i);
        const area = cv.contourArea(contour);
        if (area > largestArea) {
          largestArea = area;
          largest = i;
        }
        contour.delete();
      }
      if (largest >= 0) {
        cv.drawContours(paperMask, contours, largest, new cv.Scalar(255), cv.FILLED);
      }
      contours.delete();
      hierarchy.delete();
    }
    paper.delete();
    paper = null;

    const paperRatio = cv.countNonZero(paperMask) / imageArea;
    if (paperRatio <= 0.15) {
      paperMask.setTo(new cv.Scalar(255));
    } else {
      const erodeSize = Math.max(3, Math.round(Math.min(w, h) * 0.02) | 1);
      const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(erodeSize, erodeSize));
      cv.erode(paperMask, paperMask, kernel);
      kernel.delete();
    }

    const backgroundData = background.data as Uint8Array;
    const paperData = paperMask.data as Uint8Array;
    const inkCap = paperPercentile * 0.86;
    const closeSize = Math.max(3, Math.round(Math.min(w, h) * 0.007) | 1);

    const buildInk = (ratio: number): any => {
      const ink = cv.Mat.zeros(h, w, cv.CV_8UC1);
      const inkData = ink.data as Uint8Array;
      for (let i = 0; i < grayData.length; i += 1) {
        if (
          paperData[i] &&
          grayData[i] < backgroundData[i] * ratio &&
          grayData[i] < inkCap
        ) {
          inkData[i] = 255;
        }
      }
      const kernel = cv.getStructuringElement(
        cv.MORPH_RECT,
        new cv.Size(closeSize, closeSize),
      );
      cv.morphologyEx(ink, ink, cv.MORPH_CLOSE, kernel);
      kernel.delete();
      return ink;
    };

    inkStrong = buildInk(0.76);
    inkSoft = buildInk(0.84);

    // Extra adaptive masks rescue faint or blurred pen/pencil photos.
    blurred = new cv.Mat();
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    for (const config of [
      { block: 41, c: 10, close: 5 },
      { block: 61, c: 9, close: 7 },
    ]) {
      const binary = new cv.Mat();
      const closed = new cv.Mat();
      const kernel = cv.getStructuringElement(
        cv.MORPH_RECT,
        new cv.Size(config.close, config.close),
      );
      cv.adaptiveThreshold(
        blurred,
        binary,
        255,
        cv.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv.THRESH_BINARY_INV,
        config.block,
        config.c,
      );
      cv.morphologyEx(binary, closed, cv.MORPH_CLOSE, kernel);
      kernel.delete();
      binary.delete();
      const data = closed.data as Uint8Array;
      for (let i = 0; i < data.length; i += 1) {
        if (!paperData[i]) data[i] = 0;
      }
      adaptiveVariants.push(closed);
    }

    coverage = new cv.Mat();
    cv.bitwise_or(inkSoft, adaptiveVariants[0], coverage);

    // Slightly larger than a cell corner so blurry or wobbly edges pass.
    const edgeRadius = Math.max(3, Math.round(Math.min(w, h) * 0.01));
    const { minAreaRatio, maxAreaRatio, minShortestSide, minAspect, maxAspect, minCoverage } =
      options;

    const collectFromMask = (mask: any): void => {
      const contours = new cv.MatVector();
      const hierarchy = new cv.Mat();
      cv.findContours(mask, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
      const count = contours.size();

      for (let ci = 0; ci < count; ci += 1) {
        const contour = contours.get(ci);
        try {
          const area = cv.contourArea(contour);
          const sourceAreaRatio = area / imageArea;
          const perimeter = cv.arcLength(contour, true);
          if (sourceAreaRatio < minAreaRatio || sourceAreaRatio > 0.985 || perimeter < 110) {
            continue;
          }

          const shapes: Array<{ quad: Quad; kind: string }> = [];
          const tryApprox = (source: any): void => {
            for (const eps of [0.012, 0.018, 0.025, 0.035, 0.05, 0.075]) {
              const approx = new cv.Mat();
              try {
                cv.approxPolyDP(source, approx, eps * perimeter, true);
                if (approx.rows === 4 && cv.isContourConvex(approx)) {
                  const data = approx.data32S as Int32Array;
                  const points: Point[] = [];
                  for (let i = 0; i < 4; i += 1) {
                    points.push({ x: data[i * 2], y: data[i * 2 + 1] });
                  }
                  const quad = orderCorners(points);
                  if (isConvexQuad(quad)) shapes.push({ quad, kind: "contour" });
                  break;
                }
              } finally {
                approx.delete();
              }
            }
          };

          tryApprox(contour);
          const hull = new cv.Mat();
          try {
            cv.convexHull(contour, hull);
            tryApprox(hull);
          } finally {
            hull.delete();
          }

          for (const shape of shapes) {
            const quad = shape.quad;
            const sides = quadSides(quad);
            const shortest = Math.min(
              distanceBetween(quad[0], quad[1]),
              distanceBetween(quad[1], quad[2]),
              distanceBetween(quad[2], quad[3]),
              distanceBetween(quad[3], quad[0]),
            );
            if (shortest < minShortestSide) continue;
            const aspect = sides.width / Math.max(1, sides.height);
            if (aspect < minAspect || aspect > maxAspect) continue;

            const areaRatio = quadArea(quad) / imageArea;
            if (areaRatio < minAreaRatio || areaRatio > maxAreaRatio) continue;

            const cov = edgeCoverage(coverage.data as Uint8Array, w, h, quad, edgeRadius);
            if (cov < minCoverage) continue;

            const poly = cv.Mat.zeros(h, w, cv.CV_8UC1);
            const polyMat = cv.matFromArray(
              4,
              1,
              cv.CV_32SC2,
              quad.flatMap((p) => [Math.round(p.x), Math.round(p.y)]),
            );
            try {
              cv.fillConvexPoly(poly, polyMat, new cv.Scalar(255));
              const polyData = poly.data as Uint8Array;
              const inkData = inkSoft.data as Uint8Array;
              let inside = 0;
              let inked = 0;
              for (let i = 0; i < polyData.length; i += 3) {
                if (polyData[i]) {
                  inside += 1;
                  if (inkData[i]) inked += 1;
                }
              }
              const inkFraction = inside > 0 ? inked / inside : 0;
              if (inkFraction > 0.68 || inkFraction < 0.008) continue;
              candidates.push({
                quad,
                areaRatio,
                aspect,
                coverage: cov,
                inkFraction,
                aspectScore: 0,
                score: 0,
              });
            } finally {
              poly.delete();
              polyMat.delete();
            }
          }
        } finally {
          contour.delete();
        }
      }
      contours.delete();
      hierarchy.delete();
    };

    collectFromMask(inkStrong);
    collectFromMask(inkSoft);
    collectFromMask(adaptiveVariants[0]);
    collectFromMask(adaptiveVariants[1]);
  } catch {
    return null;
  } finally {
    for (const mat of [
      src0,
      src,
      gray,
      background,
      paper,
      paperMask,
      inkStrong,
      inkSoft,
      coverage,
      blurred,
      ...adaptiveVariants,
    ]) {
      try {
        mat?.delete?.();
      } catch {
        // Ignore cleanup failures.
      }
    }
  }

  if (candidates.length === 0) return candidates;

  const invScale = 1 / scale;
  return candidates.map((candidate) => ({
    ...candidate,
    quad: candidate.quad.map((p) => ({
      x: Math.min(originalWidth, Math.max(0, p.x * invScale)),
      y: Math.min(originalHeight, Math.max(0, p.y * invScale)),
    })) as Quad,
  }));
}

function rankGridCandidates(candidates: Candidate[], expectedSteps: number): Candidate[] {
  // The grid is always landscape (steps / 8, or steps / 9 for templates whose
  // header row sits inside the frame). Accept any supported step count so the
  // detector does not depend on the currently selected value.
  const stepOptions = Array.from(
    new Set(
      [expectedSteps, 16, 32, 48, 64].map((value) =>
        Math.min(64, Math.max(4, Math.round(value / 4) * 4)),
      ),
    ),
  );
  const expectedAspects: number[] = [];
  for (const steps of stepOptions) {
    expectedAspects.push(steps / 8, steps / 9);
  }

  const bestByQuad = new Map<string, Candidate>();
  for (const candidate of candidates) {
    let aspectScore = 0;
    for (const expected of expectedAspects) {
      const distance = Math.abs(Math.log(candidate.aspect / expected));
      aspectScore = Math.max(
        aspectScore,
        Math.exp(-0.5 * Math.pow(distance / 0.5, 2)),
      );
    }
    const areaScore = Math.pow(candidate.areaRatio, 0.3);
    const scored: Candidate = {
      ...candidate,
      aspectScore,
      score: areaScore * (0.08 + 0.92 * aspectScore) * (0.75 + 0.25 * candidate.coverage),
    };
    const key = candidate.quad
      .map((p) => `${Math.round(p.x / 8)},${Math.round(p.y / 8)}`)
      .join("|");
    const existing = bestByQuad.get(key);
    if (!existing || scored.score > existing.score) bestByQuad.set(key, scored);
  }
  return Array.from(bestByQuad.values()).sort((a, b) => b.score - a.score);
}

function quadBounds(quad: Quad): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of quad) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}

/** Intersection over the smaller quad's bounding box (1 = fully nested). */
function quadOverlapRatio(a: Quad, b: Quad): number {
  const ba = quadBounds(a);
  const bb = quadBounds(b);
  const ix = Math.max(0, Math.min(ba.x1, bb.x1) - Math.max(ba.x0, bb.x0));
  const iy = Math.max(0, Math.min(ba.y1, bb.y1) - Math.max(ba.y0, bb.y0));
  const areaA = Math.max(1, (ba.x1 - ba.x0) * (ba.y1 - ba.y0));
  const areaB = Math.max(1, (bb.x1 - bb.x0) * (bb.y1 - bb.y0));
  return (ix * iy) / Math.min(areaA, areaB);
}

function multiGridAspectScore(aspect: number, expectedSteps: number): number {
  const options = Array.from(
    new Set(
      [expectedSteps, 16, 32, 48, 64].map((value) =>
        Math.min(64, Math.max(4, Math.round(value / 4) * 4)),
      ),
    ),
  );
  let best = 0;
  for (const steps of options) {
    const distance = Math.abs(Math.log(aspect / (steps / 8)));
    best = Math.max(best, Math.exp(-0.5 * Math.pow(distance / 0.3, 2)));
  }
  return best;
}

export function detectGrid(
  cv: CvModule,
  canvas: HTMLCanvasElement,
  expectedSteps = 16,
): GridDetection | null {
  const candidates = collectGridCandidates(cv, canvas, {
    minAreaRatio: 0.025,
    maxAreaRatio: 0.985,
    minShortestSide: 45,
    minAspect: 0.9,
    maxAspect: 8.6,
    minCoverage: 0.8,
  });
  if (!candidates || candidates.length === 0) return null;

  const ranked = rankGridCandidates(candidates, expectedSteps);
  const best = ranked[0];
  if (!best) return null;

  return trimPrintedTemplateFrame(cv, canvas, best.quad);
}

/**
 * Finds every separate grid on a page (used by the song scanner: the grids are
 * ordered top-to-bottom and become patterns A, B, C …). Returns the cell-area
 * quads; single-grid pages simply yield one entry.
 */
export function detectGrids(
  cv: CvModule,
  canvas: HTMLCanvasElement,
  expectedSteps = 16,
): GridDetection[] {
  const candidates = collectGridCandidates(cv, canvas, {
    minAreaRatio: 0.0025,
    maxAreaRatio: 0.42,
    minShortestSide: 32,
    minAspect: 1.05,
    maxAspect: 8.6,
    minCoverage: 0.78,
  });
  if (!candidates || candidates.length === 0) return [];

  const ranked = rankGridCandidates(candidates, expectedSteps);
  const accepted: Candidate[] = [];
  for (const candidate of ranked) {
    const aspectFit = multiGridAspectScore(candidate.aspect, expectedSteps);
    if (aspectFit < 0.32) continue;
    if (candidate.inkFraction < 0.012 || candidate.inkFraction > 0.68) continue;
    if (accepted.some((other) => quadOverlapRatio(other.quad, candidate.quad) > 0.5)) {
      continue;
    }
    accepted.push(candidate);
    if (accepted.length >= 8) break;
  }

  // Tiny quads (letters in the handwritten config, corner marks, small doodles)
  // are not song patterns. Keep grids that are comparable in size to the
  // largest one found on the page.
  const largestArea = accepted.reduce(
    (max, candidate) => Math.max(max, candidate.areaRatio),
    0,
  );
  const minComparableArea = Math.max(0.006, largestArea * 0.12);
  const grids = accepted.filter((candidate) => candidate.areaRatio >= minComparableArea);

  // A page with a single large grid is the live scanner's job; let it fall
  // through instead of returning a marginal small quad.
  if (grids.length === 1 && grids[0].areaRatio > 0.42) return [];

  return grids
    .sort((a, b) => quadMedianY(a.quad) - quadMedianY(b.quad))
    .map((candidate) => ({
      quad: candidate.quad,
      template: false,
    }));
}

export function detectGridQuad(
  cv: CvModule,
  canvas: HTMLCanvasElement,
  expectedSteps = 16,
): Quad | null {
  return detectGrid(cv, canvas, expectedSteps)?.quad ?? null;
}

export interface ExtractionResult {
  pattern: boolean[][];
  scores: number[][];
  threshold: number;
}

function percentileFromHistogram(hist: Uint32Array, ratio: number): number {
  let total = 0;
  for (let i = 0; i < hist.length; i += 1) total += hist[i];
  if (total === 0) return 255;
  const target = total * ratio;
  let running = 0;
  for (let i = 0; i < hist.length; i += 1) {
    running += hist[i];
    if (running >= target) return i;
  }
  return hist.length - 1;
}

/**
 * Warps the grid described by `quad` to a flat image and measures ink darkness
 * in the centre of every cell relative to the local paper brightness. Using a
 * per-cell paper reference keeps shadows and uneven lighting from turning
 * empty cells into active ones.
 */
export function extractPatternFromGrid(
  cv: CvModule,
  canvas: HTMLCanvasElement,
  quad: Quad,
  rows: number,
  cols: number,
): ExtractionResult | null {
  const [tl, tr, br, bl] = quad;
  if (![tl, tr, br, bl].every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) {
    return null;
  }

  const top = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const bottom = Math.hypot(br.x - bl.x, br.y - bl.y);
  const left = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const right = Math.hypot(br.x - tr.x, br.y - tr.y);
  if (Math.min(top, bottom, left, right) < 30) return null;

  const cell = 64;
  const outW = cols * cell;
  const outH = rows * cell;

  const src = cv.imread(canvas);
  const srcQuad = cv.matFromArray(4, 1, cv.CV_32FC2, [
    tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y,
  ]);
  const dstQuad = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, outW, 0, outW, outH, 0, outH]);
  const transform = cv.getPerspectiveTransform(srcQuad, dstQuad);
  const warped = new cv.Mat();
  const gray = new cv.Mat();

  try {
    cv.warpPerspective(
      src,
      warped,
      transform,
      new cv.Size(outW, outH),
      cv.INTER_LINEAR,
      cv.BORDER_REPLICATE,
    );
    cv.cvtColor(warped, gray, cv.COLOR_RGBA2GRAY);
    const data = gray.data as Uint8Array;
    const width = gray.cols;
    const height = gray.rows;

    // Interior of a cell that we sample: skip the border where grid lines live.
    const margin = 0.26;
    const start = Math.round(cell * margin);
    const end = Math.round(cell * (1 - margin));
    // A window wider than the cell gathers bright paper around marker fills.
    const pad = Math.round(cell * 0.55);

    const scores: number[][] = [];
    for (let r = 0; r < rows; r += 1) {
      const scoreRow: number[] = [];
      for (let c = 0; c < cols; c += 1) {
        const x0 = c * cell;
        const y0 = r * cell;

        // Local paper brightness = 88th percentile around the cell.
        const hist = new Uint32Array(256);
        const wx0 = Math.max(0, x0 - pad);
        const wy0 = Math.max(0, y0 - pad);
        const wx1 = Math.min(width, x0 + cell + pad);
        const wy1 = Math.min(height, y0 + cell + pad);
        for (let y = wy0; y < wy1; y += 2) {
          const rowOffset = y * width;
          for (let x = wx0; x < wx1; x += 2) {
            hist[data[rowOffset + x]] += 1;
          }
        }
        const paper = Math.max(40, percentileFromHistogram(hist, 0.88));

        let sum = 0;
        let count = 0;
        for (let y = y0 + start; y < y0 + end; y += 1) {
          const rowOffset = y * width;
          for (let x = x0 + start; x < x0 + end; x += 1) {
            const value = data[rowOffset + x];
            const darkness = (paper - value) / paper;
            if (darkness > 0.08) sum += Math.min(1, darkness);
            count += 1;
          }
        }
        scoreRow.push(count > 0 ? sum / count : 0);
      }
      scores.push(scoreRow);
    }

    const flat = scores.flat().sort((a, b) => a - b);
    const n = flat.length;
    let threshold = 0.16;
    let bestVariance = -1;

    if (n > 1) {
      let prefix = 0;
      const totalSum = flat.reduce((acc, v) => acc + v, 0);
      for (let i = 1; i < n; i += 1) {
        prefix += flat[i - 1];
        const candidateThreshold = (flat[i - 1] + flat[i]) / 2;
        if (candidateThreshold < 0.1 || candidateThreshold > 0.55) continue;
        if (flat[i] - flat[i - 1] < 0.06) continue;
        const meanLow = prefix / i;
        const meanHigh = (totalSum - prefix) / (n - i);
        const variance = (i / n) * (1 - i / n) * Math.pow(meanHigh - meanLow, 2);
        if (variance > bestVariance) {
          bestVariance = variance;
          threshold = candidateThreshold;
        }
      }
    }

    const pattern = scores.map((row) => row.map((score) => score > threshold));
    return { pattern, scores, threshold };
  } finally {
    src.delete();
    srcQuad.delete();
    dstQuad.delete();
    transform.delete();
    warped.delete();
    gray.delete();
  }
}

/**
 * Warps the area above the grid (labels + handwritten config) into a clean
 * 1600x420 strip suitable for OCR.
 */
export function warpHeaderStrip(
  cv: CvModule,
  canvas: HTMLCanvasElement,
  quad: Quad,
): HTMLCanvasElement | null {
  const [tl, tr, br, bl] = quad;
  const up = 0.48;
  const out = 0.07;

  const htl: Point = {
    x: tl.x + (tl.x - bl.x) * up + (tl.x - tr.x) * out,
    y: tl.y + (tl.y - bl.y) * up + (tl.y - tr.y) * out,
  };
  const htr: Point = {
    x: tr.x + (tr.x - br.x) * up + (tr.x - tl.x) * out,
    y: tr.y + (tr.y - br.y) * up + (tr.y - tl.y) * out,
  };
  const hbl: Point = {
    x: tl.x + (tl.x - tr.x) * out,
    y: tl.y + (tl.y - tr.y) * out,
  };
  const hbr: Point = {
    x: tr.x + (tr.x - tl.x) * out,
    y: tr.y + (tr.y - tl.y) * out,
  };

  if (
    Math.min(htl.y, htr.y, hbl.y, hbr.y) < -canvas.height ||
    Math.max(hbl.y, hbr.y) <= 0
  ) {
    return null;
  }

  const outW = 1600;
  const outH = 420;
  const src = cv.imread(canvas);
  const srcQuad = cv.matFromArray(4, 1, cv.CV_32FC2, [
    htl.x, htl.y, htr.x, htr.y, hbr.x, hbr.y, hbl.x, hbl.y,
  ]);
  const dstQuad = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, outW, 0, outW, outH, 0, outH]);
  const transform = cv.getPerspectiveTransform(srcQuad, dstQuad);
  const warped = new cv.Mat();
  const output = document.createElement("canvas");
  output.width = outW;
  output.height = outH;

  try {
    cv.warpPerspective(
      src,
      warped,
      transform,
      new cv.Size(outW, outH),
      cv.INTER_LINEAR,
      cv.BORDER_CONSTANT,
      new cv.Scalar(244, 241, 232, 255),
    );
    cv.imshow(output, warped);
    return output;
  } catch {
    return null;
  } finally {
    src.delete();
    srcQuad.delete();
    dstQuad.delete();
    transform.delete();
    warped.delete();
  }
}

export function gridStats(result: ExtractionResult): { active: number; threshold: number } {
  const active = result.pattern.reduce(
    (sum, row) => sum + row.filter(Boolean).length,
    0,
  );
  return { active, threshold: result.threshold };
}

export function quadMedianY(quad: Quad): number {
  return median(quad.map((p) => p.y));
}
