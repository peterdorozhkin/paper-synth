"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  RefreshCw,
  ScanLine,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import {
  detectGridQuad,
  detectGrids,
  extractPatternFromGrid,
  loadImageElement,
  loadOpenCV,
  prepareCanvas,
  warpHeaderStrip,
  type CvModule,
} from "@/lib/cv";
import { defaultQuad, type Point, type Quad } from "@/lib/geometry";
import {
  countParsedFields,
  countSongFields,
  isOcrResultUseful,
  recognizeConfigFromStrip,
  recognizeSongFromPage,
  type OcrResult,
  type SongOcrResult,
} from "@/lib/ocr";
import { countActive, parseArrangement, patternFromMatrix } from "@/lib/patterns";
import {
  BPM_MAX,
  BPM_MIN,
  KIT_LIST,
  ROWS,
  SWING_MAX,
  SWING_MIN,
  clamp,
  letterForIndex,
  type Pattern,
  type ScanConfig,
  type ScanSong,
  type SongSection,
} from "@/lib/types";
import { Logo } from "../Logo";
import { PatternPreview } from "../PatternPreview";
import { ScanOverlay } from "./ScanOverlay";

export type ScanApplyResult =
  | { kind: "live"; config: ScanConfig; pattern: Pattern }
  | { kind: "song"; song: ScanSong };

interface ScannerModalProps {
  autoStart: "camera" | "demo" | "song-demo";
  initialConfig: ScanConfig;
  onApply: (result: ScanApplyResult) => void;
  onClose: () => void;
}

interface ScanSource {
  canvas: HTMLCanvasElement;
  url: string;
  width: number;
  height: number;
}

type Phase = "capture" | "review";
type CameraState = "idle" | "requesting" | "ready" | "error";
type DetectState = "idle" | "pending" | "found" | "not-found";
type OcrState = "idle" | "running" | "done" | "error";
type ConfigKey = keyof ScanConfig;

function ScanNumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (Number.isFinite(parsed)) {
      onChange(clamp(parsed, min, max));
    } else {
      setDraft(String(value));
    }
  };

  return (
    <label className="scan-field">
      <span>{label}</span>
      <input
        value={draft}
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={3}
        onChange={(event) => setDraft(event.target.value.replace(/\D/g, "").slice(0, 3))}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit();
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

export function ScannerModal({
  autoStart,
  initialConfig,
  onApply,
  onClose,
}: ScannerModalProps) {
  const [phase, setPhase] = useState<Phase>("capture");
  const [config, setConfig] = useState<ScanConfig>(initialConfig);

  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraToken, setCameraToken] = useState(autoStart === "camera" ? 1 : 0);

  const [busySource, setBusySource] = useState<"demo" | "upload" | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const [cvReady, setCvReady] = useState(false);
  const [cvError, setCvError] = useState<string | null>(null);

  const [source, setSource] = useState<ScanSource | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [quads, setQuads] = useState<Quad[]>([]);
  const [activeQuadIndex, setActiveQuadIndex] = useState(0);
  const [detection, setDetection] = useState<DetectState>("idle");

  const [pattern, setPattern] = useState<boolean[][] | null>(null);
  const [patterns, setPatterns] = useState<Array<boolean[][] | null>>([]);
  const [extracting, setExtracting] = useState(false);
  const [patternError, setPatternError] = useState<string | null>(null);

  const [ocrState, setOcrState] = useState<OcrState>("idle");
  const [ocrInfo, setOcrInfo] = useState<OcrResult | null>(null);
  const [songOcrInfo, setSongOcrInfo] = useState<SongOcrResult | null>(null);
  const [songTitle, setSongTitle] = useState("");
  const [arrangementDraft, setArrangementDraft] = useState("");
  const [ocrError, setOcrError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const reviewFrameRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cvRef = useRef<CvModule | null>(null);
  const sourceRef = useRef<ScanSource | null>(null);
  const quadsRef = useRef<Quad[]>([]);
  const activeQuadIndexRef = useRef(0);
  const configRef = useRef(config);
  const phaseRef = useRef(phase);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const touchedRef = useRef<Set<ConfigKey>>(new Set());

  const cameraRunRef = useRef(0);
  const detectIdRef = useRef(0);
  const extractIdRef = useRef(0);
  const ocrIdRef = useRef(0);
  const detectAutoRef = useRef(false);
  const ocrAutoRef = useRef(false);

  configRef.current = config;
  phaseRef.current = phase;
  sourceRef.current = source;
  quadsRef.current = quads;
  activeQuadIndexRef.current = activeQuadIndex;

  // --------------------------------------------------------------- camera ---

  const stopStream = useCallback(() => {
    cameraRunRef.current += 1;
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
    }
    const video = videoRef.current;
    if (video && video.srcObject) {
      video.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    stopStream();
    const runId = cameraRunRef.current;
    setCameraError(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraState("error");
      setCameraError(
        "Браузер не даёт доступ к камере на этом адресе. Загрузите фото или откройте демо-страницу.",
      );
      return;
    }

    setCameraState("requesting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });

      if (runId !== cameraRunRef.current || phaseRef.current !== "capture") {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopStream();
        return;
      }
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Autoplay can reject briefly; the stream still renders in most cases.
      }
      if (runId === cameraRunRef.current && mountedRef.current) {
        setCameraState("ready");
      }
    } catch (error) {
      if (runId !== cameraRunRef.current) return;
      const name = error instanceof DOMException ? error.name : "";
      let message =
        "Не удалось включить камеру. Загрузите фото или откройте демо-страницу.";
      if (name === "NotAllowedError" || name === "SecurityError") {
        message =
          "Доступ к камере запрещён. Разрешите его в настройках браузера или загрузите фото.";
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        message = "Камера не найдена. Подключите её или загрузите фото.";
      } else if (name === "NotReadableError" || name === "TrackStartError") {
        message = "Камера занята другим приложением. Закройте его или загрузите фото.";
      }
      setCameraError(message);
      setCameraState("error");
    }
  }, [stopStream]);

  // --------------------------------------------------------------- source ---

  const acceptCanvas = useCallback((canvas: HTMLCanvasElement) => {
    const url = canvas.toDataURL("image/jpeg", 0.94);
    const nextSource: ScanSource = {
      canvas,
      url,
      width: canvas.width,
      height: canvas.height,
    };
    sourceRef.current = nextSource;
    touchedRef.current = new Set();
    detectAutoRef.current = false;
    ocrAutoRef.current = false;
    detectIdRef.current += 1;
    extractIdRef.current += 1;
    ocrIdRef.current += 1;
    setSource(nextSource);
    setQuad(null);
    setQuads([]);
    setActiveQuadIndex(0);
    setPattern(null);
    setPatterns([]);
    setExtracting(false);
    setPatternError(null);
    setDetection("pending");
    setOcrState("idle");
    setOcrInfo(null);
    setSongOcrInfo(null);
    setSongTitle("");
    setArrangementDraft("");
    setOcrError(null);
    setFileError(null);
    setCameraState("idle");
    setPhase("review");
  }, []);

  const loadDemo = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusySource("demo");
    setFileError(null);
    try {
      const img = await loadImageElement("/demo-page.png");
      const canvas = prepareCanvas(img, img.naturalWidth, img.naturalHeight, 1600);
      if (!mountedRef.current) return;
      stopStream();
      acceptCanvas(canvas);
    } catch {
      if (mountedRef.current) {
        setFileError("Не удалось открыть демо-страницу. Попробуйте загрузить фото.");
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusySource(null);
    }
  }, [acceptCanvas, stopStream]);

  const loadDemoSong = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusySource("demo");
    setFileError(null);
    try {
      const img = await loadImageElement("/demo-song.png");
      const canvas = prepareCanvas(img, img.naturalWidth, img.naturalHeight, 1600);
      if (!mountedRef.current) return;
      stopStream();
      acceptCanvas(canvas);
    } catch {
      if (mountedRef.current) {
        setFileError("Не удалось открыть демо-песню. Попробуйте загрузить фото.");
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusySource(null);
    }
  }, [acceptCanvas, stopStream]);

  const handleFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        setFileError("Это не изображение. Подойдёт JPG, PNG или HEIC.");
        return;
      }
      if (busyRef.current) return;
      busyRef.current = true;
      setBusySource("upload");
      setFileError(null);
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(objectUrl);
        const canvas = prepareCanvas(img, img.naturalWidth, img.naturalHeight, 1600);
        if (!mountedRef.current) return;
        stopStream();
        acceptCanvas(canvas);
      } catch {
        if (mountedRef.current) {
          setFileError("Не удалось открыть файл. Попробуйте JPG или PNG.");
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
        busyRef.current = false;
        if (mountedRef.current) setBusySource(null);
      }
    },
    [acceptCanvas, stopStream],
  );

  const captureFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || cameraState !== "ready" || video.videoWidth === 0) return;
    const canvas = prepareCanvas(video, video.videoWidth, video.videoHeight, 1600);
    stopStream();
    acceptCanvas(canvas);
  }, [acceptCanvas, cameraState, stopStream]);

  const retake = useCallback(() => {
    stopStream();
    ocrIdRef.current += 1;
    extractIdRef.current += 1;
    detectIdRef.current += 1;
    sourceRef.current = null;
    setSource(null);
    setQuad(null);
    setQuads([]);
    setActiveQuadIndex(0);
    setPattern(null);
    setPatterns([]);
    setExtracting(false);
    setDetection("idle");
    setOcrState("idle");
    setOcrInfo(null);
    setSongOcrInfo(null);
    setSongTitle("");
    setArrangementDraft("");
    setOcrError(null);
    setFileError(null);
    setPatternError(null);
    setCameraState("idle");
    setPhase("capture");
    setCameraToken((token) => token + 1);
  }, [stopStream]);

  // ------------------------------------------------------------------ ocr ---

  const runOcr = useCallback(async (targetQuad: Quad, overwrite = false) => {
    const cv = cvRef.current;
    const src = sourceRef.current;
    if (!cv || !src || !mountedRef.current) return;

    if (overwrite) touchedRef.current = new Set();
    const requestId = (ocrIdRef.current += 1);
    setOcrState("running");
    setOcrError(null);
    setOcrInfo(null);
    setSongOcrInfo(null);

    try {
      if (quadsRef.current.length > 1) {
        const result = await recognizeSongFromPage(src.canvas);
        if (!mountedRef.current || requestId !== ocrIdRef.current) return;
        setSongOcrInfo(result);
        setOcrState("done");
        const touched = touchedRef.current;
        setConfig((prev) => ({
          bpm: touched.has("bpm") ? prev.bpm : (result.fields.bpm ?? prev.bpm),
          swing: touched.has("swing") ? prev.swing : (result.fields.swing ?? prev.swing),
          steps: touched.has("steps") ? prev.steps : (result.fields.steps ?? prev.steps),
          kit: touched.has("kit") ? prev.kit : (result.fields.kit ?? prev.kit),
        }));
        if (result.title) setSongTitle(result.title);
        const available = quadsRef.current.map((_, index) => letterForIndex(index));
        const letters = result.arrangement.filter((letter) => available.includes(letter));
        if (letters.length > 0) setArrangementDraft(letters.join(" "));
        return;
      }

      const strip = warpHeaderStrip(cv, src.canvas, targetQuad);
      if (!strip) throw new Error("header outside image");
      const result = await recognizeConfigFromStrip(strip);
      if (!mountedRef.current || requestId !== ocrIdRef.current) return;
      setOcrInfo(result);
      setOcrState("done");
      const touched = touchedRef.current;
      setConfig((prev) => ({
        bpm: touched.has("bpm") ? prev.bpm : (result.fields.bpm ?? prev.bpm),
        swing: touched.has("swing") ? prev.swing : (result.fields.swing ?? prev.swing),
        steps: touched.has("steps") ? prev.steps : (result.fields.steps ?? prev.steps),
        kit: touched.has("kit") ? prev.kit : (result.fields.kit ?? prev.kit),
      }));
    } catch {
      if (!mountedRef.current || requestId !== ocrIdRef.current) return;
      setOcrError("Не удалось прочитать конфиг — заполните поля вручную.");
      setOcrState("error");
    }
  }, []);

  // --------------------------------------------------------------- effects ---

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    loadOpenCV()
      .then((cv) => {
        if (cancelled) return;
        cvRef.current = cv;
        setCvReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setCvError("Не удалось загрузить модуль распознавания. Обновите страницу.");
      });

    if (autoStart === "demo") {
      void loadDemo();
    } else if (autoStart === "song-demo") {
      void loadDemoSong();
    }

    return () => {
      cancelled = true;
      mountedRef.current = false;
      stopStream();
    };
  }, [autoStart, loadDemo, loadDemoSong, stopStream]);

  useEffect(() => {
    if (phase !== "capture" || cameraToken === 0) return;
    void startCamera();
  }, [phase, cameraToken, startCamera]);

  // Auto-detect the grid once per captured source.
  useEffect(() => {
    if (phase !== "review" || !cvReady || !source || detectAutoRef.current) return;
    const cv = cvRef.current;
    if (!cv) return;

    detectAutoRef.current = true;
    setDetection("pending");
    const requestId = (detectIdRef.current += 1);
    const currentSource = source;

    const timer = window.setTimeout(() => {
      if (!mountedRef.current || requestId !== detectIdRef.current) return;
      let found: Quad[] = [];
      try {
        const detections = detectGrids(cv, currentSource.canvas, configRef.current.steps);
        found = detections.map((detection) => detection.quad);
        if (found.length === 0) {
          const single = detectGridQuad(cv, currentSource.canvas, configRef.current.steps);
          if (single) found = [single];
        }
      } catch {
        found = [];
      }
      if (!mountedRef.current || requestId !== detectIdRef.current) return;
      if (found.length > 0) {
        setQuads(found);
        setActiveQuadIndex(0);
        setQuad(found[0]);
        setPatterns(found.map(() => null));
        if (found.length > 1) {
          setArrangementDraft(found.map((_, index) => letterForIndex(index)).join(" "));
        }
        setDetection("found");
      } else {
        const fallback = defaultQuad(currentSource.width, currentSource.height, 0.07);
        setQuads([fallback]);
        setActiveQuadIndex(0);
        setQuad(fallback);
        setPatterns([null]);
        setDetection("not-found");
      }
    }, 40);

    return () => window.clearTimeout(timer);
  }, [phase, cvReady, source]);

  // Run OCR once for the initially detected quadrilateral.
  useEffect(() => {
    if (phase !== "review" || !cvReady || !source || !quad || ocrAutoRef.current) return;
    ocrAutoRef.current = true;
    void runOcr(quad, false);
  }, [phase, cvReady, source, quad, runOcr]);

  // Extract every detected grid whenever corners or step count change.
  useEffect(() => {
    if (phase !== "review" || !cvReady || !source || quads.length === 0) return;
    const cv = cvRef.current;
    if (!cv) return;

    const requestId = (extractIdRef.current += 1);
    const currentSource = source;
    const currentQuads = quads;
    const activeIndex = Math.min(activeQuadIndex, currentQuads.length - 1);
    const cols = config.steps;
    setExtracting(true);

    const timer = window.setTimeout(() => {
      if (!mountedRef.current || requestId !== extractIdRef.current) return;
      try {
        const nextPatterns = currentQuads.map((currentQuad) => {
          try {
            const result = extractPatternFromGrid(
              cv,
              currentSource.canvas,
              currentQuad,
              ROWS,
              cols,
            );
            return result ? result.pattern : null;
          } catch {
            return null;
          }
        });
        if (!mountedRef.current || requestId !== extractIdRef.current) return;
        setPatterns(nextPatterns);
        const activePattern = nextPatterns[activeIndex] ?? null;
        setPattern(activePattern);
        if (activePattern) {
          setPatternError(null);
        } else {
          setPatternError("Не удалось выровнять сетку. Поправьте углы.");
        }
      } catch {
        if (mountedRef.current && requestId === extractIdRef.current) {
          setPattern(null);
          setPatternError("Не удалось разобрать сетку. Попробуйте другое фото.");
        }
      } finally {
        if (mountedRef.current && requestId === extractIdRef.current) {
          setExtracting(false);
        }
      }
    }, 55);

    return () => window.clearTimeout(timer);
  }, [phase, cvReady, source, quads, activeQuadIndex, config.steps]);

  // Esc to close + body scroll lock.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  // -------------------------------------------------------------- handlers ---

  const handleCornerMove = useCallback((index: number, point: Point) => {
    const activeIndex = activeQuadIndexRef.current;
    const currentQuad = quadsRef.current[activeIndex];
    if (!currentQuad) return;
    const nextQuad = [...currentQuad] as Quad;
    nextQuad[index] = point;
    const nextQuads = quadsRef.current.map((item, itemIndex) =>
      itemIndex === activeIndex ? nextQuad : item,
    );
    quadsRef.current = nextQuads;
    setQuad(nextQuad);
    setQuads(nextQuads);
  }, []);

  const handleSelectQuad = useCallback((index: number) => {
    const nextQuad = quadsRef.current[index];
    if (!nextQuad) return;
    activeQuadIndexRef.current = index;
    setActiveQuadIndex(index);
    setQuad(nextQuad);
  }, []);

  const markTouched = (keys: ConfigKey[]) => {
    keys.forEach((key) => touchedRef.current.add(key));
  };

  const updateConfig = (patch: Partial<ScanConfig>, keys: ConfigKey[]) => {
    markTouched(keys);
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const isSongScan = quads.length > 1;
  const sectionLetters = quads.map((_, index) => letterForIndex(index));
  const rawDisplayPattern = isSongScan
    ? (patterns[activeQuadIndex] ?? pattern)
    : pattern;
  const patternForDisplay =
    rawDisplayPattern && rawDisplayPattern[0]?.length === config.steps
      ? rawDisplayPattern
      : null;
  const activeCount = patternForDisplay
    ? patternForDisplay.reduce((sum, row) => sum + row.filter(Boolean).length, 0)
    : 0;
  const stepChoices = Array.from(new Set<number>([16, 32, 48, 64, config.steps])).sort(
    (a, b) => a - b,
  );
  const songPatternsReady =
    isSongScan &&
    patterns.length === quads.length &&
    patterns.every((item) => item && item[0]?.length === config.steps);
  const canApply = isSongScan ? songPatternsReady : Boolean(patternForDisplay);
  const arrangementLetters = parseArrangement(arrangementDraft, sectionLetters);
  const arrangementInvalid = Array.from(
    new Set(
      (arrangementDraft.toUpperCase().match(/[A-Z]/g) ?? []).filter(
        (letter) => !sectionLetters.includes(letter),
      ),
    ),
  );
  const otherQuads = isSongScan
    ? quads
        .map((item, index) => ({ quad: item, label: letterForIndex(index), index }))
        .filter((item) => item.index !== activeQuadIndex)
    : undefined;

  const handleApply = () => {
    if (isSongScan) {
      if (!songPatternsReady) return;
      const sections: SongSection[] = sectionLetters.map((letter, index) => ({
        letter,
        pattern: patternFromMatrix(patterns[index] as boolean[][], config.steps),
        steps: config.steps,
      }));
      const arrangement =
        arrangementLetters.length > 0 ? arrangementLetters : sectionLetters;
      onApply({
        kind: "song",
        song: {
          title: songTitle.trim() || "Без названия",
          config: { ...config },
          sections,
          arrangement,
        },
      });
      return;
    }
    if (!patternForDisplay) return;
    onApply({
      kind: "live",
      config: { ...config },
      pattern: patternFromMatrix(patternForDisplay, config.steps),
    });
  };

  const ocrFieldsFound = ocrInfo ? countParsedFields(ocrInfo.fields) : 0;
  const ocrUseful = ocrInfo ? isOcrResultUseful(ocrInfo) : false;
  const songFieldsFound = songOcrInfo ? countParsedFields(songOcrInfo.fields) : 0;
  const songMetaFound = songOcrInfo
    ? (songOcrInfo.title ? 1 : 0) + (songOcrInfo.arrangement.length > 0 ? 1 : 0)
    : 0;
  const songOcrUseful = songOcrInfo
    ? countSongFields(songOcrInfo) >= 2
    : false;

  return (
    <div className="scan-modal" role="dialog" aria-modal="true" aria-label="Сканер страницы">
      <header className="scan-head">
        <div className="scan-brand">
          <Logo size={22} />
          <span className="scan-brand-name">paper synth</span>
          <span className="scan-brand-sep">/</span>
          <span className="scan-brand-page">сканер страницы</span>
        </div>

        <ol className="scan-steps" aria-label="Этапы сканирования">
          <li className={phase === "capture" ? "is-current" : "is-done"}>
            <b>01</b> Съёмка
          </li>
          <ChevronRight size={13} aria-hidden="true" />
          <li className={phase === "review" ? "is-current" : ""}>
            <b>02</b> Разметка
          </li>
          <ChevronRight size={13} aria-hidden="true" />
          <li>
            <b>03</b> В плеер
          </li>
        </ol>

        <button
          type="button"
          className="scan-close"
          onClick={onClose}
          aria-label="Закрыть сканер"
          autoFocus
        >
          <span>Закрыть</span>
          <X size={18} />
        </button>
      </header>

      <div className="scan-body">
        <div className="scan-stage">
          {phase === "capture" ? (
            <>
              <div className="camera-wrap">
                <div className={`camera-frame camera-frame--${cameraState}`}>
                  <video
                    ref={videoRef}
                    className={`camera-video ${cameraState === "ready" ? "is-ready" : ""}`}
                    autoPlay
                    playsInline
                    muted
                  />

                  {cameraState === "ready" ? (
                    <div className="camera-guide" aria-hidden="true">
                      <span className="guide-corner guide-tl" />
                      <span className="guide-corner guide-tr" />
                      <span className="guide-corner guide-br" />
                      <span className="guide-corner guide-bl" />
                      <span className="guide-live">
                        <i /> КАМЕРА АКТИВНА
                      </span>
                      <span className="guide-caption">
                        Сетка целиком в кадре · ровный свет без бликов
                      </span>
                    </div>
                  ) : null}

                  {cameraState === "requesting" ? (
                    <div className="camera-message">
                      <LoaderCircle size={26} className="spin" />
                      <b>Включаю камеру…</b>
                      <span>Разрешите доступ в появившемся окне браузера</span>
                    </div>
                  ) : null}

                  {cameraState === "error" ? (
                    <div className="camera-message">
                      <CameraOff size={28} />
                      <b>Камера недоступна</b>
                      <span>{cameraError}</span>
                    </div>
                  ) : null}

                  {(busySource === "demo" || busySource === "upload") && cameraState !== "ready" ? (
                    <div className="camera-message camera-message--overlay">
                      <LoaderCircle size={26} className="spin" />
                      <b>
                        {busySource === "demo"
                          ? "Открываю демо-страницу…"
                          : "Загружаю фото…"}
                      </b>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="stage-controls">
                <button
                  type="button"
                  className="shutter-btn"
                  onClick={captureFrame}
                  disabled={cameraState !== "ready"}
                >
                  <Camera size={18} />
                  Снять страницу
                </button>
                <button
                  type="button"
                  className="stage-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busySource !== null}
                >
                  <Upload size={16} />
                  Загрузить фото
                </button>
                <button
                  type="button"
                  className="stage-btn"
                  onClick={() => void loadDemo()}
                  disabled={busySource !== null}
                >
                  <Sparkles size={16} />
                  Демо-страница
                </button>
                <button
                  type="button"
                  className="stage-btn"
                  onClick={() => void loadDemoSong()}
                  disabled={busySource !== null}
                >
                  <Sparkles size={16} />
                  Демо-песня
                </button>
              </div>
            </>
          ) : source && quad ? (
            <>
              <div className="review-topline">
                <span className="review-file">
                  <ImageIcon size={14} />
                  {source.width} × {source.height}
                </span>
                <span className={`detect-chip detect-chip--${detection}`} aria-live="polite">
                  {detection === "found" ? (
                    isSongScan ? (
                      <>
                        <Check size={13} /> Найдено сеток: {quads.length} — A · B
                        {quads.length > 2 ? ` · ${sectionLetters[quads.length - 1]}` : ""}
                      </>
                    ) : (
                      <>
                        <Check size={13} /> Сетка найдена автоматически
                      </>
                    )
                  ) : detection === "not-found" ? (
                    <>
                      <AlertCircle size={13} /> Сетка не найдена — поправьте углы
                    </>
                  ) : (
                    <>
                      <LoaderCircle size={13} className="spin" /> Ищу сетку…
                    </>
                  )}
                </span>
              </div>

              <div className="review-area">
                <ScanOverlay
                  imageUrl={source.url}
                  width={source.width}
                  height={source.height}
                  quad={quad}
                  rows={ROWS}
                  cols={config.steps}
                  pattern={patternForDisplay}
                  frameRef={reviewFrameRef}
                  onCornerMove={handleCornerMove}
                  otherQuads={otherQuads}
                  onSelectQuad={handleSelectQuad}
                />
              </div>

              <div className="stage-controls">
                <button type="button" className="stage-btn stage-btn--primary" onClick={retake}>
                  <RefreshCw size={15} />
                  Снять заново
                </button>
                <button
                  type="button"
                  className="stage-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busySource !== null}
                >
                  <Upload size={15} />
                  Другое фото
                </button>
                <button
                  type="button"
                  className="stage-btn"
                  onClick={() => void loadDemo()}
                  disabled={busySource !== null}
                >
                  <Sparkles size={15} />
                  Демо
                </button>
                {extracting ? (
                  <span className="stage-working" aria-live="polite">
                    <LoaderCircle size={14} className="spin" />
                    Раскладываю по клеткам…
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <div className="camera-message">
              <LoaderCircle size={26} className="spin" />
              <b>Готовлю страницу…</b>
            </div>
          )}
        </div>

        <aside className="scan-panel">
          {phase === "capture" ? (
            <>
              <div className="panel-kicker">ШАГ 01 — СЪЁМКА</div>
              <h2 className="panel-title">Положите страницу в кадр.</h2>
              <p className="panel-lead">
                Снимите лист целиком: сверху — рукописный конфиг, ниже — сетка из 8 строк.
                Камера не обязательна: можно загрузить готовое фото.
              </p>

              <ol className="scan-tips">
                <li>
                  <b>01</b>
                  <div>
                    <strong>Сетка целиком</strong>
                    <span>Все 8 строк и все шаги должны попасть в кадр.</span>
                  </div>
                </li>
                <li>
                  <b>02</b>
                  <div>
                    <strong>Ровный свет</strong>
                    <span>Без бликов, резких теней и заваленного горизонта.</span>
                  </div>
                </li>
                <li>
                  <b>03</b>
                  <div>
                    <strong>Конфиг сверху</strong>
                    <span>BPM, SWING, STEPS и PATCH — крупно, в одну строку.</span>
                  </div>
                </li>
              </ol>

              <div className="scan-spec">
                <div>
                  <span>Формат</span>
                  <b>8 голосов × 16–64 шага</b>
                </div>
                <div>
                  <span>Звук</span>
                  <b>A DUST · B GLASS · C RAIN</b>
                </div>
              </div>

              <a className="scan-template-link" href="/template" target="_blank" rel="noreferrer">
                <FileText size={15} />
                Шаблон страницы для печати
                <ArrowUpRight size={14} />
              </a>

              {fileError ? (
                <p className="panel-error" role="alert">
                  <AlertCircle size={14} />
                  {fileError}
                </p>
              ) : null}

              <p className="panel-note">
                Всё происходит в браузере: фото не уходит на сервер, а звук синтезируется
                прямо на устройстве.
              </p>
            </>
          ) : (
            <>
              <div className="panel-kicker">ШАГ 02 — РАЗМЕТКА</div>
              <h2 className="panel-title">
                {isSongScan ? "Проверьте паттерны и песню." : "Проверьте сетку и конфиг."}
              </h2>
              <p className="panel-lead">
                {isSongScan
                  ? "На листе найдено несколько сеток: сверху вниз они становятся паттернами A, B, C. Нажмите на паттерн, чтобы поправить его углы."
                  : "Если углы съехали, потяните за зелёные точки. Поля конфига можно поправить вручную — плеер возьмёт значения отсюда."}
              </p>

              <div className="panel-block">
                <div className="panel-block-head">
                  <span className="panel-label">КОНФИГ С ЛИСТА</span>
                  <button
                    type="button"
                    className="panel-mini-btn"
                    onClick={() => void runOcr(quad as Quad, true)}
                    disabled={ocrState === "running" || !cvReady}
                  >
                    {ocrState === "running" ? (
                      <LoaderCircle size={12} className="spin" />
                    ) : (
                      <ScanLine size={12} />
                    )}
                    Распознать снова
                  </button>
                </div>

                <div className={`ocr-status ocr-status--${ocrState}`} aria-live="polite">
                  {ocrState === "running" ? (
                    <>
                      <LoaderCircle size={15} className="spin" />
                      <span>Читаю рукописный конфиг…</span>
                    </>
                  ) : ocrState === "done" && (isSongScan ? songOcrUseful : ocrUseful) ? (
                    <>
                      <Sparkles size={15} />
                      <span>
                        {isSongScan
                          ? `Распознано: конфиг ${songFieldsFound} из 4 · название и структура ${songMetaFound} из 2`
                          : `Распознано полей: ${ocrFieldsFound} из 4 — проверьте значения`}
                      </span>
                    </>
                  ) : ocrState === "done" ? (
                    <>
                      <AlertCircle size={15} />
                      <span>Конфиг не распознан — заполните поля вручную</span>
                    </>
                  ) : ocrState === "error" ? (
                    <>
                      <AlertCircle size={15} />
                      <span>{ocrError}</span>
                    </>
                  ) : (
                    <>
                      <LoaderCircle size={15} />
                      <span>Подождите, идёт разметка…</span>
                    </>
                  )}
                </div>

                <div className="scan-config-grid">
                  <ScanNumberField
                    label="BPM"
                    value={config.bpm}
                    min={BPM_MIN}
                    max={BPM_MAX}
                    onChange={(value) => updateConfig({ bpm: value }, ["bpm"])}
                  />
                  <ScanNumberField
                    label="SWING %"
                    value={config.swing}
                    min={SWING_MIN}
                    max={SWING_MAX}
                    onChange={(value) => updateConfig({ swing: value }, ["swing"])}
                  />
                  <label className="scan-field">
                    <span>STEPS</span>
                    <div className="scan-select">
                      <select
                        value={config.steps}
                        onChange={(event) =>
                          updateConfig({ steps: Number(event.target.value) }, ["steps"])
                        }
                      >
                        {stepChoices.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={14} aria-hidden="true" />
                    </div>
                  </label>
                  <label className="scan-field">
                    <span>PATCH</span>
                    <div className="scan-select">
                      <select
                        value={config.kit}
                        onChange={(event) =>
                          updateConfig(
                            { kit: event.target.value as ScanConfig["kit"] },
                            ["kit"],
                          )
                        }
                      >
                        {KIT_LIST.map((kit) => (
                          <option key={kit.id} value={kit.id}>
                            {kit.letter} · {kit.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={14} aria-hidden="true" />
                    </div>
                  </label>
                </div>
                {cvError ? (
                  <p className="panel-error" role="alert">
                    <AlertCircle size={14} />
                    {cvError}
                  </p>
                ) : null}
              </div>

              {isSongScan ? (
                <>
                  <div className="panel-block">
                    <div className="panel-block-head">
                      <span className="panel-label">ПАТТЕРНЫ НА ЛИСТЕ</span>
                      <span className="panel-count">
                        {quads.length} сетки · {config.steps} шагов
                      </span>
                    </div>
                    <div className="scan-song-patterns" role="group" aria-label="Паттерны песни">
                      {quads.map((_, index) => {
                        const letter = sectionLetters[index];
                        const itemPattern = patterns[index] ?? null;
                        const active = index === activeQuadIndex;
                        const itemPatternMatrix =
                          itemPattern && itemPattern[0]?.length === config.steps
                            ? patternFromMatrix(itemPattern, config.steps)
                            : null;
                        const hits = itemPatternMatrix
                          ? countActive(itemPatternMatrix, config.steps)
                          : 0;
                        return (
                          <button
                            key={letter}
                            type="button"
                            className={`scan-song-pattern ${active ? "is-active" : ""}`}
                            onClick={() => handleSelectQuad(index)}
                            aria-pressed={active}
                            aria-label={`Паттерн ${letter}: ${hits} ударов`}
                          >
                            <span className="scan-song-letter">{letter}</span>
                            <span className="scan-song-preview">
                              {itemPatternMatrix ? (
                                <PatternPreview
                                  pattern={itemPatternMatrix}
                                  steps={config.steps}
                                  variant="dark"
                                  showLabels={false}
                                />
                              ) : (
                                <span className="scan-song-loading">
                                  <LoaderCircle size={14} className="spin" />
                                </span>
                              )}
                            </span>
                            <span className="scan-song-count">{hits} уд.</span>
                          </button>
                        );
                      })}
                    </div>
                    {patternError ? (
                      <p className="panel-error" role="alert">
                        <AlertCircle size={14} />
                        {patternError}
                      </p>
                    ) : null}
                  </div>

                  <div className="panel-block">
                    <div className="panel-block-head">
                      <span className="panel-label">ПЕСНЯ</span>
                      <span className="panel-count">
                        {arrangementLetters.length > 0
                          ? `${arrangementLetters.length} тактов`
                          : "задайте порядок"}
                      </span>
                    </div>
                    <label className="scan-field scan-field--wide">
                      <span>НАЗВАНИЕ ПЕСНИ</span>
                      <input
                        value={songTitle}
                        maxLength={34}
                        onChange={(event) => setSongTitle(event.target.value)}
                        placeholder="SONG: TEST"
                        spellCheck={false}
                        autoComplete="off"
                      />
                    </label>
                    <label className="scan-field scan-field--wide">
                      <span>ПОРЯДОК ПАТТЕРНОВ</span>
                      <input
                        className={arrangementInvalid.length > 0 ? "is-invalid" : ""}
                        value={arrangementDraft}
                        onChange={(event) =>
                          setArrangementDraft(
                            event.target.value
                              .toUpperCase()
                              .replace(/[^A-Z\s]/g, "")
                              .slice(0, 80),
                          )
                        }
                        placeholder="A A A A B C A"
                        spellCheck={false}
                        autoComplete="off"
                      />
                    </label>
                    <span className="scan-field-hint">
                      {arrangementInvalid.length > 0
                        ? `На листе нет паттерна ${Array.from(new Set(arrangementInvalid)).join(", ")} — доступны ${sectionLetters.join(", ")}`
                        : `Доступные буквы: ${sectionLetters.join(", ")}. Пробелы не важны: подойдёт и AAAABCA.`}
                    </span>
                  </div>
                </>
              ) : (
                <div className="panel-block">
                  <div className="panel-block-head">
                    <span className="panel-label">ЧТО ПРОЧИТАНО</span>
                    <span className="panel-count">
                      {patternForDisplay
                        ? `${activeCount} ударов · ${config.steps} шагов`
                        : "разметка…"}
                    </span>
                  </div>
                  {patternForDisplay ? (
                    <PatternPreview
                      pattern={patternFromMatrix(patternForDisplay, config.steps)}
                      steps={config.steps}
                      variant="dark"
                    />
                  ) : (
                    <div className="preview-placeholder">
                      <LoaderCircle size={16} className="spin" />
                      <span>Собираю паттерн из клеток…</span>
                    </div>
                  )}
                  {patternError ? (
                    <p className="panel-error" role="alert">
                      <AlertCircle size={14} />
                      {patternError}
                    </p>
                  ) : null}
                </div>
              )}

              <div className="panel-actions">
                <button
                  type="button"
                  className="apply-btn"
                  onClick={handleApply}
                  disabled={!canApply || extracting}
                >
                  <span>
                    {extracting && !canApply
                      ? "Раскладываю по клеткам…"
                      : isSongScan
                        ? `Применить песню в плеер`
                        : "Применить в плеер"}
                  </span>
                  <ArrowRight size={18} />
                </button>
                <p>
                  {isSongScan
                    ? "Паттерны A, B, C, структура и конфиг заменят текущую песню. В плеере можно переключиться в SONG и поправить любую клетку."
                    : "Паттерн и конфиг заменят текущую страницу. Шаги и звук можно будет поправить в плеере."}
                </p>
              </div>
            </>
          )}
        </aside>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => void handleFile(event)}
      />
    </div>
  );
}
