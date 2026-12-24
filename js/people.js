// Finds people in a camera picture in two steps: an object detector says where a person really is (furniture and
// clutter do not pass), then a body model (MoveNet) reads head, torso and limbs from an enlarged cut-out of that spot.
// MoveNet looks for the body as a whole, so it keeps working when a phone hides the face, in the dark and in a blur.
// Works the same in the worker and, on older browsers, on the page.
const EYE = 320, CUT = 192;                    // input sizes of the two models
const WEAK = 0.3, SURE = 0.5, KEEP = 0.15;     // detector score: maybe a person (a clear body has to show as well), surely one, still one
const MAX = 3;                                 // people followed at once
// the body model's 17 points in the numbering the game uses
const MAP = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mid4 = l => [(l[11].x + l[12].x + l[23].x + l[24].x) / 4, (l[11].y + l[12].y + l[23].y + l[24].y) / 4];

export async function createPeople({ bundle, wasm, find, tf: tfjs, tfWasm, move }, canvas) {
  const [lib, tf] = await Promise.all([import(bundle), import(tfjs)]), files = await lib.FilesetResolver.forVisionTasks(wasm);
  tf.setWasmPaths(tfWasm); await tf.setBackend('wasm'); await tf.ready();
  const finder = await lib.ObjectDetector.createFromOptions(files, {
    canvas: canvas(), baseOptions: { modelAssetPath: find, delegate: 'CPU' }, runningMode: 'IMAGE', scoreThreshold: KEEP, categoryAllowlist: ['person'], maxResults: 8,
  });
  const body = await tf.loadGraphModel(move);
  const eye = canvas(EYE), ex = eye.getContext('2d', { alpha: false }), cut = canvas(CUT), cx = cut.getContext('2d', { alpha: false, willReadFrequently: true }), rgb = new Int32Array(CUT * CUT * 3);
  let list = [], turn = 0, checked = -1e9, zoom = false, ids = 0;
  const info = { score: 0, body: 0, found: 0, looks: 0 };

  // the part of the picture given to the detector keeps its proportions: squeezing a tall phone picture into a square makes people unrecognisable
  function boxesIn(img, X, Y, w, h) {
    const k = EYE / Math.max(w, h), dx = (EYE - w * k) / 2, dy = (EYE - h * k) / 2;
    ex.fillStyle = '#777'; ex.fillRect(0, 0, EYE, EYE); ex.drawImage(img, X, Y, w, h, dx, dy, w * k, h * k); info.looks++;
    return finder.detect(eye).detections.map(d => ({ x: X + (d.boundingBox.originX - dx) / k, y: Y + (d.boundingBox.originY - dy) / k, w: d.boundingBox.width / k, h: d.boundingBox.height / k, s: d.categories[0].score }))
      .filter(b => b.h > h * 0.05 && b.w > w * 0.02 && b.h > b.w * 0.4).sort((a, b) => b.s - a.s);
  }
  const overlap = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h / Math.min(a.w * a.h, b.w * b.h) : 0; };
  function look(img, W, H, t) {
    checked = t;
    // every second look goes closer: into the middle where the player aims, or around somebody small in the distance
    const S = Math.min(W, H) * 0.72, p0 = list[0], c = p0 && !p0.miss && p0.box.h < S * 0.55 ? [p0.box.x + p0.box.w / 2, p0.box.y + p0.box.h / 2] : !p0 || p0.miss ? [W / 2, H * 0.47] : null;
    zoom = !!c && !zoom;
    const X = zoom ? clamp(c[0] - S / 2, 0, W - S) : 0, Y = zoom ? clamp(c[1] - S / 2, 0, H - S) : 0, w = zoom ? S : W, h = zoom ? S : H, boxes = boxesIn(img, X, Y, w, h);
    const inside = b => !zoom || b.x > X - 2 && b.y > Y - 2 && b.x + b.w < X + w + 2 && b.y + b.h < Y + h + 2;
    info.score = boxes[0] ? boxes[0].s : 0;
    const used = new Set();
    for (const p of list) {
      let best = null, k = 0.35; for (const b of boxes) if (!used.has(b)) { const o = overlap(p.box, b); if (o > k) { k = o; best = b; } }
      if (best) { used.add(best); p.box = best; p.miss = 0; p.seen = t; if (best.s >= SURE) p.sure = 2; } else if (inside(p.box)) p.miss++;
    }
    for (const b of boxes) if (!used.has(b) && b.s >= WEAK && !(zoom && list.length && b.h > h * 0.9) && !list.some(p => overlap(p.box, b) > 0.7)) list.push({ id: ++ids, box: b, sure: b.s >= SURE ? 2 : 0, miss: 0, seen: t, looked: 0, at: 0, vx: 0, vy: 0, sx: 0, sy: 0, lm: null, q: 0 });
    // a body that still reads clearly outlives a few missed checks (blur, a turn); an unclear one does not
    list = list.filter(p => t - p.seen < 60 || (!p.miss && t - p.seen < 900) || (p.sure > 1 && t - p.seen < (p.q > 0.4 ? 1500 : p.q > 0.25 ? 700 : 350))).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h).slice(0, MAX);
  }
  // body points around one box: { l: points, q: how clearly the torso shows }
  function read(img, p) {
    const b = p.box, z = Math.max(b.w, b.h) * 1.2, X = b.x + b.w / 2 - z / 2, Y = b.y + b.h / 2 - z / 2;
    cx.fillStyle = '#000'; cx.fillRect(0, 0, CUT, CUT); cx.drawImage(img, X, Y, z, z, 0, 0, CUT, CUT);
    const d = cx.getImageData(0, 0, CUT, CUT).data; for (let i = 0, j = 0; j < rgb.length; i += 4) { rgb[j++] = d[i]; rgb[j++] = d[i + 1]; rgb[j++] = d[i + 2]; }
    const o = tf.tidy(() => body.execute(tf.tensor(rgb, [1, CUT, CUT, 3], 'int32')).dataSync()), l = Array.from({ length: 33 }, () => ({ x: b.x + b.w / 2, y: b.y, visibility: 0 }));
    for (let i = 0; i < 17; i++) l[MAP[i]] = { x: X + o[i * 3 + 1] * z, y: Y + o[i * 3] * z, visibility: clamp(o[i * 3 + 2] * 1.7, 0, 1) };
    const face = [0, 2, 5, 7, 8].map(i => ({ ...l[i] }));
    const v = i => l[i].visibility / 1.7, up = (v(11) + v(12)) / 2, low = (v(23) + v(24)) / 2, sx = (l[11].x + l[12].x) / 2, sy = (l[11].y + l[12].y) / 2, sw = Math.max(Math.abs(l[11].x - l[12].x), b.w * 0.3);
    // hips below the edge of the picture: put them where they must be
    if (up > 0.2 && low < 0.12) for (const [i, s] of [[23, 11], [24, 12]]) l[i] = { x: sx + (l[s].x - sx) * 0.7, y: sy + sw * 1.35, visibility: 0.3 };
    // head hidden: just above the shoulders
    if (up > 0.2 && Math.max(v(0), v(7), v(8)) < 0.08) { const hy = Math.max(b.y + sw * 0.25, sy - sw * 0.75); l[0] = { x: sx, y: hy, visibility: 0.4 }; l[7] = { x: sx + sw * 0.17, y: hy, visibility: 0.4 }; l[8] = { x: sx - sw * 0.17, y: hy, visibility: 0.4 }; }
    const [mx, my] = mid4(l), fits = mx > b.x - b.w * 0.1 && mx < b.x + b.w * 1.1 && my > b.y && my < b.y + b.h * 1.15;
    return { l, face, q: fits ? low < 0.12 ? up * 0.9 : (up + low) / 2 : 0 };
  }
  // the detector is sure but the body does not read: a plain standing figure that fills the box
  function guess(b, H) {
    const c = b.x + b.w / 2, h = b.y + b.h > H * 0.97 ? Math.max(b.h, b.w * 2.3) : b.h, w = Math.min(b.w, h * 0.36), l = Array.from({ length: 33 }, () => ({ x: c, y: b.y + h * 0.08, visibility: 0.2 }));
    const set = (i, x, y, v = 0.6) => { l[i] = { x: c + x * w, y: b.y + y * h, visibility: v }; };
    set(0, 0, 0.085); set(7, 0.13, 0.08); set(8, -0.13, 0.08); set(11, 0.3, 0.2); set(12, -0.3, 0.2); set(23, 0.19, 0.52); set(24, -0.19, 0.52);
    set(13, 0.38, 0.35, 0.3); set(14, -0.38, 0.35, 0.3); set(15, 0.4, 0.48, 0.3); set(16, -0.4, 0.48, 0.3); set(25, 0.19, 0.73); set(26, -0.19, 0.73); set(27, 0.19, 0.94); set(28, -0.19, 0.94);
    return l;
  }
  function follow(p, l, t) {
    if (p.lm && t - p.at < 500) {
      const [ax, ay] = mid4(p.lm), [bx, by] = mid4(l), dt = Math.max(30, t - p.at); p.vx = p.vx * 0.3 + (bx - ax) / dt * 0.7; p.vy = p.vy * 0.3 + (by - ay) / dt * 0.7;
      if (p.seen !== t) p.box = { ...p.box, x: p.box.x + clamp(bx - ax - clamp(p.sx, -p.box.w * 0.6, p.box.w * 0.6), -p.box.w, p.box.w), y: p.box.y + clamp(by - ay - clamp(p.sy, -p.box.h * 0.3, p.box.h * 0.3), -p.box.h, p.box.h) };
      // calm the shiver of single pictures, keep up with real movement
      const size = Math.max(p.box.h * 0.5, p.box.w);
      l = l.map((a, i) => { const o = p.lm[i], k = clamp(0.4 + Math.hypot(a.x - o.x, a.y - o.y) / size * 9, 0, 1); return { x: o.x + (a.x - o.x) * k, y: o.y + (a.y - o.y) * k, visibility: a.visibility }; });
    } else p.vx = p.vy = 0;
    p.lm = l; p.at = t; return l;
  }
  function readAll(img, W, H, t) {
    const out = [], t0 = performance.now(); info.lost = false;
    // look where a moving person will be by now, not where they were
    for (const p of list) if (p.lm && p.at < t && t - p.at < 300) { const k = Math.min(t - p.at, 200) * 0.8; p.box = { ...p.box, x: p.box.x + clamp(p.vx * k, -p.box.w * 0.6, p.box.w * 0.6), y: p.box.y + clamp(p.vy * k, -p.box.h * 0.3, p.box.h * 0.3) }; p.sx = p.vx * k; p.sy = p.vy * k; } else p.sx = p.sy = 0;
    // the one nearest the middle of the picture (being aimed at) is read every time, the others take turns
    const far = q => Math.hypot(q.box.x + q.box.w / 2 - W / 2, q.box.y + q.box.h / 2 - H / 2), near = [...list].sort((a, b) => (a.miss > 0) - (b.miss > 0) || far(a) - far(b));
    for (const p of near.slice(0, 1).concat(near.slice(1).sort((a, b) => a.looked - b.looked))) {
      if (p !== near[0] && performance.now() - t0 > 30) break;
      const { l, q } = read(img, p); p.looked = t; p.q = q;
      if (q > 0.2) { if (p.sure < 2 && q > 0.3) p.sure++; if (p.sure > 1) out.push(follow(p, l, t)); }
      else if (p === near[0] && checked !== t) { info.lost = true; return []; }
      else if (p.sure < 2) list.splice(list.indexOf(p), 1);                    // looked a bit like a person, but there is no body
      else if (!p.miss && p.box.s >= WEAK && t - p.seen < 600) out.push(follow(p, guess(p.box, H), t));
    }
    info.body = near[0] ? near[0].q : 0; info.found = out.length;
    return out.map(l => l.map(a => ({ x: a.x / W, y: a.y / H, visibility: a.visibility })));
  }
  // one camera picture -> the people measured in it (0..1 of the picture). `later` = a check by the detector is due and can wait until the answer is out
  const due = t => t - checked > (list.every(p => p.sure > 1 && !p.miss && p.q > 0.3) ? 450 : 170);
  function step(img, W, H, t) { if (!list.length) look(img, W, H, t); let r = list.length ? readAll(img, W, H, t) : [];
    // the one being aimed at slipped out of its spot: search again at once instead of at the next check
    if (info.lost) { look(img, W, H, t); r = list.length ? readAll(img, W, H, t) : []; }
    return r; }
  function check(img, W, H, t) { if (list.length && due(t)) look(img, W, H, t); }
  // only where people are, all of them (멈춰! 포탑, 러시안룰렛): much cheaper, no body points
  // faces: also where their heads are ({ x, y, r } with r in heights of the picture); two people are measured per picture, the others keep the last answer
  let heads = [];
  function crowd(img, W, H, faces) {
    const l = boxesIn(img, 0, 0, W, H).filter(b => b.s >= WEAK);
    if (faces) {
      const t = performance.now(), old = heads, used = new Set(); heads = l.map(b => { let o = null, k = 0.45; for (const h of old) if (!used.has(h)) { const q = overlap(h.b, b); if (q > k) { k = q; o = h; } } if (o) used.add(o); return { b, f: o && o.f && t - o.t < 1200 ? { ...o.f, x: o.f.x + b.x + b.w / 2 - o.b.x - o.b.w / 2, y: o.f.y + b.y - o.b.y } : null, t: o ? o.t : 0 }; });
      for (const h of [...heads].sort((a, b) => a.t - b.t).slice(0, 2)) {
        // the face by its own points: in a selfie there is no body to go by
        const f = read(img, { box: h.b }).face, [no, el, er, al, ar] = f, vis = (no.visibility + el.visibility + er.visibility) / 3; h.t = t; let x = 0, y = 0, v = 0; for (const p of f) { const w = p.visibility + 0.01; x += p.x * w; y += p.y * w; v += w; } x /= v; y /= v;
        if (vis < 0.3 || x < h.b.x || x > h.b.x + h.b.w || y < h.b.y - h.b.h * 0.05 || y > h.b.y + h.b.h) { h.f = null; continue; }
        h.f = { x, y, r: clamp(Math.max(Math.hypot(al.x - ar.x, al.y - ar.y) * 0.72 * Math.min(1, (al.visibility + ar.visibility) * 1.2), Math.hypot(el.x - er.x, el.y - er.y) * 1.45, Math.hypot(no.x - (el.x + er.x) / 2, no.y - (el.y + er.y) / 2) * 1.7), h.b.w * 0.08, h.b.w * 0.55) };
      }
      heads.forEach((h, i) => { if (h.f) l[i].f = h.f; });
    }
    return l.map(b => ({ x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H, ...(b.f ? { head: { x: b.f.x / W, y: b.f.y / H, r: b.f.r / H } } : {}) }));
  }
  try { ex.fillRect(0, 0, EYE, EYE); finder.detect(eye); tf.tidy(() => body.execute(tf.tensor(rgb, [1, CUT, CUT, 3], 'int32')).dataSync()); } catch (e) { /* only a warm-up: the first run is the slow one */ }
  return { step, check, crowd, info };
}
