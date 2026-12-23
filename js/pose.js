// Human body recognition on the live camera feed (MediaPipe models, runs fully on-device; the method is in people.js).
// Runs in a worker where the browser allows it; otherwise on the page itself, less often.
const url = p => new URL(p, import.meta.url).href;
const WASM = url('../lib/mediapipe/wasm'), MODEL = url('../lib/models/pose_landmarker_lite.task'), FINDER = url('../lib/models/efficientdet_lite0.tflite'), BUNDLE = url('../lib/mediapipe/vision_bundle.mjs');
let worker = null, people = null, loading = null, lastVideoTime = -1, lastRun = 0, gap = 40, busy = 0, small = true;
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
      else { busy = 0; gap = Math.min(180, Math.max(40, m.cost * 1.2)); if (m.poses) state = { t: m.t, poses: m.poses, vw: size[0], vh: size[1] }; else if (m.boxes) state = { t: m.t, poses: [], boxes: m.boxes, vw: size[0], vh: size[1] }; }
    };
    w.postMessage({ init: { wasm: WASM, pose: MODEL, find: FINDER, bundle: BUNDLE, people: url('./people.js'), first } });
  });
}
async function loadHere() {
  const [lib, { createPeople }] = await Promise.all([import(BUNDLE), import('./people.js')]), files = await lib.FilesetResolver.forVisionTasks(WASM);
  const make = delegate => createPeople(lib, files, { pose: MODEL, find: FINDER, delegate, canvas: (s = 1) => { const c = document.createElement('canvas'); c.width = c.height = s; return c; } });
  try { people = await make('GPU'); } catch (e) { people = await make('CPU'); }
}
export function loadPose(here = false) {
  if (loading) return loading;
  loading = here ? loadHere() : loadWorker().catch(e => { console.info('body tracking on the page:', e.message); return loadHere(); });
  loading.catch(() => { loading = null; });
  return loading;
}

let size = [0, 0], still = null;
async function send(video, now, crowd) {
  const w = worker, vw = video.videoWidth, vh = video.videoHeight, k = Math.min(1, 540 / Math.min(vw, vh));
  let bmp = null;
  try {
    if (small && k < 1) { try { bmp = await createImageBitmap(video, { resizeWidth: Math.round(vw * k), resizeHeight: Math.round(vh * k), resizeQuality: 'low' }); } catch (e) { small = false; } }
    if (!bmp) bmp = await createImageBitmap(video);
    if (w !== worker) { bmp.close(); return; }
    size = [vw, vh]; w.postMessage({ bmp, t: now, crowd }, [bmp]);
  } catch (e) { busy = 0; }
}

// call every frame; runs the detector at most ~25 times per second. crowd: only boxes, for everybody in the picture
export function detectPose(video, now, crowd = false) {
  if (!(worker || people) || !video || video.readyState < 2 || !video.videoWidth) return state;
  if (worker && busy) { if (now - busy > 6000) busy = 0; return state; }
  if (now - lastRun < gap || video.currentTime === lastVideoTime) return state;
  lastRun = now; lastVideoTime = video.currentTime;
  if (worker) { busy = now; send(video, now, crowd); return state; }
  try {
    const t0 = performance.now();
    const vw = video.videoWidth, vh = video.videoHeight, k = Math.min(1, 540 / Math.min(vw, vh)), w = Math.round(vw * k), h = Math.round(vh * k);
    still ||= document.createElement('canvas'); if (still.width !== w || still.height !== h) { still.width = w; still.height = h; }
    still.getContext('2d', { alpha: false }).drawImage(video, 0, 0, w, h);
    const boxes = crowd ? people.crowd(still, w, h) : undefined, poses = crowd ? [] : people.step(still, w, h, now);
    // slower phones: detect less often so the game itself stays smooth
    const cost = performance.now() - t0;
    gap = Math.min(180, Math.max(40, cost * 2));
    state = { t: now, poses, boxes, vw, vh };
  } catch (e) { /* skip a frame */ }
  return state;
}
export const poseState = () => state;
