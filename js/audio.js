// Procedural sound — every effect and the music are synthesized with WebAudio (no audio files).
let ctx = null, master, sfx, mus, noiseBuf;
let muted = false;
let music = null;

function init() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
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

  shot(od) {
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
      noise(0.07, 0.32, 'bandpass', 3800, 900, 0.9);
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
