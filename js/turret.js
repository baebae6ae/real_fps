// 멈춰! 포탑: red light, green light with the phone as the tagger. It stands at the far end with its FRONT camera on the
// players. While it calls out the phrase they may walk; when its eye opens, whoever still moves gets shot (with a photo as
// proof) and walks back to the start. First hand on the screen wins. Everything is worked out on the phone.
import * as K from './comic.js';
const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), pick = a => a[Math.random() * a.length | 0];
// share of a person's area that may change, ms before the eye counts, samples in a row
export const LEVEL = { easy: { name: '살살', lim: 0.15, grace: 650, need: 4 }, mid: { name: '보통', lim: 0.09, grace: 450, need: 3 }, hard: { name: '매섭게', lim: 0.055, grace: 320, need: 3 } };

// ---------------- movement: small grey pictures, compared inside the outline of every person
export function createEye() {
  const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true }); let gw = 0, gh = 0, hist = [], noise = 3, sus = [];
  const E = {
    get size() { return [gw, gh]; }, get noise() { return noise; }, map: null,
    reset() { hist = []; sus = []; E.map = null; },
    grab(video) {
      const vw = video.videoWidth || video.width, vh = video.videoHeight || video.height; if (!vw) return null; const k = 64 / Math.min(vw, vh), w = Math.round(vw * k), h = Math.round(vh * k); if (w !== gw || h !== gh) { gw = w; gh = h; cv.width = w * 2; cv.height = h * 2; hist = []; }
      cx.drawImage(video, 0, 0, w * 2, h * 2); const d = cx.getImageData(0, 0, w * 2, h * 2).data, g = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const o = ((y * 2 + j) * w * 2 + x * 2 + i) * 4; s += d[o] * 0.3 + d[o + 1] * 0.59 + d[o + 2] * 0.11; } g[y * w + x] = s / 4; }
      return g;
    },
    // one look. boxes: people in 0..1 of the picture. Returns the list with how much each moved; `quiet` only learns the noise
    look(video, boxes, t, lim) {
      const g = E.grab(video); if (!g) return { list: [], shake: false }; hist.push({ t, g }); while (hist.length > 2 && t - hist[1].t > 230) hist.shift(); const ref = hist[0].g; if (hist[0] === hist.at(-1)) return { list: [], shake: false };
      const n = g.length, dif = new Float32Array(n); let mean = 0; for (let i = 0; i < n; i++) mean += g[i] - ref[i]; mean /= n;        // the camera adjusting its brightness is no movement
      let small = 0, cnt = 0; for (let i = 0; i < n; i++) { const v = Math.abs(g[i] - ref[i] - mean); dif[i] = v; if (v < 12) { small += v; cnt++; } } if (cnt) noise += (small / cnt - noise) * 0.1;
      const thr = clamp(noise * 5, 13, 30), hot = new Uint8Array(n); let all = 0; for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) { const i = y * gw + x; if (dif[i] > thr && (dif[i - 1] > thr || dif[i + 1] > thr || dif[i - gw] > thr || dif[i + gw] > thr)) { hot[i] = 1; all++; } }
      E.map = hot; if (all > n * 0.6) { hist = [hist.at(-1)]; return { list: [], shake: true }; }                                       // everything moves: somebody bumped the phone
      let list = boxes.map(b => { const x0 = clamp(Math.floor((b.x - b.w * 0.08) * gw), 0, gw - 1), x1 = clamp(Math.ceil((b.x + b.w * 1.08) * gw), 1, gw), y0 = clamp(Math.floor((b.y - b.h * 0.04) * gh), 0, gh - 1), y1 = clamp(Math.ceil((b.y + b.h * 1.02) * gh), 1, gh); let c = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) c += hot[y * gw + x]; const area = Math.max(30, (x1 - x0) * (y1 - y0)); return { b, k: c / area, c }; });
      // nobody recognised at all (dark room, odd poses): judge the moving spot itself
      if (!boxes.length && all > n * 0.012) { let a = gw, b = 0, c = gh, d = 0; for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (hot[y * gw + x]) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); } list = [{ b: { x: a / gw, y: c / gh, w: (b - a + 1) / gw, h: (d - c + 1) / gh }, k: all / n * 4, c: all }]; }
      const near = (p, q) => Math.abs(p.x + p.w / 2 - q.x - q.w / 2) < Math.max(p.w, q.w) * 0.6 && Math.abs(p.y + p.h / 2 - q.y - q.h / 2) < Math.max(p.h, q.h) * 0.5, seen = new Set();
      for (const q of list) { let s = sus.find(z => !seen.has(z) && near(z.b, q.b)); if (!s) sus.push(s = { n: 0, b: q.b }); seen.add(s); s.b = q.b; s.n = q.k > lim && q.c >= 4 ? s.n + 1 : Math.max(0, s.n - 1); q.n = s.n; } sus = sus.filter(z => seen.has(z)); return { list, shake: false };
    },
  };
  return E;
}

export function createTurret(A) {
  const { Sfx, cam, toon } = A, root = document.querySelector('#turret'), cv = root.querySelector('canvas'), c = cv.getContext('2d'), $ = q => root.querySelector(q), eye = createEye();
  let run = 0, raf = 0, W = 0, H = 0, D = 1, ph = '', t0 = 0, end = 0, last = 0, lvl = 'mid', left = 0, turns = 0, caught = 0, say = null, open = 0, aim = 0, boxes = [], lastLook = 0, look = { list: [] }, proof = [], win = null, stop = { t: 0 }, tm = [], beam = 0, over = null, shakeT = 0;
  try { lvl = LEVEL[localStorage.getItem('yg-turret')] ? localStorage.getItem('yg-turret') : 'mid'; } catch (e) { /* private mode */ }
  const now = () => performance.now(), later = (f, ms) => { const r = run; tm.push(setTimeout(() => { if (r === run) f(); }, ms)); }, U = () => Math.min(W, H) / 390;
  function size() { D = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * D; cv.height = H * D; }
  const set = p => { ph = p; t0 = now(); root.dataset.ph = p; };
  // where a spot of the camera picture is on the (mirrored, filled) screen
  const map = b => { const vw = cam.videoWidth || 9, vh = cam.videoHeight || 16, k = Math.max(W / vw, H / vh), ox = (W - vw * k) / 2, oy = (H - vh * k) / 2; return { x: W - (ox + (b.x + b.w) * vw * k), y: oy + b.y * vh * k, w: b.w * vw * k, h: b.h * vh * k }; };

  function setup() { set('setup'); tm.forEach(clearTimeout); tm = []; win = over = null; proof = []; $('.tr-set').classList.remove('hidden'); $('.tr-end').classList.add('hidden'); root.querySelectorAll('[data-lv]').forEach(b => b.classList.toggle('on', b.dataset.lv === lvl)); }
  function begin() { $('.tr-set').classList.add('hidden'); $('.tr-end').classList.add('hidden'); left = 150; turns = caught = 0; win = over = null; proof = []; A.medal('party1'); set('count'); end = now() + 9000; Sfx.say('line'); for (let i = 3; i > 0; i--) later(() => Sfx.ui(880), 9000 - i * 1000); later(() => { Sfx.say('go'); green(); }, 9000); }
  // the call: slow, normal, fast, or a false start that breaks off
  function green() {
    if (over) return; turns++; eye.reset(); look = { list: [] }; set('green'); const speed = 1 + Math.min(0.35, turns * 0.025), kind = turns < 3 ? pick(['mu1', 'mu2']) : pick(['mu1', 'mu1', 'mu2', 'mu2', 'mu3', 'fake']); let d = 0;
    if (kind === 'fake') { const a = Sfx.say('mua') || 1.1, gap = rnd(0.5, 1.4); later(() => Sfx.say('mu3', { rate: speed }), (a + gap) * 1000); d = a + gap + (Sfx.lineLen('mu3') || 1.6) / speed; say = { d, words: [[0, '무궁화'], [a * 0.55, '꽃이…'], [a + gap, '무궁화'], [a + gap + 0.5, '꽃이'], [a + gap + 0.8, '피었습니다']] }; }
    else { const r = kind === 'mu3' ? speed : rnd(0.92, 1.12) * speed; d = Sfx.say(kind, { rate: r }) || 2.2; say = { d, words: [[0, '무궁화'], [d * 0.36, '꽃이'], [d * 0.55, '피었습니다']] }; }
    later(red, d * 1000 + 40);
  }
  function red() { if (over) return; eye.reset(); set('red'); stop = { t: 0 }; Sfx.interrupt(); Sfx.lockTick(1); end = now() + LEVEL[lvl].grace + rnd(1900, 4200); }
  function shoot(list) {
    set('shot'); caught += list.length; Sfx.say(Math.random() < 0.5 ? 'moved' : 'there'); Sfx.snipe(true); later(() => Sfx.bigExplode(), 120); beam = 1;
    proof = list.slice(0, 3).map(q => ({ ...snap(q.b), at: map(q.b) })); aim = clamp((proof[0].at.x + proof[0].at.w / 2 - W / 2) / W * 1.6, -0.9, 0.9); later(green, 3400);
  }
  function snap(b, big) {
    const s = document.createElement('canvas'), w = s.width = big ? 420 : 260, h = s.height = big ? 420 : 340, x = s.getContext('2d'), vw = cam.videoWidth, vh = cam.videoHeight; let bw = Math.max(b.w * vw * 1.3, b.h * vh * 1.12 * w / h), bh = bw * h / w; const k = Math.min(1, vh / bh, vw / bw); bw *= k; bh *= k;
    const X = clamp((b.x + b.w / 2) * vw - bw / 2, 0, vw - bw), Y = clamp((b.y + b.h / 2) * vh - bh / 2, 0, vh - bh); x.translate(w, 0); x.scale(-1, 1); x.filter = 'contrast(1.35) saturate(1.5)'; x.drawImage(cam, X, Y, bw, bh, 0, 0, w, h); x.filter = 'none'; x.globalAlpha = 0.35; x.fillStyle = K.screentone(x, K.INK, 6, 0.24); x.fillRect(0, h * 0.72, w, h * 0.28); return { cv: s };
  }
  function finish(who) {
    if (over) return; tm.forEach(clearTimeout); tm = []; over = who; set('over'); proof = []; if (who === 'player') { win = snap({ x: 0, y: 0, w: 1, h: 1 }, true); Sfx.say('arrive'); Sfx.duelWin(); } else { Sfx.say('sentry'); Sfx.bigExplode(); }
    later(() => { $('.tr-end b').textContent = who === 'player' ? '누가 도착했지? 만세!' : '감시 포탑의 승리…'; $('.tr-end small').textContent = `${turns}번 외쳤고 ${caught}번 잡았어요`; $('.tr-end').classList.remove('hidden'); }, 1700);
  }

  // ---------------- drawing
  function sentry(x, y, r, t, tick) {
    const bob = Math.sin(t * 2) * r * 0.03, red = open > 0.5; c.save(); c.translate(x, y + bob); c.lineJoin = 'round';
    // arms and barrels
    for (const s of [-1, 1]) { c.save(); c.scale(s, 1); c.beginPath(); c.moveTo(r * 0.8, -r * 0.35); c.lineTo(r * 1.5, -r * 0.55); c.lineTo(r * 1.62, -r * 0.1); c.lineTo(r * 0.95, r * 0.3); c.closePath(); K.inkFill(c, '#ff7a0a', r * 0.05); c.rotate(red ? 0.05 : -0.35); c.beginPath(); c.rect(r * 1.12, -r * 0.22, r * 0.34, r * 1.1); K.inkFill(c, '#333647', r * 0.05); c.beginPath(); c.rect(r * 1.18, r * 0.8, r * 0.22, r * 0.34); K.inkFill(c, '#b4bfd2', r * 0.045); c.restore(); }
    c.beginPath(); for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + TAU / 12; c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12); } c.closePath(); K.inkFill(c, '#6d2fe0', r * 0.07);
    c.save(); c.clip(); c.fillStyle = '#9a66ff'; c.beginPath(); c.moveTo(-r * 1.2, -r * 1.2); c.lineTo(r * 0.7, -r * 1.2); c.lineTo(-r * 1.2, r * 0.5); c.fill(); c.globalAlpha = 0.35; c.fillStyle = K.screentone(c, K.INK, Math.max(6, r * 0.09), 0.28); c.fillRect(-r * 1.2, r * 0.1, r * 2.4, r * 1.2); c.restore();
    // the eye behind its two shutters
    const R = r * 0.72; c.beginPath(); c.arc(0, 0, R, 0, TAU); K.inkFill(c, '#20222f', r * 0.07); c.save(); c.beginPath(); c.arc(0, 0, R * 0.9, 0, TAU); c.clip(); c.fillStyle = '#fff'; c.fillRect(-R, -R, R * 2, R * 2); const ex = aim * R * 0.35; c.beginPath(); c.arc(ex, 0, R * 0.56, 0, TAU); K.inkFill(c, '#ff1f45', r * 0.04); K.burst(c, ex, 0, R * 0.42, '255,60,40', { seed: tick % 3, n: 12, inner: 0.7, hot: '#ffd91a' }); c.beginPath(); c.arc(ex, 0, R * 0.2, 0, TAU); c.fillStyle = K.INK; c.fill(); c.beginPath(); c.arc(ex - R * 0.16, -R * 0.2, R * 0.1, 0, TAU); c.fillStyle = '#fff'; c.fill();
    const lid = R * (1 - open); for (const s of [-1, 1]) { c.beginPath(); c.rect(-R, s < 0 ? -R : R - lid, R * 2, lid); K.inkFill(c, '#8a63d8', r * 0.04); for (let i = 1; i < 4; i++) { const yy = s * (R - lid * i / 4); c.beginPath(); c.moveTo(-R, yy); c.lineTo(R, yy); c.strokeStyle = K.INK; c.lineWidth = r * 0.025; c.stroke(); } } c.restore();
    if (red) { c.beginPath(); c.moveTo(-r * 0.78, -r * 0.86); c.lineTo(-r * 0.08, -r * 0.56); c.moveTo(r * 0.78, -r * 0.86); c.lineTo(r * 0.08, -r * 0.56); c.strokeStyle = K.INK; c.lineWidth = r * 0.15; c.lineCap = 'round'; c.stroke(); } else if (tick % 14 < 9) K.letter(c, 'Z', r * 0.98, -r * 1.02 - (tick % 14) * r * 0.03, r * 0.42, { col: '#7fe6ff', hot: '#fff', rot: 0.2 });
    c.restore();
  }
  function draw(dt, t) {
    c.setTransform(D, 0, 0, D, 0, 0); c.clearRect(0, 0, W, H); const u = U(), tick = K.twos(t), e = (now() - t0) / 1000, land = W > H, sx = land ? W * 0.2 : W / 2, sy = land ? H * 0.36 : H * 0.17, r = Math.min(W * 0.17, H * 0.11) * (land ? 1.5 : 1);
    open += ((ph === 'red' || ph === 'shot' ? 1 : 0) - open) * (1 - Math.exp(-dt * 22)); if (ph !== 'shot') aim += ((ph === 'red' ? Math.sin(e * 2.4) * 0.8 : 0) - aim) * (1 - Math.exp(-dt * 8));
    const col = ph === 'red' || ph === 'shot' ? '#ff1f45' : ph === 'green' || ph === 'over' && over === 'player' ? '#7dff2e' : '#ffd91a', b = 13 * u; c.strokeStyle = K.INK; c.lineWidth = b * 2 + 8; c.strokeRect(0, 0, W, H); c.strokeStyle = col; c.lineWidth = b * 2; c.strokeRect(0, 0, W, H);
    if (ph === 'red') { const a = aim * 0.7; c.save(); c.globalAlpha = 0.3; c.beginPath(); c.moveTo(sx + aim * r * 0.25, sy); c.lineTo(sx + Math.sin(a - 0.17) * H, sy + Math.cos(a - 0.17) * H); c.lineTo(sx + Math.sin(a + 0.17) * H, sy + Math.cos(a + 0.17) * H); c.closePath(); c.fillStyle = '#ff1f45'; c.fill(); c.restore(); }
    // everybody the eye sees, with how much they wobble
    if (ph === 'red' || ph === 'setup' || ph === 'count') for (const q of ph === 'red' ? look.list : boxes.map(z => ({ b: z, k: 0 }))) { const m = map(q.b), k = clamp(q.k / LEVEL[lvl].lim, 0, 1), L = Math.min(m.w, m.h) * 0.22, cc = ph !== 'red' ? '#7dff2e' : k > 0.7 ? '#ff1f45' : k > 0.35 ? '#ffb21a' : '#7dff2e'; c.beginPath(); for (const [x, y, dx, dy] of [[m.x, m.y, 1, 1], [m.x + m.w, m.y, -1, 1], [m.x, m.y + m.h, 1, -1], [m.x + m.w, m.y + m.h, -1, -1]]) { c.moveTo(x + dx * L, y); c.lineTo(x, y); c.lineTo(x, y + dy * L); } K.inkStroke(c, cc, 5 * u); if (ph === 'red') K.gauge(c, m.x, m.y - 17 * u, Math.max(44, m.w), 10 * u, k, cc); }
    sentry(sx, sy, r, t, tick);
    const by = land ? H * 0.78 : H * 0.86;
    if (ph === 'count') { const n = Math.ceil((end - now()) / 1000); K.letter(c, n > 3 ? '출발선으로!' : String(Math.max(1, n)), W / 2, H * 0.55, (n > 3 ? 62 : 150) * u, { col: '#ffd91a', hot: '#fff', rot: -0.05 }); if (n > 3) K.tag(c, `${n}초 뒤 시작`, W / 2, H * 0.55 + 62 * u, { size: Math.round(21 * u), col: '#fff', bg: K.INK, align: 'center' }); }
    if (ph === 'green' && say) { let w = say.words[0]; for (const q of say.words) if (e >= q[0]) w = q; const k = clamp((e - w[0]) / 0.16, 0, 1); K.letter(c, w[1], W / 2, H * 0.56, Math.min(86 * u, W * 0.86 / (w[1].length * 0.9)) * (1.35 - 0.35 * k), { col: '#7dff2e', hot: '#fff', rot: -0.05 }); K.tag(c, '지금 움직여!', W / 2, by, { size: Math.round(24 * u), col: K.INK, bg: '#7dff2e', edge: K.INK, align: 'center' }); }
    if (ph === 'red') { const k = clamp(e / 0.14, 0, 1); K.focusLines(c, W, H, { k: 0.7, seed: 3, n: 40, r0: 0.76, cols: [K.INK, '#ff1f45'], w: 1.7 }); K.letter(c, '멈춰!!', W / 2, by, 74 * u * (1.6 - 0.6 * k), { col: '#ff1f45', hot: '#fff', rot: -0.04 }); if (now() - shakeT < 700) K.tag(c, '폰이 흔들렸어요', W / 2, by - 58 * u, { size: Math.round(16 * u), col: K.INK, bg: '#fff', edge: K.INK, align: 'center' }); }
    if (ph === 'shot') {
      if (e < 0.5) for (const q of proof) { const x = q.at.x + q.at.w / 2, y = q.at.y + q.at.h * 0.4; for (const s of [-1, 1]) K.taper(c, sx + s * r * 1.3, sy + r, x, y, 13 * u, 22 * u, tick % 2 ? '#fff' : '#ff7a00', 4); K.burst(c, x, y, (70 + 160 * e) * u, '255,120,20', { seed: tick, n: 13, inner: 0.5, hot: '#ffd91a' }); }
      else { const n = proof.length, pw = land ? Math.min(W * 0.2, H * 0.4) : Math.min(W * 0.82 / n, 270 * u), phh = pw * 340 / 260, k = clamp((e - 0.5) / 0.16, 0, 1), y0 = H * (land ? 0.52 : 0.53); proof.forEach((q, i) => { const x = W * (land ? 0.6 : 0.5) + (i - (n - 1) / 2) * (pw + 10); c.save(); c.translate(x, y0 + (1 - k) * -H); c.rotate((i % 2 ? 1 : -1) * 0.045); c.fillStyle = K.INK; c.fillRect(-pw / 2 + 7, -phh / 2 + 9, pw, phh); c.fillStyle = '#fff'; c.fillRect(-pw / 2, -phh / 2, pw, phh); c.drawImage(q.cv, -pw / 2 + 8, -phh / 2 + 8, pw - 16, phh - 16); c.strokeStyle = K.INK; c.lineWidth = 5; c.strokeRect(-pw / 2, -phh / 2, pw, phh); K.tag(c, '증거 사진', -pw / 2 + 8, phh / 2 - 6, { size: Math.round(17 * u), col: '#fff', bg: '#ff1f45', edge: K.INK }); c.restore(); }); K.letter(c, '움직였다!!', W * (land ? 0.6 : 0.5), y0 - phh / 2 - (land ? 22 : 34) * u, (land ? 42 : 56) * u * k, { col: '#ffd91a', hot: '#fff', rot: -0.05 }); K.tag(c, '출발선으로 돌아가기!', W / 2, by + 14 * u, { size: Math.round(25 * u), col: '#fff', bg: '#ff1f45', edge: K.INK, align: 'center' }); }
    }
    if (ph === 'over') { const k = clamp(e / 0.2, 0, 1); K.focusLines(c, W, H, { k: 1, seed: tick % 4, n: 46, r0: 0.6, w: 2 }); if (win) { const s = Math.min(W * 0.62, H * 0.36); c.save(); c.translate(W / 2, H * 0.52); c.rotate(-0.05); c.scale(k, k); c.fillStyle = '#fff'; c.fillRect(-s / 2 - 9, -s / 2 - 9, s + 18, s + 18); c.drawImage(win.cv, -s / 2, -s / 2, s, s); c.strokeStyle = K.INK; c.lineWidth = 7; c.strokeRect(-s / 2 - 9, -s / 2 - 9, s + 18, s + 18); c.restore(); for (let i = 0; i < 46; i++) { const q = (K.hash(i) + e * (0.2 + K.hash(i + 50) * 0.25)) % 1; c.save(); c.translate(K.hash(i + 9) * W, q * H * 1.1 - 20); c.rotate(e * 5 + i); c.fillStyle = ['#ff1f45', '#ffd91a', '#7dff2e', '#34d6ff', '#fff'][i % 5]; c.fillRect(-6 * u, -4 * u, 12 * u, 8 * u); c.restore(); } } K.letter(c, win ? '도착!! 승리!' : '포탑의 승리!', W / 2, H * (win ? 0.31 : 0.45), 58 * u * k, { col: win ? '#7dff2e' : '#ff1f45', hot: '#fff', rot: -0.04 }); }
    if (ph === 'green' || ph === 'red' || ph === 'shot') { K.tag(c, `남은 시간 ${Math.ceil(left)}초`, W - 24 * u, 30 * u + b, { size: Math.round(17 * u), col: K.INK, bg: '#ffd91a', edge: K.INK, align: 'right' }); K.tag(c, `${caught}번 잡음`, W - 24 * u, 60 * u + b, { size: Math.round(15 * u), col: '#fff', bg: K.INK, align: 'right' }); if (ph === 'green') K.tag(c, '도착하면 화면 살짝 터치!', W / 2, by + 40 * u, { size: Math.round(15 * u), col: '#fff', bg: K.INK, align: 'center' }); }
  }
  function loop(n) {
    raf = requestAnimationFrame(loop); const dt = clamp((n - last) / 1000, 0, 0.1); if (dt < 0.012) return; last = n; const t = n / 1000; if (W !== innerWidth || H !== innerHeight) size();
    if (toon.on) toon.render(cam, W, H, dt, '', A.quality());
    const st = A.detect(cam, n); if (window.__fakeBoxes) boxes = window.__fakeBoxes; else if (st.boxes) boxes = st.boxes;
    if ((ph === 'green' || ph === 'red') && !over) { left -= dt; if (left <= 0) { finish('turret'); } }
    if (ph === 'red' && n - lastLook > 75) {
      lastLook = n; const L = LEVEL[lvl], e = n - t0; if (e > L.grace - 230) { look = eye.look(cam, boxes, n, L.lim); if (look.shake) shakeT = n; } if (e > L.grace) { const bad = look.list.filter(q => q.n >= L.need); if (bad.length) shoot(bad.sort((a, b) => b.k - a.k)); else if (n > end) { if (Math.random() < 0.25) Sfx.say('clear', { vol: 0.9 }); set('rest'); later(green, 650); } }
    }
    draw(dt, t);
  }
  root.addEventListener('pointerdown', e => { if (e.target.closest('button,.tr-set,.tr-end')) return; if ((ph === 'green' || ph === 'rest') && turns > 1 || ph === 'green' && now() - t0 > 900 || ph === 'red' && now() - t0 < 600) finish('player'); });     // a hand that was already on its way still counts
  root.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.lv) { lvl = b.dataset.lv; try { localStorage.setItem('yg-turret', lvl); } catch (x) { /* private mode */ } Sfx.ui(1300); root.querySelectorAll('[data-lv]').forEach(q => q.classList.toggle('on', q === b)); } else if (b.dataset.k === 'go') { Sfx.init(); begin(); } else if (b.dataset.k === 'set') setup(); else if (b.dataset.k === 'exit') A.title(); });
  return {
    get s() { return { ph, left, turns, caught, over, look, boxes: boxes.length, noise: eye.noise }; }, set left(v) { left = v; },
    start() { run++; root.classList.remove('hidden'); size(); last = now(); boxes = []; eye.reset(); Sfx.loadLines(['mu1', 'mu2', 'mu3', 'mua', 'moved', 'there', 'arrive', 'clear', 'sentry', 'line', 'go']); setup(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); },
    stop() { run++; cancelAnimationFrame(raf); tm.forEach(clearTimeout); tm = []; ph = ''; root.classList.add('hidden'); },
  };
}
