// 러시안룰렛: one phone goes round. The revolver gets its cartridge and the cylinder is spun, then everybody in turn holds the
// phone like for a selfie (FRONT camera), sees the gun point at their own face and pulls the trigger themselves. Click: safe,
// hand the phone on. Bang: that face fills the page.
import * as K from './comic.js';
const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t;
const ez = t => 1 - (1 - clamp(t, 0, 1)) ** 3, ein = t => clamp(t, 0, 1) ** 3, eio = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1), mix = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
const STEP = TAU / 6, SPIN = 2.5, TURNS = 7;
// the gun in front of the eye: held up for loading, the close-up of the spinning cylinder, aiming at the players
const LOAD = { pos: [0.035, -0.045, -0.27], rot: [0.6, -0.25, -0.35] }, CLOSE = { pos: [0.032, -0.03, -0.205], rot: [0.62, -0.2, -0.38] }, AIM = { pos: [0.03, -0.195, -0.47], rot: [0, 0, 0.05] };

export function createRoulette(A) {
  const { Sfx, cam, toon, gun } = A, root = document.querySelector('#roul'), cv = root.querySelector('canvas'), c = cv.getContext('2d'), $ = q => root.querySelector(q);
  let run = 0, raf = 0, W = 0, H = 0, D = 1, ph = '', t0 = 0, last = 0, tm = [], n = 1, folk = [], ids = 0, seenAt = 0, looked = 0, slots = [], turn = 0, target = null, trig = null, lost = 0, aim = { x: 0, y: 0 }, L = null, S = null, pops = [], shake = 0, flash = 0, kick = 0, shots = [], hit = null, drama = 1, rounds = 0, still = null;
  try { n = clamp(Number(localStorage.getItem('yg-roulette')) || 1, 1, 3); } catch (e) { /* private mode */ }
  const now = () => performance.now(), later = (f, s) => { const r = run; tm.push(setTimeout(() => { if (r === run) f(); }, s * 1000)); }, U = () => Math.min(W, H) / 390, el = () => still ?? (now() - t0) / 1000;
  function size() { D = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * D; cv.height = H * D; }
  const set = p => { ph = p; t0 = now(); root.dataset.ph = p; }, quiet = () => { tm.forEach(clearTimeout); tm = []; };
  const pop = (txt, x, y, s, o = {}) => pops.push({ txt, x, y, s, t: 0, life: 0.9, rot: rnd(-0.1, 0.1), ...o });
  // the camera picture fills the screen, mirrored
  const fit = () => { const vw = cam.videoWidth || 9, vh = cam.videoHeight || 16, k = Math.max(W / vw, H / vh); return { vw, vh, k, ox: (W - vw * k) / 2, oy: (H - vh * k) / 2 }; };
  const X = x => { const f = fit(); return W - (f.ox + x * f.vw * f.k); }, Y = y => { const f = fit(); return f.oy + y * f.vh * f.k; };
  // heads: measured, or where they must be on top of the outline
  const headOf = b => { if (b.head) return { ...b.head }; const f = fit(), r = Math.min(b.w * f.vw * 0.3, b.h * f.vh * 0.12) / f.vh; return { x: b.x + b.w / 2, y: b.y + r * 1.15, r }; };
  const spot = p => { const f = fit(); return { x: X(p.head.x), y: Y(p.head.y), r: clamp(p.head.r * f.vh * f.k, 16 * U(), Math.min(W, H) * 0.23) }; };

  // ---------------- who is there: the same person keeps the same number while they move about
  function watch(list, t) {
    const free = new Set(folk);
    for (const b of list) {
      const m = b.x + b.w / 2, f = b.y; if (m < 0.01 || m > 0.99) continue; const s = X(m); if (s < -10 || s > W + 10) continue;        // outside the part of the picture that is on the screen
      let best = null, d0 = Math.max(b.w * 0.75, 0.07); for (const p of free) { const d = Math.hypot(p.b.x + p.b.w / 2 - m, (p.b.y - f) * 0.6); if (d < d0) { d0 = d; best = p; } }
      if (!best) folk.push(best = { id: ++ids, b, head: headOf(b), n: 0, born: t }); else free.delete(best);
      const h = headOf(b), k = clamp(0.35 + Math.hypot(h.x - best.head.x, h.y - best.head.y) * 7, 0, 1); best.b = b; best.head = { x: lerp(best.head.x, h.x, k), y: lerp(best.head.y, h.y, k), r: lerp(best.head.r, h.r, 0.3) }; best.at = t; best.n++;
    }
    folk = folk.filter(p => t - p.at < 1500);
  }
  const here = () => folk.filter(p => p.n > 2 || now() - p.born > 400);

  // ---------------- the round
  function setup() { quiet(); set('setup'); shots = []; hit = null; pops = []; $('.tr-set').classList.remove('hidden'); $('.tr-end').classList.add('hidden'); root.querySelectorAll('[data-n]').forEach(b => b.classList.toggle('on', Number(b.dataset.n) === n)); }
  function begin() {
    quiet(); $('.tr-set').classList.add('hidden'); $('.tr-end').classList.add('hidden'); A.medal('roul1'); rounds++; shots = []; hit = target = null; pops = []; turn = 0;
    // which of the six chambers are loaded is drawn here, once; the trigger then goes through them in order
    slots = Array(6).fill(false); for (let i = 0; i < n;) { const q = Math.random() * 6 | 0; if (!slots[q]) { slots[q] = true; i++; } }
    // times of the loading scene
    const b0 = 0.95, b = Array.from({ length: n }, (_, i) => b0 + i * 0.68), end = b0 + (n - 1) * 0.68 + 1.02; L = { b, end, spin: end + 0.2, shut: end + 0.2 + SPIN * 0.72, over: end + 0.2 + SPIN + 0.1 }; set('load');
    Sfx.whoosh(1); later(() => Sfx.whoosh(0.8), 0.25); later(() => { Sfx.cock(); shake = 5; pop('철컥', W * 0.3, H * 0.3, 34 * U(), { col: '#cfd6ff' }); }, 0.66);
    b.forEach((t, i) => { const fast = i ? 0.68 : 1; later(() => Sfx.whoosh(0.45), t + 0.05); later(() => Sfx.ui(2600), t + 0.3 * fast); later(() => { Sfx.clank(1); Sfx.ram(i); shake = 7; pop('착!', W * 0.24, H * 0.36, 52 * U(), { col: '#ffb21a', hot: '#fff', life: 0.6 }); }, t + 0.84 * fast); });
    later(() => { Sfx.whoosh(1); Sfx.wheel(SPIN); shake = 8; const wide = W > H; pop('촤라라라락!!', W * (wide ? 0.23 : 0.5), H * (wide ? 0.42 : 0.17), Math.min(66 * U(), W * (wide ? 0.075 : 0.15)), { col: '#ffd91a', hot: '#fff', life: SPIN * 0.7, jit: 5 }); }, L.spin);
    later(() => { Sfx.breech(); shake = 16; flash = 0.5; pop('철컹!!', W * 0.5, H * 0.3, 74 * U(), { col: '#ff7a00', hot: '#ffd91a', life: 0.75 }); }, L.shut); later(() => Sfx.whoosh(1), L.shut + 0.12); later(next, L.over);
  }
  const left = () => 6 - turn, loaded = () => slots.slice(turn).filter(Boolean).length;
  // the phone is in somebody's hands: the gun looks at the face nearest to it, the trigger is theirs
  const byId = id => folk.find(p => p.id === id), STAND = { id: 0, head: { x: 0.5, y: 0.42, r: 0.13 } };
  function near() { let b = null, k = 0; for (const p of here()) { const v = p.head.r * (target && p.id === target.id ? 1.3 : 1) * (1.2 - Math.abs(p.head.x - 0.5)); if (v > k) { k = v; b = p; } } return b; }
  function next() { target = null; lost = now(); set('turn'); if (turn) Sfx.say('ru_next'); else Sfx.say('ru_who'); }
  const ready = () => ph === 'turn' && el() > (turn ? 1 : 0.4) && (target || now() - lost > 4000);        // no face for a long time (dark room): the trigger works all the same
  function dread() { target = target || STAND; set('dread'); drama = rnd(1.3, 2.6) + Math.min(0.8, turn * 0.16) + (loaded() === left() ? 0.7 : 0); Sfx.cock(); for (let t = 0.3; t < drama - 0.15; t += 0.62) later(() => { Sfx.duelBeat(0.9); shake = Math.max(shake, 3); }, t); }
  function runaway() { quiet(); set('run'); Sfx.interrupt(); Sfx.say('ru_run'); later(next, 1.5); }
  function pull() {
    quiet(); const p = spot(target); if (slots[turn]) { turn++; bang(p); return; }
    turn++; set('safe'); Sfx.empty(); kick = 0.25; shake = 4; pop('찰칵', W * 0.5, H * 0.62, 56 * U(), { col: '#cfd6ff', hot: '#fff', life: 0.55 });
    later(() => { if (Math.random() < 0.6) Sfx.say('ru_safe'); else Sfx.ui(1760); }, 0.45); later(next, 2);
  }
  function bang(p) {
    set('face'); hit = p; Sfx.magnum(); later(() => Sfx.bigExplode(), 0.06); shake = 34; flash = 1; kick = 1; pops = []; pop('타앙!!', W * 0.5, H * 0.24, Math.min(120 * U(), W * 0.27), { col: '#ff1f45', hot: '#ffd91a', life: 0.95, jit: 6 });
    shots = [photo()]; for (const t of [0.42, 1.05]) later(() => { const s = photo(); if (s) shots.push(s); }, t);
    later(() => Sfx.say('ru_hit'), 0.95); later(() => { Sfx.duelWin(); }, 1.5); later(() => $('.tr-end').classList.remove('hidden'), 5.5);
  }
  // the face of the one who was hit, straight from the camera, printed like the rest of the comic
  function photo() {
    const q = byId(target.id) || target, f = fit(), h = q.head, ar = W > H ? 1.35 : clamp(W / (H * 0.5), 0.8, 1.1), hx = h.x * f.vw, near = Math.min(hx, f.vw - hx), r = h.r * f.vh, wp = clamp(Math.min(r * 3.7 * ar, Math.max(near * 2.3, r * 2.7)), 40, Math.min(f.vw, f.vh * ar)), hp = wp / ar, s = document.createElement('canvas'); s.width = Math.round(Math.min(720, wp * 2)); s.height = Math.round(s.width * hp / wp);
    const x = s.getContext('2d'), sx = clamp(hx - wp / 2, 0, f.vw - wp), sy = clamp(h.y * f.vh - hp * 0.47, 0, f.vh - hp); x.translate(s.width, 0); x.scale(-1, 1); x.imageSmoothingQuality = 'high'; try { x.drawImage(cam, sx, sy, wp, hp, 0, 0, s.width, s.height); } catch (e) { return shots[0] || null; }
    const o = toon.still(s, 560, Math.round(560 * hp / wp)) || s; o.fx = 1 - (hx - sx) / wp; o.fy = (h.y * f.vh - sy) / hp; return o;
  }

  // ---------------- the gun of this moment
  function actor(t) {
    const q = A.quality(), u = U(), e = el(), port = W < H, s = { q, caps: [], crane: 0, cyl: 0, hammer: 0, bullets: [], hand: null };
    if (ph === 'load') {
      const intro = ez(seg(e, 0, 0.62)), near = eio(seg(e, L.end - 0.15, L.end + 0.35)), x = seg(e, L.spin, L.spin + SPIN), go = eio(seg(e, L.shut + 0.1, L.shut + 0.55)), shut = ein(seg(e, L.shut - 0.09, L.shut));
      let pos = mix(LOAD.pos, CLOSE.pos, near), rot = mix(LOAD.rot, CLOSE.rot, near); pos = [pos[0], pos[1] - (1 - intro) * 0.5, pos[2]]; rot = [rot[0] - (1 - intro) * TAU, rot[1], rot[2] + 0.35 * Math.sin(seg(e, L.shut - 0.16, L.shut + 0.1) * Math.PI)];
      s.crane = ez(seg(e, 0.62, 0.78)) * (1 - shut); s.spin = x > 0 && x < 1 ? (1 - x) ** 1.4 : 0;
      // a cartridge tumbles in, hangs for a moment, lines up and is rammed home; the cylinder then turns on by one
      s.cyl = 0.35; L.b.forEach((b, i) => {
        const f = i ? 0.68 : 1, k = (e - b) / f; if (k >= 0.84) s.caps[i] = true; s.cyl += STEP * eio((k - 0.9) / 0.1) * (i < L.b.length - 1 ? 1 : 0);
        if (k > 0 && k < 0.84) { const a = ez(k / 0.36), r = ein((k - 0.66) / 0.18), z = lerp(lerp(0.13, 0.062, eio((k - 0.3) / 0.34)), 0.0, r); s.bullets.push({ i, off: [lerp(-0.13, 0, a), lerp(0.16, 0, a) + 0.012 * Math.sin(k * 9) * (1 - eio((k - 0.4) / 0.2)), z], rot: [(1 - ez(k / 0.6)) * -TAU * 2.2, (1 - eio(k / 0.55)) * 1.4, 0], k: lerp(1.5, 1, eio((k - 0.3) / 0.36)) }); s.shine = k > 0.28 && k < 0.64 ? Math.sin((k - 0.28) / 0.36 * Math.PI) : s.shine; }
      });
      s.bullets.length = Math.min(3, s.bullets.length); s.cyl -= TAU * TURNS * (1 - (1 - x) ** 2.4);
      // the left hand comes up from below and slaps the cylinder round
      const hv = seg(e, L.end - 0.12, L.spin + 0.3); if (hv > 0 && hv < 1) { const a = eio(hv / 0.45), b = ez((hv - 0.45) / 0.55); s.hand = { p: [lerp(-0.2, -0.105, a) - 0.06 * b, lerp(-0.2, -0.06, a) + 0.22 * b, -0.07], r: [0.15 * b, 0, -0.25 * a - 0.7 * b] }; }
      const kk = kick * 0.1; s.pos = mix(pos, AIM.pos, go); s.rot = mix(rot, AIM.rot, go); s.rot[0] += kk; s.look = { x: aim.x, y: aim.y, k: go }; if (e < 0.7 || port) { /* the same pose for both */ } if (!port) s.fov = lerp(40, 46, go);
    } else {
      const press = ph === 'dread' ? ez(seg(e, 0, 0.16)) : 0; s.caps = [1, 1, 1, 1, 1, 1]; s.hammer = press; s.cyl = -STEP * (turn + press); const sway = Math.sin(t * 1.7) * 0.004, tense = ph === 'dread' ? seg(e, 0.2, drama) : 0;
      s.pos = [AIM.pos[0] + sway, AIM.pos[1] + Math.sin(t * 2.3) * 0.003 - (ph === 'face' ? 0.9 * ein(seg(e, 0.35, 0.8)) : 0), AIM.pos[2] + kick * 0.1 - tense * 0.05]; s.rot = [0, 0, AIM.rot[2]]; s.look = { x: aim.x, y: aim.y - kick * H * 0.5, k: 1 }; s.flash = ph === 'face' ? Math.max(0, 1 - e * 7) : 0;
    }
    return s;
  }
  // phones without 3D: the cylinder alone, drawn flat
  function flat(s) {
    const u = U(), R = 92 * u, x = W / 2, y = H * 0.44; if (ph !== 'load') return { muzzle: { x: W / 2, y: H * 0.86 } }; c.beginPath(); c.arc(x, y, R, 0, TAU); K.inkFill(c, '#4a5fb8', 5 * u);
    for (let i = 0; i < 6; i++) { const a = -(Math.PI / 2 + i * STEP + s.cyl), px = x + Math.cos(a) * R * 0.6, py = y + Math.sin(a) * R * 0.6; c.beginPath(); c.arc(px, py, R * 0.22, 0, TAU); K.inkFill(c, s.caps[i] ? '#ffb21a' : K.INK, 3 * u); if (s.caps[i]) { c.beginPath(); c.arc(px, py, R * 0.08, 0, TAU); c.fillStyle = K.INK; c.fill(); } }
    return { muzzle: { x, y }, face: { x, y }, r: R };
  }

  // ---------------- drawing
  function chance(u, land) {
    const r = 25 * u, x = W - r - 28 * u, y = r + 30 * u, k = loaded(), m = left(); c.beginPath(); c.arc(x, y, r * 1.12, 0, TAU); K.inkFill(c, '#4a5fb8', 3.4 * u);
    for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * STEP, px = x + Math.cos(a) * r * 0.66, py = y + Math.sin(a) * r * 0.66, used = i < turn; c.beginPath(); c.arc(px, py, r * 0.25, 0, TAU); K.inkFill(c, used ? '#5c566b' : '#ffb21a', 1.8 * u); if (used) { c.beginPath(); const q = r * 0.16; c.moveTo(px - q, py - q); c.lineTo(px + q, py + q); c.moveTo(px + q, py - q); c.lineTo(px - q, py + q); c.strokeStyle = '#fff'; c.lineWidth = 2.2 * u; c.stroke(); } }
    if (m > 0) K.tag(c, k === m ? '이번엔 무조건!' : `걸릴 확률 ${m}분의 ${k}`, W - 24 * u, y + r * 1.12 + 19 * u, { size: Math.round((k === m ? 19 : 16) * u), col: k === m ? '#fff' : K.INK, bg: k === m ? '#ff1f45' : '#ffd91a', edge: K.INK, align: 'right' });
  }
  function sight(x, y, r, tense, tick, u) {
    const q = r * lerp(2.1, 1.25, tense), a = now() / 700; for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(x, y, q, a + i * TAU / 4 + 0.22, a + (i + 1) * TAU / 4 - 0.22); K.inkStroke(c, '#ff1f45', 6 * u, 3 * u); } c.beginPath(); for (let i = 0; i < 4; i++) { const b = i * TAU / 4, s = Math.sin(b), o = Math.cos(b); K.taperPath(c, x + o * q * 1.42, y + s * q * 1.42, x + o * q * 0.72, y + s * q * 0.72, 9 * u, 2); } K.inkFill(c, '#fff', 2.4 * u);
  }
  function face(e, u, tick, land) {
    const inn = ez(seg(e, 0.55, 0.75)); if (inn <= 0) return; const ph0 = land ? H * 0.8 : H * 0.51, y = land ? H * 0.08 : H * 0.165, sl = ph0 * 0.07, dx = (1 - inn) * -W * 1.2, w = land ? W * 0.62 : W, x0 = land ? -30 : -30;
    const box = o => { c.beginPath(); c.moveTo(x0 + dx, y + sl - o); c.lineTo(x0 + dx + w + 60 + (land ? o - sl : 0), y - o); c.lineTo(x0 + dx + w + (land ? 10 + o : 60), y + ph0 - sl + o); c.lineTo(x0 + dx, y + ph0 + o); c.closePath(); };
    // the page behind it: rays of the cover, then the picture
    c.save(); c.globalAlpha = inn; c.fillStyle = '#ffb400'; c.fillRect(0, 0, W, H); c.fillStyle = '#ffd91a'; c.beginPath(); const cx = land ? W * 0.31 : W / 2, cy = y + ph0 / 2, R = Math.hypot(W, H); for (let i = 0; i < 16; i++) { const a = i / 16 * TAU + e * 0.12; c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); c.lineTo(cx + Math.cos(a + TAU / 32) * R, cy + Math.sin(a + TAU / 32) * R); } c.fill(); c.restore();
    box(13 * u); c.fillStyle = K.INK; c.fill(); box(7 * u); c.fillStyle = '#fff'; c.fill(); box(0); c.save(); c.clip();
    // three moments, one after the other: hit, a blink later, a second later
    const list = shots.filter(Boolean), hold = 1.9, st = Math.max(0, e - 1.7), i = list.length > 1 ? Math.floor(st / hold) % list.length : 0, im = list[i], ft = list.length > 1 && st ? st % hold : e - 0.55;
    if (im) { const beat = 1.03 + 0.05 * Math.min(1, ft / hold) + 0.12 * Math.max(0, 1 - ft / 0.12), z = Math.max((w + 40) / im.width, ph0 / im.height) * beat; const px = Math.max(0, (im.width * z - w - 24) / 2), py = Math.max(0, (im.height * z - ph0 - 16) / 2); c.save(); c.translate(cx + dx + clamp((0.5 - im.fx) * im.width * z, -px, px), y + ph0 / 2 + clamp((0.47 - im.fy) * im.height * z, -py, py)); c.rotate(Math.sin(e * 1.3) * 0.012); c.drawImage(im, -im.width * z / 2, -im.height * z / 2, im.width * z, im.height * z); c.restore(); }
    c.save(); c.translate(dx, 0); K.focusLines(c, land ? w : W, H, { k: 1, seed: tick % 5, n: 50, r0: 0.62, cx, cy, w: 1.2 }); c.restore(); c.restore(); box(0); c.strokeStyle = K.INK; c.lineWidth = 5 * u; c.stroke();
    // confetti, the verdict and the little strip of the other moments
    for (let j = 0; j < 40; j++) { const q = (K.hash(j) + e * (0.16 + K.hash(j + 50) * 0.2)) % 1; c.save(); c.translate(K.hash(j + 9) * W, q * H * 1.1 - 20); c.rotate(e * 5 + j); c.fillStyle = ['#ff1f45', '#fff', '#7dff2e', '#34d6ff', '#7a3df0'][j % 5]; c.fillRect(-6 * u, -4 * u, 12 * u, 8 * u); c.restore(); }
    const k = seg(e, 0.9, 1.08); if (k) K.letter(c, '당첨!!', land ? W * 0.8 : W / 2 + (K.hash(tick) - 0.5) * 4, land ? H * 0.26 : y + ph0 + 8 * u, (land ? 66 : 96) * u * (1.7 - 0.7 * ez(k)), { col: '#ff1f45', hot: '#ffd91a', rot: -0.07 });
    if (list.length > 1 && e > 1.7) list.forEach((s, j) => { const h = (land ? 62 : 70) * u, hw = h * 1.12, x = (land ? W * 0.8 : W / 2) + (j - (list.length - 1) / 2) * (hw + 12 * u), yy = land ? H * 0.5 : y - h * 0.62; if (!land && y < h * 1.2) return; c.save(); c.translate(x, yy); c.rotate((j - 1) * 0.05); const on = j === i; c.fillStyle = K.INK; c.fillRect(-hw / 2 - 5 * u, -h / 2 - 5 * u, hw + 10 * u, h + 10 * u); c.fillStyle = on ? '#ff1f45' : '#fff'; c.fillRect(-hw / 2 - 2.5 * u, -h / 2 - 2.5 * u, hw + 5 * u, h + 5 * u); c.drawImage(s, -hw / 2, -h / 2, hw, h); c.restore(); });
  }
  function draw(dt, t) {
    c.setTransform(D, 0, 0, D, 0, 0); c.clearRect(0, 0, W, H); const u = U(), tick = K.twos(t), e = el(), land = W > H; shake *= Math.exp(-dt * 9); kick *= Math.exp(-dt * (ph === 'face' ? 5 : 12)); flash = Math.max(0, flash - dt * 4.5);
    c.save(); if (shake > 0.3) c.translate((K.hash(tick * 3) - 0.5) * shake * u, (K.hash(tick * 7) - 0.5) * shake * u);
    const people = here(), tense = ph === 'dread' ? eio(e / drama) : 0;
    // the frame of the page
    const col = ph === 'dread' || ph === 'face' ? '#ff1f45' : ph === 'safe' ? '#7dff2e' : '#ffd91a', b = 11 * u;
    if (ph === 'load') { const k = seg(e, 0, 0.3) * (1 - seg(e, L.shut + 0.2, L.over)); c.fillStyle = `rgba(20,12,40,${0.62 * k})`; c.fillRect(-40, -40, W + 80, H + 80); c.fillStyle = K.screentone(c, `rgba(255,217,26,${(0.2 * k).toFixed(2)})`, 9, 0.22); c.fillRect(-40, -40, W + 80, H + 80); }
    if (ph === 'dread') { const p = target && spot(target); c.save(); c.beginPath(); c.rect(-40, -40, W + 80, H + 80); if (p) c.arc(p.x, p.y, p.r * lerp(5, 2, tense), 0, TAU, true); c.fillStyle = `rgba(20,8,30,${0.62 * Math.min(1, e * 4)})`; c.fill('evenodd'); c.restore(); }
    if (ph === 'setup') for (const p of people) { const q = spot(p); c.beginPath(); c.arc(q.x, q.y, q.r * 1.5, 0, TAU); K.inkStroke(c, '#7dff2e', 4.5 * u, 2.6 * u); }
    if ((ph === 'dread' || ph === 'safe') && target) { const q = spot(target); if (ph === 'dread') { K.focusLines(c, W, H, { k: 0.75 + 0.25 * tense, seed: tick % 4, n: 48, r0: 0.5, cx: q.x, cy: q.y, w: 1.3, cols: [K.INK, '#ff1f45'] }); sight(q.x, q.y, q.r, tense, tick, u); } else if (e > 0.42) { const sx = clamp(q.x, 122 * u, W - 122 * u), sy = Math.max(152 * u, q.y - q.r * 2.1); K.burst(c, sx, sy, 92 * u * ez((e - 0.42) / 0.2), '125,255,46', { seed: tick % 3, n: 9, inner: 0.5 }); K.letter(c, '살았다!!', sx, sy, 50 * u * (1.5 - 0.5 * ez((e - 0.42) / 0.16)), { col: '#7dff2e', hot: '#fff', rot: -0.06 }); } }
    if (ph === 'turn' && target) { const p = spot(target); sight(p.x, p.y, p.r, 0.12 + 0.12 * Math.sin(t * 5), tick, u); }
    // the gun and what flies around it
    let R = null; if (ph !== 'setup' && !(ph === 'face' && e > 0.9)) { const s = actor(t), aimed = ph !== 'load' || e > L.shut + 0.15; if (s.spin) spinLines(null, 0, 0, 0); R = gun.is3d ? gun.stage(c, W, H, s) : flat(s); if (s.spin && R.face) spinLines(R.face, R.r, s.spin, tick, u); if (s.shine && R.shell) { const q = R.shell, z = 46 * u * s.shine; K.burst(c, q.x, q.y, z, '255,217,26', { seed: 2, n: 4, inner: 0.2, jag: 0, rot: e * 2, hot: '#fff' }); } if (!aimed) R.muzzle = null; }
    if (ph === 'face' && e < 0.6 && R && R.muzzle && hit) { const m = R.muzzle, k = 1 - e / 0.6; if (e < 0.16) K.taper(c, m.x, m.y, hit.x, hit.y, 30 * u * k, 14 * u, tick % 2 ? '#fff' : '#ffd91a', 4 * u); if (e < 0.3) K.burst(c, m.x, m.y, 130 * u * (1 - e / 0.32), '255,120,20', { seed: tick, n: 13, inner: 0.42, hot: '#ffd91a' }); K.burst(c, hit.x, hit.y, (hit.r * 2 + 260 * u * ez(e / 0.3)) * k, '255,60,40', { seed: tick + 4, n: 16, inner: 0.55, hot: '#ffd91a' }); }
    if (ph === 'face') face(e, u, tick, land);
    if (ph !== 'face') { c.strokeStyle = K.INK; c.lineWidth = b * 2 + 8; c.strokeRect(0, 0, W, H); c.strokeStyle = col; c.lineWidth = b * 2; c.strokeRect(0, 0, W, H); }
    if (ph === 'turn' || ph === 'dread' || ph === 'safe' || ph === 'run') chance(u, land);
    const by = land ? H * 0.9 : H * 0.93, say = (txt, col = K.INK, bg = '#ffd91a', s = 21) => K.tag(c, txt, W / 2, by, { size: Math.round(s * u), col, bg, edge: K.INK, align: 'center' });
    if (ph === 'load') say(e < L.end ? `총알 ${n}발 넣는 중…` : e < L.shut ? '돌아라 돌아라~' : '자, 첫 번째 사람!'); else if (ph === 'dread') say('두근… 두근…', '#fff', '#ff1f45'); else if (ph === 'run') { K.letter(c, '도망갔다!!', W / 2, H * 0.4, 62 * u, { col: '#ff7a00', hot: '#ffd91a', rot: -0.05 }); say('딱 걸렸어요. 다시 당겨요'); }
    if (ph === 'safe' && e > 0.7) say('옆 사람에게 폰을 넘겨요!', K.INK, '#7dff2e');
    if (ph === 'turn') { const y = land ? H * 0.3 : Math.max(118 * u, H * 0.16), x = land ? W * 0.2 : W / 2; if (turn && e < 1) K.letter(c, '다음 사람!!', x, y + 26 * u, 58 * u * (1.4 - 0.4 * ez(e / 0.18)), { col: '#ffd91a', hot: '#fff', rot: -0.05 }); else K.tag(c, target ? '방아쇠를 당겨요!' : '셀카처럼 내 얼굴을 비춰요', x, y + 22 * u, { size: Math.round(21 * u), col: target ? K.INK : '#fff', bg: target ? '#ffd91a' : '#ff1f45', edge: K.INK, align: 'center' }); }
    for (const p of pops) { p.t += dt; const k = p.t / p.life; if (k < 1) K.letter(c, p.txt, p.x + (p.jit ? (K.hash(tick + 3) - 0.5) * p.jit * 2 : 0), p.y + (p.jit ? (K.hash(tick + 8) - 0.5) * p.jit * 2 : 0), p.s * K.popK(k), { col: p.col, hot: p.hot, rot: p.rot }); } pops = pops.filter(p => p.t < p.life);
    c.restore(); if (flash > 0) { c.fillStyle = `rgba(255,250,235,${Math.min(0.85, flash * 0.9)})`; c.fillRect(0, 0, W, H); }
  }
  // speed lines hugging the rim of the spinning cylinder, and sparks thrown off it
  function spinLines(q, r, v, tick, u) {
    if (!q) return; for (let i = 0; i < 7; i++) { const a = -tick * 1.9 + i * TAU / 7, len = (0.35 + 0.5 * K.hash(i + tick)) * v; if (len < 0.05) continue; c.beginPath(); c.arc(q.x, q.y, r * (1.12 + 0.34 * K.hash(i * 3 + tick)), a, a + len * 1.5); K.inkStroke(c, i % 3 ? '#fff' : '#ffd91a', (2 + 5 * v) * u, 2 * u); }
    c.beginPath(); for (let i = 0; i < 10 * v; i++) { const a = K.hash(i + tick * 5) * TAU, d = r * (1.2 + K.hash(i * 7 + tick) * 0.9); K.taperPath(c, q.x + Math.cos(a) * d, q.y + Math.sin(a) * d, q.x + Math.cos(a - 0.35) * (d + 34 * u), q.y + Math.sin(a - 0.35) * (d + 34 * u), 7 * u, 1.3); } K.inkFill(c, '#ffb21a', 1.7 * u);
  }

  function loop(m) {
    raf = requestAnimationFrame(loop); const dt = clamp((m - last) / 1000, 0, 0.1); if (dt < 0.012) return; last = m; if (W !== innerWidth || H !== innerHeight) size();
    if (toon.on) toon.render(cam, W, H, dt, '', A.quality());
    const st = window.__fakeFolk ? { t: m, boxes: window.__fakeFolk } : A.detect(cam, m); if (st.boxes && st.t !== seenAt) { seenAt = st.t; looked = m; watch(st.boxes, m); }
    if (ph === 'turn') { const p = near(); if (p) { target = p; lost = m; } else if (target && !byId(target.id)) { target = null; lost = m; } }
    if (trig !== !!ready()) { trig = !!ready(); $('.rl-pull').classList.toggle('hidden', !trig); }
    if (ph === 'dread') {
      // gone from newer pictures = ran away. Missing only at the last moment: hold the shot until that is clear. A slow phone that has no newer picture yet is not running
      const p = target.id ? byId(target.id) : target; if (!p || (p.id && looked - p.at > 900)) runaway(); else if (el() > drama && (!p.id || looked - p.at < 100 || el() > drama + 3)) pull();
    }
    // where the barrel points: at the face under the sight
    const q = ph === 'load' ? near() : target; let to = { x: W / 2, y: H * 0.4 }; if (q && ph !== 'face') to = spot(q); else if (hit) to = hit; const k = 1 - Math.exp(-dt * 12); if (!aim.x) aim = { x: to.x, y: to.y }; aim.x += (to.x - aim.x) * k; aim.y += (to.y - aim.y) * k;
    draw(dt, m / 1000);
  }
  root.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.n) { n = Number(b.dataset.n); try { localStorage.setItem('yg-roulette', n); } catch (x) { /* private mode */ } Sfx.ui(1300); root.querySelectorAll('[data-n]').forEach(q => q.classList.toggle('on', q === b)); } else if (b.dataset.k === 'pull') { if (ready()) dread(); } else if (b.dataset.k === 'go') { Sfx.init(); begin(); } else if (b.dataset.k === 'set') setup(); else if (b.dataset.k === 'exit') A.title(); });
  return {
    get s() { return { ph, e: el(), turn, slots, n, folk: folk.map(p => ({ id: p.id, head: p.head })), target: target && target.id, shots: shots.map(s => s && [s.width, s.height]), L, drama, rounds, trig }; }, set slots(v) { slots = v; }, set still(v) { quiet(); still = v; }, photo: i => shots[i],
    start() { run++; root.classList.remove('hidden'); size(); last = now(); folk = []; trig = null; aim = { x: 0, y: 0 }; if (document.fonts) document.fonts.load(`400 40px ${K.F_KR}`, '철컥착촤라락철컹찰칵살았다도망갔타앙당첨다음사람!').catch(() => {}); Sfx.loadLines(['ru_who', 'ru_next', 'ru_safe', 'ru_hit', 'ru_run']); setup(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); },
    stop() { run++; cancelAnimationFrame(raf); quiet(); ph = ''; shots = []; root.classList.add('hidden'); if (gun.unstage) gun.unstage(A.weapon()); },
  };
}
