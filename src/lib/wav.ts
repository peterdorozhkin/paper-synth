import { DrumEngine } from "./audio";
import { songPlaybackSections } from "./patterns";
import type { MuteMap, Page, Song } from "./types";
import { samplePatternFor, type SamplerData } from "./sampler";

export async function downloadWav(page: Page, song: Song | null, mutes: MuteMap, sampler?: SamplerData | null) {
  const piece = song ?? page;
  const sections = song ? songPlaybackSections(song) : undefined;
  if (song && sections?.length === 0) throw new Error("No clips in the arrangement.");
  const { audio, offset, length } = await DrumEngine.render({
    ...page, sampleSteps: samplePatternFor(page.sampleSteps), bpm: piece.bpm, swing: piece.swing, kit: piece.kit, mutes, song: sections,
  }, sampler);

  // RIFF/WAVE PCM, two interleaved little-endian 16-bit channels.
  const buffer = new ArrayBuffer(44 + length * 4);
  const view = new DataView(buffer);
  const tag = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  tag(0, "RIFF");
  view.setUint32(4, buffer.byteLength - 8, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, length * 4, true);
  for (let channel = 0; channel < 2; channel++) {
    const samples = audio.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      const fade = song ? Math.min(1, (length - 1 - i) / (audio.sampleRate * 0.04)) : 1;
      const sample = Math.max(-1, Math.min(1, samples[offset + i] * fade));
      view.setInt16(44 + i * 4 + channel * 2, Math.round(sample * 32767), true);
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
  link.download = (piece.title.trim() || "neon tibet").replace(/[\\/:*?"<>|]/g, "-")
    + (song ? " - song.wav" : " - pattern.wav");
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
