import { TRACK_IDS, type MuteMap, type Page, type Song, type TrackId } from "./types";

// General MIDI percussion, channel 10. Cabasa stands in for the texture voice.
const notes: Record<TrackId, number> = {
  kick: 36, snare: 38, clap: 39, hat: 42, open: 46, rim: 37, tom: 45, dust: 69,
};
const stepTicks = 120;

function variableLength(value: number) {
  const bytes = [value & 127];
  for (let n = value >>> 7; n; n >>>= 7) bytes.unshift(128 | (n & 127));
  return bytes;
}

export function encodeMidi(piece: Song | Page, mutes: MuteMap) {
  const title = new TextEncoder().encode(piece.title);
  const tempo = Math.round(60_000_000 / piece.bpm);
  const track = [
    0, 0xff, 3, ...variableLength(title.length), ...title,
    0, 0xff, 0x51, 3, tempo >> 16, (tempo >> 8) & 255, tempo & 255,
    0, 0xff, 0x58, 4, 4, 2, 24, 8,
  ];
  const sections = "sections" in piece
    ? piece.arrangement.map(id => piece.sections.find(section => section.letter === id))
    : [piece];
  let cursor = 0;
  let last = 0;
  for (const section of sections) {
    if (!section) continue;
    for (let step = 0; step < section.steps; step++, cursor += stepTicks) {
      const active = TRACK_IDS.filter(id => !mutes[id] && section.pattern[id][step]);
      if (!active.length) continue;
      const start = cursor + (step % 2 ? Math.round((piece.swing / 50 - 1) * stepTicks) : 0);
      for (const id of active) {
        track.push(...variableLength(start - last), 0x99, notes[id], step % 4 ? 96 : 110);
        last = start;
      }
      for (const id of active) {
        track.push(...variableLength(start + 48 - last), 0x89, notes[id], 0);
        last = start + 48;
      }
    }
  }
  // Retain rests at the end so importing as a loop preserves the drawn length.
  track.push(...variableLength(cursor - last), 0xff, 0x2f, 0);
  const n = track.length;
  return new Uint8Array([
    77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 1, 224,
    77, 84, 114, 107, n >>> 24, n >>> 16, n >>> 8, n, ...track,
  ]);
}

export function downloadMidi(piece: Song | Page, mutes: MuteMap) {
  const url = URL.createObjectURL(new Blob([encodeMidi(piece, mutes)], { type: "audio/midi" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = (piece.title.trim() || "paper synth").replace(/[\\/:*?"<>|]/g, "-") + ("sections" in piece ? " - song.mid" : " - pattern.mid");
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
