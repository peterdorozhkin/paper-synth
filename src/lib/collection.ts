import { emptyMutes, sanitizeStoredPage, sanitizeStoredSong } from "./patterns";
import { TRACK_IDS, type MuteMap, type Page, type Song } from "./types";

export interface Recording {
  id: string;
  page: Page;
  song: Song | null;
  mutes: MuteMap;
}

export const COLLECTION_KEY = "papersynth.collection.v1";
export const OPEN_SONG_KEY = "papersynth.open-song.v1";

/** Both the studio modal and the separate library read the same local copies. */
export function readCollection(storage: Pick<Storage, "getItem"> = localStorage): Recording[] {
  const raw: unknown = JSON.parse(storage.getItem(COLLECTION_KEY) ?? "[]");
  if (!Array.isArray(raw)) throw new Error("Invalid collection");
  return raw.map(item => {
    const page = sanitizeStoredPage(item?.page);
    const song = sanitizeStoredSong(item?.song);
    if (!page || (item.song && !song) || typeof item.id !== "string") throw new Error("Invalid entry");
    const mutes = emptyMutes();
    for (const id of TRACK_IDS) mutes[id] = item.mutes?.[id] === true;
    return { id: item.id, page, song, mutes };
  });
}
