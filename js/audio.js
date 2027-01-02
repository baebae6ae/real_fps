// Procedural sound — every effect and the music are synthesized with WebAudio (no audio files).
let ctx = null, master, sfx, mus, noiseBuf;
let muted = false;
let music = null;
const lines = {};
let fireVoice = null;       // recorded "발사!" shout: a file, so it lands at the same instant on every phone

// iPhone: game sound plays even with the silent switch on (the game has its own sound button). Must be called from a tap
let keeper = null;
function loud() {
  try {
    if (navigator.audioSession) { if (navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; return; }
    if (!/iP(hone|ad|od)/.test(navigator.userAgent) && !(/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1)) return;
    // older iOS: a looping silent sound file switches the page over to media playback
    if (!keeper) {
      const n = 4000, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer), w = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
      w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
      keeper = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); keeper.loop = true; keeper.setAttribute('playsinline', '');
    }
    if (keeper.paused) keeper.play().catch(() => {});
  } catch (e) { /* not supported */ }
}
// a call, another app or the camera starting can stop the sound: bring it back (iOS calls that state "interrupted")
function wake() {
  if (!ctx || document.hidden) return;
  loud(); if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
for (const e of ['touchend', 'click']) document.addEventListener(e, wake, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) { if (keeper) keeper.pause(); ctx.suspend().catch(() => {}); } else wake();
});

function init() {
  if (ctx) { wake(); return; }
  loud();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 6;
  comp.attack.value = 0.003; comp.release.value = 0.2;
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9;
  master.connect(comp); comp.connect(ctx.destination);
  sfx = ctx.createGain(); sfx.gain.value = 1; sfx.connect(master);
  mus = ctx.createGain(); mus.gain.value = 0.32; mus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

const ok = () => ctx && ctx.state === 'running';
const T = () => ctx.currentTime;

function tone(type, f0, f1, dur, vol, dest = sfx, t = T(), attack = 0.002) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest);
  o.start(t); o.stop(t + dur + 0.05);
  return o;
}

function noise(dur, vol, ftype = 'lowpass', f0 = 4000, f1 = 300, q = 0.8, dest = sfx, t = T()) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = ftype; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(dest);
  s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.05);
}

export const Sfx = {
  init,
  get muted() { return muted; },
  setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.9; },

  shot(od, n = 0) {
    if (!ok()) return;
    if (od) {
      tone('sawtooth', 900, 60, 0.32, 0.3);
      tone('sine', 140, 30, 0.45, 0.7);
      noise(0.3, 0.5, 'bandpass', 2600, 300, 0.7);
      tone('square', 2400, 600, 0.12, 0.08);
    } else {
      tone('sawtooth', 1500 + Math.random() * 200, 110, 0.13, 0.2);
      tone('square', 420, 70, 0.09, 0.12);
      tone('sine', 110, 40, 0.12, 0.45);
      noise(0.07, 0.36, 'bandpass', 3800, 900, 0.9);
      tone('triangle', n % 2 ? 2900 : 2500, 1700, 0.03, 0.07, sfx, T() + 0.035);   // action cycling
      noise(0.22, 0.1, 'lowpass', 1600, 200, 0.6, sfx, T() + 0.03);                 // tail
    }
  },
  // LX-09: capacitor snap + heavy positron boom
  snipe(od) {
    if (!ok()) return;
    tone('square', 3200, 900, 0.05, 0.12);
    tone('sawtooth', od ? 700 : 520, 40, 0.5, 0.36);
    tone('sine', 90, 28, 0.7, 0.8);
    noise(0.45, 0.6, 'lowpass', 5200, 180, 0.6);
    noise(0.12, 0.35, 'bandpass', 2400, 800, 1.2);
    noise(0.02, 0.8, 'highpass', 8000, 5000, 0.7);                                   // crack
    noise(1.1, 0.16, 'lowpass', 900, 90, 0.6, sfx, T() + 0.12);                      // rolling echo
    tone('square', 520, 180, 0.06, 0.12, sfx, T() + 0.3);                            // barrel returns
  },
  // VR-11: rails dump their charge — whip-crack + falling zap + sub boom
  rail(k = 1, od) {
    if (!ok()) return;
    noise(0.03, 0.9, 'highpass', 9000, 6000, 0.7);
    tone('sawtooth', 4200, 140, 0.18 + 0.2 * k, 0.22 + 0.2 * k);
    tone('square', od ? 1600 : 1200, 60, 0.3 + 0.25 * k, 0.14 + 0.1 * k);
    tone('sine', 120, 24, 0.5 + 0.4 * k, 0.5 + 0.45 * k);
    noise(0.3 + 0.4 * k, 0.4 + 0.3 * k, 'bandpass', 5200, 300, 0.9);
    for (let i = 0; i < 3; i++) tone('sine', 2600 + i * 900, 900, 0.25, 0.05, sfx, T() + 0.02 + i * 0.03);
  },
  // capacitor whine that climbs with the charge; returns a handle: set(0..1), stop()
  railCharge() {
    if (!ok()) return { set() {}, stop() {} };
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = 'sawtooth'; o2.type = 'sine';
    f.type = 'bandpass'; f.Q.value = 3; f.frequency.value = 900;
    g.gain.value = 0.0001;
    o.connect(f); o2.connect(g); f.connect(g); g.connect(sfx);
    o.frequency.value = 90; o2.frequency.value = 300;
    o.start(); o2.start();
    g.gain.exponentialRampToValueAtTime(0.06, T() + 0.08);
    let dead = false;
    return {
      set(k) {
        if (dead) return;
        const t = T();
        o.frequency.setTargetAtTime(90 + k * 620 + (k >= 1 ? Math.sin(t * 50) * 30 : 0), t, 0.03);
        o2.frequency.setTargetAtTime(300 + k * 2600, t, 0.03);
        f.frequency.setTargetAtTime(700 + k * 3800, t, 0.03);
        g.gain.setTargetAtTime(0.05 + k * 0.09, t, 0.05);
      },
      stop() {
        if (dead) return; dead = true;
        const t = T();
        g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.02);
        o.stop(t + 0.15); o2.stop(t + 0.15);
      },
    };
  },
  // SG-04: wide boom + hiss, then the hex drum indexes
  scatter(od) {
    if (!ok()) return;
    noise(0.5, 1, 'lowpass', 4200, 90, 0.5);
    tone('sine', 110, 30, 0.45, 1);
    tone('sawtooth', od ? 520 : 380, 50, 0.22, 0.25);
    noise(0.08, 0.6, 'bandpass', 3000, 1200, 0.8);
    noise(0.4, 0.2, 'highpass', 8000, 3000, 0.5, sfx, T() + 0.05);
  },
  // ARC-7: buzzing hum + random crackle while the trigger is held; handle: stop()
  arcStart() {
    if (!ok()) return { set() {}, stop() {} };
    const len = Math.floor(ctx.sampleRate * 0.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() < 0.012 ? (Math.random() * 2 - 1) : 0) + (Math.random() * 2 - 1) * 0.08;
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 118;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const g = ctx.createGain(); g.gain.value = 0.0001;
    s.connect(hp); hp.connect(g); o.connect(lp); lp.connect(g); g.connect(sfx);
    s.start(); o.start();
    g.gain.exponentialRampToValueAtTime(0.22, T() + 0.05);
    tone('square', 2400, 600, 0.08, 0.1);
    let dead = false;
    return {
      set(locked) {
        if (dead) return;
        const t = T();
        o.frequency.setTargetAtTime(locked ? 160 + Math.random() * 30 : 118, t, 0.02);
        lp.frequency.setTargetAtTime(locked ? 2200 : 900, t, 0.05);
      },
      stop() {
        if (dead) return; dead = true;
        const t = T();
        g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.03);
        s.stop(t + 0.2); o.stop(t + 0.2);
        tone('sine', 900, 120, 0.15, 0.06);
      },
    };
  },
  // TY-20: one round, and the motor behind it
  gat(od, n = 0) {
    if (!ok()) return;
    const j = 1 + (n % 3) * 0.05;
    noise(0.07, 0.62, 'lowpass', 3800 * j, 260, 0.7);
    tone('sine', 150 * j, 44, 0.08, 0.55);
    tone('square', (od ? 520 : 340) * j, 70, 0.05, 0.14);
    if (n % 4 === 0) noise(0.05, 0.16, 'bandpass', 5200, 3000, 3, sfx, T() + 0.05);
  },
  gatSpin() {
    if (!ok()) return { set() {}, stop() {} };
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o2.type = 'square'; lp.type = 'lowpass'; lp.frequency.value = 500; g.gain.value = 0.0001;
    o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(sfx); o.start(); o2.start();
    let dead = false;
    return {
      set(k) { if (dead) return; const t = T(); o.frequency.setTargetAtTime(40 + 210 * k, t, 0.04); o2.frequency.setTargetAtTime(81 + 430 * k, t, 0.04); lp.frequency.setTargetAtTime(400 + 1500 * k, t, 0.05); g.gain.setTargetAtTime(0.02 + 0.07 * k, t, 0.05); },
      stop() { if (dead) return; dead = true; const t = T(); g.gain.setTargetAtTime(0.0001, t, 0.06); o.stop(t + 0.4); o2.stop(t + 0.4); },
    };
  },
  // GV-3: a heavy gulp, then everything is pulled in and snaps shut
  orb() {
    if (!ok()) return;
    tone('sine', 60, 210, 0.3, 0.8); tone('sine', 210, 34, 0.7, 0.7, sfx, T() + 0.06);
    tone('sawtooth', 90, 46, 0.6, 0.12); noise(0.5, 0.3, 'bandpass', 260, 1400, 2.2);
    tone('triangle', 880, 220, 0.5, 0.08, sfx, T() + 0.04);
  },
  well(d = 1.2) {
    if (!ok()) return;
    tone('sine', 46, 30, d, 0.85); tone('sine', 1400, 90, d * 0.8, 0.12);
    noise(d, 0.42, 'bandpass', 3200, 140, 1.3); noise(0.12, 0.7, 'lowpass', 2400, 200, 0.7);
    tone('sawtooth', 70, 34, d, 0.14);
  },
  // DM-2: the pan spits, then a deep black-powder boom; the right gun sits lower than the left
  musket(h = 0) {
    if (!ok()) return;
    const t = T(), k = h ? 1.18 : 1;
    noise(0.05, 0.5, 'highpass', 6500, 3500, 1, sfx, t); noise(0.03, 1, 'highpass', 8000, 4200, 0.7, sfx, t + 0.018);
    noise(0.34, 1, 'lowpass', 5200 * k, 110, 0.6, sfx, t + 0.018); tone('sine', 178 * k, 34, 0.4, 0.95, sfx, t + 0.018); tone('sawtooth', 520 * k, 48, 0.16, 0.24, sfx, t + 0.018);
    noise(0.42, 0.2, 'highpass', 4200, 2400, 0.7, sfx, t + 0.1); tone('triangle', h ? 1568 : 1175, h ? 1560 : 1170, 0.3, 0.07, sfx, t + 0.03);
  },
  gemOut() { if (ok()) for (const [d, f] of [[0, 1760], [0.06, 2349]]) { const t = T() + d; noise(0.03, 0.6, 'highpass', 5000, 3200, 1, sfx, t); tone('triangle', f, f * 1.4, 0.32, 0.16, sfx, t); tone('square', 420, 160, 0.05, 0.16, sfx, t); } },
  gemIn(i) { if (ok()) { const f = i ? 1976 : 1480; tone('sine', f, f, 0.4, 0.16); tone('triangle', f * 1.5, f * 1.5, 0.28, 0.08, sfx, T() + 0.03); noise(0.2, 0.16, 'highpass', 5200, 8000, 1); } },
  palm(i = 0) { if (ok()) { noise(0.05, 0.9, 'bandpass', i ? 1500 : 1900, 700, 1.1); tone('sine', i ? 150 : 180, 55, 0.14, 0.8); tone('square', 520, 210, 0.05, 0.18, sfx, T() + 0.01); } },
  clash() { if (ok()) { this.cock(); const t = T() + 0.02; noise(0.05, 1, 'highpass', 5200, 3000, 0.9, sfx, t); tone('sine', 210, 60, 0.16, 0.7, sfx, t); for (const [f, v] of [[1245, 0.16], [1865, 0.13], [2794, 0.1], [4186, 0.06]]) tone('triangle', f, f * 0.995, 0.8, v, sfx, t); } },
  // RB-5: ringing steel
  discThrow() {
    if (!ok()) return;
    noise(0.05, 0.6, 'bandpass', 2600, 1200, 1.4); tone('sine', 170, 60, 0.12, 0.5);
    for (const f of [1900, 2870, 4310]) tone('sine', f, f * 1.25, 0.34, 0.07);
    noise(0.34, 0.26, 'bandpass', 3400, 7200, 3);
  },
  discHit(n = 1) {
    if (!ok()) return;
    const k = 2 ** ((n - 1) / 6);
    noise(0.09, 0.8, 'highpass', 5200, 2400, 0.8); tone('sine', 130, 48, 0.14, 0.6);
    for (const f of [1320, 2210, 3490]) tone('triangle', f * k, f * k * 0.98, 0.42, 0.1);
    tone('sawtooth', 900 * k, 300, 0.1, 0.16);
  },
  discCatch() { if (ok()) { noise(0.04, 0.5, 'bandpass', 2400, 1300, 1.6); tone('square', 520, 200, 0.05, 0.14); tone('sine', 2600, 2500, 0.16, 0.05); } },
  zap() {
    if (!ok()) return;
    tone('square', 1800 + Math.random() * 1500, 300, 0.05, 0.05);
  },
  // MX-6: tube pop + rocket whoosh; boom on impact
  launch() {
    if (!ok()) return;
    tone('sine', 200, 60, 0.12, 0.5);
    noise(0.05, 0.6, 'bandpass', 1800, 800, 1.2);
    noise(0.55, 0.35, 'bandpass', 900, 4200, 1.4, sfx, T() + 0.03);
    tone('sawtooth', 300, 900, 0.4, 0.05, sfx, T() + 0.03);
  },
  impact(big) {
    if (!ok()) return;
    noise(big ? 0.7 : 0.45, 0.8, 'lowpass', 3600, 60, 0.6);
    tone('sine', 160, 30, big ? 0.6 : 0.4, 0.8);
    noise(0.08, 0.35, 'highpass', 7000, 2500);
  },
  // seeker beeps while a missile lock builds up: each one higher than the last
  lockTick(i) {
    if (!ok()) return;
    tone('square', 1300 + i * 260, 1300 + i * 260, 0.05, 0.045);
  },
  lockOn() {
    if (!ok()) return;
    tone('square', 2800, 2800, 0.04, 0.05);
    tone('square', 3600, 3600, 0.05, 0.05, sfx, T() + 0.06);
  },
  reload() {
    if (!ok()) return;
    tone('sine', 300, 1400, 0.22, 0.07);
    tone('triangle', 1800, 2200, 0.05, 0.06, undefined, T() + 0.2);
  },
  // ---- magazine reload: release whine -> blow-out -> slam -> charge-up rack
  reloadStart() {
    if (!ok()) return;
    tone('square', 900, 2400, 0.12, 0.05);
    noise(0.06, 0.25, 'bandpass', 3000, 2000, 3);
    tone('sine', 1200, 300, 0.18, 0.07, sfx, T() + 0.05);
  },
  magOut() {
    if (!ok()) return;
    noise(0.04, 0.6, 'highpass', 4000, 2500, 1);                 // latch
    tone('square', 260, 90, 0.08, 0.25);
    noise(0.55, 0.5, 'bandpass', 6000, 900, 0.7, sfx, T() + 0.02); // pressurised vent
    tone('sawtooth', 180, 40, 0.35, 0.25, sfx, T() + 0.02);         // energy dumping
    tone('sine', 2400, 600, 0.3, 0.06, sfx, T() + 0.03);
  },
  magIn() {
    if (!ok()) return;
    tone('sine', 140, 45, 0.28, 0.95);                             // body thump
    noise(0.05, 0.9, 'lowpass', 6000, 900, 0.8);                    // metal slam
    tone('square', 700, 320, 0.05, 0.25);
    noise(0.03, 0.5, 'highpass', 6000, 4000, 1, sfx, T() + 0.06);   // lock click
    tone('triangle', 2600, 2600, 0.04, 0.12, sfx, T() + 0.06);
    tone('sawtooth', 120, 1800, 0.32, 0.14, sfx, T() + 0.08);       // cells energise
    tone('sine', 600, 3200, 0.3, 0.07, sfx, T() + 0.1);
  },
  rack() {
    if (!ok()) return;
    noise(0.05, 0.7, 'bandpass', 2500, 1200, 1.5);
    tone('square', 480, 180, 0.06, 0.25);
    noise(0.04, 0.6, 'highpass', 5000, 3000, 1, sfx, T() + 0.07);
    tone('square', 1900, 1900, 0.05, 0.1, sfx, T() + 0.08);
    noise(0.35, 0.25, 'highpass', 7000, 2500, 0.6, sfx, T() + 0.08); // vent hiss
    tone('sine', 1500, 2600, 0.12, 0.06, sfx, T() + 0.14);
    tone('sine', 2600, 2600, 0.12, 0.05, sfx, T() + 0.26);
  },
  // ---- beats of the per-weapon reloads
  whoosh(v = 1) { if (ok()) { noise(0.24, 0.32 * v, 'bandpass', 500, 2600, 1.4); noise(0.16, 0.2 * v, 'bandpass', 2600, 500, 1.4, sfx, T() + 0.14); } },
  clank(i = 0) { if (ok()) { noise(0.045, 0.6, 'bandpass', i ? 1800 : 2800, 900, 1.6); tone('square', i ? 380 : 620, 170, 0.055, 0.2); tone('triangle', 2100, 1900, 0.05, 0.07); } },
  servo(open) { if (ok()) { tone('sawtooth', open ? 180 : 620, open ? 620 : 180, 0.16, 0.09); noise(0.05, 0.5, 'bandpass', 2400, 1200, 1.4); tone('square', 300, 140, 0.05, 0.16, sfx, T() + 0.14); } },
  steam(d = 0.5) { if (ok()) { noise(d, 0.42, 'highpass', 5200, 2200, 0.7); noise(d * 0.7, 0.2, 'bandpass', 1800, 700, 1.1); } },
  crackle(d = 0.3) { if (ok()) for (let i = 0; i < 7; i++) { const t = T() + Math.random() * d; tone('square', 1400 + Math.random() * 2600, 260, 0.035, 0.07, sfx, t); noise(0.025, 0.3, 'highpass', 6000, 3500, 1, sfx, t); } },
  riser(d = 0.28) { if (ok()) { tone('sawtooth', 110, 1500, d, 0.12, sfx, T(), d * 0.6); tone('sine', 300, 3200, d, 0.08, sfx, T(), d * 0.6); } },
  pip(i) { if (ok()) { tone('sine', 520 * 2 ** (i / 6), 520 * 2 ** (i / 6), 0.09, 0.14); tone('square', 1040 * 2 ** (i / 6), 1040 * 2 ** (i / 6), 0.03, 0.05); } },
  // sounds that belong to one gun only
  gas() { if (ok()) { noise(0.03, 0.6, 'highpass', 4500, 3000, 1); noise(0.7, 0.55, 'bandpass', 7000, 1400, 0.6, sfx, T() + 0.015); tone('triangle', 1500, 1420, 0.5, 0.09, sfx, T() + 0.02); } },          // sniper breech opens
  slot() { if (ok()) { noise(0.09, 0.35, 'bandpass', 900, 2400, 1.8); tone('sine', 420, 160, 0.09, 0.5, sfx, T() + 0.06); tone('triangle', 1960, 1960, 0.28, 0.1, sfx, T() + 0.07); } },                 // long cell laid in
  breech() { if (ok()) { tone('sine', 105, 32, 0.5, 1); noise(0.06, 1, 'lowpass', 4200, 700, 0.8); tone('square', 330, 120, 0.08, 0.3); noise(0.03, 0.6, 'highpass', 6000, 4000, 1, sfx, T() + 0.11); tone('triangle', 1250, 1210, 0.55, 0.1, sfx, T() + 0.02); } },
  drop(d = 0.2) { if (ok()) { tone('sine', 1900, 210, d, 0.22); tone('sawtooth', 950, 105, d, 0.08); noise(d, 0.25, 'bandpass', 3400, 500, 2); } },        // spike falls down the rails
  spike() { if (ok()) { tone('sine', 92, 38, 0.55, 1); noise(0.05, 0.9, 'lowpass', 5000, 800, 0.8); tone('triangle', 784, 770, 0.6, 0.14); tone('triangle', 1175, 1160, 0.5, 0.08); } },
  pump(delay = 0) { if (ok()) for (const [t, f] of [[0, 1500], [0.085, 2300]]) { noise(0.06, 1, 'bandpass', f, 700, 1.1, sfx, T() + delay + t); tone('square', f * 0.17, 90, 0.07, 0.35, sfx, T() + delay + t); tone('sine', 130, 50, 0.12, 0.6, sfx, T() + delay + t); } },
  glass() { if (ok()) { noise(0.05, 0.9, 'highpass', 5200, 3800, 0.8); tone('sine', 260, 60, 0.1, 0.4); for (let i = 0; i < 9; i++) { const f = 2300 + Math.random() * 3600; tone('triangle', f, f * 0.97, 0.1 + Math.random() * 0.14, 0.09, sfx, T() + 0.015 + Math.random() * 0.3); } } },
  screw(i = 0) { if (ok()) for (let k = 0; k < 5; k++) { noise(0.016, 0.42, 'bandpass', 2500 + i * 500 + k * 120, 1700, 2.6, sfx, T() + k * 0.019); tone('square', 820 + i * 220 + k * 45, 700 + i * 220, 0.014, 0.07, sfx, T() + k * 0.019); } },
  ignite() { if (ok()) { tone('sawtooth', 60, 60, 0.6, 0.24); tone('square', 120, 118, 0.5, 0.1); noise(0.12, 0.8, 'highpass', 3800, 2200, 0.8); tone('sine', 3600, 900, 0.2, 0.14); } },                      // the tube catches
  rails() { if (ok()) { tone('sine', 150, 40, 0.3, 0.95); noise(0.05, 0.9, 'bandpass', 3200, 1200, 1); tone('square', 3000, 180, 0.14, 0.2); tone('sine', 700, 2800, 0.35, 0.1, sfx, T() + 0.06); for (let i = 0; i < 5; i++) noise(0.025, 0.5, 'highpass', 6500, 3000, 1, sfx, T() + 0.05 + i * 0.05); } },                      // rails clamp shut, full of current
  tubeOff() { if (ok()) { noise(0.5, 0.75, 'bandpass', 900, 3400, 0.8); noise(0.35, 0.5, 'highpass', 5200, 2200, 0.7); tone('sawtooth', 160, 620, 0.3, 0.22); tone('sine', 110, 50, 0.18, 0.7); } },
  ram(i) { if (ok()) { tone('sine', 190 + i * 14, 70, 0.08, 0.5); noise(0.035, 0.55, 'bandpass', 2600, 1300, 1.5); tone('square', 900 + i * 130, 900 + i * 130, 0.03, 0.07, sfx, T() + 0.03); } },
  pops() { if (ok()) for (let i = 0; i < 6; i++) { const t = T() + i * 0.035; tone('sine', 520 - i * 30, 1300 - i * 60, 0.05, 0.3, sfx, t); noise(0.05, 0.3, 'bandpass', 2600, 900, 1, sfx, t); } },
  barrelShut() { if (ok()) { tone('sine', 125, 36, 0.4, 1); noise(0.08, 1, 'lowpass', 3200, 500, 0.8); tone('square', 210, 80, 0.12, 0.35); this.pump(0.1); } },
  podShut() { if (ok()) { tone('sine', 125, 36, 0.4, 1); noise(0.08, 1, 'lowpass', 3200, 500, 0.8); tone('square', 210, 80, 0.12, 0.35); tone('square', 1568, 1568, 0.06, 0.1, sfx, T() + 0.14); tone('square', 2093, 2093, 0.1, 0.1, sfx, T() + 0.22); } },
  belt(d) { if (ok()) for (let t = 0, k = 0.075; t < d; t += k, k = Math.max(0.026, k * 0.92)) { noise(0.02, 0.45, 'bandpass', 3000 + Math.random() * 1500, 1800, 2, sfx, T() + t); tone('triangle', 2500 + Math.random() * 700, 2200, 0.03, 0.09, sfx, T() + t); } },
  lid() { if (ok()) { tone('sine', 170, 55, 0.2, 0.9); noise(0.05, 1, 'bandpass', 1300, 500, 0.9); tone('square', 420, 150, 0.09, 0.32); tone('triangle', 930, 900, 0.3, 0.12, sfx, T() + 0.01); } },
  motor(d) { if (ok()) { tone('sawtooth', 46, 330, d, 0.2, sfx, T(), d * 0.5); tone('square', 92, 660, d, 0.06, sfx, T(), d * 0.5); noise(d, 0.16, 'bandpass', 400, 2600, 1.4); } },
  hum(d) { if (ok()) { tone('sine', 196, 392, d, 0.22, sfx, T(), d * 0.4); tone('sine', 199, 401, d, 0.2, sfx, T(), d * 0.4); tone('triangle', 588, 1180, d, 0.05, sfx, T(), d * 0.6); } },                 // the core floats
  gulp() { if (ok()) { tone('sine', 900, 48, 0.24, 0.7); noise(0.22, 0.4, 'lowpass', 3000, 160, 1.2); tone('sine', 62, 34, 0.5, 0.9, sfx, T() + 0.2); } },
  cage() { if (ok()) { tone('sine', 70, 40, 0.8, 1); for (const f of [220, 277, 330, 440]) tone('triangle', f, f * 1.005, 0.7, 0.08, sfx, T() + 0.03); noise(0.04, 0.7, 'highpass', 4000, 2600, 1); } },
  blade() { if (ok()) { noise(0.03, 0.8, 'highpass', 5600, 4200, 1); for (const [f, v] of [[2093, 0.2], [3270, 0.13], [4710, 0.08]]) tone('triangle', f, f * 0.994, 0.7, v); tone('sine', 200, 70, 0.08, 0.5); } },
  cord(hot) { if (ok()) { noise(0.15, 0.6, 'bandpass', 700, hot ? 3800 : 2400, 1.6); const n = hot ? 0 : 4; for (let i = 0; i < n; i++) { tone('sawtooth', 90 - i * 9, 50, 0.07, 0.34 - i * 0.05, sfx, T() + 0.1 + i * 0.075); noise(0.05, 0.3, 'lowpass', 900, 300, 1, sfx, T() + 0.1 + i * 0.075); } } },
  rev() { if (ok()) { tone('sawtooth', 70, 420, 0.3, 0.36, sfx, T(), 0.02); tone('sawtooth', 420, 300, 0.32, 0.2, sfx, T() + 0.28); tone('square', 141, 830, 0.3, 0.1, sfx, T()); noise(0.5, 0.4, 'bandpass', 900, 4200, 1.2); } },
  dry() {
    if (!ok()) return;
    noise(0.03, 0.4, 'highpass', 5000, 3500, 1);
    tone('square', 1300, 900, 0.03, 0.08);
  },
  lowAmmo() {
    if (!ok()) return;
    tone('square', 3000, 3000, 0.025, 0.035);
  },
  hit(crit) {
    if (!ok()) return;
    tone('triangle', crit ? 2600 : 1900, 800, 0.06, crit ? 0.3 : 0.18);
    noise(0.05, 0.18, 'highpass', 7000, 3000);
    if (crit) tone('sine', 3200, 3000, 0.12, 0.12, sfx, T() + 0.02);
  },
  shield() {
    if (!ok()) return;
    const f = 2200 + Math.random() * 500;
    tone('sine', f, f * 0.96, 0.22, 0.14);
    tone('sine', f * 1.5, f * 1.45, 0.14, 0.07);
    noise(0.06, 0.12, 'highpass', 9000, 5000);
  },
  shieldBreak() {
    if (!ok()) return;
    noise(0.7, 0.55, 'highpass', 9000, 1200, 0.6);
    for (let i = 0; i < 6; i++) tone('sine', 1800 + Math.random() * 2600, 900, 0.3 + Math.random() * 0.3, 0.07, sfx, T() + i * 0.03);
    tone('sine', 300, 40, 0.5, 0.5);
  },
  // grenades: pin and lever, the clatter on the floor, and one bang for every kind
  nadePin() { if (ok()) { const t = T(); noise(0.03, 0.6, 'bandpass', 5200, 3800, 3); tone('triangle', 3100, 2900, 0.16, 0.12); tone('square', 1500, 700, 0.03, 0.12, sfx, t + 0.05); noise(0.26, 0.4, 'bandpass', 500, 2400, 1.3, sfx, t + 0.08); } },
  nadeLand() { if (ok()) for (const [d, k] of [[0, 1], [0.11, 0.6], [0.18, 0.35]]) { const t = T() + d; tone('triangle', 720, 380, 0.05, 0.3 * k, sfx, t); noise(0.03, 0.4 * k, 'bandpass', 2600, 1500, 2, sfx, t); } },
  nadePop(k = 1) { if (ok()) { noise(0.14 + 0.12 * k, 0.7, 'lowpass', 4200 + Math.random() * 1800, 160, 0.7); tone('sine', 190 + Math.random() * 60, 42, 0.14, 0.6 * k); noise(0.03, 0.5, 'highpass', 6500, 3000); } },
  nade(id) {
    if (!ok()) return; const t = T();
    if (id === 'sniper') { noise(0.05, 0.9, 'highpass', 7000, 2500, 0.7); tone('sine', 230, 34, 0.35, 0.9); for (const f of [2093, 3136, 4186]) tone('triangle', f, f * 0.99, 0.8, 0.1); noise(0.5, 0.4, 'highpass', 9000, 3500, 0.8, sfx, t + 0.03); }
    else if (id === 'rail') { noise(0.06, 1, 'highpass', 5000, 1500, 0.6); noise(1.1, 0.9, 'lowpass', 5200, 60, 0.5, sfx, t + 0.02); tone('sawtooth', 1900, 45, 0.4, 0.22); tone('sine', 110, 24, 1, 0.9, sfx, t + 0.04); this.crackle(0.6); }
    else if (id === 'shotgun') { this.nadePop(1.2); tone('sine', 130, 30, 0.4, 0.7); }
    else if (id === 'arc') { noise(0.08, 0.8, 'highpass', 6000, 2200, 0.7); tone('sawtooth', 120, 96, 1.3, 0.2); tone('square', 241, 190, 1.3, 0.08); for (let i = 0; i < 5; i++) noise(0.05, 0.4, 'highpass', 6500, 3000, 1, sfx, t + i * 0.24 + Math.random() * 0.1); this.crackle(1.2); }
    else if (id === 'swarm') { this.explode(0.8); tone('sawtooth', 900, 120, 0.25, 0.14); }
    else if (id === 'gatling') { this.nadePop(0.7); tone('square', 1300, 2600, 0.5, 0.05); }
    else if (id === 'gravity') { this.well(0.5); noise(0.5, 0.9, 'lowpass', 1800, 40, 0.7, sfx, t + 0.42); tone('sine', 90, 22, 0.8, 1, sfx, t + 0.42); }
    else if (id === 'revolver') { this.explode(1.2); for (const [d, v] of [[0.2, 0.3], [0.42, 0.16]]) noise(0.5, v, 'lowpass', 1700, 100, 0.6, sfx, t + d); tone('triangle', 1320, 1310, 0.5, 0.12); }
    else if (id === 'musket') { this.explode(0.8); tone('triangle', 1175, 1160, 0.5, 0.14); noise(0.5, 0.9, 'lowpass', 3600, 60, 0.6, sfx, t + 0.6); tone('sine', 190, 30, 0.6, 0.9, sfx, t + 0.6); tone('triangle', 1568, 1550, 0.6, 0.16, sfx, t + 0.6); }
    else if (id === 'disc') { this.discThrow(); noise(0.8, 0.35, 'bandpass', 2600, 4200, 5); tone('sawtooth', 420, 620, 0.42, 0.12); tone('sawtooth', 640, 400, 0.4, 0.12, sfx, t + 0.42); }
    else { this.explode(1); noise(0.05, 0.8, 'highpass', 5000, 2000); }
  },
  explode(big = 1) {
    if (!ok()) return;
    noise(0.6 + 0.8 * big, 0.8, 'lowpass', 3200, 50, 0.6);
    tone('sine', 140, 25, 0.5 + 0.6 * big, 0.9);
    tone('sawtooth', 70, 30, 0.4 * big, 0.15);
    noise(0.15, 0.35, 'highpass', 6000, 2000);
  },
  bigExplode() {
    if (!ok()) return;
    for (let i = 0; i < 4; i++) {
      const t = T() + i * 0.22;
      noise(1.6, 0.9, 'lowpass', 2800, 40, 0.5, sfx, t);
      tone('sine', 120, 20, 1.4, 0.9, sfx, t);
    }
    tone('sawtooth', 2000, 40, 2.4, 0.12);
  },
  alarm(times = 6) {
    if (!ok()) return;
    for (let i = 0; i < times; i++) {
      const t = T() + i * 0.5;
      tone('square', 880, 880, 0.22, 0.13, sfx, t, 0.01);
      tone('square', 660, 660, 0.22, 0.13, sfx, t + 0.25, 0.01);
    }
  },
  hurt(big) {
    if (!ok()) return;
    noise(0.4, 0.7, 'lowpass', 1800, 80);
    tone('sawtooth', 220, 40, 0.35, 0.3);
    if (big) tone('square', 120, 30, 0.6, 0.2);
  },
  charge(dur = 1.5) {
    if (!ok()) return;
    tone('sawtooth', 180, 1400, dur, 0.06, sfx, T(), 0.2);
    tone('sine', 360, 2800, dur, 0.05, sfx, T(), 0.2);
  },
  enemyShot() {
    if (!ok()) return;
    tone('square', 1100, 180, 0.25, 0.1);
    noise(0.2, 0.15, 'bandpass', 2000, 500);
  },
  beam() {
    if (!ok()) return;
    tone('sawtooth', 90, 40, 0.8, 0.35);
    noise(0.8, 0.5, 'bandpass', 1500, 200, 0.5);
    tone('square', 1600, 200, 0.5, 0.08);
  },
  interrupt() {
    if (!ok()) return;
    tone('square', 1800, 3600, 0.12, 0.12);
    tone('square', 2400, 4800, 0.12, 0.08, sfx, T() + 0.07);
  },
  odStart() {
    if (!ok()) return;
    tone('sawtooth', 60, 900, 0.9, 0.3);
    tone('sawtooth', 61, 905, 0.9, 0.3);
    noise(1.0, 0.6, 'bandpass', 300, 6000, 1.2);
    tone('sine', 50, 30, 1.2, 0.9, sfx, T() + 0.8);
  },
  ui(f = 1400) { if (ok()) tone('square', f, f, 0.05, 0.08); },
  type() { if (ok()) tone('square', 2200 + Math.random() * 600, 0, 0.025, 0.04); },
  heartbeat() {
    if (!ok()) return;
    tone('sine', 70, 40, 0.14, 0.6);
    tone('sine', 65, 38, 0.14, 0.45, sfx, T() + 0.18);
  },
  spawn() {
    if (!ok()) return;
    tone('sine', 3000, 200, 0.6, 0.06);
    noise(0.5, 0.12, 'bandpass', 400, 4000, 3);
  },

  // ---------- duel
  // intro cue: an original desert-showdown piece (galloping guitar, wailing calls, whistle, choir, bell).
  // full = 5 bars, short = the last 2. Returns { dur, stop() }
  western(full = true) {
    const B = 0.54, dur = (full ? 5 : 2) * 4 * B;
    if (!ok()) return { dur, stop() {} };
    const bus = desertBus(0.8), t0 = T() + 0.06, at = (bar, beat) => t0 + ((full ? bar : bar - 3) * 4 + beat) * B;
    const first = full ? 0 : 3;
    bell(t0, 164.8, 0.5, bus.in);
    for (let b = first; b < 5; b++) for (let q = 0; q < 4; q++) {
      const root = b === 4 ? (q < 2 ? 110 : 123.5) : b === 2 && q > 1 ? 98 : 82.4, v = 0.2 + 0.04 * (b - first);
      twang(at(b, q), root, 0.34, v, bus.in); twang(at(b, q + 0.5), root * 1.5, 0.16, v * 0.6, bus.in); twang(at(b, q + 0.75), root * 1.5, 0.16, v * 0.75, bus.in);
      if (b > 0) { noise(0.05, 0.12, 'bandpass', 1500, 700, 1.4, bus.in, at(b, q + 0.5)); noise(0.05, 0.16, 'bandpass', 1700, 800, 1.4, bus.in, at(b, q + 0.75)); tone('sine', 120, 55, 0.16, 0.4, bus.in, at(b, q)); }
    }
    if (full) {
      // "waaa—ah, wa-wa": a rising fifth that falls away, then two short barks
      wail(at(1, 0), [[0, 329.6], [0.22, 493.9], [1.15, 493.9], [1.4, 440]], 1.45, 0.85, bus.in);
      wail(at(1, 3), [[0, 370], [0.06, 440]], 0.24, 0.75, bus.in); wail(at(1, 3.5), [[0, 415], [0.06, 493.9]], 0.3, 0.8, bus.in);
      whistle([[at(2, 0), 784, 1.5 * B], [at(2, 1.5), 740, 0.5 * B], [at(2, 2), 587.3, B], [at(2, 3), 659.3, 1.2 * B]], 0.2, bus.in);
    }
    wail(at(3, 0), [[0, 440], [0.2, 659.3], [1.1, 659.3], [1.32, 587.3]], 1.4, 0.95, bus.in);
    wail(at(3, 0), [[0, 293.7], [0.2, 392], [1.1, 392], [1.32, 370]], 1.4, 0.45, bus.in);
    wail(at(3, 3), [[0, 523], [0.06, 587.3]], 0.24, 0.8, bus.in); wail(at(3, 3.5), [[0, 415], [0.06, 493.9]], 0.3, 0.8, bus.in);
    // choir swell, unresolved, over a snare roll
    for (const f of [220, 261.6, 329.6, 440]) wail(at(4, 0), [[0, f]], 2 * B, 0.3, bus.in, 0.25);
    for (const f of [246.9, 311.1, 370, 493.9]) wail(at(4, 2), [[0, f]], 2 * B, 0.36, bus.in, 0.2);
    for (let i = 0; i < 32; i++) noise(0.05, 0.05 + 0.26 * (i / 32) ** 2, 'bandpass', 2600, 1500, 0.9, bus.in, at(4, i / 8));
    whip(at(4, 3.75), 0.7, bus.in);
    bell(t0 + dur, 164.8, 0.7, bus.in); bell(t0 + dur, 82.4, 0.4, bus.in); twang(t0 + dur, 82.4, 1.6, 0.5, bus.in);
    return { dur, stop: () => bus.stop(0.25) };
  },
  // wind over an empty street; stop() fades it out
  wind() {
    if (!ok()) return { stop() {} };
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; f.type = 'bandpass'; f.Q.value = 5; f.frequency.value = 620;
    l.frequency.value = 0.23; lg.gain.value = 260; l.connect(lg); lg.connect(f.frequency);
    g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(0.2, T() + 1.2);
    s.connect(f); f.connect(g); g.connect(sfx); s.start(); l.start();
    let dead = false;
    return { stop() { if (dead) return; dead = true; const t = T(); g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, 0.05); s.stop(t + 0.5); l.stop(t + 0.5); } };
  },
  // a heartbeat with enough mid range to be heard from a phone speaker held at the hip
  duelBeat(v = 1) {
    if (!ok()) return;
    for (const [d, k] of [[0, 1], [0.17, 0.75]]) {
      const t = T() + d;
      tone('sine', 190, 52, 0.17, 0.95 * v * k, sfx, t); tone('triangle', 260, 90, 0.09, 0.4 * v * k, sfx, t); noise(0.05, 0.3 * v * k, 'lowpass', 700, 200, 1, sfx, t);
    }
  },
  // announcer of the group modes: one recorded line by name (files are fetched once, on first need)
  async loadLines(list) {
    if (!ctx) return;
    await Promise.all(list.map(async k => { if (lines[k]) return; lines[k] = 1; try { const r = await fetch(new URL(`../audio/${k}.mp3`, import.meta.url)); if (r.ok) lines[k] = await ctx.decodeAudioData(await r.arrayBuffer()); else delete lines[k]; } catch (e) { delete lines[k]; } }));
  },
  say(k, { rate = 1, vol = 1.35, delay = 0 } = {}) {
    if (!ok() || !k) return 0;
    const b = lines[k]; if (!b) { this.loadLines([k]).then(() => { if (lines[k] && lines[k] !== 1 && !delay) this.say(k, { rate, vol, delay: 0.001 }); }); return 0; }
    if (b === 1) return 0;
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g); g.connect(master); s.start(T() + delay); return b.duration / rate;
  },
  lineLen(k) { const b = lines[k]; return b && b !== 1 ? b.duration : 0; },
  async loadVoice() {
    if (!ctx || fireVoice) return;
    try { const r = await fetch(new URL('../audio/fire.wav', import.meta.url)); if (r.ok) fireVoice = await ctx.decodeAudioData(await r.arrayBuffer()); } catch (e) { /* the signal sound alone still works */ }
  },
  // DRAW: instant and piercing — whip crack, brass stab, bell, and the shout on top
  drawSignal() {
    if (!ok()) return;
    const t = T();
    whip(t, 1, sfx);
    const v = fireVoice ? 0.4 : 1;                  // leave room for the voice
    for (const f of [659.3, 987.8, 1318.5]) { tone('sawtooth', f, f, 0.5, 0.2 * v, sfx, t); tone('square', f * 1.004, f, 0.32, 0.1 * v, sfx, t); }
    tone('square', 1976, 1976, 0.14, 0.2, sfx, t); tone('square', 1976, 1976, 0.3, 0.2 * v * v, sfx, t + 0.18);
    bell(t, 329.6, 0.6 * v, sfx);
    if (fireVoice) { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = fireVoice; g.gain.value = 1.5; s.connect(g); g.connect(master); s.start(t); }
  },
  // RV-6: crack + cannon boom + long canyon echo, then the hammer is fanned back
  magnum() {
    if (!ok()) return;
    const t = T();
    noise(0.025, 1, 'highpass', 9000, 5000, 0.7);
    noise(0.38, 1, 'lowpass', 6500, 110, 0.6);
    tone('sine', 165, 30, 0.55, 1); tone('sawtooth', 640, 45, 0.24, 0.32); tone('square', 2100, 420, 0.06, 0.16);
    for (const [d, v] of [[0.17, 0.3], [0.36, 0.17], [0.6, 0.09]]) { noise(0.5, v, 'lowpass', 1900, 110, 0.6, sfx, t + d); tone('sine', 95, 38, 0.28, v, sfx, t + d); }
    this.cock(0.13);
  },
  cock(d = 0) {
    if (!ok()) return;
    const t = T() + d;
    noise(0.03, 0.55, 'bandpass', 3000, 1700, 2, sfx, t); tone('square', 780, 330, 0.04, 0.16, sfx, t);
    noise(0.03, 0.65, 'bandpass', 4200, 2400, 2, sfx, t + 0.055); tone('triangle', 2500, 2300, 0.05, 0.12, sfx, t + 0.055);
  },
  // 러시안룰렛: the cylinder let go with a slap of the hand: a rattle that slows down to single clicks
  wheel(d = 2.2) {
    if (!ok()) return; const t = T(), n = 64; noise(0.09, 0.7, 'bandpass', 900, 2600, 1.2, sfx, t); noise(d * 0.6, 0.22, 'bandpass', 3400, 1500, 2, sfx, t); tone('sawtooth', 210, 60, d * 0.55, 0.05, sfx, t);
    for (let i = 0; i < n; i++) { const x = 1 - (1 - i / n) ** (1 / 2.4), q = t + d * x, v = 0.35 + 0.65 * i / n; noise(0.012, 0.6 * v, 'bandpass', 4300 - 700 * i / n, 2600, 3, sfx, q); tone('square', 1850 - 500 * i / n, 1200, 0.011, 0.09 * v, sfx, q); }
  },
  // the hammer falls on nothing
  empty() { if (ok()) { const t = T(); noise(0.02, 1, 'highpass', 5200, 3200, 0.9, sfx, t); noise(0.05, 0.9, 'bandpass', 2300, 1300, 2.4, sfx, t); tone('square', 980, 420, 0.035, 0.28, sfx, t); tone('triangle', 2900, 2700, 0.14, 0.13, sfx, t + 0.006); } },
  // brass cases hitting the ground
  brass(n = 6) { if (ok()) for (let i = 0; i < n; i++) { const t = T() + i * 0.045 + Math.random() * 0.05, f = 3600 + Math.random() * 2200; tone('sine', f, f * 0.98, 0.16, 0.09, sfx, t); tone('sine', f * 1.47, f * 1.45, 0.1, 0.05, sfx, t); if (i % 2) tone('sine', f * 1.05, f, 0.09, 0.05, sfx, t + 0.13); } },
  // cylinder ratchet: clicks slowing down
  ratchet(d = 0.4) { if (ok()) for (let i = 0; i < 16; i++) { const t = T() + d * (i / 16) ** 1.5; noise(0.014, 0.5, 'bandpass', 3800, 2600, 3, sfx, t); tone('square', 1700, 1300, 0.012, 0.07, sfx, t); } },
  duelWin() { if (ok()) { const b = desertBus(0.8), t = T() + 0.02; whistle([[t, 659.3, 0.2], [t + 0.2, 784, 0.2], [t + 0.4, 987.8, 0.75]], 0.22, b.in); twang(t, 82.4, 1.2, 0.4, b.in); twang(t + 0.4, 123.5, 1.2, 0.4, b.in); bell(t + 0.4, 164.8, 0.35, b.in); setTimeout(() => b.stop(0.4), 2600); } },
  duelLose() { if (ok()) { const b = desertBus(0.8), t = T() + 0.02; wail(t, [[0, 440], [0.25, 392], [0.9, 293.7]], 1.2, 0.5, b.in); bell(t + 0.1, 110, 0.5, b.in); setTimeout(() => b.stop(0.4), 2600); } },
  // holding the phone too high before the signal: a soft falling "lower, lower", nothing like the signal itself
  duelWarn() { if (ok()) for (const [d, f] of [[0, 392], [0.13, 294]]) { tone('triangle', f, f * 0.94, 0.12, 0.34, sfx, T() + d); tone('sine', f / 2, f / 2, 0.12, 0.25, sfx, T() + d); } },
  foul() { if (ok()) { tone('sawtooth', 196, 185, 0.5, 0.35); tone('sawtooth', 139, 131, 0.5, 0.35); tone('square', 98, 92, 0.6, 0.25); } },

  // ---------- music: driving minor-key synth loop with 3 intensity levels
  startMusic() {
    if (!ctx || music) return;
    const bpm = 150, step = 60 / bpm / 4;
    const roots = [55, 55, 43.65, 49];          // A A F G
    const bassPat = [1, 0, 1, 1, 2, 1, 0, 1, 1, 0, 1, 2, 1, 1, 2, 1];
    const arp = [1, 1.189, 1.498, 2, 1.498, 1.189, 1, 0.749];
    music = { step: 0, next: T() + 0.05, level: 0, timer: 0 };
    const sched = () => {
      if (!music) return;
      while (music.next < T() + 0.12) {
        const s = music.step % 16, bar = Math.floor(music.step / 16) % 4, t = music.next, L = music.level;
        const root = roots[bar];
        if (s % 4 === 0) { tone('sine', 160, 38, 0.28, 0.95, mus, t); noise(0.03, 0.25, 'lowpass', 2000, 400, 1, mus, t); }
        if (bassPat[s]) bassNote(root * bassPat[s], t, step * 0.9);
        if (s % 2 === 1) noise(0.035, L >= 1 ? 0.28 : 0.16, 'highpass', 8000, 6000, 1, mus, t);
        if (L >= 1 && (s === 4 || s === 12)) { noise(0.18, 0.5, 'bandpass', 1900, 900, 0.8, mus, t); tone('triangle', 220, 130, 0.1, 0.3, mus, t); }
        if (L >= 2 && s % 2 === 0) tone('square', root * 8 * arp[(s / 2) % 8], 0, step * 1.6, 0.05, mus, t);
        if (L >= 2 && s === 0 && bar === 0) tone('sawtooth', root * 4, root * 4, step * 14, 0.06, mus, t, 0.05);
        music.next += step; music.step++;
      }
    };
    music.timer = setInterval(sched, 25);
    sched();
  },
  setIntensity(l) { if (music) music.level = l; },
  stopMusic() { if (music) { clearInterval(music.timer); music = null; } },
};

function bassNote(f, t, dur) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = 'sawtooth'; o2.type = 'square';
  o.frequency.value = f; o2.frequency.value = f * 1.005;
  fl.type = 'lowpass'; fl.Q.value = 6;
  fl.frequency.setValueAtTime(1400, t); fl.frequency.exponentialRampToValueAtTime(180, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(fl); o2.connect(fl); fl.connect(g); g.connect(mus);
  o.start(t); o2.start(t); o.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
}

// ---------- instruments for the duel cue
// wide-open space: slap echo + a long synthetic reverb tail
let irBuf = null;
function desertBus(vol) {
  const g = ctx.createGain(), dl = ctx.createDelay(1), fb = ctx.createGain(), rv = ctx.createConvolver(), rg = ctx.createGain(), out = ctx.createGain();
  if (!irBuf) {
    const n = Math.floor(ctx.sampleRate * 2.2);
    irBuf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = irBuf.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2; }
  }
  rv.buffer = irBuf; rg.gain.value = 0.5; dl.delayTime.value = 0.27; fb.gain.value = 0.3; out.gain.value = vol;
  g.connect(out); g.connect(dl); dl.connect(fb); fb.connect(dl); fb.connect(out); g.connect(rv); rv.connect(rg); rg.connect(out); out.connect(master);
  let dead = false;
  return { in: g, stop(d = 0.25) { if (dead) return; dead = true; const t = T(); out.gain.cancelScheduledValues(t); out.gain.setTargetAtTime(0.0001, t, d / 3); setTimeout(() => { fb.disconnect(); out.disconnect(); }, d * 1000 + 300); } };
}
// voice-like call: two detuned saws through vowel formants opening from "oo" to "ah". path: [[dt, freq], ...]
function wail(t, path, dur, vol, dest, attack = 0.05) {
  const g = ctx.createGain(), mix = ctx.createGain(), vib = ctx.createOscillator(), vg = ctx.createGain();
  vib.frequency.value = 5.7; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(26, t + Math.min(0.6, dur)); vib.connect(vg);
  for (const det of [-6, 6]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = det; vg.connect(o.detune);
    o.frequency.setValueAtTime(path[0][1], t);
    for (const [d, f] of path.slice(1)) o.frequency.exponentialRampToValueAtTime(f, t + d);
    o.connect(mix); o.start(t); o.stop(t + dur + 0.15);
  }
  const open = Math.min(0.2, dur * 0.5);
  for (const [f0, f1, q, v] of [[330, 820, 5, 1], [720, 1220, 7, 0.7], [2400, 2800, 9, 0.28]]) {
    const b = ctx.createBiquadFilter(), bg = ctx.createGain(); b.type = 'bandpass'; b.Q.value = q; bg.gain.value = v;
    b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + open);
    mix.connect(b); b.connect(bg); bg.connect(g);
  }
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.setValueAtTime(vol, t + Math.max(attack, dur * 0.7)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
  g.connect(dest); vib.start(t); vib.stop(t + dur + 0.15);
}
// legato human whistle: notes = [[time, freq, dur], ...]
function whistle(notes, vol, dest) {
  const o = ctx.createOscillator(), g = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain();
  const t0 = notes[0][0], [tl, , dl] = notes[notes.length - 1], end = tl + dl;
  l.frequency.value = 5.2; lg.gain.value = 14; l.connect(lg); lg.connect(o.detune);
  o.frequency.setValueAtTime(notes[0][1] * 0.93, t0); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.07);
  for (const [t, f] of notes) { o.frequency.setTargetAtTime(f, t, 0.022); noise(0.12, vol * 0.3, 'bandpass', f * 1.02, f, 6, dest, t); }
  g.gain.setValueAtTime(vol, end - 0.15); g.gain.exponentialRampToValueAtTime(0.0001, end + 0.1);
  o.connect(g); g.connect(dest); o.start(t0); l.start(t0); o.stop(end + 0.15); l.stop(end + 0.15);
}
// low baritone-guitar twang
function twang(t, f, dur, vol, dest) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = 'sawtooth'; o2.type = 'square'; o.frequency.setValueAtTime(f * 1.03, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.04); o2.frequency.value = f * 2.003;
  fl.type = 'lowpass'; fl.Q.value = 3; fl.frequency.setValueAtTime(3400, t); fl.frequency.exponentialRampToValueAtTime(420, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(fl); o2.connect(fl); fl.connect(g); g.connect(dest);
  o.start(t); o2.start(t); o.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
}
function bell(t, f, vol, dest) { for (const [m, v, d] of [[1, 1, 2.6], [2, 0.7, 2], [2.4, 0.5, 1.6], [3, 0.4, 1.3], [4.1, 0.35, 1], [5.4, 0.25, 0.7]]) tone('sine', f * m, f * m, d, vol * v * 0.5, dest, t); noise(0.03, vol * 0.4, 'highpass', 5000, 3000, 1, dest, t); }
function whip(t, vol, dest) { noise(0.09, vol * 0.25, 'bandpass', 900, 5200, 2, dest, t); noise(0.035, vol, 'highpass', 3800, 7000, 0.8, dest, t + (dest === sfx ? 0 : 0.08)); }
