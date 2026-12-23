// Human body recognition on the live camera feed (MediaPipe Pose Landmarker, runs fully on-device).
// Runs in a worker where the browser allows it; otherwise on the page itself, less often.
const url = p => new URL(p, import.meta.url).href;
const WASM = url('../lib/mediapipe/wasm'), MODEL = url('../lib/models/pose_landmarker_lite.task'), BUNDLE = url('../lib/mediapipe/vision_bundle.mjs');
const OPTS = {
  runningMode: 'VIDEO',
  numPoses: 2,
  // lower thresholds keep a person tracked through bad frames (motion blur, partly out of view);
  // the game's own tracker filters the rare false positive
  minPoseDetectionConfidence: 0.4,
  minPosePresenceConfidence: 0.3,
  minTrackingConfidence: 0.3,
};
let worker = null, landmarker = null, loading = null, lastVideoTime = -1, lastRun = 0, gap = 40, busy = 0, small = true;
let state = { t: 0, poses: [], vw: 0, vh: 0 };

function loadWorker() {
  return new Promise((ok, no) => {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return no(new Error('no worker support'));
    let gl = null; try { gl = new OffscreenCanvas(1, 1).getContext('webgl2'); } catch (e) { /* 2d only */ }
    if (!gl) return no(new Error('no webgl2 in workers'));
    const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    const w = new Worker(url('./pose-worker.js')), fail = e => { clearTimeout(tm); w.terminate(); if (worker === w) { worker = null; busy = 0; loading = null; loadPose(true).catch(() => {}); } no(e); };
    const tm = setTimeout(() => fail(new Error('worker timeout')), 25000);
    // the processor leaves the graphics chip to the game. Only when it proved slow does the other way get a try, then the faster one stays
    let ms = {}; try { ms = JSON.parse(localStorage.getItem('yg-pose')) || {}; } catch (e) { /* private mode, first visit */ }
    const first = ms.CPU > 75 && !(ms.GPU > ms.CPU * 0.8) ? 'GPU' : 'CPU';
    if (first === 'GPU') { const keep = ms.GPU; ms.GPU = 9999; try { localStorage.setItem('yg-pose', JSON.stringify(keep ? { ...ms, GPU: keep } : ms)); } catch (e) { /* private mode */ } }     // a first try that never gets measured is not repeated
    w.onerror = e => { e.preventDefault(); fail(new Error(e.message || 'worker error')); };
    w.onmessage = ({ data: m }) => {
      if (m.ready) { clearTimeout(tm); worker = w; ok(w); }
      else if (m.failed) fail(new Error(m.failed));
      else if (m.kind) { ms[m.kind] = Math.round(m.speed); try { localStorage.setItem('yg-pose', JSON.stringify(ms)); } catch (e) { /* private mode */ } }
      else { busy = 0; gap = Math.min(180, Math.max(40, m.cost * 1.2)); if (m.poses) state = { t: m.t, poses: m.poses, vw: size[0], vh: size[1] }; }
    };
    w.postMessage({ init: { wasm: WASM, model: MODEL, bundle: BUNDLE, opts: OPTS, first } });
  });
}
async function loadHere() {
  const { FilesetResolver, PoseLandmarker } = await import(BUNDLE);
  const fileset = await FilesetResolver.forVisionTasks(WASM);
  const make = delegate => PoseLandmarker.createFromOptions(fileset, { ...OPTS, baseOptions: { modelAssetPath: MODEL, delegate } });
  try { landmarker = await make('GPU'); } catch (e) { landmarker = await make('CPU'); }
}
export function loadPose(here = false) {
  if (loading) return loading;
  loading = here ? loadHere() : loadWorker().catch(e => { console.info('body tracking on the page:', e.message); return loadHere(); });
  loading.catch(() => { loading = null; });
  return loading;
}

let size = [0, 0];
async function send(video, now) {
  const w = worker, vw = video.videoWidth, vh = video.videoHeight, k = Math.min(1, 384 / Math.min(vw, vh));
  let bmp = null;
  try {
    if (small && k < 1) { try { bmp = await createImageBitmap(video, { resizeWidth: Math.round(vw * k), resizeHeight: Math.round(vh * k), resizeQuality: 'low' }); } catch (e) { small = false; } }
    if (!bmp) bmp = await createImageBitmap(video);
    if (w !== worker) { bmp.close(); return; }
    size = [vw, vh]; w.postMessage({ bmp, t: now }, [bmp]);
  } catch (e) { busy = 0; }
}

// call every frame; runs the detector at most ~25 times per second
export function detectPose(video, now) {
  if (!(worker || landmarker) || !video || video.readyState < 2 || !video.videoWidth) return state;
  if (worker && busy) { if (now - busy > 6000) busy = 0; return state; }
  if (now - lastRun < gap || video.currentTime === lastVideoTime) return state;
  lastRun = now; lastVideoTime = video.currentTime;
  if (worker) { busy = now; send(video, now); return state; }
  try {
    const t0 = performance.now();
    const r = landmarker.detectForVideo(video, now);
    // slower phones: detect less often so the game itself stays smooth
    const cost = performance.now() - t0;
    gap = Math.min(180, Math.max(40, cost * 2));
    state = { t: now, poses: r.landmarks || [], vw: video.videoWidth, vh: video.videoHeight };
  } catch (e) { /* skip a frame */ }
  return state;
}
export const poseState = () => state;
