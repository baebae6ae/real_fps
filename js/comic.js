// The comic-book vocabulary shared by everything that is drawn on a 2D canvas: ink outlines, flat colours,
// starbursts, puffs of smoke, halftone dots, focus lines and hand-lettered sound effects.
// Shapes die by getting thinner and smaller, not by turning transparent, and wobble twelve times a second
// ("on twos", like hand-drawn animation).
const TAU = Math.PI * 2, PI = Math.PI;
const lerp = (a, b, t) => a + (b - a) * t;

export const INK = '#0b0912', PAPER = '#fff7e2';
export const F_KR = '"Black Han Sans","Noto Sans KR","Apple SD Gothic Neo",sans-serif';
export const F_EN = '"Bangers","Black Han Sans","Noto Sans KR",sans-serif';

export const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
export const twos = t => Math.floor(t * 12);
const rgbOf = s => s.split(',').map(Number);
// a flat colour from "r,g,b", mixed towards white (k > 0) or ink (k < 0)
const mixes = new Map();
export function tone(rgb, k = 0) {
  const key = rgb + '|' + k;
  let v = mixes.get(key);
  if (!v) { const to = k >= 0 ? [255, 255, 255] : [20, 10, 30]; v = `rgb(${rgbOf(rgb).map((c, i) => Math.round(lerp(c, to[i], Math.abs(k)))).join(',')})`; if (mixes.size > 400) mixes.clear(); mixes.set(key, v); }
  return v;
}

// ---- strokes / fills with an ink outline
export function inkStroke(c, col, w, o = 2.2) {
  if (w < 0.7) return; o *= Math.min(1, w / 3.2);          // thin lines get thin ink
  c.lineJoin = c.lineJoin === 'miter' ? 'round' : c.lineJoin;
  c.strokeStyle = INK; c.lineWidth = w + o * 2; c.stroke();
  c.strokeStyle = col; c.lineWidth = w; c.stroke();
}
export function inkFill(c, col, o = 2.2) {
  c.lineJoin = 'round'; c.strokeStyle = INK; c.lineWidth = o * 2; c.stroke();
  c.fillStyle = col; c.fill();
}

// ---- starburst. dir/stretch pull the spikes near `dir` outwards (muzzle flashes)
export function burstPath(c, x, y, r, { n = 11, inner = 0.55, seed = 1, rot = 0, dir = null, stretch = 1, jag = 0.35 } = {}) {
  c.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i + (hash(seed + i * 3.1) - 0.5) * 0.7) / (n * 2) * TAU;
    let q = i % 2 ? r * inner * (0.85 + 0.3 * hash(seed + i * 7.7)) : r * (1 - jag * hash(seed + i * 5.3));
    if (dir !== null) { const d = Math.max(0, Math.cos(a - dir)); q *= 1 + (stretch - 1) * d ** (i % 2 ? 2 : 5); }
    const px = x + Math.cos(a) * q, py = y + Math.sin(a) * q;
    i ? c.lineTo(px, py) : c.moveTo(px, py);
  }
  c.closePath();
}
// nested flat-coloured starburst: ink line, colour, light colour, white heart
export function burst(c, x, y, r, rgb, o = {}) {
  if (r < 1.5) return;
  burstPath(c, x, y, r, o); inkFill(c, o.col || tone(rgb), o.lw ?? Math.min(4.5, 1.4 + r * 0.035));
  burstPath(c, x, y, r * 0.68, { ...o, seed: (o.seed || 1) + 2 }); c.fillStyle = o.hot || tone(rgb, 0.55); c.fill();
  burstPath(c, x, y, r * 0.4, { ...o, seed: (o.seed || 1) + 5 }); c.fillStyle = '#fff'; c.fill();
}

// ---- smoke: a clump of circles that shares one ink outline
export function puffs(c, list, fill = '#fff', shade = '#c9c4d6', o = 2) {
  if (!list.length) return;
  const all = (dr, dx = 0, dy = 0) => { c.beginPath(); for (const p of list) if (p[2] + dr > 0.3) { c.moveTo(p[0] + dx * p[2] + p[2] * Math.max(0, 1) + dr, p[1] + dy * p[2]); c.arc(p[0] + dx * p[2], p[1] + dy * p[2], p[2] + dr, 0, TAU); } };
  c.fillStyle = INK; all(o); c.fill();
  c.fillStyle = shade; all(0); c.fill();
  c.beginPath();
  for (const p of list) { const r = p[2] * 0.76; if (r > 0.3) { c.moveTo(p[0] - p[2] * 0.14 + r, p[1] - p[2] * 0.2); c.arc(p[0] - p[2] * 0.14, p[1] - p[2] * 0.2, r, 0, TAU); } }
  c.fillStyle = fill; c.fill();
}
export function cloud(c, x, y, r, seed, k = 0, n = 7) {
  const out = [[x, y, r * 0.62 * (1 - k)]];
  for (let i = 0; i < n; i++) { const a = i / n * TAU + hash(seed) * 6, d = r * (0.5 + 0.18 * hash(seed + i)) * (1 + k * 0.6); out.push([x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9, r * (0.3 + 0.2 * hash(seed + i * 2.3)) * (1 - k)]); }
  return out;
}

// ---- tapered line (speed line, spark, tracer)
export function taperPath(c, x0, y0, x1, y1, w0, w1) {
  if (w0 < 1.2 && w1 < 1.2) return;                       // thinner than its own ink: would only leave a black scratch
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l / 2, ny = dx / l / 2;
  c.moveTo(x0 + nx * w0, y0 + ny * w0); c.lineTo(x1 + nx * w1, y1 + ny * w1); c.lineTo(x1 - nx * w1, y1 - ny * w1); c.lineTo(x0 - nx * w0, y0 - ny * w0); c.closePath();
}
export function taper(c, x0, y0, x1, y1, w0, w1, col, o = 2) { c.beginPath(); taperPath(c, x0, y0, x1, y1, w0, w1); inkFill(c, col, o); }

// ---- halftone
const dots = new Map();
// soft light becomes a disc of printed dots that shrink towards the rim
export function dotGlow(rgb) {
  let s = dots.get(rgb);
  if (s) return s;
  s = document.createElement('canvas'); s.width = s.height = 256;
  const x = s.getContext('2d'), st = 13; x.fillStyle = `rgb(${rgb})`; x.beginPath();
  for (let j = 0; j * st * 0.5 < 256; j++) for (let i = 0; i * st < 262; i++) {
    const px = i * st + (j & 1) * st / 2, py = j * st * 0.5, d = Math.hypot(px - 128, py - 128) / 128, r = st * 0.5 * Math.max(0, 1 - d) ** 0.7;
    if (r > 0.6) { x.moveTo(px + r, py); x.arc(px, py, r, 0, TAU); }
  }
  x.fill();
  if (dots.size > 30) dots.clear();
  dots.set(rgb, s); return s;
}
export function glow(c, x, y, r, rgb, a = 1) { if (a <= 0.02 || r <= 1) return; c.globalAlpha *= Math.min(1, a); c.drawImage(dotGlow(rgb), x - r, y - r, r * 2, r * 2); c.globalAlpha = 1; }
const tones = new Map();
// repeating screentone: dots of radius r (0..1 of the cell) every `step` px
export function screentone(c, col, step = 7, r = 0.3) {
  const key = col + step + '|' + r; let p = tones.get(key);
  if (!p) {
    const q = 4, s = document.createElement('canvas'); s.width = s.height = step * q; const x = s.getContext('2d'), w = step * q; x.fillStyle = col; x.beginPath();
    for (const [a, b] of [[0, 0], [w, 0], [0, w], [w, w], [w / 2, w / 2]]) { x.moveTo(a + r * w, b); x.arc(a, b, r * w, 0, TAU); }
    x.fill(); p = c.createPattern(s, 'repeat'); if (p.setTransform) p.setTransform(new DOMMatrix().scale(1 / q)); tones.set(key, p);
  }
  return p;
}

// ---- focus lines: black and white wedges rushing in from the edges, the middle stays clear
export function focusLines(c, W, H, { k = 1, seed = 0, n = 46, r0 = 0.62, cols = [INK, '#fff'], cx = W / 2, cy = H / 2, w = 1 } = {}) {
  const R = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * 1.05;
  cols.forEach((col, j) => {
    c.fillStyle = col; c.beginPath();
    for (let i = 0; i < n; i++) {
      const s = seed * 91 + i * 2.7 + j * 1000, a = (i + hash(s)) / n * TAU, in0 = R * lerp(1, r0 + 0.22 * hash(s + 1), k), q = (0.004 + 0.017 * hash(s + 2)) * w * k * (j ? 0.55 : 1);
      c.moveTo(cx + Math.cos(a) * in0, cy + Math.sin(a) * in0 * 0.98);
      c.lineTo(cx + Math.cos(a - q) * R, cy + Math.sin(a - q) * R); c.lineTo(cx + Math.cos(a + q) * R, cy + Math.sin(a + q) * R); c.closePath();
    }
    c.fill();
  });
}

// ---- lightning: ink, colour, white
export function bolt(c, pts, rgb, w) {
  c.lineJoin = 'miter'; c.lineCap = 'round'; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.strokeStyle = INK; c.lineWidth = w * 3.4 + 3; c.stroke(); c.strokeStyle = tone(rgb); c.lineWidth = w * 3.4; c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = w * 1.3; c.stroke();
}

// ---- lettering. Drawn once per word into a sprite: thick ink, paper rim, two-tone face, hard drop shadow
const words = new Map();
function word(txt, col, hot, en) {
  const key = txt + col + hot; let s = words.get(key);
  if (s) return s;
  const P = 92, font = `400 ${P}px ${en ? F_EN : F_KR}`, m = document.createElement('canvas').getContext('2d'); m.font = font;
  const w = Math.ceil(m.measureText(txt).width) + 70, h = P + 66;
  s = document.createElement('canvas'); s.width = w; s.height = h;
  const c = s.getContext('2d'); c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.miterLimit = 2;
  const x = w / 2 - 3, y = h / 2 + 2;
  c.strokeStyle = c.fillStyle = INK; c.lineWidth = 34; c.strokeText(txt, x + 6, y + 8);
  c.lineWidth = 34; c.strokeText(txt, x, y); c.strokeStyle = PAPER; c.lineWidth = 24; c.strokeText(txt, x, y); c.strokeStyle = INK; c.lineWidth = 13; c.strokeText(txt, x, y);
  c.fillStyle = col; c.fillText(txt, x, y);
  if (hot) { const t = document.createElement('canvas'); t.width = w; t.height = h; const q = t.getContext('2d'); q.font = font; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillStyle = hot; q.beginPath(); q.moveTo(0, 0); q.lineTo(w, 0); q.lineTo(w, h * 0.4); q.lineTo(0, h * 0.56); q.clip(); q.fillText(txt, x, y); c.drawImage(t, 0, 0); }
  if (words.size > 90) words.clear();
  words.set(key, s); return s;
}
if (typeof document !== 'undefined' && document.fonts) { document.fonts.ready.then(() => words.clear()); document.fonts.addEventListener?.('loadingdone', () => words.clear()); }
// size = cap height-ish in px
export function letter(c, txt, x, y, size, { col = '#ffd91a', hot = null, rot = 0, skew = -0.12, a = 1, sx = 1, sy = 1, en = false } = {}) {
  const s = word(txt, col, hot, en), k = size / 92;
  c.save(); c.globalAlpha *= a; c.translate(x, y); c.rotate(rot); c.transform(1, 0, skew, 1, 0, 0); c.scale(k * sx, k * sy);
  c.drawImage(s, -s.width / 2, -s.height / 2); c.restore();
}
// how a sound effect pops: slams in too big, settles, shivers, then snaps away
export function popK(k) { return k < 0.12 ? lerp(0.35, 1.28, k / 0.12) : k < 0.22 ? lerp(1.28, 1, (k - 0.12) / 0.1) : k > 0.8 ? 1 - ((k - 0.8) / 0.2) ** 2 * 0.75 : 1; }

// small label: slanted ink box with flat text
export function tag(c, txt, x, y, { size = 12, col = '#fff', bg = INK, align = 'left', font = F_KR, slant = 5, pad = 6, edge = null } = {}) {
  c.font = `400 ${size}px ${font}`; c.textBaseline = 'middle';
  const w = c.measureText(txt).width + pad * 2, h = size * 1.55, x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  c.beginPath(); c.moveTo(x0 + slant, y - h / 2); c.lineTo(x0 + w + slant, y - h / 2); c.lineTo(x0 + w - slant, y + h / 2); c.lineTo(x0 - slant, y + h / 2); c.closePath();
  if (edge) { c.lineJoin = 'miter'; c.strokeStyle = edge; c.lineWidth = 3; c.stroke(); }
  c.fillStyle = bg; c.fill(); c.textAlign = 'left'; c.fillStyle = col; c.fillText(txt, x0 + pad, y + size * 0.06); c.textBaseline = 'alphabetic';
  return w;
}
// ink-framed gauge, slanted
export function gauge(c, x, y, w, h, k, col, sl = 4, back = '#3a3347') {
  const box = q => { c.beginPath(); c.moveTo(x + sl, y); c.lineTo(x + w * q + sl, y); c.lineTo(x + w * q - sl, y + h); c.lineTo(x - sl, y + h); c.closePath(); };
  box(1); inkFill(c, back, 2.2); k = Math.max(0, Math.min(1, k)); if (k > 0.005) { box(k); c.fillStyle = col; c.fill(); }
}
