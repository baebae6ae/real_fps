// Surprise rules ("돌발 규칙") for 1:1 matches: before every round one rule is drawn, and it bends the round for BOTH
// players in exactly the same way. Off unless the host switches it on. The host draws, both phones apply.
import * as K from './comic.js';
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// w: weapons the round may force on both players (null = everyone keeps their own)
export const RULES = [
  { id: 'head', name: '머리만!', sub: '몸은 맞아도 안 아프다', voice: 'r_head', col: '#ffd91a', w: ['rifle', 'sniper', 'rail', 'disc', 'gatling', 'revolver', 'musket'] },
  { id: 'glass', name: '유리 인간', sub: '체력이 120뿐이다', voice: 'r_glass', col: '#7fe6ff', hp: 120, w: null },
  { id: 'same', name: '같은 총!', sub: '둘 다 뽑힌 총으로', voice: 'r_same', col: '#7dff2e', w: 'any' },
  { id: 'ammo', name: '무한 탄창', sub: '장전은 잊어라', voice: 'r_ammo', col: '#ff9a1a', w: null },
  { id: 'one', name: '한 발 장전', sub: '한 발씩, 대신 2배로 아프다', voice: 'r_one', col: '#ff5a6e', mag: 1, dmg: 2, reload: 0.72, w: ['sniper', 'rail', 'disc', 'gravity', 'revolver'] },
  { id: 'vamp', name: '흡혈 대결', sub: '맞힌 만큼 회복한다', voice: 'r_vamp', col: '#e0203c', heal: 0.5, hp: 400, w: null },
  { id: 'dark', name: '암흑', sub: '손전등만 믿어라', voice: 'r_dark', col: '#b9a4ff', dark: true, w: null },
  { id: 'limit', name: '한계 돌파 난투', sub: '처음부터 끝까지 한계 돌파', voice: 'r_limit', col: '#ff1f45', hp: 2400, od: true, w: null },
  { id: 'bomb', name: '폭탄 돌리기', sub: '맞혀서 넘겨라, 들고 있으면 진다', voice: 'r_bomb', col: '#ff7a00', bomb: true, w: ['rifle'] },
  { id: 'swap', name: '총 바꾸기', sub: '8초마다 총이 바뀐다', voice: 'r_swap', col: '#ff7ad1', every: 8, w: 'any' },
  { id: 'wall', name: '방벽 지옥', sub: '방벽이 4초마다 돌아온다', voice: 'r_wall', col: '#ffc21a', barCd: 4, barDur: 1.6, w: null },
];
const byId = Object.fromEntries(RULES.map(r => [r.id, r]));
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// host: pick one that has not come up yet in this match
let past = [];
export function drawRule(ids, fresh) {
  if (fresh) past = past.slice(-3);
  let pool = RULES.filter(r => !past.includes(r.id)); if (!pool.length) { past = []; pool = RULES; }
  const want = window.__rule && byId[window.__rule], r = want || pool[Math.random() * pool.length | 0]; past.push(r.id);
  const from = r.w === 'any' ? ids : r.w;
  return { id: r.id, w: from ? from[Math.random() * from.length | 0] : '', seed: Math.random() * 1e9 | 0, hot: Math.random() < 0.5 ? 'host' : 'guest', fuse: Math.round(14000 + Math.random() * 16000) };
}
// both phones: message -> live rule (null when it makes no sense)
export function readRule(m, ids) {
  const r = m && typeof m === 'object' && Object.prototype.hasOwnProperty.call(byId, m.id) ? byId[m.id] : null; if (!r) return null;
  const w = ids.includes(m.w) ? m.w : '', seed = Number(m.seed) | 0, next = rng(seed), order = [];
  if (r.every) { let last = w || ids[0]; order.push(last); while (order.length < 16) { const q = ids[next() * ids.length | 0]; if (q !== last) order.push(last = q); } }
  return { ...r, wid: w, order, holder: m.hot === 'guest' ? 'guest' : 'host', fuse: clamp(Number(m.fuse) || 20000, 8000, 40000), gotAt: 0, passes: 0 };
}

// ---------------- the draw: a strip of cards spins and stops on the rule
let box = null, timers = [];
const later = (f, ms) => timers.push(setTimeout(f, ms));
export function showDraw(rule, wname, Sfx) {
  hideDraw();
  box ||= document.body.appendChild(Object.assign(document.createElement('div'), { id: 'rule' }));
  const others = RULES.filter(r => r.id !== rule.id), n = 13, list = Array.from({ length: n }, (_, i) => others[(i * 7 + (rule.fuse | 0)) % others.length]); list.push(rule);
  const face = r => `<div class="ru" style="--c:${r.col}"><b>${r.name}</b></div>`;
  box.innerHTML = `<div class="ru-in"><small>돌발 규칙!</small><div class="ru-win"><div class="ru-strip">${list.map(face).join('')}</div></div><p>${rule.sub}${rule.wid && !rule.every ? ` · <b>${wname}</b>` : ''}</p></div>`;
  box.className = 'on';
  const strip = box.querySelector('.ru-strip'); void strip.offsetWidth; strip.style.transform = `translateY(-${n * 100 / (n + 1)}%)`;
  let t = 60; for (let i = 0; i < n; i++) { later(() => Sfx.ui(620 + i * 40), t); t += 60 + i * i * 1.5; }
  later(() => { box.classList.add('hit'); Sfx.ui(1760); Sfx.explode(0.4); Sfx.say(rule.voice); }, 2050);
  later(hideDraw, 4700);
}
export function hideDraw() { timers.forEach(clearTimeout); timers = []; if (box) box.className = ''; }

// ---------------- pictures
// darkness with a torch beam around the crosshair
export function drawDark(ctx, W, H, k, flash) {
  const cx = W / 2, cy = H / 2, r = Math.min(W, H) * (0.24 + 0.2 * flash), n = 26, tick = K.twos(performance.now() / 1000);
  ctx.save(); ctx.globalAlpha = k * (1 - 0.35 * flash); ctx.beginPath(); ctx.rect(-40, -40, W + 80, H + 80);
  for (let i = n; i >= 0; i--) { const a = i / n * TAU, q = r * (1 + 0.035 * (K.hash(i % n + tick % 3) - 0.5)); ctx[i === n ? 'moveTo' : 'lineTo'](cx + Math.cos(a) * q, cy + Math.sin(a) * q); }
  ctx.closePath(); ctx.fillStyle = '#07050f'; ctx.fill('evenodd'); ctx.globalAlpha = k;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.strokeStyle = '#07050f'; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = 'rgba(255,240,170,.9)'; ctx.lineWidth = 2.5; ctx.stroke(); ctx.restore();
}
// the bomb itself: round, angry, with a fuse. heat 0..1
export function drawBomb(ctx, x, y, r, heat, t) {
  const beat = 1 + 0.1 * Math.max(0, Math.sin(t * (6 + 16 * heat))), tick = K.twos(t), R = r * beat, sh = heat * r * 0.09, jx = (K.hash(tick) - 0.5) * 2 * sh, jy = (K.hash(tick + 5) - 0.5) * 2 * sh;
  ctx.save(); ctx.translate(x + jx, y + jy); ctx.lineJoin = ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(R * 0.55, -R * 0.75); ctx.quadraticCurveTo(R * 0.9, -R * 1.5, R * 1.35, -R * 1.25); ctx.strokeStyle = K.INK; ctx.lineWidth = R * 0.26; ctx.stroke(); ctx.strokeStyle = '#d9b26a'; ctx.lineWidth = R * 0.13; ctx.stroke();
  K.burst(ctx, R * 1.38, -R * 1.25, R * (0.42 + 0.12 * (tick % 2)), '255,150,20', { seed: tick, n: 9, inner: 0.45, hot: '#ffd91a' });
  ctx.save(); ctx.rotate(0.62); ctx.beginPath(); ctx.rect(-R * 0.26, -R * 1.13, R * 0.52, R * 0.34); K.inkFill(ctx, '#6a6478', R * 0.06); ctx.restore();
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); const hot = heat > 0.55 && tick % 2; K.inkFill(ctx, hot ? '#ff1f45' : '#2b2638', R * 0.08);
  ctx.beginPath(); ctx.ellipse(-R * 0.42, -R * 0.45, R * 0.22, R * 0.13, -0.7, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * R * 0.32, R * 0.02, R * 0.19, R * 0.24, 0, 0, TAU); K.inkFill(ctx, '#fff', R * 0.04); ctx.beginPath(); ctx.arc(s * R * 0.28, R * 0.06, R * 0.08, 0, TAU); ctx.fillStyle = K.INK; ctx.fill(); ctx.beginPath(); ctx.moveTo(s * R * 0.62, -R * 0.4); ctx.lineTo(s * R * 0.12, -R * 0.2); ctx.strokeStyle = hot ? K.INK : '#fff'; ctx.lineWidth = R * 0.1; ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(-R * 0.34, R * 0.52); for (let i = 0; i <= 4; i++) ctx.lineTo(-R * 0.34 + i * R * 0.17, R * (i % 2 ? 0.42 : 0.56)); ctx.strokeStyle = '#fff'; ctx.lineWidth = R * 0.07; ctx.stroke();
  ctx.restore();
}
