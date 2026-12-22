/**
 * Generates public/demo-song.png — a notebook page with three hand-drawn
 * patterns 1, 2, 3, a title, config and an arrangement line. Run with:
 * node scripts/generate-demo-song.mjs
 */
import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const W = 1440;
const H = 1180;

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261222);
const jitter = (amount) => (rand() * 2 - 1) * amount;

const TRACKS = ["KICK", "SNARE", "CLAP", "HAT", "OPEN", "RIM", "TOM", "DUST"];
const COLS = 16;
const ROWS = 8;
const CELL = 28;
const GRID_W = COLS * CELL;
const GRID_H = ROWS * CELL;
const GRID_X = 468;
const GRID_YS = [232, 512, 792];
const INK = "#1d2942";

const PATTERNS = {
  A: [
    [0, 4, 8, 12],
    [4, 12],
    [4, 12],
    [0, 2, 4, 6, 8, 10, 12, 14],
    [14],
    [],
    [],
    [0, 8],
  ],
  B: [
    [0, 3, 6, 10, 12],
    [4, 12],
    [],
    [0, 2, 4, 6, 8, 10, 12, 14],
    [6, 14],
    [7, 15],
    [11],
    [4, 11],
  ],
  C: [
    [0, 8],
    [8, 15],
    [4, 12],
    [1, 5, 9, 13],
    [6, 14],
    [],
    [10],
    [0, 8],
  ],
};

function handLine(x1, y1, x2, y2, wobble = 1) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const segments = Math.max(2, Math.round(len / 70));
  let d = `M ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  for (let i = 1; i <= segments; i += 1) {
    const t = i / segments;
    const px = x1 + dx * t + (i === segments ? 0 : jitter(wobble));
    const py = y1 + dy * t + (i === segments ? 0 : jitter(wobble));
    d += ` Q ${(x1 + dx * (t - 0.5 / segments) + jitter(wobble * 1.1)).toFixed(1)} ${(
      y1 +
      dy * (t - 0.5 / segments) +
      jitter(wobble * 1.1)
    ).toFixed(1)} ${px.toFixed(1)} ${py.toFixed(1)}`;
  }
  return d;
}

function buildGrid(gy) {
  let lines = "";
  for (let c = 0; c <= COLS; c += 1) {
    const x = GRID_X + c * CELL;
    const outer = c === 0 || c === COLS;
    lines += `<path d="${handLine(x + jitter(0.5), gy + jitter(0.7), x + jitter(0.5), gy + GRID_H + jitter(0.7), outer ? 1.6 : 0.9)}" />`;
  }
  for (let r = 0; r <= ROWS; r += 1) {
    const y = gy + r * CELL;
    const outer = r === 0 || r === ROWS;
    lines += `<path d="${handLine(GRID_X + jitter(0.7), y + jitter(0.5), GRID_X + GRID_W + jitter(0.7), y + jitter(0.5), outer ? 1.6 : 0.9)}" />`;
  }
  return `<g fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" opacity="0.82">${lines}</g>`;
}

function buildFills(gridY, pattern) {
  let fills = "";
  pattern.forEach((steps, row) => {
    for (const step of steps) {
      const cx = GRID_X + step * CELL;
      const cy = gridY + row * CELL;
      const padX = 4.6 + jitter(0.8);
      const padY = 4.6 + jitter(0.8);
      const x = cx + padX;
      const y = cy + padY;
      const w = CELL - padX * 2 + jitter(1);
      const h = CELL - padY * 2 + jitter(1);
      fills += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${(4 + jitter(1)).toFixed(1)}" fill="${INK}" opacity="0.9" transform="rotate(${jitter(1.8).toFixed(2)} ${(x + w / 2).toFixed(1)} ${(y + h / 2).toFixed(1)})"/>`;
      fills += `<path d="${handLine(x - 1, y + h * 0.45, x + w + 1, y + h * 0.55 + jitter(2), 1.2)}" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" opacity="0.8"/>`;
    }
  });
  return `<g>${fills}</g>`;
}

function buildLabels() {
  const names = Object.keys(PATTERNS);
  let out = "";
  names.forEach((name, index) => {
    const gy = GRID_YS[index];
    const cy = gy + GRID_H / 2;
    out += `<text x="${GRID_X - 82}" y="${cy + 16}" text-anchor="middle" font-family="Chalkboard SE, Marker Felt, Bradley Hand, cursive" font-size="62" font-weight="700" fill="${INK}" transform="rotate(${jitter(3).toFixed(1)} ${GRID_X - 82} ${cy})">${index + 1}</text>`;
    TRACKS.forEach((track, row) => {
      const y = gy + row * CELL + CELL / 2 + 4;
      out += `<text x="${GRID_X - 14}" y="${y}" text-anchor="end" font-family="Helvetica Neue, Arial, sans-serif" font-size="9.5" font-weight="600" letter-spacing="1.1" fill="#66707f">${track}</text>`;
    });
  });
  return out;
}

function buildNotebookGrid() {
  const lines = [];
  const step = 28;
  for (let x = 330; x <= 1370; x += step) lines.push(`M ${x} 40 L ${x} 1140`);
  for (let y = 44; y <= 1140; y += step) lines.push(`M 320 ${y} L 1380 ${y}`);
  return `<path d="${lines.join(" ")}" fill="none" stroke="#8db7d6" stroke-width="1" opacity="0.38"/>`;
}

const gridLayers = Object.values(PATTERNS)
  .map((pattern, index) => {
    const gy = GRID_YS[index];
    return `${buildGrid(gy)}${buildFills(gy, pattern)}`;
  })
  .join("");

const gridText = buildLabels();

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="desk" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#27231f"/>
      <stop offset="0.55" stop-color="#191714"/>
      <stop offset="1" stop-color="#100f0d"/>
    </linearGradient>
    <radialGradient id="lamp" cx="0.45" cy="0.25" r="0.82">
      <stop offset="0" stop-color="#fff2d6" stop-opacity="0.15"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f8f5ec"/>
      <stop offset="0.55" stop-color="#f1ede2"/>
      <stop offset="1" stop-color="#e8e3d5"/>
    </linearGradient>
    <filter id="paperNoise" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" seed="11" result="noise"/>
      <feColorMatrix in="noise" type="saturate" values="0" result="gray"/>
      <feComponentTransfer in="gray" result="soft"><feFuncA type="linear" slope="0.12"/></feComponentTransfer>
      <feBlend in="SourceGraphic" in2="soft" mode="multiply"/>
    </filter>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="130%">
      <feGaussianBlur stdDeviation="20"/>
    </filter>
    <filter id="inkBleed" x="-2%" y="-2%" width="104%" height="104%">
      <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="1" seed="4" result="warp"/>
      <feDisplacementMap in="SourceGraphic" in2="warp" scale="1.8" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="deskNoise" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="7" result="n"/>
      <feColorMatrix in="n" type="saturate" values="0"/>
    </filter>
  </defs>

  <rect width="${W}" height="${H}" fill="url(#desk)"/>
  <rect width="${W}" height="${H}" filter="url(#deskNoise)" opacity="0.07"/>
  <rect width="${W}" height="${H}" fill="url(#lamp)"/>

  <g transform="rotate(-1.2 720 560)">
    <rect x="326" y="42" width="1070" height="1098" rx="8" fill="#000" opacity="0.55" filter="url(#shadow)"/>
    <rect x="312" y="26" width="1070" height="1098" rx="5" fill="url(#paper)" filter="url(#paperNoise)"/>
    ${buildNotebookGrid()}
    <line x1="360" y1="40" x2="360" y2="1118" stroke="#e39a8f" stroke-width="1.3" opacity="0.5"/>
    <g filter="url(#inkBleed)">
      <text x="${GRID_X}" y="106" font-family="Chalkboard SE, Marker Felt, Bradley Hand, cursive" font-size="56" font-weight="700" fill="${INK}">TITLE: TEST</text>
      <text x="${GRID_X}" y="164" font-family="Chalkboard SE, Marker Felt, Bradley Hand, cursive" font-size="34" fill="${INK}">BPM: 110  SWING: 58  STEPS: 16  PATCH: B</text>
      ${gridLayers}
      ${gridText}
      <text x="${GRID_X}" y="1092" font-family="Chalkboard SE, Marker Felt, Bradley Hand, cursive" font-size="42" font-weight="700" fill="${INK}">SONG: 1111231</text>
    </g>
    <rect x="312" y="26" width="1070" height="1098" rx="5" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2"/>
    <rect x="312" y="26" width="22" height="1098" fill="#000" opacity="0.035"/>
  </g>
</svg>`;

await mkdir("public", { recursive: true });
await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile("public/demo-song.png");
console.log("Generated public/demo-song.png");
