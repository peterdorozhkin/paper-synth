/* Paper Synth camera processing, executed in a classic dedicated worker.
   The adjacent unmodified MediaPipe runtime and model are Apache-2.0. */
let detector = null;
let initializing = false;
const delegate = "CPU";
const root = new URL("./", self.location.href).href.replace(/\/$/, "");
self.onmessage = async ({ data }) => {
  if (data.type === "init") {
    if (initializing || detector) return;
    initializing = true;
    try {
      // A classic worker is intentional: the SDK's WASM loader uses importScripts.
      const { FilesetResolver, HandLandmarker } = await import(`${root}/vision_bundle.mjs`);
      const files = await FilesetResolver.forVisionTasks(root);
      detector = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${root}/hand_landmarker.task`, delegate: "CPU" },
        canvas: new OffscreenCanvas(1, 1), runningMode: "VIDEO", numHands: 1,
        minHandDetectionConfidence: .55, minHandPresenceConfidence: .55, minTrackingConfidence: .55,
      });
      // Cold GPU shader compilation was much slower on the target Mac.
      // Prime the CPU graph before the camera-frame watchdog starts.
      const warmup = new OffscreenCanvas(256,192);
      warmup.getContext("2d")?.fillRect(0,0,256,192);
      detector.detectForVideo(warmup, 0);
      self.postMessage({ type: "ready", delegate });
    } catch (error) {
      self.postMessage({ type: "error", message: String(error?.message ?? error) });
    } finally { initializing = false; }
    return;
  }
  if (data.type !== "frame") return;
  const bitmap = data.frame;
  const start = performance.now();
  try {
    if (!detector) throw new Error("Hand tracker not ready");
    const hand = detector.detectForVideo(bitmap, data.timestamp).landmarks[0];
    // Transfer only a tiny, numeric result to the UI (no images or identifiers).
    self.postMessage({ type: "result", id: data.id, timestamp: data.timestamp,
      landmarks: hand?.map(({x,y,z})=>({x,y,z})) ?? null, delegate, duration: performance.now()-start });
  } catch (error) {
    self.postMessage({ type: "frame-error", id: data.id, message: String(error?.message ?? error) });
  } finally { bitmap?.close(); }
};
