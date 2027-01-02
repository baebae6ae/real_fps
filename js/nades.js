// Hand grenades: every gun brings its own kind. All of them work the same way - a warning mark appears where the grenade
// was thrown, and after the fuse it goes off - and all of them take about a fifth of a full health bar from somebody who
// just stands there. What differs is the shape of the danger and therefore the way to get out of it.
// Sizes are in "shoulder widths" of the person it was thrown at, so a mark covers the same real space near and far.
import * as K from './comic.js';
const TAU = Math.PI * 2, PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t, rand = (a, b) => a + Math.random() * (b - a);

export const NADES = {
  rifle: { kr: '파편 수류탄', shape: 'one', fuse: 1.15, r: 2, dmg: 100, edge: 45, last: 0.9, rgb: '255,90,20', hint: '옆으로 뛰어!', tip: '기본형. 큰 원 안에서 한 번 크게 터져요. 옆으로 뛰면 피해요.', word: '콰앙!!' },
  sniper: { kr: '속성 수류탄', shape: 'one', fuse: 0.8, r: 1.3, dmg: 95, edge: 60, last: 0.7, rgb: '20,215,150', hint: '빨리! 옆으로!', tip: '원은 작지만 <em>가장 빨리</em> 터져요. 보자마자 옆으로!', word: '쨍—!!' },
  rail: { kr: '낙뢰 수류탄', shape: 'pillar', fuse: 1.1, r: 1.45, dmg: 100, edge: 60, last: 0.9, rgb: '50,160,255', hint: '옆으로만! 앉아도 맞는다!', tip: '위에서 아래까지 <em>번개 기둥</em>이 떨어져요. 앉아도 맞으니 옆으로만!', word: '번쩍—쾅!!' },
  shotgun: { kr: '분열 수류탄', shape: 'cluster', fuse: 1, r: 1.5, dmg: 32, edge: 16, pve: 2.4, last: 1, rgb: '255,170,20', hint: '여러 개다! 멀리!', tip: '다섯 개로 갈라져 <em>넓게</em> 터져요. 대신 하나하나는 약해요.', word: '퍼버벙!!' },
  arc: { kr: '감전 수류탄', shape: 'linger', fuse: 0.95, r: 1.8, dmg: 24, tick: 8, stay: 1.3, last: 1.5, rgb: '130,120,255', hint: '전기 밖으로 나가!', tip: '터진 자리에 <em>전기가 1초 남아요.</em> 빨리 빠져나올수록 덜 아파요.', word: '찌릿찌릿!!' },
  swarm: { kr: '추적 수류탄', shape: 'chase', fuse: 1.45, r: 1.5, dmg: 95, edge: 55, speed: 2.1, freeze: 0.45, last: 0.9, rgb: '255,122,0', hint: '따라온다! 멈추면 뛰어!', tip: '표시가 사람을 <em>따라와요.</em> 멈춰서 깜빡일 때 뛰세요.', word: '퍼엉!!' },
  gatling: { kr: '폭죽 수류탄', shape: 'serial', fuse: 0.95, r: 1.9, dmg: 12, pops: 8, stay: 0.8, last: 1.3, rgb: '255,50,60', hint: '연속 폭발! 뛰어나가!', tip: '폭죽처럼 <em>8번 연달아</em> 터져요. 중간에라도 뛰어나가면 덜 아파요.', word: '다다다닥!!' },
  gravity: { kr: '붕괴 수류탄', shape: 'grow', fuse: 1.6, r: 2.5, r0: 0.7, dmg: 105, edge: 50, last: 0.9, rgb: '170,90,255', hint: '점점 커진다! 멀리!', tip: '원이 <em>점점 커지다가</em> 한 번에 빨아들여요. 시간이 긴 만큼 멀리 가세요.', word: '콰직—!!' },
  revolver: { kr: '보안관 수류탄', shape: 'one', fuse: 1.5, r: 2.7, dmg: 105, edge: 40, last: 0.95, rgb: '255,176,20', hint: '제일 크다! 멀리 뛰어!', tip: '늦게 터지는 대신 원이 <em>가장 커요.</em> 보이면 바로, 멀리 뛰세요.', word: '콰과광!!' },
  musket: { kr: '해와 달 수류탄', shape: 'twin', fuse: 1.1, r: 2, dmg: 54, edge: 30, stay: 0.6, last: 1.4, rgb: '255,160,30', rgb2: '90,185,255', hint: '두 번 터진다! 뛰어나가!', tip: '같은 자리에서 <em>두 번</em> 터져요. 첫 번째에 맞았어도 바로 뛰어나가면 두 번째는 피해요.', word: '쾅!' },
  disc: { kr: '톱날 수류탄', shape: 'sweep', fuse: 0.95, r: 3, dmg: 50, stay: 0.84, last: 1.05, rgb: '30,215,210', hint: '숙여!! 톱날이 지나간다!', tip: '톱날이 어깨 높이로 <em>옆으로 갔다가 돌아와요.</em> 숙이면 안 맞아요!', word: '위이잉!!' },
};
const FLY = 0.42;
export const nadeOf = id => (Object.prototype.hasOwnProperty.call(NADES, id) ? NADES[id] : NADES.rifle);

// ---------------- pictures of the grenades themselves (r = size)
export function drawNade(c, id, x, y, r, rot = 0, hot = false) {
  const S = nadeOf(id), col = K.tone(S.rgb), lw = Math.max(1.2, r * 0.09), ball = (q, f) => { c.beginPath(); c.arc(0, 0, r * q, 0, TAU); K.inkFill(c, f, lw); };
  const shine = (q = 0.75) => { c.beginPath(); c.ellipse(-r * 0.38 * q, -r * 0.42 * q, r * 0.2, r * 0.11, -0.7, 0, TAU); c.fillStyle = '#fff'; c.fill(); };
  const line = (w, f) => { c.strokeStyle = f; c.lineWidth = w; c.stroke(); };
  c.save(); c.translate(x, y); c.rotate(rot); c.lineJoin = c.lineCap = 'round';
  // cap, lever and pin ring
  const cap = (top, w = 0.24) => {
    c.beginPath(); c.arc(-r * 0.42, top - r * 0.3, r * 0.22, 0, TAU); line(r * 0.24, K.INK); line(r * 0.1, '#ffd91a');
    c.beginPath(); c.rect(-r * w, top - r * 0.34, r * w * 2, r * 0.42); K.inkFill(c, '#6a6478', lw);
    c.beginPath(); c.moveTo(-r * 0.1, top - r * 0.36); c.lineTo(r * 0.44, top - r * 0.3); c.quadraticCurveTo(r * 0.86, top - r * 0.1, r * 0.8, top + r * 0.62); line(r * 0.32, K.INK); line(r * 0.16, '#cfc6da');
  };
  if (id === 'rifle') {
    cap(-r * 0.82); c.beginPath(); c.ellipse(0, r * 0.08, r * 0.8, r * 0.98, 0, 0, TAU); K.inkFill(c, hot ? '#ff1f45' : '#4f9a3a', lw); c.save(); c.clip(); c.beginPath();
    for (const k of [-0.36, 0.36]) { c.moveTo(r * k, -r); c.lineTo(r * k, r * 1.2); } for (const k of [-0.42, 0.08, 0.58]) { c.moveTo(-r, r * k); c.lineTo(r, r * k); } line(r * 0.12, K.INK); c.restore(); shine();
  } else if (id === 'sniper') {
    cap(-r * 1.02, 0.2); c.beginPath(); c.roundRect(-r * 0.46, -r * 1.0, r * 0.92, r * 2.1, r * 0.44); K.inkFill(c, '#f4fbff', lw); c.beginPath(); c.rect(-r * 0.46, -r * 0.1, r * 0.92, r * 0.5); K.inkFill(c, col, lw * 0.7); c.beginPath(); c.arc(0, r * 0.15, r * 0.15, 0, TAU); c.fillStyle = hot ? '#ff1f45' : '#fff'; c.fill();
  } else if (id === 'rail') {
    c.beginPath(); c.roundRect(-r * 0.56, -r * 1.0, r * 1.12, r * 2, r * 0.2); K.inkFill(c, '#39324a', lw); for (const k of [-0.62, 0, 0.62]) { c.beginPath(); c.roundRect(-r * 0.76, r * k - r * 0.16, r * 1.52, r * 0.32, r * 0.14); K.inkFill(c, hot ? '#fff' : col, lw * 0.8); }
    c.beginPath(); c.moveTo(r * 0.16, -r * 0.52); c.lineTo(-r * 0.24, r * 0.08); c.lineTo(r * 0.02, r * 0.08); c.lineTo(-r * 0.14, r * 0.56); c.lineTo(r * 0.28, -r * 0.1); c.lineTo(r * 0.04, -r * 0.1); c.closePath(); K.inkFill(c, '#ffd91a', lw * 0.6);
  } else if (id === 'shotgun') {
    cap(-r * 0.8); for (const [a, b] of [[-0.44, 0.36], [0.44, 0.36], [0, -0.32]]) { c.beginPath(); c.arc(r * a, r * b, r * 0.54, 0, TAU); K.inkFill(c, hot ? '#ff1f45' : col, lw); c.beginPath(); c.arc(r * a - r * 0.17, r * b - r * 0.19, r * 0.1, 0, TAU); c.fillStyle = '#fff'; c.fill(); }
  } else if (id === 'arc') {
    cap(-r * 0.86, 0.3); ball(0.92, hot ? '#fff' : '#cfd2ff'); K.bolt(c, [[-r * 0.1, -r * 0.62], [r * 0.24, -r * 0.16], [-r * 0.2, r * 0.1], [r * 0.12, r * 0.6]], S.rgb, r * 0.07); shine(0.95);
  } else if (id === 'swarm') {
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * r * 0.5, -r * 0.2); c.lineTo(s * r * 1.2, r * 0.3); c.lineTo(s * r * 1.05, r * 0.95); c.lineTo(s * r * 0.4, r * 0.6); c.closePath(); K.inkFill(c, '#fff', lw); }
    cap(-r * 0.72); ball(0.84, hot ? '#ff1f45' : col); c.beginPath(); c.ellipse(0, r * 0.06, r * 0.44, r * 0.36, 0, 0, TAU); K.inkFill(c, '#fff', lw * 0.8); c.beginPath(); c.arc(r * 0.08, r * 0.08, r * 0.18, 0, TAU); c.fillStyle = K.INK; c.fill();
  } else if (id === 'gatling') {
    for (const [a, q] of [[-0.62, 0], [0.62, 0], [0, 0.1]]) { c.beginPath(); c.roundRect(r * a - r * 0.3, -r * (0.7 - q), r * 0.6, r * 1.6, r * 0.12); K.inkFill(c, hot ? '#ffd91a' : col, lw); }
    c.beginPath(); c.rect(-r * 0.96, -r * 0.12, r * 1.92, r * 0.36); K.inkFill(c, '#ffd91a', lw * 0.8); c.beginPath(); c.moveTo(0, -r * 0.62); c.quadraticCurveTo(r * 0.1, -r * 1.2, r * 0.6, -r * 1.1); line(r * 0.24, K.INK); line(r * 0.1, '#d9b26a'); K.burst(c, r * 0.66, -r * 1.1, r * 0.36, '255,150,20', { seed: 3, n: 8, inner: 0.45, hot: '#ffd91a', lw: lw * 0.8 });
  } else if (id === 'gravity') {
    K.burstPath(c, 0, 0, r * 1.12, { n: 12, inner: 0.78, seed: 4, jag: 0.25 }); K.inkFill(c, col, lw); ball(0.7, K.INK); c.save(); c.rotate(-0.4); c.beginPath(); c.ellipse(0, 0, r * 1.2, r * 0.32, 0, 0.1 * PI, 0.9 * PI); line(r * 0.3, K.INK); line(r * 0.14, hot ? '#ff1f45' : '#fff'); c.restore(); shine(0.7);
  } else if (id === 'revolver') {
    // a sheriff's badge with a fuse
    c.beginPath(); c.moveTo(r * 0.1, -r * 0.9); c.quadraticCurveTo(r * 0.2, -r * 1.4, r * 0.7, -r * 1.25); line(r * 0.26, K.INK); line(r * 0.11, '#d9b26a'); K.burst(c, r * 0.76, -r * 1.22, r * 0.36, '255,90,20', { seed: 3, n: 8, inner: 0.45, hot: '#fff', lw: lw * 0.8 });
    const tip = i => [Math.sin(i / 5 * TAU) * r * 1.04, -Math.cos(i / 5 * TAU) * r * 1.04]; c.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU, q = r * (i % 2 ? 0.56 : 1.08); c[i ? 'lineTo' : 'moveTo'](Math.sin(a) * q, -Math.cos(a) * q); } c.closePath(); K.inkFill(c, hot ? '#ff1f45' : '#ffc21a', lw);
    for (let i = 0; i < 5; i++) { const [a, b] = tip(i); c.beginPath(); c.arc(a, b, r * 0.17, 0, TAU); K.inkFill(c, hot ? '#ff1f45' : '#ffc21a', lw * 0.8); } ball(0.42, '#fff4c4'); c.beginPath(); c.arc(0, 0, r * 0.18, 0, TAU); c.fillStyle = hot ? '#ff1f45' : '#d94800'; c.fill();
  } else if (id === 'musket') {
    // half sun, half moon, with a ribbon round the middle
    K.burstPath(c, 0, 0, r * 1.22, { n: 12, inner: 0.74, seed: 2, jag: 0.12 }); c.save(); K.inkFill(c, hot ? '#ff1f45' : '#ffc21a', lw); c.clip(); c.beginPath(); c.rect(0, -r * 2, r * 2, r * 4); c.fillStyle = hot ? '#ff1f45' : '#cfe0ff'; c.fill(); c.restore();
    ball(0.84, hot ? '#fff' : '#ff8a1a'); c.save(); c.beginPath(); c.arc(0, 0, r * 0.8, 0, TAU); c.clip(); c.beginPath(); c.rect(0, -r, r, r * 2); c.fillStyle = '#2b55c8'; c.fill(); c.beginPath(); c.arc(r * 0.3, 0, r * 0.4, 0, TAU); c.fillStyle = '#fff'; c.fill(); c.beginPath(); c.arc(r * 0.48, -r * 0.08, r * 0.34, 0, TAU); c.fillStyle = '#2b55c8'; c.fill();
    c.beginPath(); c.arc(-r * 0.34, 0, r * 0.24, 0, TAU); c.fillStyle = '#ffd91a'; c.fill(); c.beginPath(); c.moveTo(0, -r); c.lineTo(0, r); line(r * 0.16, K.INK); line(r * 0.06, '#ffd91a'); c.restore(); cap(-r * 0.9, 0.2);
  } else {
    c.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82); c.lineTo(Math.cos(a + 0.14) * r * 1.22, Math.sin(a + 0.14) * r * 1.22); } c.closePath(); K.inkFill(c, '#f4fbff', lw); ball(0.56, hot ? '#ff1f45' : col); ball(0.2, K.INK);
  }
  c.restore();
}

// env: ctx, W(), H(), U() screen unit, Sfx, boom, targets() -> [{x,y,s,by,gap(x,y),hit(dmg,x,y,o)}], anchor(x,y,depth), place(a) -> {x,y,k}|null,
//      feel(k) shake and flash, blast(x,y,a), live() may hurt now, end(n)
export function createNades(env) {
  const c = env.ctx, A = [];
  // ---- how much of the danger somebody is in: 0 = right in the middle, above 1 = outside
  const inCircle = (v, x, y, R) => Math.max(0, Math.hypot(v.x - x, (v.y - y) * 0.6) - v.fat) / R;
  function strike(n, q, dmg, edge, v, o = {}) {
    if (q > 1 || !env.live()) return false;
    n.touched = true; v.hit(Math.round(lerp(dmg, edge ?? dmg, clamp(q, 0, 1))), v.x, v.y, { ...o, pve: n.S.pve || 1 }); return true;
  }
  const all = (n, f) => { const l = env.targets(n.x, n.y); for (const v of l) f(v); };
  const radius = n => n.S.r * n.u * (n.S.shape === 'grow' ? lerp(n.S.r0 / n.S.r, 1, clamp((n.t - FLY) / (n.S.fuse - FLY), 0, 1) ** 1.5) : 1);
  // small bombs of the split grenade / pops of the firecracker: offset in units, moment after the first bang
  const SPLIT = [[0, 0, 0], [-1.15, -0.25, 0.09], [1.15, 0.2, 0.15], [-2.3, 0.25, 0.22], [2.3, -0.2, 0.28]];

  function throwAt(id, x, y, u, depth, from, aimed) {
    const S = nadeOf(id), n = { id, S, t: 0, u0: u, u, a: env.anchor(x, y, depth), depth, x, y, on: true, x0: from.x, y0: from.y, bt: -1, seed: rand(0, 99), touched: false, aimed, beep: 0, step: 0 };
    if (S.shape === 'serial') n.pop = Array.from({ length: S.pops }, (_, i) => { const a = i * 2.4 + n.seed, q = i ? rand(0.3, 0.85) : 0; return [Math.cos(a) * q * S.r, Math.sin(a) * q * S.r * 0.8, i * S.stay / S.pops]; });
    A.push(n); return n;
  }
  function update(dt) {
    for (const n of A) {
      const S = n.S, p = env.place(n.a); n.t += dt; n.on = !!p; if (p) { n.x = p.x; n.y = p.y; n.u = n.u0 * p.k; }
      if (n.bt < 0) {
        if (!n.land && n.t >= FLY) { n.land = true; env.Sfx.nadeLand(); }
        if (S.shape === 'chase' && n.on && n.t > FLY && n.t < S.fuse - S.freeze) {
          let b = null, bd = n.u * 5; for (const v of env.targets(n.x, n.y)) { const d = Math.abs(v.x - n.x); if (d < bd) { bd = d; b = v; } }
          if (b) { const m = S.speed * n.u * dt, dx = clamp(b.x - n.x, -m, m), dy = clamp(b.y - n.y, -m, m); if (dx || dy) { n.x += dx; n.y += dy; const k = n.u; n.a = env.anchor(n.x, n.y, n.depth); n.u0 = k; } }
        }
        n.beep -= dt; if (n.beep <= 0 && n.t < S.fuse - 0.08) { n.beep = lerp(0.24, 0.07, clamp(n.t / S.fuse, 0, 1)); env.Sfx.ui(lerp(900, 1700, n.t / S.fuse)); }
        if (n.t < S.fuse) continue;
        n.bt = 0; bang(n);
      } else n.bt += dt;
      active(n, dt);
      if (!n.told && n.bt >= (S.stay || (S.shape === 'cluster' ? 0.32 : 0))) { n.told = true; env.end(n); }
      if (n.bt >= S.last) n.done = true;
    }
    for (let i = A.length - 1; i >= 0; i--) if (A[i].done) A.splice(i, 1);
  }
  function bang(n) {
    const S = n.S; env.Sfx.nade(n.id); env.feel(S.shape === 'serial' || S.shape === 'linger' || S.shape === 'sweep' ? 0.6 : 1, S.rgb);
    if (!n.on) return;
    env.boom(n.x, n.y + n.u * (S.shape === 'sweep' ? 1.9 : -1.9), S.word, S.shape === 'one' || S.shape === 'grow' ? 84 : 70, { col: K.tone(S.rgb), hot: '#fff', life: S.shape === 'serial' || S.shape === 'linger' ? 1.1 : 0.85, jit: 4 });
    if (S.shape !== 'linger' && S.shape !== 'sweep') env.blast(n.x, n.y, n.a);
    if (S.shape === 'grow') env.pull(n);
  }
  function active(n, dt) {
    const S = n.S, R = radius(n), u = n.u;
    if (!n.on) return;
    if ((S.shape === 'one' || S.shape === 'grow' || S.shape === 'chase') && !n.step) { n.step = 1; all(n, v => strike(n, inCircle(v, n.x, n.y, R), S.dmg, S.edge, v, { big: true })); }
    else if (S.shape === 'twin') { if (n.step < 2 && n.bt >= n.step * S.stay) { if (n.step++) { env.feel(0.8, S.rgb2); env.blast(n.x, n.y, n.a); env.boom(n.x, n.y - u * 1.9, '콰앙!!', 80, { col: K.tone(S.rgb2), hot: '#fff', life: 0.8, jit: 4 }); } all(n, v => strike(n, inCircle(v, n.x, n.y, R), S.dmg, S.edge, v, { big: true })); } }
    else if (S.shape === 'pillar' && !n.step) { n.step = 1; all(n, v => strike(n, Math.max(0, Math.abs(v.x - n.x) - v.fat) / R, S.dmg, S.edge, v, { big: true })); }
    else if (S.shape === 'cluster') {
      while (n.step < SPLIT.length && n.bt >= SPLIT[n.step][2]) { const [a, b] = SPLIT[n.step++], x = n.x + a * u, y = n.y + b * u; if (n.step > 1) { env.Sfx.nadePop(1); env.blast(x, y, n.a); } all(n, v => strike(n, inCircle(v, x, y, R), S.dmg, S.edge, v)); }
    } else if (S.shape === 'serial') {
      while (n.step < n.pop.length && n.bt >= n.pop[n.step][2]) { n.step++; if (n.step > 1) env.Sfx.nadePop(0.6); env.feel(0.25, S.rgb); all(n, v => strike(n, inCircle(v, n.x, n.y, R), S.dmg, S.dmg, v, { quiet: true })); }
    } else if (S.shape === 'linger') {
      if (!n.step) { n.step = 1; n.tk = 0.13; all(n, v => strike(n, inCircle(v, n.x, n.y, R), S.dmg, S.dmg, v)); }
      else if (n.bt < S.stay) { n.tk -= dt; if (n.tk <= 0) { n.tk += 0.13; if (n.step++ % 3 === 0) env.Sfx.crackle(0.2); all(n, v => strike(n, inCircle(v, n.x, n.y, R), S.tick, S.tick, v, { quiet: true })); } }
    } else if (S.shape === 'sweep') {
      // out to one side and back again at shoulder height: ducking under it is as good as running away
      const k = clamp(n.bt / S.stay, 0, 1), w = k < 0.5 ? k * 4 - 1 : 3 - k * 4, was = n.w ?? -1; n.w = w;
      const a = n.x + Math.min(was, w) * R, b = n.x + Math.max(was, w) * R, leg = k < 0.5 ? 1 : 2;
      if (leg === 2 && !n.back) { n.back = true; env.Sfx.discThrow(); }
      all(n, v => { const key = leg + '|' + v.id; if ((n.cut ||= new Set()).has(key) || v.x < a - v.fat || v.x > b + v.fat) return; n.cut.add(key); if (v.gap(v.x, n.y) < u * 0.22) strike(n, 0, S.dmg, S.dmg, v); });
    }
  }

  // ---------------- drawing
  const dashRing = (x, y, r, col, w, off) => { c.setLineDash([r * 0.24, r * 0.13]); c.lineDashOffset = off; c.lineCap = 'butt'; c.beginPath(); c.arc(x, y, r, 0, TAU); c.strokeStyle = K.INK; c.lineWidth = w + 4; c.stroke(); c.strokeStyle = col; c.lineWidth = w; c.stroke(); c.setLineDash([]); };
  function fillTone(col, a) { c.save(); c.globalAlpha *= a; c.fillStyle = K.screentone(c, col, 9, 0.34); c.fill(); c.restore(); }
  function mark(n, s, t) {
    const S = n.S, R = radius(n), k = clamp(n.t / S.fuse, 0, 1), { x, y, u } = n, tick = K.twos(t), blink = k > 0.6 && tick % 2, col = blink ? '#fff' : '#ff1f45', w = 5 * s, grow = clamp(n.t / 0.14, 0, 1);
    if (S.shape === 'pillar') {
      const w2 = R * grow; c.beginPath(); c.rect(x - w2, -20, w2 * 2, env.H() + 40); c.fillStyle = 'rgba(255,31,69,.16)'; c.fill(); fillTone('#ff1f45', 0.8);
      for (const q of [-1, 1]) { c.beginPath(); c.moveTo(x + q * w2, -20); c.lineTo(x + q * w2, env.H() + 20); K.inkStroke(c, col, w, 2.4); }
      const iw = w2 * (1 - k); for (const q of [-1, 1]) { c.beginPath(); c.moveTo(x + q * iw, -20); c.lineTo(x + q * iw, env.H() + 20); K.inkStroke(c, K.tone(S.rgb), 3 * s, 1.6); }
    } else if (S.shape === 'sweep') {
      const h = u * 0.55, w2 = R * grow; c.beginPath(); c.rect(x - w2, y - h, w2 * 2, h * 2); c.fillStyle = 'rgba(255,31,69,.18)'; c.fill(); fillTone('#ff1f45', 0.8); K.inkStroke(c, col, w * 0.8, 2.2);
      c.beginPath(); for (let i = -2; i <= 2; i++) { const q = x + (i * 0.42 + ((t * 1.6) % 0.42) - 0.2) * w2; c.moveTo(q - h * 0.4, y - h * 0.55); c.lineTo(q + h * 0.2, y); c.lineTo(q - h * 0.4, y + h * 0.55); } c.save(); c.lineJoin = 'miter'; c.strokeStyle = K.INK; c.lineWidth = 9 * s; c.stroke(); c.strokeStyle = '#ffd91a'; c.lineWidth = 5 * s; c.stroke(); c.restore();
    } else {
      const spots = S.shape === 'cluster' ? SPLIT.map(([a, b]) => [x + a * u * grow, y + b * u * grow, R * 0.62]) : [[x, y, R * grow]];
      for (const [a, b, r] of spots) {
        c.beginPath(); c.arc(a, b, r, 0, TAU); c.fillStyle = 'rgba(255,31,69,.15)'; c.fill(); fillTone('#ff1f45', 0.8);
        c.beginPath(); c.arc(a, b, r, 0, TAU); K.inkStroke(c, col, w, 2.4);
        c.beginPath(); c.arc(a, b, Math.max(2, r * (1 - k)), 0, TAU); K.inkStroke(c, K.tone(S.rgb), 3.4 * s, 1.8);
      }
      if (S.shape === 'grow') { dashRing(x, y, S.r * u, K.tone(S.rgb), 2.6 * s, t * 40); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + t, q = R + 10 * s; K.taper(c, x + Math.cos(a) * q, y + Math.sin(a) * q, x + Math.cos(a) * (q + 20 * s), y + Math.sin(a) * (q + 20 * s), 9 * s, 1.3, '#ffd91a', 1.6); } }
      else if (S.shape !== 'cluster') dashRing(x, y, R * 1.13, S.shape === 'chase' && n.t < S.fuse - S.freeze ? '#ffd91a' : K.tone(S.rgb), 3 * s, t * (S.shape === 'chase' ? 130 : 50));
    }
    // the grenade: thrown in an arc, then shivering on the spot
    const f = clamp(n.t / FLY, 0, 1);
    if (f < 1) { const gx = lerp(n.x0, x, f), gy = lerp(n.y0, y, f) - Math.sin(f * PI) * env.H() * 0.2, r = lerp(42, 15, f ** 0.7) * s; for (let i = 3; i > 0; i--) { const q = Math.max(0, f - i * 0.05); c.beginPath(); c.arc(lerp(n.x0, x, q), lerp(n.y0, y, q) - Math.sin(q * PI) * env.H() * 0.2, r * (0.55 - i * 0.12), 0, TAU); K.inkFill(c, '#fff', 1.6); } drawNade(c, n.id, gx, gy, r, n.t * 17); }
    else drawNade(c, n.id, x + (K.hash(tick) - 0.5) * 5 * s * k, y + (K.hash(tick + 3) - 0.5) * 5 * s * k, 16 * s * (1 + 0.25 * k + (blink ? 0.12 : 0)), Math.sin(t * 30) * 0.12 * k, !!blink);
  }
  // one flash of fire and smoke
  function fire(x, y, R, p, seed, rgb) {
    if (p < 0 || p >= 1) return; const e = 1 - (1 - p) * (1 - p), tk = seed + Math.floor(p * 9);
    K.puffs(c, K.cloud(c, x, y - R * 0.25 * p, R * (0.62 + 0.45 * e), seed, Math.max(0, p - 0.4) * 1.6, 9), '#fff4e2', '#a896b4', 2.6);
    const h = 1 - p * 1.7; if (h > 0) { K.puffs(c, K.cloud(c, x, y, R * 0.72 * (0.55 + 0.45 * e) * Math.min(1, h * 1.8), seed + 3, 0, 7), '#ffa31a', '#ff3a1a', 2.2); K.burst(c, x, y, R * 0.78 * h, rgb, { seed: tk, n: 12, hot: '#ffd91a', lw: 3 }); }
  }
  const zig = (x0, y0, x1, y1, d, m, seed) => Array.from({ length: m + 1 }, (_, i) => { const q = i / m, o = i && i < m ? (K.hash(seed + i * 3.3) - 0.5) * 2 * d : 0, L = Math.hypot(x1 - x0, y1 - y0) || 1; return [lerp(x0, x1, q) - (y1 - y0) / L * o, lerp(y0, y1, q) + (x1 - x0) / L * o]; });
  function wave(x, y, R, p, col, s) { if (p < 1) { c.beginPath(); c.arc(x, y, R * (0.5 + 1.1 * (1 - (1 - p) ** 3)), 0, TAU); K.inkStroke(c, col, 12 * (1 - p) * s, 2.6 * (1 - p)); } }
  function blast(n, s, t) {
    const S = n.S, R = radius(n), { x, y, u } = n, b = n.bt, p = clamp(b / S.last, 0, 1), tick = K.twos(t), col = K.tone(S.rgb);
    if (n.id === 'sniper') {
      // a cold, sharp star instead of smoke
      const h = 1 - p; wave(x, y, R, p * 1.4, '#fff', s); K.glow(c, x, y, R * 1.8, S.rgb, h);
      if (p < 0.75) { K.burst(c, x, y, R * 1.35 * (1 - (p / 0.75) ** 2), S.rgb, { seed: n.seed + (tick % 3), n: 9, inner: 0.24, jag: 0.5, lw: 3.4 }); c.beginPath(); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; K.taperPath(c, x, y, x + Math.cos(a) * R * 2.6 * Math.min(1, p * 6), y + Math.sin(a) * R * 2.6 * Math.min(1, p * 6), 16 * h * s, 1.3); } K.inkFill(c, '#eafff6', 1.8); }
    } else if (S.shape === 'one' || S.shape === 'chase') { wave(x, y, R, p * 1.5, S.shape === 'chase' ? '#ff7a00' : '#ffd91a', s); fire(x, y, R * 1.15, p, n.seed, S.rgb);
      if (n.id === 'revolver' && p < 0.6) { const q = Math.min(R * 0.8, Math.min(env.W(), env.H()) * 0.44) * (0.4 + 0.6 * Math.min(1, p * 6)) * (1 - (p / 0.6) ** 3); c.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + 0.2 * (tick % 2), l = q * (i % 2 ? 0.42 : 1); c[i ? 'lineTo' : 'moveTo'](x + Math.sin(a) * l, y - Math.cos(a) * l); } c.closePath(); K.inkFill(c, '#ffd91a', 3.6); }   // the badge flashes up as one big star
    } else if (S.shape === 'twin') {
      // the sun goes up first; the ring stays on the ground until the moon follows
      const q = b / 0.62, z = (b - S.stay) / 0.8; if (b < S.stay) { c.beginPath(); c.arc(x, y, R, 0, TAU); c.fillStyle = 'rgba(255,31,69,.14)'; c.fill(); c.beginPath(); c.arc(x, y, R, 0, TAU); K.inkStroke(c, tick % 2 ? '#fff' : '#ff1f45', 5 * s, 2.4); c.beginPath(); c.arc(x, y, Math.max(2, R * (1 - b / S.stay)), 0, TAU); K.inkStroke(c, K.tone(S.rgb2), 3.4 * s, 1.8); }
      if (q < 1) { wave(x, y, R, q * 1.5, '#ffd91a', s); fire(x, y, R * 0.95, q, n.seed, S.rgb); c.beginPath(); for (let i = 0; i < 12; i++) { const a = i / 12 * TAU + n.seed, l = R * (0.7 + 0.9 * q); K.taperPath(c, x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a) * (l + R * 0.4 * (1 - q)), y + Math.sin(a) * (l + R * 0.4 * (1 - q)), 14 * (1 - q) * s, 1.3); } K.inkFill(c, '#ffd91a', 2); }
      if (z >= 0 && z < 1) { wave(x, y, R, z * 1.5, '#cfe6ff', s); fire(x, y, R * 1.15, z, n.seed + 5, S.rgb2); const l = R * 0.72 * Math.min(1, z * 7) * (1 - z ** 3); if (z < 0.7) { c.beginPath(); c.arc(x, y, l, 0.35 * PI, 1.65 * PI); c.arc(x + l * 0.42, y, l * 0.86, 1.6 * PI, 0.4 * PI, true); c.closePath(); K.inkFill(c, '#eaf4ff', 3.4); } }
    } else if (S.shape === 'cluster') SPLIT.forEach(([a, q, d], i) => { fire(x + a * u, y + q * u, R * 0.85, (b - d) / 0.62, n.seed + i * 7, S.rgb); });
    else if (S.shape === 'serial') { n.pop.forEach(([a, q, d], i) => { const k = (b - d) / 0.34; if (k >= 0 && k < 1) { const r = u * 0.95 * (0.5 + 0.7 * k); K.burst(c, x + a * u, y + q * u, r * Math.min(1, (1 - k) * 2.4), i % 2 ? '255,190,20' : S.rgb, { seed: i * 5 + n.seed, n: 11, inner: 0.46, hot: '#fff', lw: 2.6 }); c.beginPath(); for (let j = 0; j < 7; j++) { const g = j / 7 * TAU + i, l = r * (0.7 + k); K.taperPath(c, x + a * u + Math.cos(g) * l, y + q * u + Math.sin(g) * l + k * k * 26 * s, x + a * u + Math.cos(g) * (l + 18 * s), y + q * u + Math.sin(g) * (l + 18 * s) + k * k * 26 * s, 1.3, 7 * (1 - k) * s); } K.inkFill(c, j3(i), 1.5); } }); if (b > S.stay) K.puffs(c, K.cloud(c, x, y - u * p, R * 0.6, n.seed, (b - S.stay) / (S.last - S.stay), 8), '#fff4e2', '#a896b4', 2.2); }
    else if (S.shape === 'pillar') {
      const h = p < 0.12 ? p / 0.12 : 1 - (p - 0.12) / 0.88, w = R * (0.35 + 0.75 * h); K.glow(c, x, y, R * 2.4, S.rgb, h);
      if (p < 0.8) { c.beginPath(); const N = 14, HH = env.H() + 40; for (let i = 0; i <= N; i++) c[i ? 'lineTo' : 'moveTo'](x - w * h * (0.8 + 0.5 * K.hash(tick * 3 + i)), -20 + HH * i / N); for (let i = N; i >= 0; i--) c.lineTo(x + w * h * (0.8 + 0.5 * K.hash(tick * 5 + i + 40)), -20 + HH * i / N); c.closePath(); K.inkFill(c, col, 3.2); c.fillStyle = '#eaf6ff'; c.fillRect(x - w * h * 0.5, -20, w * h, HH); }
      if (h > 0.15) for (let i = 0; i < 3; i++) K.bolt(c, zig(x + (i - 1) * R * 0.5, -10, x + (K.hash(tick + i) - 0.5) * R * 1.6, env.H() * (0.75 + 0.25 * K.hash(i + tick * 2)), R * 0.5, 9, tick * 7 + i * 31), S.rgb, 2.6 * h * s);
      wave(x, y, R, p * 1.4, '#fff', s);
    } else if (S.shape === 'linger') {
      const live = b < S.stay, h = live ? 1 : 1 - (b - S.stay) / (S.last - S.stay); if (h <= 0) return;
      c.beginPath(); c.arc(x, y, R * h, 0, TAU); c.fillStyle = 'rgba(70,60,200,.28)'; c.fill(); K.inkStroke(c, tick % 2 ? '#fff' : col, 5 * s * h, 2.4); K.glow(c, x, y, R * 1.2, S.rgb, 0.7 * h);
      for (let i = 0; i < 7; i++) { const a = i / 7 * TAU + K.hash(tick + i) * 0.8, a2 = a + 1.4 + K.hash(tick * 2 + i) * 2.4; K.bolt(c, i < 4 ? zig(x, y, x + Math.cos(a) * R * h, y + Math.sin(a) * R * h, R * 0.17, 5, tick * 11 + i * 17) : zig(x + Math.cos(a) * R * h, y + Math.sin(a) * R * h, x + Math.cos(a2) * R * h, y + Math.sin(a2) * R * h, R * 0.2, 6, tick * 13 + i * 19), S.rgb, (i < 4 ? 1.9 : 1.3) * h * s); }
      if (b < 0.25) K.burst(c, x, y, R * (1 - b * 2.4), S.rgb, { seed: tick, n: 13, inner: 0.4 });
    } else if (S.shape === 'grow') {
      // everything rushes into the middle, then snaps
      const k = clamp(p / 0.45, 0, 1), q = R * (1.25 * (1 - k * k) + 0.1); if (p < 0.5) { c.beginPath(); for (let i = 0; i < 26; i++) { const a = i / 26 * TAU + K.hash(i) + p * 2, l = q * (0.8 + 0.9 * K.hash(i * 3)); K.taperPath(c, x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a) * (l + 46 * s), y + Math.sin(a) * (l + 46 * s), 1.3, 9 * s); } K.inkFill(c, '#e3c4ff', 1.7); K.burstPath(c, x, y, q, { n: 16, inner: 0.66, seed: tick, jag: 0.5 }); K.inkFill(c, col, 3); c.beginPath(); c.arc(x, y, q * 0.6, 0, TAU); c.fillStyle = K.INK; c.fill(); }
      else { const z = (p - 0.5) * 2; wave(x, y, R, z, '#e3c4ff', s * 1.4); K.burst(c, x, y, R * 1.05 * (1 - z), S.rgb, { seed: tick, n: 15, inner: 0.34, lw: 3.4 }); }
    } else if (b < S.stay + 0.05) {
      const X = x + (n.w ?? -1) * R, dir = b < S.stay / 2 ? -1 : 1, r = u * 0.95; c.beginPath(); K.taperPath(c, X + dir * r * 4.4, y, X, y, 1.3, r * 1.2); K.inkFill(c, col, 2.4); c.beginPath(); K.taperPath(c, X + dir * r * 2.8, y, X, y, 1.3, r * 0.5); c.fillStyle = '#fff'; c.fill();
      c.save(); c.translate(X, y); c.scale(1, 0.55); drawNade(c, 'disc', 0, 0, r, t * 34); c.restore();
      c.beginPath(); for (let i = 0; i < 9; i++) { const a = PI * (dir > 0 ? 1 : 0) + (K.hash(tick + i) - 0.5) * 2, l = r * (0.9 + K.hash(i + tick * 2)); K.taperPath(c, X + Math.cos(a) * l * -1, y + Math.sin(a) * l * 0.7, X - Math.cos(a) * (l + 22 * s), y + Math.sin(a) * (l + 22 * s) * 0.7, 6 * s, 1.3); } K.inkFill(c, '#ffd91a', 1.5);
    }
  }
  const j3 = i => ['#ffd91a', '#fff', '#ff5a6e'][i % 3];
  return {
    list: A, throwAt, update,
    clear() { A.length = 0; },
    draw(t) { if (!A.length) return; const s = env.U(); c.save(); c.lineCap = c.lineJoin = 'round'; for (const n of A) if (n.on) { c.save(); n.bt < 0 ? mark(n, s, t) : blast(n, s, t); c.restore(); } c.restore(); },
  };
}

// ---------------- the other side of it: "a grenade is coming at you"
export function createIncoming({ ctx: c, W, H, U, Sfx, boom, vib }) {
  let L = [];
  return {
    get on() { return L.length > 0; }, clear() { L = []; },
    add(id) { const S = nadeOf(id); L.push({ id: S === NADES.rifle ? 'rifle' : id, S, t: 0, beep: 0.1, dead: 0 }); if (L.length > 3) L.shift(); Sfx.say('nade'); Sfx.alarm(1); vib([70, 40, 70]); },
    // the thrower's phone reports the outcome
    end(hit) { const q = L.find(o => !o.dead); if (!q) return; q.dead = 0.01; if (!hit) { boom(W() / 2, H() * 0.36, '피했다!!', 86, { col: '#7dff2e', hot: '#fff', life: 1.1 }); Sfx.say('dodge'); Sfx.ui(1500); Sfx.ui(2000); } },
    update(dt) {
      for (const q of L) { q.t += dt; if (q.dead) q.dead += dt; q.beep -= dt; if (q.beep <= 0 && q.t < q.S.fuse) { q.beep = lerp(0.26, 0.08, q.t / q.S.fuse); Sfx.ui(1500); } }
      L = L.filter(q => q.t < q.S.fuse + (q.S.stay || 0) + 1.2 && !(q.dead > 0.15));
    },
    draw(t) {
      const q = L.find(o => !o.dead && o.t < o.S.fuse + (o.S.stay || 0.1)); if (!q) return; const s = U(), tick = K.twos(t), k = clamp(q.t / q.S.fuse, 0, 1), x = W() / 2, land = W() > H(), y = H() * (land ? 0.42 : 0.33), r = 44 * s, col = tick % 2 ? '#ff1f45' : '#ff7a00';
      K.focusLines(c, W(), H(), { k: 0.85, seed: tick, n: 34, r0: 0.7, cols: [K.INK, '#ff1f45'], w: 1.8 });
      c.save(); c.lineCap = 'round'; K.burst(c, x, y, r * (1.75 + 0.12 * (tick % 2)), '255,217,26', { seed: tick % 4, n: 16, inner: 0.76, hot: '#fff' });
      c.beginPath(); c.arc(x, y, r * 1.12, -PI / 2, -PI / 2 + TAU * (1 - k)); K.inkStroke(c, col, 8 * s, 2.6); drawNade(c, q.id, x, y, r * 0.62, Math.sin(t * 22) * 0.16, k > 0.6 && tick % 2);
      K.letter(c, '수류탄!!', x, y - r * 2.15, 58 * s, { col: '#ff1f45', hot: '#ffd91a', rot: -0.05 + (K.hash(tick) - 0.5) * 0.04 }); c.restore();
      K.tag(c, q.S.hint, x, y + r * 2.15, { size: Math.round(Math.min(23 * s, W() * 0.8 / (q.S.hint.length * 0.8))), col: '#fff', bg: '#ff1f45', edge: K.INK, align: 'center' });
    },
  };
}
