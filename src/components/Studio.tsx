"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  CircleHelp,
  Printer,
} from "lucide-react";
import { DrumEngine, type EngineData, type EngineSongSection } from "@/lib/audio";
import {
  applyScanToPage,
  clonePattern,
  createSeedPage,
  createSeedSong,
  defaultTrackSettings,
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
import { InfoModal } from "./InfoModal";
import { Logo } from "./Logo";
import { ScannerModal, type ScanApplyResult } from "./scanner/ScannerModal";
import { Sequencer } from "./Sequencer";
import { SongPanel } from "./SongPanel";
import { SoundPanel } from "./SoundPanel";
import { Transport } from "./Transport";

const STORAGE_KEY = "papersynth.studio.v1";

const SCAN_ART_ROWS: number[][] = [
  [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
  [1, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0],
];

interface ScannerState {
  open: boolean;
  mode: "camera" | "demo";
}

export function Studio() {
  const [page, setPage] = useState<Page>(() => createSeedPage());
  const [mode, setMode] = useState<StudioMode>("live");
  const [song, setSong] = useState<Song>(() => createSeedSong());
  const [hydrated, setHydrated] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentStep, setCurrentStep] = useState(-1);
  const [currentSection, setCurrentSection] = useState(0);
  const [selectedSection, setSelectedSection] = useState("A");
  const [selectedTrack, setSelectedTrack] = useState<TrackId>("kick");
  const [mutes, setMutes] = useState<MuteMap>(() => emptyMutes());
  const [scanner, setScanner] = useState<ScannerState>({ open: false, mode: "camera" });
  const [showInfo, setShowInfo] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const engineRef = useRef<DrumEngine | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  // Restore the single notebook page from localStorage after hydration.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          page?: unknown;
          mutes?: Record<string, unknown>;
          mode?: unknown;
          song?: unknown;
        };
        const restored = sanitizeStoredPage(parsed?.page);
        if (restored) setPage(restored);
        const restoredSong = sanitizeStoredSong(parsed?.song);
        if (restoredSong) {
          setSong(restoredSong);
          setSelectedSection(restoredSong.sections[0]?.letter ?? "A");
        }
        if (parsed?.mode === "song" && restoredSong) {
          setMode("song");
        }
        if (parsed?.mutes && typeof parsed.mutes === "object") {
          setMutes((prev) => {
            const next = { ...prev };
            for (const id of TRACK_IDS) {
              if (typeof parsed.mutes?.[id] === "boolean") {
                next[id] = Boolean(parsed.mutes[id]);
              }
            }
            return next;
          });
        }
      }
    } catch {
      // Corrupted storage should never break the studio.
    }
    setHydrated(true);
  }, []);

  // Persist with a small debounce so dragging sliders stays cheap.
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ page, mutes, mode, song }),
        );
      } catch {
        // Storage can be full or disabled; the app still works for this session.
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [page, mutes, mode, song, hydrated]);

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

  useEffect(() => {
    const engine = new DrumEngine(engineDataRef.current, (step, section) => {
      setCurrentStep(step);
      if (typeof section === "number") setCurrentSection(section);
    });
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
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

  const togglePlay = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.isPlaying) {
      engine.stop();
      setIsPlaying(false);
      return;
    }
    try {
      engine.setData(engineDataRef.current);
      await engine.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
      showToast("Не удалось запустить звук. Проверьте громкость устройства.");
    }
  }, [showToast]);

  // Space toggles playback unless a control or modal has focus.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat) return;
      if (scanner.open || showInfo) return;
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
    setPage((previous) => ({ ...updater(previous), updatedAt: Date.now() }));
  }, []);

  const updateSong = useCallback((updater: (previous: Song) => Song) => {
    setSong((previous) => ({ ...updater(previous), updatedAt: Date.now() }));
  }, []);

  const handleToggleStep = useCallback(
    (track: TrackId, step: number) => {
      if (mode === "song") {
        updateSong((previous) => ({
          ...previous,
          source: "manual",
          sections: previous.sections.map((section) => {
            if (section.letter !== selectedSection) return section;
            const pattern = clonePattern(section.pattern);
            pattern[track][step] = !pattern[track][step];
            return { ...section, pattern };
          }),
        }));
        return;
      }
      updatePage((previous) => {
        const pattern = clonePattern(previous.pattern);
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

  const handleSelectTrack = useCallback((track: TrackId) => {
    setSelectedTrack(track);
    const engine = engineRef.current;
    if (engine) {
      engine.setData(engineDataRef.current);
      void engine.preview(track).catch(() => undefined);
    }
  }, []);

  const handleAudition = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setData(engineDataRef.current);
    void engine.preview(selectedTrack).catch(() => undefined);
  }, [selectedTrack]);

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
      if (result.kind === "song") {
        const nextSong = songFromScan(result.song);
        setSong(nextSong);
        setMode("song");
        setSelectedSection(nextSong.sections[0]?.letter ?? "A");
        setCurrentSection(0);
        updatePage((previous) => ({
          ...previous,
          kit: nextSong.kit,
          drive: KITS[nextSong.kit].drive,
          space: KITS[nextSong.kit].space,
        }));
        setScanner((previous) => ({ ...previous, open: false }));
        showToast(
          `Песня «${nextSong.title}»: ${nextSong.sections.length} паттерна, ${nextSong.arrangement.length} тактов`,
        );
        return;
      }
      updatePage((previous) => applyScanToPage(previous, result.config, result.pattern));
      setMode("live");
      setScanner((previous) => ({ ...previous, open: false }));
      showToast("Страница распознана — паттерн и конфиг уже в плеере");
    },
    [showToast, updatePage],
  );

  const handleModeChange = useCallback(
    (next: StudioMode) => {
      if (next === mode) return;
      setMode(next);
      if (next === "song") {
        const firstLetter =
          song.arrangement[0] ?? song.sections[0]?.letter ?? "A";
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

  const selectedSettings = settingsForTrack(page.trackSettings, selectedTrack);
  const kit = KITS[displayPage.kit];

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="paper synth — наверх">
          <Logo size={28} className="brand-logo" />
          <span className="brand-name">paper synth</span>
          <span className="brand-beta">β</span>
        </a>

        <div className="topbar-meta" aria-hidden="true">
          <span>PAPER DRUM MACHINE</span>
          <i />
          <span>8 ГОЛОСОВ</span>
          <i />
          <span>100% В БРАУЗЕРЕ</span>
        </div>

        <nav className="topbar-nav" aria-label="Основная навигация">
          <button type="button" className="top-link" onClick={openInfo}>
            <CircleHelp size={15} />
            <span>Как это работает</span>
          </button>
          <a className="top-link" href="/template" target="_blank" rel="noreferrer">
            <Printer size={15} />
            <span>Шаблон</span>
          </a>
          <button
            type="button"
            className="scan-cta"
            onClick={() => openScanner("camera")}
          >
            <Camera size={16} />
            Сканировать
          </button>
        </nav>
      </header>

      <main className="shell" id="top">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow hero-eyebrow">
              <span className="eyebrow-line" aria-hidden="true" />
              PAPER DRUM MACHINE
              <span className="eyebrow-sep">·</span>
              V0.1
            </p>
            <h1 id="hero-title">
              paper{" "}
              <span>
                <mark>synth.</mark>
              </span>
            </h1>
          </div>

          <div className="hero-side">
            <p>
              Рисуйте шаги в клеточках, подписывайте темп, свинг и патч. Камера прочитает
              страницу и соберёт бит — прямо в браузере.
            </p>
            <div className="hero-actions">
              <button
                type="button"
                className="hero-primary"
                onClick={() => openScanner("camera")}
              >
                <Camera size={17} />
                Сканировать страницу
                <ArrowUpRight size={17} />
              </button>
              <button
                type="button"
                className="hero-secondary"
                onClick={() => openScanner("demo")}
              >
                Демо на фото
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </section>

        <section className="studio" aria-label="Драм-машина">
          <div className="studio-main">
            <div className="mode-bar">
              <div className="mode-switch" role="tablist" aria-label="Режим плеера">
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
              <span className="mode-hint">
                {mode === "live"
                  ? "LIVE — один лист, один паттерн на репите"
                  : "SONG — несколько паттернов A · B · C и порядок воспроизведения"}
              </span>
            </div>

            <Transport
              isPlaying={isPlaying}
              onTogglePlay={() => void togglePlay()}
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

            {mode === "song" ? (
              <SongPanel
                song={song}
                selectedLetter={selectedSection}
                playingLetter={playingLetter}
                activeTokenIndex={isPlaying ? currentSection : -1}
                onSelectSection={handleSelectSection}
                onArrangementChange={handleArrangementChange}
              />
            ) : null}

            <Sequencer
              page={displayPage}
              currentStep={currentStep}
              isPlaying={isPlaying}
              selectedTrack={selectedTrack}
              mutes={mutes}
              onToggleStep={handleToggleStep}
              onSelectTrack={handleSelectTrack}
              onToggleMute={handleToggleMute}
              onTitleChange={handleTitleChange}
            />

            <section className="flow-card card" aria-label="Как это работает">
              <div className="flow-head">
                <span className="eyebrow">ТРИ ШАГА</span>
                <span className="flow-hand" aria-hidden="true">
                  бумага → сканер → бит
                </span>
              </div>
              <ol className="flow-list">
                <li>
                  <b>01</b>
                  <div>
                    <strong>Нарисуйте бит</strong>
                    <span>
                      Закрасьте клетки в сетке 8 × 16. Над сеткой подпишите BPM, SWING, STEPS
                      и PATCH.
                    </span>
                  </div>
                </li>
                <li>
                  <b>02</b>
                  <div>
                    <strong>Снимите страницу</strong>
                    <span>
                      Камера или фото: углы сетки, клетки и конфиг можно поправить перед
                      запуском.
                    </span>
                  </div>
                </li>
                <li>
                  <b>03</b>
                  <div>
                    <strong>Запустите звук</strong>
                    <span>
                      Space или PLAY. Клик по клетке включает шаг, панель «Звук» меняет
                      характер голоса.
                    </span>
                  </div>
                </li>
              </ol>
            </section>
          </div>

          <aside className="rail" aria-label="Звук и сканер">
            <SoundPanel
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
                <span className="eyebrow eyebrow-light">СКАНЕР СТРАНИЦЫ</span>
                <h2 id="scan-card-title">
                  С бумаги —<br />в бит.
                </h2>
                <p>
                  Наведите камеру на страницу или загрузите фото. Сетку, клетки и конфиг
                  можно поправить перед запуском.
                </p>
                <button
                  type="button"
                  className="scan-card-btn"
                  onClick={() => openScanner("camera")}
                >
                  <Camera size={16} />
                  Открыть сканер
                  <ArrowRight size={16} />
                </button>
                <button
                  type="button"
                  className="scan-card-demo"
                  onClick={() => openScanner("demo")}
                >
                  Попробовать на демо-странице
                  <ArrowUpRight size={14} />
                </button>
              </div>
            </section>
          </aside>
        </section>

        <footer className="site-foot">
          <div className="foot-brand">
            <Logo size={18} />
            <span>paper synth</span>
          </div>
          <p>Бумага звучит громче. Страница хранится локально в вашем браузере.</p>
          <div className="foot-links">
            <a href="/template" target="_blank" rel="noreferrer">
              Шаблон для печати
              <ArrowUpRight size={12} />
            </a>
            <button type="button" onClick={openInfo}>
              Как это работает
            </button>
          </div>
        </footer>
      </main>

      {scanner.open ? (
        <ScannerModal
          autoStart={scanner.mode}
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
