// "오늘의 만화책": the best moments of a match, taken from the game picture itself and printed as one comic page.
// Everything stays in this phone's memory until the player saves or shares it.
import * as K from './comic.js';
import { APP, savePicture } from './native.js';
const W0 = 1080, H0 = 1528, KEEP = 8, GAP = 1.6;
const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.random() * a.length | 0], clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// kind: weight, lettering, captions
const KIND = {
  hit: [2, ['퍽!', '타앙!', '파바박!', '탁!', '투다다!', '퍼버벅!'], ['놓치지 않는다!', '손끝에 집중!', '명중이다!', '숨 돌릴 틈이 없다!', '거리는 가깝다!', '여기서 물러설 순 없다!']],
  head: [5, ['퍼억!!', '콰직!!', '빠악!!', '쩌엉!!'], ['정확히 한가운데!', '이 순간만을 노렸다!', '완벽한 조준!', '숨을 멈추고…!']],
  hurt: [3, ['윽!!', '쾅!', '크윽!', '으앗!'], ['반격이 날아온다!', '아직 끝나지 않았다!', '제법인데!', '방심은 금물!']],
  limit: [4, ['번쩍!!', '우오오오!'], ['한계를 넘어선다!', '모든 힘을 쏟아낸다!']],
  bar: [3, ['까앙!!', '티잉!!'], ['막아냈다!', '방벽 전개!']],
  boom: [4, ['콰아앙!!', '콰앙!', '퍼어엉!', '쿠웅!!', '와장창!'], ['한꺼번에 날아간다!', '폭풍이 몰아친다!', '또 하나 격파!', '길을 열어라!', '거실은 내가 지킨다!']],
  pass: [5, ['넘겼다!!'], ['폭탄이 넘어갔다!', '이제 네 차례다!']],
  boss: [7, ['쿠구구궁!!'], ['거대한 적이 쓰러진다!']],
  ko: [8, ['K.O.!!', '콰아앙!!'], ['승부가 갈렸다!', '마지막 한 방!']],
  draw: [6, ['타앙!!'], ['신호와 함께 뽑았다!']],
};
export function createIssue({ grab }) {
  let shots = [], want = null, last = -9, meta = null, url = '', blob = null, box = null, num = 0;
  const I = {
    get size() { return shots.length; }, get list() { return shots; },
    reset() { shots = []; want = null; last = -9; meta = null; drop(); },
    // ask for a picture; it is taken at the end of the frame, a moment later so that the effect has bloomed
    note(kind, t, o = {}) {
      const k = KIND[kind]; if (!k) return; const w = k[0] + (o.w || 0);
      if (want && want.w >= w) return; if (t - last < (w >= 5 ? 0.5 : GAP)) return;
      if (shots.length >= KEEP && Math.min(...shots.map(s => s.w)) >= w && w < 7) { if (Math.random() > 0.25 || w < 3) return; }
      want = { kind, w, at: t + (o.wait ?? 0.06), x: o.x, y: o.y };
    },
    due: t => !!want && t >= want.at,
    frame(t) {
      if (!want || t < want.at) return; const q = want; want = null; last = t; const pic = grab(q); if (!pic) return;
      shots.push({ ...q, ...pic, t }); if (shots.length > KEEP) { let i = 0; shots.forEach((s, j) => { if (s.w < shots[i].w) i = j; }); shots.splice(i, 1); }
    },
    finish(m) { meta = m; drop(); },
    async open(Sfx) {
      if (!shots.length) return; box ||= build(); box.classList.remove('hidden'); const img = box.querySelector('img'), note = box.querySelector('p'); img.removeAttribute('src'); note.textContent = '그리는 중…';
      if (!url) { try { await document.fonts.ready; } catch (e) { /* system font */ } await new Promise(r => setTimeout(r, 40)); const c = compose(shots, meta || {}, ++num); blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88)); url = URL.createObjectURL(blob); }
      img.src = url; note.textContent = APP ? '친구에게 보내거나 사진첩에 저장하세요' : '그림을 길게 누르면 사진첩에 저장할 수 있어요'; if (Sfx) { Sfx.whoosh(0.5); Sfx.ui(1500); }
    },
    async blob() { if (!blob) { const c = compose(shots, meta || {}, 1); return new Promise(r => c.toBlob(r, 'image/jpeg', 0.88)); } return blob; },
  };
  function drop() { if (url) URL.revokeObjectURL(url); url = ''; blob = null; }
  function build() {
    const b = document.createElement('div'); b.id = 'book'; b.className = 'hidden';
    b.innerHTML = `<div class="bk-pic"><img alt="오늘의 만화책"></div><p></p><div class="bk-btns"><button class="cta" data-k="share"><b>보내기</b></button><button class="ghost-btn" data-k="save">${APP ? '사진첩에 저장' : '파일로 저장'}</button><button class="ghost-btn" data-k="close">닫기</button></div>`;
    b.addEventListener('click', e => {
      const k = e.target.closest('button')?.dataset.k; if (!k) return; if (k === 'close') { b.classList.add('hidden'); return; } if (!blob) return;
      const f = new File([blob], 'hexa-comics.jpg', { type: 'image/jpeg' });
      const save = () => { if (APP) { savePicture(f).then(ok => { if (ok) b.querySelector('p').textContent = '사진첩에 저장했어요!'; }).catch(() => { b.querySelector('p').textContent = '저장하지 못했어요. 보내기를 눌러 주세요.'; }); return; } const a = document.createElement('a'); a.href = url; a.download = f.name; a.click(); };
      if (k === 'share' && navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f] }).catch(() => {}); else save();
    });
    document.body.append(b); return b;
  }
  return I;
}

// rows of panels for 1..6 pictures; bigger rows for lonely panels
const ROWS = { 1: [1], 2: [2], 3: [1, 2], 4: [2, 2], 5: [2, 3], 6: [2, 2, 2] };
export function compose(all, meta, no) {
  const cv = document.createElement('canvas'); cv.width = W0; cv.height = H0; const c = cv.getContext('2d'), M = 34;
  const list = choose(all).sort((a, b) => a.t - b.t), n = list.length, seed = no * 7 + n;
  // paper
  c.fillStyle = K.PAPER; c.fillRect(0, 0, W0, H0); c.save(); c.globalAlpha = 0.5; c.fillStyle = K.screentone(c, '#ffb21a', 13, 0.3); c.fillRect(0, 0, W0, H0); c.restore();
  // masthead
  c.fillStyle = K.INK; c.beginPath(); c.moveTo(0, 0); c.lineTo(W0, 0); c.lineTo(W0, 150); c.lineTo(0, 196); c.fill();
  c.fillStyle = '#ffd91a'; c.beginPath(); c.moveTo(0, 0); c.lineTo(W0, 0); c.lineTo(W0, 134); c.lineTo(0, 180); c.fill();
  c.save(); c.clip(); c.fillStyle = K.screentone(c, '#ff7a00', 15, 0.3); c.fillRect(0, 0, W0, 200); c.restore();
  K.letter(c, 'HEXA COMICS', 330, 88, 112, { col: '#ff1f45', hot: '#fff', rot: -0.04, en: true });
  const d = new Date(); K.tag(c, `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`, W0 - M - 6, 50, { size: 27, col: K.INK, bg: '#fff', edge: K.INK, align: 'right', pad: 14 }); K.tag(c, meta.mode || '오늘의 결투', W0 - M - 6, 104, { size: 33, col: '#fff', bg: K.INK, align: 'right', pad: 16 });
  const used = new Set();
  // panels
  const rows = ROWS[n], top = 206, bot = H0 - 158, gap = 15, hs = rows.map(q => (q === 1 ? 0.78 : 1)), sum = hs.reduce((a, b) => a + b, 0), slant = 26; let y = top, i = 0, prev = -20;
  rows.forEach((q, r) => {
    const h = (bot - top) * hs[r] / sum, end = r === rows.length - 1, y1 = y + h, sl = end ? 0 : r % 2 ? -slant : slant; let x = M; const cuts = q === 1 ? [] : q === 3 ? [W0 * 0.35, W0 * 0.65] : [W0 * (0.5 + 0.09 * (r % 2 ? -1 : 1) * (K.hash(seed + r) > 0.4 ? 1 : -1))];
    for (let k = 0; k < q; k++) {
      const L = k === 0 ? M : cuts[k - 1] + gap / 2, Rr = k === q - 1 ? W0 - M : cuts[k] - gap / 2, tilt = 24, at = (X, base, s) => base + s * ((X - W0 / 2) / W0);
      const l0 = k ? L + tilt : L, l1 = k ? L - tilt : L, r0 = k < q - 1 ? Rr + tilt : Rr, r1 = k < q - 1 ? Rr - tilt : Rr;
      const P = [[l0, at(l0, y, prev)], [r0, at(r0, y, prev)], [r1, at(r1, y1 - gap, sl)], [l1, at(l1, y1 - gap, sl)]]; panel(c, list[i], P, i, n, meta, used); i++;
    }
    void x; prev = sl; y = y1;
  });
  // the ending
  const by = H0 - 84; c.fillStyle = K.INK; c.beginPath(); c.moveTo(0, H0 - 148); c.lineTo(W0, H0 - 160); c.lineTo(W0, H0); c.lineTo(0, H0); c.fill();
  K.letter(c, meta.head || '다음 화에 계속!', W0 * 0.36, by + 2, Math.min(82, 640 / Math.max(5, (meta.head || '다음 화에 계속!').length) * 1.05), { col: '#ffd91a', hot: '#fff', rot: -0.03 });
  c.fillStyle = '#fff'; c.textAlign = 'right'; c.textBaseline = 'middle'; c.font = `30px ${K.F_KR}`; c.fillText(meta.line || '', W0 - M, by - 18, 430); c.fillStyle = '#ffd91a'; c.font = `24px ${K.F_KR}`; c.fillText('헥사 스트라이크', W0 - M, by + 28); c.textAlign = 'left';
  return cv;
}
// the strongest moments, but not six times the same thing
function choose(all) {
  const rest = [...all], out = [], cnt = {}; while (rest.length && out.length < 6) { const v = s => s.w - 1.6 * (cnt[s.kind] || 0); rest.sort((a, b) => v(b) - v(a)); const s = rest.shift(); cnt[s.kind] = (cnt[s.kind] || 0) + 1; out.push(s); } return out;
}
const unused = (list, used, i) => { for (let k = 0; k < list.length; k++) { const t = list[(i + k) % list.length]; if (!used.has(t)) { used.add(t); return t; } } return list[i % list.length]; };
function panel(c, s, P, i, n, meta, used) {
  const xs = P.map(p => p[0]), ys = P.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = x1 - x0, h = y1 - y0, path = () => { c.beginPath(); P.forEach((p, k) => c[k ? 'lineTo' : 'moveTo'](p[0], p[1])); c.closePath(); };
  path(); c.save(); c.translate(7, 9); c.fillStyle = K.INK; c.fill(); c.restore(); c.save(); path(); c.clip(); c.fillStyle = '#ffb21a'; c.fillRect(x0, y0, w, h);
  // the picture, zoomed towards where it happened
  const [, sfx, caps] = KIND[s.kind], z = Math.max(w / s.pw, h / s.ph) * (s.w >= 5 ? 1.12 : 1.02), fx = clamp(s.fx, w / z / 2, s.pw - w / z / 2), fy = clamp(s.fy + (/^(hit|head|ko|pass|draw)$/.test(s.kind) ? s.ph * (s.kind === 'ko' ? 0.1 : 0.05) : 0), h / z / 2, s.ph - h / z / 2), cx = x0 + w / 2, cy = y0 + h / 2;
  c.imageSmoothingQuality = 'high'; c.drawImage(s.cv, cx - fx * z, cy - fy * z, s.pw * z, s.ph * z);
  const px = cx + (s.fx - fx) * z, py = cy + (s.fy - fy) * z, big = Math.min(w, h);
  c.save(); c.translate(x0, y0); K.focusLines(c, w, h, { k: s.w >= 5 ? 1 : 0.55, seed: i * 13 + 5, n: 44, r0: s.w >= 5 ? 0.56 : 0.7, cols: s.kind === 'hurt' ? [K.INK, '#ff1f45'] : [K.INK, '#fff'], cx: px - x0, cy: py - y0, w: 2.6 }); c.restore();
  if (s.kind === 'ko') for (const [dx, dy, r, sd] of [[-0.36, 0.3, 0.3, 1], [0.38, 0.26, 0.24, 2], [0.34, -0.3, 0.15, 4]]) K.burst(c, cx + dx * w, cy + dy * h, big * r, '255,90,20', { seed: i + sd, n: 13, inner: 0.52, hot: '#ffd91a' });
  const txt = unused(sfx, used, i), side = px > cx ? -1 : 1, size = Math.min(big * (s.w >= 5 ? 0.3 : 0.23), w * 0.72 / (txt.length * 0.8)), half = txt.length * size * 0.46;
  K.letter(c, txt, clamp(cx + side * w * 0.2, x0 + half + 24, x1 - half - 24), y1 - size * 0.75 - 18, size, { col: s.kind === 'hurt' ? '#ff1f45' : s.kind === 'limit' ? '#ff5a2a' : '#ffd91a', hot: '#fff', rot: side * 0.09 });
  c.restore(); path(); c.lineJoin = 'miter'; c.strokeStyle = K.INK; c.lineWidth = 9; c.stroke();
  // caption box
  const cap = i === n - 1 && meta.last ? meta.last : unused(caps, used, i), fs = 31; c.font = `${fs}px ${K.F_KR}`; const tw = c.measureText(cap).width + 34, bx = i % 2 ? P[1][0] - tw - 16 : P[0][0] + 16, yy = Math.max(P[0][1], P[1][1]) + 16;
  c.fillStyle = '#fff'; c.strokeStyle = K.INK; c.lineWidth = 5; c.beginPath(); c.rect(bx, yy, tw, fs + 22); c.fill(); c.stroke(); c.fillStyle = K.INK; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(cap, bx + 17, yy + (fs + 22) / 2 + 2);
}
