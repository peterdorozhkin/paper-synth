/** Original one-shot texture: a short broken digital foley hit, three tiny
 * granular repeats, and a resonant, shadowy reverse-like tonal tail. Render
 * it once per kit instead of building several noise/oscillator graphs per hit.
 */
export function renderDustGrain(sampleRate: number, center: number, decay: number, random = Math.random): Float32Array<ArrayBuffer> {
  const duration = .18 + decay * 2.4;
  const data = new Float32Array(Math.ceil(sampleRate * duration));
  const tau = 2 * Math.PI;
  const pitch = center * .23;
  const fast = 1 - Math.exp(-tau * (center * 2.1) / sampleRate);
  const slow = 1 - Math.exp(-tau * (center * .42) / sampleRate);
  let lp = 0, low = 0, phase = 0, peak = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / sampleRate;
    const noise = random() * 2 - 1;
    lp += fast * (noise - lp);
    low += slow * (noise - low);
    const band = lp - low;
    phase += tau * pitch * (1 + .21 * Math.exp(-t / .047)) / sampleRate;
    const hit = (at: number, width: number, amplitude: number) => t >= at ? amplitude * Math.exp(-(t - at) / width) * Math.min(1, (t - at) / .0008) : 0;
    const grains = hit(0, .009, 1) + hit(.021, .006, .46) + hit(.048, .012, .29) + hit(.079, .008, .16);
    const metallic = Math.sin(phase * 3.91 + 1.65 * Math.sin(phase * 2.64));
    const attack = grains * (.45 * band + .34 * metallic);
    const swell = (1 - Math.exp(-t / .085)) * Math.exp(-t / (decay * .74));
    const flutter = .72 + .18 * Math.sin(tau * 13 * t) + .1 * Math.sin(tau * 37 * t + .7);
    const tone = .45 * Math.sin(phase * .98) + .29 * Math.sin(phase * 1.498 + .4) + .26 * Math.sin(phase * 2.04 + .7);
    const tail = swell * (.29 * tone + .18 * band) * flutter;
    const fade = Math.min(1, (duration - t) / .025);
    data[i] = (attack + tail) * fade;
    peak = Math.max(peak, Math.abs(data[i]));
  }
  const gain = .78 / Math.max(peak, .001);
  for (let i = 0; i < data.length; i++) data[i] *= gain;
  return data;
}
