/**
 * Generates public/demo-page.png — a shareable "photo" of a notebook page with
 * a hand-drawn beat and handwritten config. Run with: node scripts/generate-demo-page.mjs
 */
import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const W = 1600;
const H = 1200;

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
const rand = mulberry32(20261221);
const jitter = (amount) => (rand() * 2 - 1) * amount;

const TRACKS = ["KICK", "SNARE", "CLAP", "HAT", "OPEN", "RIM", "TOM", "DUST"];
const PATTERN = [
  [0, 10],
  [4, 12],
  [4, 7, 12],
  [0, 2, 3, 6, 8, 10, 14],
  [6, 14],
  [5, 9, 15],
  [11],
  [0, 8],
];

const GRID_X = 206;
const GRID_Y = 372;
const CELL = 76;
const COLS = 16;
const ROWS = 8;
const INK = "#1d2942";

function handLine(x1, y1, x2, y2, wobble = 1.5) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const segments = Math.max(2, Math.round(len / 95));
  let d = `M ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  for (let i = 1; i <= segments; i += 1) {
    const t = i / segments;
    const px = x1 + dx * t + (i === segments ? 0 : jitter(wobble));
    const py = y1 + dy * t + (i === segments ? 0 : jitter(wobble));
    d += ` Q ${(x1 + dx * (t - 0.5 / segments) + jitter(wobble * 1.2)).toFixed(1)} ${(
      y1 +
      dy * (t - 0.5 / segments) +
      jitter(wobble * 1.2)
    ).toFixed(1)} ${px.toFixed(1)} ${py.toFixed(1)}`;
  }
  return d;
}

function buildGrid() {
  let lines = "";
  for (let c = 0; c <= COLS; c += 1) {
    const x = GRID_X + c * CELL;
    const outer = c === 0 || c === COLS;
    lines += `<path d="${handLine(x + jitter(0.8), GRID_Y + jitter(1), x + jitter(0.8), GRID_Y + ROWS * CELL + jitter(1), outer ? 2 : 1.5)}" />`;
  }
  for (let r = 0; r <= ROWS; r += 1) {
    const y = GRID_Y + r * CELL;
    const outer = r === 0 || r === ROWS;
    lines += `<path d="${handLine(GRID_X + jitter(1), y + jitter(0.8), GRID_X + COLS * CELL + jitter(1), y + jitter(0.8), outer ? 2 : 1.5)}" />`;
  }
  // A second, slightly offset pass on the outer border for a marker-drawn feel.
  const outer2 = `<path d="${handLine(GRID_X - 3, GRID_Y - 2, GRID_X + COLS * CELL + 3, GRID_Y - 2, 2)}" />
    <path d="${handLine(GRID_X - 3, GRID_Y + ROWS * CELL + 3, GRID_X + COLS * CELL + 3, GRID_Y + ROWS * CELL + 3, 2)}" />
    <path d="${handLine(GRID_X - 3, GRID_Y - 2, GRID_X - 3, GRID_Y + ROWS * CELL + 3, 2)}" />
    <path d="${handLine(GRID_X + COLS * CELL + 3, GRID_Y - 2, GRID_X + COLS * CELL + 3, GRID_Y + ROWS * CELL + 3, 2)}" />`;

  return `
    <g fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round" opacity="0.93">
      <g stroke-width="2.8">${lines}</g>
      <g stroke-width="1.5" opacity="0.55">${outer2}</g>
    </g>`;
}

function buildFills() {
  let fills = "";
  PATTERN.forEach((steps, row) => {
    for (const step of steps) {
      const cx = GRID_X + step * CELL;
      const cy = GRID_Y + row * CELL;
      const padX = 10 + jitter(2);
      const padY = 9 + jitter(1.5);
      const x = cx + padX;
      const y = cy + padY;
      const w = CELL - padX * 2 + jitter(2);
      const h = CELL - padY * 2 + jitter(2);
      const radius = 9 + jitter(2.5);
      // Marker fill: a solid core plus a couple of dry-marker streaks.
      fills += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${radius.toFixed(1)}" fill="${INK}" opacity="0.9" transform="rotate(${jitter(2.2).toFixed(2)} ${(x + w / 2).toFixed(1)} ${(y + h / 2).toFixed(1)})"/>`;
      for (let k = 0; k < 2; k += 1) {
        const sy = y + h * (0.3 + k * 0.35) + jitter(4);
        fills += `<path d="${handLine(x - 2 + jitter(2), sy, x + w + 2 + jitter(2), sy + jitter(5), 1.8)}" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round" opacity="0.82"/>`;
      }
    }
  });
  return `<g>${fills}</g>`;
}

function buildLabels() {
  return TRACKS.map((name, index) => {
    const y = GRID_Y + index * CELL + CELL / 2 + 5;
    return `<text x="${GRID_X - 20}" y="${y}" text-anchor="end" font-family="Helvetica Neue, Arial, sans-serif" font-size="17" font-weight="600" letter-spacing="2.2" fill="#5f6a7b">${name}</text>`;
  }).join("");
}

function buildHeader() {
  const fields = [
    { label: "BPM", value: "092", x: GRID_X - 4, labelX: GRID_X + 2, width: 220 },
    { label: "SWING", value: "56", x: GRID_X + 282, labelX: GRID_X + 288, width: 190 },
    { label: "STEPS", value: "16", x: GRID_X + 548, labelX: GRID_X + 554, width: 190 },
    { label: "PATCH", value: "A", x: GRID_X + 814, labelX: GRID_X + 820, width: 190 },
  ];
  return fields
    .map(
      (f) => `
      <g>
        <text x="${f.labelX}" y="152" font-family="Helvetica Neue, Arial, sans-serif" font-size="24" font-weight="600" letter-spacing="5" fill="#6f7785">${f.label}</text>
        <path d="${handLine(f.x, 279, f.x + f.width, 279, 1.2)}" fill="none" stroke="#98a2b0" stroke-width="2" stroke-linecap="round"/>
        <text x="${f.x}" y="258" font-family="Chalkboard SE, Marker Felt, Bradley Hand, cursive" font-size="104" fill="${INK}">${f.value}</text>
      </g>`,
    )
    .join("");
}

function buildNotebookGrid() {
  const lines = [];
  const step = 34;
  for (let x = 70; x <= 1530; x += step) {
    lines.push(`M ${x} 40 L ${x} 1160`);
  }
  for (let y = 40; y <= 1160; y += step) {
    lines.push(`M 70 ${y} L 1530 ${y}`);
  }
  return `<path d="${lines.join(" ")}" fill="none" stroke="#8db7d6" stroke-width="1.15" opacity="0.42"/>`;
}

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="desk" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#26231f"/>
      <stop offset="0.55" stop-color="#1a1815"/>
      <stop offset="1" stop-color="#11100e"/>
    </linearGradient>
    <radialGradient id="lamp" cx="0.42" cy="0.3" r="0.8">
      <stop offset="0" stop-color="#fff2d6" stop-opacity="0.16"/>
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
      <feComponentTransfer in="gray" result="soft">
        <feFuncA type="linear" slope="0.13"/>
      </feComponentTransfer>
      <feBlend in="SourceGraphic" in2="soft" mode="multiply"/>
    </filter>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="130%">
      <feGaussianBlur stdDeviation="22"/>
    </filter>
    <filter id="inkBleed" x="-2%" y="-2%" width="104%" height="104%">
      <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="1" seed="4" result="warp"/>
      <feDisplacementMap in="SourceGraphic" in2="warp" scale="2.2" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="deskNoise" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="7" result="n"/>
      <feColorMatrix in="n" type="saturate" values="0"/>
    </filter>
  </defs>

  <rect width="${W}" height="${H}" fill="url(#desk)"/>
  <rect width="${W}" height="${H}" filter="url(#deskNoise)" opacity="0.07"/>
  <rect width="${W}" height="${H}" fill="url(#lamp)"/>

  <g transform="rotate(-2.3 800 600)">
    <rect x="82" y="62" width="1460" height="1120" rx="8" fill="#000" opacity="0.6" filter="url(#shadow)"/>
    <rect x="70" y="40" width="1460" height="1120" rx="5" fill="url(#paper)" filter="url(#paperNoise)"/>
    ${buildNotebookGrid()}
    <g filter="url(#inkBleed)">
      ${buildHeader()}
      ${buildGrid()}
      ${buildFills()}
      ${buildLabels()}
      <g font-family="Chalkboard SE, Marker Felt, cursive" font-size="30" fill="#7a7f89" opacity="0.75">
        <text x="${GRID_X}" y="1105">paper synth · paper drum machine</text>
      </g>
    </g>
    <!-- Soft page curvature shading -->
    <rect x="70" y="40" width="1460" height="1120" rx="5" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2"/>
    <rect x="70" y="40" width="26" height="1120" fill="#000" opacity="0.035"/>
  </g>
</svg>`;

await mkdir("public", { recursive: true });
await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile("public/demo-page.png");
console.log("Generated public/demo-page.png");
