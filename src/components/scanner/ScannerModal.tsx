"use client";

import { withBasePath } from "@/lib/site";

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
  drawnSteps,
  drawnRows,
  refineFrame,
  extractPatternFromGrid,
  loadImageElement,
  loadOpenCV,
  prepareCanvas,
  warpHeaderStrip,
  type CvModule,
} from "@/lib/cv";
import { defaultQuad, type Point, type Quad } from "@/lib/geometry";
import {
  createOcrBudget,
  recognizePageConfig,
  recognizeSongFromPage,
  type OcrResult,
  type SongOcrResult,
} from "@/lib/ocr";
import { countActive, parseArrangement, patternFromMatrix } from "@/lib/patterns";
import {
  BPM_MAX,
  BPM_MIN,
  KIT_LIST,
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
  autoStart: "camera" | "demo";
  songMode: boolean;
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

const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const MAX_PHOTO_PIXELS = 50_000_000;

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
  songMode,
  initialConfig,
  onApply,
  onClose,
}: ScannerModalProps) {
  const [phase, setPhase] = useState<Phase>("capture");
  const [config, setConfig] = useState<ScanConfig>(initialConfig);
  const defaults = useRef(initialConfig);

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
  const detectedStepsRef = useRef<number | null>(null);

  const cameraRunRef = useRef(0);
  const detectIdRef = useRef(0);
  const extractIdRef = useRef(0);
  const ocrIdRef = useRef(0);
  const ocrAbortRef = useRef<AbortController | null>(null);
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
        "Your browser blocks camera access on this address. Upload a photo or open the demo page.",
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
        "Couldn’t start the camera. Upload a photo or open the demo page.";
      if (name === "NotAllowedError" || name === "SecurityError") {
        message =
          "Camera access is blocked. Allow it in browser settings or upload a photo.";
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        message = "No camera found. Connect one or upload a photo.";
      } else if (name === "NotReadableError" || name === "TrackStartError") {
        message = "The camera is busy in another app. Close it or upload a photo.";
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
    detectedStepsRef.current = null;
    detectAutoRef.current = false;
    ocrAutoRef.current = false;
    detectIdRef.current += 1;
    extractIdRef.current += 1;
    ocrAbortRef.current?.abort();
    ocrIdRef.current += 1;
    setSource(nextSource);
    setConfig(defaults.current);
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
      const name = songMode ? "/demo-song" : "/demo-page";
      const img = process.env.NODE_ENV === "production"
        ? await loadImageElement(withBasePath(`${name}.webp`)).catch(() => loadImageElement(withBasePath(`${name}.png`)))
        : await loadImageElement(withBasePath(`${name}.png`));
      const canvas = prepareCanvas(img, img.naturalWidth, img.naturalHeight, 1600);
      if (!mountedRef.current) return;
      stopStream();
      acceptCanvas(canvas);
    } catch {
      if (mountedRef.current) {
        setFileError("Couldn’t open the demo page. Try uploading a photo.");
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusySource(null);
    }
  }, [acceptCanvas, stopStream, songMode]);

  const handleFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        setFileError("That isn’t an image. JPG, PNG or HEIC works best.");
        return;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        setFileError("That photo is too large. Choose an image under 25 MB.");
        return;
      }
      if (file.type === "image/svg+xml") {
        setFileError("Choose a photo (JPG, PNG, WebP or HEIC) instead of an SVG file.");
        return;
      }
      if (busyRef.current) return;
      busyRef.current = true;
      setBusySource("upload");
      setFileError(null);
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(objectUrl);
        if (img.naturalWidth * img.naturalHeight > MAX_PHOTO_PIXELS) {
          if (mountedRef.current) setFileError("That photo is too large. Choose an image up to 50 megapixels.");
          return;
        }
        const canvas = prepareCanvas(img, img.naturalWidth, img.naturalHeight, 1600);
        if (!mountedRef.current) return;
        stopStream();
        acceptCanvas(canvas);
      } catch {
        if (mountedRef.current) {
          setFileError("Couldn’t open the file. Try JPG or PNG.");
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
    ocrAbortRef.current?.abort();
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

    if (overwrite) {
      touchedRef.current = new Set();
      try {
        const widths = quadsRef.current.map(q => drawnSteps(cv, src.canvas, q))
          .filter((n): n is number => n !== null).sort((a, b) => a - b);
        if (widths.length) detectedStepsRef.current = widths[Math.floor(widths.length / 2)];
      } catch {
        // Keep the previous grid estimate if the corner adjustment is invalid.
      }
    }
    ocrAbortRef.current?.abort();
    const controller = new AbortController();
    ocrAbortRef.current = controller;
    const budget = createOcrBudget(controller.signal);
    const requestId = (ocrIdRef.current += 1);
    setOcrState("running");
    setOcrError(null);
    setOcrInfo(null);
    setSongOcrInfo(null);

    try {
      if (quadsRef.current.length > 1) {
        const result = await recognizeSongFromPage(src.canvas, quadsRef.current[0], false, quadsRef.current, budget);
        if (!mountedRef.current || requestId !== ocrIdRef.current) return;
        setSongOcrInfo(result);
        setOcrState("done");
        const touched = touchedRef.current;
        setConfig((prev) => ({
          bpm: touched.has("bpm") ? prev.bpm : (result.fields.bpm ?? prev.bpm),
          swing: touched.has("swing") ? prev.swing : (result.fields.swing ?? prev.swing),
          steps: touched.has("steps") ? prev.steps : (result.fields.steps ?? detectedStepsRef.current ?? prev.steps),
          kit: touched.has("kit") ? prev.kit : (result.fields.kit ?? prev.kit),
        }));
        if (result.title) setSongTitle(result.title);
        if (result.arrangement.length > 0) setArrangementDraft(result.arrangement.join(" "));
        return;
      }

      const strip = warpHeaderStrip(cv, src.canvas, targetQuad);
      const result = await recognizePageConfig(src.canvas, targetQuad, strip, budget);
      if (!mountedRef.current || requestId !== ocrIdRef.current) return;
      setOcrInfo(result);
      setOcrState("done");
      const touched = touchedRef.current;
      setConfig((prev) => ({
        bpm: touched.has("bpm") ? prev.bpm : (result.fields.bpm ?? prev.bpm),
        swing: touched.has("swing") ? prev.swing : (result.fields.swing ?? prev.swing),
        steps: touched.has("steps") ? prev.steps : (result.fields.steps ?? detectedStepsRef.current ?? prev.steps),
        kit: touched.has("kit") ? prev.kit : (result.fields.kit ?? prev.kit),
      }));
    } catch {
      if (!mountedRef.current || requestId !== ocrIdRef.current) return;
      setOcrError("Couldn’t read the config — fill in the fields by hand.");
      setOcrState("error");
    } finally {
      if (ocrAbortRef.current === controller) ocrAbortRef.current = null;
    }
  }, []);

  const skipOcr = useCallback(() => {
    ocrIdRef.current += 1;
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    setOcrError("Text reading skipped — use the detected grid and check BPM manually.");
    setOcrState("error");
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
        setCvError("Couldn’t load the recognition module. Refresh the page.");
      });

    if (autoStart === "demo") {
      void loadDemo();

    }

    return () => {
      cancelled = true;
      mountedRef.current = false;
      ocrAbortRef.current?.abort();
      stopStream();
    };
  }, [autoStart, loadDemo, stopStream]);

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
        found = detections.map(({quad, template}) => template ? quad : refineFrame(currentSource.canvas, quad));
        if (found.length === 0) {
          const single = detectGridQuad(cv, currentSource.canvas, configRef.current.steps);
          if (single) found = [single];
        }
        const widths = found.map(q => drawnSteps(cv, currentSource.canvas, q))
          .filter((n): n is number => n !== null).sort((a,b) => a-b);
        if (widths.length && !touchedRef.current.has("steps")) {
          const steps = widths[Math.floor(widths.length / 2)];
          detectedStepsRef.current = steps;
          setConfig(prev => ({ ...prev, steps }));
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
              drawnRows(currentQuad, cols),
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
          setPatternError("Couldn’t align the grid. Adjust the corners.");
        }
      } catch {
        if (mountedRef.current && requestId === extractIdRef.current) {
          setPattern(null);
          setPatternError("Couldn’t read the grid. Try another photo.");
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
  const stepChoices = Array.from({ length: 61 }, (_, i) => i + 4);
  const songPatternsReady =
    isSongScan &&
    patterns.length === quads.length &&
    patterns.every((item) => item && item[0]?.length === config.steps);
  const arrangementLetters = parseArrangement(arrangementDraft, sectionLetters);
  const arrangementInvalid = Array.from(
    new Set(
      (arrangementDraft.toUpperCase().match(/[0-9]/g) ?? []).filter(
        (letter) => !sectionLetters.includes(letter),
      ),
    ),
  );
  const canApply = isSongScan ? songPatternsReady && arrangementInvalid.length === 0 : Boolean(patternForDisplay);
  const otherQuads = isSongScan
    ? quads
        .map((item, index) => ({ quad: item, label: letterForIndex(index), index }))
        .filter((item) => item.index !== activeQuadIndex)
    : undefined;

  const handleApply = () => {
    if (isSongScan) {
      if (!songPatternsReady || arrangementInvalid.length > 0) return;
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
          title: songTitle.trim() || "Untitled",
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

  const reading = ocrState === "running" || ocrState === "idle";
  const fields = (songOcrInfo ?? ocrInfo)?.fields;
  const recognized = [
    fields?.bpm && `${fields.bpm} BPM`,
    fields?.swing && `Swing ${fields.swing}%`,
    fields?.steps && `${fields.steps} steps`,
    fields?.kit?.toUpperCase(),
    songOcrInfo?.title && "Title",
    songOcrInfo?.arrangement.length && "Song order",
  ].filter(Boolean);

  return (
    <div className="scan-modal" role="dialog" aria-modal="true" aria-label="Page scanner">
      <header className="scan-head">
        <div className="scan-brand">
          <Logo className="scan-brand-name" />
          <span className="scan-brand-sep">/</span>
          <span className="scan-brand-page">page scanner</span>
        </div>

        <ol className="scan-steps" aria-label="Scanning steps">
          <li className={phase === "capture" ? "is-current" : "is-done"}>
            <b>01</b> Capture
          </li>
          <ChevronRight size={13} aria-hidden="true" />
          <li className={phase === "review" ? "is-current" : ""}>
            <b>02</b> Align
          </li>
          <ChevronRight size={13} aria-hidden="true" />
          <li>
            <b>03</b> To player
          </li>
        </ol>

        <button
          type="button"
          className="scan-close"
          onClick={onClose}
          aria-label="Close scanner"
          autoFocus
        >
          <span>Close</span>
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
                        <i /> CAMERA LIVE
                      </span>
                      <span className="guide-caption">
                        Whole grid in frame · even light, no glare
                      </span>
                    </div>
                  ) : null}

                  {cameraState === "requesting" ? (
                    <div className="camera-message">
                      <LoaderCircle size={26} className="spin" />
                      <b>Starting camera…</b>
                      <span>Allow access in the browser prompt</span>
                    </div>
                  ) : null}

                  {cameraState === "error" ? (
                    <div className="camera-message">
                      <CameraOff size={28} />
                      <b>Camera unavailable</b>
                      <span>{cameraError}</span>
                    </div>
                  ) : null}

                  {(busySource === "demo" || busySource === "upload") && cameraState !== "ready" ? (
                    <div className="camera-message camera-message--overlay">
                      <LoaderCircle size={26} className="spin" />
                      <b>
                        {busySource === "demo"
                          ? "Opening demo page…"
                          : "Uploading photo…"}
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
                  Capture page
                </button>
                <button
                  type="button"
                  className="stage-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busySource !== null}
                >
                  <Upload size={16} />
                  Upload photo
                </button>
                <button
                  type="button"
                  className="stage-btn"
                  onClick={() => void loadDemo()}
                  disabled={busySource !== null}
                >
                  <Sparkles size={16} />
                  {songMode ? "Demo song" : "Demo pattern"}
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
                        <Check size={13} /> Found grids: {quads.length} — 1 · 2
                        {quads.length > 2 ? ` · ${sectionLetters[quads.length - 1]}` : ""}
                      </>
                    ) : (
                      <>
                        <Check size={13} /> Grid found automatically
                      </>
                    )
                  ) : detection === "not-found" ? (
                    <>
                      <AlertCircle size={13} /> Grid not found — adjust corners
                    </>
                  ) : (
                    <>
                      <LoaderCircle size={13} className="spin" /> Looking for grid…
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
                  rows={drawnRows(quad, config.steps)}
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
                  Retake
                </button>
                <button
                  type="button"
                  className="stage-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busySource !== null}
                >
                  <Upload size={15} />
                  Another photo
                </button>
                <button
                  type="button"
                  className="stage-btn"
                  onClick={() => void loadDemo()}
                  disabled={busySource !== null}
                >
                  <Sparkles size={15} />
                  {songMode ? "Demo song" : "Demo pattern"}
                </button>
                {extracting ? (
                  <span className="stage-working" aria-live="polite">
                    <LoaderCircle size={14} className="spin" />
                    Mapping cells…
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <div className="camera-message">
              <LoaderCircle size={26} className="spin" />
              <b>Preparing page…</b>
            </div>
          )}
        </div>

        <aside className="scan-panel">
          {phase === "capture" ? (
            <>
              <div className="panel-kicker">STEP 01 — CAPTURE</div>
              <h2 className="panel-title">Place the page in frame.</h2>
              <p className="panel-lead">
                Capture the whole sheet: handwritten config above, the 8-row grid below.
                No camera? Upload a photo instead.
              </p>

              <ol className="scan-tips">
                <li>
                  <b>01</b>
                  <div>
                    <strong>Whole grid</strong>
                    <span>All rows and every step should be in frame.</span>
                  </div>
                </li>
                <li>
                  <b>02</b>
                  <div>
                    <strong>Even light</strong>
                    <span>No glare, harsh shadows or tilted horizon.</span>
                  </div>
                </li>
                <li>
                  <b>03</b>
                  <div>
                    <strong>Config on top</strong>
                    <span>Write TITLE and BPM above the grids. Add SONG: 11211 beside them.</span>
                  </div>
                </li>
              </ol>

              <div className="scan-spec">
                <div>
                  <span>Format</span>
                  <b>Up to 8 voices × 4–64 steps</b>
                </div>
                <div>
                  <span>Sound</span>
                  <b>{KIT_LIST.map(kit => `${kit.letter} ${kit.name}`).join(" · ")}</b>
                </div>
              </div>

              <a className="scan-template-link" href={withBasePath("/template/")} target="_blank" rel="noreferrer">
                <FileText size={15} />
                Printable page template
                <ArrowUpRight size={14} />
              </a>

              {fileError ? (
                <p className="panel-error" role="alert">
                  <AlertCircle size={14} />
                  {fileError}
                </p>
              ) : null}

              <p className="panel-note">
                Everything happens in your browser: photos never leave the device and
                sound is synthesised locally.
              </p>
            </>
          ) : (
            <>
              <div className="panel-kicker">STEP 02 — ALIGN</div>
              <h2 className="panel-title">
                {isSongScan ? "Check the patterns and song." : "Check the grid and config."}
              </h2>
              <p className="panel-lead">
                {isSongScan
                  ? "Several grids found on this sheet: top-to-bottom they become patterns 1, 2, 3. Click a pattern to adjust its corners."
                  : "If the corners drifted, drag the handles. Config fields can be fixed by hand — the player takes values from here."}
              </p>

              <div className="panel-block">
                <div className="panel-block-head">
                  <span className="panel-label">SHEET CONFIG</span>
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
                    Read again
                  </button>
                </div>

                <div className={`ocr-status ocr-status--${ocrState}`} aria-live="polite">
                  {ocrState === "running" ? (
                    <>
                      <LoaderCircle size={15} className="spin" />
                      <span>Reading handwritten config…</span>
                      <button type="button" className="panel-mini-btn ocr-skip" onClick={skipOcr}>Skip</button>
                    </>
                  ) : ocrState === "done" && recognized.length > 0 ? (
                    <>
                      <Sparkles size={15} />
                      <span>
                        Read: {recognized.join(" · ")}{!fields?.bpm && " — check BPM manually"}
                      </span>
                    </>
                  ) : ocrState === "done" ? (
                    <>
                      <AlertCircle size={15} />
                      <span>Config not recognized — fill in the fields by hand</span>
                    </>
                  ) : ocrState === "error" ? (
                    <>
                      <AlertCircle size={15} />
                      <span>{ocrError}</span>
                    </>
                  ) : (
                    <>
                      <LoaderCircle size={15} />
                      <span>Hold on — mapping the page…</span>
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
                    <span title="Detected from the grid unless STEPS is written on the sheet">STEPS</span>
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
                      <span className="panel-label">PATTERNS ON SHEET</span>
                      <span className="panel-count">
                        {quads.length} grids · {config.steps} steps
                      </span>
                    </div>
                    <div className="scan-song-patterns" role="group" aria-label="Song patterns">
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
                            aria-label={`Pattern ${letter}: ${hits} ${hits === 1 ? "hit" : "hits"}`}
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
                            <span className="scan-song-count">{hits} {hits === 1 ? "hit" : "hits"}</span>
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
                      <span className="panel-label">SONG</span>
                      <span className="panel-count">
                        {arrangementLetters.length > 0
                          ? `${arrangementLetters.length} bars`
                          : "set the order"}
                      </span>
                    </div>
                    <label className="scan-field scan-field--wide">
                      <span>SONG TITLE</span>
                      <input
                        value={songTitle}
                        maxLength={34}
                        onChange={(event) => setSongTitle(event.target.value)}
                        placeholder="FIRST SONG"
                        spellCheck={false}
                        autoComplete="off"
                      />
                    </label>
                    <label className="scan-field scan-field--wide">
                      <span>PATTERN ORDER</span>
                      <input
                        className={arrangementInvalid.length > 0 ? "is-invalid" : ""}
                        value={arrangementDraft}
                        onChange={(event) =>
                          setArrangementDraft(
                            event.target.value
                              .toUpperCase()
                              .replace(/[^0-9\s]/g, "")
                              .slice(0, 80),
                          )
                        }
                        placeholder="1 1 2 1 1"
                        spellCheck={false}
                        autoComplete="off"
                      />
                    </label>
                    <span className="scan-field-hint">
                      {arrangementInvalid.length > 0
                        ? `No pattern ${Array.from(new Set(arrangementInvalid)).join(", ")} on this sheet — available: ${sectionLetters.join(", ")}`
                        : `Available patterns: ${sectionLetters.join(", ")}. Spaces are optional: 11211 works too.`}
                    </span>
                  </div>
                </>
              ) : (
                <div className="panel-block">
                  <div className="panel-block-head">
                    <span className="panel-label">WHAT WE READ</span>
                    <span className="panel-count">
                      {patternForDisplay
                        ? `${activeCount} ${activeCount === 1 ? "hit" : "hits"} · ${config.steps} steps`
                        : "mapping…"}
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
                      <span>Building the pattern from cells…</span>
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
                  disabled={!canApply || extracting || reading}
                >
                  <span>
                    {reading ? "Reading config…" : extracting && !canApply
                      ? "Mapping cells…"
                      : isSongScan
                        ? "Apply song to player"
                        : "Apply to player"}
                  </span>
                  <ArrowRight size={18} />
                </button>
                <p>
                  {isSongScan
                    ? "Patterns 1, 2, 3, the structure and config replace the current song. You can switch to SONG in the studio and edit any cell."
                    : "The pattern and config replace the current page. Steps and sound stay editable in the studio."}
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
