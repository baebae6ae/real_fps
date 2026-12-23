// Body tracking away from the game's own thread, so a slow detection never freezes the picture.
let lib = null, files = null, lm = null, cfg = null, kind = 'CPU', costs = [], told = false;
async function make(delegate) {
  const c = new OffscreenCanvas(1, 1);
  return lib.PoseLandmarker.createFromOptions(files, { ...cfg.opts, canvas: c, baseOptions: { modelAssetPath: cfg.model, delegate } });
}
async function use(delegate) { lm = await make(delegate); kind = delegate; }
const mid = a => [...a].sort((x, y) => x - y)[a.length >> 1];
self.onmessage = async e => {
  const m = e.data;
  if (m.init) {
    try {
      cfg = m.init; lib = await import(cfg.bundle); files = await lib.FilesetResolver.forVisionTasks(cfg.wasm);
      try { await use(cfg.first); } catch (err) { await use(cfg.first === 'CPU' ? 'GPU' : 'CPU'); }
      try { const c = new OffscreenCanvas(640, 384); c.getContext('2d').fillRect(0, 0, 640, 384); const b = c.transferToImageBitmap(); lm.detectForVideo(b, 1); b.close(); } catch (err) { /* only a warm-up: the first run is the slow one */ }
      self.postMessage({ ready: true });
    } catch (err) { self.postMessage({ failed: String(err && err.message || err) }); }
    return;
  }
  let poses = null; const t0 = performance.now();
  try { poses = lm.detectForVideo(m.bmp, m.t).landmarks || []; } catch (err) { /* skip this picture */ }
  const cost = performance.now() - t0; m.bmp.close();
  self.postMessage({ t: m.t, poses, cost });
  // how fast this way is, for choosing at the next start (switching during a match would freeze the picture)
  if (poses && poses.length && !told) { costs.push(cost); if (costs.length >= 40) { told = true; self.postMessage({ kind, speed: mid(costs.slice(10)) }); } }
};
