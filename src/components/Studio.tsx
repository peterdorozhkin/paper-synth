"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  CircleHelp,
  Printer,
  Palette,
} from "lucide-react";
import type { DrumEngine, EngineData, EngineSongSection } from "@/lib/audio";
import { createStarterGroove, preserveLiveDraft, preserveSongDraft } from "@/lib/grooves";
import {
  applyScanToPage,
  createSeedPage,
  createSeedSong,
  defaultTrackSettings,
  emptyPattern,
  emptyMutes,
  sanitizeStoredPage,
  sanitizeStoredSong,
  settingsForTrack,
  songFromScan,
} from "@/lib/patterns";
import {
  KITS,
  SWING_MAX,
  SWING_MIN,
  TRACK_IDS,
  clamp,
  normalizeSteps,
  type KitId,
  type MuteMap,
  type Page,
  type Song,
  type StudioMode,
  type TrackId,
  type TrackSettings,
} from "@/lib/types";
import { Collection } from "./Collection";
import dynamic from "next/dynamic";
import { instagram, withBasePath } from "@/lib/site";
import { Logo } from "./Logo";
import { KeyboardPads } from "./KeyboardPads";
import { AmbientField } from "./AmbientField";
import { Signal } from "./Signal";
import { RetroEqualizer } from "./RetroEqualizer";
import type { ScanApplyResult } from "./scanner/ScannerModal";
import { Sequencer } from "./Sequencer";
import { SongPanel } from "./SongPanel";
import { ThemeToggle } from "./ThemeToggle";
import { SoundPanel } from "./SoundPanel";
import { Transport } from "./Transport";
import { Sampler, type SamplerControls } from "./Sampler";
import { MixView } from "./MixView";
import type { SamplerData } from "@/lib/sampler";

const ScannerModal = dynamic(() => import("./scanner/ScannerModal").then(mod => mod.ScannerModal));
const InfoModal = dynamic(() => import("./InfoModal").then(mod => mod.InfoModal));

const STORAGE_KEY = "papersynth.studio.v1";
const SKIN_KEY = "papersynth.knob-skin.v1";

const SCAN_ART_ROWS: number[][] = [
  [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
  [1, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0],
];

interface ScannerState {
  open: boolean;
  mode: "camera" | "demo";
}

type InstrumentView = "drums" | "sampler" | "mix";
function instrumentFromPath(path: string): InstrumentView {
  const part = path.split("/").filter(Boolean).at(-1);
  return part === "sampler" || part === "mix" ? part : "drums";
}

export function Studio() {
  const pathname = usePathname();
  const router = useRouter();
  const [page, setPage] = useState<Page>(() => createSeedPage());
  const [mode, setMode] = useState<StudioMode>("live");
  const [instrument, setInstrument] = useState<InstrumentView>(()=>instrumentFromPath(pathname));
  const [song, setSong] = useState<Song>(() => createSeedSong());
  const [silver, setSilver] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [startingAudio, setStartingAudio] = useState(false);
  const [currentSection, setCurrentSection] = useState(0);
  const [selectedSection, setSelectedSection] = useState("1");
  const [selectedTrack, setSelectedTrack] = useState<TrackId>("kick");
  const [mutes, setMutes] = useState<MuteMap>(() => emptyMutes());
  const [scanner, setScanner] = useState<ScannerState>({ open: false, mode: "camera" });
  const [showInfo, setShowInfo] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const engineRef = useRef<DrumEngine | null>(null);
  const samplerRef = useRef<SamplerData | null>(null);
  const samplerControls = useRef<SamplerControls | null>(null);
  const [samplerSnapshot, setSamplerSnapshot] = useState<SamplerData | null>(null);
  const selectInstrument = useCallback((next: InstrumentView) => {
    setInstrument(next);
    if (next !== "drums") samplerControls.current?.enable();
  }, []);
  const handleInstrument = useCallback((next: InstrumentView) => {
    selectInstrument(next);
    const url = new URL(window.location.href);
    const current = instrumentFromPath(pathname);
    const legacy = url.searchParams.has("view");
    url.searchParams.delete("view");
    if (current !== next || legacy || pathname === "/") {
      router.push(`/${next}/${url.search}${url.hash}`, {scroll:false});
    }
  }, [selectInstrument,pathname,router]);

  // Shared route-group layout preserves the actual studio and Web Audio
  // engine when Next navigates between the three static instrument pages.
  // Old ?view= links are migrated to clean paths.
  useEffect(() => {
    const url = new URL(window.location.href);
    const old = url.searchParams.get("view");
    const next = old === "drums" || old === "sampler" || old === "mix" ? old : instrumentFromPath(pathname);
    selectInstrument(next);
    if (url.searchParams.has("view") || pathname === "/") {
      url.searchParams.delete("view");
      router.replace(`/${next}/${url.search}${url.hash}`, {scroll:false});
    }
  }, [pathname,router,selectInstrument]);
  const handleSamplerData = useCallback((data: SamplerData) => {
    samplerRef.current = data;
    setSamplerSnapshot(data);
    engineRef.current?.setSampler(data);
  }, []);
  const audioPromiseRef = useRef<Promise<DrumEngine> | null>(null);
  const disposedRef = useRef(false);
  const playRequestRef = useRef(0);
  const playStartingRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleSkinChange = useCallback((useSilver: boolean) => {
    setSilver(useSilver);
    try { window.localStorage.setItem(SKIN_KEY, useSilver ? "silver" : "classic"); }
    catch { /* The selected theme still applies for this session. */ }
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  // Restore both modes, including untouched random starters.
  useEffect(() => {
    let restoredPage: Page | null = null;
    let restoredSong: Song | null = null;
    let restoredMode: StudioMode = "live";
    let restoredSection: string | undefined;
    const restoredMutes = emptyMutes();
    try {
      setSilver(window.localStorage.getItem(SKIN_KEY) !== "classic");
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          mode?: unknown; selectedSection?: unknown; page?: unknown; mutes?: Record<string, unknown>; song?: unknown;
        };
        restoredPage = sanitizeStoredPage(parsed?.page);
        restoredSong = sanitizeStoredSong(parsed?.song);
        if (parsed?.mode === "song" && restoredSong) restoredMode = "song";
        if (typeof parsed?.selectedSection === "string") restoredSection = parsed.selectedSection;
        if (parsed?.mutes && typeof parsed.mutes === "object") {
          for (const id of TRACK_IDS) restoredMutes[id] = parsed.mutes[id] === true;
        }
      }
    } catch {
      // Corrupted or unavailable storage must not break the studio.
    }
    if (restoredPage) setPage(restoredPage);
    if (restoredSong) setSong(restoredSong);
    setMutes(restoredMutes);
    setSelectedSection(restoredSong?.sections.find(s => s.letter === restoredSection)?.letter
      ?? restoredSong?.arrangement[0] ?? restoredSong?.sections[0]?.letter ?? "1");
    setMode(restoredMode);
    setHydrated(true);
  }, []);

  // Persist with a small debounce so dragging sliders stays cheap.
  useEffect(() => {
    if (!hydrated) return;
    const persist = () => {
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ page, mutes, mode, song, selectedSection }),
        );
      } catch {
        // Storage can be full or disabled; the app still works for this session.
      }
    };
    const timer = setTimeout(persist, 180);
    window.addEventListener("pagehide", persist);
    return () => { clearTimeout(timer); window.removeEventListener("pagehide", persist); };
  }, [page, mutes, mode, song, selectedSection, hydrated]);

  const songSequence = useMemo<EngineSongSection[] | null>(() => {
    if (mode !== "song") return null;
    const byLetter = new Map(song.sections.map((section) => [section.letter, section]));
    return song.arrangement
      .map((letter) => byLetter.get(letter))
      .filter((section): section is NonNullable<typeof section> => Boolean(section))
      .map((section) => ({
        letter: section.letter,
        steps: section.steps,
        pattern: section.pattern,
      }));
  }, [mode, song]);

  const engineData = useMemo<EngineData>(
    () => ({
      bpm: mode === "song" ? song.bpm : page.bpm,
      swing: mode === "song" ? song.swing : page.swing,
      steps: mode === "song" ? song.steps : page.steps,
      kit: mode === "song" ? song.kit : page.kit,
      pattern:
        mode === "song" ? (song.sections[0]?.pattern ?? page.pattern) : page.pattern,
      trackSettings: page.trackSettings,
      mutes,
      drive: page.drive,
      space: page.space,
      song: songSequence,
    }),
    [mode, song, page, mutes, songSequence],
  );
  const engineDataRef = useRef(engineData);
  engineDataRef.current = engineData;

  // The synthesis and export code is not needed to display the first screen.
  // Fetch it on musical interaction, rather than blocking hydration.
  const getEngine = useCallback((): Promise<DrumEngine> => {
    if (engineRef.current) return Promise.resolve(engineRef.current);
    if (audioPromiseRef.current) return audioPromiseRef.current;
    const pending = import("@/lib/audio").then(({ DrumEngine }) => {
      if (disposedRef.current || audioPromiseRef.current !== pending) throw new Error("Studio closed");
      const engine = new DrumEngine(engineDataRef.current, (_step, section) => {
        if (typeof section === "number") setCurrentSection(section);
      });
      engineRef.current = engine;
      if (samplerRef.current) engine.setSampler(samplerRef.current);
      return engine;
    });
    audioPromiseRef.current = pending;
    void pending.catch(() => { if (audioPromiseRef.current === pending) audioPromiseRef.current = null; });
    return pending;
  }, []);
  const warmAudio = useCallback(() => {
    // Pointer/focus intent is a chance to fetch the engine before Play.
    void import("@/lib/audio").catch(() => undefined);
  }, []);
  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      // This is a generation counter, not a DOM ref: invalidate pending Play on cleanup.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      playRequestRef.current++;
      engineRef.current?.destroy();
      engineRef.current = null;
      audioPromiseRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setData(engineData);
  }, [engineData]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const stopAudio = useCallback(() => {
    playRequestRef.current++;
    playStartingRef.current = false;
    engineRef.current?.stop();
    setStartingAudio(false);
    setIsPlaying(false);
    setRecording(false);
  }, []);

  const togglePlay = useCallback(async () => {
    if (engineRef.current?.isPlaying) { stopAudio(); return; }
    if (playStartingRef.current) return;
    const request = ++playRequestRef.current;
    playStartingRef.current = true;
    setStartingAudio(true);
    try {
      const engine = await getEngine();
      if (request !== playRequestRef.current) return;
      engine.setData(engineDataRef.current);
      await engine.play();
      if (request !== playRequestRef.current) { engine.stop(); return; }
      setIsPlaying(true);
    } catch {
      if (request === playRequestRef.current) {
        setIsPlaying(false);
        setRecording(false);
        showToast("Couldn’t start audio. Check your connection or device volume.");
      }
    } finally {
      if (request === playRequestRef.current) {
        playStartingRef.current = false;
        setStartingAudio(false);
      }
    }
  }, [getEngine, showToast, stopAudio]);

  // Space toggles playback unless a control or modal has focus.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat) return;
      if (scanner.open || showInfo || document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }
      event.preventDefault();
      void togglePlay();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [scanner.open, showInfo, togglePlay]);

  const updatePage = useCallback((updater: (previous: Page) => Page) => {
    setPage((previous) => {
      const next = updater(previous);
      return { ...next, source: next.source === "seed" ? "manual" : next.source, updatedAt: Date.now() };
    });
  }, []);

  const updateSong = useCallback((updater: (previous: Song) => Song) => {
    setSong((previous) => {
      const next = updater(previous);
      return { ...next, source: next.source === "seed" ? "manual" : next.source, updatedAt: Date.now() };
    });
  }, []);

  const handleToggleStep = useCallback(
    (track: TrackId, step: number) => {
      if (mode === "song") {
        updateSong((previous) => ({
          ...previous,
          source: "manual",
          sections: previous.sections.map((section) => {
            if (section.letter !== selectedSection) return section;
            const pattern = { ...section.pattern, [track]: [...section.pattern[track]] };
            pattern[track][step] = !pattern[track][step];
            return { ...section, pattern };
          }),
        }));
        return;
      }
      updatePage((previous) => {
        const pattern = { ...previous.pattern, [track]: [...previous.pattern[track]] };
        pattern[track][step] = !pattern[track][step];
        return { ...previous, pattern, source: "manual" };
      });
    },
    [mode, selectedSection, updatePage, updateSong],
  );

  const handleBpmChange = useCallback(
    (bpm: number) => {
      if (mode === "song") {
        updateSong((previous) => ({ ...previous, bpm: clamp(bpm, 50, 180) }));
        return;
      }
      updatePage((previous) => ({ ...previous, bpm: clamp(bpm, 50, 180) }));
    },
    [mode, updatePage, updateSong],
  );

  const handleSwingChange = useCallback(
    (swing: number) => {
      if (mode === "song") {
        updateSong((previous) => ({
          ...previous,
          swing: clamp(swing, SWING_MIN, SWING_MAX),
        }));
        return;
      }
      updatePage((previous) => ({
        ...previous,
        swing: clamp(swing, SWING_MIN, SWING_MAX),
      }));
    },
    [mode, updatePage, updateSong],
  );

  const handleStepsChange = useCallback(
    (steps: number) => {
      const normalized = normalizeSteps(steps);
      if (mode === "song") {
        updateSong((previous) => ({
          ...previous,
          steps: normalized,
          sections: previous.sections.map((section) => ({
            ...section,
            steps: normalized,
          })),
        }));
        return;
      }
      updatePage((previous) => ({ ...previous, steps: normalized }));
    },
    [mode, updatePage, updateSong],
  );

  const handleKitChange = useCallback(
    (kit: KitId) => {
      if (mode === "song") {
        updateSong((previous) => ({ ...previous, kit }));
        updatePage((previous) => ({
          ...previous,
          drive: KITS[kit].drive,
          space: KITS[kit].space,
        }));
        return;
      }
      updatePage((previous) => ({
        ...previous,
        kit,
        drive: KITS[kit].drive,
        space: KITS[kit].space,
      }));
    },
    [mode, updatePage, updateSong],
  );

  const handleTitleChange = useCallback(
    (title: string) => {
      const next = title.slice(0, 34);
      if (mode === "song") {
        updateSong((previous) => ({ ...previous, title: next }));
        return;
      }
      updatePage((previous) => ({ ...previous, title: next }));
    },
    [mode, updatePage, updateSong],
  );

  const handleToggleMute = useCallback((track: TrackId) => {
    setMutes((previous) => ({ ...previous, [track]: !previous[track] }));
  }, []);

  const previewTrack = useCallback(async (track: TrackId, delay = 0.025) => {
    try {
      const engine = await getEngine();
      engine.setData(engineDataRef.current);
      await engine.preview(track, delay);
    } catch { showToast("Couldn’t preview this voice. Try again."); }
  }, [getEngine, showToast]);

  const handlePadTap = useCallback((track: TrackId) => {
    const target = recording ? engineRef.current?.getRecordingTarget() : null;
    void previewTrack(track, 0.008);
    if (!target) return;
    const { step, letter } = target;
    if (mode === "song") {
      if (!letter) return;
      setSong(previous => {
        const section = previous.sections.find(item => item.letter === letter);
        if (!section || step >= section.steps || section.pattern[track][step]) return previous;
        const pattern = { ...section.pattern, [track]: [...section.pattern[track]] };
        pattern[track][step] = true;
        return { ...previous, source: "manual", updatedAt: Date.now(),
          sections: previous.sections.map(item => item.letter === letter ? { ...item, pattern } : item) };
      });
    } else {
      if (letter) return;
      setPage(previous => {
        if (step >= previous.steps || previous.pattern[track][step]) return previous;
        const pattern = { ...previous.pattern, [track]: [...previous.pattern[track]] };
        pattern[track][step] = true;
        return { ...previous, pattern, source: "manual", updatedAt: Date.now() };
      });
    }
  }, [mode, recording, previewTrack]);

  const handleToggleRecording = useCallback(() => {
    if (recording) { setRecording(false); return; }
    setRecording(true);
    if (!engineRef.current?.isPlaying) void togglePlay();
  }, [recording, togglePlay]);

  const handleClearPattern = useCallback(() => {
    // Keep an undoable draft in Collection rather than silently destroying a beat.
    const pattern = mode === "song" ? song.sections.find(section => section.letter === selectedSection)?.pattern : page.pattern;
    if (!pattern || !TRACK_IDS.some(track => pattern[track].some(Boolean))) return;
    let saved = true;
    try {
      if (mode === "song") preserveSongDraft(window.localStorage, page, { ...song, source: "manual" }, mutes);
      else preserveLiveDraft(window.localStorage, { ...page, source: "manual" }, mutes);
    } catch {
      saved = false;
      if (!window.confirm("Can’t retain the current draft. Clear this pattern anyway?")) return;
    }
    if (mode === "song") updateSong(previous => ({ ...previous, sections: previous.sections.map(section =>
      section.letter === selectedSection ? { ...section, pattern: emptyPattern() } : section) }));
    else updatePage(previous => ({ ...previous, pattern: emptyPattern() }));
    showToast(saved ? "Pattern cleared · previous draft in Collection" : "Pattern cleared");
  }, [mode, page, song, mutes, selectedSection, updatePage, updateSong, showToast]);

  const handleSelectTrack = useCallback((track: TrackId) => {
    setSelectedTrack(track);
    void previewTrack(track);
  }, [previewTrack]);

  const handleAudition = useCallback(() => { void previewTrack(selectedTrack); }, [previewTrack, selectedTrack]);

  const handleSettingChange = useCallback(
    (key: keyof TrackSettings, value: number) => {
      updatePage((previous) => ({
        ...previous,
        trackSettings: {
          ...previous.trackSettings,
          [selectedTrack]: {
            ...settingsForTrack(previous.trackSettings, selectedTrack),
            [key]: value,
          },
        },
      }));
    },
    [selectedTrack, updatePage],
  );

  const handleDriveChange = useCallback(
    (drive: number) => updatePage((previous) => ({ ...previous, drive: clamp(drive, 0, 1) })),
    [updatePage],
  );

  const handleSpaceChange = useCallback(
    (space: number) => updatePage((previous) => ({ ...previous, space: clamp(space, 0, 1) })),
    [updatePage],
  );

  const defaultSettings = useMemo(() => defaultTrackSettings(), []);

  const handleResetTrack = useCallback(() => {
    updatePage((previous) => ({
      ...previous,
      trackSettings: {
        ...previous.trackSettings,
        [selectedTrack]: { ...defaultSettings[selectedTrack] },
      },
    }));
  }, [defaultSettings, selectedTrack, updatePage]);

  const openScanner = useCallback((mode: ScannerState["mode"]) => {
    setScanner({ open: true, mode });
  }, []);

  const closeScanner = useCallback(() => {
    setScanner((previous) => ({ ...previous, open: false }));
  }, []);

  const openInfo = useCallback(() => setShowInfo(true), []);
  const closeInfo = useCallback(() => setShowInfo(false), []);

  const handleApplyScan = useCallback(
    (result: ScanApplyResult) => {
      setRecording(false);
      if (result.kind === "song") {
        const nextSong = songFromScan(result.song);
        setSong(nextSong);
        setMode("song");
        setSelectedSection(nextSong.sections[0]?.letter ?? "1");
        setCurrentSection(0);
        updatePage((previous) => ({
          ...previous,
          kit: nextSong.kit,
          drive: KITS[nextSong.kit].drive,
          space: KITS[nextSong.kit].space,
        }));
        setScanner((previous) => ({ ...previous, open: false }));
        showToast(
          `Song “${nextSong.title}”: ${nextSong.sections.length} patterns, ${nextSong.arrangement.length} bars`,
        );
        return;
      }
      updatePage((previous) => applyScanToPage(previous, result.config, result.pattern));
      setMode("live");
      setScanner((previous) => ({ ...previous, open: false }));
      showToast("Page recognized — pattern and config are in the player.");
    },
    [showToast, updatePage],
  );

  const handleModeChange = useCallback(
    (next: StudioMode) => {
      if (next === mode) return;
      setRecording(false);
      setMode(next);
      if (next === "song") {
        const firstLetter =
          song.arrangement[0] ?? song.sections[0]?.letter ?? "1";
        setSelectedSection(firstLetter);
        setCurrentSection(0);
      }
    },
    [mode, song],
  );

  const handleSelectSection = useCallback((letter: string) => {
    setSelectedSection(letter);
  }, []);

  const handleArrangementChange = useCallback(
    (arrangement: string[]) => {
      updateSong((previous) => ({ ...previous, arrangement }));
    },
    [updateSong],
  );

  const handleNewGroove = useCallback(() => {
    try {
      if (mode === "live") preserveLiveDraft(window.localStorage, page, mutes);
      else preserveSongDraft(window.localStorage, page, song, mutes);
    } catch {
      // A new random groove is normally one click; only ask when we cannot
      // retain the previous edited draft in browser storage.
      if (!window.confirm("Can’t retain the current draft in Collection. Replace it anyway?")) return;
    }
    const fresh = createStarterGroove(mode === "song" ? song.title : page.title);
    stopAudio();
    setCurrentSection(0);
    setMutes(emptyMutes());
    if (mode === "song") {
      setSong(fresh.song);
      setSelectedSection("1");
      setPage(prev => ({ ...prev, drive: fresh.page.drive, space: fresh.page.space, trackSettings: fresh.page.trackSettings }));
    } else {
      setPage(fresh.page);
    }
    showToast(`Random ${mode === "song" ? "song" : "beat"}: ${mode === "song" ? fresh.song.title : fresh.page.title}`);
  }, [mode, page, song, mutes, showToast, stopAudio]);

  const selectedSectionData =
    song.sections.find((section) => section.letter === selectedSection) ??
    song.sections[0] ??
    null;

  const playingLetter =
    mode === "song" && isPlaying ? (song.arrangement[currentSection] ?? null) : null;

  // During song playback, follow the section that is currently sounding so the
  // step grid always shows the pattern the listener hears.
  useEffect(() => {
    if (mode !== "song" || !isPlaying) return;
    const letter = song.arrangement[currentSection];
    if (letter && letter !== selectedSection) setSelectedSection(letter);
  }, [mode, isPlaying, currentSection, song.arrangement, selectedSection]);

  const displayPage = useMemo<Page>(() => {
    if (mode !== "song") return page;
    const section = selectedSectionData ?? song.sections[0];
    return {
      ...page,
      title: song.title,
      bpm: song.bpm,
      swing: song.swing,
      steps: section?.steps ?? song.steps,
      kit: song.kit,
      pattern: section?.pattern ?? page.pattern,
      source: song.source,
    };
  }, [mode, page, song, selectedSectionData]);

  const sequencerPage = useMemo(() => ({
    title: displayPage.title, kit: displayPage.kit, steps: displayPage.steps, pattern: displayPage.pattern,
  }), [displayPage.title, displayPage.kit, displayPage.steps, displayPage.pattern]);
  const selectedSettings = settingsForTrack(page.trackSettings, selectedTrack);
  const kit = KITS[displayPage.kit];

  return (
    <div className="app" data-knob-skin={silver ? "silver" : "classic"}>
      {silver && <AmbientField />}
      <header className="topbar instrument-topbar">
        <a className="brand" href="#top" aria-label="neon tibet — back to top">
          <Logo className="brand-name" />
          <span className={`brand-led${recording ? " is-recording" : isPlaying ? " is-playing" : ""}`} aria-hidden="true" />
        </a>

        <div className="instrument-tabs" role="tablist" aria-label="Instrument">
          <button type="button" role="tab" id="drums-tab" aria-controls="drums-view" aria-selected={instrument === "drums"}
            onClick={() => handleInstrument("drums")}>Drums</button>
          <button type="button" role="tab" id="sampler-tab" aria-controls="sampler-view" aria-selected={instrument === "sampler"}
            onClick={() => handleInstrument("sampler")}>Sampler</button>
          <button type="button" role="tab" id="mix-tab" aria-controls="mix-view" aria-selected={instrument === "mix"}
            onClick={() => handleInstrument("mix")}>Mix</button>
        </div>
        <nav className="topbar-nav" aria-label="Main navigation">
          <button type="button" className="top-link" aria-label="How it works" onClick={openInfo}>
            <CircleHelp size={15} />
            <span>How it works</span>
          </button>
          <a className="top-link" aria-label="Template" href={withBasePath("/template/")} target="_blank" rel="noreferrer">
            <Printer size={15} />
            <span>Template</span>
          </a>
          <button type="button" className="top-link header-skin" aria-label={`Switch instrument theme to ${silver ? "Summer" : "Winter"}`}
            title={`Instrument theme: ${silver ? "Winter" : "Summer"}`} onClick={() => handleSkinChange(!silver)}>
            <Palette size={15} aria-hidden="true" /><span>{silver ? "Winter" : "Summer"}</span>
          </button>
          <ThemeToggle compact />
        </nav>
      </header>

      <div className="shared-transport-wrap">
        <Transport variant="shared" isPlaying={isPlaying} onTogglePlay={() => void togglePlay()}
          audioLoading={startingAudio} onAudioIntent={warmAudio} bpm={displayPage.bpm}
          onBpmChange={handleBpmChange} swing={displayPage.swing} onSwingChange={handleSwingChange}
          steps={displayPage.steps} onStepsChange={handleStepsChange} kit={displayPage.kit}
          onKitChange={handleKitChange} engineRef={engineRef}
          instruments={{drums:samplerSnapshot?.drumsEnabled ?? true,samples:samplerSnapshot?.enabled ?? false}}
          onInstrumentToggle={lane=>samplerControls.current?.toggleLane(lane)}/>
      </div>
      <main className="shell" id="top">
        <div className="instrument-view" id="drums-view" role="tabpanel" aria-labelledby="drums-tab" hidden={instrument !== "drums"}>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <h1 id="hero-title" style={{ fontFamily: "var(--font-hero, var(--font-sans))" }}>paper <mark style={{ fontFamily: "inherit" }}>synth</mark></h1>
            <p className="byline"><em>Fill in squares on graph paper, scan the page, and hear your rhythm come to life as a loop.</em></p>
          </div>
          {silver ? <Signal engineRef={engineRef} active={isPlaying} recording={recording} /> : <RetroEqualizer engineRef={engineRef} active={isPlaying} />}
          <div className="hero-side">
            <p>Edit your beat and export it as WAV or MIDI.</p>
            <div className="hero-actions">
              <button
                type="button"
                className="hero-primary"
                onClick={() => openScanner("camera")}
              >
                <Camera size={17} />
                Scan a page
              </button>
              <button
                type="button"
                className="hero-secondary"
                onClick={() => openScanner("demo")}
              >
                {mode === "song" ? "Song demo" : "Try demo"}
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </section>

        <section className="studio" aria-label="Drum machine">
          <div className="studio-main">
            <div className="mode-bar">
              <div className="mode-switch" role="tablist" aria-label="Playback mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "live"}
                  className={`mode-tab ${mode === "live" ? "is-active" : ""}`}
                  onClick={() => handleModeChange("live")}
                >
                  LIVE
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "song"}
                  className={`mode-tab ${mode === "song" ? "is-active" : ""}`}
                  onClick={() => handleModeChange("song")}
                >
                  SONG
                </button>
              </div>
              <Collection
                page={displayPage}
                song={mode === "song" ? song : null}
                section={selectedSection}
                mutes={mutes}
                notify={showToast}
                onNewGroove={handleNewGroove}
                onLoad={entry => {
                  stopAudio();
                  setCurrentSection(0);
                  setMutes(entry.mutes);
                  if (entry.song) {
                    const restored = entry.song;
                    setSong({ ...restored, id: crypto.randomUUID(), source: "manual" });
                    setSelectedSection(restored.arrangement[0] ?? "1");
                    setMode("song");
                    const { drive, space, trackSettings } = entry.page;
                    setPage(prev => ({ ...prev, drive, space, trackSettings }));
                  } else {
                    setPage({ ...entry.page, source: "manual" });
                    setMode("live");
                  }
                  showToast(`Opened “${(entry.song ?? entry.page).title}”`);
                }}
              />
            </div>

            <Transport variant="drums"
              isPlaying={isPlaying}
              onTogglePlay={() => void togglePlay()}
              audioLoading={startingAudio}
              onAudioIntent={warmAudio}
              bpm={displayPage.bpm}
              onBpmChange={handleBpmChange}
              swing={displayPage.swing}
              onSwingChange={handleSwingChange}
              steps={displayPage.steps}
              onStepsChange={handleStepsChange}
              kit={displayPage.kit}
              onKitChange={handleKitChange}
              engineRef={engineRef}
            />

            <KeyboardPads recording={recording} loading={startingAudio} enabled={hydrated && !scanner.open && !showInfo}
              onTap={handlePadTap} onRecord={handleToggleRecording} onClear={handleClearPattern} onIntent={warmAudio} />

            {mode === "song" ? (
              <SongPanel
                key={song.id}
                song={song}
                selectedLetter={selectedSection}
                playingLetter={playingLetter}
                activeTokenIndex={isPlaying ? currentSection : -1}
                onSelectSection={handleSelectSection}
                onArrangementChange={handleArrangementChange}
              />
            ) : null}

            {hydrated ? <Sequencer
              page={sequencerPage}
              isPlaying={isPlaying && instrument === "drums"}
              engineRef={engineRef}
              selectedTrack={selectedTrack}
              mutes={mutes}
              onToggleStep={handleToggleStep}
              onSelectTrack={handleSelectTrack}
              onToggleMute={handleToggleMute}
              onTitleChange={handleTitleChange}
              patternLetter={mode === "song" ? selectedSection : null}
            /> : (
              <section className="seq-card card seq-placeholder" aria-label="Sequencer" aria-busy="true">
                <div className="seq-top"><div className="seq-heading"><span className="eyebrow">PAGE 01 / PATTERN</span><p className="seq-placeholder-label">Preparing a fresh groove…</p></div></div>
                <div className="seq-placeholder-grid" aria-hidden="true" />
              </section>
            )}

            <section className="flow-card card" aria-label="How it works">
              <div className="flow-head">
                <h2 className="eyebrow">Free online beat generator</h2>
                <span className="flow-hand" aria-hidden="true">
                  paper → scanner → beat
                </span>
              </div>
              <ol className="flow-list">
                <li>
                  <b>01</b>
                  <div>
                    <strong>Generate a beat or scan a drawing</strong>
                    <span>Press Random in Live for a drum pattern or in Song for a full arrangement. To play a hand-drawn beat, choose Scan a page.</span>
                  </div>
                </li>
                <li>
                  <b>02</b>
                  <div>
                    <strong>Shape the drum sounds</strong>
                    <span>Click a step to edit the rhythm. Select a voice in the virtual drum synth to tune the kick, shorten a snare or pan the hi-hats.</span>
                  </div>
                </li>
                <li>
                  <b>03</b>
                  <div>
                    <strong>Export your beat as MIDI or WAV</strong>
                    <span>Open Export and choose MIDI to download editable drum notes (.mid) or WAV for stereo audio with effects. In Song, choose one pattern or the whole song.</span>
                  </div>
                </li>
              </ol>
            </section>
          </div>

          <aside className="rail" aria-label="Sound and scanner">
            <SoundPanel
              silver={silver}
              onSkinChange={handleSkinChange}
              trackId={selectedTrack}
              settings={selectedSettings}
              trackDefault={defaultSettings[selectedTrack]}
              drive={page.drive}
              space={page.space}
              driveDefault={kit.drive}
              spaceDefault={kit.space}
              onSettingChange={handleSettingChange}
              onDriveChange={handleDriveChange}
              onSpaceChange={handleSpaceChange}
              onResetTrack={handleResetTrack}
              onAudition={handleAudition}
            />

            <section className="scan-card" aria-labelledby="scan-card-title">
              <div className="scan-art" aria-hidden="true">
                <span className="scan-art-chip">
                  <i />
                  OCR READY
                </span>
                <span className="scan-art-size">8 × 16</span>
                <div className="scan-sheet">
                  <div className="scan-sheet-head">
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                  {SCAN_ART_ROWS.map((row, rowIndex) => (
                    <div className="scan-sheet-row" key={rowIndex}>
                      {[0, 1, 2, 3].map((group) => (
                        <div className="scan-sheet-group" key={group}>
                          {row.slice(group * 4, group * 4 + 4).map((value, index) => (
                            <i key={index} className={value ? "is-on" : ""} />
                          ))}
                        </div>
                      ))}
                    </div>
                  ))}
                  <span className="scan-beam" />
                </div>
              </div>

              <div className="scan-card-body">
                <span className="eyebrow eyebrow-light">PAGE SCANNER</span>
                <h2 id="scan-card-title">
                  From paper —<br />to beat.
                </h2>
                <p>
                  Point your camera at the page or upload a photo. The grid, cells and
                  config can be adjusted before launch.
                </p>
                <button
                  type="button"
                  className="scan-card-btn"
                  onClick={() => openScanner("camera")}
                >
                  <Camera size={16} />
                  Open scanner
                  <ArrowRight size={16} />
                </button>
                <div className="scan-card-demos">
                  <button
                    type="button"
                    className="scan-card-demo"
                    onClick={() => openScanner("demo")}
                  >
                    {mode === "song" ? "Try the demo song" : "Try the demo pattern"}
                    <ArrowUpRight size={14} />
                  </button>
                </div>
              </div>
            </section>
          </aside>
        </section>
        </div>

        <div className="instrument-view sampler-view" id="sampler-view" role="tabpanel" aria-labelledby="sampler-tab" hidden={instrument !== "sampler"}>
          <Sampler engineRef={engineRef} getEngine={getEngine} onData={handleSamplerData}
            playing={isPlaying} visible={instrument === "sampler"} controlsRef={samplerControls} />
        </div>

        <div className="instrument-view sampler-view" id="mix-view" role="tabpanel" aria-labelledby="mix-tab" hidden={instrument !== "mix"}>
          {instrument === "mix" && <MixView page={displayPage} mutes={mutes} sampleData={samplerSnapshot}
            controls={samplerControls} engine={engineRef} playing={isPlaying} onStep={handleToggleStep} onMute={handleToggleMute}
            onInstrument={handleInstrument} songLetter={mode === "song" ? selectedSection : null} />}
        </div>
        <footer className="site-foot">
          <div className="foot-brand">
            <Logo />
          </div>
          <p>Paper synth</p>
          <div className="foot-links">
            <a href={instagram} aria-label="Instagram @petya_dorozhkin" title="@petya_dorozhkin"
              target="_blank" rel="noopener noreferrer" className="instagram-link">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <circle cx="12" cy="12" r="4.25" />
                <circle cx="17.5" cy="6.5" r="1.2" fill="currentColor" stroke="none" />
              </svg>
            </a>
            <a href={withBasePath("/template/")} target="_blank" rel="noreferrer">
              Printable template
              <ArrowUpRight size={12} />
            </a>
            <button type="button" onClick={openInfo}>
              How it works
            </button>
          </div>
        </footer>
      </main>

      {scanner.open ? (
        <ScannerModal
          autoStart={scanner.mode}
          songMode={mode === "song"}
          initialConfig={{
            bpm: displayPage.bpm,
            swing: displayPage.swing,
            steps: displayPage.steps,
            kit: displayPage.kit,
          }}
          onApply={handleApplyScan}
          onClose={closeScanner}
        />
      ) : null}

      {showInfo ? <InfoModal onClose={closeInfo} /> : null}

      {toast ? (
        <div className="toast" role="status" aria-live="polite">
          <span className="toast-dot" aria-hidden="true" />
          {toast}
        </div>
      ) : null}
    </div>
  );
}
