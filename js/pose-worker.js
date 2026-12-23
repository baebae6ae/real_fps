// Body tracking away from the game's own thread, so a slow detection never freezes the picture.
let people = null, kind = 'CPU', costs = [], told = false;
const canvas = (s = 1) => new OffscreenCanvas(s, s);
const mid = a => [...a].sort((x, y) => x - y)[a.length >> 1];
self.onmessage = async e => {
  const m = e.data;
  if (m.init) {
    const c = m.init;
    try {
      const [lib, { createPeople }] = await Promise.all([import(c.bundle), import(c.people)]), files = await lib.FilesetResolver.forVisionTasks(c.wasm);
      const make = delegate => { kind = delegate; return createPeople(lib, files, { pose: c.pose, find: c.find, delegate, canvas }); };
      try { people = await make(c.first); } catch (err) { people = await make(c.first === 'CPU' ? 'GPU' : 'CPU'); }
      try { const b = canvas(384); b.getContext('2d').fillRect(0, 0, 384, 384); people.step(b, 384, 384, 1); } catch (err) { /* only a warm-up: the first run is the slow one */ }
      self.postMessage({ ready: true });
    } catch (err) { self.postMessage({ failed: String(err && err.message || err) }); }
    return;
  }
  let poses = null; const t0 = performance.now();
  if (m.crowd) { let boxes = null; try { boxes = people.crowd(m.bmp, m.bmp.width, m.bmp.height); } catch (err) { /* skip this picture */ } m.bmp.close(); self.postMessage({ t: m.t, boxes, cost: performance.now() - t0 }); return; }
  try { poses = people.step(m.bmp, m.bmp.width, m.bmp.height, m.t); } catch (err) { /* skip this picture */ }
  const cost = performance.now() - t0; m.bmp.close();
  self.postMessage({ t: m.t, poses, cost });
  // how fast this way is, for choosing at the next start (switching during a match would freeze the picture)
  if (poses && poses.length && !told) { costs.push(cost); if (costs.length >= 40) { told = true; self.postMessage({ kind, speed: mid(costs.slice(10)) }); } }
};
