"use client";

import { GESTURE_ENABLED } from "@/lib/features";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  CircleHelp,
  Printer,
  Palette,
  Hand,
  Layers3,
  ScanLine,
  Plus, X,
} from "lucide-react";
import type { DrumEngine, EngineData, EngineSongSection } from "@/lib/audio";
import { createStarterGroove, preserveSongDraft } from "@/lib/grooves";
import {
  applyScanToPage,
  createSeedPage,
  createSeedSong,
  defaultTrackSettings,
  clonePattern,
  emptyPattern,
  emptyMutes,
  sanitizeStoredPage,
  sanitizeStoredSong,
  songFromPage,
  settingsForTrack,
  songFromScan,
  getSongClips, withSongClips, songPlaybackSections, getInstrumentPatterns,
} from "@/lib/patterns";
import {
  KITS,
  SWING_MAX,
  SWING_MIN,
  TRACK_IDS,
  clamp,
  normalizeSteps,
  PATTERN_IDS,
  type KitId,
  type SongClip, type ClipLane, type SongSection,
  type MuteMap,
  type Page,
  type Song,
  type TrackId,
  type TrackSettings,
} from "@/lib/types";
import { Collection } from "./Collection";
import { readCollection, OPEN_SONG_KEY, type Recording } from "@/lib/collection";
import dynamic from "next/dynamic";
import { instagram, withBasePath } from "@/lib/site";
import { Logo } from "./Logo";
import { KeyboardPads } from "./KeyboardPads";
import { Signal } from "./Signal";
import { RetroEqualizer } from "./RetroEqualizer";
import type { ScanApplyResult } from "./scanner/ScannerModal";
import { Sequencer } from "./Sequencer";
import { ThemeToggle } from "./ThemeToggle";
import { SoundPanel } from "./SoundPanel";
import { Transport } from "./Transport";
import { Sampler, type SamplerControls } from "./Sampler";
import { MixView } from "./MixView";
import type { PatternClipboard } from "./SongPanel";
import "./pattern-shelf.css";
import { emptySamplePattern, samplePatternFor, randomizeSamplePattern, SAMPLE_STEPS, type SamplePattern, type SamplerData } from "@/lib/sampler";

const ScannerModal = dynamic(() => import("./scanner/ScannerModal").then(mod => mod.ScannerModal));
const InfoModal = dynamic(() => import("./InfoModal").then(mod => mod.InfoModal));
const GestureProjection = dynamic(() => import("./GestureProjection").then(mod => mod.GestureProjection));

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

const PatternThumbnail = memo(function PatternThumbnail({section,lane}:{section:SongSection;lane:ClipLane}) {
  const count=lane==="drums"?section.steps:SAMPLE_STEPS;
  const rows=lane==="drums"?TRACK_IDS.map(track=>section.pattern[track].slice(0,count)):samplePatternFor(section.sampleSteps);
  const hits:string[]=[];
  rows.forEach((row,y)=>row.slice(0,count).forEach((value,x)=>{if(value)hits.push(`M${x*3} ${y*3}h2v2h-2z`);}));
  return <svg className="pattern-chip-preview" viewBox={`0 0 ${count*3-1} ${rows.length*3-1}`} preserveAspectRatio="none" aria-hidden="true"><path d={hits.join(" ")} fill="currentColor"/></svg>;
});

export function Studio() {
  const pathname = usePathname();
  const router = useRouter();
  const [page, setPage] = useState<Page>(() => createSeedPage());
  const [instrument, setInstrument] = useState<InstrumentView>(()=>instrumentFromPath(pathname));
  const [song, setSong] = useState<Song>(() => createSeedSong());
  const [silver, setSilver] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const restoredSession = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [startingAudio, setStartingAudio] = useState(false);
  const [currentSection, setCurrentSection] = useState(0);
  const [selectedSection, setSelectedSection] = useState("1");
  const [selectedClip, setSelectedClip] = useState<{lane: ClipLane; index: number} | null>(null);
  const patternClipboard = useRef<PatternClipboard|null>(null);
  const [manualEditor, setManualEditor] = useState<{songId:string;lane:ClipLane;letter:string}|null>(null);
  const [selectedTrack, setSelectedTrack] = useState<TrackId>("kick");
  const [mutes, setMutes] = useState<MuteMap>(() => emptyMutes());
  const [scanner, setScanner] = useState<ScannerState>({ open: false, mode: "camera" });
  const [showInfo, setShowInfo] = useState(false);
  const [projectionOpen, setProjectionOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const engineRef = useRef<DrumEngine | null>(null);
  const samplerRef = useRef<SamplerData | null>(null);
  const samplerControls = useRef<SamplerControls | null>(null);
  const [samplerSnapshot, setSamplerSnapshot] = useState<SamplerData | null>(null);
  const selectInstrument = useCallback((next: InstrumentView) => {
    setInstrument(next);
    setManualEditor(previous=>previous?.lane===next?previous:null);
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

  // Restore sessions created in either of the former playback modes.
  useEffect(() => {
    if (restoredSession.current) return;
    restoredSession.current=true;
    let restoredPage: Page | null = null;
    let restoredSong: Song | null = null;
    let wasSong = false;
    let restoredSection: string | undefined;
    let restoredMutes = emptyMutes();
    try {
      setSilver(window.localStorage.getItem(SKIN_KEY) !== "classic");
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          mode?: unknown; selectedSection?: unknown; page?: unknown; mutes?: Record<string, unknown>; song?: unknown;
        };
        restoredPage = sanitizeStoredPage(parsed?.page);
        restoredSong = sanitizeStoredSong(parsed?.song);
        if (parsed?.mode === "song" && restoredSong) wasSong = true;
        if (typeof parsed?.selectedSection === "string") restoredSection = parsed.selectedSection;
        if (parsed?.mutes && typeof parsed.mutes === "object") {
          for (const id of TRACK_IDS) restoredMutes[id] = parsed.mutes[id] === true;
        }
      }
    } catch {
      // Corrupted or unavailable storage must not break the studio.
    }
    if (restoredPage) setPage(restoredPage);
    // Convert legacy Live sessions to a one-pattern song without losing their notes.
    let nextSong = wasSong ? restoredSong : restoredPage ? songFromPage(restoredPage) : restoredSong;
    if (!wasSong && restoredSong) {
      try { preserveSongDraft(window.localStorage, restoredPage ?? createSeedPage(), restoredSong, restoredMutes); } catch { /* optional backup */ }
    }
    // A user opened a saved composition from the secondary Songs page.
    // Preserve the currently edited draft before swapping to the saved copy.
    try {
      const openId = window.sessionStorage.getItem(OPEN_SONG_KEY);
      if (openId) {
        window.sessionStorage.removeItem(OPEN_SONG_KEY);
        const entry = readCollection().find(item=>item.id===openId && item.song);
        if (entry?.song) {
          if (nextSong && restoredPage) preserveSongDraft(window.localStorage,restoredPage,{...nextSong,source:"manual"},restoredMutes);
          nextSong={...entry.song,id:crypto.randomUUID(),source:"manual"};
          restoredPage={...entry.page,source:"manual"}; setPage(restoredPage);
          restoredMutes=entry.mutes; restoredSection=undefined;
        }
      }
    } catch { /* Leave the prior draft intact if storage is unavailable. */ }
    if (nextSong) {
      nextSong = { ...nextSong, sections: nextSong.sections.map(section => ({ ...section, sampleSteps: samplePatternFor(section.sampleSteps) })) };
      setSong(nextSong);
    }
    setMutes(restoredMutes);
    setSelectedSection(nextSong?.sections.find(s => s.letter === restoredSection)?.letter
      ?? nextSong?.arrangement[0] ?? nextSong?.sections[0]?.letter ?? "1");
    setHydrated(true);
  }, []);

  // Persist with a small debounce so dragging sliders stays cheap.
  useEffect(() => {
    if (!hydrated) return;
    const persist = () => {
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ page, mutes, mode: "song", song, selectedSection }),
        );
      } catch {
        // Storage can be full or disabled; the app still works for this session.
      }
    };
    const timer = setTimeout(persist, 180);
    window.addEventListener("pagehide", persist);
    return () => { clearTimeout(timer); persist(); window.removeEventListener("pagehide", persist); };
  }, [page, mutes, song, selectedSection, hydrated]);

  const clips = useMemo(() => getSongClips(song), [song]);
  const songSequence = useMemo<EngineSongSection[]>(() => songPlaybackSections(song), [song]);
  // The instrument editors follow the actual transport slot, even if a
  // different clip was selected in Mix while the transport was running.
  const editLane: ClipLane = instrument === "sampler" ? "sampler" : instrument === "mix" ? selectedClip?.lane ?? "drums" : "drums";
  const playingLetter = isPlaying ? (clips[currentSection]?.[editLane] ?? null) : null;
  // Instrument shelves are a projection of the actual Mix, in first-use order.
  // Removing the final occurrence removes that pattern from this instrument's
  // shelf without deleting the other lane or the reusable local draft.
  const availablePatterns = useMemo(() => getInstrumentPatterns(song,editLane), [song,editLane]);
  const manualLetter = instrument!=="mix" && manualEditor?.songId===song.id && manualEditor.lane===editLane && availablePatterns.some(section=>section.letter===manualEditor.letter) ? manualEditor.letter : null;
  const following = isPlaying && instrument !== "mix" && !manualLetter;
  const visibleSection = following ? playingLetter : instrument==="mix" ? selectedSection : manualLetter ?? (availablePatterns.some(section=>section.letter===selectedSection)?selectedSection:availablePatterns[0]?.letter??null);
  const silentSlot = instrument!=="mix" && visibleSection === null;



  const engineData = useMemo<EngineData>(
    () => ({
      bpm: song.bpm,
      swing: song.swing,
      steps: song.steps,
      kit: song.kit,
      pattern: song.sections[0]?.pattern ?? page.pattern,
      trackSettings: page.trackSettings,
      mutes,
      drive: page.drive,
      space: page.space,
      song: songSequence,
    }),
    [song, page, mutes, songSequence],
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
      const engine = new DrumEngine(engineDataRef.current, (_step, section, slotIndex) => {
        if (typeof section !== "number") return;
        const current=slotIndex??engineDataRef.current.song?.[section]?.slotIndex??section;
        // A look-ahead event from a freshly removed slot must not light it up.
        if (engineDataRef.current.song?.some(item=>item.slotIndex===current)) setCurrentSection(current);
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
    const first = engineDataRef.current.song?.[0];
    if (!first) { showToast("Add a clip in Mix first"); setRecording(false); return; }
    setManualEditor(null);
    const request = ++playRequestRef.current;
    playStartingRef.current = true;
    setStartingAudio(true);
    setCurrentSection(first.slotIndex ?? 0);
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

  // Space is the transport shortcut even after clicking a pad, clip or
  // switch. Respect text editing, native select controls and keyboard-focused
  // buttons (Tab navigation can still activate them normally).
  const keyboardNavigation = useRef(false);
  useEffect(() => {
    const onPointerDown=()=>{keyboardNavigation.current=false;};
    const onKeyDown = (event: KeyboardEvent) => {
      if(event.key==="Tab"){keyboardNavigation.current=true;return;}
      if (event.code !== "Space" || event.repeat || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (scanner.open || showInfo || projectionOpen || document.querySelector("dialog[open], [role='dialog'][aria-modal='true']")) return;
      const target = event.target;
      if(target instanceof HTMLElement){
        if(target.isContentEditable||target.closest("textarea,select,[role='textbox'],input:not([type='range']):not([type='button']):not([type='checkbox'])"))return;
        if(keyboardNavigation.current && target.closest("button,a,[role='button'],[role='switch'],input"))return;
      }
      event.preventDefault();
      void togglePlay();
    };
    window.addEventListener("pointerdown",onPointerDown,true);
    window.addEventListener("keydown", onKeyDown,true);
    return () => {window.removeEventListener("pointerdown",onPointerDown,true);window.removeEventListener("keydown",onKeyDown,true);};
  }, [scanner.open, showInfo, projectionOpen, togglePlay]);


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

  const handleToggleStep = useCallback((track: TrackId, step: number) => {
    if (!visibleSection) return;
    updateSong(previous => ({ ...previous, source: "manual", sections: previous.sections.map(section => {
      if (section.letter !== visibleSection || step < 0 || step >= section.steps) return section;
      const pattern = { ...section.pattern, [track]: [...section.pattern[track]] };
      pattern[track][step] = !pattern[track][step];
      return { ...section, pattern, ...(section.lanes && !section.lanes.includes("drums") ? {lanes:[...section.lanes,"drums" as const]} : {}) };
    }) }));
  }, [visibleSection, updateSong]);

  const handleSamplerStepsChange = useCallback((updater: (previous: SamplePattern) => SamplePattern) => {
    if (!visibleSection) return;
    updateSong(previous => ({ ...previous, source: "manual", sections: previous.sections.map(section =>
      section.letter === visibleSection ? { ...section, sampleSteps: updater(samplePatternFor(section.sampleSteps)), ...(section.lanes && !section.lanes.includes("sampler") ? {lanes:[...section.lanes,"sampler" as const]} : {}) } : section) }));
  }, [visibleSection, updateSong]);

  const handleBpmChange = useCallback((bpm: number) => {
    updateSong(previous => ({ ...previous, bpm: clamp(bpm, 50, 180) }));
  }, [updateSong]);
  const handleSwingChange = useCallback((swing: number) => {
    updateSong(previous => ({ ...previous, swing: clamp(swing, SWING_MIN, SWING_MAX) }));
  }, [updateSong]);
  const handleStepsChange = useCallback((steps: number) => {
    if (!visibleSection) return;
    const normalized = normalizeSteps(steps);
    updateSong(previous => ({ ...previous, steps: normalized, sections: previous.sections.map(section =>
      section.letter === visibleSection ? { ...section, steps: normalized } : section) }));
  }, [visibleSection, updateSong]);
  const handleKitChange = useCallback((kit: KitId) => {
    updateSong(previous => ({ ...previous, kit }));
    updatePage(previous => ({ ...previous, kit, drive: KITS[kit].drive, space: KITS[kit].space, trackSettings: defaultTrackSettings(kit) }));
  }, [updatePage, updateSong]);
  const handleTitleChange = useCallback((title: string) => {
    updateSong(previous => ({ ...previous, title: title.slice(0, 34) }));
  }, [updateSong]);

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
    if (!target?.letter) return;
    const { step, letter } = target;
    setSong(previous => {
      const section = previous.sections.find(item => item.letter === letter);
      if (!section || step >= section.steps || section.pattern[track][step]) return previous;
      const pattern = { ...section.pattern, [track]: [...section.pattern[track]] };
      pattern[track][step] = true;
      return { ...previous, source: "manual", updatedAt: Date.now(),
        sections: previous.sections.map(item => item.letter === letter ? { ...item, pattern } : item) };
    });
  }, [recording, previewTrack]);

  const handleToggleRecording = useCallback(() => {
    if (recording) { setRecording(false); return; }
    setRecording(true);
    if (!engineRef.current?.isPlaying) void togglePlay();
  }, [recording, togglePlay]);

  const handleClearPattern = useCallback(() => {
    // Keep an undoable draft in Collection rather than silently destroying a beat.
    const pattern = song.sections.find(section => section.letter === visibleSection)?.pattern;
    if (!pattern || !TRACK_IDS.some(track => pattern[track].some(Boolean))) return;
    let saved = true;
    try {
      preserveSongDraft(window.localStorage, page, { ...song, source: "manual" }, mutes);
    } catch {
      saved = false;
      if (!window.confirm("Can’t retain the current draft. Clear this pattern anyway?")) return;
    }
    updateSong(previous => ({ ...previous, sections: previous.sections.map(section =>
      section.letter === visibleSection ? { ...section, pattern: emptyPattern() } : section) }));
    showToast(saved ? "Pattern cleared · previous draft in Collection" : "Pattern cleared");
  }, [page, song, mutes, visibleSection, updateSong, showToast]);

  const handleSelectTrack = useCallback((track: TrackId) => {
    setSelectedTrack(track);
    void previewTrack(track);
  }, [previewTrack]);

  const handleAudition = useCallback(() => { void previewTrack(selectedTrack); }, [previewTrack, selectedTrack]);

  const handleTrackSettingChange = useCallback(
    (track: TrackId, key: keyof TrackSettings, value: number) => {
      updatePage((previous) => ({
        ...previous,
        trackSettings: {
          ...previous.trackSettings,
          [track]: {
            ...settingsForTrack(previous.trackSettings, track),
            [key]: value,
          },
        },
      }));
    },
    [updatePage],
  );
  const handleSettingChange = useCallback((key: keyof TrackSettings, value: number) =>
    handleTrackSettingChange(selectedTrack, key, value), [handleTrackSettingChange, selectedTrack]);

  const handleDriveChange = useCallback(
    (drive: number) => updatePage((previous) => ({ ...previous, drive: clamp(drive, 0, 1) })),
    [updatePage],
  );

  const handleSpaceChange = useCallback(
    (space: number) => updatePage((previous) => ({ ...previous, space: clamp(space, 0, 1) })),
    [updatePage],
  );

  const defaultSettings = useMemo(() => defaultTrackSettings(song.kit), [song.kit]);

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

  const handleApplyScan = useCallback((result: ScanApplyResult) => {
    stopAudio();
    let nextSong: Song;
    if (result.kind === "song") nextSong = songFromScan(result.song);
    else nextSong = songFromPage(applyScanToPage(page, result.config, result.pattern));
    const scanned = withSongClips({ ...nextSong, sections: nextSong.sections.map(section => ({ ...section, sampleSteps: emptySamplePattern(), lanes:["drums"] })) },
      nextSong.arrangement.map(letter=>({drums:letter,sampler:null})));
    setSong(scanned);
    setSelectedSection(scanned.arrangement[0] ?? "1"); setSelectedClip(null);
    setCurrentSection(0);
    updatePage(previous => ({ ...previous, kit: nextSong.kit, drive: KITS[nextSong.kit].drive,
      space: KITS[nextSong.kit].space, trackSettings: defaultTrackSettings(nextSong.kit) }));
    setScanner(previous => ({ ...previous, open: false }));
    showToast(`Recognized ${nextSong.sections.length} ${nextSong.sections.length === 1 ? "pattern" : "patterns"}`);
    if (scanned.arrangement.length>1 || scanned.sections.length>1) handleInstrument("mix");
  }, [page, showToast, updatePage, stopAudio, handleInstrument]);

  const handleSelectClip = useCallback((lane: ClipLane, index: number, letter: string) => {
    setSelectedSection(letter);
    setSelectedClip({lane, index});
  }, []);
  const reconcileLiveArrangement = useCallback((next: SongClip[]) => {
    const occupied=next.findIndex(clip=>clip.drums||clip.sampler);
    if(occupied<0){stopAudio();setCurrentSection(0);return;}
    if(!isPlaying){setCurrentSection(occupied);return;}
    setCurrentSection(previous=>{
      if(next[previous]?.drums||next[previous]?.sampler)return previous;
      const after=next.findIndex((clip,index)=>index>previous&&(clip.drums||clip.sampler));
      return after>=0?after:occupied;
    });
  },[isPlaying,stopAudio]);
  const backupSong = useCallback(() => {
    try { preserveSongDraft(window.localStorage, page, { ...song, source: "manual" }, mutes); return true; }
    catch { return window.confirm("Can’t retain the current draft in Collection. Replace it anyway?"); }
  }, [page, song, mutes]);

  const handleClipsChange = useCallback((next: SongClip[]) => {
    const missing = (["drums", "sampler"] as const).find(lane => !next.some(slot => !!slot[lane]));
    if (missing && !backupSong()) return;
    const normalized = withSongClips(song, next);
    const normalizedClips = getSongClips(normalized);
    reconcileLiveArrangement(normalizedClips);
    updateSong(() => ({ ...normalized, source: "manual" }));
    if (missing) {
      const index = normalizedClips.findIndex(slot => !!slot[missing]);
      if(index>=0){setSelectedClip({lane:missing,index});setSelectedSection(normalizedClips[index][missing]!);}
    } else setSelectedClip(previous => previous && normalizedClips[previous.index]?.[previous.lane] ? previous : null);
  }, [song, updateSong, reconcileLiveArrangement, backupSong]);

  const handleNewPattern = useCallback((lane: ClipLane, at?: number) => {
    const letter = PATTERN_IDS.find(letter => !song.sections.some(section => section.letter === letter));
    if (!letter) return;
    const nextClips = getSongClips(song).map(clip => ({ ...clip }));
    let index = typeof at==="number" && nextClips[at] && !nextClips[at][lane] ? at : nextClips.findIndex(clip => !clip[lane]);
    if (index < 0) { if (nextClips.length >= 64) return; index = nextClips.length; nextClips.push({ drums: null, sampler: null }); }
    nextClips[index][lane] = letter;
    stopAudio(); setCurrentSection(0);
    const steps = song.sections.find(section => section.letter === selectedSection)?.steps ?? song.steps;
    updateSong(previous => ({ ...withSongClips({ ...previous, sections: [...previous.sections, { letter, steps, pattern: emptyPattern(), sampleSteps: emptySamplePattern(), lanes:[lane] }] }, nextClips), source: "manual" }));
    setSelectedSection(letter); setSelectedClip({lane,index}); setManualEditor(null);
    showToast(`${lane === "drums" ? "Drum" : "Sampler"} pattern ${letter} created`);
  }, [song, selectedSection, stopAudio, updateSong, showToast]);

  // Delete this instrument's pattern from every occurrence in Mix without
  // disturbing the other instrument's clips or their sound settings.
  const handleRemoveLanePattern = useCallback((lane:ClipLane,letter:string) => {
    const nextClips = getSongClips(song).map(slot=>({ ...slot, [lane]:slot[lane]===letter?null:slot[lane] }));
    if (!clips.some(slot=>slot[lane]===letter) || !backupSong()) return;
    const normalized=withSongClips(song,nextClips);
    const normalizedClips=getSongClips(normalized);
    reconcileLiveArrangement(normalizedClips);
    updateSong(()=>({...normalized,source:"manual"}));
    const nextIndex=normalizedClips.findIndex(slot=>!!slot[lane]);
    setSelectedClip(nextIndex>=0?{lane,index:nextIndex}:null);
    if(nextIndex>=0) setSelectedSection(normalizedClips[nextIndex][lane]!);
    setManualEditor(null);
    showToast(`${lane==="drums"?"D":"S"}${letter} removed from Mix · previous draft in Collection`);
  }, [song, clips, backupSong, reconcileLiveArrangement, updateSong, showToast]);

  // Copy existing triggers into a distinct, editable pattern; never modify
  // the source or shift the other instrument's lane.
  const handleDuplicateClip = useCallback((lane: ClipLane, source: SongSection, at: number) => {
    const letter = PATTERN_IDS.find(letter => !song.sections.some(section => section.letter === letter));
    if (!letter) { showToast("Pattern limit reached"); return; }
    const nextClips = getSongClips(song).map(clip => ({ ...clip }));
    const index = Math.max(0, Math.min(at, nextClips.length));
    let free = nextClips.findIndex((clip,pos) => pos >= index && !clip[lane]);
    if (free < 0) {
      if (nextClips.length >= 64) { showToast("Timeline is full"); return; }
      free = nextClips.length; nextClips.push({ drums: null, sampler: null });
    }
    for (let j=free;j>index;j--) nextClips[j][lane]=nextClips[j-1][lane];
    nextClips[index][lane]=letter;
    const duplicate: SongSection = {
      letter, steps: source.steps, lanes:[lane],
      pattern: lane==="drums" ? clonePattern(source.pattern) : emptyPattern(),
      sampleSteps: lane==="sampler" ? samplePatternFor(source.sampleSteps) : emptySamplePattern(),
    };
    stopAudio(); setCurrentSection(0);
    updateSong(previous => ({ ...withSongClips({ ...previous, sections:[...previous.sections,duplicate] },nextClips), source:"manual" }));
    setSelectedSection(letter); setSelectedClip({lane,index}); setManualEditor(null);
    showToast(`Copied ${lane==="drums"?"D":"S"}${source.letter} → ${lane==="drums"?"D":"S"}${letter}`);
  }, [song, updateSong, stopAudio, showToast]);

  // The same clipboard and shortcut semantics work on either instrument
  // shelf and on the arrangement. Text editing keeps its native shortcuts.
  useEffect(()=>{
    if(instrument==="mix") return;
    const lane:ClipLane=instrument==="sampler"?"sampler":"drums";
    const handler=(event:KeyboardEvent)=>{
      if(event.altKey||event.shiftKey||event.repeat||event.defaultPrevented)return;
      const target=event.target;
      if(target instanceof HTMLElement && (target.isContentEditable||target.closest("input,textarea,select,[role='textbox'],dialog[open]")))return;
      if(document.querySelector("dialog[open], [role='dialog'][aria-modal='true']"))return;
      const key=event.code==="KeyD"?"d":event.code==="KeyC"?"c":event.code==="KeyV"?"v":event.key.toLowerCase();
      const selected=availablePatterns.find(section=>section.letter===visibleSection);
      const index=selectedClip?.lane===lane&&clips[selectedClip.index]?.[lane]===visibleSection?selectedClip.index:clips.findIndex(clip=>clip[lane]===visibleSection);
      if(!event.metaKey&&!event.ctrlKey){
        if((key==="backspace"||key==="delete")&&selected&&target instanceof HTMLElement&&target.closest(".pattern-chip-wrap")){
          event.preventDefault();handleRemoveLanePattern(lane,selected.letter);
        }
        return;
      }
      if(key==="c"&&selected){
        if(window.getSelection()?.toString())return;
        event.preventDefault();
        patternClipboard.current={lane,source:structuredClone(selected),index:Math.max(index,0)};
        showToast(`Copied ${lane==="drums"?"D":"S"}${selected.letter}`);
      } else if(key==="d"&&selected){
        event.preventDefault(); handleDuplicateClip(lane,selected,index>=0?index+1:clips.length);
      } else if(key==="v"&&patternClipboard.current){
        event.preventDefault();
        const copied=patternClipboard.current;
        if(copied.lane!==lane){showToast(`Copy a ${lane==="drums"?"Drum":"Sampler"} pattern first`);return;}
        const empty=clips.findIndex(slot=>!slot[lane]);
        handleDuplicateClip(lane,copied.source,index>=0?index+1:empty>=0?empty:clips.length);
      }
    };
    window.addEventListener("keydown",handler,true);
    return()=>window.removeEventListener("keydown",handler,true);
  },[instrument,availablePatterns,visibleSection,selectedClip,clips,handleDuplicateClip,handleRemoveLanePattern,showToast]);

  const handleNewSong = useCallback(() => {
    if (!backupSong()) return;
    stopAudio(); setCurrentSection(0);
    const now = Date.now();
    const nextPage: Page = { ...page, id: crypto.randomUUID(), title: "Untitled song", bpm: song.bpm, swing: song.swing, kit: song.kit,
      steps: song.steps, pattern: emptyPattern(), sampleSteps: emptySamplePattern(), trackSettings: defaultTrackSettings(song.kit), source: "manual", createdAt: now, updatedAt: now };
    setPage(nextPage); setSong(songFromPage(nextPage)); setSelectedSection("1"); setMutes(emptyMutes()); setSelectedClip(null);
    showToast("New song — previous draft in Collection");
  }, [backupSong, page, song, stopAudio, showToast]);

  const handleRemovePattern = useCallback((letter: string) => {
    if (song.sections.length <= 1 || !backupSong()) return;
    const remaining = song.sections.filter(section => section.letter !== letter);
    const nextClips = getSongClips(song).map(clip => ({drums:clip.drums===letter?null:clip.drums,sampler:clip.sampler===letter?null:clip.sampler}));
    const normalized=withSongClips({...song,sections:remaining},nextClips);
    reconcileLiveArrangement(getSongClips(normalized));
    setSong({...normalized,source:"manual",updatedAt:Date.now()});
    setSelectedClip(null);
    if (selectedSection === letter) setSelectedSection(remaining[0].letter);
  }, [song, selectedSection, backupSong, reconcileLiveArrangement]);

  const handleNewGroove = useCallback(() => {
    if (!backupSong()) return;
    const fresh = createStarterGroove(song.title);
    // One slot per Random action, with one editable pattern per instrument.
    const generated = songFromPage(fresh.page);
    stopAudio(); setCurrentSection(0); setMutes(emptyMutes());
    setSong({ ...generated, id: crypto.randomUUID(), sections: generated.sections.map(section => ({ ...section, sampleSteps: randomizeSamplePattern() })) });
    setSelectedSection(generated.arrangement[0] ?? "1"); setSelectedClip(null); setPage(fresh.page);
    showToast(`Random Drums + Sampler: ${generated.title}`);
  }, [backupSong, song, showToast, stopAudio]);

  const selectedSectionData = visibleSection ? song.sections.find(section => section.letter === visibleSection) ?? song.sections[0] : undefined;
  const selectedSampleSteps = useMemo(() => silentSlot ? emptySamplePattern() : samplePatternFor(selectedSectionData?.sampleSteps), [silentSlot, selectedSectionData?.sampleSteps]);

  // When stopped, switching instrument tabs edits the corresponding clip;
  // while playing, only the transport determines the instrument's selection.
  useEffect(() => {
    if (instrument === "mix" || isPlaying || manualLetter) return;
    const lane: ClipLane = instrument === "sampler" ? "sampler" : "drums";
    const index = selectedClip && clips[selectedClip.index]?.[lane] ? selectedClip.index : clips.findIndex(clip => clip[lane] === selectedSection);
    const found = index >= 0 ? index : clips.findIndex(clip => !!clip[lane]);
    const letter = clips[found]?.[lane];
    if (letter && (selectedClip?.lane !== lane || selectedClip.index !== found || selectedSection !== letter)) {
      setSelectedClip({lane,index:found}); setSelectedSection(letter);
    }
  }, [instrument, clips, selectedSection, selectedClip, isPlaying, manualLetter]);

  useEffect(() => {
    if (!following || !playingLetter) return;
    setSelectedSection(playingLetter);
    setSelectedClip(previous => previous?.lane===editLane && previous.index===currentSection ? previous : {lane:editLane,index:currentSection});
  }, [following, playingLetter, editLane, currentSection]);

  const displayPage = useMemo<Page>(() => ({ ...page,
    title: song.title, bpm: song.bpm, swing: song.swing,
    steps: following ? songSequence.find(item=>item.slotIndex===currentSection)?.steps ?? song.steps : selectedSectionData?.steps ?? song.steps,
    kit: song.kit, pattern: silentSlot ? emptyPattern() : selectedSectionData?.pattern ?? page.pattern, source: song.source,
    sampleSteps: selectedSampleSteps,
  }), [page, song, selectedSectionData, selectedSampleSteps, following, currentSection, songSequence, silentSlot]);

  const sequencerPage = useMemo(() => ({
    title: displayPage.title, kit: displayPage.kit, steps: displayPage.steps, pattern: displayPage.pattern,
  }), [displayPage.title, displayPage.kit, displayPage.steps, displayPage.pattern]);
  const selectedSettings = settingsForTrack(page.trackSettings, selectedTrack);
  const kit = KITS[displayPage.kit];
  const patternPlaying = isPlaying && (following || playingLetter === visibleSection);
  const loadCollectionEntry = (entry: Recording) => {
    if (!backupSong()) return;
    stopAudio(); setCurrentSection(0); setMutes(entry.mutes); setSelectedClip(null);
    if (entry.song) {
      const restored = entry.song;
      setSong({ ...restored, id: crypto.randomUUID(), source: "manual", sections: restored.sections.map(section => ({ ...section, sampleSteps: samplePatternFor(section.sampleSteps) })) });
      setSelectedSection(restored.arrangement[0] ?? "1");
      const { drive, space, trackSettings } = entry.page;
      setPage(prev => ({ ...prev, drive, space, trackSettings }));
    } else {
      setPage({ ...entry.page, source: "manual" }); setSong(songFromPage(entry.page)); setSelectedSection("1");
    }
    showToast(`Opened “${(entry.song ?? entry.page).title}”`);
  };
  const collectionTools = () => <Collection page={displayPage} song={song} samplerData={samplerSnapshot}
    section={visibleSection ?? selectedSection} mutes={mutes} notify={showToast} onLoad={loadCollectionEntry}/>;
  const choosePattern = (letter:string) => {
    if (!availablePatterns.some(section=>section.letter===letter)) return;
    if (isPlaying && letter===playingLetter) { setManualEditor(null); return; }
    const index=clips.findIndex(clip=>clip[editLane]===letter);
    setSelectedSection(letter);
    setSelectedClip(index>=0?{lane:editLane,index}:null);
    setManualEditor({songId:song.id,lane:editLane,letter});
  };
  const patternContext = <section className="pattern-context" aria-label="Available patterns">
    <div className="pattern-context-head">
      <div className="pattern-context-title"><span className="eyebrow">PATTERNS</span><span className="pattern-picker-count">{availablePatterns.length} IN MIX</span>
        {instrument!=="mix" && <button type="button" className="pattern-shelf-add" aria-label={`Create ${editLane==="drums"?"drum":"sampler"} pattern`} title="Create pattern in Mix"
          disabled={song.sections.length>=PATTERN_IDS.length || (clips.length>=64 && !clips.some(slot=>!slot[editLane]))}
          onClick={()=>handleNewPattern(editLane)}><Plus size={15} strokeWidth={1.8}/></button>}
        {isPlaying && <span className="pattern-context-playing"><i aria-hidden="true"/> {playingLetter?`${editLane==="sampler"?"S":"D"}${playingLetter} PLAYING`:"REST"} · {String(currentSection+1).padStart(2,"0")}</span>}
      </div>
      <div className="pattern-context-actions">
        {isPlaying && manualLetter && <button className="project-action pattern-follow" type="button" onClick={()=>setManualEditor(null)}>Follow</button>}
        <button type="button" className="project-action pattern-arrange" onClick={() => handleInstrument("mix")}><Layers3 size={14}/> Arrange in Mix <ArrowUpRight size={12}/></button>
      </div>
    </div>
    <div className="pattern-chip-list" role="group" aria-label={editLane==="sampler"?"Sampler patterns":"Drum patterns"}>
      {availablePatterns.map(section=>{
        const name=`${editLane==="sampler"?"S":"D"}${section.letter}`;
        const removable=instrument!=="mix"&&visibleSection===section.letter;
        return <div key={section.letter} className={`pattern-chip-wrap${removable?" has-delete":""}`}>
          <button type="button" className={`pattern-chip${isPlaying&&playingLetter===section.letter?" is-playing":""}`}
            aria-label={`Select ${name}`} aria-pressed={visibleSection===section.letter} aria-keyshortcuts="Meta+D Meta+C Meta+V Control+D Control+C Control+V"
            aria-current={isPlaying&&playingLetter===section.letter?"true":undefined}
            onClick={()=>choosePattern(section.letter)}>
            <span className="pattern-chip-heading"><strong>PATTERN {name}</strong></span>
            <PatternThumbnail section={section} lane={editLane}/>
          </button>
          {removable && <button type="button" className="pattern-shelf-delete" aria-label={`Delete ${name} from ${editLane==="sampler"?"Sampler":"Drums"}`} title={`Remove all ${name} clips from Mix`} onClick={()=>handleRemoveLanePattern(editLane,section.letter)}><X size={13} strokeWidth={1.7}/></button>}
        </div>;
      })}
      {!availablePatterns.length&&<span className="pattern-picker-empty">No patterns yet. Press + to create one.</span>}
    </div>
  </section>;


  return (
    <div className="app" data-knob-skin={silver ? "silver" : "classic"}>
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
          audioLoading={startingAudio} visualsPaused={projectionOpen} onAudioIntent={warmAudio} bpm={displayPage.bpm}
          onBpmChange={handleBpmChange} swing={displayPage.swing} onSwingChange={handleSwingChange}
          steps={displayPage.steps} onStepsChange={handleStepsChange} kit={displayPage.kit}
          onKitChange={handleKitChange} engineRef={engineRef}
          instruments={{drums:samplerSnapshot?.drumsEnabled ?? true,samples:samplerSnapshot?.enabled ?? false}}
          onInstrumentToggle={lane=>samplerControls.current?.toggleLane(lane)} onRandom={handleNewGroove}/>
      </div>
      <main className="shell" id="top">
        <div className="instrument-view" id="drums-view" role="tabpanel" aria-labelledby="drums-tab" hidden={instrument !== "drums"}>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <h1 id="hero-title" style={{ fontFamily: "var(--font-hero, var(--font-sans))" }}>paper <mark style={{ fontFamily: "inherit" }}>synth</mark></h1>
            <p className="byline"><em>Fill in squares on graph paper, scan the page, and hear your rhythm come to life as a loop.</em></p>
          </div>
          {projectionOpen ? <div aria-hidden="true" className="hero-visual-placeholder"/> : silver ? <Signal engineRef={engineRef} active={isPlaying} recording={recording} /> : <RetroEqualizer engineRef={engineRef} active={isPlaying} />}
          <div className="hero-side">
            <p>Draw beats on paper, edit them and export as WAV or MIDI.</p>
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
                Try demo
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </section>

        <section className="studio" aria-label="Drum machine">
          <div className="studio-main">
            <div className="mode-bar">
              <div className="project-actions">
                {GESTURE_ENABLED && <button type="button" className="project-action" onClick={() => setProjectionOpen(true)}><Hand size={14}/> Gesture mode</button>}
              </div>
              {instrument === "drums" && collectionTools()}
            </div>

            {hydrated ? <Sequencer
              page={sequencerPage}
              isPlaying={patternPlaying && instrument === "drums" && !projectionOpen}
              engineRef={engineRef}
              selectedTrack={selectedTrack}
              mutes={mutes}
              onToggleStep={handleToggleStep}
              onSelectTrack={handleSelectTrack}
              onToggleMute={handleToggleMute}
              onTitleChange={handleTitleChange}
              onClear={handleClearPattern}
              onStepsChange={handleStepsChange}
              onKitChange={handleKitChange}
              patternLetter={visibleSection ?? "REST"}
            /> : (
              <section className="seq-card card seq-placeholder" aria-label="Sequencer" aria-busy="true">
                <div className="seq-top"><div className="seq-heading"><span className="eyebrow">PAGE 01 / PATTERN</span><p className="seq-placeholder-label">Preparing a fresh groove…</p></div></div>
                <div className="seq-placeholder-grid" aria-hidden="true" />
              </section>
            )}

            {instrument==="drums" && patternContext}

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
                    <span>Press Random for a pattern or arrangement, start a blank song in Mix, or scan a hand-drawn sheet.</span>
                  </div>
                </li>
                <li>
                  <b>02</b>
                  <div>
                    <strong>Shape the drum sounds</strong>
                    <span>Click a step to edit the rhythm. Select a voice in the virtual drum synth to tune the kick, shorten a snare or pan the hi-hats. Arrange patterns for both instruments in Mix.</span>
                  </div>
                </li>
                <li>
                  <b>03</b>
                  <div>
                    <strong>Export your beat as MIDI or WAV</strong>
                    <span>Open Export and choose MIDI to download editable drum notes (.mid) or WAV for stereo audio with effects. Choose a single pattern or your whole song. WAV includes the enabled instruments.</span>
                  </div>
                </li>
              </ol>
            </section>
          </div>

          <aside className="rail" aria-label="Sound and scanner">
            <KeyboardPads recording={recording} loading={startingAudio} enabled={hydrated && !scanner.open && !showInfo && !projectionOpen && instrument === "drums"}
              onTap={handlePadTap} onRecord={handleToggleRecording} onIntent={warmAudio} />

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
                    Try the demo sheet
                    <ArrowUpRight size={14} />
                  </button>
                </div>
              </div>
            </section>

            {GESTURE_ENABLED && <section className="scan-card gesture-card" aria-labelledby="gesture-card-title">
              <div className="scan-art gesture-art" aria-hidden="true">
                <span className="scan-art-chip"><i/> HAND TRACKING</span>
                <span className="scan-art-size">LIVE / LOCAL</span>
                <div className="gesture-art-screen">
                  <div className="gesture-art-grid">{Array.from({ length: 32 }, (_, i) => <i key={i}/>)}</div>
                  <div className="gesture-art-controls"><i/><i/><i/><i/></div>
                  <span className="gesture-art-pointer"><Hand size={30} strokeWidth={1.4}/></span>
                </div>
                <ScanLine className="gesture-art-frame" size={160} strokeWidth={.45}/>
              </div>
              <div className="scan-card-body">
                <span className="eyebrow eyebrow-light">GESTURE MODE</span>
                <h2 id="gesture-card-title">Your hands.<br/>Your instrument.</h2>
                <p>Open the camera and control the grid and sound knobs with your hand. Point and bend your index finger to tap. Pinch and move to turn a knob. No projector required.</p>
                <button type="button" className="scan-card-btn" onClick={() => setProjectionOpen(true)}>
                  <Hand size={16}/> Open gesture mode <ArrowRight size={16}/>
                </button>
              </div>
            </section>}
          </aside>
        </section>
        </div>

        <div className="instrument-view sampler-view" id="sampler-view" role="tabpanel" aria-labelledby="sampler-tab" hidden={instrument !== "sampler"}>
          <Sampler engineRef={engineRef} getEngine={getEngine} onData={handleSamplerData}
            playing={patternPlaying} visible={instrument === "sampler"} controlsRef={samplerControls}
            steps={selectedSampleSteps} selectedSection={visibleSection ?? "REST"} sectionLength={displayPage.steps} onStepsChange={handleSamplerStepsChange} />
          {instrument === "sampler" && patternContext}
        </div>

        <div className="instrument-view sampler-view" id="mix-view" role="tabpanel" aria-labelledby="mix-tab" hidden={instrument !== "mix"}>
          {instrument === "mix" && <MixView song={song} clips={clips} selectedClip={selectedClip} selectedLetter={selectedSection}
            activeTokenIndex={isPlaying ? currentSection : -1} page={displayPage} mutes={mutes} sampleData={samplerSnapshot}
            controls={samplerControls} engine={engineRef} playing={isPlaying} onStep={handleToggleStep} onMute={handleToggleMute}
            onSelectClip={handleSelectClip} onClipsChange={handleClipsChange} onNewPattern={handleNewPattern}
            onNewSong={handleNewSong} onRemovePattern={handleRemovePattern} toolbar={collectionTools()} onDuplicateClip={handleDuplicateClip} notify={showToast} clipboard={patternClipboard} patternPlaying={patternPlaying}
            onSampleStep={(index, step) => { handleSamplerStepsChange(previous => previous.map((row, i) => i === index ? row.map((value, j) => j === step ? !value : value) : row)); samplerControls.current?.enable(); }} />}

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
            <a href={withBasePath("/songs/")}>Songs <ArrowUpRight size={12}/></a>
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
          songMode={true}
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
      {GESTURE_ENABLED && projectionOpen && <GestureProjection page={displayPage} isPlaying={isPlaying} patternPlaying={patternPlaying} engineRef={engineRef}
        onClose={() => setProjectionOpen(false)} onToggleStep={handleToggleStep}
        onTogglePlay={() => void togglePlay()} onBpmChange={handleBpmChange} onSwingChange={handleSwingChange}
        onTrackSettingChange={handleTrackSettingChange} onDriveChange={handleDriveChange} onSpaceChange={handleSpaceChange} />}

      {toast ? (
        <div className="toast" role="status" aria-live="polite">
          <span className="toast-dot" aria-hidden="true" />
          {toast}
        </div>
      ) : null}
    </div>
  );
}
