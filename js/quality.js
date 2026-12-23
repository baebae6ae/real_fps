// One place that decides how much picture the phone can afford. It watches the real time between frames during play and
// steps down quickly when they get long, back up slowly when there is room, and remembers the result for next time.
const LEVELS = [
  // dpr: effects canvas, gun: weapon render, toon/fps: comic filter (short side in px, pictures per second),
  // sh: redraw the weapon's shadow every n frames, half: weapon drawn every second frame, fx: amount of sparks (0..2), rob: robot width
  { dpr: 2, gun: 2, msaa: 4, toon: 520, fps: 60, sh: 1, half: false, fx: 2, rob: 1000 },
  { dpr: 1.5, gun: 1.5, msaa: 0, toon: 420, fps: 31, sh: 3, half: false, fx: 2, rob: 720 },
  { dpr: 1.25, gun: 1.25, msaa: 0, toon: 340, fps: 31, sh: 6, half: true, fx: 1, rob: 560 },
  { dpr: 1, gun: 1, msaa: 0, toon: 270, fps: 21, sh: 12, half: true, fx: 0, rob: 420 },
  { dpr: 1, gun: 1, msaa: 0, toon: 220, fps: 16, sh: 12, half: true, fx: 0, rob: 360 },        // the comic filter goes off here, unless it was asked for
];
const WORST = LEVELS.length - 1, touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window, BEST = touch ? 1 : 0;
const KEY = 'yg-quality';
let saved = null; try { saved = localStorage.getItem(KEY); } catch (e) { /* private mode */ }
const start = saved === null || !(saved >= BEST) ? (touch ? 2 : 0) : Math.min(WORST - 1, +saved);

export const Q = { level: start, L: LEVELS[start], WORST, onChange: null, tick, rest, wait: () => { hold = 1.5; n = sum = 0; } };

let n = 0, sum = 0, good = 0, bad = 0, hold = 1.5, upAt = -1e9, clock = 0, cap = BEST, base = [], basis = 1 / 60;
function go(l) {
  Q.level = l; Q.L = LEVELS[l]; n = sum = good = bad = 0; hold = 1;                    // let the new size settle before judging it
  try { localStorage.setItem(KEY, String(Math.min(l, WORST - 1))); } catch (e) { /* private mode */ }
  if (Q.onChange) Q.onChange(l);
}
// menus: nothing heavy is drawn, so this shows how fast the browser is willing to go (battery saver = 30 a second)
function rest(dt) {
  hold = 1.5; n = sum = 0;
  if (!(dt > 0 && dt < 0.1)) return;
  base.push(dt); if (base.length < 45) return;
  base.sort((a, b) => a - b); basis = base[8] > 0.0305 && base[36] < 0.036 ? 1 / 30 : 1 / 60; base = [];
}
function tick(dt) {
  if (window.__noAdapt || dt > 0.6) return;                                      // tab was away
  clock += dt;
  if (hold > 0) { hold -= dt; return; }
  n++; sum += dt;
  if (sum < 1.2) return;
  const avg = sum / n; n = sum = 0;
  if (avg > basis * 1.32) {                                                      // under about 45 frames a second
    good = 0;
    // giving up the comic filter is the very last resort: 7 s in a row under 24 frames
    if (Q.level === WORST - 1) { bad = avg > 1 / 24 ? bad + 1 : 0; if (bad < 6) return; }
    if (Q.level < WORST) { if (clock - upAt < 25) cap = Q.level + 1; go(Math.min(WORST, Q.level + (avg > basis * 2.6 && Q.level < 2 ? 2 : 1))); }
  } else if (avg < basis * 1.08) {
    bad = 0;
    good += 1.2;
    if (good > 18 && Q.level > cap) { upAt = clock; go(Q.level - 1); }
  } else good = 0;
}
