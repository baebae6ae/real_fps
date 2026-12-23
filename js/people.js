// Finds people in a camera picture in two steps: an object detector says where a person really is (furniture and
// clutter do not pass), then the body model looks at an enlarged cut-out of that spot for head, torso and limbs.
// Works the same in the worker and, on older browsers, on the page.
const CUT = 288;                              // size of the enlarged cut-out given to the body model
const WEAK = 0.3, SURE = 0.55, KEEP = 0.24;   // detector score: maybe a person (a clear body has to show as well), surely one, still one
const CHECK = 380, MAX = 3;                   // ms between checks that everyone is still a person; people followed at once
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mid4 = l => [(l[11].x + l[12].x + l[23].x + l[24].x) / 4, (l[11].y + l[12].y + l[23].y + l[24].y) / 4];

export async function createPeople(lib, files, { pose, find, delegate = 'CPU', canvas }) {
  const body = await lib.PoseLandmarker.createFromOptions(files, {
    canvas: canvas(), baseOptions: { modelAssetPath: pose, delegate }, runningMode: 'IMAGE', numPoses: 1,
    minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3, minTrackingConfidence: 0.3,
  });
  let finder;
  try {
    finder = await lib.ObjectDetector.createFromOptions(files, {
      canvas: canvas(), baseOptions: { modelAssetPath: find, delegate: 'CPU' }, runningMode: 'IMAGE', scoreThreshold: KEEP, categoryAllowlist: ['person'], maxResults: 6,
    });
  } catch (e) { body.close(); throw e; }
  // how sure: 0 maybe, 1 a body was seen there once, 2 a person
  const cut = canvas(CUT), cx = cut.getContext('2d', { alpha: false });
  let list = [], turn = 0, checked = -1e9;

  const overlap = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h / Math.min(a.w * a.h, b.w * b.h) : 0; };
  function look(img, W, H, t) {
    checked = t;
    const boxes = finder.detect(img).detections.map(d => ({ x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height, s: d.categories[0].score }))
      .filter(b => b.h > H * 0.05 && b.w > W * 0.02 && b.h > b.w * 0.45).sort((a, b) => b.s - a.s);
    const used = new Set();
    for (const p of list) {
      let best = null, k = 0.3; for (const b of boxes) if (!used.has(b)) { const o = overlap(p.box, b); if (o > k) { k = o; best = b; } }
      if (best) { used.add(best); p.box = best; p.miss = 0; } else p.miss++;
    }
    for (const b of boxes) if (!used.has(b) && b.s >= WEAK && !list.some(p => !p.miss && overlap(p.box, b) > 0.8)) list.push({ box: b, sure: 0, miss: 0, at: 0, looked: 0, lm: null, blind: 0 });
    for (const p of list) if (!p.miss && p.box.s >= SURE) p.sure = 2;
    // two checks in a row without a person there: it is gone (or never was one)
    list = list.filter(p => p.miss < (p.sure < 2 ? 1 : 2)).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h).slice(0, MAX);
  }
  // body points inside one box; null when the cut-out shows no clear body
  function read(img, p) {
    const b = p.box, z = Math.max(b.w, b.h) * 1.4, X = b.x + b.w / 2 - z / 2, Y = b.y + b.h / 2 - z / 2;
    cx.fillStyle = '#000'; cx.fillRect(0, 0, CUT, CUT); cx.drawImage(img, X, Y, z, z, 0, 0, CUT, CUT);
    const l = body.detect(cut).landmarks[0]; if (!l) return null;
    const q = l.map(a => ({ x: X + a.x * z, y: Y + a.y * z, visibility: a.visibility ?? 1 })), [mx, my] = mid4(q);
    return mx > b.x - b.w * 0.15 && mx < b.x + b.w * 1.15 && my > b.y - b.h * 0.1 && my < b.y + b.h * 1.1 ? q : null;
  }
  // too small or too blurred for the body model: a plain standing figure that fills the box
  function guess(b, H) {
    const c = b.x + b.w / 2, h = b.y + b.h > H * 0.97 ? Math.max(b.h, b.w * 2.3) : b.h, w = Math.min(b.w, h * 0.36), l = Array.from({ length: 33 }, () => ({ x: c, y: b.y + h * 0.08, visibility: 0.2 }));
    const set = (i, x, y, v = 0.6) => { l[i] = { x: c + x * w, y: b.y + y * h, visibility: v }; };
    set(0, 0, 0.085); set(7, 0.13, 0.08); set(8, -0.13, 0.08); set(11, 0.3, 0.2); set(12, -0.3, 0.2); set(23, 0.19, 0.52); set(24, -0.19, 0.52);
    set(13, 0.38, 0.35, 0.3); set(14, -0.38, 0.35, 0.3); set(15, 0.4, 0.48, 0.3); set(16, -0.4, 0.48, 0.3); set(25, 0.19, 0.73); set(26, -0.19, 0.73); set(27, 0.19, 0.94); set(28, -0.19, 0.94);
    return l;
  }
  function follow(p, l, t) {
    if (p.lm && t - p.at < 500) {
      const [ax, ay] = mid4(p.lm), [bx, by] = mid4(l); p.box = { ...p.box, x: p.box.x + clamp(bx - ax, -p.box.w, p.box.w), y: p.box.y + clamp(by - ay, -p.box.h, p.box.h) };
      // calm the shiver of single pictures, keep up with real movement
      const size = Math.max(p.box.h * 0.5, p.box.w);
      l = l.map((a, i) => { const o = p.lm[i], k = clamp(0.45 + Math.hypot(a.x - o.x, a.y - o.y) / size * 9, 0, 1); return { x: o.x + (a.x - o.x) * k, y: o.y + (a.y - o.y) * k, visibility: a.visibility }; });
    }
    p.lm = l; p.at = t; return l;
  }
  // one camera picture -> the people measured in it (0..1 of the picture). People not measured this time are simply left out
  function step(img, W, H, t) {
    const t0 = performance.now(), out = [], due = !list.length || t - checked > CHECK || list.some(p => p.sure < 2 || p.miss || p.blind > 1);
    if (due) look(img, W, H, t);
    if (list.length) {
      // the one nearest the middle of the picture (being aimed at) gets two turns out of three
      const far = q => Math.hypot(q.box.x + q.box.w / 2 - W / 2, q.box.y + q.box.h / 2 - H / 2), near = [...list].sort((a, b) => far(a) - far(b));
      const others = near.slice(1).sort((a, b) => a.looked - b.looked), order = others.length && ++turn % 3 === 0 ? [others[0], near[0]] : [near[0], ...others.slice(0, 1)];
      for (const p of order) {
        if (p !== order[0] && performance.now() - t0 > 28) break;               // quick phones manage two in one go
        const l = read(img, p); p.looked = t;
        if (l) { p.blind = 0; if (p.sure < 2) p.sure++; if (p.sure > 1) out.push(follow(p, l, t)); }
        else if (p.sure < 2) list.splice(list.indexOf(p), 1);                  // looked a bit like a person, but there is no body
        else if (!p.miss) { p.blind++; if (p.blind > 1 || !p.lm) out.push(follow(p, guess(p.box, H), t)); }
      }
    }
    return out.map(l => l.map(a => ({ x: a.x / W, y: a.y / H, visibility: a.visibility })));
  }
  // only where people are, all of them (멈춰! 포탑): much cheaper, no body points
  const crowd = (img, W, H) => finder.detect(img).detections.filter(d => d.categories[0].score >= WEAK).map(d => ({ x: d.boundingBox.originX / W, y: d.boundingBox.originY / H, w: d.boundingBox.width / W, h: d.boundingBox.height / H }));
  return { step, crowd, close() { body.close(); finder.close(); } };
}
