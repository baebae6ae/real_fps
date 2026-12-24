// Body tracking away from the game's own thread, so a slow detection never freezes the picture.
let people = null;
const canvas = (s = 1) => new OffscreenCanvas(s, s);
self.onmessage = async e => {
  const m = e.data;
  if (m.init) {
    try {
      const { createPeople } = await import(m.init.people); people = await createPeople(m.init, canvas);
      self.postMessage({ ready: true });
    } catch (err) { self.postMessage({ failed: String(err && err.message || err) }); }
    return;
  }
  const t0 = performance.now(), { bmp, t } = m, w = bmp.width, h = bmp.height; let cost = 0;
  try {
    if (m.crowd) { const boxes = people.crowd(bmp, w, h, m.crowd === 'faces'); self.postMessage({ t, boxes }); cost = performance.now() - t0; }
    else { const poses = people.step(bmp, w, h, t); self.postMessage({ t, poses }); cost = performance.now() - t0; people.check(bmp, w, h, t); }     // the answer goes out first, then the slower check for the next pictures
  } catch (err) { cost = performance.now() - t0; /* skip this picture */ }
  bmp.close(); self.postMessage({ done: true, cost });
};
