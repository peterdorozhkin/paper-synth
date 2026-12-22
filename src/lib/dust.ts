/** Original spectral tom one-shot for the eighth voice. A fast falling
 * fundamental gives it weight, inharmonic FM partials give it a metallic
 * skin, and a tiny double-strike adds an IDM-like rhythmic edge.
 * Pre-render once per kit to avoid extra audio nodes on each step.
 */
export function renderTomFx(sampleRate: number, fundamental: number, decay: number, random = Math.random): Float32Array<ArrayBuffer> {
  const duration = .14 + decay * 2.8;
  const data = new Float32Array(Math.ceil(sampleRate * duration));
  const tau = 2 * Math.PI;
  const fast = 1 - Math.exp(-tau * 3700 / sampleRate);
  const slow = 1 - Math.exp(-tau * 620 / sampleRate);
  let lp = 0, low = 0, phase = 0, peak = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / sampleRate;
    const noise = random() * 2 - 1;
    lp += fast * (noise - lp);
    low += slow * (noise - low);
    const band = lp - low;
    const attack = Math.min(1, t / .0018);
    // Synthetic membrane bends down rapidly, then settles into a pitched tom.
    const frequency = fundamental * (1 + 1.9 * Math.exp(-t / .019) + .24 * Math.exp(-t / .091));
    phase += tau * frequency / sampleRate;
    const envelope = attack * Math.exp(-t / (decay * .63));
    const index = .18 + 2.7 * Math.exp(-t / .047);
    const body = .69 * Math.sin(phase + index * Math.sin(phase * 1.73));
    const resonance = (.19 * Math.sin(phase * 1.57 + .25 * Math.sin(phase * 2.13)) + .12 * Math.sin(phase * 2.08)) * Math.exp(-t / .19);
    const hit = (at: number, width: number, amplitude: number) => t >= at ? amplitude * Math.exp(-(t - at) / width) * Math.min(1, (t - at) / .0008) : 0;
    const stutter = hit(0, .012, 1) + hit(.023, .008, .35) + hit(.051, .009, .18);
    const skin = stutter * (.24 * band + .13 * Math.sin(phase * 4.07 + 1.25 * Math.sin(phase * 2.29)));
    const fade = Math.min(1, (duration - t) / .025);
    data[i] = (envelope * (body + resonance) + skin) * fade;
    peak = Math.max(peak, Math.abs(data[i]));
  }
  const gain = .78 / Math.max(peak, .001);
  for (let i = 0; i < data.length; i++) data[i] *= gain;
  return data;
}
