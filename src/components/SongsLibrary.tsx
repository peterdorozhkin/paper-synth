"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Library, Palette } from "lucide-react";
import { readCollection, OPEN_SONG_KEY, COLLECTION_KEY, type Recording } from "@/lib/collection";
import { getSongClips } from "@/lib/patterns";
import type { ClipLane, Song, SongClip } from "@/lib/types";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";
import { AmbientField } from "./AmbientField";
import "./songs-library.css";

const SKIN_KEY = "papersynth.knob-skin.v1";
type SavedSong = Recording & { song: Song };

function hasSong(entry: Recording): entry is SavedSong {
  return entry.song !== null;
}

function formatCreated(song: Song) {
  const date = new Date(song.createdAt);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date) : null;
}

function ClipOverview({ clips }: { clips: SongClip[] }) {
  // A read-only overview of the stored arrangement; it never auditions anything.
  const visible = clips.slice(0, 16);
  const lanes: ClipLane[] = ["drums", "sampler"];
  return <div className="songs-preview" aria-hidden="true">
    {lanes.map(lane => <div className="songs-preview-lane" key={lane}>
      <span>{lane === "drums" ? "D" : "S"}</span>
      <div className="songs-preview-slots" style={{ gridTemplateColumns: `repeat(${visible.length}, minmax(0, 1fr))` }}>
        {visible.map((clip, index) => <i key={index} data-pattern={clip[lane] ?? ""}>{clip[lane] ?? ""}</i>)}
      </div>
    </div>)}
    {clips.length > visible.length && <span className="songs-preview-more">+{clips.length - visible.length}</span>}
  </div>;
}

export function SongsLibrary() {
  const router = useRouter();
  const [winter, setWinter] = useState(true);
  const [entries, setEntries] = useState<SavedSong[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [openingError, setOpeningError] = useState("");

  useEffect(() => {
    try { setWinter(localStorage.getItem(SKIN_KEY) !== "classic"); } catch { /* use Winter */ }
    const refresh = () => {
      try {
        setEntries(readCollection().filter(hasSong));
        setLoadError(false);
      } catch {
        setEntries([]);
        setLoadError(true);
      }
    };
    refresh();
    const update = (event: StorageEvent) => {
      if (event.key === COLLECTION_KEY || event.key === null) refresh();
    };
    window.addEventListener("storage", update);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("storage", update);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);

  function toggleSkin() {
    const next = !winter;
    setWinter(next);
    try { localStorage.setItem(SKIN_KEY, next ? "silver" : "classic"); } catch { /* use for this session */ }
  }

  function openSong(entry: SavedSong) {
    try {
      sessionStorage.setItem(OPEN_SONG_KEY, entry.id);
      setOpeningError("");
      router.push("/mix/");
    } catch {
      setOpeningError("Couldn't open this saved song. Check whether session storage is enabled.");
    }
  }

  return <div className="app songs-page" data-knob-skin={winter ? "silver" : "classic"}>
    {winter && <AmbientField />}
    <header className="topbar songs-topbar">
      <Link href="/mix/" className="top-link songs-back" aria-label="Back to Mix">
        <ArrowLeft size={17} /> <span>Back to Mix</span>
      </Link>
      <Link className="songs-brand brand" href="/" aria-label="Neon Tibet home"><Logo className="brand-name"/></Link>
      <nav className="topbar-nav" aria-label="Appearance">
        <button type="button" className="top-link header-skin" aria-label={`Switch instrument theme to ${winter ? "Summer" : "Winter"}`} onClick={toggleSkin}>
          <Palette size={15} aria-hidden="true"/><span>{winter ? "Winter" : "Summer"}</span>
        </button>
        <ThemeToggle compact/>
      </nav>
    </header>
    <main className="songs-inner">
      <div className="songs-heading">
        <div>
          <p className="eyebrow"><Library size={15} aria-hidden="true"/> / LOCAL COLLECTION</p>
          <h1>your <span>songs.</span></h1>
          <p>Find the arrangements you saved on this device. Open a copy in Mix to keep working.</p>
        </div>
        <span className="songs-counter" aria-live="polite">
          {entries === null ? "—" : String(entries.length).padStart(2, "0")}
          <small>SAVED SONGS</small>
        </span>
      </div>
      {loadError ? <section className="songs-empty card" role="alert">
        <h2>Couldn't read the collection.</h2><p>Your stored data hasn't been changed.</p>
      </section> : entries === null ? <section className="songs-empty card" aria-busy="true"><p>Reading this browser's collection…</p></section>
        : entries.length === 0 ? <section className="songs-empty card">
          <Library size={28} aria-hidden="true"/><h2>No saved songs yet.</h2>
          <p>Use Save in Mix to add your first song.</p>
          <Link href="/mix/" className="songs-open">Open Mix <ArrowUpRight size={16}/></Link>
        </section> : <section aria-label="Saved songs" className="songs-list card">
          <div className="songs-table-head" aria-hidden="true">
            <span>SONG / TEMPO</span><span>ARRANGEMENT</span><span>CREATED</span><span />
          </div>
          <ul>
            {entries.map((entry, index) => {
              const { song } = entry;
              const clips = getSongClips(song);
              const created = formatCreated(song);
              return <li className="songs-row" key={entry.id}>
                <div className="songs-title">
                  <span className="songs-index">{String(index + 1).padStart(2, "0")}</span>
                  <div className="songs-name-wrap"><h2>{song.title}</h2><p>{song.bpm} BPM · {clips.length} {clips.length === 1 ? "slot" : "slots"}</p></div>
                </div>
                <ClipOverview clips={clips}/>
                <div className="songs-created">{created ? <time dateTime={new Date(song.createdAt).toISOString()}>{created}</time> : "—"}</div>
                <button className="songs-open" type="button" aria-label={`Open ${song.title} in Mix`} onClick={() => openSong(entry)}>
                  Open in Mix <ArrowUpRight size={16} aria-hidden="true"/>
                </button>
              </li>;
            })}
          </ul>
        </section>}
      {openingError && <p role="alert" className="songs-error">{openingError}</p>}
      <footer className="songs-note"><span>LOCAL ONLY</span> These songs stay in this browser. Sample audio is session-local.</footer>
    </main>
  </div>;
}
