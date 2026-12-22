import { stat } from 'node:fs/promises';
import sharp from 'sharp';

// Keep the full-size PNGs for downloads, but make the scanner use lossless
// WebP versions on the static site. No pixel or dimension changes for OCR.
if (process.env.PAPER_STATIC === '1') {
  for (const name of ['demo-page', 'demo-song']) {
    const source = `out/${name}.png`;
    const destination = `out/${name}.webp`;
    await sharp(source).webp({ lossless: true, effort: 4 }).toFile(destination);
    const before = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const after = await sharp(destination).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (before.info.width !== after.info.width || before.info.height !== after.info.height || !before.data.equals(after.data)) {
      throw new Error(`Lossless scan asset ${name} changed pixels`);
    }
    const [original, compressed] = await Promise.all([stat(source), stat(destination)]);
    console.log(`${name}: ${original.size} → ${compressed.size} bytes, pixel-identical`);
  }
}
