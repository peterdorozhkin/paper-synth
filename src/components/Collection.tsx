"use client";

import { useRef, useState } from "react";
import { Download, Library, Save, Shuffle, Trash2, X } from "lucide-react";
import { downloadMidi } from "@/lib/midi";
import { readPreviousLiveDraft, readPreviousSongDraft, type PreviousLiveDraft, type PreviousSongDraft } from "@/lib/grooves";
import { emptyMutes, sanitizeStoredPage, sanitizeStoredSong } from "@/lib/patterns";
import { TRACK_IDS, type MuteMap, type Page, type Song } from "@/lib/types";

export interface Recording {
  id: string;
  page: Page;
  song: Song | null;
  mutes: MuteMap;
}

const key = "papersynth.collection.v1";

function readCollection(): Recording[] {
  const raw = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(raw)) throw new Error("Invalid collection");
  return raw.map(item => {
    const page = sanitizeStoredPage(item.page);
    const song = sanitizeStoredSong(item.song);
    if (!page || (item.song && !song) || typeof item.id !== "string") throw new Error("Invalid entry");
    const mutes = emptyMutes();
    for (const id of TRACK_IDS) mutes[id] = item.mutes?.[id] === true;
    return { id: item.id, page, song, mutes };
  });
}

interface Props {
  page: Page;
  song: Song | null;
  section: string;
  mutes: MuteMap;
  onLoad: (entry: Recording) => void;
  onNewGroove: () => void;
  notify: (message: string) => void;
}

export function Collection({ page, song, section, mutes, onLoad, onNewGroove, notify }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [entries, setEntries] = useState<Recording[]>([]);
  const [previousDraft, setPreviousDraft] = useState<PreviousLiveDraft | null>(null);
  const [previousSong, setPreviousSong] = useState<PreviousSongDraft | null>(null);
  const [songs, setSongs] = useState(false);
  const [action, setAction] = useState<"browse" | "save" | "export">("browse");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const patternName = song ? `${song.title} — ${section}` : page.title;
  const pattern = { ...page, title: patternName };
  const visible = entries.filter(entry => Boolean(entry.song) === songs);

  const [rendering, setRendering] = useState(false);

  async function wav(source: Page, arrangement: Song | null, muted: MuteMap) {
    setError("");
    setRendering(true);
    try {
      const { downloadWav } = await import("@/lib/wav");
      await downloadWav(source, arrangement, muted);
    } catch {
      const message = "WAV export failed. Try a shorter arrangement or another browser.";
      if (dialog.current?.open) setError(message);
      else notify(message);
    } finally {
      setRendering(false);
    }
  }

  function formats(source: Page, arrangement: Song | null, muted: MuteMap) {
    const kind = arrangement ? "song" : "pattern";
    return (
      <>
        <button disabled={rendering} aria-label={`Download ${kind} WAV`}
          onClick={() => void wav(source, arrangement, muted)}>WAV</button>
        <button aria-label={`Download ${kind} MIDI`}
          onClick={() => downloadMidi(arrangement ?? source, muted)}>MIDI</button>
      </>
    );
  }

  function open(next: typeof action) {
    try {
      if (next !== "export") {
        setEntries(readCollection());
        setPreviousDraft(readPreviousLiveDraft(localStorage));
        setPreviousSong(readPreviousSongDraft(localStorage));
      }
    } catch {
      notify("Can’t read this browser’s collection. Check local storage.");
      return;
    }
    setError("");
    setSongs(Boolean(song));
    setName(song?.title ?? patternName);
    setAction(next);
    dialog.current?.showModal();
  }

  function commit(change: (items: Recording[]) => Recording[]) {
    try {
      const next = change(readCollection());
      localStorage.setItem(key, JSON.stringify(next));
      setEntries(next);
      return true;
    } catch {
      setError("Couldn’t update the collection. Check browser storage and free space.");
      return false;
    }
  }

  function save() {
    const title = name.trim();
    if (!title) return;
    const entry = {
      id: crypto.randomUUID(),
      song: song && songs ? { ...song, title } : null,
      page: { ...page, title },
      mutes,
    };
    if (commit(items => [entry, ...items])) {
      dialog.current?.close();
      notify(`Saved “${title}” to collection`);
    }
  }

  return (
    <div className="library-tools">
      <button onClick={onNewGroove} title={song ? "Generate a random song" : "Generate a random beat"}><Shuffle size={15}/> Random</button>
      <button onClick={() => open("browse")}><Library size={15}/> Collection</button>
      <button onClick={() => open("save")}><Save size={15}/> Save</button>
      <button onClick={() => open("export")}><Download size={15}/> Export</button>
      <dialog ref={dialog} className="library" aria-labelledby="library-title">
        <header>
          <h2 id="library-title">{action === "browse" ? "Collection" : action === "save" ? "Save a copy" : "Export"}</h2>
          <button aria-label="Close" onClick={() => dialog.current?.close()}><X size={18}/></button>
        </header>
        {rendering && <p role="status">Rendering WAV…</p>}
        {action === "export" ? (
          <>
            <p>WAV includes the synth and effects. MIDI exports drum notes on channel 10. Both skip muted voices.</p>
            {song && <div className="library-row">
              <div><strong>Song</strong><small>{song.arrangement.length} patterns · includes decay</small></div>
              {formats(page, song, mutes)}
            </div>}
            <div className="library-row">
              <div><strong>Pattern {song ? section : ""}</strong><small>{page.steps} steps · one loop</small></div>
              {formats(pattern, null, mutes)}
            </div>
          </>
        ) : (
          <>
            <p>Saved in this browser on this device.</p>
            {(action === "browse" || song) && <div className="library-tabs">
              {[false, true].map(isSong => (
                <button key={String(isSong)} aria-pressed={songs === isSong} onClick={() => {
                  setSongs(isSong);
                  setName(isSong && song ? song.title : patternName);
                }}>
                  {action === "browse" ? (isSong ? "Songs" : "Patterns") : (isSong ? "Song" : `Pattern ${section}`)}
                </button>
              ))}
            </div>}
            {action === "browse" && !songs && previousDraft && (
              <div className="library-row">
                <div><strong>{previousDraft.page.title}</strong><small>Previous unsaved LIVE draft · {previousDraft.page.bpm} BPM</small></div>
                <button onClick={() => {
                  if (!confirm("Restore the previous LIVE draft? The current pattern will be replaced.")) return;
                  onLoad({id: "previous-live-draft", ...previousDraft, song: null});
                  dialog.current?.close();
                }}>Restore draft</button>
              </div>
            )}
            {action === "browse" && songs && previousSong && (
              <div className="library-row">
                <div><strong>{previousSong.song.title}</strong><small>Previous unsaved SONG draft · {previousSong.song.arrangement.length} bars</small></div>
                <button onClick={() => {
                  if (!confirm("Restore the previous SONG draft? The current song will be replaced.")) return;
                  onLoad({id: "previous-song-draft", ...previousSong});
                  dialog.current?.close();
                }}>Restore draft</button>
              </div>
            )}
            {action === "save" ? (
              <form onSubmit={event => { event.preventDefault(); save(); }}>
                <input aria-label="Name" value={name} onChange={event => setName(event.target.value)} maxLength={40} required />
                <button disabled={!name.trim()} type="submit">Save {songs ? "song" : "pattern"}</button>
              </form>
            ) : visible.length === 0 ? <p>No {songs ? "songs" : "patterns"} saved yet. Use Save in the studio to add one.</p> :
              visible.map(entry => {
                const piece = entry.song ?? entry.page;
                return <div key={entry.id} className="library-row">
                  <div><strong>{piece.title}</strong><small>{piece.bpm} BPM · {entry.song ? entry.song.arrangement.length + " × " : ""}{piece.steps} steps</small></div>
                  <button onClick={() => {
                    if (!confirm("Open this copy? Unsaved edits in the current " + (entry.song ? "song" : "pattern") + " will be replaced.")) return;
                    onLoad(entry);
                    dialog.current?.close();
                  }}>Open</button>
                  {formats(entry.page, entry.song, entry.mutes)}
                  <button aria-label={`Delete ${piece.title}`} onClick={() => {
                    if (confirm(`Delete “${piece.title}” from this collection?`)) commit(items => items.filter(item => item.id !== entry.id));
                  }}><Trash2 size={15}/></button>
                </div>;
              })}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </dialog>
    </div>
  );
}
