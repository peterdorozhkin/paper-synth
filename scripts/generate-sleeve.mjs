import sharp from "sharp";

// Stacked signal traces, printed back to front like contour lines.
let seed = 375;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const noise = Array.from({length: 4096}, random);
function sample(t) {
  const i = Math.floor(t);
  return noise[i % noise.length] * (1 - t + i) + noise[(i + 1) % noise.length] * (t - i);
}
const W = 1800, H = 560;
const layers = [];
for (let row = 0; row < 87; row++) {
  const t = row / 86;
  let d = 'M0 600';
  for (let x = 0; x <= W; x += 2) {
    const peak = (center, width) => Math.exp(-(Math.abs((x-center)/width)**1.25));
    const mass = 315*peak(960-490*t,230) + 171*peak(1370+220*t,180)
      + 123*peak(535+160*t,150) + 82*peak(1730-290*t,160);
    let roughness = 0;
    for (let i=0; i<7; i++) {
      roughness += (sample(100*i+x/105*2**i+2*t+0.12*Math.sin(t*7+i))-.5)*.51*.62**i;
    }
    const y = 375 + 300*t - mass * (1 + roughness) * (1-.66*t) + 14*Math.sin(x/86+t*8);
    d += 'L'+x+' '+y.toFixed(1);
  }
  layers.push(`<path d="${d}L1800 600Z" fill="#101113" stroke="#e2e4df" stroke-opacity="${.48+random()*.5}" stroke-width="${1+random()*1.7}"/>`);
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="560">
<rect width="100%" height="100%" fill="#101113"/>
<circle cx="1195" cy="247" r="189" fill="#ff5429"/>
${layers.join("")}</svg>`;
const pixels = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer();
for(let i=0; i<pixels.length; i+=3) {
  const grain = (random()-.5)*(pixels[i]>100 ? 68 : 23);
  for(let j=i;j<i+3;j++) pixels[j]=Math.max(0,Math.min(255,pixels[j]+grain));
}
await sharp(pixels,{raw:{width:W,height:H,channels:3}}).webp({quality:90}).toFile("public/sleeve.webp");
