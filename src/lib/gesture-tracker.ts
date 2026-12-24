import type { HandLandmarker } from "@mediapipe/tasks-vision";
import type { Point } from "./geometry";
import { withBasePath } from "./site";

interface TrackerCallbacks {
  onResult: (points: Point[] | null) => void;
  onError: (message: string) => void;
  onMode?: (mode: "worker" | "compatibility") => void;
}
interface WorkerResponse { type: "ready" | "result" | "error" | "frame-error"; id?: number; timestamp?: number; landmarks?: Point[] | null; duration?: number; message?: string; delegate?: "CPU" | "GPU" }
const ROOT = withBasePath("/vendor/mediapipe");
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** A bounded, cancellable on-device video pipeline. Main UI never waits for a
 * worker, and no new frame can enter while one is being prepared or inferred. */
export class LocalGestureTracker {
  private stopped = false;
  private worker: Worker | null = null;

  private detector: HandLandmarker | null = null;
  private fallbackCanvas: HTMLCanvasElement | null = null;
  private frameId = 0;
  private frameKind: "video" | "raf" | null = null;
  private timeout = 0;
  private staleTimeout = 0;
  private busy = false;
  private frameNumber = 0;
  private lastVideoTime = -1;
  private lastCapture = -Infinity;
  private average = 25;
  private maxEdge = 320;
  private samples = 0;
  private faults = 0;
  private abortInit: (() => void) | null = null;
  private visibility = () => {
    if (document.hidden) { this.cancelFrame(); this.callbacks.onResult(null); }
    else { this.lastVideoTime = -1; this.schedule(); }
  };

  constructor(private readonly video: HTMLVideoElement, private readonly callbacks: TrackerCallbacks) {}

  async start() {
    // Safari and older systems may not run MediaPipe in a worker. Fall back
    // to small, low-rate frames rather than a full camera frame per RAF.
    if (typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" && typeof createImageBitmap === "function") {
      try { await this.startWorker(); }
      catch (error) {
        this.disposeWorker();
        if (!this.stopped) console.warn("Hand worker unavailable; using low-rate compatibility mode", error);
      }
    }
    if (this.stopped) return;
    if (!this.worker) await this.startCompatibility();
    if (this.stopped) return;
    document.addEventListener("visibilitychange", this.visibility);
    this.schedule();
  }

  private async startWorker() {
    const worker = new Worker(`${ROOT}/gesture-worker.js`, { name: "paper-synth-hand-tracking" });
    this.worker = worker;
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.abortInit = null;
        if (error) reject(error); else resolve();
      };
      const timer = window.setTimeout(() => finish(new Error("Worker initialization timed out")), 30000);
      this.abortInit = () => finish(new Error("Tracking cancelled"));
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.type === "ready") finish();
        else if (data.type === "error") finish(new Error(data.message ?? "Worker initialization failed"));
      };
      worker.onerror = event => { event.preventDefault(); finish(new Error(event.message || "Worker unavailable")); };
      worker.postMessage({ type: "init" });
    });
    if (this.stopped || this.worker !== worker) return;
    worker.onmessage = ({data}: MessageEvent<WorkerResponse>) => this.onWorkerMessage(data);
    worker.onerror = event => { event.preventDefault(); this.recover(event.message || "Tracking worker stopped"); };
    this.callbacks.onMode?.("worker");
  }

  private async startCompatibility() {
    if (this.stopped) return;
    const { FilesetResolver, HandLandmarker } = await import("@mediapipe/tasks-vision");
    if (this.stopped) return;
    const files = await FilesetResolver.forVisionTasks(ROOT);
    if (this.stopped) return;
    const tracker = await HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${ROOT}/hand_landmarker.task`, delegate: "CPU" }, runningMode: "VIDEO", numHands: 1,
      minHandDetectionConfidence: .55, minHandPresenceConfidence: .55, minTrackingConfidence: .55,
    });
    if (this.stopped) { tracker.close(); return; }
    this.detector = tracker;
    this.fallbackCanvas = document.createElement("canvas");
    this.maxEdge = 320;
    this.average = 40;
    this.callbacks.onMode?.("compatibility");
  }

  private cancelFrame() {
    if (this.frameKind === "video") this.video.cancelVideoFrameCallback(this.frameId);
    else if (this.frameKind === "raf") cancelAnimationFrame(this.frameId);
    this.frameKind = null;
  }

  private schedule() {
    if (this.stopped || this.busy || this.frameKind || document.hidden) return;
    if (typeof this.video.requestVideoFrameCallback === "function") {
      this.frameKind = "video";
      this.frameId = this.video.requestVideoFrameCallback(now => { this.frameKind = null; void this.frame(now); });
    } else {
      this.frameKind = "raf";
      this.frameId = requestAnimationFrame(now => { this.frameKind = null; void this.frame(now); });
    }
  }

  private dimensions() {
    const {videoWidth:w, videoHeight:h} = this.video;
    const scale = Math.min(1, this.maxEdge/Math.max(w,h));
    return { width: Math.max(2,Math.round(w*scale)), height: Math.max(2,Math.round(h*scale)) };
  }

  private async frame(now: number) {
    if (this.stopped || document.hidden || this.busy) return;
    const interval = this.worker ? clamp(this.average * 1.03, 66, 135) : clamp(this.average*4, 170, 420);
    if (this.video.readyState < 2 || !this.video.videoWidth || this.video.currentTime === this.lastVideoTime || now-this.lastCapture < interval) { this.schedule(); return; }
    this.lastCapture = now;
    this.lastVideoTime = this.video.currentTime;
    this.busy = true;
    const {width,height} = this.dimensions();
    const id = ++this.frameNumber;
    if (this.worker) {
      const worker = this.worker;
      // A prepared CPU/GPU bitmap is transferred, not copied. The worker
      // closes ownership as soon as inference completes.
      try {
        this.timeout = window.setTimeout(() => this.recover("Hand tracker stopped responding"), this.samples === 0 ? 10000 : 3500);
        this.staleTimeout = window.setTimeout(() => this.callbacks.onResult(null), 420);
        const bitmap = await createImageBitmap(this.video, { resizeWidth: width, resizeHeight: height, resizeQuality: "low" });
        if (this.stopped || worker !== this.worker || id !== this.frameNumber || document.hidden) { bitmap.close(); this.clearWatchdogs(); this.busy = false; this.schedule(); return; }
        try { worker.postMessage({ type: "frame", frame: bitmap, id, timestamp: now }, [bitmap]); }
        catch (error) { bitmap.close(); throw error; }
      } catch (error) { this.recover(error instanceof Error ? error.message : "Unable to read a camera frame"); }
      return;
    }
    try {
      const detector = this.detector, canvas = this.fallbackCanvas;
      if (!detector || !canvas) throw new Error("No tracker");
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      canvas.getContext("2d", { alpha: false })?.drawImage(this.video,0,0,width,height);
      const start = performance.now();
      const hand = detector.detectForVideo(canvas, now).landmarks[0];
      this.finish(hand ?? null, now, performance.now()-start);
    } catch (error) { this.recover(error instanceof Error ? error.message : "Unable to track hand"); }
  }

  private onWorkerMessage(data: WorkerResponse) {
    if (this.stopped || data.id !== this.frameNumber || !this.busy) return;
    if (data.type === "result") this.finish(data.landmarks ?? null, data.timestamp ?? this.lastCapture, data.duration ?? this.average);
    else if (data.type === "frame-error") this.recover(data.message ?? "Hand tracking failed");
  }

  private clearWatchdogs() {
    window.clearTimeout(this.timeout); window.clearTimeout(this.staleTimeout);
  }

  private finish(points: Point[] | null, timestamp: number, inferenceMs: number) {
    this.clearWatchdogs();
    this.busy = false; this.faults = 0;
    if (this.stopped) return;
    this.average = this.samples === 0 ? Math.min(inferenceMs,80) : .70*this.average+.30*inferenceMs;
    this.samples++;
    // Keep detail for distant hands on faster hardware; reduce frame size only
    // after a sustained slow period, without changing normalized coordinates.
    if (this.samples % 4 === 0 && this.worker && this.average > 95) this.maxEdge = Math.max(256,this.maxEdge-64);
    if (this.samples % 30 === 0 && this.worker && this.average < 35) this.maxEdge = Math.min(384,this.maxEdge+64);
    const now = performance.now();
    if (document.hidden || now-timestamp > 420) this.callbacks.onResult(null);
    else this.callbacks.onResult(points);
    this.schedule();
  }

  private recover(message: string) {
    if (this.stopped) return;
    this.clearWatchdogs();
    this.busy = false;
    this.callbacks.onResult(null);
    if (++this.faults < 3 && !/stopped responding|worker stopped|unavailable/i.test(message)) { this.schedule(); return; }
    this.stop();
    this.callbacks.onError(`Hand tracking paused: ${message}. Restart camera to try again.`);
  }

  private disposeWorker() { this.worker?.terminate(); this.worker = null; }
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.abortInit?.();
    this.cancelFrame(); this.clearWatchdogs();
    document.removeEventListener("visibilitychange", this.visibility);
    this.disposeWorker();
    this.detector?.close(); this.detector = null; this.fallbackCanvas = null;
  }
}
