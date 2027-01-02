import { Sfx } from './audio.js';
import { createGun, RL } from './gun.js';
import { loadPose, detectPose, poseState } from './pose.js';
import { Net } from './net.js';
import { link, readLink, whyText } from './room.js';
import { scanQR } from './scan.js';
import { NO_CAM, PAGE, onBack } from './native.js';
import { drawQR } from './qr.js';
import { createOutlaw, OUTLAWS, STAGE } from './outlaw.js';
import { createToon } from './toon.js';
import { Q } from './quality.js';
import * as K from './comic.js';
import { createIssue } from './issue.js';
import { createMedals } from './medals.js';
import { createRoulette } from './roulette.js';
import { createParty } from './party.js';
import { createNades, createIncoming, drawNade, nadeOf } from './nades.js';
import { drawRule, readRule, showDraw, hideDraw, drawDark, drawBomb } from './rules.js';

// ================================================================ utils
const TAU = Math.PI * 2, PI = Math.PI;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const wrapA = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const $ = s => document.querySelector(s);
// no vibration in a duel: iPhones can't vibrate from the web, so it would give Android players an extra cue
const vib = ms => { if (G.duel) return; try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* ignore */ } };

// ================================================================ dom
const body = document.body;
const cam = $('#cam'), bg = $('#bg'), cv = $('#fx');
const bctx = bg.getContext('2d'), ctx = cv.getContext('2d');
const toon = createToon(cam);                              // comic filter over the live camera
const toonMood = () => G.odActive ? 'od' : !G.duel ? '' : DU.ph === 'lower' || DU.ph === 'hold' ? 'noir' : DU.ph === 'intro' ? 'dusk' : '';
const D = {
  hud: $('#hud'), timer: $('#timer'), timerMs: $('#timerMs'), score: $('#score'),
  syncFill: $('#syncFill'), syncVal: $('#syncVal'), syncBar: $('.sync-bar'),
  ammo: $('#ammo'), ammoN: $('#ammoN'), ammoMax: $('#ammoMax'), ammoTicks: $('#ammoTicks'), ammoLbl: $('#ammoLbl'),
  reload: $('#btnReload'), rlRing: $('#rlRing'),
  combo: $('#combo'), comboN: $('#comboN'), mission: $('#missionTxt'), missionBox: $('.mission'),
  waveLbl: $('#waveLbl'), bossBar: $('#bossBar'), bossHp: $('#bossHp'), bossShield: $('#bossShield'), bossState: $('#bossState'),
  joy: $('#joy'), knob: $('#joyKnob'), aim: $('#btnAim'), fire: $('#btnFire'), od: $('#btnOd'), odRing: $('#odRing'),
  gyro: $('#btnGyro'), pause: $('#btnPause'), barrier: $('#btnBarrier'), nade: $('#btnNade'), nadeN: $('#nadeN'), nadeIc: $('#nadeIc'), barRing: $('#barRing'),
  wins: $('#wins'), bossName: $('#bossName'), bossTag: $('#bossTag'),
  vsbar: $('#vsbar'), vbMeName: $('#vbMeName'), vbMeTag: $('#vbMeTag'), vbMeHp: $('#vbMeHp'), vbMeVal: $('#vbMeVal'),
  vbTime: $('#vbTime'), vbRound: $('#vbRound'), vbFoeTag: $('#vbFoeTag'), vbFoeName: $('#vbFoeName'), vbFoeHp: $('#vbFoeHp'),
  vbFoeBar: $('#vbFoeBar'), vbFoeVal: $('#vbFoeVal'),
  lSlot1: $('#lSlot1'), lSlot2: $('#lSlot2'), lErr: $('#lErr'),
  guide: $('#guide'), sound: $('#btnSound'), titleMsg: $('#titleMsg'),
  lobby: $('#lobby'), lName: $('#lName'), lMenu: $('#lMenu'), lRoom: $('#lRoom'),
  lStatus: $('#lStatus'), lStart: $('#lStart'),
  duel: $('#duel'), dSub: $('#dSub'), dMe: $('#dMe'), dFoe: $('#dFoe'), dBeat: $('#dBeat'), dHold: $('#duel .d-hold'), dHoldT: $('#duel .d-hold b'), dHoldS: $('#duel .d-hold span'), poster: $('#hPoster'), dTimes: $('#dTimes'), dMeT: $('#dMeT'), dFoeT: $('#dFoeT'),
  alert: $('#alert'), card: $('#card'), cardSmall: $('#cardSmall'), cardBig: $('#cardBig'), cardSub: $('#cardSub'),
  warning: $('#warning'),
  title: $('#title'), boot: $('#boot'), bootLog: $('#bootLog'), pauseScr: $('#pause'), result: $('#result'),
};
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (!isTouch) body.classList.add('desktop');

let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, Q.L.dpr);
  W = window.innerWidth; H = window.innerHeight;
  for (const c of [bg, cv]) { c.width = Math.round(W * DPR); c.height = Math.round(H * DPR); }
}
window.addEventListener('resize', resize);
resize();

// ================================================================ camera / projection
const view = { yaw: 0, pitch: 0, zoom: 1, f: 1, cy: 1, sy: 0, cp: 1, sp: 0, vyaw: 0, vpitch: 0 };
function updateView() {
  view.f = (Math.max(W, H) / 2) / Math.tan(33 * Math.PI / 180) * view.zoom;
  view.cy = Math.cos(view.yaw); view.sy = Math.sin(view.yaw);
  view.cp = Math.cos(view.pitch); view.sp = Math.sin(view.pitch);
}
const PJ = { x: 0, y: 0, z: 0, s: 0 };
// world → screen. returns false when behind the camera
function project(x, y, z, o = PJ) {
  const x1 = x * view.cy - z * view.sy;
  const z1 = x * view.sy + z * view.cy;
  const y2 = y * view.cp - z1 * view.sp;
  const z2 = y * view.sp + z1 * view.cp;
  o.z = z2;
  if (z2 < 0.3) { o.x = x1; o.y = y2; return false; }
  o.s = view.f / z2;
  o.x = W / 2 + x1 * o.s;
  o.y = H / 2 - y2 * o.s;
  return true;
}
// screen point → world point at distance d
function unproject(sx, sy, d) {
  let x = (sx - W / 2) / view.f, y = -(sy - H / 2) / view.f, z = 1;
  const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
  const y1 = y * view.cp + z * view.sp, z1 = -y * view.sp + z * view.cp;
  const wx = x * view.cy + z1 * view.sy, wz = -x * view.sy + z1 * view.cy;
  return { x: wx * d, y: y1 * d, z: wz * d };
}
const dirOf = (a, p) => ({ x: Math.cos(p) * Math.sin(a), y: Math.sin(p), z: Math.cos(p) * Math.cos(a) });

// ================================================================ enemy models
function icosa() {
  const t = (1 + Math.sqrt(5)) / 2;
  const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    .map(a => { const l = Math.hypot(...a); return a.map(c => c / l); });
  const f = [];
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const e = d2(v[0], v[1]) * 1.01;
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++)
    if (d2(v[i], v[j]) < e && d2(v[j], v[k]) < e && d2(v[i], v[k]) < e) f.push([i, j, k]);
  return { v, f };
}
const MODELS = {
  octa: {
    v: [[1, 0, 0], [-1, 0, 0], [0, 1.45, 0], [0, -1.45, 0], [0, 0, 1], [0, 0, -1]],
    f: [[2, 0, 4], [2, 4, 1], [2, 1, 5], [2, 5, 0], [3, 4, 0], [3, 1, 4], [3, 5, 1], [3, 0, 5]],
  },
  bipyr: (() => {
    const v = [[0, 1.5, 0], [0, -1.5, 0]];
    for (let i = 0; i < 3; i++) v.push([Math.cos(i * TAU / 3), 0, Math.sin(i * TAU / 3)]);
    return { v, f: [[0, 2, 3], [0, 3, 4], [0, 4, 2], [1, 3, 2], [1, 4, 3], [1, 2, 4]] };
  })(),
  ico: icosa(),
  tetra: { v: [[0, 1.3, 0], [1.1, -0.5, 0.65], [-1.1, -0.5, 0.65], [0, -0.5, -1.25]], f: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] },
  cube: { v: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(q => q.map(c => c * 0.72)), f: [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]] },
  slab: (() => { const v = []; for (const z of [-0.42, 0.42]) for (let i = 0; i < 6; i++) v.push([Math.sin(i * TAU / 6) * 1.15, Math.cos(i * TAU / 6) * 1.3, z]); return { v, f: [[0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10, 11], ...[0, 1, 2, 3, 4, 5].map(i => [i, (i + 1) % 6, (i + 1) % 6 + 6, i + 6])] }; })(),
};
// a solid with a thorn on every face
function spiked(m, h) {
  const v = m.v.map(q => q.slice()), f = [];
  for (const t of m.f) { const c = [0, 1, 2].map(k => t.reduce((a, i) => a + m.v[i][k], 0) / t.length), l = Math.hypot(...c) || 1, n = v.push(c.map(q => q / l * h)) - 1; t.forEach((a, i) => f.push([a, t[(i + 1) % t.length], n])); }
  return { v, f };
}
MODELS.spike = spiked({ v: MODELS.octa.v.map(q => q.map(c => c * 0.62)), f: MODELS.octa.f }, 1.5);
MODELS.thorn = spiked({ v: MODELS.ico.v.map(q => q.map(c => c * 0.86)), f: MODELS.ico.f }, 1.16);
for (const m of Object.values(MODELS)) {
  const set = new Set(); m.e = [];
  for (const f of m.f) for (let i = 0; i < f.length; i++) {
    const a = f[i], b = f[(i + 1) % f.length], k = a < b ? a + '_' + b : b + '_' + a;
    if (!set.has(k)) { set.add(k); m.e.push([a, b]); }
  }
}

const TYPES = {
  drone: { model: 'bipyr', size: 1.25, hp: 3, shield: 0, dist: [13, 20], approach: 1.2, rgb: [255, 40, 80], edge: '255,90,120',
    attack: 'bolt', charge: 0.7, cd: [2.6, 4.2], dmg: 7, interrupt: 1, score: 150, name: '정찰체 감마' },
  crystal: { model: 'octa', size: 2.3, hp: 7, shield: 8, dist: [20, 28], approach: 0.6, rgb: [40, 170, 255], edge: '120,220,255',
    attack: 'beam', charge: 2.3, cd: [4.5, 6.5], dmg: 15, interrupt: 5, score: 500, name: '결정체 베타' },
  boss: { model: 'ico', size: 5.6, hp: 140, shield: 40, dist: [36, 36], approach: 0.35, rgb: [235, 230, 245], edge: '255,255,255',
    attack: 'boss', charge: 2.8, cd: [3.4, 4.8], dmg: 17, interrupt: 16, score: 6000, name: '제7 이형체 오르비스', boss: true, rings: true, title: ['제7 이형체', '오르비스'] },
  // charges at you and blows up: shoot it down first
  bomber: { model: 'spike', size: 1.35, hp: 2, shield: 0, dist: [20, 26], approach: 1.5, rgb: [255, 122, 0], edge: '255,170,60', attack: 'rush', charge: 2.6, cd: [0.8, 2.2], dmg: 16, interrupt: 99, score: 220, name: '자폭체 델타' },
  // bursts into three small ones
  splitter: { model: 'ico', size: 1.9, hp: 6, shield: 0, dist: [16, 22], approach: 0.9, rgb: [70, 215, 90], edge: '150,255,150', attack: 'bolt', charge: 0.9, cd: [2.8, 4.4], dmg: 8, interrupt: 3, score: 350, name: '분열체 엡실론' },
  mite: { model: 'tetra', size: 0.85, hp: 1, shield: 0, dist: [12, 18], approach: 1.4, rgb: [150, 240, 60], edge: '190,255,120', attack: 'bolt', charge: 0.6, cd: [2.4, 4.6], dmg: 4, interrupt: 1, score: 80, name: '새끼체' },
  // half invisible, jumps somewhere else when it is hit
  phantom: { model: 'octa', size: 1.35, hp: 4, shield: 0, dist: [14, 20], approach: 1.1, rgb: [176, 90, 255], edge: '210,160,255', attack: 'bolt', charge: 0.8, cd: [2.2, 3.4], dmg: 9, interrupt: 2, score: 400, name: '은신체 제타', blink: true, twice: true },
  // everyone else is protected while it lives
  guard: { model: 'slab', size: 2.1, hp: 8, shield: 5, dist: [19, 24], approach: 0.8, rgb: [255, 200, 30], edge: '255,220,110', attack: 'none', charge: 9, cd: [90, 99], dmg: 0, interrupt: 99, score: 600, name: '수호체 에타', aura: true },
  // twins with one life: only the one with its eye open can be hurt
  gemina: { model: 'octa', size: 3.4, hp: 125, shield: 0, dist: [27, 27], approach: 0.5, rgb: [255, 70, 150], edge: '255,150,200', attack: 'boss', charge: 2.6, cd: [3.6, 5], dmg: 15, interrupt: 13, score: 7000, name: '제8 이형체 게미나', boss: true, twin: true, title: ['제8 이형체', '게미나'] },
  // the core opens only when every orbiting node is broken
  abyssus: { model: 'thorn', size: 6, hp: 120, shield: 0, dist: [36, 36], approach: 0.35, rgb: [74, 44, 130], edge: '190,140,255', attack: 'boss', charge: 2.7, cd: [3.6, 4.8], dmg: 18, interrupt: 16, score: 9000, name: '제9 이형체 아비수스', boss: true, rings: true, nodes: 4, title: ['제9 이형체', '아비수스'] },
  node: { model: 'bipyr', size: 1.7, hp: 6, shield: 0, dist: [33, 33], approach: 1, rgb: [40, 220, 220], edge: '120,255,255', attack: 'bolt', charge: 1, cd: [5, 9], dmg: 6, interrupt: 3, score: 300, name: '고리핵' },
  // friendly capsules: shoot them open
  heal: { item: 'heal', model: 'cube', size: 1.2, hp: 0.1, shield: 0, dist: [15, 15], approach: 1.4, rgb: [90, 230, 90], score: 0, cd: [9, 9], charge: 9, interrupt: 99, name: '회복 캡슐' },
  limit: { item: 'limit', model: 'cube', size: 1.2, hp: 0.1, shield: 0, dist: [15, 15], approach: 1.4, rgb: [255, 40, 80], score: 0, cd: [9, 9], charge: 9, interrupt: 99, name: '돌파 캡슐' },
  bomb: { item: 'bomb', model: 'cube', size: 1.2, hp: 0.1, shield: 0, dist: [15, 15], approach: 1.4, rgb: [50, 160, 255], score: 0, cd: [9, 9], charge: 9, interrupt: 99, name: '전멸 폭탄' },
};

// ================================================================ game state
const G = {
  mode: 'title', sim: false, gyroOn: false, t: 0, realT: 0, weapon: localStorage.getItem('yg-weapon') || 'rifle',
  hp: 100, score: 0, combo: 0, comboT: 0, maxCombo: 0, shots: 0, hits: 0, kills: 0,
  ammo: 30, rl: -1, autoRl: 0, rlFlash: 0, fireCd: 0,
  charge: 0, chargeFull: false, arc: { on: false, tick: 0, tgt: null, id: 0, x: 0, y: 0, chain: [] }, missiles: [], orbs: [], wells: [], discs: [], nadeN: 0, nadeCd: 0, spin: 0, lastShot: -9, lock: newLock(), shotN: 0, shotK: 1, mz: null, ifx: [], punch: 0, speed: 0,
  od: 0, odActive: false, odT: 0,
  aim: false, aimBlend: 0,
  wave: -1, waveT: 0, waveQueue: [], waveActive: false, betweenT: 0,
  enemies: [], bolts: [], parts: [], rings: [], pillars: [], texts: [], tracers: [], trails: [], pfx: new Map(), hand: 1, ebeams: [], cracks: [], portals: [], sfx: [], cut: null,
  shake: 0, flash: 0, flashRGB: [255, 255, 255], hurtFlash: 0, hitstop: 0, slowmo: 0, timeScale: 1,
  hitMarker: 0, hitCrit: false, recoil: 0, bloom: 0, gunFlash: 0, sway: { x: 0, y: 0 },
  lockT: 0, lockE: null, beat: 0, boss: null, ended: false, ch: 0, waves: [], dif: { hp: 1, dmg: 1 }, supplyT: 0,
  // person modes
  kind: null, maxHp: 100, odMax: 7, rstate: null, rT: 0, left: 0, roundNo: 0,
  foe: { name: '파일럿', hp: 500, max: 500, od: false, barrier: false }, wins: { me: 0, foe: 0 },
  bar: { active: false, t: 0, cd: 0 }, barFlash: 0, persons: [], personLock: null, lockHead: false,
  dmgTotal: 0, heads: 0, kos: 0, menuOpen: false, steam: [], duel: false, holster: 0, twirl: 0,
};
const gun = createGun();
gun.setKind(G.weapon);
const input = { fire: false, joyX: 0, joyY: 0, dragDX: 0, dragDY: 0, gyroYaw: 0, gyroPitch: 0, tap: 0 };
// phone orientation (AR look in the training mode)
const ori = { ok: false, t: 0, yaw: 0, pitch: 0, up: 1, roll: 0, tilt: false, yaw0: null, pOff: 0 };
const oriLive = () => G.gyroOn && ori.ok && performance.now() - ori.t < 700;

// ================================================================ waves
// three chapters, each with its own aliens and boss, and an endless fourth. [type, second]
const CHAPTERS = [
  { name: '거실 습격', par: 200, hp: 1, dmg: 1, waves: [
    { small: '1-1', big: '습격 개시!', sub: '정찰형 이형체 접근', list: [['drone', 0], ['drone', 0.8], ['drone', 2.2], ['drone', 4], ['drone', 4.6]] },
    { small: '1-2', big: '방벽을 깨라!', sub: '결정형 이형체 출현 — 위상 방벽 확인', list: [['drone', 0], ['crystal', 1.2], ['drone', 2], ['drone', 4.5], ['drone', 5], ['drone', 7]] },
    { small: '1-3', big: '포위됐다!', sub: '다수 반응 — 전 방위 경계', list: [['crystal', 0], ['drone', 0.6], ['drone', 1.2], ['crystal', 3.5], ['drone', 5], ['drone', 5.4], ['crystal', 8], ['drone', 9], ['drone', 9.5]] },
    { boss: true, small: '1장 최종화', big: '제7 이형체', sub: '오르비스 강림!!', list: [['boss', 0]] },
  ] },
  { name: '그림자 무리', par: 230, hp: 1, dmg: 1, waves: [
    { small: '2-1', big: '돌진 주의!', sub: '신종 자폭체 — 다가오기 전에 쏴라', list: [['bomber', 0], ['drone', 0.6], ['bomber', 2.5], ['drone', 3.2], ['bomber', 5], ['bomber', 5.8], ['drone', 7], ['bomber', 8.5]] },
    { small: '2-2', big: '갈라진다!', sub: '신종 분열체 — 터지면 셋으로 나뉜다', list: [['splitter', 0], ['drone', 1], ['splitter', 3], ['bomber', 5], ['splitter', 8], ['bomber', 9]] },
    { small: '2-3', big: '어디로 갔지?', sub: '신종 은신체 — 맞으면 순간 이동', list: [['phantom', 0], ['phantom', 1.5], ['bomber', 4], ['phantom', 6], ['splitter', 7], ['phantom', 10], ['bomber', 11], ['bomber', 11.6]] },
    { boss: true, small: '2장 최종화', big: '제8 이형체', sub: '게미나 — 눈을 뜬 쪽을 쏴라!!', list: [['gemina', 0]] },
  ] },
  { name: '심연의 문', par: 270, hp: 1.1, dmg: 1.1, waves: [
    { small: '3-1', big: '방패를 부숴라!', sub: '신종 수호체 — 다른 적을 지켜준다', list: [['guard', 0], ['drone', 0.6], ['drone', 1.2], ['crystal', 2], ['bomber', 5], ['drone', 6], ['bomber', 7]] },
    { small: '3-2', big: '총공격!', sub: '모든 종이 몰려온다', list: [['splitter', 0], ['phantom', 1], ['bomber', 3], ['bomber', 3.4], ['crystal', 5], ['guard', 7], ['splitter', 8], ['phantom', 9.5], ['bomber', 12]] },
    { small: '3-3', big: '문이 열린다!', sub: '심연 반응 최대 — 버텨라', list: [['guard', 0], ['phantom', 0.8], ['phantom', 1.6], ['bomber', 3.5], ['bomber', 4], ['bomber', 4.5], ['crystal', 7], ['crystal', 8], ['guard', 9.5], ['splitter', 11], ['bomber', 14], ['bomber', 14.4]] },
    { boss: true, small: '3장 최종화', big: '제9 이형체', sub: '아비수스 — 고리핵을 전부 부숴라!!', list: [['abyssus', 0]] },
  ] },
  { name: '무한 습격', endless: true, hp: 1, dmg: 1 },
  { name: '오늘의 작전', daily: true, par: 230, hp: 1, dmg: 1, waves: [] },
];
const ENDLESS = 3, DAILY = 4, BOSS_ORDER = ['boss', 'gemina', 'abyssus'];
// endless: every wave has more points to spend; a boss every fifth
function endlessWave(i) {
  const n = i + 1;
  if (n % 5 === 0) { const type = BOSS_ORDER[(n / 5 - 1) % 3], T = TYPES[type]; return { boss: true, small: n + '파', big: T.title[0], sub: T.title[1] + ' 난입!!', list: [[type, 0]] }; }
  const pool = [['drone', 1, 1], ['bomber', 1.3, 2], ['crystal', 2.6, 2], ['splitter', 2.3, 3], ['phantom', 2, 4], ['guard', 2.6, 6]].filter(q => q[2] <= n), list = [];
  let left = 4 + n * 1.5, t = 0, guards = 0;
  while (left > 0.9 && list.length < 26) { const q = pool[Math.random() * pool.length | 0]; if (q[1] > left + 0.3 || (q[0] === 'guard' && guards++ > 1)) { left -= 0.05; continue; } list.push([q[0], t]); left -= q[1]; t += rand(0.4, 1.7) * Math.max(0.55, 1 - n * 0.02); }
  return { small: n + '파', big: `제${n}파!`, sub: ['쉴 틈이 없다!', '끝이 없다!', '더 온다!', '아직 멀었다!'][n % 4], list };
}
const pveBest = () => { try { return { r: [], e: 0, ...JSON.parse(localStorage.getItem('yg-pve') || '{}') }; } catch (e) { return { r: [], e: 0 }; } };

// 오늘의 작전: the date decides the weapon, the twist and every wave, so everybody plays the same mission that day
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TWISTS = [
  { id: 'glass', name: '유리 대포', sub: '너도 나도 두 배로 아프다', hp: 0.5, dmg: 1.9 }, { id: 'ammo', name: '무한 탄창', sub: '장전 없이 쏟아부어라', hp: 1.25, dmg: 1.1 }, { id: 'limit', name: '한계 돌파 축제', sub: '게이지가 세 배로 찬다', hp: 1.3, dmg: 1.15 },
  { id: 'dark', name: '정전', sub: '손전등만 믿어라', hp: 0.85, dmg: 0.85 }, { id: 'supply', name: '보급 잔치', sub: '상자가 쏟아진다', hp: 1.25, dmg: 1.25 }, { id: 'swarm', name: '새끼체 대소동', sub: '작은 녀석들이 떼로 온다', hp: 0.8, dmg: 0.8 },
];
function dailyPlan(key = dayKey()) {
  let h = 2166136261; for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619); const rnd = () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; rnd();
  const tw = TWISTS[rnd() * TWISTS.length | 0], w = WPN_IDS[rnd() * WPN_IDS.length | 0], boss = BOSS_ORDER[rnd() * 3 | 0], waves = [], says = ['작전 개시!', '아직 온다!', '버텨라!', '마지막 고비!'];
  const pool = [['drone', 1], ['bomber', 1.3], ['crystal', 2.6], ['splitter', 2.3], ['phantom', 2], ['guard', 2.6]];
  for (let i = 0; i < 4; i++) { let left = 7 + i * 2.6, t = 0, g = 0; const list = []; while (left > 0.9) { const q = pool[rnd() * (i ? 6 : 4) | 0]; if (q[1] > left + 0.2 || (q[0] === 'guard' && g++)) { left -= 0.12; continue; } list.push([q[0], t]); if (tw.id === 'swarm') list.push(['mite', t + 0.3], ['mite', t + 0.7]); left -= q[1]; t += 0.5 + rnd() * 1.5; } if (tw.id === 'supply') list.push(['bomb', t * 0.5], ['limit', t * 0.8]); waves.push({ small: `작전 ${i + 1}/5`, big: says[i], sub: i ? tw.name : tw.sub, list }); }
  const T = TYPES[boss]; waves.push({ boss: true, small: '작전 5/5', big: T.title[0], sub: T.title[1] + ' 강림!!', list: [[boss, 0]] });
  return { key, tw, w, waves };
}
const dailyBest = () => { try { const d = JSON.parse(localStorage.getItem('yg-daily') || '{}'); return d.key === dayKey() ? d : { key: dayKey(), best: 0, win: false }; } catch (e) { return { key: dayKey(), best: 0, win: false }; } };
function setupDaily() {
  const p = G.day = dailyPlan(), C = CHAPTERS[DAILY], w = wpnOf(p.w); Object.assign(C, { waves: p.waves, hp: p.tw.hp, dmg: p.tw.dmg });
  G.rwid = p.w; G.rw = w; gun.setKind(p.w); G.ammo = w.mag;
}
function endDaily(win, total, acc) {
  const d = dailyBest(), rec = total > d.best, md = G.day.key.slice(5).replace('-', '/'); if (rec) d.best = total; d.win ||= win; try { localStorage.setItem('yg-daily', JSON.stringify(d)); } catch (e) { /* private mode */ } if (win) medals.collect('daily5', G.day.key);
  const star = !win ? 0 : total >= 26000 ? 3 : total >= 19000 ? 2 : 1;
  showResult({
    head: win ? '작전 성공!!' : '작전 중단…', fail: !win, rank: win ? 'SAB'[3 - star] : 'C', sub: `${G.day.tw.name} · ${wpnOf(G.day.w).kr}${rec && total ? ' — 오늘 최고 점수!' : ''}`,
    stats: [['점수', total.toLocaleString()], ['오늘 최고', d.best.toLocaleString()], ['시간', fmtTime(G.t)], ['명중률', (acc * 100).toFixed(1) + '%'], ['최대 콤보', G.maxCombo]], retry: '다시 도전',
    share: `헥사 스트라이크 오늘의 작전 ${md}\n${G.day.tw.name} · ${wpnOf(G.day.w).kr}\n${win ? '성공 ' + '★'.repeat(star) + '☆'.repeat(3 - star) : `${G.wave + 1}/5에서 중단`} ${total.toLocaleString()}점\n${PAGE}`,
  });
}
async function shareText(text) {
  const b = $('#rShare'); try { if (navigator.share) { await navigator.share({ text }); return; } await navigator.clipboard.writeText(text); b.textContent = '복사됨!'; setTimeout(() => { b.textContent = '점수 자랑하기'; }, 1500); } catch (e) { /* closed the share sheet */ }
}
let waveRun = 0;
function startWave(i) {
  const C = CHAPTERS[G.ch], run = ++waveRun;
  G.wave = i; G.nadeN = Math.max(G.nadeN, NADE_N);
  const w = C.endless ? endlessWave(i) : C.waves[i];
  G.dif = C.endless ? { hp: (w.boss ? 0.62 : 1) * (1 + i * 0.045), dmg: Math.min(2, 0.9 + i * 0.03) } : { hp: C.hp, dmg: C.dmg };
  G.waveQueue = w.list.map(([type, t]) => ({ type, t }));
  if (i > 0) G.waveQueue.push({ type: w.boss ? 'limit' : G.hp < 55 || i % 3 === 1 ? 'heal' : i % 3 === 2 ? 'bomb' : 'limit', t: w.boss ? 9 : 4.5 });
  G.waveQueue.sort((a, b) => a.t - b.t); G.supplyT = 0;
  G.waveT = -2.2;
  G.waveActive = true;
  D.waveLbl.textContent = w.small;
  if (w.boss) {
    G.waveT = -4;
    D.warning.classList.remove('hidden');
    Sfx.alarm(7);
    Sfx.setIntensity(2);
    setMission('경고! 거대 반응!', true);
    setTimeout(() => { D.warning.classList.add('hidden'); if (run === waveRun && G.kind === 'pve' && G.mode === 'play') showCard(w); }, 3000);
  } else {
    Sfx.setIntensity(i >= 1 ? 1 : 0);
    showCard(w);
    setMission('이형체를 격파하라!');
  }
}
function showCard(w) {
  D.cardSmall.textContent = w.small; D.cardBig.textContent = w.big; D.cardSub.textContent = w.sub;
  D.card.classList.remove('show'); void D.card.offsetWidth; D.card.classList.add('show');
  Sfx.ui(600); setTimeout(() => Sfx.ui(900), 90);
}
let missionCache = '';
function setMission(txt, warn = false) {
  if (missionCache !== txt) { D.mission.textContent = txt; missionCache = txt; }
  D.missionBox.classList.toggle('warn', warn);
}
function alertText(txt, color = '#ff7a00') {
  D.alert.textContent = txt; D.alert.style.color = color;
  D.alert.classList.remove('show'); void D.alert.offsetWidth; D.alert.classList.add('show');
}

// ================================================================ spawning
function spawn(type, opts = {}) {
  const T = TYPES[type], hp = T.item ? T.hp : T.hp * G.dif.hp;
  const a = opts.a ?? view.yaw + (T.item ? (Math.random() < 0.5 ? -0.9 : 0.9) : rand(-1, 1) * (T.boss ? 0 : 0.95));
  const p = opts.p ?? (T.boss ? 0.16 : T.item ? 0.32 : rand(-0.06, 0.3));
  const e = {
    type, T, a, p, baseP: p, d: opts.d ?? rand(48, 60), targetD: rand(T.dist[0], T.dist[1]),
    hp, maxHp: hp, shield: T.shield * G.dif.hp, maxShield: T.shield * G.dif.hp,
    rx: rand(0, TAU), ry: rand(0, TAU), spinX: rand(-0.8, 0.8), spinY: rand(0.6, 1.6) * (Math.random() < 0.5 ? -1 : 1),
    state: 'spawn', t: 0, st: 0, cd: rand(T.cd[0], T.cd[1]) * 0.6, interrupt: 0, hitFlash: 0, shieldFlash: 0,
    phase: rand(0, TAU), strafe: rand(0.15, 0.35) * (T.boss ? 0.3 : 1), alive: true,
    x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0, sr: 0, on: false, cx: 0, cy: 0, phase2: false, volley: 0, stun: 0, blinkT: 2.5, open: true, ...opts.x,
  };
  if (T.item) { e.drift = a > view.yaw ? -0.17 : 0.17; e.strafe = 0; }
  posOf(e);
  G.enemies.push(e);
  G.portals.push({ x: e.x, y: e.y, z: e.z, t: 0, life: 0.9, size: T.size * 2.2, big: !!T.boss });
  Sfx.spawn();
  if (T.item) alertText(T.name + ' — 쏴서 열어라!', '#7dff2e');
  if (T.boss && !opts.x) {
    G.boss = e;
    D.bossName.textContent = T.title[0]; D.bossTag.textContent = T.title[1];
    D.bossState.textContent = T.twin ? '한쪽만 눈을 떴다' : T.nodes ? '고리핵 작동 중' : '방벽 작동 중';
    D.bossBar.classList.remove('hidden');
    setMission(T.twin ? '눈을 뜬 쪽만 쏴라!' : T.nodes ? '고리핵을 전부 부숴라!' : '방벽을 부수고 코어를 쏴라!', true);
    if (T.twin) { e.side = 1; e.anchor = e.a; e.mate = spawn(type, { a, p, x: { mate: e, side: -1, anchor: a, open: false } }); }
    if (T.nodes) growNodes(e);
  }
  return e;
}
// ABYSSUS: a ring of nodes around the core. While one of them lives the core stays shut
function growNodes(b) {
  const n = b.T.nodes + (b.phase2 ? 1 : 0);
  for (let i = 0; i < n; i++) spawn('node', { a: b.a, p: b.p, d: b.d, x: { host: b, slot: i / n * TAU } });
  b.open = false; b.openT = 0;
}
const nodesOf = b => G.enemies.filter(o => o.alive && o.host === b);
const bossOpen = e => !e.T.boss || (e.shield <= 0 && e.open);
const guardOf = e => e.T.aura || e.T.boss || e.T.item || e.host ? null : G.enemies.find(o => o.alive && o.T.aura && o.state !== 'spawn');
function posOf(e) {
  const d = dirOf(e.a, e.p);
  e.x = d.x * e.d; e.y = d.y * e.d; e.z = d.z * e.d;
}

// ================================================================ particles (world space)
function burst(x, y, z, n, opt) {
  for (let i = 0; i < n; i++) {
    if (G.parts.length > 700) G.parts.shift();
    const u = rand(-1, 1), th = rand(0, TAU), r = Math.sqrt(1 - u * u);
    const sp = rand(opt.speed[0], opt.speed[1]);
    G.parts.push({
      x, y, z, vx: r * Math.cos(th) * sp, vy: u * sp + (opt.up || 0), vz: r * Math.sin(th) * sp,
      life: 0, max: rand(opt.life[0], opt.life[1]), kind: opt.kind, size: rand(opt.size[0], opt.size[1]),
      rgb: opt.rgb, drag: opt.drag ?? 2, grav: opt.grav ?? 0, rot: rand(0, TAU), vr: rand(-8, 8),
    });
  }
}
function sparks(p, rgb = '255,210,140', n = 14, sp = 14) {
  burst(p.x, p.y, p.z, n, { kind: 'spark', speed: [sp * 0.3, sp], life: [0.15, 0.45], size: [0.04, 0.09], rgb, drag: 3, grav: -9 });
}
function explosion(e, big = false) {
  const s = e.T.size;
  const col = e.T.edge || '255,120,140';
  burst(e.x, e.y, e.z, big ? 220 : 60, { kind: 'spark', speed: [s * 3, s * 16], life: [0.3, big ? 1.8 : 0.9], size: [0.05, 0.14], rgb: '255,220,160', drag: 1.6, grav: -6 });
  burst(e.x, e.y, e.z, big ? 60 : 14, { kind: 'shard', speed: [s * 2, s * 8], life: [0.5, big ? 2.2 : 1.1], size: [s * 0.15, s * 0.32], rgb: col, drag: 1.2, grav: -4 });
  burst(e.x, e.y, e.z, big ? 40 : 10, { kind: 'smoke', speed: [s * 0.4, s * 2], life: [0.8, big ? 3 : 1.6], size: [s * 0.6, s * 1.3], rgb: '60,40,40', drag: 1.5, up: 0.8 });
  burst(e.x, e.y, e.z, big ? 30 : 8, { kind: 'ember', speed: [s * 1, s * 5], life: [0.6, 1.4], size: [s * 0.15, s * 0.35], rgb: '255,140,40', drag: 2 });
  G.rings.push({ x: e.x, y: e.y, z: e.z, r0: s * 0.6, r1: s * (big ? 14 : 6), t: 0, life: big ? 1.2 : 0.55, rgb: '255,170,60', w: big ? 10 : 5 });
  G.rings.push({ x: e.x, y: e.y, z: e.z, r0: s * 0.3, r1: s * (big ? 9 : 4), t: 0, life: big ? 0.9 : 0.4, rgb: '255,255,255', w: 3 });
  G.pillars.push({ x: e.x, y: e.y, z: e.z, t: 0, life: big ? 2.4 : 0.85, w: s * (big ? 2.2 : 0.9), big });
  G.flash = big ? 1 : 0.35; G.flashRGB = [255, 230, 200];
  G.shake = Math.max(G.shake, big ? 40 : 12);
}

// ================================================================ combat
function addCombo() {
  G.combo++; G.comboT = 1.8; G.maxCombo = Math.max(G.maxCombo, G.combo);
  D.comboN.textContent = G.combo;
  D.combo.classList.add('on');
  D.combo.classList.remove('pop'); void D.combo.offsetWidth; D.combo.classList.add('pop');
}
function addText(x, y, z, txt, color = '#fff', size = 18, life = 0.8, vy = 1.6) {
  if (G.texts.length > 40) G.texts.shift();
  G.texts.push({ x, y, z, txt, color, size, t: 0, life, vy });
}
function gainOd(v) {
  if (G.odActive) return;
  if (G.kind === 'pve' && CHAPTERS[G.ch].daily && G.day.tw.id === 'limit') v *= 3;
  const was = G.od >= 100;
  G.od = Math.min(100, G.od + v);
  if (!was && G.od >= 100) { alertText('한계 돌파 준비 완료!', '#ff2050'); Sfx.ui(1800); }
}

function fire(k = 1) {
  const od = G.odActive;
  const person = G.kind !== 'pve';
  const WP = weapon();
  const late = G.fireCd > -0.05 ? Math.min(0, G.fireCd) : 0;   // carried over, so a slow phone fires just as fast as a quick one
  G.fireCd = person ? (od ? WP.cdOd : WP.cd) : (od ? WP.pveCdOd : WP.pveCd);
  if (WP.gap && G.hand === 0) G.fireCd = od ? WP.gapOd : WP.gap;        // a pair: right, left right after it, then a breath (G.hand is the one that fired last)
  if (WP.spinT) G.fireCd = lerp(WP.cdSlow, G.fireCd, G.spin);
  G.fireCd += late;
  G.shots++;
  const spread = (G.aimBlend > 0.6 ? WP.adsSpread : (person ? WP.spread : WP.spread * 1.8) + G.recoil * (person ? 3 : 5)) * (od ? 0.5 : 1) + G.bloom * (G.aimBlend > 0.6 ? 0.6 : 1) * (od ? 0.5 : 1);
  if (WP.bloom) G.bloom = Math.min(60, G.bloom + WP.bloom);
  const an = rand(0, TAU), rr = Math.sqrt(Math.random()) * spread;
  const tx = W / 2 + Math.cos(an) * rr, ty = H / 2 + Math.sin(an) * rr;
  if (WP.fx === 'pellet') { firePellets(WP, od, person); return; }
  if (WP.fx === 'missile') { launchMissile(WP, od, person, tx, ty); return; }
  if (WP.fx === 'orb') { launchOrb(WP, od, person); return; }
  if (WP.fx === 'disc') { launchDisc(WP, od, person); return; }
  if (person) { personShot(tx, ty, od, k); return; }

  shotFx(od, k);
  // view kick
  view.pitch += (od ? 0.004 : 0.0025) * (WP.fx === 'rail' ? 1 + k * 2 : 1);
  view.yaw += rand(-0.002, 0.002);
  const m = muzzleNow();
  if (WP.fx === 'rail') {
    // the slug goes through everything under the crosshair, at any depth
    const hits = pveTargetsAt(tx, ty, (od ? 1.6 : 1.25) * (1 + k * 0.3), true);
    const dmg = lerp(WP.pveDmg, WP.pveDmgMax, k) * (od ? 3 : 1);
    for (const h of hits) { if (h.bolt) killBolt(h.o); else hitEnemy(h.o, tx, ty, dmg); }
    pushTracer(m.x, m.y, tx, ty, od, hits.length > 0, k);
    return;
  }
  const h = pveTargetsAt(tx, ty, (od ? 1.6 : 1.12) * (G.aimBlend > 0.6 ? 1.12 : 1), false)[0];
  if (h) { if (h.bolt) killBolt(h.o); else hitEnemy(h.o, tx, ty, (od ? 3 : 1) * WP.pveDmg, WP.fx === 'slug'); }
  pushTracer(m.x, m.y, tx, ty, od, !!h, k);
}

// enemies / bolts whose screen disc contains the point; nearest first (all of them when `pierce`)
function pveTargetsAt(tx, ty, assist, pierce) {
  const out = [];
  for (const b of G.bolts) {
    if (!b.on || !b.alive) continue;
    const r = Math.max(14, b.sr * 1.6) * assist;
    if ((tx - b.sx) ** 2 + (ty - b.sy) ** 2 < r * r) out.push({ o: b, bolt: true, z: b.sz });
  }
  for (const e of G.enemies) {
    if (!e.alive || !e.on || e.state === 'spawn') continue;
    const r = Math.max(16, e.sr * 1.05) * assist;
    if ((tx - e.sx) ** 2 + (ty - e.sy) ** 2 < r * r) out.push({ o: e, bolt: false, z: e.sz });
  }
  out.sort((a, b) => a.z - b.z);
  return pierce ? out : out.slice(0, 1);
}
function killBolt(b) {
  b.alive = false;
  sparks(b, '255,140,60', 16, 10);
  G.rings.push({ x: b.x, y: b.y, z: b.z, r0: 0.2, r1: 2.2, t: 0, life: 0.3, rgb: '255,140,60', w: 3 });
  addText(b.x, b.y, b.z, '요격!', '#ffb21a', 14, 0.6);
  G.score += 80; addCombo(); gainOd(3); G.hits++;
  Sfx.hit(false);
  G.hitMarker = 0.14; G.hitCrit = false;
}
// the barrel that fires now: with two guns the picture on the screen still shows the other one
const muzzleNow = () => (gun.out.twin ? gun.out.twin[G.hand] : gun.out.muzzle);
const TWIN = ['255,140,20', '70,170,255'], TRAIL = { lance: 0.5, rail: 0.6, magnum: 0.5, musket: 0.46, pellet: 0.26, slug: 0.24 };
const tracerRgb = WP => (WP.fx === 'musket' ? TWIN[G.hand] : { pulse: '120,240,150', lance: '20,220,160', rail: '60,170,255', pellet: '255,180,40', magnum: '255,170,50', slug: '255,150,40' }[WP.fx] || WP.rgb.join(','));
function pushTracer(x0, y0, x1, y1, od, hit, k = 1) {
  const WP = weapon();
  G.tracers.push({ x0, y0, x1, y1, t: 0, life: od && WP.fx !== 'rail' ? 0.2 : WP.tracer * (WP.fx === 'rail' ? 0.6 + 0.4 * k : 1), od, hit, fx: WP.fx, k, rgb: tracerRgb(WP) });
  G.trails.push({ x0, y0, x1, y1, t: -0.03, life: TRAIL[WP.fx] || 0.3, fx: WP.fx, rgb: od ? '255,60,90' : tracerRgb(WP), s: rand(0, 99) }); if (G.trails.length > 24) G.trails.shift();
  if (hit) impactFx(x1, y1, WP.fx, od, k, WP.fx === 'rail' || WP.fx === 'lance' ? 0.03 : WP.tracer * 0.42);
}

// how hard each kind of shot hits the screen. life: muzzle flash seconds, punch: zoom kick, speed: radial streaks, stop: hit-stop
const SHOT = {
  pulse: { life: 0.1, shake: 1, punch: 0.18, speed: 0, flash: 0, stop: 0 },
  lance: { life: 0.22, shake: 2.1, punch: 1, speed: 0.9, flash: 0.16, stop: 0.03 },
  rail: { life: 0.26, shake: 2.3, punch: 1.15, speed: 1, flash: 0.22, stop: 0.035 },
  pellet: { life: 0.16, shake: 2.4, punch: 0.9, speed: 0.7, flash: 0.1, stop: 0.022 },
  missile: { life: 0.2, shake: 1.6, punch: 0.45, speed: 0.25, flash: 0.04, stop: 0 },
  slug: { life: 0.07, shake: 1.3, punch: 0.16, speed: 0, flash: 0, stop: 0 },
  orb: { life: 0.34, shake: 2, punch: 0.8, speed: 0.4, flash: 0.1, stop: 0.02 },
  disc: { life: 0.18, shake: 1.7, punch: 0.6, speed: 0.5, flash: 0.04, stop: 0.012 },
  magnum: { life: 0.24, shake: 3.4, punch: 1.5, speed: 1.1, flash: 0.24, stop: 0.05 },
  musket: { life: 0.19, shake: 2, punch: 0.8, speed: 0.5, flash: 0.07, stop: 0.016 },
};
function shotFx(od, k = 1) {
  const WP = weapon();
  const kick = WP.kick * (WP.fx === 'rail' ? lerp(0.45, 1.25, k) : 1);
  G.recoil = Math.min(WP.fx === 'pulse' ? 1.4 : WP.fx === 'slug' ? 1.1 : 2, G.recoil + (od ? 1 : 0.75) * kick);
  G.gunFlash = 1; G.lastShot = G.t;
  G.shotN++; G.shotK = k; if (WP.gap) G.hand = 1 - G.hand;
  const rgb = od ? [255, 60, 80] : WP.gap ? TWIN[G.hand].split(',').map(Number) : WP.rgb, F = WP.shot || SHOT[WP.fx] || SHOT.pulse, q = WP.fx === 'rail' ? 0.25 + 0.75 * k : 1;
  G.shake = Math.max(G.shake, (od ? 7 : 2.5) * kick * F.shake);
  G.mz = { t: 0, life: F.life * (WP.fx === 'rail' ? 0.6 + 0.4 * k : 1), fx: WP.fx, k, od, rgb, rot: rand(0, TAU), n: G.shotN };
  G.punch = Math.max(G.punch, F.punch * q); G.speed = Math.max(G.speed, F.speed * q);
  if (F.flash) { G.flash = Math.max(G.flash, F.flash * q); G.flashRGB = rgb; }
  G.hitstop = Math.max(G.hitstop, F.stop * q);
  // the shot written into the picture, beside the barrel
  const mz = muzzleNow(), wx = clamp(mz.x - W * 0.3, W * 0.2, W * 0.8), wy = clamp(mz.y + H * 0.13, H * 0.6, H * 0.76);
  switch (WP.fx) {
    case 'lance': boom(wx, wy, '콰아앙!', 60, { col: '#19e0a0' }); break;
    case 'rail': boom(wx, wy, k > 0.6 ? '쿠콰앙!!' : '파앙!', lerp(36, 66, k), { col: '#2fa8ff', life: 0.7 }); break;
    case 'pellet': boom(wx, wy, '쾅!', 76, { col: '#ff8a00', hot: '#ffd91a' }); break;
    case 'missile': boom(wx, wy, '슈웅!', 46, { col: '#fff', hot: '#ffb21a', vx: 120, vy: -90 }); break;
    case 'slug': if (G.shotN % 9 === 1) boom(wx + rand(-24, 24), wy + rand(-26, 26), ['두두두!', '드르르륵!', '투다다다!'][(G.shotN / 9 | 0) % 3], 44, { col: od ? '#ff3b62' : '#ff8a00', hot: '#ffd91a', life: 0.42, jit: 4 }); break;
    case 'orb': boom(wx, wy, '구우웅…', 54, { col: '#b46bff', hot: '#fff', life: 0.8 }); break;
    case 'disc': boom(wx, wy, '쉬이잉!', 50, { col: '#19d8d0', hot: '#fff', vx: 90, vy: -70 }); break;
    case 'magnum': boom(W * 0.27, H * 0.75, '타앙!!', G.duel ? 92 : 62, { col: '#ff7a00', hot: '#ffd91a', life: G.duel ? 0.8 : 0.42, jit: 3 }); break;
    case 'musket': boom(W * (G.hand ? 0.25 : 0.75), H * (G.hand ? 0.7 : 0.75), G.hand ? '타앙!' : '쾅!', 54, { col: G.hand ? '#46b4ff' : '#ff7a00', hot: G.hand ? '#fff' : '#ffd91a', life: 0.42, jit: 3 }); break;
    default: if (G.shotN % 3 === 1) boom(wx + rand(-20, 20), wy + rand(-24, 24), od ? '투콰!' : ['탕!', '타탕!', '투둥!'][(G.shotN / 3 | 0) % 3], 34, { col: od ? '#ff3b62' : '#5dff7a', life: 0.32 });
  }
  switch (WP.fx) {
    case 'lance': Sfx.snipe(od); vib(od ? [45, 25, 20] : [35, 25, 12]); break;
    case 'rail': Sfx.rail(k, od); vib(k > 0.6 ? [Math.round(20 + 35 * k), 20, 20] : 15); break;
    case 'pellet': Sfx.scatter(od); Sfx.pump(0.24); vib([od ? 40 : 30, 150, 12, 60, 12]); break;
    case 'missile': Sfx.launch(); vib(18); break;
    case 'slug': Sfx.gat(od, G.shotN); if (G.shotN % 2) vib(7); break;
    case 'orb': Sfx.orb(); vib([14, 30, 26]); break;
    case 'disc': Sfx.discThrow(); vib([22, 20, 8]); break;
    case 'musket': Sfx.musket(G.hand); vib(G.hand ? [34, 16, 10] : [42, 16, 12]); break;
    case 'magnum': Sfx.magnum(); vib([55, 25, 20, 40, 12]); break;
    default: Sfx.shot(od, G.shotN); vib(od ? 12 : 6);
  }
  useAmmo(od);
}
// LIMIT RELEASE = bottomless magazine
function useAmmo(od) {
  if (od) return;
  const WP = weapon();
  G.ammo = Math.max(0, G.ammo - 1);
  if (G.ammo === 0) G.autoRl = WP.fx === 'lance' || WP.fx === 'rail' ? 0.35 : WP.fx === 'orb' || WP.fx === 'disc' ? 0.55 : 0.18;   // let the last shot land, then reload by itself
  else if (G.ammo <= Math.ceil(WP.mag * 0.25) && ((WP.fx !== 'arc' && WP.fx !== 'slug') || G.ammo % 4 === 0)) Sfx.lowAmmo();
}

// ---- trigger handling per weapon type
let chargeSnd = null, arcSnd = null, spinSnd = null;
function dryFire() { if (G.rl < 0 && G.autoRl <= 0) { Sfx.dry(); G.fireCd = 0.25; startReload(); } }
function updateTrigger(dt) {
  if (G.duel) { duelTrigger(); return; }
  const WP = weapon();
  const ready = canShoot() && !reloadBusy() && G.fireCd <= 0;
  const loaded = G.ammo > 0 || G.odActive;
  if (WP.mode === 'charge') {
    // hold: rails charge up · release: fire (a quick tap fires a weak shot)
    if (input.fire && ready && loaded) {
      if (G.charge === 0) { chargeSnd = Sfx.railCharge(); if (G.rl >= 0) G.rl = -1; }
      G.charge = Math.min(1, G.charge + dt / (WP.chargeT * (G.odActive ? 0.55 : 1)));
      chargeSnd.set(G.charge);
      if (G.charge >= 1 && !G.chargeFull) { G.chargeFull = true; Sfx.lockOn(); vib(10); }
    } else if (G.charge > 0) {
      const k = Math.max(0.08, G.charge);
      stopCharge();
      if (!input.fire && canShoot() && !reloadBusy()) fire(k);
    } else if (input.fire && ready && !loaded) dryFire();
    return;
  }
  if (WP.mode === 'arc') {
    if (input.fire && canShoot() && !reloadBusy() && loaded) {
      if (!G.arc.on) { G.arc.on = true; G.arc.tick = 0; G.arc.id = 0; G.arc.tgt = null; arcSnd = Sfx.arcStart(); if (G.rl >= 0) G.rl = -1; }
      G.arc.tick -= dt;
      let n = 0;
      while (G.arc.on && G.arc.tick <= 0 && n++ < 3) { G.arc.tick += WP.tick * (G.odActive ? 0.6 : 1); arcTick(WP); }
      if (G.arc.on && !G.odActive && G.ammo <= 0) stopArc();
    } else {
      if (G.arc.on) stopArc();
      if (input.fire && ready && !loaded) dryFire();
    }
    return;
  }
  if (WP.spinT) {
    // barrels wind up while the trigger is held and coast down afterwards
    const on = input.fire && canShoot() && !reloadBusy() && loaded, was = G.spin;
    G.spin = clamp(G.spin + dt * (on ? 1 / WP.spinT * (G.odActive ? 2 : 1) : -1.6), 0, 1);
    if (G.spin > 0 && !spinSnd) spinSnd = Sfx.gatSpin(); if (spinSnd) spinSnd.set(G.spin);
    if (!G.spin && was) stopSpin();
    if (on && G.spin < 0.16) return;
  }
  if (input.fire && ready) {
    if (loaded) {
      if (G.rl >= 0) G.rl = -1;          // fire cancels the last bit of the settle animation
      fire();
    } else dryFire();
  }
}
function stopCharge() { G.charge = 0; G.chargeFull = false; if (chargeSnd) { chargeSnd.stop(); chargeSnd = null; } }
function stopArc() { G.arc.on = false; G.arc.tgt = null; G.arc.chain = []; if (arcSnd) { arcSnd.stop(); arcSnd = null; } }
function stopSpin() { G.spin = 0; if (spinSnd) { spinSnd.stop(); spinSnd = null; } }
function stopWeaponLoops() { stopCharge(); stopArc(); stopSpin(); }

// ---- SG-04: pellets
function firePellets(WP, od, person) {
  shotFx(od);
  const u = Math.min(W, H) / 400;
  const R = (G.aimBlend > 0.6 ? WP.adsSpread : WP.spread) * u * (od ? 0.75 : 1) * (person ? 1 : 1.3);
  const m = gun.out.muzzle, rot = rand(0, TAU);
  const byTarget = new Map();
  let anyHit = false;
  for (let i = 0; i < WP.pellets; i++) {
    const a = rot + (i / (WP.pellets - 1)) * TAU, r = i === 0 ? rand(0, R * 0.15) : R * rand(0.45, 1);
    const x = W / 2 + Math.cos(a) * r, y = H / 2 + Math.sin(a) * r * 0.85;
    let hit = false;
    if (person) {
      const h = hitPerson(x, y);
      if (h) {
        hit = true;
        const acc = byTarget.get(h.p) || { h, dmg: 0, n: 0, head: false, x, y };
        acc.dmg += (h.head ? WP.head : WP.body) * (od ? 2 : 1); acc.n++; acc.head = acc.head || h.head;
        if (h.head) { acc.x = x; acc.y = y; }
        byTarget.set(h.p, acc);
      }
    } else {
      const t = pveTargetsAt(x, y, od ? 1.4 : 1.05, false)[0];
      if (t) {
        hit = true;
        const acc = byTarget.get(t.o) || { t, dmg: 0, n: 0, x, y };
        acc.dmg += WP.pveDmg * (od ? 3 : 1); acc.n++;
        if (Math.hypot(x - W / 2, y - H / 2) < Math.hypot(acc.x - W / 2, acc.y - H / 2)) { acc.x = x; acc.y = y; }
        byTarget.set(t.o, acc);
      }
    }
    anyHit = anyHit || hit;
    G.tracers.push({ x0: m.x + rand(-4, 4), y0: m.y + rand(-4, 4), x1: x, y1: y, t: 0, life: WP.tracer * rand(0.8, 1.3), od, hit, fx: 'pellet', k: 1 });
    if (hit) impactFx(x, y, 'pellet', od, 1, 0.035);
  }
  if (!person) { view.pitch += od ? 0.006 : 0.004; view.yaw += rand(-0.003, 0.003); }
  // one damage event per target, so the opponent's phone gets one hit message per blast
  for (const acc of byTarget.values()) {
    if (person) personDamage({ ...acc.h, head: acc.head }, Math.round(acc.dmg), acc.x, acc.y, { tag: acc.n > 1 ? `×${acc.n}` : '' });
    else if (acc.t.bolt) killBolt(acc.t.o);
    else hitEnemy(acc.t.o, acc.x, acc.y, acc.dmg);
  }
}

// ---- AC-7: arc lightning
// target nearest the crosshair inside the lock radius (sticky to the current one)
function arcPick(WP) {
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) * WP.lockR;
  if (G.kind !== 'pve') {
    let best = null, bd = 1e9;
    for (const p of G.persons) {
      const under = hitPerson(cx, cy);
      const dh = Math.hypot(p.head.x - cx, p.head.y - cy) - p.head.r, db = Math.hypot(p.cx - cx, p.cy - cy) - p.sw * 0.5;
      let d = under && under.p === p ? -1 : Math.min(dh, db);
      if (p.id && p.id === G.arc.id) d -= R * 0.35;
      if (d < R && d < bd) { bd = d; best = p; }
    }
    return best ? { p: best } : null;
  }
  let best = null, bd = 1e9;
  for (const b of G.bolts) {
    if (!b.on || !b.alive) continue;
    const d = Math.hypot(b.sx - cx, b.sy - cy) - 10;
    if (d < R * 1.2 && d < bd) { bd = d - R; best = { b }; }       // incoming bolts take priority
  }
  for (const e of G.enemies) {
    if (!e.alive || !e.on || e.state === 'spawn') continue;
    let d = Math.hypot(e.sx - cx, e.sy - cy) - e.sr;
    if (e === G.arc.tgt?.e) d -= R * 0.35;
    if (d < R && d < bd) { bd = d; best = { e }; }
  }
  return best;
}
function arcTick(WP) {
  const od = G.odActive;
  G.shots++;
  G.gunFlash = Math.max(G.gunFlash, 0.55); G.lastShot = G.t; G.shotN++; G.shotK = 1;
  G.recoil = Math.min(0.6, G.recoil + WP.kick);
  G.shake = Math.max(G.shake, od ? 2.5 : 1.2);
  useAmmo(od);
  const tg = arcPick(WP);
  const prevId = G.arc.id;
  G.arc.tgt = tg; G.arc.chain = [];
  if (arcSnd) arcSnd.set(!!tg);
  if (!tg) { G.arc.id = 0; return; }
  if (Math.random() < 0.5) Sfx.zap();
  if (G.shots % 7 === 1) boom(W * rand(0.24, 0.34), H * rand(0.6, 0.72), ['파지직!', '찌릿!', '파직!'][(G.shots / 7 | 0) % 3], 40, { col: od ? '#ff3b62' : '#8f9bff', life: 0.5, jit: 4 });
  if (tg.p) {
    const p = tg.p;
    G.arc.id = p.id || 0;
    if (p.id !== prevId) Sfx.lockOn();
    const cx = W / 2, cy = H / 2;
    const head = Math.hypot(p.head.x - cx, p.head.y - cy) < p.head.r * 1.6;
    const x = head ? p.head.x : p.cx + rand(-0.15, 0.15) * p.sw, y = head ? p.head.y : p.cy + rand(-0.2, 0.2) * p.sw;
    G.arc.x = x; G.arc.y = y;
    if (G.shots % 2) impactFx(x, y, 'arc', od, 1);
    personDamage({ p, head, x, y }, (head ? WP.head : WP.body) * (od ? 2 : 1), x, y, { quiet: true });
    return;
  }
  if (tg.b) { G.arc.x = tg.b.sx; G.arc.y = tg.b.sy; killBolt(tg.b); G.arc.tgt = null; return; }
  const e = tg.e, dmg = WP.pveDmg * (od ? 3 : 1);
  if (G.shots % 2) impactFx(e.sx, e.sy, 'arc', od, 1);
  G.arc.x = e.sx; G.arc.y = e.sy;
  if (e !== G.lastArcE) { Sfx.lockOn(); G.lastArcE = e; }
  hitEnemy(e, e.sx + rand(-0.2, 0.2) * e.sr, e.sy + rand(-0.2, 0.2) * e.sr, dmg, true);
  // chain to the nearest neighbours
  let from = e;
  const used = new Set([e]);
  for (let c = 0; c < WP.chain; c++) {
    let nb = null, nd = Math.min(W, H) * 0.45;
    for (const o of G.enemies) {
      if (used.has(o) || !o.alive || !o.on || o.state === 'spawn') continue;
      const d = Math.hypot(o.sx - from.sx, o.sy - from.sy);
      if (d < nd) { nd = d; nb = o; }
    }
    if (!nb) break;
    used.add(nb); G.arc.chain.push(nb);
    hitEnemy(nb, nb.sx, nb.sy, dmg * 0.6, true);
    from = nb;
  }
}

// ---- MX-6: homing micro-missiles
// what the seeker is looking at right now: under the crosshair first, else nearest inside the dotted circle.
// `keep` = current lock (person id / enemy), slightly preferred so two targets side by side don't make it flicker
const seen = p => p.alpha > 0.85 && p.cx > 0 && p.cx < W && p.cy > 0 && p.cy < H;     // really on screen now, not a remembered track
function missileLock(WP, person, keep) {
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) * WP.lockR;
  let best = null, bd = R;
  if (person) {
    const under = hitPerson(cx, cy);
    if (under && seen(under.p)) return { p: under.p, id: under.p.id };
    for (const p of G.persons) {
      if (!seen(p)) continue;
      let d = Math.hypot(p.cx - cx, p.cy - cy) - p.sw * 0.5;
      if (d >= R) continue;
      if (p.id === keep) d -= R * 0.35;
      if (d < bd) { bd = d; best = p; }
    }
    return best ? { p: best, id: best.id } : null;
  }
  for (const e of G.enemies) {
    if (!e.alive || !e.on || e.state === 'spawn') continue;
    let d = Math.hypot(e.sx - cx, e.sy - cy) - e.sr;
    if (d >= R) continue;
    if (e === keep) d -= R * 0.35;
    if (d < bd) { bd = d; best = e; }
  }
  return best ? { e: best } : null;
}
// the lock has to be earned: keep the same target in the circle for WP.lockT seconds
function newLock() { return { id: null, tgt: null, t: 0, miss: 0, on: false }; }
function updateLock(dt) {
  const WP = weapon(), L = G.lock;
  if (WP.fx !== 'missile' || !canShoot() || reloadBusy()) { if (L.id !== null) G.lock = newLock(); return; }
  const c = missileLock(WP, G.kind !== 'pve', L.id), id = c ? (c.p ? c.id : c.e) : null;
  if (!c || id !== L.id) {
    L.miss += dt;
    if (L.id !== null && L.miss < 0.15) return;                  // brief tracking hiccup: hold, but don't progress
    G.lock = newLock();
    if (!c) return;
    G.lock.id = id;
  }
  const N = G.lock, k0 = N.t;
  N.tgt = c; N.miss = 0;
  N.t = Math.min(1, N.t + dt / (WP.lockT * (G.odActive ? 0.5 : 1)));
  if (N.on) return;
  for (let i = 0; i < 4; i++) if ((k0 < i / 4 && N.t >= i / 4) || (i === 0 && k0 === 0)) Sfx.lockTick(i);
  if (N.t >= 1) { N.on = true; Sfx.lockOn(); vib([12, 30, 12]); }
}
function launchMissile(WP, od, person, tx, ty) {
  shotFx(od);
  const m = gun.out.muzzle, lock = G.lock.on ? { ...G.lock.tgt } : null;
  const side = G.missiles.length % 2 ? 1 : -1;
  const ms = {
    x0: m.x, y0: m.y, x: m.x, y: m.y, t: 0, life: WP.flight * rand(0.9, 1.1), od, lock, tx, ty,
    cx: m.x + side * rand(0.12, 0.3) * W - (m.x - W / 2) * 0.4, cy: m.y - rand(0.35, 0.6) * H,
    trail: [], lost: false, wob: rand(0, TAU),
  };
  if (lock) missileTarget(ms);
  else { ms.cx = (m.x + tx) / 2; ms.cy = (m.y + ty) / 2; ms.life = WP.flight * 1.25; }    // no lock: dumb rocket, dead straight at the crosshair
  G.missiles.push(ms);
  if (!person) { view.pitch += 0.002; }
}
// steer towards the locked target; it is shaken off the moment the target is out of the picture
function missileTarget(ms) {
  const L = ms.lock;
  if (!L || ms.lost) return;
  if (L.p) {
    const p = G.persons.find(q => q.id === L.id);
    if (p && seen(p)) { ms.tx = p.cx; ms.ty = p.cy - p.sw * 0.1; L.p = p; return; }
  } else if (L.e.alive && L.e.on) { ms.tx = L.e.sx; ms.ty = L.e.sy; return; }
  ms.lost = true;
}
function updateMissiles(dt) {
  if (!G.missiles.length) return;
  const WP = wpnOf('swarm'), person = G.kind !== 'pve';
  for (const ms of G.missiles) {
    ms.t += dt;
    missileTarget(ms);
    const k = Math.min(1, ms.t / ms.life), e = k * k * (3 - 2 * k) * 0.35 + k * 0.65;
    const ix = (1 - e) * (1 - e) * ms.x0 + 2 * (1 - e) * e * ms.cx + e * e * ms.tx;
    const iy = (1 - e) * (1 - e) * ms.y0 + 2 * (1 - e) * e * ms.cy + e * e * ms.ty;
    const wob = Math.sin(ms.t * 30 + ms.wob) * 6 * (1 - k);
    ms.px = ms.x; ms.py = ms.y; ms.x = ix + wob; ms.y = iy - wob * 0.5;
    ms.trail.push(ms.x, ms.y); if (ms.trail.length > 36) ms.trail.splice(0, 2);
    if (k >= 1) { ms.done = true; missileImpact(ms, WP, person); }
  }
  G.missiles = G.missiles.filter(m => !m.done);
}
function missileImpact(ms, WP, person) {
  const x = ms.tx, y = ms.ty;
  Sfx.impact(false);
  impactFx(x, y, 'missile', ms.od, 1); boom(x - W * 0.18, y - H * 0.11, '쾅!!', 58, { col: '#ff5a1a', hot: '#ffd91a' });
  G.shake = Math.max(G.shake, 11); G.punch = Math.max(G.punch, 0.35);
  if (person) {
    const wp = unproject(x, y, 5);
    blastFx(wp, 0.35, ms.od);
    let h = hitPerson(x, y);
    if (h && !seen(h.p)) h = null;                               // nobody is really there any more
    if (!h && ms.lock && !ms.lost && ms.lock.p) h = { p: ms.lock.p, head: false };
    if (!h && ms.lost) addText(wp.x, wp.y + 0.25, wp.z, '빗나감', '#9fb4c8', 18, 0.7, 0.4);
    if (h) personDamage({ ...h, head: false }, WP.body * (ms.od ? 2 : 1), x, y, { blast: true });
    return;
  }
  let tgt = ms.lock && !ms.lost ? ms.lock.e : null;
  if (!tgt) { const t = pveTargetsAt(x, y, 1.2, false)[0]; if (t && t.bolt) { killBolt(t.o); return; } tgt = t ? t.o : null; }
  if (tgt) {
    blastFx(tgt, tgt.T.size * 0.5, ms.od);
    const dmg = WP.pveDmg * (ms.od ? 3 : 1);
    hitEnemy(tgt, tgt.sx, tgt.sy, dmg);
    // splash
    for (const o of G.enemies) {
      if (o === tgt || !o.alive) continue;
      if (Math.hypot(o.x - tgt.x, o.y - tgt.y, o.z - tgt.z) < tgt.T.size * 2 + 3) hitEnemy(o, o.sx, o.sy, dmg * 0.5, true);
    }
  } else blastFx(unproject(x, y, 18), 1.2, ms.od);
}
// ---- GV-3: a slow singularity. It drifts to wherever the crosshair is and bursts there
function launchOrb(WP, od, person) {
  shotFx(od);
  const m = gun.out.muzzle;
  G.orbs.push({ x0: m.x, y0: m.y, x: m.x, y: m.y, t: 0, life: WP.flight, od, seed: rand(0, 9) });
  if (!person) view.pitch += 0.004;
}
// how far a point is from somebody's body (0 = on it), in pixels
function bodyGap(p, x, y) {
  if (hitPerson(x, y)?.p === p) return 0;
  let d = Math.hypot(x - p.head.x, y - p.head.y) - p.head.r;
  const t = p.torso; for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) d = Math.min(d, segDist(x, y, t[a], t[b]));
  for (const [a, b] of p.limbs) d = Math.min(d, segDist(x, y, p.pts[a], p.pts[b]) - p.limbW);
  return Math.max(0, d);
}
const nearestBody = (x, y, R) => { let b = null, bd = R; for (const p of G.persons) { const d = bodyGap(p, x, y); if (d < bd && seen(p)) { bd = d; b = p; } } return b && { p: b, d: bd }; };
function updateOrbs(dt) {
  const WP = WPN.gravity, person = G.kind !== 'pve', cx = W / 2, cy = H / 2;
  for (const o of G.orbs) {
    o.t += dt; const k = Math.min(1, o.t / o.life), e = k * k * (3 - 2 * k);
    o.x = lerp(o.x0, cx, e) + Math.sin(k * PI) * W * 0.05; o.y = lerp(o.y0, cy, e) - Math.sin(k * PI) * H * 0.05;
    if (k < 1) continue;
    o.done = true;
    const R = Math.min(W, H) * WP.radius; let depth = 18;
    if (person) {
      depth = 5; const n = nearestBody(cx, cy, R);
      if (n) personDamage({ p: n.p, head: false }, Math.round(lerp(WP.body, WP.edge, n.d / R)) * (o.od ? 2 : 1), n.d ? n.p.cx : cx, n.d ? n.p.cy : cy, { big: n.d < R * 0.25, blast: true, tag: n.d ? '' : '정중앙!' });
    } else { let bd = R * 1.6; for (const e2 of G.enemies) { if (!e2.alive || !e2.on || e2.state === 'spawn') continue; const d = Math.hypot(e2.sx - cx, e2.sy - cy) - e2.sr; if (d < bd) { bd = d; depth = e2.d; } } }
    const w = unproject(cx, cy, depth);
    G.wells.push({ ...w, a: Math.atan2(w.x, w.z), p: Math.atan2(w.y, Math.hypot(w.x, w.z)), d: depth, t: 0, life: person ? 0.75 : 1.5, tick: 0, od: o.od, person, seed: o.seed });
    Sfx.well(person ? 0.7 : 1.4); boom(cx - W * 0.2, cy - H * 0.13, '콰직—!', 60, { col: '#b46bff', hot: '#fff', life: 0.8, jit: 4 });
    G.shake = Math.max(G.shake, 10); G.punch = Math.max(G.punch, 0.5); vib([20, 20, 50]);
  }
  G.orbs = G.orbs.filter(o => !o.done);
  for (const w of G.wells) {
    w.t += dt; if (w.person) continue;
    const R = w.d * 0.34, near = e => Math.hypot(e.x - w.x, e.y - w.y, e.z - w.z) < R + e.T.size * 0.6;
    // everything small is dragged in and cannot attack; shots flying past are swallowed
    for (const e of G.enemies) if (e.alive && !e.T.boss && e.state !== 'spawn' && near(e)) {
      e.a += wrapA(w.a - e.a) * Math.min(1, dt * 4); e.baseP += (w.p - e.baseP) * Math.min(1, dt * 4); e.d = damp(e.d, w.d, 4, dt); e.stun = 0.3;
    }
    for (const b of G.bolts) if (b.alive && Math.hypot(b.x - w.x, b.y - w.y, b.z - w.z) < R * 0.7) killBolt(b);
    const m = w.od ? 3 : 1, end = w.t >= w.life; w.tick -= dt;
    if (!w.soft && (w.tick <= 0 || end)) {
      w.tick = 0.16;
      for (const e of G.enemies) if (e.alive && e.state !== 'spawn' && near(e)) hitEnemy(e, e.sx + rand(-0.6, 0.6) * e.sr, e.sy + rand(-0.6, 0.6) * e.sr, (end ? WP.pveDmg : 0.4) * m, !end);
      if (end) { blastFx(w, 2.4, w.od); Sfx.explode(0.8); G.shake = Math.max(G.shake, 14); }
    }
  }
  G.wells = G.wells.filter(w => w.t < w.life);
}
// ---- RB-5: a saw blade. out -> (cut) -> loop -> second cut on a person, or hop from alien to alien -> back to the gun
function launchDisc(WP, od, person) {
  shotFx(od);
  const m = gun.out.muzzle, side = G.shotN % 2 ? 1 : -1;
  G.discs.push({ x: m.x, y: m.y, ax: m.x, ay: m.y, t: 0, life: WP.flight, ph: 'out', n: 0, od, side, rot: 0, trail: [], cut: new Set() });
  if (!person) view.pitch += 0.003;
}
function updateDiscs(dt) {
  if (!G.discs.length) return;
  const WP = WPN.disc, person = G.kind !== 'pve', cx = W / 2, cy = H / 2, m = gun.out.muzzle;
  const leg = (d, ph, life, tgt) => { d.ph = ph; d.ax = d.x; d.ay = d.y; d.t = 0; d.life = life; d.tgt = tgt || null; };
  const cutFx = d => { impactFx(d.x, d.y, 'disc', d.od, 1); Sfx.discHit(d.n); G.shake = Math.max(G.shake, 7); G.punch = Math.max(G.punch, 0.25); };
  for (const d of G.discs) {
    d.t += dt; d.rot += dt * 26 * d.side; const k = Math.min(1, d.t / d.life);
    let tx = cx, ty = cy, bow = 0;
    if (d.ph === 'home') { tx = m.x; ty = m.y; bow = 0.1; }
    else if (d.ph === 'loop') { const p = d.tgt && G.persons.find(q => q.id === d.tgt.id); if (p) { d.tgt = p; tx = p.cx; ty = p.cy; } const a = k * TAU * d.side - PI / 2, R = Math.min(W, H) * 0.3 * Math.sin(k * PI); d.x = lerp(d.ax, tx, k) + Math.cos(a) * R; d.y = lerp(d.ay, ty, k) + Math.sin(a) * R * 0.55; }
    else if (d.ph === 'hop' && d.tgt) { tx = d.tgt.sx; ty = d.tgt.sy; bow = 0.16; }
    if (d.ph !== 'loop') { const b = Math.sin(k * PI) * bow * W * d.side; d.x = lerp(d.ax, tx, k) + b * 0.4; d.y = lerp(d.ay, ty, k) - Math.abs(b); }
    d.trail.push(d.x, d.y); if (d.trail.length > 20) d.trail.splice(0, 2);
    if (k < 1) continue;
    if (d.ph === 'home') { d.done = true; if (canShoot()) Sfx.discCatch(); continue; }
    if (person) {
      if (d.ph === 'out') {
        let h = hitPerson(d.x, d.y); if (!h) { const n = nearestBody(d.x, d.y, 12); if (n) h = { p: n.p, head: false }; }
        if (h && seen(h.p)) { d.n++; cutFx(d); personDamage(h, (h.head ? WP.head : WP.body) * (d.od ? 2 : 1), d.x, d.y, {}); leg(d, 'loop', WP.flight * 1.5, h.p); } else leg(d, 'home', 0.3);
      } else {
        const n = nearestBody(cx, cy, Math.min(W, H) * WP.lockR);
        if (n) { d.n++; cutFx(d); personDamage({ p: n.p, head: false }, WP.back * (d.od ? 2 : 1), d.x, d.y, { tag: '되돌아 베기!' }); }
        leg(d, 'home', 0.3);
      }
      continue;
    }
    let o = null;
    if (d.ph === 'out') { const t = pveTargetsAt(d.x, d.y, d.od ? 1.6 : 1.3, false)[0]; o = t && t.o; } else if (d.tgt && d.tgt.alive && d.tgt.on) o = d.tgt;
    if (o) { d.n++; d.last = o; cutFx(d); if (o.T) { d.cut.add(o); hitEnemy(o, d.x, d.y, WP.pveDmg * (d.od ? 3 : 1) * 0.9 ** (d.n - 1)); } else killBolt(o); }
    // next victim: nearest one not cut yet; a lone alien is cut twice
    let nx = null, nd = Math.min(W, H) * 0.75;
    if (d.n && d.n < WP.bounce) for (const q of [...G.bolts, ...G.enemies]) { if (!q.alive || !q.on || q.state === 'spawn' || d.cut.has(q)) continue; const l = Math.hypot(q.sx - d.x, q.sy - d.y); if (l < nd) { nd = l; nx = q; } }
    if (!nx && d.n === 1 && d.last && d.last.T && d.last.alive) nx = d.last;
    if (nx) leg(d, 'hop', nx === d.last ? 0.3 : 0.15, nx); else leg(d, 'home', 0.3);
  }
  G.discs = G.discs.filter(d => !d.done);
}
function blastFx(p, s, od) {
  burst(p.x, p.y, p.z, 26, { kind: 'spark', speed: [s * 3, s * 12], life: [0.2, 0.6], size: [0.04, 0.1], rgb: '255,210,140', drag: 2, grav: -6 });
  burst(p.x, p.y, p.z, 8, { kind: 'smoke', speed: [s * 0.5, s * 2], life: [0.6, 1.2], size: [s * 0.8, s * 1.6], rgb: '70,60,60', drag: 1.5, up: 0.4 });
  burst(p.x, p.y, p.z, 6, { kind: 'ember', speed: [s, s * 5], life: [0.4, 0.9], size: [s * 0.2, s * 0.4], rgb: od ? '255,60,80' : '255,150,50', drag: 2 });
  G.rings.push({ x: p.x, y: p.y, z: p.z, r0: s * 0.3, r1: s * 4, t: 0, life: 0.35, rgb: od ? '255,80,100' : '255,170,60', w: 4, hex: true, rot: rand(0, TAU) });
  G.flash = Math.max(G.flash, 0.12); G.flashRGB = [255, 180, 110];
}

// ================================================================ grenades (nades.js): two a round, a different kind for every gun
const NADE_N = 2, NADE_MAX = 4;
const nadeId = () => G.rwid || G.weapon;
// not in the duels, not while a bomb is being handed round, not when only heads count
const nadeOk = () => !!G.kind && !G.pass && !G.duel && !G.hunt && !(R && (R.bomb || R.id === 'head'));
// the landing spot is a direction in the room, not a spot on the screen: the phone may turn, the mark stays
function lookAs(yaw, pitch, f) {
  const { cy, sy, cp, sp } = view; view.cy = Math.cos(yaw); view.sy = Math.sin(yaw); view.cp = Math.cos(pitch); view.sp = Math.sin(pitch);
  const r = f(); view.cy = cy; view.sy = sy; view.cp = cp; view.sp = sp; return r;
}
const nades = createNades({
  ctx, Sfx, W: () => W, H: () => H, U: () => Math.max(0.9, UU()), boom,
  live: () => (G.kind === 'pve' ? !G.ended : G.rstate === 'fight'),
  anchor(x, y, d) {
    if (G.kind === 'pve') return { w: unproject(x, y, d), z: view.zoom };
    const turn = oriLive(), yaw = turn ? ori.yaw : 0, pitch = turn ? ori.pitch : 0; return { w: lookAs(yaw, pitch, () => unproject(x, y, 5)), z: view.zoom, turn };
  },
  place(a) {
    const go = () => (project(a.w.x, a.w.y, a.w.z) ? { x: PJ.x, y: PJ.y, k: view.zoom / a.z } : null);
    return G.kind === 'pve' ? go() : lookAs(a.turn ? ori.yaw : 0, a.turn ? ori.pitch : 0, go);
  },
  // who can be hurt. People: only somebody the camera sees right now (when in doubt they got away), and only the one next to the mark
  targets(x) {
    if (G.kind === 'pve') return G.enemies.filter(e => e.alive && e.on && e.state !== 'spawn').map(e => ({ id: e, x: e.sx, y: e.sy, fat: e.sr * 0.7, gap: (a, b) => Math.max(0, Math.hypot(a - e.sx, b - e.sy) - e.sr), hit(dmg, a, b, o) { if (e.alive) { const h = G.hits; hitEnemy(e, e.sx + e.sr * 0.6, e.sy, dmg * 0.09 * o.pve, !!o.quiet); G.hits = h; } } }));
    let b = null; for (const p of G.persons) if (seen(p) && (!b || Math.abs(p.cx - x) < Math.abs(b.cx - x))) b = p; if (!b) return [];
    return [{ id: 1, x: b.cx, y: b.cy, fat: b.sw * 0.12, gap: (px, py) => bodyGap(b, px, py), hit: (dmg, px, py, o) => personDamage({ p: b, head: false }, dmg * (R && R.od ? 2 : 1), px, py, { ...o, nade: true, blast: true }) }];
  },
  feel(k, rgb) { G.shake = Math.max(G.shake, 20 * k); G.flash = Math.max(G.flash, 0.34 * k); G.flashRGB = rgb.split(',').map(Number); G.speed = Math.max(G.speed, k); G.punch = Math.max(G.punch, 0.8 * k); if (k > 0.5) { G.hitstop = Math.max(G.hitstop, 0.05); vib([30, 20, 60]); } },
  blast(x, y, a) { const pve = G.kind === 'pve', w = unproject(x, y, pve ? Math.hypot(a.w.x, a.w.y, a.w.z) : 5); blastFx(w, pve ? 2 : 0.45, false); if (pve) note('boom', { x, y }); },
  pull(n) { if (G.kind !== 'pve') return; const w = n.a.w; G.wells.push({ ...w, a: Math.atan2(w.x, w.z), p: Math.atan2(w.y, Math.hypot(w.x, w.z)), d: n.depth, t: 0, life: 0.9, tick: 0, soft: true, seed: n.seed }); },
  end(n) {
    if (G.kind === 'versus') net.send({ t: 'ne', hit: n.touched ? 1 : 0 });
    if (n.touched || G.kind === 'pve' || G.rstate !== 'fight') return;
    boom(n.on ? n.x : W / 2, (n.on ? n.y : H * 0.4) - 20, n.aimed ? '피했다!' : '빗나갔다!', 54, { col: n.aimed ? '#7dff2e' : '#fff', hot: '#fff', life: 0.9 }); if (G.kind === 'solo' && n.aimed) Sfx.say('dodge');
  },
});
const incoming = createIncoming({ ctx, W: () => W, H: () => H, U: () => Math.max(0.9, UU()), Sfx, boom, vib });
function updateNades(dt) { G.nadeCd = Math.max(0, G.nadeCd - dt); nades.update(dt); incoming.update(dt); }
function throwNade() {
  if (G.mode !== 'play' || !nadeOk() || !canShoot() || G.nadeCd > 0) return;
  if (G.nadeN <= 0) { Sfx.dry(); alertText('수류탄이 없다!', '#ff2050'); return; }
  const id = nadeId(), S = nadeOf(id), M = Math.min(W, H), cx = W / 2, cy = H / 2; let x = cx, y = cy, u = M * 0.1, depth = 14, aimed = false, bd = M * 0.45;
  if (G.kind === 'pve') {
    u = M * 0.13; for (const e of G.enemies) if (e.alive && e.on && e.state !== 'spawn') { const d = Math.max(0, Math.hypot(e.sx - cx, e.sy - cy) - e.sr) + (e.T.item ? M * 0.2 : 0); if (d < bd) { bd = d; x = e.sx; y = e.sy; depth = e.d; aimed = true; } }
  } else for (const p of G.persons) if (seen(p)) { const d = Math.max(0, Math.hypot(p.cx - cx, p.cy - cy) - p.sw); if (d < bd) { bd = d; x = p.cx; y = S.shape === 'sweep' ? (p.pts[11].y + p.pts[12].y) / 2 + p.sw * 0.1 : p.cy; u = Math.max(p.sw, 18); aimed = true; } }
  G.nadeN--; G.nadeCd = 0.9; G.fireCd = Math.max(G.fireCd, 0.3); G.sway.y = -1; G.recoil = Math.max(G.recoil, 0.35);
  nades.throwAt(id, x, y, u, depth, { x: W * 0.16, y: H * 1.02 }, aimed); Sfx.nadePin(); vib([12, 40, 24]); boom(W * 0.27, H * 0.7, '휙!', 46, { col: '#fff', hot: null, life: 0.4 });
  if (G.kind === 'versus') net.send({ t: 'nade', k: id }); else Sfx.say('nade', { delay: 0.02, vol: 1.1 });
}
function nadeHud() {
  const on = nadeOk(); if (hudCache.ndOn !== on) { hudCache.ndOn = on; body.classList.toggle('nades', on); } if (!on) return;
  const n = G.nadeN, id = nadeId(); setTxt(D.nadeN, 'ndN', String(n)); if (hudCache.ndE !== !n) { hudCache.ndE = !n; D.nade.classList.toggle('out', !n); }
  if (hudCache.ndId !== id) { hudCache.ndId = id; const c = D.nadeIc, q = c.getContext('2d'); q.clearRect(0, 0, c.width, c.height); drawNade(q, id, c.width / 2, c.height * 0.54, c.width * 0.3, 0.12); }
}

// ---- magazine / reload
function startReload() {
  const WP = weapon();
  if (G.rl >= 0 || G.ammo >= WP.mag || G.mode !== 'play' || G.ended) return false;
  if (G.kind !== 'pve' && G.rstate !== 'fight') return false;
  G.rl = 0; G.autoRl = 0;
  Sfx.reloadStart();
  if (G.kind === 'versus' && !G.duel) net.send({ t: 'rl' });
  return true;
}
// extra beats of each weapon's reload (progress, what happens) — timed to the 3D motion in gun.js
const CUES = {
  musket: [[0.03, () => Sfx.cock()], [0.17, () => { Sfx.whoosh(0.9); vib(12); }], [0.3, () => Sfx.whoosh(0.6)], [0.375, () => { Sfx.gemIn(0); vib(6); }], [0.405, () => { Sfx.gemIn(1); vib(6); }], [0.5, () => { Sfx.palm(0); vib(16); }], [0.59, () => Sfx.whoosh(0.8)], [0.68, () => Sfx.whoosh(0.6)]],
  revolver: [[0.06, () => { Sfx.cock(); Sfx.whoosh(0.5); }], [0.27, () => { Sfx.brass(6); vib([5, 15, 5, 15, 5]); }], [0.545, () => { Sfx.ratchet(0.32); vib([4, 20, 4, 25, 4, 30, 4]); }], [0.64, () => Sfx.whoosh(0.7)], [0.77, () => Sfx.whoosh(1)], [0.86, () => Sfx.whoosh(0.8)]],
  rifle: [[0.28, () => Sfx.whoosh(0.4)], [0.42, () => { Sfx.clank(0); vib(8); }], [0.625, () => Sfx.clank(1)]],
  sniper: [[0.05, () => Sfx.servo(true)], [0.36, () => Sfx.whoosh(0.5)], ...[0, 1, 2, 3, 4, 5].map(i => [0.52 + i * 0.024, () => { Sfx.pip(i); vib(5); }]), [0.68, () => Sfx.whoosh(0.9)]],
  rail: [[0.04, () => Sfx.whoosh(0.7)], [0.32, () => Sfx.whoosh(0.4)], [0.405, () => { Sfx.drop(0.215); vib(8); }], [0.58, () => Sfx.crackle(0.25)], [0.62, () => Sfx.riser(0.22)]],
  shotgun: [[0.05, () => Sfx.clank(1)], [0.24, () => Sfx.whoosh(0.8)], ...[0, 1, 2, 3, 4, 5].map(i => [0.475 + i * 0.024, () => { Sfx.ram(i); vib(7); G.shake = Math.max(G.shake, 3); }]), [0.63, () => Sfx.whoosh(0.6)], [0.75, () => Sfx.whoosh(0.9)]],
  arc: [[0.03, () => Sfx.crackle(0.12)], [0.32, () => Sfx.whoosh(0.4)], [0.5, () => { Sfx.screw(0); vib([4, 12, 4, 12, 4]); }], [0.61, () => { Sfx.screw(1); Sfx.crackle(0.2); vib([6, 12, 6, 12, 6]); }]],
  gatling: [[0.04, () => Sfx.servo(true)], [0.22, () => Sfx.belt(0.28)], [0.42, () => Sfx.whoosh(0.7)], [0.5, () => { Sfx.motor(0.8); Sfx.belt(0.76); vib([6, 40, 6, 34, 6, 28, 6, 22, 6, 16, 6, 12, 6, 8, 6]); }]],
  gravity: [[0.03, () => Sfx.servo(true)], [0.2, () => Sfx.hum(0.62)], [0.6, () => { Sfx.crackle(0.3); Sfx.riser(0.3); vib([8, 24, 12, 18, 18]); }]],
  disc: [[0.17, () => { Sfx.whoosh(1); Sfx.discThrow(); }], [0.45, () => Sfx.clank(1)], [0.475, () => { Sfx.cord(false); vib(14); }], [0.52, () => { boom(W * 0.3, H * 0.68, '푸드득…', 24, { col: '#c9c9d6' }); G.shake = Math.max(G.shake, 4); }], [0.63, () => Sfx.clank(0)], [0.715, () => Sfx.cord(true)]],
  swarm: [[0.07, () => { Sfx.clank(1); Sfx.servo(true); }], [0.24, () => Sfx.whoosh(0.8)], [0.41, () => Sfx.whoosh(0.5)], ...[0, 1, 2, 3, 4, 5].map(i => [0.53 + i * 0.036, () => { Sfx.pip(i); vib(5); }]), [0.74, () => Sfx.whoosh(0.7)]],
};
// the three big beats (old one out, new one in, ready): each gun has its own sound and its own lettering
const BEATS = {
  musket: { out: ['gemOut', '팅! 팅!', 36], in: 'palm', rack: ['clash', '차캉!!', 60] },
  rifle: { out: ['magOut', '팅!', 34], in: 'magIn', rack: ['rack', '찰칵!!', 50] },
  sniper: { out: ['gas', '푸쉬익', 32], in: 'slot', rack: ['breech', '쿠웅!!', 60] },
  rail: { out: ['steam', '덜컹!', 32], in: 'spike', rack: ['rails', '파지직!!', 50] },
  shotgun: { out: ['pops', '퐁퐁퐁!', 34], in: 'clank', rack: ['barrelShut', '철커덕!!', 58] },
  arc: { out: ['glass', '쨍그랑!', 36], in: 'clank', rack: ['ignite', '번쩍!!', 54] },
  gatling: { out: ['clank', '덜컥!', 32], in: 'lid', rack: ['rack', '위이잉!!', 56] },
  gravity: { out: ['steam', '퓨우…', 32], in: 'gulp', rack: ['cage', '우우웅!!', 54] },
  disc: { out: ['clank', '휙!', 34], in: 'blade', rack: ['rev', '부아앙!!', 58] },
  swarm: { out: ['tubeOff', '푸슈웅!', 40], in: 'clank', rack: ['podShut', '삐빅!!', 58] },
  revolver: { out: ['magOut', '차르르!', 34], in: 'magIn', rack: ['rack', '철컥!!', 54] },
};
function updateReload(dt) {
  const WP = weapon();
  if (G.autoRl > 0) { G.autoRl -= dt; if (G.autoRl <= 0) startReload(); }
  if (G.rl < 0) return;
  const p0 = G.rl;
  G.rl += dt / WP.reload;
  const p = G.rl;
  const id = G.duel ? 'revolver' : G.rwid || G.weapon, B = BEATS[id];
  for (const [at, fn] of CUES[id] || []) if (p0 < at && p >= at) fn();
  if (p0 < RL.eject && p >= RL.eject) { Sfx[B.out[0]](); boom(W * 0.28, H * 0.74, B.out[1], B.out[2], { col: '#ffb21a' }); vib(25); G.shake = Math.max(G.shake, 7); }
  if (p0 < RL.seat && p >= RL.seat) {
    G.ammo = WP.mag; G.hand = 1;
    Sfx[B.in](); vib([20, 20, 45]);
    G.shake = Math.max(G.shake, 11); G.recoil = Math.min(2, G.recoil + 0.4);
    G.flash = Math.max(G.flash, 0.14); G.flashRGB = G.odActive ? [255, 60, 80] : WP.rgb.map(v => Math.round(lerp(v, 255, 0.25)));
    G.punch = Math.max(G.punch, 0.35); G.rlFlash = 1;
  }
  if (p0 < RL.rack && p >= RL.rack) {
    Sfx[B.rack[0]](); boom(W * 0.44, H * 0.35, B.rack[1], B.rack[2], { col: '#fff', hot: null, rot: 0.08 }); vib([30, 30, 15]);
    G.shake = Math.max(G.shake, 12); G.recoil = Math.min(2, G.recoil + 0.6);
    G.punch = Math.max(G.punch, 0.6); G.speed = Math.max(G.speed, 0.45); G.flash = Math.max(G.flash, 0.07); G.flashRGB = G.odActive ? [255, 60, 80] : WP.rgb;
  }
  if (p >= 1) G.rl = -1;
}
const reloadBusy = () => G.rl >= 0 && G.rl < RL.ready;

// soft: rapid small hits (arc lightning, splash) — lighter effects, less score / LIMIT gain
function hitEnemy(e, sx, sy, dmg, soft = false) {
  const T = e.T;
  const dd = Math.hypot(sx - e.sx, sy - e.sy) / Math.max(1, e.sr);
  if (T.item) { if (e.alive) openSupply(e); return; }
  const crit = e.shield <= 0 && dd < 0.38;
  let d = dmg * (crit ? 2 : 1);
  const wp = unproject(sx, sy, Math.max(2, e.sz - T.size * 0.7));
  const shut = T.boss && e.shield <= 0 && !e.open, gd = shut ? null : guardOf(e);
  if (shut || gd) {
    e.shieldFlash = 1; if (!(G.realT - (e.denyT ?? -9) < 0.5)) { e.denyT = G.realT; addText(wp.x, wp.y + 0.4, wp.z, shut ? (T.twin ? '눈 감았다! 반대쪽!' : '고리핵부터!') : '수호체부터!', '#ffd91a', 20, 0.8); Sfx.shield(); G.rings.push({ x: wp.x, y: wp.y, z: wp.z, r0: 0.1, r1: T.size * 1.2, t: 0, life: 0.4, rgb: '255,196,20', w: 3, hex: true, rot: rand(0, TAU) }); }
    if (shut) { G.hits++; sparks(wp, '255,200,90', soft ? 2 : 6, 8); return; }
    d *= 0.2;
  }
  G.hits++; if (!soft || Math.random() < 0.3) addCombo();
  G.score += Math.round(10 * (1 + G.combo * 0.1) * (soft ? 0.5 : 1));
  gainOd(soft ? 0.7 : 2.2);
  if (e.shield > 0) {
    e.shield -= d; e.shieldFlash = 1;
    if (!soft || Math.random() < 0.35) G.rings.push({ x: wp.x, y: wp.y, z: wp.z, r0: 0.1, r1: T.size * 1.3, t: 0, life: 0.45, rgb: '255,150,30', w: 2.5, hex: true, rot: rand(0, TAU) });
    sparks(wp, '255,170,60', soft ? 3 : 8, 9);
    if (!soft || Math.random() < 0.3) Sfx.shield();
    G.hitMarker = 0.12; G.hitCrit = false;
    if (e.shield <= 0) {
      e.shield = 0;
      burst(e.x, e.y, e.z, 30, { kind: 'hex', speed: [T.size * 2, T.size * 7], life: [0.5, 1.1], size: [T.size * 0.18, T.size * 0.35], rgb: '255,160,40', drag: 1.5 });
      G.rings.push({ x: e.x, y: e.y, z: e.z, r0: T.size, r1: T.size * 5, t: 0, life: 0.6, rgb: '255,160,40', w: 6, hex: true, rot: 0 });
      Sfx.shieldBreak(); boom(e.sx, e.sy, '쨍그랑!!', 58, { col: '#ffc21a', hot: '#fff', life: 0.7 });
      G.shake = Math.max(G.shake, 10); G.flash = 0.25; G.flashRGB = [255, 150, 40];
      addText(e.x, e.y + T.size * 1.6, e.z, '방벽 파괴!', '#ffb21a', 22, 1.1);
      if (T.boss) { alertText('코어 노출! 쏴라!', '#ff2050'); D.bossState.textContent = '코어 노출 — 지금 쏴라!'; }
      gainOd(8);
    }
  } else {
    e.hp -= d; e.hitFlash = 1; if (e.mate) e.mate.hp = e.hp;
    sparks(wp, soft ? '170,180,255' : crit ? '255,230,120' : '200,240,255', soft ? 4 : crit ? 18 : 10, crit ? 16 : 12);
    if (!soft || Math.random() < 0.4) addText(wp.x + rand(-0.4, 0.4), wp.y + 0.3, wp.z, (crit ? '치명타 ' : '') + Math.round(d * 37), crit ? '#ffcf3a' : soft ? '#b8c0ff' : '#ffffff', soft ? 12 : crit ? 22 : 15, 0.5);
    if (!soft) Sfx.hit(crit);
    G.hitMarker = 0.14; G.hitCrit = crit;
    if (crit) vib(8);
    if (e.hp <= 0) { kill(e); return; }
    if (T.blink && e.state !== 'spawn' && (!soft || Math.random() < 0.12)) blink(e);
  }
  if (e.state === 'charge') {
    e.interrupt += d;
    if (e.interrupt >= T.interrupt) {
      e.state = 'hover'; e.cd = rand(T.cd[0], T.cd[1]); e.interrupt = 0;
      addText(e.x, e.y + T.size * 1.2, e.z, '공격 저지!', '#3ce8ff', 24, 1);
      Sfx.interrupt(); G.score += 200; gainOd(6);
    }
  }
}

// a phantom slips away to another spot
function blink(e) {
  G.portals.push({ x: e.x, y: e.y, z: e.z, t: 0, life: 0.4, size: e.T.size * 1.2 });
  e.a += rand(0.35, 0.75) * (Math.random() < 0.5 ? -1 : 1); e.baseP = clamp(e.baseP + rand(-0.2, 0.2), -0.1, 0.35); e.blinkT = rand(2.6, 4.2);
  posOf(e); G.portals.push({ x: e.x, y: e.y, z: e.z, t: 0, life: 0.4, size: e.T.size * 1.2 });
  if (e.state === 'charge') { e.state = 'hover'; e.st = 0; e.cd = rand(0.8, 1.6); }
  if (e.on) boom(e.sx, e.sy - e.sr, '슉!', 34, { col: '#c9a0ff', life: 0.4 }); Sfx.whoosh(0.8);
}
function openSupply(e) {
  e.alive = false; const k = e.T.item, c = e.T.rgb.join(','); medals.add('crate'); if (k === 'bomb') note('boom', { x: e.sx, y: e.sy, w: 1, wait: 0.15 });
  burst(e.x, e.y, e.z, 26, { kind: 'hex', speed: [3, 12], life: [0.4, 0.9], size: [0.15, 0.3], rgb: c, drag: 1.6 });
  G.rings.push({ x: e.x, y: e.y, z: e.z, r0: 0.4, r1: 7, t: 0, life: 0.5, rgb: c, w: 6 }); G.flash = Math.max(G.flash, 0.3); G.flashRGB = e.T.rgb;
  Sfx.lockOn(); Sfx.ui(1800); vib([15, 25, 30]);
  if (G.nadeN < NADE_MAX) { G.nadeN++; addText(e.x, e.y + 1.6, e.z, '수류탄 +1', '#ffd91a', 24, 1.3); }
  if (k === 'heal') { G.hp = Math.min(100, G.hp + 30); alertText('체력 +30!', '#7dff2e'); }
  else if (k === 'limit') { if (G.odActive) { G.odT = Math.min(G.odMax, G.odT + 3); } else gainOd(60); alertText('한계 돌파 게이지 충전!', '#ff2050'); }
  else {
    alertText('전멸 폭탄!!', '#3ce8ff'); Sfx.bigExplode(); G.shake = 30; G.flash = 0.9; G.hitstop = 0.12; G.bolts.length = 0; boom(W * 0.5, H * 0.32, '콰아아앙!!', 86, { col: '#3ce8ff', hot: '#fff', life: 1.1, jit: 4 });
    for (const o of [...G.enemies]) if (o.alive && !o.T.item && o.state !== 'spawn') { if (o.T.boss) { if (bossOpen(o)) hitEnemy(o, o.sx + o.sr, o.sy, 12); } else { o.hp -= 9; o.shield = 0; if (o.hp <= 0) kill(o); else o.hitFlash = 1; } }
  }
}
function kill(e) {
  if (!e.alive) return;
  e.alive = false;
  const big = !!e.T.boss;
  const gain = Math.round(e.T.score * (1 + G.combo * 0.05));
  G.score += gain; G.kills++;
  medals.add('kill300'); note(big ? 'boss' : e.T.size > 1.7 ? 'boom' : 'hit', { x: e.sx, y: e.sy, wait: 0.1 });
  gainOd(big ? 0 : e.type === 'mite' ? 4 : 12);
  explosion(e, big); boom(e.sx, e.sy - e.sr * 0.6, big ? '콰아아앙!!!' : '콰앙!', big ? 90 : 52, { col: '#ff3a1a', hot: '#ffd91a', life: big ? 1.6 : 0.7, jit: 3 });
  addText(e.x, e.y + e.T.size, e.z, big ? '목표 격파!!' : '격파!', big ? '#ff2050' : '#ff7a00', big ? 34 : 22, 1.4);
  addText(e.x, e.y + e.T.size - 1.6, e.z, '+' + gain, '#ffffff', big ? 26 : 18, 1.4);
  if (e.type === 'splitter') { boom(e.sx, e.sy + e.sr, '쩌억!', 46, { col: '#7dff2e' }); for (let i = 0; i < 3; i++) spawn('mite', { a: e.a + (i - 1) * 0.16, p: clamp(e.p + rand(-0.08, 0.14), -0.1, 0.4), d: e.d }); }
  if (e.T.aura) { alertText('수호체 격파! 보호막 해제!', '#ffd91a'); G.hitstop = 0.06; }
  if (e.host && e.host.alive && !nodesOf(e.host).length) {
    e.host.open = true; e.host.openT = 10; alertText('코어 노출! 쏴라!', '#ff2050'); D.bossState.textContent = '코어 노출 — 지금 쏴라!'; Sfx.shieldBreak(); G.flash = 0.4; G.flashRGB = [190, 140, 255]; G.shake = 18;
  }
  if (big) {
    Sfx.bigExplode(); G.slowmo = 2.2; G.hitstop = 0.15; vib([80, 40, 160]);
    for (const o of G.enemies) if (o !== e && o.alive) { o.alive = false; explosion(o); }
    G.bolts.length = 0;
    D.bossBar.classList.add('hidden');
    if (CHAPTERS[G.ch].endless) { G.boss = null; G.waveQueue.length = 0; G.slowmo = 1.2; }
    else { G.endAt = 3.6; G.endWin = true; G.ended = true; }
  } else {
    Sfx.explode(e.T.size > 2 ? 1 : 0.5); G.hitstop = 0.045; vib(25);
  }
}

function hurt(dmg, srcX, srcY) {
  if (G.ended) return;
  if (dmg > 6) note('hurt', { x: srcX, y: srcY });
  if (G.kind === 'pve') dmg = Math.round(dmg * G.dif.dmg);
  G.hp = Math.max(0, G.hp - dmg);
  G.hurtFlash = 1; G.shake = Math.max(G.shake, 10 + dmg); G.combo = 0; G.comboT = 0;
  D.combo.classList.remove('on');
  boom((Math.random() < 0.5 ? 0.24 : 0.74) * W, H * 0.68, dmg > 12 ? '퍼어억!' : '퍽!', dmg > 12 ? 66 : 46, { col: '#ff1f45', hot: '#fff' });
  Sfx.hurt(dmg > 12); vib(dmg > 12 ? [60, 30, 90] : 50);
  body.classList.remove('glitch'); void body.offsetWidth; body.classList.add('glitch');
  if (dmg >= 10) addCrack(clamp(srcX ?? rand(W * 0.2, W * 0.8), W * 0.15, W * 0.85), clamp(srcY ?? rand(H * 0.2, H * 0.7), H * 0.15, H * 0.75));
  if (G.hp <= 0) {
    G.ended = true;
    alertText('쓰러졌다…', '#ff2050');
    G.slowmo = 1.5;
    G.endAt = 1.8; G.endWin = false;
  }
}
function addCrack(x, y) {
  x = x < W / 2 ? Math.min(x, W * 0.16) : Math.max(x, W * 0.84);      // towards the edges: the opponent stays visible
  if (G.cracks.length > 1) G.cracks.shift();
  const segs = [];
  const n = 7 + (Math.random() * 4 | 0);
  for (let i = 0; i < n; i++) {
    let a = rand(0, TAU), px = x, py = y, len = rand(60, 220);
    const pts = [[px, py]];
    while (len > 0) {
      const st = rand(12, 34);
      a += rand(-0.5, 0.5); px += Math.cos(a) * st; py += Math.sin(a) * st; len -= st;
      pts.push([px, py]);
    }
    segs.push(pts);
  }
  G.cracks.push({ segs, t: 0, life: 3.5, x, y });
  if (G.cracks.length > 4) G.cracks.shift();
}

// ================================================================ enemy AI
function updateEnemy(e, dt) {
  const T = e.T;
  e.t += dt; e.st += dt;
  e.hitFlash = Math.max(0, e.hitFlash - dt * 6);
  e.shieldFlash = Math.max(0, e.shieldFlash - dt * 4);
  e.rx += e.spinX * dt * (e.state === 'charge' ? 3 : 1);
  e.ry += e.spinY * dt * (e.state === 'charge' ? 4 : 1) * (e.phase2 ? 2 : 1);
  if (e.stun > 0) { e.stun -= dt; e.st = 0; if (e.state !== 'hover') { e.state = 'hover'; e.cd = 1; } posOf(e); return; }      // caught in a singularity
  if (T.item) { e.a += e.drift * dt; e.d = damp(e.d, e.targetD, T.approach, dt); e.p = e.baseP + Math.sin(e.t * 1.6) * 0.05; posOf(e); if (e.state === 'spawn' && e.st > 0.5) e.state = 'hover'; if (e.t > 12) { e.alive = false; if (e.on) boom(e.sx, e.sy, '놓쳤다…', 30, { col: '#fff', life: 0.6 }); } return; }
  if (e.host) {
    // node riding the ring of its boss
    const b = e.host, q = e.slot + b.t * (b.phase2 ? 0.75 : 0.45); e.d = b.d - 3; e.a = b.a + Math.cos(q) * 0.33; e.baseP = b.p + Math.sin(q) * 0.24;
  } else if (e.state !== 'rush') e.d = damp(e.d, e.targetD, T.approach, dt);
  if (T.twin) { const q = e.t * 0.55; e.a = e.anchor + Math.cos(q) * 0.3 * e.side; e.baseP = 0.17 + Math.sin(q * 1.3) * 0.12 * e.side; }
  else if (!e.host) e.a += Math.sin(e.t * 0.9 + e.phase) * e.strafe * dt * (e.state === 'charge' ? 0.2 : 1);
  e.p = e.baseP + Math.sin(e.t * 0.7 + e.phase) * 0.06;
  posOf(e);

  if (e.state === 'spawn') { if (e.st > 0.9) { e.state = 'hover'; e.st = 0; } return; }
  if (T.blink) { e.blinkT -= dt; if (e.blinkT <= 0) blink(e); }
  if (e.state === 'rush') {
    // homing dive, faster and faster
    e.d -= (4 + e.st * 4.5) * dt; e.baseP = damp(e.baseP, 0.02, 1.5, dt);
    if (e.st % 0.4 < dt) Sfx.lockTick(Math.min(5, e.st / 0.4 | 0));
    if (e.d < 2.4) { e.alive = false; explosion(e); Sfx.explode(1); project(e.x, e.y, e.z); hurt(T.dmg, PJ.x, PJ.y); G.flash = 0.6; G.flashRGB = [255, 120, 20]; }
    return;
  }
  if (e.state === 'hover' && T.attack !== 'none') {
    e.cd -= dt;
    if (e.cd <= 0 && e.d < e.targetD + 6 && T.attack === 'rush') { e.state = 'rush'; e.st = 0; if (e.on) boom(e.sx, e.sy - e.sr, '돌진!!', 40, { col: '#ff7a00', hot: '#ffd91a', life: 0.6 }); Sfx.charge(0.8); }
    else if (e.cd <= 0 && e.d < e.targetD + 6) {
      e.state = 'charge'; e.st = 0; e.interrupt = 0;
      if (T.attack !== 'bolt' || Math.random() < 0.3) Sfx.charge(T.charge);
      if (T.boss) { e.volley = T.twin && !e.open ? 1 : Math.random() < (e.phase2 ? 0.55 : 0.4) ? 1 : 0; }
    }
  } else if (e.state === 'charge') {
    const ct = T.boss ? (e.volley ? 1.4 : T.charge * (e.phase2 ? 0.8 : 1)) : T.charge;
    if (e.st >= ct) {
      e.state = 'hover'; e.st = 0; e.cd = rand(T.cd[0], T.cd[1]) * (e.phase2 ? 0.75 : 1);
      if (T.attack === 'bolt') { shootBolt(e, 1); if (T.twice) setTimeout(() => e.alive && G.mode === 'play' && shootBolt(e, 1, 1), 220); }
      else if (T.attack === 'beam') enemyBeam(e, T.dmg);
      else if (e.volley) { for (let i = 0; i < (T.twin ? 3 : 5) + (e.phase2 ? 2 : 0); i++) setTimeout(() => e.alive && G.mode === 'play' && shootBolt(e, 0.85, i), i * 140); }
      else enemyBeam(e, T.dmg);
    }
  }
  if (T.twin && G.boss === e) {
    // the eyes swap sides
    e.swapT = (e.swapT ?? 5) - dt;
    if (e.swapT <= 0) { e.swapT = e.phase2 ? 3 : 4.4; e.open = !e.open; e.mate.open = !e.open; const o = e.open ? e : e.mate; if (o.on) boom(o.sx, o.sy - o.sr * 1.4, '번쩍!', 46, { col: '#ff1f45', hot: '#fff', life: 0.6 }); Sfx.interrupt(); }
  }
  if (T.nodes && e.open) {
    e.openT -= dt; if (e.openT <= 0) { growNodes(e); alertText('고리핵 재생!', '#c9a0ff'); D.bossState.textContent = '고리핵 작동 중'; Sfx.alarm(2); }
  }
  if (T.boss) {
    if (!e.phase2 && e.shield <= 0 && e.hp < e.maxHp * 0.5) {
      e.phase2 = true; if (e.mate) e.mate.phase2 = true; alertText('폭주한다!!', '#ff2050'); Sfx.alarm(3); G.shake = 20;
      D.bossState.textContent = '폭주 상태';
    }
    if (e.mate && G.boss !== e) return;
    e.summonT = (e.summonT ?? 6) - dt;
    if (e.summonT <= 0) {
      e.summonT = e.phase2 ? 8 : 10;
      const add = T.twin ? 'bomber' : T.nodes ? (e.phase2 ? 'bomber' : 'phantom') : 'drone', most = add === 'drone' ? 3 : 2, n = G.enemies.filter(o => o.alive && o.type === add).length;
      for (let i = n; i < most + (e.phase2 ? 1 : 0); i++) spawn(add, { a: e.a + rand(-0.6, 0.6), d: e.d });
    }
  }
}
function shootBolt(e, speedMul = 1, idx = 0) {
  if (!e.alive) return;
  const ox = e.x + rand(-0.5, 0.5) * e.T.size, oy = e.y + rand(-0.3, 0.5) * e.T.size, oz = e.z;
  const l = Math.hypot(ox, oy, oz);
  const sp = rand(9, 12) * speedMul;
  // aim a little off-axis so bolts curve in from different directions
  const off = (idx % 2 ? 1 : -1) * idx * 0.04;
  G.bolts.push({ x: ox, y: oy, z: oz, vx: -ox / l * sp + off * sp, vy: -oy / l * sp, vz: -oz / l * sp, t: 0, alive: true, size: 0.55, sx: 0, sy: 0, sz: 0, sr: 0, on: false, dmg: e.T.boss ? 8 : e.T.dmg, trail: [] });
  Sfx.enemyShot(); if (e.on) boom(e.sx, e.sy + e.sr * 1.6, '피융!', 24, { col: '#ff5a1a', life: 0.35 });
}
function enemyBeam(e, dmg) {
  G.ebeams.push({ e, t: 0, life: 0.45 });
  Sfx.beam();
  project(e.x, e.y, e.z);
  boom(W * 0.5, H * 0.34, '즈아앙!!', 74, { col: '#ff1f45', hot: '#fff', life: 0.7, jit: 4 });
  hurt(dmg, PJ.x, PJ.y);
  G.flash = 0.5; G.flashRGB = [255, 40, 60];
}

// ================================================================ update
function update(dt) {
  // hit-stop & slow motion
  if (G.hitstop > 0) { G.hitstop -= dt; dt *= 0.08; }
  if (G.slowmo > 0) { G.slowmo -= dt; G.timeScale = damp(G.timeScale, 0.25, 10, dt); } else G.timeScale = damp(G.timeScale, 1, 6, dt);
  const wdt = dt * G.timeScale;
  const edt = wdt * (G.odActive ? 0.55 : 1);
  if (!G.ended) G.t += dt;
  if (G.endAt > 0) { G.endAt -= dt; if (G.endAt <= 0) { endGame(G.endWin); return; } }

  // ---- look
  const person = G.kind !== 'pve';
  G.aimBlend = damp(G.aimBlend, G.aim && G.rl < 0 ? 1 : 0, 14, dt);
  view.zoom = lerp(1, person ? weapon().zoom : weapon().pveZoom, G.aimBlend);
  let dyaw, dpit;
  if (person && !G.hunt) {
    // the real camera does the looking — gyro only drives weapon sway
    dyaw = input.gyroYaw; dpit = input.gyroPitch;
    view.yaw = 0; view.pitch = 0;
  } else {
    const sens = lerp(1, 0.45, G.aimBlend);
    const jx = input.joyX, jy = input.joyY;
    const curve = v => Math.sign(v) * Math.pow(Math.abs(v), 1.6);
    const manY = curve(jx) * 2.1 * sens * dt + input.dragDX * sens;
    const manP = -curve(jy) * 1.4 * sens * dt + input.dragDY * sens;
    if (oriLive()) {
      // AR: the virtual camera points exactly where the phone points (absolute orientation, no drift);
      // stick / drag only add an offset on top
      if (ori.yaw0 === null) ori.yaw0 = wrapA(ori.yaw - view.yaw);
      ori.yaw0 = wrapA(ori.yaw0 - manY);
      ori.pOff = clamp(ori.pOff + manP, -0.8, 0.8);
      const ty = wrapA(ori.yaw - ori.yaw0), tp = clamp(ori.pitch + ori.pOff, -1.4, 1.4);
      dyaw = wrapA(ty - view.yaw); dpit = tp - view.pitch;
      view.yaw = ty; view.pitch = tp;
    } else {
      ori.yaw0 = null;
      dyaw = manY + input.gyroYaw; dpit = manP + input.gyroPitch;
      view.yaw = wrapA(view.yaw + dyaw);
      view.pitch = clamp(view.pitch + dpit, -1.2, 1.25);
    }
  }
  input.dragDX = input.dragDY = input.gyroYaw = input.gyroPitch = 0;
  G.sway.x = damp(G.sway.x, clamp(-dyaw / Math.max(dt, 1e-3) * 0.12, -1, 1), 8, dt);
  G.sway.y = damp(G.sway.y, clamp(-dpit / Math.max(dt, 1e-3) * 0.12, -1, 1), 8, dt);
  updateView();

  // ---- weapon
  G.fireCd -= dt;
  updateReload(dt);
  G.rlFlash = Math.max(0, G.rlFlash - dt * 1.4);
  updateLock(dt);
  updateTrigger(dt);
  updateMissiles(dt); updateOrbs(dt); updateDiscs(dt);
  G.recoil = damp(G.recoil, 0, 16, dt); G.bloom = damp(G.bloom, 0, 1.8, dt);
  updateNades(dt);
  G.gunFlash = Math.max(0, G.gunFlash - dt * (['pulse', 'arc', 'slug'].includes(weapon().fx) ? 20 : 9));
  G.punch = damp(G.punch, 0, 11, dt); G.speed = Math.max(0, G.speed - dt * 4.5);
  if (G.mz) { G.mz.t += dt; if (G.mz.t >= G.mz.life) G.mz = null; }
  if (G.ifx.length) { for (const f of G.ifx) f.t += dt; G.ifx = G.ifx.filter(f => f.t < f.life); }

  if (G.odActive) {
    G.odT -= dt; G.od = Math.max(0, G.odT / G.odMax * 100);
    if (G.odT <= 0) { G.odActive = false; body.classList.remove('od'); D.od.classList.remove('active'); }
  }

  // ---- combo
  if (G.comboT > 0) { G.comboT -= dt; if (G.comboT <= 0) { G.combo = 0; D.combo.classList.remove('on'); } }

  if (person) personUpdate(dt);
  // ---- waves
  else if (G.waveActive && !G.ended) {
    G.waveT += wdt; if (CHAPTERS[G.ch].daily && G.day.tw.id === 'ammo' && G.ammo < weapon().mag) { G.ammo = weapon().mag; G.autoRl = 0; }
    const alive = G.enemies.filter(e => e.alive && !e.T.item).length;
    if (G.boss && G.boss.alive && (G.supplyT += dt) > 15) { G.supplyT = 0; spawn(G.hp < 70 ? 'heal' : 'limit'); }      // long boss fights keep getting help
    while (G.waveQueue.length && G.waveQueue[0].t <= G.waveT && (alive < 9 || TYPES[G.waveQueue[0].type].item)) spawn(G.waveQueue.shift().type);
    if (!G.waveQueue.some(q => !TYPES[q.type].item) && !G.enemies.some(e => e.alive && !e.T.item) && G.waveT > 1) {
      G.waveActive = false; G.waveQueue.length = 0;
      const C = CHAPTERS[G.ch]; if (C.endless) { const b = pveBest(); if (G.wave + 1 > b.e) { b.e = G.wave + 1; if (b.e >= 10) medals.add('wave10'); localStorage.setItem('yg-pve', JSON.stringify(b)); } }
      if (C.endless || G.wave < C.waves.length - 1) {
        G.betweenT = 1.6;
        alertText('전원 격파!!', '#8cff3a');
        G.hp = Math.min(100, G.hp + 15);
        Sfx.ui(1200); setTimeout(() => Sfx.ui(1600), 120);
      }
    }
  } else if (!G.ended && G.betweenT > 0) {
    G.betweenT -= dt;
    if (G.betweenT <= 0) startWave(G.wave + 1);
  }

  // ---- enemies
  if (!person) for (const e of G.enemies) if (e.alive) updateEnemy(e, edt);
  G.enemies = G.enemies.filter(e => e.alive);

  // ---- bolts
  for (const b of G.bolts) {
    b.t += edt;
    b.trail.push(b.x, b.y, b.z); if (b.trail.length > 24) b.trail.splice(0, 3);
    b.x += b.vx * edt; b.y += b.vy * edt; b.z += b.vz * edt;
    const l = Math.hypot(b.x, b.y, b.z);
    if (l < 1.4) {
      b.alive = false;
      project(b.x, b.y, b.z);
      hurt(b.dmg, PJ.x, PJ.y);
      G.flash = 0.3; G.flashRGB = [255, 60, 40];
    }
  }
  G.bolts = G.bolts.filter(b => b.alive);

  // ---- particles
  for (const p of G.parts) {
    p.life += wdt;
    const k = Math.exp(-p.drag * wdt);
    p.vx *= k; p.vy *= k; p.vz *= k; p.vy += p.grav * wdt;
    p.x += p.vx * wdt; p.y += p.vy * wdt; p.z += p.vz * wdt; p.rot += p.vr * wdt;
  }
  G.parts = G.parts.filter(p => p.life < p.max);
  for (const arr of ['rings', 'pillars', 'texts', 'tracers', 'trails', 'ebeams', 'cracks', 'portals', 'steam', 'sfx']) {
    if (!G[arr]) continue;
    for (const o of G[arr]) o.t += arr === 'tracers' || arr === 'trails' || arr === 'cracks' || arr === 'steam' || arr === 'sfx' ? dt : wdt;
    G[arr] = G[arr].filter(o => o.t < o.life);
  }
  for (const [id, f] of G.pfx) { f.heat = Math.max(0, f.heat - dt * 1.5); if (!f.heat) G.pfx.delete(id); }
  if (G.cut) G.cut.t += dt;

  G.shake = damp(G.shake, 0, 9, dt);
  G.flash = Math.max(0, G.flash - dt * 3);
  G.hurtFlash = Math.max(0, G.hurtFlash - dt * 2);
  G.hitMarker = Math.max(0, G.hitMarker - dt);

  // low-sync heartbeat
  const danger = G.hp <= G.maxHp * 0.3 && !G.ended && G.kind !== 'solo' && !(R && R.id === 'glass');
  body.classList.toggle('danger', danger);
  if (danger) { G.beat -= dt; if (G.beat <= 0) { G.beat = 0.85; Sfx.heartbeat(); } }

  updateHud();
}


// ================================================================ HUD
const hudCache = {};
function setTxt(el, key, v) { if (hudCache[key] !== v) { hudCache[key] = v; el.textContent = v; } }
function updateHud() {
  const t = G.kind === 'pve' ? G.t : Math.max(0, G.left), m = Math.floor(t / 60), s = Math.floor(t % 60), cs = Math.floor((t % 1) * 100);
  setTxt(D.timer, 'tm', `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
  setTxt(D.timerMs, 'tms', '.' + String(cs).padStart(2, '0'));
  setTxt(D.score, 'sc', String(G.score).padStart(7, '0'));
  const hp = Math.max(0, Math.ceil(G.hp));
  if (hudCache.hp !== hp) {
    hudCache.hp = hp; const pc = hp / G.maxHp * 100;
    D.syncFill.style.width = pc + '%'; D.syncVal.textContent = G.maxHp === 100 ? hp : hp; D.syncBar.classList.toggle('low', pc <= 30);
  }
  // ammo counter + reload button ring
  const WP = weapon(), am = G.odActive ? -1 : G.ammo;
  if (hudCache.am !== am || hudCache.amx !== WP.mag) {
    hudCache.am = am; hudCache.amx = WP.mag;
    D.ammoN.textContent = am < 0 ? '∞' : String(am).padStart(2, '0');
    D.ammoMax.textContent = '/' + WP.mag;
    const nt = Math.min(WP.mag, 25), lit = am < 0 ? nt : Math.ceil(am / WP.mag * nt);
    if (D.ammoTicks.childElementCount !== nt) D.ammoTicks.innerHTML = '<i></i>'.repeat(nt);
    const kids = D.ammoTicks.children;
    for (let i = 0; i < kids.length; i++) kids[i].classList.toggle('off', i >= lit);
  }
  const st = G.rl >= 0 ? (G.rl < RL.seat ? 'rl' : 'ok') : G.odActive ? 'inf' : G.ammo === 0 ? 'empty' : G.ammo <= Math.ceil(WP.mag * 0.25) ? 'low' : '';
  if (hudCache.ast !== st) {
    hudCache.ast = st;
    D.ammo.className = 'ammo ' + st;
    D.ammoLbl.textContent = { rl: '장전 중', ok: '장전!', inf: '무한!!', empty: '비었다!', low: '부족!', '': '총알' }[st];
    D.reload.classList.toggle('need', st === 'low' || st === 'empty');
  }
  D.reload.classList.toggle('busy', G.rl >= 0);
  D.rlRing.style.strokeDashoffset = 276.5 * (G.rl >= 0 ? 1 - Math.min(1, G.rl / RL.ready) : 1);
  const od = Math.round(G.od);
  if (hudCache.od !== od) { hudCache.od = od; D.odRing.style.strokeDashoffset = 276.5 * (1 - od / 100); }
  D.od.classList.toggle('ready', G.od >= 100 && !G.odActive);
  if (G.kind !== 'pve') {
    if (hudCache.vhp !== hp) {
      hudCache.vhp = hp; const pc = hp / G.maxHp * 100;
      D.vbMeHp.style.width = pc + '%'; if (G.kind === 'versus') D.vbMeVal.textContent = hp;
      D.vbMeHp.parentNode.parentNode.classList.toggle('low', pc <= 30);
    }
    if (G.kind === 'solo') setTxt(D.vbMeVal, 'vdmg', 'DMG ' + G.dmgTotal.toLocaleString());
    const sec = Math.ceil(Math.max(0, G.left));
    setTxt(D.vbTime, 'vt', (R && R.bomb) || (G.pass && G.kind === 'solo') ? '?!' : G.kind === 'solo' ? `${Math.floor(G.left / 60)}:${String(Math.floor(G.left % 60)).padStart(2, '0')}` : !G.duel ? String(sec) : DU.ph === 'draw' ? ((performance.now() - DU.goT) / 1000).toFixed(1) : 'VS');
    D.vbTime.classList.toggle('hurry', G.rstate === 'fight' && !G.duel && G.kind !== 'solo' && sec <= 10);
    const fhp = Math.max(0, Math.ceil(G.foe.hp));
    if (hudCache.fhp !== fhp || hudCache.fmax !== G.foe.max) {
      hudCache.fhp = fhp; hudCache.fmax = G.foe.max; const fh = fhp / G.foe.max * 100;
      D.vbFoeHp.style.width = fh + '%'; D.vbFoeVal.textContent = fhp;
      D.vbFoeHp.parentNode.parentNode.classList.toggle('low', fh <= 30);
    }
    D.vbFoeBar.classList.toggle('on', !!G.foe.barrier);
    if (G.kind === 'versus' && !G.duel) {
      const frl = performance.now() < (G.foe.rlUntil || 0);
      if (hudCache.frl !== frl) {
        hudCache.frl = frl;
        D.vbFoeTag.textContent = frl ? '장전 중 — 지금이야!' : wpnOf(R && (R.every ? G.rwid : R.wid) || G.foe.weapon).name + ' · 상대';
        D.vbFoeTag.classList.toggle('rl', frl);
      }
    }
    setTxt(D.vbFoeName, 'fn', G.foe.name);
    if (G.kind === 'versus') {
      const bc = G.bar.cd > 0 ? G.bar.cd / (R && R.barCd || PV.barrierCd) : 0;
      D.barRing.style.strokeDashoffset = 276.5 * bc;
      D.barrier.classList.toggle('cool', G.bar.cd > 0 && !G.bar.active);
      D.barrier.classList.toggle('active', G.bar.active);
    }
  } else if (G.boss) {
    const b = G.boss;
    D.bossHp.style.width = Math.max(0, b.hp / b.maxHp * 100) + '%';
    D.bossShield.style.width = (b.maxShield ? Math.max(0, b.shield / b.maxShield * 100) : 0) + '%';
  }
  nadeHud();
}

// ================================================================ rendering

let toonNew = false;
function render(dt) {
  toonNew = false;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (G.mode === 'title' || G.mode === 'boot' || G.mode === 'party' || G.mode === 'roul') { if (G.sim) drawSimBg(); return; }
  updateView();

  // camera video follows zoom + shake
  const sh = G.shake;
  const shx = (Math.random() - 0.5) * sh, shy = (Math.random() - 0.5) * sh;
  const camZ = view.zoom * (1 + G.recoil * 0.006 + G.punch * 0.045);
  if (!G.sim) {
    cam.style.transform = `translate(${shx * 0.6}px,${shy * 0.6}px) scale(${camZ})`;
    if (toon.on) { toon.cv.style.transform = cam.style.transform; toonNew = toon.render(cam, W, H, dt, toonMood(), Q.L); }
  }
  const clean = G.mode === 'play' && issue.due(G.realT);
  if (G.sim) drawSimBg(shx, shy);
  if (G.hunt) { drawHunt(shx * 0.6, shy * 0.6, camZ / view.zoom); snapCut(camZ); }
  else if (G.kind !== 'pve') { updatePersons(dt, shx * 0.6, shy * 0.6, camZ); snapCut(camZ); if (!clean) drawPersons(); if (R && R.dark && G.rstate !== 'over') drawDark(ctx, W, H, G.rstate === 'fight' ? 0.97 : 0.8, clamp(G.gunFlash, 0, 1)); }

  ctx.save();
  ctx.translate(shx, shy);
  drawPortals();
  drawEnemies();
  drawBolts();
  drawParticles();
  drawRings();
  drawPillars();
  drawEnemyBeams();
  drawTrails(); drawTracers();
  drawMissiles(); drawOrbs(); drawDiscs(); nades.draw(G.realT);
  drawImpacts();
  if (clean) { ctx.restore(); issue.frame(G.realT); ctx.save(); ctx.translate(shx, shy); }        // a page of the comic: the picture and the effects, without markers and numbers
  drawTexts();
  ctx.restore();

  if (G.kind === 'pve' && CHAPTERS[G.ch].daily && G.day && G.day.tw.id === 'dark' && G.mode === 'play' && !G.ended) drawDark(ctx, W, H, 0.9, clamp(0.45 + G.gunFlash * 0.6, 0, 1));
  if (G.hunt) drawHuntArrow();
  drawIndicators();
  drawCrosshair();

  // weapon
  ctx.save();
  ctx.translate(shx * 0.5, shy * 0.5);
  gun.draw(ctx, W, H, {
    aim: G.aimBlend, recoil: G.recoil, swayX: G.sway.x, swayY: G.sway.y,
    od: G.odActive, flash: G.gunFlash, flashRGB: G.odActive ? [255, 60, 60] : weapon().gap ? TWIN[G.hand].split(',').map(Number) : weapon().rgb, t: G.realT, side: G.hand,
    holster: G.duel ? G.holster : 0, twirl: G.duel ? G.twirl : 0, charge: G.charge, spin: G.spin, arc: G.arc.on ? (G.arc.tgt ? 1 : 0.5) : 0, since: G.t - G.lastShot, shot: G.shotN, shotK: G.shotK,
    ready: clamp(1 - G.fireCd / (G.odActive ? weapon().cdOd : weapon().cd), 0, 1),
    ammo: G.ammo, mag: weapon().mag, rl: G.rl, env: G.sim ? bg : cam, dt: Math.min(0.05, dt), q: Q.L, busy: toonNew,
  });
  drawMuzzle();
  drawArc();
  drawSteam();
  ctx.restore();
  if (weapon().scope && G.aimBlend > 0.02) drawScope();

  drawSpeedLines();
  drawOwnBarrier(); drawRuleOver(); if (nadeOk() && G.rstate === 'fight') incoming.draw(G.realT);
  drawScreenFx();
  drawSfx();
  drawCut();
}


// ---------------- comic drawing helpers (shapes themselves live in comic.js)
const UU = () => Math.min(W, H) / 400;
const flatC = K.tone;
// three nested flat colours make every beam, dart and flame
function beam(x0, y0, x1, y1, w0, w1, rgb, o = 2.4) {
  if (Math.max(w0, w1) < 0.8) return;
  ctx.lineCap = 'round';
  K.taper(ctx, x0, y0, x1, y1, w0, w1, flatC(rgb), o);
  ctx.beginPath(); K.taperPath(ctx, x0, y0, x1, y1, w0 * 0.62, w1 * 0.62); ctx.fillStyle = flatC(rgb, 0.6); ctx.fill();
  ctx.beginPath(); K.taperPath(ctx, x0, y0, x1, y1, w0 * 0.3, w1 * 0.3); ctx.fillStyle = '#fff'; ctx.fill();
}
const ink = (col, w, o = 1.8) => K.inkStroke(ctx, col, w, o);
function hexPath(x, y, r, rot = 0) {
  for (let i = 0; i <= 6; i++) {
    const a = rot + i * Math.PI / 3;
    i ? ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r) : ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
}
function hexagon(x, y, r, rot = 0) { ctx.beginPath(); hexPath(x, y, r, rot); ctx.closePath(); }
function easeOutBack(t) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
const easeOutQ = t => 1 - (1 - t) * (1 - t);
// tapered spike from the origin along angle a
function spikeAt(a, l, w) { const c = Math.cos(a), n = Math.sin(a); ctx.moveTo(-n * w, c * w); ctx.lineTo(c * l, n * l); ctx.lineTo(n * w, -c * w); ctx.lineTo(-c * w, -n * w); ctx.closePath(); }
// printed dots that get bigger towards the screen edge (hurt, LIMIT)
const edgeCache = {};
function edgeDots(col, a) {
  if (a <= 0.02) return;
  const key = W + 'x' + H; let c = edgeCache[col];
  if (!c || c.key !== key) {
    c = edgeCache[col] = document.createElement('canvas'); c.key = key; c.width = W; c.height = H;
    const x = c.getContext('2d'), st = 15, R = Math.hypot(W, H) / 2; x.fillStyle = col; x.beginPath();
    for (let j = 0; j * st / 2 < H + st; j++) for (let i = 0; i * st < W + st; i++) {
      const px = i * st + (j & 1) * st / 2, py = j * st / 2, dx = (px - W / 2) / (W / 2), dy = (py - H / 2) / (H / 2), d = Math.max(Math.abs(dx) ** 3, Math.abs(dy) ** 3, Math.hypot(px - W / 2, py - H / 2) / R * 0.9);
      const r = st * 0.62 * clamp((d - 0.42) / 0.58, 0, 1); if (r > 0.5) { x.moveTo(px + r, py); x.arc(px, py, r, 0, TAU); }
    }
    x.fill();
  }
  ctx.globalAlpha = Math.min(1, a); ctx.drawImage(c, 0, 0, W, H); ctx.globalAlpha = 1;
}

// ---------------- sound effects written into the picture
// x, y in screen px, size in 1/400 of the short side
function boom(x, y, txt, size, o = {}) {
  const u = UU(); if (G.sfx.length > 9) G.sfx.shift();
  size = Math.min(size, W * 0.84 / (txt.length * 0.86 * u));                    // always fits the page
  const half = Math.min(W * 0.48, txt.length * size * u * 0.46);
  G.sfx.push({ x: clamp(x, half, W - half), y: clamp(y, 70, H - 40), txt, size: size * u, t: 0, life: o.life || 0.55, rot: o.rot ?? rand(-0.22, 0.12), col: o.col || '#ffd91a', hot: o.hot === undefined ? '#fff' : o.hot, vx: (o.vx || 0) * u, vy: (o.vy ?? -26) * u, jit: o.jit ?? 1.6 });
}
function drawSfx() {
  for (const s of G.sfx) {
    const k = s.t / s.life, p = K.popK(k), n = K.twos(G.realT) + s.size;
    K.letter(ctx, s.txt, s.x + s.vx * s.t + (K.hash(n) - 0.5) * s.jit * 3, s.y + s.vy * s.t + (K.hash(n + 9) - 0.5) * s.jit * 3, s.size * p, { col: s.col, hot: s.hot, rot: s.rot + (K.hash(n + 4) - 0.5) * 0.03 * s.jit });
  }
}

// Somebody was hit: smoke gathers around the spot, more with every hit that follows quickly, always beside it, so the
// person can still be seen.
function hitPersonFx(h, x, y, quiet) {
  const p = h.p, id = p ? p.id || 1 : 0, f = G.pfx.get(id) || { heat: 0 }, lv = Q.L.fx; G.pfx.set(id, f);
  f.heat = Math.min(6, f.heat + (quiet ? 0.3 : 1));
  const sw = p ? p.sw : Math.min(W, H) * 0.16, D = 5, m = D / view.f, have = G.parts.reduce((n, q) => n + (q.haze ? 1 : 0), 0), room = [10, 18, 30][lv] - have;
  const n = Math.min(room, quiet ? (Math.random() < 0.35 ? 1 : 0) : Math.round((2 + f.heat) * [0.5, 0.8, 1][lv]));
  // small clouds of three to five puffs each, left, right or above the spot and drifting away from it
  for (let i = 0, a = 0, r = 0; i < n; i++) {
    if (i % 4 === 0) { a = -PI / 2 + rand(0.5, 2) * (Math.random() < 0.5 ? -1 : 1); r = sw * rand(0.5, 0.72); }
    const c = Math.cos(a), s = Math.sin(a) * 0.8, big = i % 4 === 0, q = unproject(x + c * r + (big ? 0 : rand(-0.17, 0.17) * sw), y + s * r + (big ? 0 : rand(-0.13, 0.13) * sw), D), v = sw * m, d = rand(0.6, 0.75);
    G.parts.push({ ...q, vx: c * view.cy * v * d, vy: (-s * 0.5 + 0.5) * v * d, vz: -c * view.sy * v * d, life: -rand(0, 0.04), max: rand(0.45, 0.75) + f.heat * 0.05, kind: 'smoke', haze: true, size: v * (big ? 0.24 : rand(0.12, 0.18)) * (1 + f.heat * 0.07), rgb: '255,255,255', drag: 1.6, grav: 0, rot: 0, vr: 0 });
  }
}
// sparks that fly off in every direction and fall
function embers(x, y, fx, rgb) {
  const n = Math.round(({ pulse: 4, slug: 2, arc: 0, pellet: 2, lance: 14, rail: 18, magnum: 16, musket: 13, disc: 9, missile: 14 }[fx] ?? 4) * [0.35, 0.7, 1][Q.L.fx]); if (!n) return;
  const q = unproject(x, y, 5), big = n > 6; burst(q.x, q.y, q.z, n, { kind: 'spark', speed: [1.2, big ? 6.5 : 4], life: [0.35, big ? 1 : 0.65], size: [0.035, big ? 0.085 : 0.06], rgb, drag: 1.3, grav: -7, up: 1.4 });
}
// what is left in the air after the bullet: a thin glowing line that breaks up
function drawTrails() {
  if (!G.trails.length) return;
  const u = UU(), lay = new Map(); ctx.save(); ctx.lineCap = 'butt';
  for (const t of G.trails) {
    if (t.t < 0) continue;
    const k = t.t / t.life, a = 1 - k, dx = t.x1 - t.x0, dy = t.y1 - t.y0, big = t.fx === 'magnum' || t.fx === 'musket' || t.fx === 'lance' || t.fx === 'rail', n = Q.L.fx ? 9 : 5;
    if (!lay.has(t.rgb)) lay.set(t.rgb, []); const l = lay.get(t.rgb);
    for (let i = 0; i < n; i++) {                              // pieces shrink towards their own middle, the near ones last
      const gap = k * (0.35 + 0.65 * K.hash(t.s + i)), q0 = (i + gap * 0.5) / n, q1 = (i + 1 - gap * 0.5) / n, rise = 12 * k * k * u * (K.hash(t.s + i * 3) - 0.2), w = (big ? 11 : t.fx === 'pellet' ? 4.5 : 7.5) * u * a;
      if (q1 - q0 > 0.004) l.push([t.x0 + dx * q0, t.y0 + dy * q0 - rise, t.x0 + dx * q1, t.y0 + dy * q1 - rise, w * (1 - 0.55 * q0), w * (1 - 0.55 * q1)]);
    }
  }
  const all = l => { for (const s of l) K.taperPath(ctx, ...s); };
  ctx.beginPath(); for (const l of lay.values()) all(l); ctx.strokeStyle = K.INK; ctx.lineWidth = 2.2; ctx.stroke();
  for (const [c, l] of lay) { ctx.beginPath(); all(l); ctx.fillStyle = flatC(c, 0.35); ctx.fill(); }
  ctx.restore();
}
const duelQuiet = () => G.duel && DU.ph !== 'draw' && DU.ph !== 'over';
// people the camera sees: ink brackets, a target around the head and a name plate
function drawPersons() {
  if (!G.persons.length || duelQuiet()) return;
  const vs = G.kind === 'versus', tick = K.twos(G.realT), u = Math.max(0.9, UU());
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const p of G.persons) {
    const locked = G.personLock === p;
    ctx.globalAlpha = p.alpha ?? 1;
    const base = locked ? '255,42,74' : vs ? '255,150,20' : '40,216,255';
    const b = { x0: clamp(p.box.x0, 6, W - 6), y0: clamp(p.box.y0, 6, H - 6), x1: clamp(p.box.x1, 6, W - 6), y1: clamp(p.box.y1, 6, H - 6) };
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    if (bw < 8 || bh < 8) continue;
    const my0 = (b.y0 + b.y1) / 2;
    // enemy limit release: a crown of flames around them, open in the middle so the player stays visible
    if (vs && G.foe.od) {
      const rx = bw * 0.62, ry = bh * 0.56, n = 26;
      for (const [q, col] of [[1, flatC('255,31,69')], [0.55, '#ffb21a']]) {
        ctx.beginPath();
        for (let i = 0; i <= n * 2; i++) { const a = i / (n * 2) * TAU, r = i % 2 ? 1 : 1 + q * (0.16 + 0.22 * K.hash(tick * 3 + i)); ctx[i ? 'lineTo' : 'moveTo'](p.cx + Math.cos(a) * rx * r, my0 + Math.sin(a) * ry * r - (i % 2 ? 0 : 8 * q)); }
        ctx.closePath(); ctx.ellipse(p.cx, my0, rx * 0.985, ry * 0.985, 0, 0, TAU, true);
        if (q === 1) { ctx.strokeStyle = K.INK; ctx.lineWidth = 5; ctx.stroke(); }
        ctx.fillStyle = col; ctx.fill('evenodd');
      }
    }
    // head target
    const hl = locked && G.lockHead, hr = p.head.r * 1.2;
    ctx.beginPath(); ctx.arc(p.head.x, p.head.y, hr, 0, TAU); ink(hl ? '#ffd91a' : flatC(base), hl ? 4 : 2, 1.6);
    ctx.beginPath(); for (let i = 0; i < 4; i++) { const a = i * PI / 2 + (hl ? G.realT * 3 : 0.785); ctx.moveTo(p.head.x + Math.cos(a) * hr * 1.08, p.head.y + Math.sin(a) * hr * 1.08); ctx.lineTo(p.head.x + Math.cos(a) * hr * 1.4, p.head.y + Math.sin(a) * hr * 1.4); } ink(hl ? '#ffd91a' : flatC(base), hl ? 5 : 3, 1.8);
    // phase barrier around the enemy: a honeycomb shell of flat yellow
    if (vs && G.foe.barrier) {
      const rx = bw * 0.62, ry = bh * 0.58;
      ctx.save(); ctx.beginPath(); ctx.ellipse(p.cx, my0, rx, ry, 0, 0, TAU); ctx.save(); ctx.clip();
      ctx.fillStyle = 'rgba(255,196,20,.2)'; ctx.fillRect(p.cx - rx, b.y0 - ry, rx * 2, ry * 4);
      const hs = Math.max(12, Math.min(rx, ry) * 0.2); ctx.beginPath();
      for (let yy = -ry - hs; yy < ry + hs; yy += hs * 1.5) for (let xx = -rx - hs; xx < rx + hs; xx += hs * 1.732) hexPath(p.cx + xx + (Math.round(yy / (hs * 1.5)) & 1) * hs * 0.866, my0 + yy, hs * 0.94, PI / 6);
      ctx.strokeStyle = '#ffd91a'; ctx.lineWidth = tick % 2 ? 2.4 : 1.6; ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.beginPath(); ctx.ellipse(p.cx, my0, rx * 0.86, ry * 0.86, 0, PI * 1.05, PI * 1.4); ctx.stroke();
      ctx.restore(); ctx.beginPath(); ctx.ellipse(p.cx, my0, rx, ry, 0, 0, TAU); ink('#ffb21a', 5, 2.6); ctx.restore();
    }
    // corner brackets, slightly hand-drawn
    const L = Math.min(34, bw * 0.28, bh * 0.28), pulse = locked ? 1.03 + 0.03 * (tick % 2) : 1;
    const mx = (b.x0 + b.x1) / 2, my = my0, j = i => (K.hash(tick * 5 + i) - 0.5) * 2;
    const X0 = mx + (b.x0 - mx) * pulse, X1 = mx + (b.x1 - mx) * pulse, Y0 = my + (b.y0 - my) * pulse, Y1 = my + (b.y1 - my) * pulse;
    ctx.beginPath(); ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
    [[X0, Y0, 1, 1], [X1, Y0, -1, 1], [X1, Y1, -1, -1], [X0, Y1, 1, -1]].forEach(([x, y, sx, sy], i) => { ctx.moveTo(x + j(i), y + sy * L); ctx.lineTo(x + j(i), y + j(i + 4)); ctx.lineTo(x + sx * L, y + j(i + 4)); });
    ctx.strokeStyle = K.INK; ctx.lineWidth = locked ? 11 : 8; ctx.stroke(); ctx.strokeStyle = flatC(base); ctx.lineWidth = locked ? 6 : 3.6; ctx.stroke();
    // name plate + hp gauge
    const name = vs ? G.foe.name : '표적 ' + (p.idx + 1), lw = clamp(bw, 96, 180), LX = clamp(X0, 44, W - lw - 12);
    const topSafe = 180, ly = Y0 - 16 < topSafe ? Math.min(Y1 - 8, Math.max(Y0 + 30, topSafe)) : Y0 - 16;
    K.tag(ctx, name, LX, ly - 14, { size: Math.round(15 * u), col: K.INK, bg: flatC(base), edge: K.INK });
    if (!G.duel) {
      const hp = Math.max(0, G.foe.hp) / G.foe.max;
      K.gauge(ctx, LX, ly, lw, 9, hp, hp > 0.3 ? '#7dff2e' : '#ff2a4a');
      ctx.font = `400 ${Math.round(15 * u)}px ${K.F_EN}`; ctx.textAlign = 'right'; ctx.lineJoin = 'round'; ctx.strokeStyle = K.INK; ctx.lineWidth = 4; const v = String(Math.max(0, Math.ceil(G.foe.hp)));
      ctx.strokeText(v, LX + lw, ly - 5); ctx.fillStyle = '#fff'; ctx.fillText(v, LX + lw, ly - 5);
    }
    if (locked && Y1 + 20 < H) K.tag(ctx, G.lockHead ? '머리 조준! ×2' : '조준 완료!', mx, Y1 + 14, { size: Math.round(13 * u), col: '#fff', bg: '#ff1f45', edge: K.INK, align: 'center' });
  }
  ctx.restore();
}

function drawOwnBarrier() {
  if (!G.bar || (!G.bar.active && G.barFlash <= 0)) return;
  G.barFlash = Math.max(0, (G.barFlash || 0) - 1 / 30);
  const end = G.bar.active && G.bar.t < 0.6 && Math.sin(G.realT * 40) < 0 ? 0.35 : 1, tick = K.twos(G.realT);
  ctx.save(); ctx.globalAlpha = G.bar.active ? end : Math.min(1, G.barFlash);
  const hs = 36; ctx.beginPath();
  for (let y = -hs; y < H + hs; y += hs * 1.5) for (let x = -hs; x < W + hs; x += hs * 1.732) {
    const dx = (x - W / 2) / (W / 2), dy = (y - H / 2) / (H / 2), d = dx * dx + dy * dy;
    if (d < 0.62 + 0.08 * K.hash(x + y * 3 + tick)) continue;           // keep the centre clear
    hexPath(x + (Math.round(y / (hs * 1.5)) & 1) * hs * 0.866, y, hs * 0.86, Math.PI / 6);
  }
  ctx.fillStyle = `rgba(255,200,30,${0.2 + G.barFlash * 0.5})`; ctx.fill(); ink('#ffc21a', 2.4 + G.barFlash * 3, 1.8);
  ctx.beginPath(); ctx.rect(3, 3, W - 6, H - 6); ink('#ffc21a', 6, 3);
  ctx.restore();
  if (G.bar.active) { ctx.save(); K.tag(ctx, `방벽 ${G.bar.t.toFixed(1)}초`, W / 2, H / 2 - Math.min(W, H) * 0.24, { size: Math.round(17 * UU()), col: K.INK, bg: '#ffc21a', edge: K.INK, align: 'center' }); ctx.restore(); }
}

// training ground: a printed sunset city. Flat colour bands with rows of dots between them
const SKY = [['#24104a', -9], ['#4d1a74', 0.86], ['#a42a78', 0.56], ['#ff5a4a', 0.32], ['#ffa02e', 0.13]];
function drawSimBg(ox = 0, oy = 0) {
  updateView();
  const c = bctx, o = {}, hy = H / 2 + Math.tan(view.pitch) * view.f;
  c.setTransform(DPR, 0, 0, DPR, ox * DPR, oy * DPR);
  c.fillStyle = SKY[0][0]; c.fillRect(-50, -50, W + 100, H + 100);
  for (let i = 1; i < SKY.length; i++) {
    const y = hy - H * SKY[i][1], st = 16; c.fillStyle = SKY[i][0]; c.fillRect(-50, y, W + 100, H * 2);
    c.beginPath(); for (let r = 0; r < 4; r++) for (let x = -20 - ((view.yaw * 300) % st) + (r & 1) * st / 2; x < W + 30; x += st) { const q = 6.4 - r * 1.55, py = y - 3 - r * st * 0.55; c.moveTo(x + q, py); c.arc(x, py, q, 0, TAU); } c.fill();
  }
  const at = (a, y, d) => (project(Math.sin(a) * d, y, Math.cos(a) * d, o) ? { x: o.x, y: o.y, s: o.s } : null);
  // the sun, cut by ink bars
  const sun = at(0.35, 14, 90);
  if (sun) { const r = 15 * sun.s; c.beginPath(); c.arc(sun.x, sun.y, r, 0, TAU); c.fillStyle = '#fff2a8'; c.strokeStyle = K.INK; c.lineWidth = 4; c.stroke(); c.fill(); c.save(); c.clip(); c.fillStyle = '#ffa02e'; for (let i = 0; i < 5; i++) c.fillRect(sun.x - r, sun.y + r * (0.05 + i * 0.2), r * 2, r * (0.03 + i * 0.022)); c.restore(); }
  // clouds
  for (let i = 0; i < 9; i++) { const q = at(i * 0.7 + 0.2, 26 + (i * 37) % 17, 90); if (!q || q.x < -200 || q.x > W + 200) continue; const l = []; for (let k = 0; k < 6; k++) l.push([q.x + (k - 2.5) * 3.6 * q.s, q.y - K.hash(i * 9 + k) * 2.4 * q.s, (1.8 + 1.7 * K.hash(i + k * 5)) * q.s]); K.puffs(c, l, '#ffe3d0', '#e88aa8', 2.4); }
  // two rows of ink buildings, the far one lit from behind
  for (const [n, d, base, fill, win] of [[60, 95, 16, '#5b1d66', null], [44, 80, 5, '#170a26', '#ffd91a']]) for (let i = 0; i < n; i++) {
    const a = (i + (win ? 0.4 : 0)) / n * TAU, h = base + ((i * 7919) % 13) * 1.7 + ((i * 104729) % 5) * 2, w = TAU / n * 0.46;
    const p1 = at(a - w, -3, d), p2 = at(a + w, -3 + h, d);
    if (!p1 || !p2) continue;
    const x = Math.min(p1.x, p2.x), bw = Math.abs(p2.x - p1.x) + 1, bh = p1.y - p2.y; if (x > W + 40 || x + bw < -40) continue;
    c.fillStyle = K.INK; c.fillRect(x - 2, p2.y - 2, bw + 4, bh + 4); c.fillStyle = fill; c.fillRect(x, p2.y, bw, bh);
    if (win) { c.fillStyle = win; for (let r = 0; r < 5; r++) for (let q = 0; q < 3; q++) if (K.hash(i * 31 + r * 7 + q) > 0.55) c.fillRect(x + bw * (0.16 + q * 0.27), p2.y + bh * (0.08 + r * 0.16), bw * 0.14, Math.max(2, bh * 0.07)); }
    else if (i % 3 === 0) { c.fillStyle = K.INK; c.fillRect(x + bw / 2 - 1.5, p2.y - 14, 3, 14); c.fillStyle = '#ff1f45'; c.beginPath(); c.arc(x + bw / 2, p2.y - 15, 3.4, 0, TAU); c.fill(); }
  }
  // ground: ink with orange perspective lines
  c.fillStyle = '#1a0c2a'; const g0 = at(view.yaw, -3, 79); if (g0) c.fillRect(-50, g0.y, W + 100, H * 2);
  c.beginPath();
  const y = -3, R = 60, step = 6;
  for (let k = -R; k <= R; k += step) for (let j = -R; j < R; j += step) {
    const a1 = project(k, y, j, o) ? [o.x, o.y] : null, b1 = a1 && project(k, y, j + step, o) ? [o.x, o.y] : null;
    if (a1 && b1) { c.moveTo(a1[0], a1[1]); c.lineTo(b1[0], b1[1]); }
    const a2 = project(j, y, k, o) ? [o.x, o.y] : null, b2 = a2 && project(j + step, y, k, o) ? [o.x, o.y] : null;
    if (a2 && b2) { c.moveTo(a2[0], a2[1]); c.lineTo(b2[0], b2[1]); }
  }
  c.strokeStyle = '#ff7a00'; c.lineWidth = 1.6; c.stroke();
}

const VP = [];
function drawEnemies() {
  // project & sort far → near
  for (const e of G.enemies) {
    e.on = project(e.x, e.y, e.z);
    e.sx = PJ.x; e.sy = PJ.y; e.sz = PJ.z; e.sr = e.T.size * (e.on ? PJ.s : 0);
    e.cx = PJ.x; e.cy = PJ.y;
    if (e.on && (e.sx < -e.sr * 2 || e.sx > W + e.sr * 2 || e.sy < -e.sr * 2 || e.sy > H + e.sr * 2)) e.on = false;
  }
  const list = G.enemies.filter(e => e.on).sort((a, b) => b.sz - a.sz);
  for (const e of list) drawEnemy(e);
}

// alien solids: flat facets, ink edges, screentone in the shade and one staring eye
// supply capsule: a crate under a little parachute
function drawSupply(e) {
  const T = e.T, c = `rgb(${T.rgb})`, r = e.sr * 1.15, x = e.sx, y = e.sy, sw = Math.sin(e.t * 2.4) * 0.12, tick = K.twos(G.realT);
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; K.burstPath(ctx, x, y, r * 2.2, { n: 16, inner: 0.78, seed: tick, jag: 0.2 }); ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fill();
  ctx.translate(x, y); ctx.rotate(sw);
  ctx.beginPath(); for (const q of [-1, -0.35, 0.35, 1]) { ctx.moveTo(q * r * 0.7, -r * 0.7); ctx.lineTo(q * r * 1.5, -r * 2.1); } ctx.strokeStyle = K.INK; ctx.lineWidth = Math.max(1.6, r * 0.07); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -r * 2.1, r * 1.6, PI, 0); for (let i = 3; i >= 0; i--) ctx.quadraticCurveTo((-1.6 + i * 0.8 + 0.4) * r, -r * 2.5, (-1.6 + i * 0.8) * r, -r * 2.1); ctx.closePath(); K.inkFill(ctx, c, Math.max(2, r * 0.1));
  ctx.beginPath(); ctx.ellipse(0, -r * 2.5, r * 0.5, r * 1.1, 0, PI, 0); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.beginPath(); ctx.rect(-r * 0.85, -r * 0.75, r * 1.7, r * 1.6); K.inkFill(ctx, '#fff7e2', Math.max(2.4, r * 0.14)); ctx.fillStyle = c; ctx.fillRect(-r * 0.85, r * 0.45, r * 1.7, r * 0.4);
  ctx.beginPath(); const s = r * 0.42;
  if (T.item === 'heal') { ctx.rect(-s * 0.35, -s * 1.35, s * 0.7, s * 2); ctx.rect(-s, -s * 0.7, s * 2, s * 0.7); } else if (T.item === 'limit') { ctx.moveTo(s * 0.3, -s * 1.5); ctx.lineTo(-s * 0.9, 0); ctx.lineTo(-s * 0.05, 0); ctx.lineTo(-s * 0.4, s); ctx.lineTo(s * 0.9, -s * 0.5); ctx.lineTo(s * 0.05, -s * 0.5); ctx.closePath(); } else { ctx.arc(0, -s * 0.2, s * 0.85, 0, TAU); ctx.rect(s * 0.3, -s * 1.5, s * 0.35, s * 0.7); }
  ctx.fillStyle = c; ctx.fill(); ctx.restore();
  K.tag(ctx, T.name, x, y + r * 1.4 + 8, { size: 13, col: K.INK, bg: tick % 6 < 3 ? '#7dff2e' : '#fff', edge: K.INK, align: 'center' });
}
function drawEnemy(e) {
  if (e.T.item) { drawSupply(e); return; }
  const T = e.T, M = MODELS[T.model], tick = K.twos(G.realT);
  const spawnK = e.state === 'spawn' ? clamp(e.st / 0.9, 0, 1) : 1;
  const sz = T.size * (e.state === 'spawn' ? easeOutBack(spawnK) : 1) * (1 + e.hitFlash * 0.1);
  const crx = Math.cos(e.rx), srx = Math.sin(e.rx), cry = Math.cos(e.ry), sry = Math.sin(e.ry);
  const charging = e.state === 'charge' || e.state === 'rush';
  VP.length = 0;
  const wv = [];
  for (const v of M.v) {
    const x = v[0], y = v[1], z = v[2];
    const x1 = x * cry + z * sry, z1 = -x * sry + z * cry, y1 = y * crx - z1 * srx, z2 = y * srx + z1 * crx;
    wv.push([x1, y1, z2]);
    const ok = project(e.x + x1 * sz, e.y + y1 * sz, e.z + z2 * sz);
    VP.push({ x: PJ.x, y: PJ.y, z: PJ.z, ok });
  }
  if (VP.some(p => !p.ok)) return;
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const boss = !!T.boss, rgb = T.rgb.join(','), sr = e.sr, gd = guardOf(e);
  if (T.blink && !charging) ctx.globalAlpha = 0.34 + 0.6 * e.hitFlash;
  // a guard's tether, and nodes strung to their core
  const tie = gd || (e.host && e.host.alive ? e.host : null);
  if (tie && project(tie.x, tie.y, tie.z)) { const X = PJ.x, Y = PJ.y; ctx.setLineDash([12, 8]); ctx.lineDashOffset = -G.realT * 60; ctx.beginPath(); ctx.moveTo(X, Y); ctx.quadraticCurveTo((X + e.sx) / 2, (Y + e.sy) / 2 + 26, e.sx, e.sy); ctx.strokeStyle = K.INK; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = gd ? '#ffc21a' : '#3ce8ff'; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([]); }

  // about to shoot: ragged red burst behind the body, growing with the charge
  if (charging) {
    const ct = boss && e.volley ? 1.4 : T.charge, k = clamp(e.st / ct, 0, 1);
    K.burstPath(ctx, e.sx, e.sy, sr * (1.7 + k * 0.9), { n: 16, inner: 0.62, seed: tick, jag: 0.5 }); K.inkFill(ctx, tick % 2 ? '#ff1f45' : '#ff7a00', 2.4);
    K.burstPath(ctx, e.sx, e.sy, sr * (1.4 + k * 0.5), { n: 14, inner: 0.7, seed: tick + 4, jag: 0.4 }); ctx.fillStyle = '#ffd91a'; ctx.fill();
  }
  const ringPath = (k, front) => {                       // boss rings: far half first, near half after the body
    const R = T.size * (1.7 + k * 0.45), tilt = 1.1 + k * 0.5 + e.t * 0.2 * (k + 1) * (e.phase2 ? 2.2 : 1), N = 48; let on = false; ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const an = i / N * TAU, x = Math.cos(an) * R, z = Math.sin(an) * R, y1 = -z * Math.sin(tilt), z1 = z * Math.cos(tilt), t = x * e.x + y1 * e.y + z1 * e.z;
      if ((t < 0) !== front || !project(e.x + x, e.y + y1, e.z + z1)) { on = false; continue; }
      on ? ctx.lineTo(PJ.x, PJ.y) : ctx.moveTo(PJ.x, PJ.y); on = true;
    }
    ink(e.phase2 ? '#ff1f45' : k === 1 ? '#ffa31a' : '#c9b4ff', Math.max(2.5, sr * 0.07), Math.max(1.6, sr * 0.025));
  };
  if (T.rings) for (let k = 0; k < 3; k++) ringPath(k, false);

  const faces = M.f.map(f => {
    const a = wv[f[0]], b = wv[f[1]], c = wv[f[2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
    if (nx * cx + ny * cy + nz * cz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const lit = (nx * -0.45 + ny * 0.8 + nz * -0.35) / (Math.hypot(nx, ny, nz) || 1);
    return { f, lit, z: (VP[f[0]].z + VP[f[1]].z + VP[f[2]].z) / 3 };
  }).sort((a, b) => b.z - a.z);
  const path = f => { ctx.moveTo(VP[f[0]].x, VP[f[0]].y); for (let i = 1; i < f.length; i++) ctx.lineTo(VP[f[i]].x, VP[f[i]].y); ctx.closePath(); };
  ctx.beginPath(); for (const F of faces) path(F.f); ctx.strokeStyle = K.INK; ctx.lineWidth = Math.max(5, sr * 0.14); ctx.stroke();
  const flash = e.hitFlash > 0.45 || (e.state === 'rush' && e.st * (2 + e.st * 2) % 1 < 0.4);
  for (const F of faces) {
    ctx.beginPath(); path(F.f);
    ctx.fillStyle = flash ? '#fff' : F.lit > 0.55 ? flatC(rgb, 0.5) : F.lit > 0.05 ? flatC(rgb) : flatC(rgb, -0.5);
    ctx.fill(); if (!flash && F.lit > 0.05 && F.lit < 0.4) { ctx.fillStyle = K.screentone(ctx, flatC(rgb, -0.5), 7, 0.26); ctx.fill(); }
    ctx.strokeStyle = K.INK; ctx.lineWidth = Math.max(1.6, sr * 0.035); ctx.stroke();
  }
  // the eye: looks straight at you, slit narrows while it charges
  const er = sr * (boss ? 0.36 : 0.34) * (charging ? 1.25 + 0.1 * (tick % 2) : 1), exposed = bossOpen(e);
  if (er > 3) {
    ctx.beginPath(); ctx.ellipse(e.sx, e.sy, er * 1.25, er * (flash || (boss && !e.open) ? 0.16 : 0.86), 0, 0, TAU); K.inkFill(ctx, exposed ? '#fff' : '#8a7f9c', Math.max(1.5, er * 0.12));
    if (!flash && (!boss || e.open)) {
      ctx.beginPath(); ctx.arc(e.sx, e.sy, er * 0.66, 0, TAU); K.inkFill(ctx, charging ? '#ffd91a' : exposed ? '#ff1f45' : '#ffb21a', Math.max(1, er * 0.05));
      ctx.beginPath(); ctx.ellipse(e.sx, e.sy, er * (charging ? 0.1 : 0.2), er * 0.56, 0, 0, TAU); ctx.fillStyle = K.INK; ctx.fill();
      ctx.beginPath(); ctx.arc(e.sx - er * 0.28, e.sy - er * 0.28, er * 0.17, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
      // angry lid
      ctx.beginPath(); ctx.moveTo(e.sx - er * 1.35, e.sy - er * 0.75); ctx.lineTo(e.sx, e.sy - er * 0.4); ctx.lineTo(e.sx + er * 1.35, e.sy - er * 0.75); ctx.strokeStyle = K.INK; ctx.lineWidth = Math.max(2, er * 0.22); ctx.stroke();
    }
  }
  if (T.rings) for (let k = 0; k < 3; k++) ringPath(k, true);

  if (gd) { hexagon(e.sx, e.sy, sr * 1.45, -e.t * 0.4); ink('#ffc21a', 2.2 + e.shieldFlash * 4, 1.6); }
  if (T.twin && e.open) { K.tag(ctx, '여기다!', e.sx, e.sy - sr * 1.75, { size: 16, col: '#fff', bg: tick % 2 ? '#ff1f45' : K.INK, edge: K.INK, align: 'center' }); }
  // phase barrier: ink hexagon, honeycomb where it is hit
  if (e.shield > 0) {
    const r = sr * (boss ? 1.55 : 1.5), f = e.shieldFlash;
    if (boss || f > 0.05) {
      ctx.save(); hexagon(e.sx, e.sy, r, e.t * 0.3); ctx.clip();
      ctx.fillStyle = `rgba(255,196,20,${(boss ? 0.12 : 0.05) + f * 0.4})`; ctx.fillRect(e.sx - r, e.sy - r, r * 2, r * 2);
      if (f > 0.05 || boss) { const hs = Math.max(10, r * 0.2); ctx.beginPath(); for (let yy = -r; yy < r + hs; yy += hs * 1.5) for (let xx = -r; xx < r + hs; xx += hs * 1.732) hexPath(e.sx + xx + (Math.round(yy / (hs * 1.5)) % 2) * hs * 0.866, e.sy + yy, hs * 0.94, PI / 6); ctx.strokeStyle = `rgba(255,200,30,${0.35 + f * 0.65})`; ctx.lineWidth = 1.5 + f * 2; ctx.stroke(); }
      ctx.restore();
    }
    hexagon(e.sx, e.sy, r, e.t * 0.3); ink('#ffc21a', 2.4 + f * 4, 1.8);
  }
  // charge telegraph: lines racing in
  if (charging) {
    const k = clamp(e.st / (boss && e.volley ? 1.4 : T.charge), 0, 1); ctx.beginPath();
    for (let i = 0; i < 12; i++) { const an = i / 12 * TAU + K.hash(tick + i) * 0.4, r0 = sr * (3.1 - k * 1.1 - 0.5 * K.hash(tick * 3 + i)), r1 = r0 + sr * 0.9; K.taperPath(ctx, e.sx + Math.cos(an) * r0, e.sy + Math.sin(an) * r0, e.sx + Math.cos(an) * r1, e.sy + Math.sin(an) * r1, 0.4, Math.max(3, sr * 0.08)); }
    K.inkFill(ctx, '#ff1f45', 1.6);
  }
  // name & health
  if (!boss && e.state !== 'spawn') {
    const bw = Math.max(44, sr * 1.7), bx = e.sx - bw / 2, by = e.sy - sr * 1.75 - 12;
    K.gauge(ctx, bx, by, bw, 6, e.hp / e.maxHp, '#ff2a4a', 3);
    if (e.maxShield && e.shield > 0) K.gauge(ctx, bx, by - 9, bw, 4, e.shield / e.maxShield, '#ffc21a', 2);
    K.tag(ctx, e.state === 'rush' ? '자폭!!' : charging ? '쏜다!!' : T.name, e.sx, by - (e.maxShield && e.shield > 0 ? 22 : 13), { size: charging ? 15 : 11, col: charging ? '#fff' : K.INK, bg: charging ? '#ff1f45' : K.PAPER, edge: K.INK, align: 'center', slant: 3 });
  }
  ctx.restore();
}

// a tear in the page: jagged slit with ink rims
function drawPortals() {
  ctx.save(); ctx.lineJoin = 'round';
  const tick = K.twos(G.realT);
  for (const p of G.portals) {
    if (!project(p.x, p.y, p.z)) continue;
    const k = p.t / p.life, s = PJ.s * p.size, open = Math.sin(Math.min(1, k * 1.1) * PI);
    hexagon(PJ.x, PJ.y, s * (0.3 + k * 1.5), k * 2); ink('#b06bff', 5 * (1 - k) + 0.5, 2); hexagon(PJ.x, PJ.y, s * (0.2 + k * 0.9), -k * 3); ink('#fff', 3 * (1 - k) + 0.5, 1.6);
    for (const [q, col] of [[1, '#7b3fd1'], [0.66, '#c9a0ff'], [0.34, '#fff']]) {
      const h = s * 2.2 * open * (0.7 + 0.3 * q), w = s * 0.42 * open * q, n = 9; ctx.beginPath();
      for (let i = 0; i <= n; i++) ctx[i ? 'lineTo' : 'moveTo'](PJ.x + Math.sin(i / n * PI) * w * (0.6 + 0.8 * K.hash(tick + i)), PJ.y - h + 2 * h * i / n);
      for (let i = n; i >= 0; i--) ctx.lineTo(PJ.x - Math.sin(i / n * PI) * w * (0.6 + 0.8 * K.hash(tick + i + 40)), PJ.y - h + 2 * h * i / n);
      ctx.closePath(); q === 1 ? K.inkFill(ctx, col, 2.6) : (ctx.fillStyle = col, ctx.fill());
    }
  }
  ctx.restore();
}

// enemy shots: fireballs with a comet tail
function drawBolts() {
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const tick = K.twos(G.realT);
  for (const b of G.bolts) {
    const n = b.trail.length / 3, first = n ? project(b.trail[0], b.trail[1], b.trail[2]) && { x: PJ.x, y: PJ.y } : null;
    b.on = project(b.x, b.y, b.z);
    b.sx = PJ.x; b.sy = PJ.y; b.sz = PJ.z; b.sr = b.size * PJ.s;
    if (!b.on) continue;
    const r = Math.max(6, b.sr * 1.5);
    if (first) beam(first.x, first.y, b.sx, b.sy, 0.5, r * 1.5, '255,100,20', 2);
    K.burst(ctx, b.sx, b.sy, r * 1.5, '255,90,20', { seed: tick + b.dmg, n: 9, inner: 0.66, hot: '#ffd91a', lw: 2.2 });
    const dist = Math.hypot(b.x, b.y, b.z);
    if (dist < 9) { ctx.beginPath(); ctx.arc(b.sx, b.sy, r * (1.9 + (tick % 2) * 0.25), 0, TAU); ink('#ff1f45', 5 * (1 - dist / 9) + 1, 1.8); }
  }
  ctx.restore();
}

function drawParticles() {
  if (!G.parts.length) return;
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const o2 = { x: 0, y: 0, z: 0, s: 0 }, sm = [], sp = new Map(), hard = [];
  for (const p of G.parts) {
    if (p.life < 0 || !project(p.x, p.y, p.z)) continue;
    const k = p.life / p.max;
    if (p.kind === 'smoke') sm.push([PJ.x, PJ.y, Math.min(W * 0.3, p.size * PJ.s * 0.6 * (0.7 + k * 0.9)) * Math.min(1, (1 - k) * 1.9)]);
    else if (p.kind === 'spark') { const x = PJ.x, y = PJ.y, w = Math.max(1.6, p.size * PJ.s * 1.5) * (1 - k); if (!project(p.x - p.vx * 0.04, p.y - p.vy * 0.04, p.z - p.vz * 0.04, o2)) continue; if (!sp.has(p.rgb)) sp.set(p.rgb, []); sp.get(p.rgb).push([o2.x, o2.y, x, y, w]); }
    else hard.push([p, PJ.x, PJ.y, p.size * PJ.s * (p.kind === 'ember' ? 0.55 : 1) * Math.min(1, (1 - k) * 2)]);
  }
  K.puffs(ctx, sm, '#fff4e2', '#b9a9c4', 2.2);
  // sparks share one ink pass, then each colour gets its own fill
  const all = l => { for (const s of l) K.taperPath(ctx, s[0], s[1], s[2], s[3], 0.3, s[4]); };
  if (sp.size) { ctx.beginPath(); for (const l of sp.values()) all(l); ctx.strokeStyle = K.INK; ctx.lineWidth = 2.6; ctx.stroke(); for (const [c, l] of sp) { ctx.beginPath(); all(l); ctx.fillStyle = flatC(c, 0.15); ctx.fill(); } }
  for (const [p, x, y, s] of hard) {
    if (s < 0.8) continue;
    if (p.kind === 'hex') hexagon(x, y, s, p.rot);
    else if (p.kind === 'ember') { ctx.beginPath(); ctx.arc(x, y, s, 0, TAU); }
    else { ctx.beginPath(); ctx.moveTo(x + Math.cos(p.rot) * s, y + Math.sin(p.rot) * s); ctx.lineTo(x + Math.cos(p.rot + 2.4) * s * 0.7, y + Math.sin(p.rot + 2.4) * s * 0.7); ctx.lineTo(x + Math.cos(p.rot + 3.9) * s * 0.85, y + Math.sin(p.rot + 3.9) * s * 0.85); ctx.closePath(); }
    K.inkFill(ctx, flatC(p.rgb), 1.8);
  }
  ctx.restore();
}

function drawRings() {
  ctx.save();
  for (const r of G.rings) {
    if (!project(r.x, r.y, r.z)) continue;
    const k = r.t / r.life, e = 1 - Math.pow(1 - k, 3), rad = (r.r0 + (r.r1 - r.r0) * e) * PJ.s, w = r.w * 1.5 * (1 - k);
    if (w < 0.6 || rad < 1) continue;
    if (r.hex) { hexagon(PJ.x, PJ.y, rad, r.rot); ink(flatC(r.rgb), w, 2); hexagon(PJ.x, PJ.y, rad * 0.62, r.rot); ink('#fff', w * 0.5, 1.6); }
    else { ctx.beginPath(); ctx.ellipse(PJ.x, PJ.y, rad, rad * 0.85, 0, 0, TAU); ink(flatC(r.rgb), w, 2.4); }
  }
  ctx.restore();
}

// kills: a fat starburst with a column of fire
function drawPillars() {
  ctx.save(); ctx.lineJoin = 'round';
  const tick = K.twos(G.realT);
  for (const p of G.pillars) {
    if (!project(p.x, p.y, p.z)) continue;
    const k = p.t / p.life, grow = Math.min(1, k * 7), w = Math.min(W * 0.5, p.w * PJ.s) * (0.4 + grow * 0.6) * (1 - k) ** 0.7, top = Math.max(-H * 0.2, PJ.y - H * 1.6 * grow), bot = PJ.y + w * 0.5;
    if (w < 1) continue;
    for (const [q, col] of [[1, '#ff3a1a'], [0.68, '#ffa31a'], [0.36, '#fff6c8']]) {
      const n = 10; ctx.beginPath();
      for (let i = 0; i <= n; i++) ctx[i ? 'lineTo' : 'moveTo'](PJ.x + w * q * (0.62 + 0.5 * K.hash(tick * 7 + i)), lerp(top, bot, i / n));
      for (let i = n; i >= 0; i--) ctx.lineTo(PJ.x - w * q * (0.62 + 0.5 * K.hash(tick * 7 + i + 60)), lerp(top, bot, i / n));
      ctx.closePath(); q === 1 ? K.inkFill(ctx, col, 3) : (ctx.fillStyle = col, ctx.fill());
    }
    if (k < 0.75) K.burst(ctx, PJ.x, PJ.y, w * 3 * easeOutQ(Math.min(1, k * 5)) * (1 - k * 0.6), '255,90,20', { n: 15, inner: 0.6, seed: tick + 3, hot: '#ffd91a', lw: 4 });
  }
  ctx.restore();
}

function drawEnemyBeams() {
  ctx.save(); ctx.lineJoin = 'round';
  const tick = K.twos(G.realT);
  for (const b of G.ebeams) {
    const e = b.e, k = b.t / b.life; let sx, sy;
    if (project(e.x, e.y, e.z)) { sx = PJ.x; sy = PJ.y; }
    else { const a = Math.atan2(-PJ.y, PJ.x); sx = W / 2 + Math.cos(a) * W; sy = H / 2 + Math.sin(a) * H; }
    const tx = W / 2, ty = H * 1.05, w0 = 6 + 40 * (1 - k), w1 = W * 0.8 * (1 - k) ** 1.3, an = Math.atan2(ty - sy, tx - sx), nx = -Math.sin(an), ny = Math.cos(an);
    for (const [mul, col] of [[1, '#ff1f45'], [0.66, '#ff9ab0'], [0.36, '#fff']]) {
      const side = s => Array.from({ length: 7 }, (_, i) => { const q = i / 6, w = lerp(w0, w1, q) * mul * (1 + 0.16 * (K.hash(tick * 5 + i + s * 20) - 0.5)); return [lerp(sx, tx, q) + nx * w * s, lerp(sy, ty, q) + ny * w * s]; });
      ctx.beginPath(); [...side(1), ...side(-1).reverse()].forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y)); ctx.closePath();
      mul === 1 ? K.inkFill(ctx, col, 4) : (ctx.fillStyle = col, ctx.fill());
    }
  }
  ctx.restore();
}

function drawTracers() {
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const tick = K.twos(G.realT), u = UU();
  for (const t of G.tracers) {
    const k = t.t / t.life, a = 1 - k, head = Math.min(1, t.t / (t.life * 0.5));
    const x1 = lerp(t.x0, t.x1, head), y1 = lerp(t.y0, t.y1, head), q0 = Math.max(0, head - 0.75), x0 = lerp(t.x0, t.x1, q0), y0 = lerp(t.y0, t.y1, q0);
    const dx = t.x1 - t.x0, dy = t.y1 - t.y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    if (t.fx === 'rail') {
      // rail slug: thick beam with hex shock rings strung along it and a crackle wound around
      const q = (0.5 + 0.5 * t.k) * a, c = t.od ? '255,60,90' : '40,150,255';
      beam(t.x0, t.y0, t.x1, t.y1, 40 * q * u, 15 * q * u, c, 3);
      const n = Math.round(2 + t.k * 3);
      for (let i = 1; i <= n; i++) { const w = i / (n + 1), r = (30 - 20 * w) * (0.5 + 0.5 * t.k) * (1 + k * 1.6) * u; ctx.save(); ctx.translate(t.x0 + dx * w, t.y0 + dy * w); ctx.rotate(Math.atan2(dy, dx)); ctx.scale(0.35, 1); hexagon(0, 0, r, 0); ctx.restore(); if (a > 0.15) ink(flatC(c, 0.55), 6 * a, 1.8); }
      const pts = []; for (let i = 0; i <= 12; i++) { const w = i / 12, j = (K.hash(tick * 3 + i) - 0.5) * (30 + 30 * t.k) * a * (1 - w * 0.6) * u; pts.push([t.x0 + dx * w + nx * j, t.y0 + dy * w + ny * j]); }
      if (a > 0.2) K.bolt(ctx, pts, c, 1.4 * a * u);
    } else if (t.fx === 'magnum') {
      // one heavy slug and a rope of smoke puffs
      const l = []; for (let i = 1; i <= 12; i++) { const w = i / 13 * head; l.push([lerp(t.x0, t.x1, w) + (K.hash(i) - 0.5) * 16 * u, lerp(t.y0, t.y1, w) - 22 * k * u + (K.hash(i + 5) - 0.5) * 10 * u, (15 - 9 * w) * u * Math.min(1, k * 5) * Math.min(1, a * 1.7)]); }
      K.puffs(ctx, l, '#fff', '#d2c4d8', 2); beam(x0, y0, x1, y1, 6 * a * u, 26 * a * u, '255,130,20', 3); if (head < 1) { ctx.beginPath(); ctx.arc(x1, y1, 12 * u, 0, TAU); K.inkFill(ctx, '#fff', 2.4); }
    } else if (t.fx === 'musket') {
      beam(x0, y0, x1, y1, 4 * a * u, 22 * a * u, t.od ? '255,60,90' : t.rgb, 3); if (head < 1) { ctx.beginPath(); ctx.arc(x1, y1, 11 * u, 0, TAU); K.inkFill(ctx, '#fff', 2.2); }
    } else if (t.fx === 'pellet') {
      beam(x0, y0, x1, y1, 1, 7 * a * u, t.od ? '255,60,90' : '255,160,20', 1.7);
      if (head >= 1 && a > 0.1) { hexagon(t.x1, t.y1, (5 + 6 * k) * u, k * 3); K.inkFill(ctx, '#ffd91a', 1.6); }
    } else if (t.od) {
      const pts = [[t.x0, t.y0]]; for (let i = 1; i < 8; i++) { const j = (K.hash(tick * 3 + i + t.x1) - 0.5) * 26 * u; pts.push([t.x0 + dx * i / 8 + nx * j, t.y0 + dy * i / 8 + ny * j]); } pts.push([t.x1, t.y1]);
      K.bolt(ctx, pts, '255,31,69', 4.4 * a * u + 0.4);
    } else if (t.fx === 'lance') {
      // positron lance: full-length beam with a ribbon wound around it
      beam(t.x0, t.y0, t.x1, t.y1, 30 * a * u, 10 * a * u, '20,220,160', 3);
      ctx.beginPath(); for (let i = 0; i <= 40; i++) { const w = i / 40, amp = (1 - w * 0.65) * 19 * (0.5 + k) * u, j = Math.sin(w * 24 - t.t * 40) * amp; ctx[i ? 'lineTo' : 'moveTo'](t.x0 + dx * w + nx * j, t.y0 + dy * w + ny * j); }
      if (a > 0.12) ink('#c8ffe9', 3.2 * a * u, 1.6);
    } else if (t.fx === 'slug') {
      beam(x0, y0, x1, y1, 1, 18 * (1 - k * 0.6) * u, '255,130,20', 2.4);
    } else {
      // EM pulse: a dart with hexes strung behind it
      beam(x0, y0, x1, y1, 1, 18 * (1 - k * 0.6) * u, '60,230,110', 2.4);
    }
  }
  ctx.restore();
}

// AC-7 lightning: midpoint-displaced bolts
function boltPts(x0, y0, x1, y1, disp, n = 5) {
  let pts = [[x0, y0], [x1, y1]];
  for (let it = 0; it < n; it++) {
    const nx = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, j = rand(-1, 1) * disp;
      nx.push([(ax + bx) / 2 - dy / l * j, (ay + by) / 2 + dx / l * j], [bx, by]);
    }
    pts = nx; disp *= 0.55;
  }
  return pts;
}
const strokeBolt = (pts, rgb, w) => K.bolt(ctx, pts, rgb, w);
function arcEnd() {
  const tg = G.arc.tgt;
  if (!tg) return null;
  if (tg.e) return tg.e.alive ? [tg.e.sx, tg.e.sy] : null;
  if (tg.p) {
    const p = G.persons.find(q => q.id && q.id === G.arc.id) || tg.p;
    const head = Math.hypot(p.head.x - W / 2, p.head.y - H / 2) < p.head.r * 1.6;
    return head ? [p.head.x, p.head.y] : [p.cx, p.cy];
  }
  return null;
}
function drawArc() {
  if (!G.arc.on) return;
  const m = gun.out.muzzle, u = UU(), tick = K.twos(G.realT * 1.5);
  const rgb = G.odActive ? '255,50,90' : '110,120,255';
  ctx.save();
  const end = arcEnd();
  if (end) {
    const [x1, y1] = end, L = Math.hypot(x1 - m.x, y1 - m.y);
    strokeBolt(boltPts(m.x, m.y, x1 + rand(-10, 10) * u, y1 + rand(-10, 10) * u, L * 0.2, 4), rgb, 1.1 * u);
    const main = boltPts(m.x, m.y, x1, y1, L * 0.13, 4);
    for (let b = 0; b < 3; b++) { const [bx, by] = main[Math.floor(rand(0.2, 0.9) * main.length)], a = rand(0, TAU), l = rand(24, 66) * u; strokeBolt(boltPts(bx, by, bx + Math.cos(a) * l, by + Math.sin(a) * l, l * 0.3, 2), rgb, 0.7 * u); }
    strokeBolt(main, rgb, 2.6 * u);
    K.burst(ctx, x1, y1, (30 + 10 * K.hash(tick)) * u, rgb, { seed: tick, n: 10, inner: 0.45, lw: 2.4 });
    let fx = x1, fy = y1;                                  // chained neighbours
    for (const e of G.arc.chain) { if (!e.alive) continue; strokeBolt(boltPts(fx, fy, e.sx, e.sy, Math.hypot(e.sx - fx, e.sy - fy) * 0.18, 4), rgb, 1.5 * u); fx = e.sx; fy = e.sy; }
  } else for (let i = 0; i < 3; i++) {                     // nothing to bite: the arc writhes out a short way
    const k = rand(0.25, 0.55), a = rand(-0.5, 0.5), dx = W / 2 - m.x, dy = H / 2 - m.y;
    const x1 = m.x + (dx * Math.cos(a) - dy * Math.sin(a)) * k, y1 = m.y + (dx * Math.sin(a) + dy * Math.cos(a)) * k;
    strokeBolt(boltPts(m.x, m.y, x1, y1, Math.hypot(x1 - m.x, y1 - m.y) * 0.25, 3), rgb, 1.2 * u);
  }
  K.burst(ctx, m.x, m.y, (24 + 10 * K.hash(tick + 3)) * u, rgb, { seed: tick + 1, n: 8, inner: 0.5, lw: 2.2 });
  ctx.restore();
}

// MX-6 missiles: a little ink-drawn rocket on a string of smoke puffs
function drawMissiles() {
  if (!G.missiles.length) return;
  const u = UU(), tick = K.twos(G.realT);
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const l = [];
  for (const ms of G.missiles) { const n = ms.trail.length / 2; for (let i = 0; i < n - 2; i += 2) { const a = i / n; l.push([ms.trail[i * 2] + (K.hash(i) - 0.5) * 6 * u, ms.trail[i * 2 + 1], (10 - 5 * a) * Math.min(1, a * 3 + 0.2) * u]); } }
  K.puffs(ctx, l, '#fff', '#cfc6da', 1.8);
  for (const ms of G.missiles) {
    const an = Math.atan2(ms.y - (ms.py ?? ms.y), ms.x - (ms.px ?? ms.x - 0.01)), s = (13 - 5 * Math.min(1, ms.t / ms.life)) * u, col = ms.od ? '255,31,69' : '255,122,0';
    ctx.save(); ctx.translate(ms.x, ms.y); ctx.rotate(an);
    K.burst(ctx, -s * 1.5, 0, s * 1.5, col, { seed: tick + ms.wob, n: 8, dir: PI, stretch: 1.7, hot: '#ffd91a', lw: 2 });
    ctx.beginPath(); ctx.moveTo(-s, -s * 1.05); ctx.lineTo(-s * 0.2, 0); ctx.lineTo(-s, s * 1.05); ctx.lineTo(-s * 1.4, s * 0.4); ctx.lineTo(-s * 1.4, -s * 0.4); ctx.closePath(); K.inkFill(ctx, flatC(col), 1.8);
    ctx.beginPath(); ctx.moveTo(-s * 1.3, -s * 0.42); ctx.lineTo(s * 0.7, -s * 0.42); ctx.quadraticCurveTo(s * 1.4, -s * 0.3, s * 1.8, 0); ctx.quadraticCurveTo(s * 1.4, s * 0.3, s * 0.7, s * 0.42); ctx.lineTo(-s * 1.3, s * 0.42); ctx.closePath(); K.inkFill(ctx, '#fff', 1.8);
    ctx.fillStyle = flatC(col); ctx.fillRect(s * 0.25, -s * 0.42, s * 0.45, s * 0.84); ctx.restore();
    if (ms.lock && !ms.lost) { const k = Math.min(1, ms.t / ms.life), r = (30 - 13 * k) * u; ctx.save(); ctx.translate(ms.tx, ms.ty); ctx.rotate(PI / 4 + k * 2); ctx.beginPath(); ctx.rect(-r / 2, -r / 2, r, r); ctx.restore(); ink(tick % 2 ? '#ff1f45' : '#ffd91a', 3.4, 1.8); }
  }
  ctx.restore();
}

// GV-3: black ball with a torn violet halo, and the hole it leaves behind
function blackHole(x, y, r, tick, k = 1) {
  K.glow(ctx, x, y, r * 2.4, '180,90,255', 0.8 * k);
  K.burstPath(ctx, x, y, r * 1.75, { n: 15, inner: 0.62, seed: tick, jag: 0.5 }); K.inkFill(ctx, '#7b3fd1', 2.6);
  K.burstPath(ctx, x, y, r * 1.35, { n: 12, inner: 0.72, seed: tick + 5, jag: 0.4 }); ctx.fillStyle = '#e3c4ff'; ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = K.INK; ctx.fill();
  ctx.save(); ctx.translate(x, y); ctx.rotate(-0.35); ctx.beginPath(); ctx.ellipse(0, 0, r * 1.9, r * 0.46, 0, 0.12 * PI, 0.88 * PI); ink('#fff', Math.max(2.4, r * 0.16), 1.8); ctx.restore();
  ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.4, r * 0.14, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
}
function drawOrbs() {
  if (!G.orbs.length && !G.wells.length) return;
  const u = UU(), tick = K.twos(G.realT); ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const w of G.wells) {
    if (!project(w.x, w.y, w.z)) continue;
    const x = PJ.x, y = PJ.y, k = w.t / w.life, R = Math.min(W, H) * 0.2 * (k < 0.85 ? easeOutBack(Math.min(1, k * 5)) : Math.max(0.02, (1 - k) / 0.15));
    // ink spirals and debris falling in
    for (let i = 0; i < 5; i++) { ctx.beginPath(); for (let j = 0; j <= 14; j++) { const q = j / 14, a = i / 5 * TAU + q * 2.6 - G.realT * 7, l = R * (1.75 - q * 1.35); ctx[j ? 'lineTo' : 'moveTo'](x + Math.cos(a) * l, y + Math.sin(a) * l * 0.8); } ink(i % 2 ? '#fff' : '#b46bff', 4 * u, 2); }
    ctx.beginPath(); for (let i = 0; i < 16; i++) { const q = (K.hash(i + w.seed) + G.realT * 1.6) % 1, a = K.hash(i * 3) * TAU + q * 2, l = R * (2.4 - q * 1.9); K.taperPath(ctx, x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a) * (l + 26 * u), y + Math.sin(a) * (l + 26 * u), 1, 7 * u * q); } K.inkFill(ctx, '#e3c4ff', 1.6);
    blackHole(x, y, R * 0.42, tick);
  }
  for (const o of G.orbs) { const k = Math.min(1, o.t / o.life); blackHole(o.x, o.y, (26 - 10 * k) * u * Math.min(1, k * 6 + 0.3), tick + (o.seed | 0)); }
  ctx.restore();
}
// RB-5: toothed blade with an ink swoosh
function drawDiscs() {
  if (!G.discs.length) return;
  const u = UU(); ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const d of G.discs) {
    const n = d.trail.length / 2, c = d.od ? '#ff3b62' : '#19d8d0', s = (d.ph === 'home' ? lerp(17, 30, Math.min(1, d.t / d.life)) : d.ph === 'out' ? lerp(32, 18, Math.min(1, d.t / d.life)) : 20) * u;
    if (n > 2) { ctx.beginPath(); for (let i = 1; i < n; i++) { const q = i / n; K.taperPath(ctx, d.trail[i * 2 - 2], d.trail[i * 2 - 1], d.trail[i * 2], d.trail[i * 2 + 1], s * 0.8 * (i - 1) / n, s * 0.8 * q); } K.inkFill(ctx, c, 2.2); }
    ctx.save(); ctx.translate(d.x, d.y); ctx.scale(1, 0.62); ctx.rotate(d.rot); ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * s * 0.78, Math.sin(a) * s * 0.78); ctx.lineTo(Math.cos(a + 0.12) * s * 1.18, Math.sin(a + 0.12) * s * 1.18); } ctx.closePath(); K.inkFill(ctx, '#f4fbff', 2.6);
    ctx.beginPath(); ctx.arc(0, 0, s * 0.52, 0, TAU); K.inkFill(ctx, c, 1.8); for (let i = 0; i < 3; i++) { ctx.rotate(TAU / 3); ctx.beginPath(); ctx.arc(s * 0.3, 0, s * 0.1, 0, TAU); ctx.fillStyle = K.INK; ctx.fill(); }
    ctx.restore();
  }
  ctx.restore();
}

// weapon-specific reticle parts: rail charge ring, arc / missile lock cone
function drawWeaponReticle(cx, cy) {
  const WP = weapon(), u = UU(), tick = K.twos(G.realT), fs = q => Math.round(q * Math.max(1, u * 0.9));
  if (WP.mode === 'charge') {
    const k = G.charge, c = G.odActive ? '#ff3b62' : '#2fc4ff';
    if (k > 0) {
      const r = lerp(76, 18, easeOutQ(k)) * u, rot = G.realT * (2 + k * 8);
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(cx, cy, r, rot + i * TAU / 3, rot + i * TAU / 3 + TAU / 6); ink(c, 3, 1.6); }
      ctx.beginPath(); ctx.arc(cx, cy, 36 * u, -PI / 2, -PI / 2 + TAU * k); ink(k >= 1 ? '#ffd91a' : c, 7, 2.2);
      ctx.beginPath(); for (let i = 0; i < 14; i++) { const a = i / 14 * TAU + K.hash(tick + i), r0 = (58 + 26 * K.hash(tick * 3 + i)) * u; K.taperPath(ctx, cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * (r0 + 24 * k * u), cy + Math.sin(a) * (r0 + 24 * k * u), 0.4, 5 * k * u); } K.inkFill(ctx, c, 1.4);
      K.tag(ctx, k >= 1 ? '가득 찼다 — 놓아!' : `충전 ${Math.round(k * 100)}%`, cx, cy - 58 * u, { size: fs(k >= 1 ? 17 : 13), col: k >= 1 ? K.INK : '#fff', bg: k >= 1 ? (tick % 2 ? '#ffd91a' : '#fff') : K.INK, edge: k >= 1 ? K.INK : c, align: 'center' });
    } else if (G.rl < 0 && G.ammo > 0) K.tag(ctx, '꾹 눌러 충전', cx, cy - 46 * u, { size: fs(12), col: '#fff', bg: K.INK, edge: c, align: 'center' });
  } else if (WP.fx === 'slug') {
    // spin-up gauge: six barrels turning around the crosshair
    if (G.spin > 0.02) {
      const k = G.spin, c = k >= 1 ? '#ff1f45' : '#ffb21a'; ctx.beginPath(); ctx.arc(cx, cy, 34 * u, -PI / 2, -PI / 2 + TAU * k); ink(c, 5, 1.8);
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + G.realT * (2 + 16 * k); ctx.beginPath(); ctx.arc(cx + Math.cos(a) * 34 * u, cy + Math.sin(a) * 34 * u, 4.6 * u, 0, TAU); K.inkFill(ctx, '#fff', 1.8); }
    } else if (G.rl < 0 && G.ammo > 0) K.tag(ctx, '꾹 누르면 회전', cx, cy - 46 * u, { size: fs(12), col: '#fff', bg: K.INK, edge: '#ffb21a', align: 'center' });
  } else if (WP.fx === 'orb' || WP.fx === 'disc') {
    const R = Math.min(W, H) * (WP.fx === 'orb' ? WP.radius : WP.lockR), c = G.odActive ? '#ff3b62' : WP.fx === 'orb' ? '#c9a0ff' : '#19d8d0', live = G.orbs.length || G.discs.length;
    ctx.setLineDash([10, 9]); ctx.lineDashOffset = -G.realT * 14; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.strokeStyle = K.INK; ctx.lineWidth = live ? 6 : 4; ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = live ? 3.4 : 2; ctx.stroke(); ctx.setLineDash([]);
    if (live) K.tag(ctx, WP.fx === 'orb' ? '끝까지 겨눠!' : '계속 겨눠! 돌아온다!', cx, cy + R + 18 * u, { size: fs(13), col: K.INK, bg: c, edge: K.INK, align: 'center' });
  } else if (WP.mode === 'arc' || WP.fx === 'missile') {
    const R = Math.min(W, H) * WP.lockR, c = G.odActive ? '#ff3b62' : WP.fx === 'missile' ? '#ff9a2e' : '#8f9bff';
    ctx.setLineDash([10, 9]); ctx.lineDashOffset = -G.realT * 14; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU);
    ctx.strokeStyle = K.INK; ctx.lineWidth = 4; ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
    if (WP.mode === 'arc') {
      const pt = arcEnd(); if (!pt) return;
      const [x, y] = pt, r = 30 * u; ctx.save(); ctx.translate(x, y); ctx.rotate(G.realT * 3); ctx.beginPath();
      for (let i = 0; i < 4; i++) { ctx.rotate(PI / 2); ctx.moveTo(r, -r * 0.35); ctx.lineTo(r, -r); ctx.lineTo(r * 0.35, -r); } ctx.restore(); ink(c, 3.6, 1.8);
      K.tag(ctx, '감전 중!', x + r + 10, y - r * 0.7, { size: fs(13), col: K.INK, bg: c, edge: K.INK });
    } else if (G.lock.tgt) drawLock(c, u, cx, cy);
  }
}
// seeker bracket: starts wide and loose on the target, closes in while the lock builds, snaps shut when it is ready
function drawLock(c, u, cx, cy) {
  const L = G.lock, T0 = L.tgt, k = L.t, on = L.on, tick = K.twos(G.realT);
  const x = T0.p ? T0.p.cx : T0.e.sx, y = T0.p ? T0.p.cy : T0.e.sy, r = lerp(78, 28, easeOutQ(k)) * u, col = on ? '#ff1f45' : c;
  ctx.save(); ctx.lineCap = 'butt';
  if (!on) { ctx.setLineDash([8, 7]); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.strokeStyle = K.INK; ctx.lineWidth = 3.4; ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = 1.6; ctx.stroke(); ctx.setLineDash([]); }
  ctx.translate(x, y);
  ctx.save(); ctx.rotate(on ? 0 : (1 - k) * PI * 0.75); ctx.beginPath();
  for (let i = 0; i < 4; i++) { ctx.rotate(PI / 2); ctx.moveTo(r, -r * 0.4); ctx.lineTo(r, -r); ctx.lineTo(r * 0.4, -r); } ctx.restore(); ink(col, on ? 5 : 3, 2);
  if (on) { ctx.beginPath(); for (let i = 0; i < 4; i++) spikeAt(i * PI / 2 + PI / 4, -r * (0.9 + 0.2 * (tick % 2)), 5 * u); K.inkFill(ctx, '#ffd91a', 1.6); }
  else { ctx.beginPath(); ctx.arc(0, 0, r * 0.62, -PI / 2, -PI / 2 + TAU * k); ink(col, 5, 1.8); }
  K.tag(ctx, on ? '락온!! 쏴라!' : `조준 중 ${Math.round(k * 100)}%`, 0, r + 20 * u, { size: Math.round((on ? 17 : 12) * Math.max(1, u * 0.9)), col: on ? '#fff' : K.INK, bg: on ? (tick % 2 ? '#ff1f45' : K.INK) : c, edge: K.INK, align: 'center' });
  ctx.restore();
}

function drawTexts() {
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const t of G.texts) {
    if (!project(t.x, t.y + t.t * t.vy, t.z)) continue;
    const k = t.t / t.life, size = t.size * 1.18 * K.popK(k);
    ctx.save(); ctx.translate(PJ.x, PJ.y); ctx.rotate(-0.06); ctx.font = `400 ${size}px ${/^[\d+ ]+$/.test(t.txt) ? K.F_EN : K.F_KR}`;
    ctx.strokeStyle = K.INK; ctx.lineWidth = Math.max(4, size * 0.26); ctx.strokeText(t.txt, 1.5, 2); ctx.strokeText(t.txt, 0, 0);
    ctx.fillStyle = t.color; ctx.fillText(t.txt, 0, 0); ctx.restore();
  }
  ctx.restore();
}

// enemies outside the picture: fat ink arrows on the rim
function drawIndicators() {
  ctx.save();
  const mx = 34, my = 90, tick = K.twos(G.realT);
  for (const e of G.enemies) {
    if (e.on) continue;
    const front = project(e.x, e.y, e.z);
    let dx = PJ.x - W / 2, dy = PJ.y - H / 2;
    if (!front) { dx = PJ.x; dy = -PJ.y; if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) dx = 1; }
    const ang = Math.atan2(dy, dx), hw = W / 2 - mx, hh = H / 2 - my;
    const sc = Math.min(hw / Math.abs(Math.cos(ang) || 1e-6), hh / Math.abs(Math.sin(ang) || 1e-6));
    const x = W / 2 + Math.cos(ang) * sc, y = H / 2 + Math.sin(ang) * sc, charging = e.state === 'charge' || e.state === 'rush', s = (e.T.boss ? 1.7 : charging ? 1.5 : 1.1) * (tick % 2 ? 1.08 : 1);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.beginPath(); ctx.moveTo(16 * s, 0); ctx.lineTo(-9 * s, -13 * s); ctx.lineTo(-3 * s, 0); ctx.lineTo(-9 * s, 13 * s); ctx.closePath();
    K.inkFill(ctx, charging ? '#ff1f45' : e.T.item ? '#7dff2e' : e.T.boss ? '#c9b4ff' : '#ffb21a', 3); ctx.restore();
    if (e.T.item) K.tag(ctx, '보급!', x - Math.cos(ang) * 38, y - Math.sin(ang) * 32, { size: 13, col: K.INK, bg: '#7dff2e', edge: K.INK, align: 'center' });
    if (charging) K.tag(ctx, '위험!', x - Math.cos(ang) * 38, y - Math.sin(ang) * 32, { size: 14, col: '#fff', bg: '#ff1f45', edge: K.INK, align: 'center' });
  }
  ctx.restore();
}

function drawCrosshair() {
  if (duelQuiet()) return;
  const cx = W / 2, cy = H / 2, tick = K.twos(G.realT);
  ctx.save();
  ctx.globalAlpha = 1 - scopeAmount();
  // find target under crosshair for lock-on
  let lock = null, best = 1e9;
  for (const e of G.enemies) {
    if (!e.on || e.state === 'spawn') continue;
    const d = Math.hypot(e.sx - cx, e.sy - cy);
    if (d < Math.max(28, e.sr * 1.3) && d < best) { best = d; lock = e; }
  }
  if (lock !== G.lockE) { G.lockE = lock; G.lockT = 0; if (lock) Sfx.ui(2400); }
  G.lockT += 1 / 60;

  const aim = G.aimBlend, red = !!lock || !!G.personLock, col = G.odActive ? '#ff3b62' : red ? '#ff1f45' : '#7dff2e', WPc = weapon();
  const spread = WPc.fx === 'pellet' ? lerp(WPc.spread, WPc.adsSpread, aim) * Math.min(W, H) / 400 + G.recoil * 6 : lerp(13, 6, aim) + G.recoil * 11 + G.bloom * lerp(1, 0.6, aim);
  // four fat wedges and a dot
  ctx.beginPath();
  for (let i = 0; i < 4; i++) { const a = i * PI / 2, c = Math.cos(a), n = Math.sin(a), l = red ? 15 : 13; K.taperPath(ctx, cx + c * spread, cy + n * spread, cx + c * (spread + l), cy + n * (spread + l), 2, red ? 8 : 6); }
  K.inkFill(ctx, col, 2);
  ctx.beginPath(); ctx.arc(cx, cy, 2.4, 0, TAU); K.inkFill(ctx, '#fff', 1.8);
  // outer ring in three brush strokes
  const R = lerp(46, 66, aim), rot = G.realT * 0.6;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(cx, cy, R, rot + i * TAU / 3, rot + i * TAU / 3 + TAU / 3 - 0.75); ink(red ? col : '#fff', 1.8, 1.4); }
  // aiming down the sight: a tighter comic panel
  if (aim > 0.05) {
    ctx.save(); ctx.globalAlpha *= aim; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    const sw = Math.min(W, H) * 0.42, sh = sw * 0.7; ctx.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(cx + sx * sw, cy + sy * (sh - 26)); ctx.lineTo(cx + sx * sw, cy + sy * sh); ctx.lineTo(cx + sx * (sw - 26), cy + sy * sh); }
    ctx.strokeStyle = K.INK; ctx.lineWidth = 8; ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.4; ctx.stroke();
    K.tag(ctx, `×${view.zoom.toFixed(1)}`, cx + sw, cy + sh + 16, { size: 13, col: K.INK, bg: '#fff', edge: K.INK, align: 'right', font: K.F_EN }); ctx.restore();
  }
  // hit marker: a burst for a head shot, a cross for the rest
  if (G.hitMarker > 0) {
    const k = G.hitMarker / 0.14, s = (G.hitCrit ? 26 : 17) + (1 - k) * 8; ctx.beginPath();
    for (let i = 0; i < 4; i++) { const a = PI / 4 + i * PI / 2; K.taperPath(ctx, cx + Math.cos(a) * s * 0.42, cy + Math.sin(a) * s * 0.42, cx + Math.cos(a) * s, cy + Math.sin(a) * s, (G.hitCrit ? 9 : 6) * k, 0.6); }
    K.inkFill(ctx, G.hitCrit ? '#ffd91a' : '#fff', 2);
  }
  // lock-on brackets
  if (lock) {
    const k = clamp(G.lockT * 5, 0, 1), r = Math.max(24, lock.sr * 1.35) * (1 + (1 - k) * 1.2) * (1 + 0.03 * (tick % 2));
    ctx.save(); ctx.translate(lock.sx, lock.sy); ctx.rotate((1 - k) * 1.5 + PI / 4); ctx.beginPath(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    for (let i = 0; i < 4; i++) { ctx.rotate(PI / 2); ctx.moveTo(r, -r * 0.35); ctx.lineTo(r, -r); ctx.lineTo(r * 0.65, -r); }
    ctx.restore(); ctx.strokeStyle = K.INK; ctx.lineWidth = 8; ctx.stroke(); ctx.strokeStyle = '#ff1f45'; ctx.lineWidth = 4; ctx.stroke();
    const lx = Math.min(lock.sx + r * 1.05 + 10, W - 92), ly = lock.sy - r * 0.6;
    K.tag(ctx, '조준!', lx, ly, { size: 14, col: '#fff', bg: '#ff1f45', edge: K.INK });
    K.tag(ctx, `${lock.sz.toFixed(0)}m · ${lock.shield > 0 ? '방벽 ' + Math.ceil(lock.shield / lock.maxShield * 100) : '체력 ' + Math.ceil(lock.hp / lock.maxHp * 100)}%`, lx - 4, ly + 21, { size: 11, col: K.INK, bg: K.PAPER, edge: K.INK });
  }
  drawWeaponReticle(cx, cy);
  drawReloadReticle(cx, cy);
  ctx.restore();
}

// reload progress around the crosshair, "loaded" pop, low ammo nag
function drawReloadReticle(cx, cy) {
  const WP = weapon(), tick = K.twos(G.realT), u = Math.max(1, UU() * 0.9);
  if (G.rl >= 0 && G.rl < RL.ready) {
    const p = Math.min(1, G.rl / RL.seat), R = 34, empty = G.rl < RL.seat;
    ctx.lineCap = 'butt';
    for (let i = 0; i < 12; i++) {
      const a = -PI / 2 + i / 12 * TAU + 0.07, on = i / 12 < p;
      ctx.beginPath(); ctx.arc(cx, cy, R, a, a + TAU / 12 - 0.14); ctx.strokeStyle = K.INK; ctx.lineWidth = 12; ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, R, a + 0.03, a + TAU / 12 - 0.17); ctx.strokeStyle = on ? (empty ? '#ffb21a' : '#7dff2e') : '#4a4258'; ctx.lineWidth = 7; ctx.stroke();
    }
    if (empty) K.tag(ctx, '장전 중' + '.'.repeat(1 + tick % 3), cx, cy + R + 24, { size: Math.round(14 * u), col: K.INK, bg: '#ffb21a', edge: K.INK, align: 'center' });
  } else if (G.rlFlash > 0) {
    const k = G.rlFlash; K.letter(ctx, '장전 완료!', cx, cy + 62, 26 * u * (k > 0.85 ? 1.3 : Math.min(1, k * 3)), { col: G.odActive ? '#ff3b62' : '#7dff2e', hot: '#fff', rot: -0.05 });
  } else if (!G.odActive && G.ammo <= Math.ceil(WP.mag * 0.25)) {
    const e = G.ammo === 0; if (!e || tick % 4) K.tag(ctx, e ? '총알 없음! 장전!' : `남은 탄 ${G.ammo}`, cx, cy + 62, { size: Math.round((e ? 16 : 13) * u), col: e ? '#fff' : K.INK, bg: e ? '#ff1f45' : '#ffb21a', edge: K.INK, align: 'center' });
  }
}

const scopeAmount = () => weapon().scope ? clamp((G.aimBlend - 0.35) / 0.5, 0, 1) : 0;
// sniper scope: a round comic panel; ink and focus lines outside it
function drawScope() {
  const a = scopeAmount(); if (a <= 0) return;
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.46, u = UU(), tick = K.twos(G.realT);
  const lock = !!(G.personLock || G.lockE), col = G.odActive || lock ? '#ff1f45' : '#7dff2e';
  const ready = clamp(1 - G.fireCd / (G.odActive ? weapon().cdOd : weapon().cd), 0, 1);
  ctx.save(); ctx.globalAlpha = a;
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(cx, cy, R, 0, TAU, true); ctx.fillStyle = K.INK; ctx.fill('evenodd');
  ctx.save(); ctx.clip('evenodd'); ctx.fillStyle = '#2d2440'; ctx.beginPath();
  for (let i = 0; i < 60; i++) { const an = (i + K.hash(i)) / 60 * TAU, q = 0.006 + 0.012 * K.hash(i + 7), r1 = Math.hypot(W, H); ctx.moveTo(cx + Math.cos(an) * R * (1.08 + 0.25 * K.hash(i + 3)), cy + Math.sin(an) * R * (1.08 + 0.25 * K.hash(i + 3))); ctx.lineTo(cx + Math.cos(an - q) * r1, cy + Math.sin(an - q) * r1); ctx.lineTo(cx + Math.cos(an + q) * r1, cy + Math.sin(an + q) * r1); }
  ctx.fill(); ctx.restore();
  // lens rim: ink, orange, ink, and a printed shadow inside
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.arc(cx + R * 0.05, cy + R * 0.06, R * 0.95, 0, TAU, true); ctx.fillStyle = K.screentone(ctx, 'rgba(11,9,18,.75)', 7, 0.3); ctx.fill('evenodd'); ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ink('#ff7a00', 6, 3.4);
  ctx.beginPath(); for (let i = 0; i < 36; i++) { const an = i / 36 * TAU, l = i % 3 === 0 ? 15 : 7; K.taperPath(ctx, cx + Math.cos(an) * (R - 7), cy + Math.sin(an) * (R - 7), cx + Math.cos(an) * (R - 7 - l), cy + Math.sin(an) * (R - 7 - l), i % 3 ? 2 : 4, 1); } ctx.fillStyle = K.INK; ctx.fill();
  // reticle: heavy outer posts, thin inner cross with a gap
  ctx.lineCap = 'butt'; ctx.beginPath();
  for (const [x, y] of [[-1, 0], [1, 0], [0, 1], [0, -1]]) { ctx.moveTo(cx + x * R * 0.58, cy + y * R * 0.58); ctx.lineTo(cx + x * 11, cy + y * 11); }
  ctx.strokeStyle = K.INK; ctx.lineWidth = 4.4; ctx.stroke(); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); for (const [x, y] of [[-1, 0], [1, 0], [0, 1]]) K.taperPath(ctx, cx + x * R * 0.98, cy + y * R * 0.98, cx + x * R * 0.56, cy + y * R * 0.56, 13, 4); K.inkFill(ctx, col, 2);
  ctx.beginPath(); for (let i = 1; i <= 4; i++) for (const [x, y] of [[-1, 0], [1, 0], [0, 1]]) { const d = R * 0.11 * i, X = cx + x * d, Y = cy + y * d, s = i % 2 ? 4 : 7; ctx.moveTo(X - y * s, Y - x * s); ctx.lineTo(X + y * s, Y + x * s); } ctx.strokeStyle = K.INK; ctx.lineWidth = 4.4; ctx.stroke(); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 2.4, 0, TAU); K.inkFill(ctx, '#fff', 1.6);
  // charge hexes converge on the centre when the capacitor is full
  const hr = lerp(R * 0.42, 24, ready); hexagon(cx, cy, hr, G.realT * (ready >= 1 ? 2 : 0.5)); ink(ready >= 1 ? (tick % 2 ? col : '#fff') : '#ffb21a', ready >= 1 ? 3 : 2, 1.6);
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.86, PI * 0.62, PI * (0.62 + 0.4 * ready) + 0.001); ink('#ffb21a', 7, 2.4);
  K.tag(ctx, ready >= 1 ? '발사 준비!' : `충전 ${Math.round(ready * 100)}%`, cx - R * 0.6, cy + R * 0.4, { size: Math.round(14 * u), col: K.INK, bg: ready >= 1 ? '#7dff2e' : '#ffb21a', edge: K.INK });
  K.tag(ctx, `×${view.zoom.toFixed(1)}`, cx - R * 0.6 - 3, cy + R * 0.4 + 24 * u, { size: Math.round(13 * u), col: '#fff', bg: K.INK, font: K.F_EN });
  if (lock) K.tag(ctx, G.lockHead ? '머리 조준!' : '조준!', cx + R * 0.62, cy + R * 0.4, { size: Math.round(16 * u), col: '#fff', bg: '#ff1f45', edge: K.INK, align: 'right' });
  ctx.restore();
}

const glowAt = (x, y, r, rgb, a) => K.glow(ctx, x, y, r, rgb, a);

// muzzle flash: every weapon has its own shape, all of them pointing down the line of fire
function drawMuzzle() {
  const z = G.mz;
  if (!z) return;
  const m = gun.out.muzzle, od = z.od, u = UU(), p = z.t / z.life, k = 1 - p, tick = z.n * 7 + Math.floor(z.t * 24);
  const c = { pulse: '60,230,110', lance: '20,220,160', rail: '40,150,255', pellet: '255,140,10', magnum: '255,110,10', missile: '255,120,20', slug: '255,120,20', orb: '160,80,255', disc: '30,215,210', musket: TWIN[G.hand] }[z.fx], rgb = od ? '255,31,69' : c || z.rgb.join(',');
  const dir = Math.atan2(H / 2 - m.y, W / 2 - m.x), D = Math.hypot(H / 2 - m.y, W / 2 - m.x), pop = (0.7 + 0.5 * easeOutQ(Math.min(1, p * 4))) * Math.min(1, k * 1.9), R0 = { pulse: 70, lance: 150, rail: 170, pellet: 160, magnum: 200, musket: 110, missile: 110, slug: 90, orb: 150, disc: 100 }[z.fx] || 70,
    S = clamp(D * 0.6 / (R0 * u), 0.42, 1), B = (od ? 1.2 : 1) * u * S;       // S: the flame never reaches the target, it stays at the barrel
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // rings travelling from the muzzle to the target, shrinking with distance
  const rings = (n, r, speed, w) => {
    for (let i = 0; i < n; i++) {
      const q = Math.min(1, p * speed - i * 0.16); if (q <= 0 || k < 0.08) continue;
      ctx.save(); ctx.translate(m.x + Math.cos(dir) * D * q * 0.75, m.y + Math.sin(dir) * D * q * 0.75); ctx.rotate(dir); ctx.scale(0.5, 1); hexagon(0, 0, r * u * S * (1 - q * 0.72) * (0.7 + p), z.rot); ctx.restore(); ink(flatC(rgb, 0.5), w * k * (1 - q * 0.5) * u, 1.8);
    }
  };
  // slivers of ink and light thrown out sideways
  const slivers = (n, r0, r1, w, col) => { ctx.beginPath(); for (let i = 0; i < n; i++) { const a = (i + K.hash(tick + i)) / n * TAU, s = 0.6 + 0.6 * K.hash(tick + i * 3); K.taperPath(ctx, m.x + Math.cos(a) * r0 * B * (0.6 + p), m.y + Math.sin(a) * r0 * B * (0.6 + p), m.x + Math.cos(a) * r1 * B * s * (0.6 + p), m.y + Math.sin(a) * r1 * B * s * (0.6 + p), w * k * u, 0.4); } K.inkFill(ctx, col, 1.8); };
  const q = z.fx === 'rail' ? 0.4 + 0.6 * z.k : 1, st = (r, o) => K.burst(ctx, m.x, m.y, r * B * pop * q, rgb, { seed: tick, dir, stretch: 1.7, ...o });
  // the light it throws: printed dots
  glowAt(m.x, m.y, R0 * q * u * S * 1.35 * (0.8 + p * 0.5), rgb, k * 0.9);
  if (z.fx === 'pulse') { st(58, { n: 8, inner: 0.36, stretch: 1.9, rot: (z.n % 2) * PI / 8 }); rings(1, 30, 2.2, 6); }
  else if (z.fx === 'slug') { slivers(5, 40, 100, 9, '#ffd91a'); st(74, { n: 9, inner: 0.36, stretch: 2.1, rot: (z.n % 3) * PI / 9, hot: '#ffd91a' }); }
  else if (z.fx === 'orb') { slivers(12, 150, 60, 9, '#e3c4ff'); st(84, { n: 12, inner: 0.5, stretch: 1.2 }); rings(3, 76, 1.6, 9); }
  else if (z.fx === 'disc') { slivers(12, 50, 130, 9, '#fff'); st(60, { n: 9, inner: 0.4, stretch: 2.2 }); rings(1, 60, 1.9, 7); }
  else if (z.fx === 'lance') { slivers(10, 60, 150, 11, '#fff'); st(92, { n: 10, inner: 0.34, stretch: 2.5 }); rings(2, 68, 1.7, 9); }
  else if (z.fx === 'rail') {
    slivers(12, 60, 170 * q, 12, '#fff'); st(98, { n: 11, inner: 0.4, stretch: 2.3 });
    for (let i = 0; i < 2 + 4 * q; i++) { const a = dir + (K.hash(tick + i) - 0.5) * 4.4, l = 125 * u * q * (0.6 + K.hash(tick * 2 + i)) * (0.4 + k); strokeBolt(boltPts(m.x, m.y, m.x + Math.cos(a) * l, m.y + Math.sin(a) * l, l * 0.28, 3), rgb, 1.7 * u * q * k + 0.3); }
    rings(2, 84 * q, 1.5, 10);
  } else if (z.fx === 'pellet') {
    slivers(14, 50, 150, 12, '#ffd91a'); st(112, { n: 14, inner: 0.5, stretch: 1.9, hot: '#ffd91a' });
    for (let i = 0; i < 7; i++) { const a = dir + Math.sin(z.rot * 11 + i * 3.1) * 0.75, l = D * (0.25 + 0.5 * ((i * 0.37 + z.rot) % 1)) * easeOutQ(p); hexagon(m.x + Math.cos(a) * l, m.y + Math.sin(a) * l, 11 * u * k + 1, z.rot + p * 9 + i); K.inkFill(ctx, i % 2 ? '#ffd91a' : '#fff', 1.8); }
    rings(1, 74, 1.6, 8);
  } else if (z.fx === 'magnum') {
    // a big ragged star, a tongue of fire towards the target, a wreath of smoke
    K.puffs(ctx, K.cloud(ctx, m.x, m.y, 100 * u * S * (0.7 + p * 0.7), z.n, p * 0.7, 9), '#fff', '#cbbfd6', 2.4);
    slivers(16, 70, 190, 15, '#ffd91a'); st(128, { n: 13, inner: 0.44, stretch: 2.4, hot: '#ffd91a' }); rings(2, 74, 1.7, 11);
  } else if (z.fx === 'musket') {
    // black powder: thick smoke, a star with long petals, and a second small one from the pan
    K.puffs(ctx, K.cloud(ctx, m.x + (G.hand ? -1 : 1) * 26 * u * p, m.y, 62 * u * S * (0.65 + p * 0.7), z.n, p * 0.9, 8), '#fff', '#cbbfd6', 2.4);
    slivers(12, 44, 130, 10, G.hand ? '#dff1ff' : '#ffd91a'); st(74, { n: 8, inner: 0.3, stretch: 2, rot: p * 0.7, hot: G.hand ? '#fff' : '#ffd91a' }); rings(2, 62, 1.8, 9);
  } else if (z.fx === 'missile') {
    K.puffs(ctx, K.cloud(ctx, m.x, m.y, 74 * u * S * (0.7 + p * 0.8), z.n, p * 0.6, 8), '#fff', '#cbbfd6', 2.2); st(66, { n: 10, hot: '#ffd91a' }); rings(2, 48, 1.8, 6);
  }
  ctx.restore();
}

// what a hit looks like on the target, per weapon (screen space; `delay` lets the tracer arrive first)
function impactFx(x, y, fx, od, k = 1, delay = 0) {
  embers(x, y, fx, od ? '255,70,90' : fx === 'musket' ? TWIN[G.hand] : fx === 'pulse' ? '255,220,90' : tracerRgb({ fx, rgb: [255, 170, 60] }));
  if (G.ifx.length > 26) G.ifx.shift();
  const life = { pulse: 0.24, lance: 0.5, rail: 0.65, pellet: 0.3, missile: 0.75, arc: 0.18, magnum: 0.6, musket: 0.5, slug: 0.18, disc: 0.42 }[fx] || 0.25;
  const n = { pulse: 7, lance: 14, rail: 18, pellet: 5, missile: 18, arc: 4, magnum: 20, musket: 16, slug: 4, disc: 14 }[fx] || 8;
  const sp = { pulse: 170, lance: 420, rail: 560, pellet: 190, missile: 460, arc: 160, magnum: 540, musket: 470, slug: 200, disc: 430 }[fx] || 170;
  G.ifx.push({ x, y, fx, k, t: -delay, life, rgb: od ? '255,31,69' : { lance: '20,220,160', rail: '40,150,255', pellet: '255,150,10', missile: '255,100,10', arc: '110,120,255', magnum: '255,120,10', musket: TWIN[G.hand], slug: '255,140,20', disc: '30,215,210' }[fx] || '60,230,110',
    rot: rand(0, TAU), bits: Array.from({ length: n }, () => [rand(0, TAU), sp * rand(0.3, 1), rand(0.6, 1)]) });
}
function drawImpacts() {
  if (!G.ifx.length) return;
  const u = UU();
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const f of G.ifx) {
    if (f.t < 0) continue;
    const p = f.t / f.life, k = 1 - p, e = easeOutQ(p), { x, y, rgb: c, fx } = f, q = fx === 'rail' ? 0.4 + 0.6 * f.k : 1, big = fx === 'rail' || fx === 'missile' || fx === 'lance' || fx === 'magnum' || fx === 'musket';
    const R = { pulse: 26, lance: 62, rail: 82, pellet: 17, missile: 78, arc: 20, magnum: 70, musket: 58, slug: 21, disc: 58 }[fx] * u * q, tick = Math.floor(f.rot * 50) + Math.floor(f.t * 14);
    if (fx === 'missile') {
      // comic explosion: rolling smoke, fire inside it, then only smoke
      K.puffs(ctx, K.cloud(ctx, x, y - 24 * u * p, R * (0.75 + 0.5 * e), f.rot, Math.max(0, p - 0.35) * 1.5, 9), '#fff4e2', '#a896b4', 2.6);
      const h = 1 - p * 1.8; if (h > 0) { K.puffs(ctx, K.cloud(ctx, x, y, R * 0.8 * (0.5 + 0.5 * e) * Math.min(1, h * 1.8), f.rot + 3, 0, 7), '#ffa31a', '#ff3a1a', 2.2); K.burst(ctx, x, y, R * 0.7 * h, '255,190,20', { seed: tick, n: 10, lw: 0.01, col: '#ffd91a' }); }
    }
    glowAt(x, y, R * (0.9 + 0.7 * e), c, k * 0.85);
    if (big && k > 0.1) { hexagon(x, y, R * (0.3 + 1.1 * e), f.rot); ink(flatC(c, 0.35), (big ? 8 : 3.6) * k * u, big ? 2.4 : 1.6); }
    if (fx !== 'missile' && p < 0.6) K.burst(ctx, x, y, R * (big ? 0.95 : 0.9) * (0.55 + 0.6 * e) * Math.min(1, (0.6 - p) * 4), c, { seed: tick, n: big ? 13 : 8, inner: big ? 0.42 : 0.5, lw: big ? 3.4 : 2 });
    if (fx === 'rail' && p < 0.7) for (let i = 0; i < 4; i++) { const a = rand(0, TAU), l = R * rand(0.6, 1.4); strokeBolt(boltPts(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, l * 0.3, 2), c, 1.4 * u * k + 0.2); }
    // slivers: fly out, drag, fall
    ctx.beginPath();
    for (const [a, v, w] of f.bits) {
      const d0 = v * u * q * (1 - Math.exp(-5 * f.t)) / 5, d1 = v * u * q * (1 - Math.exp(-5 * Math.max(0, f.t - 0.045 * w))) / 5, g = 260 * u * f.t * f.t;
      K.taperPath(ctx, x + Math.cos(a) * d1, y + Math.sin(a) * d1 + g * 0.8, x + Math.cos(a) * d0, y + Math.sin(a) * d0 + g, 0.4, (big ? 6 : 4) * w * k * u);
    }
    K.inkFill(ctx, flatC(c, 0.45), 1.6);
  }
  ctx.restore();
}

// manga focus lines after a heavy shot; the middle stays clear
function drawSpeedLines() {
  if (G.speed <= 0.02) return;
  K.focusLines(ctx, W, H, { k: Math.min(1, G.speed), seed: K.twos(G.realT), r0: 0.6 });
}

function drawSteam() {
  if (!G.steam || !G.steam.length) return;
  ctx.save(); K.puffs(ctx, G.steam.map(s => { const k = s.t / s.life; return [s.x + s.vx * s.t, s.y + s.vy * s.t, s.r * 0.6 * (1 + k * 1.6) * Math.min(1, (1 - k) * 1.8)]; }), '#fff', '#cbc4dc', 2); ctx.restore();
}

function drawScreenFx() {
  const tick = K.twos(G.realT);
  // full-screen flash: one flat sheet of colour for an instant, then dots
  if (G.flash > 0) {
    const c = G.flashRGB.join(','); ctx.fillStyle = `rgba(${c},${Math.min(0.42, G.flash * 0.45)})`; ctx.fillRect(0, 0, W, H);
    if (G.flash > 0.12) edgeDots(flatC(c), G.flash);
  }
  // hurt: red dots and ink wedges closing in from the edge
  if (G.hurtFlash > 0) {
    edgeDots('#ff1f45', G.hurtFlash * 1.2);
    K.focusLines(ctx, W, H, { k: Math.min(1, G.hurtFlash * 1.2), seed: tick, n: 30, r0: 0.66, w: 2.4, cols: [K.INK, '#ff1f45'] });
  }
  // visor cracks: ink lines with a white edge
  for (const c of G.cracks) {
    const a = c.t < c.life - 0.8 ? 1 : (c.life - c.t) / 0.8;
    ctx.save(); ctx.globalAlpha = a; ctx.lineJoin = 'miter'; ctx.lineCap = 'round'; ctx.beginPath();
    for (const s of c.segs) { ctx.moveTo(s[0][0], s[0][1]); for (let i = 1; i < s.length; i++) ctx.lineTo(s[i][0], s[i][1]); }
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = K.INK; ctx.lineWidth = 2.4; ctx.stroke();
    K.burst(ctx, c.x, c.y, 17, '255,255,255', { seed: c.x, n: 8, inner: 0.4, col: '#fff', hot: K.INK, lw: 2 }); ctx.restore();
  }
  // limit release: red and black focus lines, countdown lettering
  if (G.odActive) {
    edgeDots('#ff1f45', 0.5); K.focusLines(ctx, W, H, { k: 0.8, seed: tick, n: 40, r0: 0.74, cols: [K.INK, '#ff1f45'], w: 1.6 });
    K.letter(ctx, `한계 돌파 ${Math.max(0, G.odT).toFixed(1)}`, W / 2, H / 2 + Math.min(W, H) * 0.27, 26 * Math.max(1, UU() * 0.9), { col: tick % 2 ? '#ff1f45' : '#ff7a00', hot: '#ffd91a', rot: -0.04 });
  }
}

// ---------------- the comic page of the match (issue.js) and medals (medals.js) listen to what happens here
const issue = createIssue({
  grab(q) {
    const z = 460 / Math.min(W, H), s = document.createElement('canvas'), w = s.width = Math.round(W * z), h = s.height = Math.round(H * z), c = s.getContext('2d'); c.fillStyle = '#ffb21a'; c.fillRect(0, 0, w, h); c.setTransform(z, 0, 0, z, 0, 0);
    try {
      if (G.sim) c.drawImage(bg, 0, 0, W, H);
      else { toon.redraw(); const v = toon.on ? toon.cv : cam, vw = toon.on ? W : v.videoWidth, vh = toon.on ? H : v.videoHeight, k = toon.on ? 1 : Math.max(W / vw, H / vh); if (vw) c.drawImage(v, W / 2 - vw * k / 2, H / 2 - vh * k / 2, vw * k, vh * k); }
      if (q.kind !== 'ko' || G.duel || !G.persons.length) c.drawImage(cv, 0, 0, W, H);          // the K.O. pillar of fire would hide the one who was hit: the page keeps the face and adds its own effects
    } catch (e) { return null; }
    return { cv: s, pw: w, ph: h, fx: clamp(q.x ?? W / 2, 0, W) * z, fy: clamp(q.y ?? H * 0.45, 0, H) * z };
  },
});
const medals = createMedals({ Sfx, setPaint: p => { if (gun.setPaint) gun.setPaint(p); }, quiet: () => G.mode === 'play' && (G.duel || G.rstate === 'fight' || G.kind === 'pve') });
const note = (k, o) => { if (!(k === 'hit' && G.cut)) issue.note(k, G.realT, o); };          // hits inside the smoke of a K.O. make poor pictures
const MODE_KR = () => (G.party ? '파티 대회' : G.hunt ? '혼자 결투' : G.duel ? '결투' : G.kind === 'versus' ? '1:1 대전' : G.kind === 'solo' ? (G.pass ? '폭탄 돌리기' : '원폰 모드') : CHAPTERS[G.ch].name);

// ---------------- finishing blow: a slanted comic panel cuts across the page with a close-up of the target
function startCut(x, y, r, txt) { G.cut = { t: 0, life: G.duel ? 1.15 : 1.4, x, y, r: Math.max(26, r || Math.min(W, H) * 0.12), txt, snap: null }; }
// copy the picture around the target before the overlays are drawn on it
function snapCut(camZ) {
  const c = G.cut; if (!c || c.snap) return;
  const s = document.createElement('canvas'), w = s.width = 480, h = s.height = 200, z = Math.max(h / (c.r * 2.6), w / W, h / H), q = s.getContext('2d');
  const X = clamp(c.x, w / z / 2, W - w / z / 2), Y = clamp(c.y, h / z / 2, H - h / z / 2);
  toon.redraw(); c.snap = s; q.fillStyle = '#ffb21a'; q.fillRect(0, 0, w, h); q.setTransform(z, 0, 0, z, w / 2 - X * z, h / 2 - Y * z);
  try {
    if (G.sim) q.drawImage(bg, 0, 0, W, H);
    else { const v = toon.on ? toon.cv : cam, vw = toon.on ? W : v.videoWidth, vh = toon.on ? H : v.videoHeight, k = (toon.on ? 1 : Math.max(W / vw, H / vh)) * camZ; if (vw) q.drawImage(v, W / 2 - vw * k / 2, H / 2 - vh * k / 2, vw * k, vh * k); }
    q.drawImage(cv, 0, 0, W, H);
  } catch (e) { /* no picture: the panel keeps its flat colour */ }
}
function drawCut() {
  const c = G.cut; if (!c) return;
  const k = c.t / c.life; if (k >= 1) { G.cut = null; return; }
  const inn = easeOutQ(clamp(c.t / 0.13, 0, 1)), out = clamp((k - 0.86) / 0.14, 0, 1) ** 2, land = W > H, h = H * (land ? 0.34 : 0.2), y = land ? H * 0.12 : H * 0.17, sl = h * 0.28, dx = (1 - inn) * -W * 1.2 + out * W * 1.2, u = UU(), tick = K.twos(G.realT);
  const quad = o => { ctx.beginPath(); ctx.moveTo(-30 + dx, y + sl - o); ctx.lineTo(W + 30 + dx, y - o); ctx.lineTo(W + 30 + dx, y + h - sl + o); ctx.lineTo(-30 + dx, y + h + o); ctx.closePath(); };
  ctx.save(); quad(11); ctx.fillStyle = K.INK; ctx.fill(); quad(6); ctx.fillStyle = '#fff'; ctx.fill(); quad(0); ctx.fillStyle = '#ff1f45'; ctx.fill();
  ctx.save(); ctx.clip(); ctx.translate(dx, 0);
  if (c.snap) { const z = Math.max(W / 480, h / 200) * (1.04 + 0.12 * k); ctx.drawImage(c.snap, W / 2 - 240 * z, y + h / 2 - 100 * z, 480 * z, 200 * z); }
  ctx.fillStyle = K.screentone(ctx, 'rgba(255,31,69,.75)', 8, 0.2); ctx.fillRect(0, y - 20, W, h + 40);
  ctx.save(); ctx.translate(0, y + h / 2 - H / 2); K.focusLines(ctx, W, H, { k: 1, seed: tick, n: 60, r0: 0.24, w: 1.3 }); ctx.restore();
  ctx.restore(); quad(0); ctx.strokeStyle = K.INK; ctx.lineWidth = 5; ctx.stroke();
  const p = c.t < 0.1 ? 0 : 1 + 0.6 * Math.max(0, 1 - (c.t - 0.1) / 0.12); if (p) K.letter(ctx, c.txt, W * 0.6 + dx + (K.hash(tick) - 0.5) * 5, y + h * 0.86, Math.min(W * 0.2, h * 0.62) * p, { col: '#ff1f45', hot: '#ffd91a', rot: -0.09 });
  ctx.restore();
}


// ================================================================ person modes (shoot real people through the camera)
// weapons. mode: how the trigger works (auto = hold to repeat, charge = hold then release, arc = continuous)
// fx: how a shot looks / resolves (pulse, lance, rail, pellet, arc, missile)
const WPN = {
  // Balance: with the same shaky hands every weapon needs about 6-7 seconds for 500 HP at 2-6 m. The numbers differ in
  // where a weapon shines (shotgun close, sniper far) and in what it asks for (aim, timing, tracking), not in total strength.
  rifle: { name: 'HX-02', kr: '돌격소총', mode: 'auto', fx: 'pulse', body: 21, head: 42, cd: 0.15, cdOd: 0.09, pveCd: 0.105, pveCdOd: 0.07, mag: 30, reload: 1.35,
    spread: 5, adsSpread: 1.5, zoom: 1.6, pveZoom: 1.75, pveDmg: 1, kick: 1, tracer: 0.15, rgb: [140, 255, 170] },
  sniper: { name: 'LX-09', kr: '저격소총', mode: 'auto', fx: 'lance', scope: true, body: 90, head: 180, cd: 0.95, cdOd: 0.55, pveCd: 0.7, pveCdOd: 0.4, mag: 5, reload: 1.6,
    spread: 16, adsSpread: 0, zoom: 2.5, pveZoom: 2.8, pveDmg: 7.5, kick: 1.9, tracer: 0.38, rgb: [140, 255, 200] },
  // hold to charge the rails, release to fire; damage grows with the charge and the slug pierces everything on the line
  rail: { name: 'VR-11', kr: '레일건', mode: 'charge', fx: 'rail', body: 35, head: 70, bodyMax: 130, headMax: 245, chargeT: 0.95,
    cd: 0.3, cdOd: 0.18, pveCd: 0.3, pveCdOd: 0.18, mag: 4, reload: 1.6, spread: 2, adsSpread: 0, zoom: 1.9, pveZoom: 2.1,
    pveDmg: 2, pveDmgMax: 9, kick: 2, tracer: 0.5, rgb: [90, 200, 255] },
  // 8 hex pellets in a cone: devastating up close
  shotgun: { name: 'SG-04', kr: '산탄총', mode: 'auto', fx: 'pellet', pellets: 8, body: 12, head: 17, cd: 0.62, cdOd: 0.38, pveCd: 0.55, pveCdOd: 0.33,
    mag: 6, reload: 1.5, spread: 58, adsSpread: 44, zoom: 1.3, pveZoom: 1.4, pveDmg: 0.8, kick: 1.8, tracer: 0.17, rgb: [255, 190, 70] },
  // lightning that finds the target by itself (anything near the crosshair) and chains to neighbours
  arc: { name: 'AC-7', kr: '번개 방사기', mode: 'arc', fx: 'arc', tick: 0.1, body: 9, head: 12, mag: 50, reload: 1.4, lockR: 0.17, chain: 2,
    cd: 0.1, cdOd: 0.06, pveCd: 0.1, pveCdOd: 0.06, spread: 0, adsSpread: 0, zoom: 1.3, pveZoom: 1.4, pveDmg: 0.75, kick: 0.12, tracer: 0, rgb: [160, 170, 255] },
  // micro-missiles: hold a target in the circle for lockT seconds and they home in; without a lock they fly straight.
  // stepping out of the shooter's view shakes them off
  swarm: { name: 'MX-6', kr: '유도 미사일', mode: 'auto', fx: 'missile', body: 50, head: 50, cd: 0.38, cdOd: 0.22, pveCd: 0.32, pveCdOd: 0.2,
    mag: 6, reload: 1.7, flight: 0.6, lockR: 0.2, lockT: 0.7, spread: 4, adsSpread: 2, zoom: 1.4, pveZoom: 1.6, pveDmg: 4, kick: 1.1, tracer: 0, rgb: [255, 150, 70] },
  // rotary cannon: the barrels need spinT seconds to come up to speed (cdSlow -> cd) and spin down again when released
  gatling: { name: 'TY-20', kr: '회전포', mode: 'auto', fx: 'slug', body: 12, head: 20, cd: 0.068, cdOd: 0.05, cdSlow: 0.3, spinT: 1.1, pveCd: 0.062, pveCdOd: 0.045, mag: 90, reload: 2.3,
    spread: 17, adsSpread: 11, zoom: 1.25, pveZoom: 1.35, pveDmg: 0.7, kick: 0.62, tracer: 0.13, rgb: [255, 90, 60] },
  // slow singularity that bursts wherever the crosshair is when it arrives; the nearer the centre the harder it hits
  gravity: { name: 'GV-3', kr: '중력포', mode: 'auto', fx: 'orb', body: 110, head: 110, edge: 40, radius: 0.2, flight: 0.75, cd: 1.05, cdOd: 0.6, pveCd: 1, pveCdOd: 0.6,
    mag: 3, reload: 1.8, spread: 0, adsSpread: 0, zoom: 1.4, pveZoom: 1.5, pveDmg: 8, kick: 1.5, tracer: 0, rgb: [190, 110, 255] },
  // saw blade: cuts on the way out and again on the way back if you keep the target near the crosshair; ricochets between aliens
  disc: { name: 'RB-5', kr: '톱날 발사기', mode: 'auto', fx: 'disc', body: 42, head: 75, back: 42, flight: 0.24, bounce: 4, lockR: 0.16, cd: 0.62, cdOd: 0.36, pveCd: 0.55, pveCdOd: 0.32,
    mag: 6, reload: 1.6, spread: 0, adsSpread: 0, zoom: 1.5, pveZoom: 1.6, pveDmg: 2.8, kick: 1.2, tracer: 0, rgb: [70, 235, 235] },
  // the duel's six-shooter: a calm single shot goes exactly where it points, fanning the hammer (holding) makes every
  // next shot wander further (bloom: pixels per shot, fades within a second)
  revolver: { name: 'RV-6', kr: '리볼버', mode: 'auto', fx: 'magnum', body: 65, head: 140, bloom: 24, cd: 0.36, cdOd: 0.24, pveCd: 0.34, pveCdOd: 0.22, mag: 6, reload: 1.9,
    spread: 2, adsSpread: 0, zoom: 1.6, pveZoom: 1.75, pveDmg: 4.4, kick: 1.6, tracer: 0.22, rgb: [255, 176, 64], shot: { life: 0.2, shake: 2.3, punch: 0.9, speed: 0.6, flash: 0.08, stop: 0.02 } },
  // two flintlock muskets: right, left in quick succession (cd), then a breath (gap) before the next pair
  musket: { name: 'DM-2', kr: '쌍권총', mode: 'auto', fx: 'musket', body: 52, head: 100, cd: 0.17, cdOd: 0.12, gap: 0.56, gapOd: 0.3, pveCd: 0.17, pveCdOd: 0.12, mag: 8, reload: 2,
    spread: 10, adsSpread: 3, zoom: 1.4, pveZoom: 1.5, pveDmg: 3.6, kick: 1.2, tracer: 0.21, rgb: [255, 176, 64] },
};
const WPN_IDS = Object.keys(WPN);
const wpnOf = w => (Object.prototype.hasOwnProperty.call(WPN, w) ? WPN[w] : WPN.rifle);
// biggest single hit any weapon can deal (x2 in LIMIT) — the victim clamps incoming damage to this
const MAX_HIT = 2 * Math.max(...Object.values(WPN).map(w => Math.max(w.headMax || 0, w.head * (w.pellets || 1))));
// RV-6 in a duel: one hit decides, both players always carry it
const REV = { name: 'RV-6', kr: '리볼버', mode: 'auto', fx: 'magnum', body: 100, head: 100, cd: 0.36, cdOd: 0.36, pveCd: 0.36, pveCdOd: 0.36, mag: 6, reload: 1.9,
  spread: 0, adsSpread: 0, zoom: 1, pveZoom: 1, pveDmg: 5, kick: 2, tracer: 0.24, rgb: [255, 176, 64] };
const weapon = () => (G.duel ? REV : G.rw || wpnOf(G.weapon));
// surprise rules (1:1 only, both players alike): R is the rule of the current round, null in normal matches
let R = null;
function setRuleWeapon(id) {
  const r = R, w = id || (r && r.wid) || ''; if (!r || !(w || r.mag || r.reload)) { if (G.rw) { G.rw = null; G.rwid = ''; gun.setKind(G.weapon); } return; }
  const base = wpnOf(w || G.weapon); stopWeaponLoops();
  G.rwid = w || G.weapon; G.rw = { ...base, mag: r.mag || base.mag, reload: base.reload * (r.reload || 1) };
  gun.setKind(G.rwid); G.ammo = G.rw.mag; G.rl = -1; G.autoRl = 0; G.fireCd = 0.25; G.lock = newLock(); G.missiles = []; G.orbs = []; G.discs = [];
}
function setRule(m) {
  R = m ? readRule(m, WPN_IDS) : null; hideDraw();
  setRuleWeapon('');
}
function ruleFight() {
  if (!R) return;
  if (R.od) { G.od = 100; activateOd(); G.odT = G.odMax = 999; }
  if (R.bomb) { R.gotAt = R.t0 = performance.now(); bombNews(); alertText(bombMine() ? '네가 폭탄!!' : '상대가 폭탄!', bombMine() ? '#ff2050' : '#7dff2e'); }
}
const bombMine = () => !!(R && R.bomb && R.holder === me());
function bombNews() {
  const mine = bombMine(); setMission(mine ? '폭탄이다! 맞혀서 넘겨라!' : '도망쳐! 맞으면 폭탄이 온다!', mine);
  if (mine) { Sfx.alarm(1); vib([60, 40, 60]); G.flash = 0.35; G.flashRGB = [255, 90, 20]; }
}
function bombTo(who) { R.holder = who; R.gotAt = performance.now(); R.passes++; Sfx.interrupt(); bombNews(); }
function ruleUpdate(dt) {
  if (!R || G.rstate !== 'fight') return;
  const now = performance.now();
  if (R.id === 'ammo' && G.ammo < weapon().mag) { G.ammo = weapon().mag; G.autoRl = 0; }
  if (R.od) { G.odT = Math.max(G.odT, 50); G.od = 100; }
  if (R.every) { const i = Math.min(R.order.length - 1, Math.floor((PV.roundTime - G.left) / R.every)); if (R.order[i] !== G.rwid) { setRuleWeapon(R.order[i]); alertText(wpnOf(G.rwid).kr + '!', '#ff7ad1'); Sfx.reload(); boom(W * 0.5, H * 0.62, '착!', 60, { col: '#ff7ad1' }); } }
  if (R.bomb) {
    const el = now - R.t0, heat = clamp(el / R.fuse, 0, 1); R.heat = heat;
    R.tick = (R.tick || 0) - dt; if (R.tick <= 0) { R.tick = lerp(0.85, 0.16, heat ** 1.6) * rand(0.85, 1.15); Sfx.ui(bombMine() ? 1250 : 820); }
    if (el > R.fuse && net.isHost) hostRoundEnd(R.holder === 'host' ? 'guest' : 'host', 'bomb');
  }
}
function drawRuleOver() {
  if (G.pass && G.kind === 'solo' && G.rstate === 'fight' && !(G.pass.wait > 0)) drawBomb(ctx, W * 0.5, H * 0.3, 34 * UU(), clamp(G.pass.t / G.pass.fuse, 0, 1) ** 2, G.realT);
  if (!R || G.kind !== 'versus' || !R.bomb || G.rstate !== 'fight') return;
  const mine = bombMine(), u = UU(), foe = G.persons[0];
  if (mine) { drawBomb(ctx, W * 0.5, H * 0.3, 34 * u, R.heat || 0, G.realT); K.tag(ctx, '맞혀서 넘겨라!', W * 0.5, H * 0.3 + 62 * u, { size: Math.round(16 * u), col: '#fff', bg: '#ff1f45', edge: K.INK, align: 'center' }); }
  else if (foe) drawBomb(ctx, foe.cx, foe.cy, clamp(foe.sw * 0.36, 14, 70), R.heat || 0, G.realT);
}
const PV = { hp: 500, roundTime: 90, barrierDur: 2.5, barrierCd: 12, odDur: 6, winsNeeded: 2 };
const net = new Net({ open: onNetOpen, data: onNetData, close: onNetClose, error: onNetError });
const me = () => (net.isHost ? 'host' : 'guest');
const other = () => (net.isHost ? 'guest' : 'host');

const LIMBS = [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]];
const BONES = [[11, 12], [11, 23], [12, 24], [23, 24], ...LIMBS];
const JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
// ---- person tracking
// The detector runs ~15-25 times a second and sometimes misses a frame or two. Each person is kept as a
// track: matched to new detections by torso position, held for a short while when a detection is missed,
// moved forward with its measured velocity between detections, and smoothed on screen.
const TRK = { list: [], nextId: 1, lastT: -1 };
const TRACK_HOLD = 620;     // ms a person survives without being detected
const TRACK_PREDICT = 140;  // ms of motion extrapolation at most
function poseCenter(lm) {
  let x = 0, y = 0;
  for (const i of [11, 12, 23, 24]) { x += lm[i].x; y += lm[i].y; }
  return { x: x / 4, y: y / 4 };
}
const poseScale = lm => Math.max(0.04, Math.hypot(lm[11].x - lm[12].x, lm[11].y - lm[12].y), Math.hypot(lm[11].x - lm[23].x, lm[11].y - lm[23].y) * 0.6);
function ingestPoses(st) {
  const dets = st.poses.map(lm => ({ lm, c: poseCenter(lm), s: poseScale(lm) }));
  const pairs = [];
  for (const tr of TRK.list) dets.forEach((d, j) => pairs.push([Math.hypot(tr.c.x - d.c.x, tr.c.y - d.c.y) / Math.max(tr.s, d.s), tr, j]));
  pairs.sort((a, b) => a[0] - b[0]);
  const doneT = new Set(), doneD = new Set();
  for (const [dist, tr, j] of pairs) {
    if (dist > 1.8 || doneT.has(tr) || doneD.has(j)) continue;
    doneT.add(tr); doneD.add(j);
    const d = dets[j], dtm = clamp(st.t - tr.last, 16, 400);
    d.lm.forEach((l, i) => {
      const r = tr.raw[i], v = l.visibility ?? 1;
      const vx = (l.x - r.x) / dtm, vy = (l.y - r.y) / dtm;
      const fast = Math.hypot(vx, vy) > 0.004;                   // > 4 screen-widths a second = detector glitch
      tr.vel[i].x = fast ? 0 : lerp(tr.vel[i].x, vx, 0.55);
      tr.vel[i].y = fast ? 0 : lerp(tr.vel[i].y, vy, 0.55);
      r.x = l.x; r.y = l.y;
      tr.vis[i] = v > tr.vis[i] ? lerp(tr.vis[i], v, 0.7) : lerp(tr.vis[i], v, 0.3);   // quick to show, slow to drop
    });
    tr.c = d.c; tr.s = d.s; tr.last = st.t; tr.hits++;
  }
  dets.forEach((d, j) => {
    if (doneD.has(j)) return;
    TRK.list.push({ id: TRK.nextId++, raw: d.lm.map(l => ({ x: l.x, y: l.y })), vel: d.lm.map(() => ({ x: 0, y: 0 })),
      vis: d.lm.map(l => l.visibility ?? 1), c: d.c, s: d.s, last: st.t, born: st.t, hits: 1, disp: null });
  });
}
function resetTracks() { TRK.list = []; TRK.lastT = -1; G.persons = []; G.personLock = null; G.lockId = 0; }

function updatePersons(dt, ox, oy, zoom) {
  const now = performance.now();
  const fake = !!window.__fakePoses;
  const st = fake ? { t: now, poses: window.__fakePoses, vw: 1280, vh: 720 } : detectPose(cam, now);
  if (st.vw && st.t !== TRK.lastT) { TRK.lastT = st.t; ingestPoses(st); }
  TRK.list = TRK.list.filter(tr => now - tr.last < TRACK_HOLD);
  if (!st.vw || !TRK.list.length) { G.persons = []; G.personLock = null; G.lockId = 0; return; }
  const s = Math.max(W / st.vw, H / st.vh) * zoom;
  const k = 1 - Math.exp(-24 * dt);
  const persons = [];
  for (const tr of TRK.list) {
    // a brand-new track has to be seen twice (filters one-frame false positives), unless it is the only one
    if (tr.hits < 2 && !fake && TRK.list.length > 1) continue;
    const ahead = Math.min(now - tr.last, TRACK_PREDICT) * 0.85;
    const pts = tr.raw.map((r, i) => {
      const nx = r.x + tr.vel[i].x * ahead, ny = r.y + tr.vel[i].y * ahead;
      return { x: W / 2 + ox + (nx - 0.5) * st.vw * s, y: H / 2 + oy + (ny - 0.5) * st.vh * s, v: tr.vis[i] };
    });
    if (tr.disp && tr.disp.length === pts.length) {
      for (let i = 0; i < pts.length; i++) {
        const q = tr.disp[i], jump = Math.hypot(pts[i].x - q.x, pts[i].y - q.y);
        const kk = jump > Math.min(W, H) * 0.25 ? 1 : k;               // snap on big jumps, smooth small jitter
        pts[i].x = lerp(q.x, pts[i].x, kk); pts[i].y = lerp(q.y, pts[i].y, kk);
      }
    }
    tr.disp = pts;
    const p = buildPerson(pts, persons.length);
    p.id = tr.id;
    p.alpha = 1 - clamp((now - tr.last - 200) / (TRACK_HOLD - 200), 0, 1);
    persons.push(p);
  }
  G.persons = persons;
  const h = hitPerson(W / 2, H / 2);
  G.personLock = h ? h.p : null; G.lockHead = !!(h && h.head); G.lockId = h ? h.p.id : 0;
}

function buildPerson(pts, idx) {
  const d = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  const sw = Math.max(d(11, 12), d(11, 23) * 0.55, 16);
  const hx = (pts[0].x * 2 + pts[7].x + pts[8].x) / 4, hy = (pts[0].y * 2 + pts[7].y + pts[8].y) / 4 - sw * 0.06;
  const hr = Math.max(d(7, 8) * 0.72, sw * 0.34, 10);
  const torso = [pts[11], pts[12], pts[24], pts[23]];
  const limbs = LIMBS.filter(([a, b]) => pts[a].v > 0.35 && pts[b].v > 0.35);
  const neck = [{ x: (pts[11].x + pts[12].x) / 2, y: (pts[11].y + pts[12].y) / 2 }, { x: hx, y: hy }];
  let x0 = hx - hr, x1 = hx + hr, y0 = hy - hr, y1 = hy + hr;
  const grow = q => { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); };
  torso.forEach(grow);
  for (const [a, b] of limbs) { grow(pts[a]); grow(pts[b]); }
  const pad = sw * 0.18;
  const cx = (torso[0].x + torso[1].x + torso[2].x + torso[3].x) / 4;
  const cy = (torso[0].y + torso[1].y + torso[2].y + torso[3].y) / 4;
  return { idx, pts, sw, head: { x: hx, y: hy, r: hr }, torso, limbs, neck, limbW: sw * 0.2,
    box: { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad }, cx, cy };
}

function segDist(px, py, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1;
  const t = clamp(((px - a.x) * vx + (py - a.y) * vy) / l2, 0, 1);
  return Math.hypot(px - (a.x + vx * t), py - (a.y + vy * t));
}
function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y || 1e-6) + a.x) inside = !inside;
  }
  return inside;
}
function hitPerson(x, y) {
  let body = null;
  for (const p of G.persons) {
    // a little forgiveness everywhere, a bit more on the person already locked (sticky aim)
    const g = (p.id && p.id === G.lockId ? 1.3 : 1.12) * (p.alpha < 1 ? 1.1 : 1);
    if (Math.hypot(x - p.head.x, y - p.head.y) < p.head.r * g + 4) return { p, head: true, x, y };
    if (body) continue;
    const t = p.torso, lw = p.limbW * g;
    const onTorso = inPoly(x, y, t) || [[0, 1], [1, 2], [2, 3], [3, 0]].some(([a, b]) => segDist(x, y, t[a], t[b]) < lw * 0.6);
    if (onTorso || segDist(x, y, p.neck[0], p.neck[1]) < lw * 1.1 || p.limbs.some(([a, b]) => segDist(x, y, p.pts[a], p.pts[b]) < lw)) body = { p, head: false, x, y };
  }
  return body;
}

function personShot(tx, ty, od, k = 1) {
  shotFx(od, k);
  const m = muzzleNow();
  const h = hitPerson(tx, ty);
  const WP = weapon();
  pushTracer(m.x, m.y, tx, ty, od, !!h, k);
  if (!h) return;
  const base = WP.fx === 'rail' ? (h.head ? lerp(WP.head, WP.headMax, k) : lerp(WP.body, WP.bodyMax, k)) : (h.head ? WP.head : WP.body);
  personDamage(h, Math.round(base * (od ? 2 : 1)), tx, ty, { big: WP.fx === 'rail' && k > 0.9, quiet: WP.fx === 'slug', rgb: WP.fx === 'slug' ? '255,170,80' : null });
}
// apply one damage event to a tracked person (o.quiet: rapid arc ticks, o.tag: extra label, o.blast: missile)
function personDamage(h, dmg, tx, ty, o = {}) {
  const wp = unproject(tx, ty, 5);
  G.lastHit = { x: tx, y: ty };
  if (G.kind === 'versus' && G.foe.barrier) { blockedFx(); return; }
  if (G.kind === 'solo' && G.foe.hp <= 0) return; // target rebooting
  if (R && G.kind === 'versus') {
    if (R.bomb) {
      if (!bombMine() || performance.now() - R.gotAt < 1500) { if (!o.quiet) sparks(wp, '200,200,220', 5, 2.5); return; }
      hitPersonFx(h, tx, ty, false); G.hits++; note('pass', { x: tx, y: ty }); boom(tx, ty - 40, '넘겼다!!', 64, { col: '#7dff2e', hot: '#fff', life: 0.8 }); Sfx.hit(true); net.send({ t: 'bomb', to: other() }); bombTo(other()); return;
    }
    if (R.id === 'head' && !h.head) { if (!(G.realT - (G.denyT ?? -9) < 0.5)) { G.denyT = G.realT; addText(wp.x, wp.y + 0.25, wp.z, '머리만!', '#ffd91a', 20, 0.6, 0.4); Sfx.shield(); } return; }
    if (R.dmg && !o.nade) dmg = Math.round(dmg * R.dmg);
    if (R.heal && G.hp > 0) { G.hp = Math.min(G.maxHp, G.hp + dmg * R.heal); net.send({ t: 'hp', hp: G.hp }); if (!o.quiet) addText(wp.x, wp.y - 0.2, wp.z, '+' + Math.round(dmg * R.heal), '#7dff2e', 20, 0.8, 0.5); }
  }
  hitPersonFx(h, tx, ty, !!o.quiet);
  if (!o.nade) G.hits++; if (h.head) G.heads++;
  note(h.head ? 'head' : 'hit', h.p ? { x: h.p.cx, y: h.p.head.y + h.p.head.r * 1.3 } : { x: tx, y: ty });
  medals.add('first'); medals.add('hit500'); if (h.head) { medals.add('head50'); if (h.p && h.p.head.r < Math.min(W, H) * 0.028) medals.add('far'); } if (!G.duel && !o.nade) medals.collect('guns9', G.rwid || G.weapon); if (G.combo >= 29) medals.add('streak30');
  if (!o.quiet || Math.random() < 0.3) addCombo();
  gainOd((h.head ? 5 : 3) * (o.quiet ? 0.3 : 1));
  G.hitMarker = 0.14; G.hitCrit = h.head;
  if (o.quiet) {
    sparks(wp, o.rgb || '180,190,255', 4, 2.5);
    if (Math.random() < 0.45) addText(wp.x + rand(-0.15, 0.15), wp.y + 0.2, wp.z, String(dmg), h.head ? '#ffcf3a' : '#c8d0ff', 15, 0.45, 0.6);
    vib(4);
  } else {
    sparks(wp, h.head ? '255,230,120' : '200,240,255', h.head ? 18 : 10, 3.2);
    G.rings.push({ x: wp.x, y: wp.y, z: wp.z, r0: 0.05, r1: h.head ? 0.7 : 0.45, t: 0, life: 0.3, rgb: h.head ? '255,200,60' : '160,255,200', w: 2.5, hex: true, rot: rand(0, TAU) });
    if (o.big) G.rings.push({ x: wp.x, y: wp.y, z: wp.z, r0: 0.1, r1: 1.6, t: 0, life: 0.5, rgb: '120,210,255', w: 5, hex: true, rot: rand(0, TAU) });
    addText(wp.x + rand(-0.1, 0.1), wp.y + 0.25, wp.z, (h.head ? '헤드샷 ' : '') + dmg + (o.tag ? ' ' + o.tag : ''), h.head ? '#ffcf3a' : '#ffffff', h.head || o.big ? 28 : 22, 0.7, 0.45);
    if (h.head || o.big || dmg >= 60) boom(tx - W * 0.24, ty - H * 0.09, h.head ? '퍼억!!' : '퍽!', h.head ? 50 : 40, { col: h.head ? '#ffd91a' : '#fff', hot: h.head ? '#fff' : null, life: 0.45 });
    Sfx.hit(h.head); vib(h.head ? 20 : 8);
  }
  G.dmgTotal += dmg; G.score += Math.round(dmg * (1 + G.combo * 0.03));
  if (G.kind === 'solo') {
    G.foe.hp = Math.max(0, G.foe.hp - dmg);
    if (G.foe.hp <= 0 && G.pass) { G.kos++; personKO(tx, ty); passKO(); } else if (G.foe.hp <= 0) { G.kos++; G.rebootT = 1.8; personKO(tx, ty); alertText('표적 다운!', '#ff2050'); if (G.arc.on) G.arc.tgt = null; }
  } else {
    G.foe.hp = Math.max(0, G.foe.hp - dmg); // optimistic; the victim's phone is authoritative
    net.send({ t: 'hit', dmg, head: h.head });
  }
}

function blockedFx() {
  const p = G.lastHit || { x: W / 2, y: H / 2 };
  const wp = unproject(p.x, p.y, 5);
  G.rings.push({ x: wp.x, y: wp.y, z: wp.z, r0: 0.05, r1: 1.1, t: 0, life: 0.5, rgb: '255,160,40', w: 3, hex: true, rot: rand(0, TAU) });
  sparks(wp, '255,170,60', 10, 3);
  if (!G.blockTxtT || G.realT - G.blockTxtT > 0.4) { addText(wp.x, wp.y + 0.3, wp.z, '막혔다!', '#ffb21a', 22, 0.7, 0.4); G.blockTxtT = G.realT; }
  Sfx.shield();
}

function personKO(x, y) {
  // explode on the person nearest to the given screen point
  let best = null, bd = 1e9;
  for (const p of G.persons) { const d = Math.hypot(p.cx - x, p.cy - y); if (d < bd) { bd = d; best = p; } }
  const c = unproject(best ? best.cx : x, best ? best.cy : y, 5);
  explosion({ x: c.x, y: c.y, z: c.z, T: { size: 0.45 }, type: 'boss' }, true);
  note('ko', { x: best ? best.cx : x, y: best ? best.head.y + best.head.r * 1.3 : y, wait: 0.02 });
  startCut(best ? best.head.x : x, best ? best.head.y : y, best ? best.head.r * 1.7 : 0, 'K.O.!!');
  Sfx.bigExplode(); vib([60, 30, 140]);
  G.slowmo = 1.1; G.hitstop = 0.12;
}

function versusHurt(dmg, head) {
  note('hurt', { w: head ? 1 : 0 });
  G.hurtFlash = Math.min(1, 0.45 + dmg / 120);
  G.shake = Math.max(G.shake, head ? 22 : 12);
  G.combo = 0; G.comboT = 0; D.combo.classList.remove('on');
  G.flash = 0.22; G.flashRGB = [255, 40, 60];
  boom((Math.random() < 0.5 ? 0.24 : 0.74) * W, H * 0.68, head ? '퍼어억!!' : dmg >= 30 ? '퍼억!' : '퍽!', head ? 74 : 48, { col: '#ff1f45', hot: '#fff' });
  Sfx.hurt(head); vib(head ? [50, 30, 80] : 40);
  body.classList.remove('glitch'); void body.offsetWidth; body.classList.add('glitch');
  if (head || dmg >= 50) { addCrack(rand(W * 0.2, W * 0.8), rand(H * 0.2, H * 0.6)); alertText(head ? '머리를 맞았다!!' : '맞았다!', '#ff2050'); }
}

function canShoot() {
  if (G.kind === 'pve') return !G.ended;
  return G.rstate === 'fight' && !G.menuOpen;
}

function activateBarrier() {
  if (G.kind !== 'versus' || G.duel || G.rstate !== 'fight' || G.bar.cd > 0 || G.bar.active) return;
  G.bar = { active: true, t: R && R.barDur || PV.barrierDur, cd: R && R.barCd || PV.barrierCd };
  Sfx.shieldBreak(); vib(30); boom(W * 0.5, H * 0.3, '지이잉!', 62, { col: '#ffc21a', hot: '#fff' });
  alertText('방벽 전개!', '#ffb21a');
  net.send({ t: 'st', hp: G.hp, od: G.odActive, bar: true });
}

function personUpdate(dt) {
  if (G.duel) { duelUpdate(dt); return; }
  if (G.bar.active) { G.bar.t -= dt; if (G.bar.t <= 0) { G.bar.active = false; net.send({ t: 'st', hp: G.hp, od: G.odActive, bar: false }); } }
  if (G.bar.cd > 0) G.bar.cd -= dt;
  if (G.kind === 'versus') {
    G.syncT -= dt;
    if (G.syncT <= 0) { G.syncT = 0.25; net.send({ t: 'st', hp: G.hp, od: G.odActive, bar: G.bar.active }); }
  }
  if (G.rstate === 'countdown') {
    const prev = Math.ceil(G.rT); G.rT -= dt; const cur = Math.ceil(G.rT);
    if (cur !== prev && cur > 0 && cur <= 3) { alertText(String(cur), '#ffffff'); Sfx.ui(880); }
    if (G.rT <= 0) {
      G.rstate = 'fight';
      G.left = freeSolo() ? 0 : PV.roundTime;
      alertText('싸워라!!', '#ff7a00'); Sfx.ui(1760); Sfx.explode(0.3);
      ruleFight();
    }
  } else if (G.rstate === 'fight') {
    G.left += freeSolo() ? dt : -dt; ruleUpdate(dt);
    if (G.kind === 'solo') {
      if (G.pass) passUpdate(dt);
      if (G.rebootT > 0) { G.rebootT -= dt; if (G.rebootT <= 0) { G.foe.hp = G.foe.max; G.nadeN = Math.max(G.nadeN, NADE_N); alertText('표적 부활!', '#3ce8ff'); Sfx.spawn(); } }
    } else if (G.left <= 0 && net.isHost) {
      G.left = 0;
      hostRoundEnd(G.hp > G.foe.hp ? me() : G.hp < G.foe.hp ? other() : 'draw', 'time');
    }
    const seen = G.persons.length > 0;
    if (G.pass && G.kind === 'solo') setMission(seen ? '쏴라! 맞은 사람이 다음 주인!' : '넘길 사람을 찾아라!', !seen); else if (!(R && R.bomb)) setMission(seen ? (G.kind === 'versus' ? '상대 발견 — 쏴라!' : '표적 발견 — 쏴라!') : (G.kind === 'versus' ? '상대를 화면에 담으세요' : '사람을 화면에 담으세요'), !seen);
  } else if (G.rstate === 'over') {
    G.rT -= dt;
    if (G.rT <= 0 && !G.overDone) {
      G.overDone = true;
      if (G.kind === 'solo') endPass();
      else if (G.wins.me >= PV.winsNeeded || G.wins.foe >= PV.winsNeeded) endVersus();
      else if (net.isHost) hostStart(G.roundNo + 1);
    }
  }
}

function resetCombat() {
  if (G.rw) { G.rw = null; G.rwid = ''; if (!G.duel) gun.setKind(G.weapon); }
  G.sfx = []; G.cut = null;
  Object.assign(G, {
    ammo: weapon().mag, rl: -1, autoRl: 0, rlFlash: 0, fireCd: 0, combo: 0, comboT: 0, missiles: [], orbs: [], wells: [], discs: [], spin: 0, bloom: 0, lastShot: -9, lock: newLock(), shotN: 0, shotK: 1, mz: null, ifx: [], punch: 0, speed: 0,
    enemies: [], bolts: [], parts: [], rings: [], pillars: [], texts: [], tracers: [], trails: [], pfx: new Map(), hand: 1, ebeams: [], cracks: [], portals: [], steam: [],
    shake: 0, flash: 0, hurtFlash: 0, hitstop: 0, slowmo: 0, timeScale: 1, boss: null, ended: false, endAt: 0,
    persons: [], personLock: null, lockId: 0, menuOpen: false, syncT: 0, lastHit: null, rebootT: 0, overDone: false,
  });
  G.bar = { active: false, t: 0, cd: 0 }; G.nadeN = NADE_N; G.nadeCd = 0; nades.clear(); incoming.clear();
  if (G.odActive) { G.odActive = false; body.classList.remove('od'); D.od.classList.remove('active'); }
  stopWeaponLoops();
  for (const k in hudCache) delete hudCache[k];
  view.yaw = 0; view.pitch = 0;
  ori.yaw0 = null; ori.pOff = 0;
  resetTracks();
}
function showPlayHud() {
  G.mode = 'play';
  last = performance.now();
  body.classList.remove('od', 'danger');
  D.hud.classList.remove('hidden');
  for (const el of [D.result, D.pauseScr, D.lobby, D.warning]) el.classList.add('hidden');
  D.combo.classList.remove('on');
  D.bossBar.classList.add('hidden');
  D.vsbar.classList.toggle('hidden', G.kind === 'pve');
  D.wins.classList.toggle('hidden', G.kind !== 'versus');
  if (G.kind !== 'pve') D.vbMeName.textContent = myName();
  if (nadeOk()) Sfx.loadLines(['nade', 'dodge']);
}
function setModeClasses(kind) {
  body.classList.toggle('person', kind !== 'pve');
  body.classList.toggle('versus', kind === 'versus');
  body.classList.toggle('solo', kind === 'solo');
  body.classList.toggle('duel', kind === 'versus' && G.duel);
  body.classList.toggle('hunt', kind === 'versus' && !!G.hunt);
}

// 폭탄 돌리기: hit somebody hard enough and hand them the phone. The fuse is hidden; whoever holds the phone when it blows loses
const PASS = { hp: 130, fuse: [26, 58], hold: 5 };
function beginPass() {
  G.pass = { fuse: rand(...PASS.fuse), t: 0, n: 0, wait: 0, tick: 0, over: 0 }; medals.add('bomb1'); Sfx.loadLines(['bombgo', 'passed', 'hurry', 'boom']); keepAwake(true);
  D.vbMeTag.textContent = '폭탄 주인'; D.vbFoeTag.textContent = '넘길 사람'; D.vbRound.textContent = '폭탄 돌리기'; G.hp = G.maxHp = PV.hp; G.foe.hp = G.foe.max = PASS.hp; G.foe.name = '아무나!';
  passGun(); showCard({ small: '폭탄 돌리기', big: '넘겨라!', sub: '맞히고, 그 사람에게 폰을 준다' }); Sfx.say('bombgo', { delay: 0.5 });
}
// a different gun for every holder keeps it fair and silly
function passGun() { let id; do id = WPN_IDS[Math.random() * WPN_IDS.length | 0]; while (id === G.rwid); G.rwid = id; G.rw = wpnOf(id); stopWeaponLoops(); gun.setKind(id); G.ammo = G.rw.mag; G.rl = -1; G.autoRl = 0; G.fireCd = 0.3; G.lock = newLock(); G.missiles = []; G.orbs = []; G.discs = []; }
function setPassBox(on) { $('#passbox').classList.toggle('hidden', !on); }
function passKO() {
  const p = G.pass; p.n++; p.wait = PASS.hold; input.fire = false; D.fire.classList.remove('on'); stopWeaponLoops(); G.rebootT = 0; $('#paN').textContent = `${p.n}번째 넘기기`; note('pass', G.lastHit || {}); Sfx.say('passed'); setTimeout(() => { if (G.pass === p && p.wait > 0) setPassBox(true); }, 450);
}
function passGot() { const p = G.pass; if (!p || p.over || !(p.wait > 0)) return; p.wait = 0; setPassBox(false); G.foe.hp = G.foe.max; G.persons.length = 0; passGun(); alertText(G.rw.kr + '!', '#ffd91a'); Sfx.ui(1700); }
function passUpdate(dt) {
  const p = G.pass; if (p.over) return; G.left = 99;
  if (p.wait > 0) { p.wait -= dt; $('#paT').textContent = Math.ceil(p.wait); if (p.wait <= 0) { p.wait = 0.001; passGot(); } return; }       // the fuse rests while the phone changes hands, but not for ever
  p.t += dt; const k = p.t / p.fuse; p.tick -= dt; if (p.tick <= 0) { p.tick = lerp(0.95, 0.14, clamp(k, 0, 1) ** 1.8) * rand(0.8, 1.2); Sfx.ui(k > 0.75 ? 1350 : 900); }
  if (k > 0.72 && !p.hurry) { p.hurry = true; Sfx.say('hurry'); }
  if (k >= 1) { p.over = 1; input.fire = false; G.rstate = 'over'; G.rT = 2.6; Sfx.bigExplode(); setTimeout(() => Sfx.say('boom'), 350); G.flash = 1; G.flashRGB = [255, 120, 20]; G.shake = 40; for (let i = 0; i < 4; i++) addCrack(rand(W * 0.15, W * 0.85), rand(H * 0.15, H * 0.7)); boom(W / 2, H * 0.42, '콰아아앙!!!', 100, { col: '#ff7a00', hot: '#ffd91a', life: 2, jit: 4 }); vib([200, 60, 300]); setMission('폭탄이 터졌다!', true); }
}
function endPass() {
  const p = G.pass; G.mode = 'result'; Sfx.stopMusic(); setPassBox(false);
  showResult({ head: '펑!!', sub: '지금 이 폰을 들고 있는 사람이 걸렸다!', fail: true, rank: '폭발', stats: [['넘긴 횟수', p.n + '번'], ['버틴 시간', fmtTime(p.t)], ['명중률', (G.shots ? G.hits / G.shots * 100 : 0).toFixed(1) + '%']], retry: '한 판 더!' });
}
// 원폰 모드 has no time limit: the clock counts up until the player ends it from the pause menu
const freeSolo = () => G.kind === 'solo' && !G.pass;
function beginSolo() {
  issue.reset();
  G.kind = 'solo'; setModeClasses('solo');
  resetCombat();
  Object.assign(G, { shots: 0, hits: 0, heads: 0, dmgTotal: 0, kos: 0, score: 0, maxCombo: 0, od: 0, t: 0 });
  G.hp = G.maxHp = PV.hp;
  G.foe = { name: '표적', hp: PV.hp, max: PV.hp, od: false, barrier: false };
  G.rstate = 'countdown'; G.rT = 3.4; G.left = 0; G.roundNo = 1;
  D.vbMeTag.textContent = '사수'; D.vbFoeTag.textContent = '표적'; D.vbRound.textContent = '표적 사격';
  showPlayHud();
  showCard({ small: '원폰 모드', big: '표적 사격', sub: '시간 제한 없음 · 끝낼 땐 일시정지' });
  setMission(G.pass ? '넘길 사람을 화면에 담으세요' : '주변을 넓게 비워주세요!', !G.pass);
  Sfx.stopMusic(); Sfx.startMusic(); Sfx.setIntensity(1);
  if (G.pass) beginPass();
}

// host: start round n on both phones, with a freshly drawn rule when surprise rules are on
function hostStart(n) {
  const rule = G.rulesOn && !G.duel ? drawRule(WPN_IDS, n === 1) : null;
  net.send(rule ? { t: 'start', round: n, rule } : { t: 'start', round: n });
  G.nextRule = rule; if (n === 1) startMatch(); else beginRound(n);
}
function startMatch() {
  if (!G.party) issue.reset();
  G.kind = 'versus';
  if (G.duel) { startDuel(); return; }
  setModeClasses('versus');
  G.wins = { me: 0, foe: 0 };
  Object.assign(G, { shots: 0, hits: 0, heads: 0, dmgTotal: 0, score: 0, maxCombo: 0, od: 0, rematchMe: false, rematchFoe: false });
  Sfx.stopMusic(); Sfx.startMusic(); Sfx.setIntensity(1);
  beginRound(1);
}
function beginRound(n) {
  if (G.duel) { setRule(null); duelRound(n); return; }
  resetCombat(); setRule(G.nextRule); G.nextRule = null;
  const hp = R && R.hp || PV.hp;
  G.roundNo = n; G.rstate = 'countdown'; G.rT = R ? 6.6 : 3.4; G.hurtRound = false;
  G.hp = G.maxHp = hp;
  G.foe.hp = G.foe.max = hp; G.foe.barrier = false; G.foe.od = false;
  G.left = PV.roundTime;
  const final = n >= 3;
  D.vbRound.textContent = final ? '최종 라운드' : '라운드 ' + n;
  D.vbMeTag.textContent = 'P' + (net && net.isHost ? 1 : 2) + ' · ' + weapon().name; D.vbFoeTag.textContent = wpnOf(R && R.wid || G.foe.weapon).name + ' · 상대'; G.foe.rlUntil = 0; hudCache.frl = false;
  updateWins();
  showPlayHud();
  if (R) { showDraw(R, wpnOf(R.wid || G.weapon).kr, Sfx); D.vbRound.textContent = R.name; }
  else showCard({ small: final ? '최종 라운드' : '대결 시작!', big: `제${n}전`, sub: `VS  ${G.foe.name}` });
  setMission(nadeOk() ? '주변을 넓게 비워주세요!' : '상대를 화면에 담으세요', nadeOk());
  Sfx.setIntensity(final ? 2 : 1);
}
function updateWins() {
  const set = (sel, n) => document.querySelectorAll(sel).forEach((el, i) => el.classList.toggle('on', i < n));
  set('.w-me i', G.wins.me); set('.w-foe i', G.wins.foe);
}
function hostRoundEnd(winner, why) {
  if (G.rstate !== 'fight') return;
  net.send({ t: 'roundEnd', winner, why });
  applyRoundEnd(winner, why);
}
function applyRoundEnd(winner, why) {
  if (G.rstate === 'over' || G.kind !== 'versus') return;
  if (R && R.od) G.odT = 0;
  if (why === 'bomb') { Sfx.bigExplode(); G.flash = 0.9; G.flashRGB = [255, 120, 20]; G.shake = 30; boom(W / 2, H * 0.42, '콰아아앙!!!', 96, { col: '#ff7a00', hot: '#ffd91a', life: 1.2, jit: 4 }); }
  G.rstate = 'over'; G.rT = 4.2; input.fire = false; D.fire.classList.remove('on');
  const iWon = winner === me(), draw = winner === 'draw';
  if (iWon) G.wins.me++; else if (!draw) G.wins.foe++;
  updateWins();
  const sub = why === 'ko' ? 'K.O.' : why === 'bomb' ? '폭탄이 터졌다!' : '시간 종료 — 잔여 체력 판정';
  if (R) medals.collect('rules8', R.id);
  if (iWon && !(R && (R.hp || R.bomb))) { if (G.hp > 0 && G.hp <= 50) medals.add('clutch'); if (why === 'ko' && !G.hurtRound) medals.add('perfect'); }
  if (iWon) {
    if (why !== 'time') { const p = G.lastHit || { x: W / 2, y: H / 2 }; G.foe.hp = 0; personKO(p.x, p.y); }
    else Sfx.ui(1500);
    setTimeout(() => showCard({ small: '라운드 ' + G.roundNo, big: '승리', sub }), 700);
  } else if (draw) {
    showCard({ small: '라운드 ' + G.roundNo, big: '무승부', sub });
  } else {
    G.hurtFlash = 1; G.shake = 30; G.hp = why !== 'time' ? 0 : G.hp;
    body.classList.remove('glitch'); void body.offsetWidth; body.classList.add('glitch');
    alertText('쓰러졌다…', '#ff2050'); Sfx.hurt(true); vib([100, 50, 200]);
    setTimeout(() => showCard({ small: '라운드 ' + G.roundNo, big: '패배', sub }), 700);
  }
}

function onHitReceived(m) {
  if (G.kind !== 'versus' || G.mode === 'result' || G.rstate !== 'fight') return;
  if (G.bar.active) { note('bar'); medals.add('duck'); net.send({ t: 'blocked' }); Sfx.shield(); G.barFlash = 1; return; }
  if (R && R.bomb) return;
  const dmg = clamp(Number(m.dmg) || 0, 0, MAX_HIT * (R && R.dmg || 1));
  G.hp = Math.max(0, G.hp - dmg);
  versusHurt(dmg, !!m.head); G.hurtRound = true;
  net.send({ t: 'hp', hp: G.hp });
  if (G.hp <= 0) { if (net.isHost) hostRoundEnd(other(), 'ko'); else net.send({ t: 'ko' }); }
}

// ================================================================ duel: quick draw with the RV-6 revolver
// intro (music) -> lower (both phones down) -> hold (heartbeat, random wait) -> draw (signal, first hit wins) -> over.
// The host paces the rounds and judges; each phone times its own trigger pull from its own signal, so lag doesn't decide a duel.
const DUEL = { wins: 3, waitMin: 2000, waitMax: 6000, late: 260, timeout: 15000, tie: 10, over: 5200, foulFrom: 400, foulFor: 120 };
const newDuel = () => ({ ph: '', low: false, foeLow: false, lowAt: 0, foeLowAt: 0, introEnd: 0, lowerAt: 0, armAt: 0, goAt: 0, goT: 0, beatAt: 0, upAt: 0,
  mine: null, theirs: null, fouls: { me: false, foe: false }, seenAt: 0, foulAt: 0, warn: false, warnAt: 0, pend: null, done: false, nextAt: 0, won: false, endT: 0, snd: null, wind: null, twirlT: 0 });
let DU = newDuel(), duelRtt = 60, duelStats = { times: [], fouls: 0 }, wakeLock = null;
const keys = {};
const heldTouches = new Set();       // fallback without a tilt sensor: finger on the screen = phone lowered

// Is the phone down (camera at the floor, or hanging upside down at the end of the arm)? With hysteresis.
function phoneLow() {
  if (!ori.tilt) return (heldTouches.size > 0 || !!keys.KeyH) && (DU.ph !== 'draw' || DU.low);   // once let go after the signal, taps are shots
  if (!DU.low) return ori.pitch < -0.7 || ori.up < -0.6;
  return DU.ph === 'hold' ? ori.pitch < -0.315 || ori.up < -0.26 : ori.pitch < -0.42 || ori.up < -0.35;     // while waiting, 22 degrees of slack before it is a foul
}
// Waiting for the signal with the phone creeping up: say so before it becomes a foul (with a sound: nobody looks at a lowered screen)
function duelWarn(now) {
  const k = DU.warn ? 0.07 : 0, on = DU.ph === 'hold' && !DU.fouls.me && ori.tilt && ori.pitch > -0.55 - k && ori.up > -0.48 - k;
  if (on && now - DU.warnAt > 900) { DU.warnAt = now; Sfx.duelWarn(); }
  if (on === DU.warn) return;
  DU.warn = on; D.dHold.classList.toggle('warn', on);
  D.dHoldT.textContent = on ? '더 내리세요!' : '기다려…'; D.dHoldS.textContent = on ? '조금만 더 들면 반칙패!' : '신호 전에 들면 반칙패!';
}
function duelPhase(ph) {
  DU.ph = ph;
  body.dataset.duel = ph;
  D.duel.classList.toggle('hidden', !ph);
}
function duelStop() {
  if (DU.snd) DU.snd.stop();
  if (DU.wind) DU.wind.stop();
  DU.ph = ''; duelWarn(0);
  DU = newDuel(); G.holster = 0; G.twirl = 0; D.poster.classList.add('hidden');
  duelPhase('');
  delete body.dataset.duel;
}
async function keepAwake(on) {
  try {
    if (on) { if (navigator.wakeLock && !wakeLock) wakeLock = await navigator.wakeLock.request('screen'); }
    else if (wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); }
  } catch (e) { wakeLock = null; }
}
const duelNo = () => G.wins.me + G.wins.foe + 1;
const secs = ms => (ms / 1000).toFixed(3) + '초';

function startDuel() {
  setModeClasses('versus');
  G.wins = { me: 0, foe: 0 };
  Object.assign(G, { shots: 0, hits: 0, heads: 0, dmgTotal: 0, score: 0, maxCombo: 0, od: 0, rematchMe: false, rematchFoe: false });
  duelStats = { times: [], fouls: 0 };
  Sfx.stopMusic(); keepAwake(true);
  duelRound(1);
}
function duelRound(n) {
  duelStop();
  resetCombat();
  if (G.hunt) { huntRound(n); DU.foeLow = true; }
  const no = duelNo(), last = G.hunt ? HU.o.boss : G.wins.me === DUEL.wins - 1 && G.wins.foe === DUEL.wins - 1;
  G.roundNo = n; G.rstate = 'duel'; G.left = 0;
  G.hp = G.maxHp = G.foe.hp = G.foe.max = 100; G.foe.barrier = G.foe.od = false; G.foe.rlUntil = 0;
  gun.setKind('revolver');
  showPlayHud(); updateWins();
  D.vbRound.textContent = last ? '최후의 결투' : `제${no}결투`;
  D.vbMeTag.textContent = 'P' + (net.isHost ? 1 : 2) + ' · RV-6'; D.vbFoeTag.textContent = 'RV-6 · 상대';
  if (G.hunt) { D.vbRound.textContent = `${n} / ${OUTLAWS.length}`; D.vbMeTag.textContent = 'RV-6'; D.vbFoeTag.textContent = '수배'; D.wins.classList.add('hidden'); }
  $('#dMeN').textContent = myName(); $('#dFoeN').textContent = G.foe.name;
  const now = performance.now();
  DU.snd = Sfx.western(G.hunt ? last || !huntHeard : n === 1 || last);
  if (G.hunt) huntHeard = true;
  DU.introEnd = now + DU.snd.dur * 1000 + (G.hunt ? 500 : 0);
  DU.twirlT = now + 500; input.tap = 0;
  duelPhase('intro');
  setMission(last ? '최후의 결투' : '결투');
  if (!G.hunt) showCard({ small: last ? '마지막 승부' : '한 방 승부', big: last ? '최후의 결투' : `제${no}결투`, sub: `VS  ${G.foe.name}` });
  if (net.isHost) for (let i = 0; i < 4; i++) setTimeout(() => net.send({ t: 'd', k: 'ping', at: performance.now() }), 200 + i * 350);
}
function duelArm(delay) {
  const now = performance.now();
  DU.armAt = now; DU.goAt = now + delay; DU.beatAt = now + 350; DU.upAt = 0;
  duelPhase('hold');
  setMission('기다려…');
}
function duelFoul() {
  if (DU.fouls.me) return;
  DU.fouls.me = true; duelStats.fouls++;
  net.send({ t: 'd', k: 'foul', n: G.roundNo });
}
// solo duel without a tilt sensor: the shot goes where you tap
const duelPoint = () => (G.hunt && !ori.tilt && input.tapX != null ? [input.tapX, input.tapY] : [W / 2, H / 2]);
// anyone under (or just beside) the crosshair counts: drawing from the hip is hard enough
function duelAim() {
  const r = Math.min(W, H) * 0.045, [cx, cy] = duelPoint();
  for (const [x, y] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) { const h = hitPerson(cx + x, cy + y); if (h) return h; }
  return null;
}
function duelTrigger() {
  const now = performance.now();
  if (input.tap && now - input.tap > 160) input.tap = 0;
  if (!input.tap) return;
  if (DU.ph !== 'draw' || !canShoot() || DU.low || DU.mine || DU.done || input.tap < DU.goT) { if (DU.ph === 'draw' && DU.low) return; input.tap = 0; return; }
  if (reloadBusy() || G.fireCd > 0) return;                  // a tap is remembered for a moment while the hammer comes back
  if (G.ammo <= 0) { input.tap = 0; dryFire(); return; }
  const tap = input.tap; input.tap = 0;
  if (G.rl >= 0) G.rl = -1;
  G.fireCd = REV.cd; G.shots++;
  shotFx(false, 1);
  const m = gun.out.muzzle;
  pushTracer(m.x, m.y, ...duelPoint(), false, false);
  // the camera and body tracking lag behind a fast draw, so the shot may still connect for a moment
  DU.pend = { ms: Math.max(1, Math.round(tap - DU.goT)), until: now + (G.hunt ? HUNT.late : DUEL.late) };
}
function duelHit(h, ms) {
  DU.pend = null; DU.mine = { ms }; DU.seenAt ||= performance.now();
  G.hits++; if (h.head) G.heads++;
  duelStats.times.push(ms);
  G.lastHit = { x: h.x, y: h.y };
  const wp = unproject(h.x, h.y, 5);
  impactFx(h.x, h.y, 'magnum', false, 1); hitPersonFx(h, h.x, h.y, false);
  sparks(wp, '255,220,130', 26, 4);
  G.rings.push({ x: wp.x, y: wp.y, z: wp.z, r0: 0.05, r1: 1.3, t: 0, life: 0.45, rgb: '255,190,70', w: 6, hex: true, rot: rand(0, TAU) });
  G.hitMarker = 0.14; G.hitCrit = true; G.hitstop = 0.16; G.slowmo = 0.5;
  Sfx.hit(true); vib([30, 20, 60]);
  alertText(`명중 ${secs(ms)}`, '#ffcf3a');
  net.send({ t: 'd', k: 'hit', n: G.roundNo, ms });
}
function duelUpdate(dt) {
  const now = performance.now();
  G.aim = false;
  const low = phoneLow();
  if (low !== DU.low) {
    DU.low = low; DU.lowAt = now;
    net.send({ t: 'd', k: 'low', v: low });
    if (DU.ph === 'lower' && low) { Sfx.cock(); vib(30); }
    if (DU.ph === 'draw' && !low) Sfx.whoosh(1);
  }
  duelWarn(now);
  D.dMe.classList.toggle('on', DU.low); D.dFoe.classList.toggle('on', DU.foeLow);
  if (G.hunt && DU.ph === 'intro' && !HU.placed && now > DU.introEnd - 1200) DU.introEnd = now + 1200;      // look up first, so they have a place to stand
  if (DU.ph === 'intro' && now >= DU.introEnd) {
    duelPhase('lower'); DU.lowerAt = now; DU.wind = Sfx.wind();
    setMission('폰을 내리세요', true); vib([60, 60, 60]);
    Sfx.ui(700); setTimeout(() => Sfx.ui(520), 130);
  }
  if (DU.ph === 'lower') {
    const touch = !ori.tilt;
    setTxt(D.dSub, 'dsub', DU.low ? (DU.foeLow ? '준비… 그대로 기다리세요' : '상대가 내리길 기다리는 중…') : touch ? '화면을 꾹 누르고 있다가, 신호가 울리면 떼세요' : '카메라가 바닥을 보게 팔을 내리세요');
    if (net.isHost && DU.low && DU.foeLow && now - DU.lowAt > 700 && now - DU.foeLowAt > 700) {
      const delay = rand(DUEL.waitMin, DUEL.waitMax);
      net.send({ t: 'd', k: 'arm', n: G.roundNo, delay: delay - duelRtt / 2 });
      duelArm(delay);
    }
  } else if (DU.ph === 'hold') {
    const el = now - DU.armAt;
    if (now >= DU.beatAt && now < DU.goAt - 120) {
      DU.beatAt = now + lerp(980, 640, Math.min(1, el / DUEL.waitMax));       // tightens with time, not with the signal
      Sfx.duelBeat(0.7 + 0.3 * Math.min(1, el / DUEL.waitMax));
      D.dBeat.classList.remove('on'); void D.dBeat.offsetWidth; D.dBeat.classList.add('on');
    }
    if (el > DUEL.foulFrom && !DU.low) { if (!DU.upAt) DU.upAt = now; if (now - DU.upAt > DUEL.foulFor) duelFoul(); } else DU.upAt = 0;
    if (now >= DU.goAt && !DU.fouls.me) {
      DU.goT = now;
      duelPhase('draw'); G.rstate = 'fight'; input.tap = 0;
      if (G.hunt && !ori.tilt) view.yaw = HU.yaw + rand(-0.15, 0.15);        // no sensor: they turn up somewhere on the screen, tap them
      Sfx.drawSignal();
      if (DU.wind) DU.wind.stop();
      G.flash = 0.7; G.flashRGB = [255, 90, 40];
      setMission('발사!', true);
    }
  } else if (DU.ph === 'draw') {
    if (DU.pend) {
      const h = duelAim();
      if (h) duelHit(h, DU.pend.ms); else if (now > DU.pend.until) { DU.pend = null; if (G.hunt) alertText('빗나감!', '#ff8a5a'); }
    }
  } else if (DU.ph === 'over' && now >= DU.nextAt && !G.overDone) {
    G.overDone = true;
    if (G.hunt && (G.wins.foe || G.wins.me >= OUTLAWS.length)) endHunt();
    else if (!G.hunt && (G.wins.me >= DUEL.wins || G.wins.foe >= DUEL.wins)) endDuel();
    else if (net.isHost) { const n = G.roundNo + 1; net.send({ t: 'start', round: n }); duelRound(n); }
    return;
  }
  if (net.isHost && !DU.done && (DU.ph === 'hold' || DU.ph === 'draw')) (G.hunt ? huntJudge : duelJudge)(now);

  // gun handling: holstered while the phone is down, drawn as it comes up, spun by the winner
  const out = DU.ph === 'intro' || (DU.ph === 'draw' && !DU.low) || (DU.ph === 'over' && (DU.won || now - DU.endT < 500));
  G.holster = damp(G.holster || 0, out ? 0 : 1, out && DU.ph === 'draw' ? 26 : DU.ph === 'over' ? 5 : 11, dt);
  const tw = (now - DU.twirlT) / 1150;
  G.twirl = DU.twirlT && tw > 0 && tw < 1 ? TAU * 3 * (tw < 0.5 ? 2 * tw * tw : 1 - (1 - tw) ** 2 * 2) : 0;
  if (G.twirl && !DU.twirlOn) { Sfx.whoosh(0.8); setTimeout(() => Sfx.whoosh(0.9), 330); setTimeout(() => Sfx.whoosh(0.7), 660); setTimeout(() => Sfx.cock(), 1100); }
  DU.twirlOn = !!G.twirl;
}
// host only
function duelJudge(now) {
  const f = DU.fouls;
  if (f.me || f.foe) {
    DU.foulAt ||= now;
    if (now - DU.foulAt > 160) duelFinish(f.me && f.foe ? 'draw' : f.me ? other() : me(), 'foul');
    return;
  }
  if (DU.ph !== 'draw') return;
  const a = DU.mine, b = DU.theirs, el = now - DU.goT;
  if (a || b) {
    // wait until a faster hit from the other phone could no longer be on its way
    const first = Math.min(a ? a.ms : Infinity, b ? b.ms : Infinity);
    if ((a && b) || (el > first + DUEL.late + duelRtt + 60 && now - DU.seenAt > 120)) {
      const tie = a && b && Math.abs(a.ms - b.ms) < DUEL.tie;
      duelFinish(tie ? 'draw' : !b || (a && a.ms < b.ms) ? me() : other(), 'hit');
    }
  } else if (el > DUEL.timeout) duelFinish('draw', 'time');
}
function duelFinish(winner, why) {
  const ms = o => (o ? o.ms : null);
  net.send({ t: 'd', k: 'end', n: G.roundNo, winner, why, h: ms(DU.mine), g: ms(DU.theirs) });
  duelOver(winner, why, ms(DU.mine), ms(DU.theirs));
}
function duelOver(winner, why, mine, theirs) {
  if (DU.done) return;
  const now = performance.now();
  if (DU.wind) DU.wind.stop();
  Object.assign(DU, { done: true, pend: null, endT: now, nextAt: now + DUEL.over, won: winner === me() });
  duelPhase('over'); G.rstate = 'over'; G.rl = -1; G.autoRl = 0;
  const draw = winner === 'draw';
  if (DU.won) G.wins.me++; else if (!draw) G.wins.foe++;
  updateWins(); setMission(draw ? '무승부' : DU.won ? '승리!' : '쓰러졌다', !DU.won);
  D.dTimes.classList.toggle('hidden', why !== 'hit');
  D.dMeT.textContent = mine == null ? '—' : secs(mine); D.dFoeT.textContent = theirs == null ? '—' : secs(theirs);
  D.dMeT.parentNode.classList.toggle('win', DU.won); D.dFoeT.parentNode.classList.toggle('win', !DU.won && !draw);
  const gap = mine != null && theirs != null ? `${(Math.abs(mine - theirs) / 1000).toFixed(3)}초 차이` : '한 방에 끝냈다';
  let big, sub;
  if (draw) {
    [big, sub] = why === 'hit' ? ['동시 명중', '무승부 — 다시 한 판'] : why === 'foul' ? ['둘 다 반칙', '신호 전에 들었어요 — 다시 한 판'] : ['시간 초과', '아무도 못 맞혔어요 — 다시 한 판'];
    if (why === 'foul') Sfx.foul(); else Sfx.ui(900);
  } else if (DU.won) {
    [big, sub] = ['승리', why === 'foul' ? '상대가 신호 전에 폰을 들었어요' : gap];
    if (G.hunt) [big, sub] = [HU.o.boss ? '전설의 총잡이' : '격파', `${gap} · 현상금 +${crowns(HU.o.prize)}`];
    if (why === 'hit' && mine != null && mine <= 500) medals.add('quick');
    if (why === 'hit') { const p = G.lastHit || { x: W / 2, y: H / 2 }; G.foe.hp = 0; if (G.hunt && !HU.o.boss) huntKO(p); else personKO(p.x, p.y); }
    DU.twirlT = now + (why === 'hit' ? 1000 : 500);
    setTimeout(() => Sfx.duelWin(), 900);
  } else if (why === 'foul') {
    [big, sub] = ['반칙패', '신호가 울리기 전에 폰을 들었어요'];
    Sfx.foul(); vib([100, 60, 100]); G.shake = 14;
  } else {
    [big, sub] = ['패배', G.hunt ? `${withGa(HU.o.name)} 먼저 쐈어요 (${secs(theirs)})` : gap === '한 방에 끝냈다' ? '상대가 먼저 맞혔어요' : gap + '로 졌어요'];
    G.hp = 0; versusHurt(100, false); G.hurtFlash = 1; G.shake = 30; vib([100, 50, 200]);
    setTimeout(() => Sfx.duelLose(), 500);
  }
  const small = D.vbRound.textContent, n = G.roundNo;
  setTimeout(() => { if (G.duel && DU.ph === 'over' && G.roundNo === n) showCard({ small, big, sub }); }, why === 'hit' && !draw ? 1200 : 250);
}
function onDuelMsg(m) {
  if (!G.duel) return;
  if (m.k === 'ping') { net.send({ t: 'd', k: 'pong', at: m.at }); return; }
  if (m.k === 'pong') { const r = performance.now() - Number(m.at); if (r >= 0 && r < 1500) duelRtt = Math.min(r, duelRtt * 1.5 + 10); return; }
  if (m.k === 'low') { DU.foeLow = !!m.v; DU.foeLowAt = performance.now(); return; }
  if (m.n !== G.roundNo || DU.done) return;
  const ms = v => (typeof v === 'number' && isFinite(v) ? clamp(Math.round(v), 1, 99999) : null);
  if (m.k === 'arm' && !net.isHost) duelArm(clamp(Number(m.delay) || 0, 500, DUEL.waitMax));
  else if (m.k === 'foul' && net.isHost) DU.fouls.foe = true;
  else if (m.k === 'hit' && ms(m.ms) != null) { DU.theirs ||= { ms: ms(m.ms) }; DU.seenAt ||= performance.now(); }
  else if (m.k === 'end' && !net.isHost) duelOver(m.winner, m.why, ms(m.g), ms(m.h));
}
function endDuel() {
  if (G.wins.me > G.wins.foe) medals.add('duel10');
  if (G.party) { const t = duelStats.times; party.matchOver(G.wins.me > G.wins.foe, { dmg: G.dmgTotal, fast: t.length ? Math.round(Math.min(...t)) : 0 }); return; }
  G.mode = 'result';
  const win = G.wins.me > G.wins.foe, t = duelStats.times, acc = G.shots ? G.hits / G.shots : 0;
  duelStop(); keepAwake(false);
  G.rematchMe = false; G.rematchFoe = false;
  showResult({
    head: win ? '최후의 승자!' : '쓰러졌다…', sub: win ? `「${G.foe.name}」보다 빨랐다. 거실 최고의 총잡이.` : `「${G.foe.name}」의 손이 더 빨랐다.`, fail: !win,
    rank: win ? '승리' : '패배',
    stats: [['전적', `${G.wins.me} - ${G.wins.foe}`], ['최고 기록', t.length ? secs(Math.min(...t)) : '—'], ['평균', t.length ? secs(t.reduce((a, b) => a + b, 0) / t.length) : '—'],
      ['명중률', (acc * 100).toFixed(0) + '%'], ['반칙', duelStats.fouls]],
    retry: '재대결',
  });
}

// ---------------- solo duel: ten wanted robots, one after another. Same phases as the duel, but the opponent stands in the
// room (anchored to where you first looked) and shoots after a fixed time. One loss ends the run.
const HUNT = { spread: 0.05, late: 90, poster: 2700 };
const EYE = STAGE.eye;
let outlaw = null, HU = null, huntHeard = false;
const newHunt = () => ({ o: null, ms: 0, yaw: 0, placed: false, shotAt: 0, hitAt: 0, wonAt: 0, muzzle: null, x: 0, onScreen: false, s: 0 });
const huntBest = () => { try { return { best: 0, fast: 0, ...JSON.parse(localStorage.getItem('yg-hunt') || '{}') }; } catch (e) { return { best: 0, fast: 0 }; } };
const withGa = w => w + ((w.charCodeAt(w.length - 1) - 0xAC00) % 28 ? '이' : '가');
const crowns = n => n.toLocaleString() + ' 크레딧';

function startHunt() {
  issue.reset();
  net.isHost = true;                                   // no network: this phone runs the duel
  startDuel();
}
function huntRound(n) {
  const o = OUTLAWS[Math.min(n, OUTLAWS.length) - 1], boss = !!o.boss;
  HU = newHunt(); HU.o = o; HU.ms = Math.round(o.ms * rand(1 - HUNT.spread, 1 + HUNT.spread));
  G.foe = { name: o.name, hp: 100, max: 100, od: false, barrier: false, weapon: 'rifle', rlUntil: 0 };
  outlaw.set(o); outlaw.portrait($('#hPic'));
  $('#hNo').textContent = `${n} / ${OUTLAWS.length}`; $('#hName').textContent = o.name; $('#hEn').textContent = o.en;
  $('#hSay').textContent = `“${o.say}”`; $('#hPrize').textContent = crowns(o.prize); $('#hMs').textContent = (o.ms / 1000).toFixed(2) + '초';
  D.poster.classList.toggle('boss', boss);
  D.poster.classList.remove('hidden', 'go'); void D.poster.offsetWidth; D.poster.classList.add('go');
}
function huntJudge(now) {
  if (DU.fouls.me) { duelOver(other(), 'foul', null, null); return; }
  if (DU.ph !== 'draw') return;
  if (DU.mine && DU.mine.ms <= HU.ms) { HU.hitAt = now; duelOver(me(), 'hit', DU.mine.ms, HU.ms); return; }
  if (now - DU.goT < HU.ms || (DU.pend && DU.pend.ms <= HU.ms)) return;       // a shot fired in time still gets its moment to land
  HU.shotAt = HU.wonAt = now;
  Sfx.magnum();
  duelOver(other(), 'hit', null, HU.ms);
}
// how far the picture is rolled when the phone is held at an angle
function phoneRoll() {
  if (!oriLive() || !ori.tilt) return 0;
  const a = ((screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0) * Math.PI / 180;
  return wrapA(ori.roll - a) * clamp((1.25 - Math.abs(ori.pitch)) * 3, 0, 1);
}
function drawHunt(ox, oy, zoom) {
  G.persons = []; G.personLock = null; G.lockHead = false;
  if (!HU || !HU.o || !DU.ph) return;
  const now = performance.now(), up = DU.ph === 'intro' || DU.ph === 'draw' || DU.ph === 'over';
  if (!HU.placed && (!ori.tilt || view.pitch > -0.5)) { HU.placed = true; HU.yaw = view.yaw; }
  if (!HU.placed || !up) return;
  const d = STAGE.dist, sx = Math.sin(HU.yaw) * d, sz = Math.cos(HU.yaw) * d, mid = (STAGE.Y0 + STAGE.Y1) / 2;
  const p = {}, ok = project(sx, mid - EYE, sz, p);
  const s = (ok ? p.s : view.f / d) * zoom, w = STAGE.W2 * 2 * s, h = (STAGE.Y1 - STAGE.Y0) * s, roll = phoneRoll();
  const cx = W / 2 + (p.x - W / 2) * zoom, cy = H / 2 + (p.y - H / 2) * zoom, c = Math.cos(roll), n = Math.sin(roll);
  const turn = (x, y) => ({ x: W / 2 + ox + (x - W / 2) * c - (y - H / 2) * n, y: H / 2 + oy + (x - W / 2) * n + (y - H / 2) * c });
  const mid2 = turn(cx, cy); HU.x = wrapA(HU.yaw - view.yaw); HU.s = s;
  HU.onScreen = ok && mid2.x > -s * 0.2 && mid2.x < W + s * 0.2 && mid2.y > -h * 0.4 && mid2.y < H + h * 0.4;
  if (!ok || mid2.x < -w || mid2.x > W + w || mid2.y < -h || mid2.y > H + h) return;
  const el = now - DU.goT, since = t => (t ? (now - t) / 1000 : -1);
  const drawn = DU.ph === 'draw' || HU.shotAt || HU.hitAt ? clamp(((HU.hitAt || HU.shotAt || now) - DU.goT - HU.ms * 0.38) / (HU.ms * 0.56), 0, 1) : 0;
  if (!Q.L.half || (HU.fr = !HU.fr)) outlaw.render(Math.min(w * DPR, Q.L.rob), { t: G.realT, draw: drawn, shot: since(HU.shotAt), hit: HU.hitAt ? since(HU.hitAt) * 0.8 : -1, won: since(HU.wonAt), tense: DU.ph === 'draw' ? 1 : 0.5 }, G.sim ? bg : cam);
  ctx.save();
  ctx.translate(W / 2 + ox, H / 2 + oy); ctx.rotate(roll); ctx.translate(cx - W / 2, cy - H / 2);
  const Y = y => h / 2 - (y - STAGE.Y0) * s;
  // ink shadow on the floor
  const fall = HU.hitAt ? clamp(since(HU.hitAt) * 1.1, 0, 1) : 0;
  ctx.save(); ctx.translate(0.05 * s, Y(0)); ctx.scale(1, 0.3); ctx.beginPath(); ctx.arc(0, 0, (0.46 + fall * 0.5) * s, 0, TAU);
  ctx.fillStyle = K.screentone(ctx, 'rgba(11,9,18,.8)', 8, 0.32); ctx.fill(); ctx.beginPath(); ctx.arc(0, 0, (0.3 + fall * 0.5) * s, 0, TAU); ctx.fillStyle = 'rgba(11,9,18,.55)'; ctx.fill(); ctx.restore();
  ctx.drawImage(outlaw.cv, -w / 2, -h / 2, w, h);
  ctx.restore();
  // joints -> screen: the same landmarks the camera modes get from a real person
  const J = outlaw.joints(), at = q => { const f = outlaw.flat(q); return turn(cx + f.x * s, cy + Y(f.y)); };
  const pts = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }));
  for (const k in J) if (k !== 'muzzle') pts[k] = { ...at(J[k]), v: 1 };
  HU.muzzle = at(J.muzzle);
  if (DU.ph !== 'over') { const q = buildPerson(pts, 0); q.id = 1; q.alpha = 1; G.persons = [q]; const hit = hitPerson(W / 2, H / 2); G.personLock = hit ? q : null; G.lockHead = !!(hit && hit.head); G.lockId = hit ? 1 : 0; }
  // the barrel glints as it comes to bear on you
  if (DU.ph === 'draw' && drawn > 0.55 && !HU.shotAt) {
    const k = (drawn - 0.55) / 0.45, m = HU.muzzle;
    ctx.save(); ctx.translate(m.x, m.y); ctx.beginPath(); for (let i = 0; i < 4; i++) spikeAt(i * TAU / 4 + 0.4 + k, s * (i % 2 ? 0.12 : 0.22) * k, s * 0.018); K.inkFill(ctx, '#fff', 1.8); ctx.restore();
  }
  // their muzzle flash, straight at you
  const f = since(HU.shotAt);
  if (f >= 0 && f < 0.2) {
    const k = 1 - f / 0.2, m = HU.muzzle; glowAt(m.x, m.y, s * (1 + f * 4), '255,120,20', k);
    K.burst(ctx, m.x, m.y, s * 0.75 * (0.6 + f * 4) * Math.min(1, k * 2), '255,90,10', { n: 13, inner: 0.45, seed: Math.floor(f * 30), hot: '#ffd91a', lw: 4 });
  }
}
// which way to turn when they are out of the picture
function drawHuntArrow() {
  if (!HU || !HU.placed || HU.onScreen || (DU.ph !== 'draw' && DU.ph !== 'intro') || DU.low) return;
  const side = HU.x > 0 ? 1 : -1, x = side > 0 ? W - 34 : 34, y = H * 0.5, k = 6 * Math.sin(G.realT * 12);
  K.tag(ctx, side > 0 ? '오른쪽!' : '왼쪽!', x - side * 50, y, { size: 18, col: K.INK, bg: '#ffd91a', edge: K.INK, align: 'center' });
  ctx.save(); ctx.translate(x + side * k, y); ctx.scale(side, 1);
  ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(-15, -30); ctx.lineTo(-5, 0); ctx.lineTo(-15, 30); ctx.closePath(); K.inkFill(ctx, '#ffd91a', 4);
  ctx.restore();
}
// they go down in a shower of sparks and springs; the fall itself has to stay visible
function huntKO(p) {
  const c = unproject(p.x, p.y, STAGE.dist);
  burst(c.x, c.y, c.z, 90, { kind: 'spark', speed: [1, 7], life: [0.3, 1.2], size: [0.02, 0.05], rgb: '255,210,130', drag: 1.4, grav: -7 });
  burst(c.x, c.y, c.z, 26, { kind: 'shard', speed: [1, 4.5], life: [0.6, 1.5], size: [0.03, 0.09], rgb: '150,150,155', drag: 0.8, grav: -8 });
  burst(c.x, c.y, c.z, 12, { kind: 'smoke', speed: [0.2, 0.9], life: [0.8, 2], size: [0.2, 0.5], rgb: '60,50,45', drag: 1.5, up: 0.6 });
  const q = G.persons[0]; startCut(q ? q.head.x : p.x, q ? q.head.y : p.y, q ? q.head.r * 1.9 : 0, '격파!!');
  Sfx.explode(0.6); G.flash = 0.35; G.flashRGB = [255, 220, 160]; G.shake = 16;
}
function endHunt() {
  const n = G.wins.me, clear = n >= OUTLAWS.length, t = duelStats.times, fast = t.length ? Math.min(...t) : 0, old = huntBest();
  const prize = OUTLAWS.slice(0, n).reduce((a, o) => a + o.prize, 0), rec = n > old.best;
  const best = { best: Math.max(n, old.best), fast: fast && (!old.fast || fast < old.fast) ? fast : old.fast };
  try { localStorage.setItem('yg-hunt', JSON.stringify(best)); } catch (e) { /* private mode */ }
  G.mode = 'result'; if (clear) medals.add('hunt');
  const by = G.foe.name;
  duelStop(); keepAwake(false); syncHuntBest();
  showResult({
    head: clear ? '전설의 총잡이!' : '쓰러졌다…', fail: !clear,
    sub: clear ? '현상범 10명 전원 격파. 이제 당신이 전설이다.' : `「${by}」에게 쓰러졌다. ${rec ? '그래도 최고 기록!' : '다시 도전하라.'}`,
    rank: clear ? 'S' : n >= 8 ? 'A' : n >= 5 ? 'B' : n >= 2 ? 'C' : 'D',
    stats: [['격파', `${n} / ${OUTLAWS.length}`], ['현상금', crowns(prize)], ['가장 빠른 발사', fast ? secs(fast) : '—'],
      ['최고 기록', `${best.best}명${rec ? '  NEW!' : ''}`], ['최고 속도', best.fast ? secs(best.fast) : '—']],
    retry: '다시 도전',
  });
}
function syncHuntBest() { const b = huntBest().best; $('#huntSub').textContent = b ? `최고 ${b}/10명` : '현상범 10명'; }

// ---------------- networking / lobby
const myName = () => (D.lName.value.trim() || '파일럿').slice(0, 10);
function lobbyStatus(txt, cls = '') { D.lStatus.textContent = txt; D.lStatus.className = 'l-status ' + cls; }
function lobbyErr(txt) { D.lErr.textContent = txt || ''; D.lErr.classList.toggle('hidden', !txt); }
function fillSlot(el, name, ready) {
  el.classList.toggle('on', ready);
  el.querySelector('b').textContent = name;
  const i = el.querySelector('i');
  i.className = ready ? '' : 'wait';
  i.innerHTML = ready ? '준비!' : '<em></em><em></em><em></em>';
}
function updateSlots() {
  $('#lInvite').classList.toggle('hidden', !net.isHost || net.connected);
  const foe = net.connected && G.foe && G.foeKnown ? G.foe.name : null;
  if (net.isHost) { fillSlot(D.lSlot1, myName(), true); fillSlot(D.lSlot2, foe || '대기 중', !!foe); }
  else { fillSlot(D.lSlot1, foe || '접속 중', !!foe); fillSlot(D.lSlot2, myName(), true); }
}
function showLobby(msg) {
  setRule(null);
  G.mode = 'lobby'; G.kind = 'versus'; setModeClasses('versus');
  duelStop();
  net.room = G.duel ? 'd' : 'v';                      // part of the invitation
  $('#lKicker').textContent = G.duel ? 'QUICK DRAW!' : 'VERSUS!'; $('#lHead').textContent = G.duel ? '결투' : '1:1 대전';
  $('#lStartB').textContent = G.duel ? '결투 시작' : '대전 시작'; $('#lStartS').textContent = G.duel ? '5판 3선승 · 한 방 승부' : '3판 2선승 · 체력 500';
  D.hud.classList.add('hidden'); D.result.classList.add('hidden'); D.pauseScr.classList.add('hidden');
  D.lobby.classList.remove('hidden');
  if (!D.lName.value) D.lName.value = localStorage.getItem('yg-name') || '';
  const connected = net.connected;
  D.lMenu.classList.toggle('hidden', connected);
  D.lRoom.classList.toggle('hidden', !connected);
  D.lStart.classList.toggle('hidden', !(connected && net.isHost)); syncRuleBtn();
  lobbyErr(connected ? '' : msg); $('#lAgain').classList.add('hidden');
  if (msg && connected) lobbyStatus(msg, 'err');
  if (connected) updateSlots();
}
function onNetOpen() {
  net.send({ t: 'hello', name: myName(), v: 1, w: G.duel ? 'revolver' : G.weapon });
  lobbyStatus('연결됨! 상대 정보 수신 중…', 'ok'); updateSlots();
}
function onNetData(m) {
  if (!m || typeof m !== 'object') return;
  switch (m.t) {
    case 'hello':
      G.foe = { name: String(m.name || '파일럿').slice(0, 10), hp: PV.hp, max: PV.hp, od: false, barrier: false, weapon: WPN_IDS.includes(m.w) ? m.w : 'rifle' };
      G.foeKnown = true; updateSlots();
      if (net.isHost) { lobbyStatus(`「${G.foe.name}」 접속! 준비되면 시작하세요.`, 'ok'); D.lStart.classList.remove('hidden'); syncRuleBtn(); }
      else lobbyStatus(`「${G.foe.name}」의 방에 접속했어요. 호스트가 시작하길 기다리는 중…`, 'ok');
      Sfx.ui(1600);
      break;
    case 'full': net.close(); onNetError('full'); break;
    case 'start':
      if (net.isHost) break;
      G.nextRule = m.rule || null; if (m.round === 1) startMatch(); else beginRound(m.round);
      break;
    case 'd': onDuelMsg(m); break;
    case 'hit': if (!G.duel) onHitReceived(m); break;
    case 'hp': if (typeof m.hp === 'number') G.foe.hp = m.hp; break;
    case 'nade': if (G.mode === 'play' && G.rstate === 'fight' && nadeOk()) incoming.add(m.k); break;
    case 'ne': if (G.mode === 'play' && G.rstate === 'fight') incoming.end(!!m.hit); break;
    case 'blocked': blockedFx(); break;
    case 'st':
      if (typeof m.hp === 'number') G.foe.hp = m.hp;
      if (m.bar && !G.foe.barrier && G.mode === 'play') alertText('상대가 방벽을 켰다!', '#ffb21a');
      G.foe.barrier = !!m.bar; G.foe.od = !!m.od;
      break;
    case 'od': if (G.mode === 'play') { alertText('조심해! 상대 한계 돌파!', '#ff2050'); Sfx.alarm(2); } break;
    case 'rl': G.foe.rlUntil = performance.now() + 1500; break;
    case 'bomb': if (R && R.bomb && G.rstate === 'fight' && (m.to === 'host' || m.to === 'guest')) { if (m.to === me()) boom(W / 2, H * 0.6, '폭탄 도착!', 70, { col: '#ff2050', hot: '#fff', life: 0.9 }); bombTo(m.to); } break;
    case 'ko': if (net.isHost) hostRoundEnd(me(), 'ko'); break;
    case 'roundEnd': if (!net.isHost) applyRoundEnd(m.winner, m.why); break;
    case 'rematch':
      G.rematchFoe = true;
      $('#rRetryTxt').textContent = G.rematchMe ? '시작 중…' : '재대전 (상대 준비 완료!)';
      if (net.isHost && G.rematchMe) hostStart(1);
      break;
    case 'bye': net.close(); onNetClose(); break;
  }
}
function onNetClose() {
  if (G.kind !== 'versus') return;
  const inGame = G.mode === 'play' || G.mode === 'result';
  Sfx.stopMusic();
  G.foeKnown = false;
  const msg = inGame ? '상대와의 연결이 끊어졌어요.' : '연결이 끊어졌어요.'; showLobby(msg);
  // the room is still there: the host shows the same QR again, the guest can go straight back in
  if (net.rm && net.isHost) { showRoom(); updateSlots(); lobbyStatus(msg + ' ' + WAIT, 'err'); } else if (net.rm) $('#lAgain').classList.remove('hidden');
}
function onNetError(why) {
  if (G.kind !== 'versus' || G.mode !== 'lobby') return;
  D.lMenu.classList.remove('hidden'); D.lRoom.classList.add('hidden'); lobbyErr(why === 'full' ? '이미 두 명이 들어간 방이에요.' : whyText(why, '친구').replace(/<\/?b>/g, '')); $('#lAgain').classList.remove('hidden');
}

function endSolo() {
  G.mode = 'result';
  Sfx.stopMusic();
  const acc = G.shots ? G.hits / G.shots : 0;
  const d = Math.round(G.dmgTotal / Math.max(30, G.left) * 60);     // per minute, so a long game and a short one are graded alike
  const rank = d >= 3000 ? 'S' : d >= 2000 ? 'A' : d >= 1200 ? 'B' : d >= 500 ? 'C' : 'D';
  showResult({
    head: '사격 종료!', sub: d >= 500 ? '표적 제압 완료. 거실의 평화는 지켜졌다.' : '표적 제압 실패. …다시 출격하라.', fail: d < 500, rank,
    stats: [['총 데미지', G.dmgTotal.toLocaleString()], ['플레이 시간', fmtTime(G.left).slice(0, -3)], ['분당 데미지', G.left < 30 ? '-' : d.toLocaleString()], ['K.O. · 격파', G.kos], ['헤드샷', G.heads], ['명중률', (acc * 100).toFixed(1) + '%'], ['최대 콤보', G.maxCombo]],
    retry: '재출격',
  });
}
function endVersus() {
  if (G.wins.me > G.wins.foe) { medals.add('win1'); medals.add('win10'); }
  if (G.party) { party.matchOver(G.wins.me > G.wins.foe, { dmg: G.dmgTotal }); return; }
  G.mode = 'result';
  Sfx.stopMusic();
  const win = G.wins.me > G.wins.foe;
  const acc = G.shots ? G.hits / G.shots : 0;
  G.rematchMe = false; G.rematchFoe = false;
  showResult({
    head: win ? '대승리!!' : '패배…', sub: win ? `「${G.foe.name}」 격파. 거실의 제공권을 확보했다.` : `「${G.foe.name}」에게 패배. …거실은 함락되었다.`, fail: !win,
    rank: win ? '승리' : '패배',
    stats: [['전적', `${G.wins.me} - ${G.wins.foe}`], ['데미지', G.dmgTotal.toLocaleString()], ['헤드샷', G.heads], ['명중률', (acc * 100).toFixed(1) + '%'], ['최대 콤보', G.maxCombo]],
    retry: '재대전',
  });
}
function showResult(o) {
  issue.finish({ mode: MODE_KR(), head: o.fail ? '다음 화에 계속!' : o.head.replace(/[…]/g, ''), line: o.stats.slice(0, 2).map(q => q.join(' ')).join(' · ') }); $('#rBook').classList.toggle('hidden', !issue.size); medals.flush();
  body.classList.remove('od', 'danger');
  D.hud.classList.add('hidden'); D.warning.classList.add('hidden'); D.pauseScr.classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  $('#rHead').textContent = o.head;
  $('#rHead').classList.toggle('fail', !!o.fail);
  $('#rSub').textContent = o.sub;
  const rk = $('#rRank');
  rk.textContent = o.rank; rk.classList.toggle('word', o.rank.length > 1);
  rk.style.animation = 'none'; void rk.offsetWidth; rk.style.animation = '';
  const box = $('#rStats');
  box.innerHTML = '';
  for (const [k, v] of o.stats) {
    const row = document.createElement('div');
    const l = document.createElement('label'); l.textContent = k;
    const b = document.createElement('b'); b.textContent = v;
    row.append(l, b); box.append(row);
  }
  $('#rShare').classList.toggle('hidden', !o.share); G.shareLine = o.share || '';
  $('#rRetryTxt').textContent = o.retry;
  const nx = $('#rNext'); nx.classList.toggle('hidden', !o.next); $('#rNextTxt').textContent = o.next || ''; $('#rRetry').classList.toggle('sub', !!o.next);
  D.result.classList.remove('hidden');
}

// ================================================================ main loop
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000;
  if (raw > 0 && raw < 0.0098) return;                              // 120 Hz screens: 60 is plenty and keeps the phone cool
  if (G.mode === 'play') Q.tick(raw); else if (G.mode === 'title' || G.mode === 'party') Q.rest(raw); else Q.wait();
  const dt = clamp(raw, 0, 0.05); last = now;       // never negative: `last` may be newer than this frame's timestamp
  G.realT += dt;
  if (G.mode === 'play') update(dt);
  else if (G.charge > 0 || G.arc.on || G.spin > 0) stopWeaponLoops();
  render(dt);
}
requestAnimationFrame(frame);

// ================================================================ flow
async function startCamera(facing = 'environment') {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no getUserMedia');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
  });
  cam.srcObject = stream;
  await cam.play().catch(() => {});
  Sfx.init();                                                     // iOS may cut the sound while the camera starts
}

// Must be called straight from a tap (iOS only shows its permission prompt inside a user gesture),
// so callers start it before awaiting anything else.
let motionOn = false;
async function requestMotion() {
  try {
    const DOE = window.DeviceOrientationEvent, DME = window.DeviceMotionEvent;
    if (!DOE && !DME) return false;
    const ask = DOE && typeof DOE.requestPermission === 'function' ? DOE.requestPermission()
      : DME && typeof DME.requestPermission === 'function' ? DME.requestPermission() : null;
    // listen either way: some browsers expose requestPermission but still deliver events
    if (!motionOn) {
      motionOn = true;
      window.addEventListener('deviceorientation', onOrient);
      window.addEventListener('devicemotion', onMotion);
    }
    if (ask) { const r = await ask.catch(() => 'denied'); return r === 'granted' || ori.ok; }
    return true;
  } catch (e) { return ori.ok; }
}
// absolute device orientation -> direction the rear camera looks (W3C Z-X'-Y'' Euler angles)
function onOrient(ev) {
  if (ev.beta == null || ev.gamma == null) return;
  // tilt needs no compass: pitch of the rear camera, and how far the top of the phone points up (duel: is the phone lowered?)
  const d = Math.PI / 180, a = (ev.alpha || 0) * d, b = ev.beta * d, g = ev.gamma * d;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  // rear camera looks along the device's -z axis
  const fx = -(ca * sg + sa * sb * cg), fy = -(sa * sg - ca * sb * cg), fz = -cb * cg;
  ori.yaw = Math.atan2(fx, fy);
  ori.pitch = Math.asin(clamp(fz, -1, 1));
  ori.up = sb; ori.roll = Math.atan2(-cb * sg, sb); ori.tilt = true;
  if (ev.alpha == null) return;
  ori.ok = true; ori.t = performance.now();
  if (!oriSeen) { oriSeen = true; if (G.gyroOn !== true && G.kind === 'pve' && isTouch && !G.gyroManualOff) setGyro(true); }
}
let oriSeen = false;
let lastMotion = 0, motionSeen = false;
function onMotion(ev) {
  const r = ev.rotationRate;
  if (!r || r.alpha == null) return;
  const now = performance.now();
  const dt = lastMotion ? Math.min(0.1, (now - lastMotion) / 1000) : 0;
  lastMotion = now;
  if (!motionSeen) { motionSeen = true; if (isTouch && G.gyroOn === null) setGyro(true); }
  if (!G.gyroOn || G.mode !== 'play' || !dt) return;
  if ((G.kind === 'pve' || G.hunt) && oriLive()) return;           // orientation already drives the view
  const d2r = Math.PI / 180;
  const ang = (screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0;
  const a = (ang % 360 + 360) % 360;
  let yawRate, pitchRate;
  // map device axes to screen axes
  if (a === 90) { yawRate = -r.beta; pitchRate = -r.gamma; }
  else if (a === 270) { yawRate = r.beta; pitchRate = r.gamma; }
  else if (a === 180) { yawRate = r.gamma; pitchRate = -r.beta; }
  else { yawRate = -r.gamma; pitchRate = r.beta; }
  input.gyroYaw += yawRate * d2r * dt;
  input.gyroPitch += pitchRate * d2r * dt;
}
function setGyro(on) {
  G.gyroOn = on;
  ori.yaw0 = null; ori.pOff = 0;
  D.gyro.classList.toggle('on', !!on);
  D.gyro.textContent = on ? '자이로 ON' : '자이로 OFF';
}

async function begin(mode) {
  G.hunt = mode === 'hunt';
  G.duel = mode === 'duel' || G.hunt;
  const kind = G.duel ? 'versus' : mode;
  Sfx.init();
  Sfx.ui(900);
  titleMsg(''); closeMenus();
  G.kind = kind;
  setModeClasses(kind);
  G.sim = false;
  if (G.duel) Sfx.loadVoice();
  gun.setKind(G.duel ? 'revolver' : G.weapon);
  // still inside the tap. Camera modes need it too: a thrown grenade has to stay where it landed while the thrower's phone moves
  const motionAsk = isTouch && !G.pass ? requestMotion() : null;
  try { await startCamera(); }
  catch (e) {
    if (kind === 'pve' || G.hunt) G.sim = true;
    else { G.duel = G.hunt = false; gun.setKind(G.weapon); titleMsg('카메라를 켤 수 없어요. ' + NO_CAM); return; }
  }
  body.classList.toggle('sim', G.sim);
  G.gyroOn = null;
  if (kind === 'pve') {
    G.gyroManualOff = false; oriSeen = ori.ok;
    setGyro(motionAsk ? (await motionAsk) || ori.ok : false);
    if (isTouch) setTimeout(() => { if (!G.gyroOn && G.kind === 'pve' && G.mode === 'play') alertText('자이로 OFF — 스틱/드래그로 시점 이동', '#ffb21a'); }, 4000);
  }
  else {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission !== 'function') window.addEventListener('devicemotion', onMotion);
    G.gyroOn = true;
  }
  D.title.classList.add('hidden');
  const ok = await boot(kind);
  if (!ok) { G.duel = G.hunt = false; gun.setKind(G.weapon); stopCamera(); D.title.classList.remove('hidden'); G.mode = 'title'; return; }
  if (kind === 'pve') newGame();
  else if (kind === 'solo') beginSolo();
  else if (G.hunt) startHunt();
  else { showLobby(); if (invite && invite.kind === net.room) joinLobby(invite.secret); }
}

function titleMsg(t) { const el = $('#titleMsg'); el.textContent = t; el.classList.toggle('hidden', !t); }
function stopCamera() { if (cam.srcObject) { cam.srcObject.getTracks().forEach(t => t.stop()); cam.srcObject = null; } toon.set(toon.on); }

async function boot(kind) {
  G.mode = 'boot';
  D.boot.classList.remove('hidden');
  const person = kind !== 'pve';
  const poseP = person && !G.hunt ? loadPose() : null;      // the solo duel needs no body tracking
  const lines = [
    ['장비 켜는 중', '완료!'],
    [G.sim ? '훈련장 여는 중' : '카메라 연결', G.sim ? '열렸다!' : '찰칵!'],
    G.hunt ? ['현상수배 명단', '10명!'] : person ? ['오늘의 상대', kind === 'versus' ? '사람 대 사람!' : '진짜 사람!'] : ['자이로 조준', G.gyroOn ? '좋아!' : '손으로!'],
    ['심장 박동', '두근두근'],
    G.duel ? ['RV-6 리볼버', '여섯 발 장전!'] : [weapon().name, '장전!'],
  ];
  D.bootLog.innerHTML = '';
  for (const [a, b] of lines) {
    D.bootLog.insertAdjacentHTML('beforeend', `<span class="ln">${a}<span class="ok"></span></span>`);
    Sfx.type();
    await wait(150);
    D.bootLog.lastChild.lastChild.textContent = b;
    Sfx.ui(1600);
  }
  if (poseP) {
    D.bootLog.insertAdjacentHTML('beforeend', '<span class="ln">사람 알아보는 눈<span id="poseDots">뜨는 중</span></span>');
    const dots = setInterval(() => { const el = $('#poseDots'); if (el) el.textContent = el.textContent.length > 6 ? '뜨는 중' : el.textContent + '.'; }, 220);
    try {
      await poseP;
      clearInterval(dots);
      $('#poseDots').outerHTML = '<span class="ok">번쩍!</span>';
      Sfx.ui(1600);
    } catch (e) {
      clearInterval(dots);
      $('#poseDots').outerHTML = '<span class="bad">실패</span>';
      D.bootLog.innerHTML += '<span class="bad">사람 인식 모듈을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.</span>';
      Sfx.hurt(false);
      await wait(2600);
      D.boot.classList.add('hidden');
      return false;
    }
  }
  if (gun.portrait && !boot.warm) { boot.warm = true; try { gun.portrait(G.weapon, 64, 40); } catch (e) { /* only so that the first shot does not stutter */ } }
  if (G.hunt && document.fonts) document.fonts.load('400 20px "Black Han Sans"', OUTLAWS.map(q => q.name + q.say).join('')).catch(() => {});       // names ready before the posters fly in
  if (G.hunt && !(outlaw ||= createOutlaw())) { D.boot.classList.add('hidden'); titleMsg('이 기기에서는 3D 그래픽(WebGL)을 켤 수 없어 혼자 결투를 할 수 없어요.'); return false; }
  await wait(220);
  D.bootLog.innerHTML += '<span class="big">출동!!</span>';
  Sfx.ui(700);
  await wait(600);
  D.boot.classList.add('hidden');
  return true;
}
const wait = ms => new Promise(r => setTimeout(r, ms));

function newGame() {
  issue.reset();
  G.kind = 'pve'; setModeClasses('pve');
  resetCombat(); G.oldBest = pveBest().e;
  Object.assign(G, {
    t: 0, hp: 100, maxHp: 100, score: 0, maxCombo: 0, shots: 0, hits: 0, kills: 0,
    od: 0, odT: 0, betweenT: 0, waveActive: false, rstate: null,
  });
  view.yaw = 0; view.pitch = 0.05;
  showPlayHud();
  D.bossBar.classList.add('hidden');
  if (CHAPTERS[G.ch].daily) setupDaily();
  Sfx.stopMusic(); Sfx.startMusic(); Sfx.setIntensity(0);
  startWave(0);
}

function endGame(win) {
  if (G.mode !== 'play' && G.mode !== 'paused') return;
  G.mode = 'result';
  Sfx.stopMusic();
  const acc = G.shots ? G.hits / G.shots : 0;
  const C = CHAPTERS[G.ch], par = C.par || 200;
  if (C.endless) { endEndless(); return; }
  const timeBonus = win ? Math.max(0, Math.round((par + 40 - G.t) * 40)) : 0;
  const hpBonus = win ? Math.round(G.hp * 60) : 0;
  const total = G.score + timeBonus + hpBonus;
  const pts = (win ? 50 : 0) + acc * 30 + Math.min(20, G.maxCombo / 3) + (win ? G.hp / 5 : 0) + (win ? clamp((par - G.t) / 5, 0, 20) : 0);
  const rank = !win ? (pts > 40 ? 'C' : 'D') : pts >= 105 ? 'S' : pts >= 90 ? 'A' : pts >= 75 ? 'B' : 'C';
  if (C.daily) { endDaily(win, G.score + (win ? Math.max(0, Math.round((par + 40 - G.t) * 40)) + Math.round(G.hp * 60) : 0), acc); return; }
  if (win) { medals.add('ch' + (G.ch + 1)); if (rank === 'S') medals.add('srank'); }
  if (win) { const b = pveBest(), O = 'DCBAS'; if (O.indexOf(rank) > O.indexOf(b.r[G.ch] || '')) { b.r[G.ch] = rank; localStorage.setItem('yg-pve', JSON.stringify(b)); } }
  showResult({
    next: win ? (G.ch + 1 < ENDLESS ? `${G.ch + 2}장 「${CHAPTERS[G.ch + 1].name}」 도전` : '「무한 습격」 도전') : '',
    head: win ? `${G.ch + 1}장 돌파!!` : '쓰러졌다…', fail: !win, rank,
    sub: win ? '이형체 섬멸 확인. 거실의 평화는 지켜졌다.' : '싱크로 단절. …거실은 함락되었다.',
    stats: [['점수', total.toLocaleString() + (win ? `  (+${(timeBonus + hpBonus).toLocaleString()} 보너스)` : '')], ['시간', fmtTime(G.t)], ['격파', G.kills], ['명중률', (acc * 100).toFixed(1) + '%'], ['최대 콤보', G.maxCombo]],
    retry: '재출격',
  });
  if (win) Sfx.ui(1200);
}
function endEndless() {
  const n = G.wave, acc = G.shots ? G.hits / G.shots : 0, best = pveBest().e, rec = n > 0 && n >= best && n > (G.oldBest || 0);
  showResult({ head: rec ? '신기록!!' : '여기까지…', fail: !rec, rank: n >= 20 ? 'S' : n >= 14 ? 'A' : n >= 9 ? 'B' : n >= 5 ? 'C' : 'D', sub: `${n}파까지 막아냈다! 최고 기록 ${Math.max(best, n)}파`,
    stats: [['점수', G.score.toLocaleString()], ['버틴 시간', fmtTime(G.t)], ['격파', G.kills], ['명중률', (acc * 100).toFixed(1) + '%'], ['최대 콤보', G.maxCombo]], retry: '재도전' });
}
const fmtTime = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}.${String(Math.floor((t % 1) * 100)).padStart(2, '0')}`;

function pause() {
  if (G.mode !== 'play' || G.menuOpen) return;
  input.fire = false; D.fire.classList.remove('on');
  D.pauseScr.classList.remove('hidden'); $('#pEnd').classList.toggle('hidden', !(freeSolo() && G.rstate === 'fight'));
  // a network match keeps running underneath the menu
  if (G.kind === 'versus' && !G.hunt) G.menuOpen = true; else G.mode = 'paused';
  if (G.hunt && DU.ph !== 'over') { duelStop(); D.poster.classList.add('hidden'); }
  Sfx.ui(800);
}
function resume() {
  if (G.mode === 'paused') { G.mode = 'play'; last = performance.now(); if (G.hunt && !DU.ph) duelRound(G.roundNo); }
  else if (!G.menuOpen) return;
  G.menuOpen = false;
  D.pauseScr.classList.add('hidden');
  Sfx.ui(1200);
}
function activateOd() {
  if (G.od < 100 || G.odActive || G.mode !== 'play') return;
  if (G.kind !== 'pve' && G.rstate !== 'fight') return;
  G.odMax = G.kind === 'pve' ? 7 : PV.odDur;
  G.odActive = true; G.odT = G.odMax; note('limit', { wait: 0.35 });
  body.classList.add('od'); D.od.classList.add('active');
  alertText('한계 돌파!!', '#ff2050');
  Sfx.odStart(); vib([40, 30, 120]);
  G.flash = 0.8; G.flashRGB = [255, 30, 60]; G.shake = 25; G.hitstop = 0.25;
  if (G.kind === 'versus') net.send({ t: 'od' });
}
function goTitle() {
  if (G.party) partyLeave();
  party.quit();
  if (G.mode === 'roul') { roulette.stop(); keepAwake(false); body.classList.remove('roul'); }
  if (G.pass) { G.pass = null; setPassBox(false); keepAwake(false); }
  if (G.kind === 'versus') { net.send({ t: 'bye' }); setTimeout(() => net.close(), 150); }
  G.kind = null; setRule(null);
  if (G.duel) { duelStop(); keepAwake(false); G.duel = G.hunt = false; gun.setKind(G.weapon); }
  Sfx.stopMusic();
  for (const el of [D.result, D.pauseScr, D.lobby, D.hud, D.warning]) el.classList.add('hidden');
  body.classList.remove('od', 'danger', 'person', 'versus', 'solo', 'duel', 'hunt');
  D.title.classList.remove('hidden'); G.mode = 'title'; G.menuOpen = false; syncChapters();
  stopCamera(); drawHero(); setInvite(null);
}

// ================================================================ input wiring
const press = (el, down, up) => {
  el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); try { el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ } down(e); });
  if (up) for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, e => { e.preventDefault(); up(e); });
};
// moment of the touch itself (not of its handling); some browsers use another clock, then fall back to now
const tapTime = e => { const n = performance.now(); return e && e.timeStamp > n - 200 && e.timeStamp <= n ? e.timeStamp : n; };
press(D.fire, e => { input.fire = true; input.tap = tapTime(e); input.tapX = null; D.fire.classList.add('on'); }, () => { input.fire = false; D.fire.classList.remove('on'); });
press(D.aim, () => { G.aim = !G.aim; D.aim.classList.toggle('on', G.aim); Sfx.ui(G.aim ? 1500 : 1000); });
press(D.od, activateOd);
press(D.pause, pause);
D.gyro.addEventListener('pointerdown', e => e.stopPropagation());
D.gyro.addEventListener('click', async e => {
  e.preventDefault(); e.stopPropagation(); Sfx.ui();
  if (G.gyroOn) { setGyro(false); G.gyroManualOff = true; return; }
  G.gyroManualOff = false;
  const ok = await requestMotion();
  setGyro(ok);
  if (!ok) alertText('자이로 권한이 거부됐어요 — 설정에서 동작 및 방향 접근 허용', '#ff3050');
});
press(D.barrier, activateBarrier);
press(D.nade, throwNade);
press(D.reload, () => { if (!startReload() && G.rl < 0) Sfx.ui(600); });

// joystick
let joyId = null;
D.joy.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); joyId = e.pointerId; try { D.joy.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ } moveJoy(e); });
D.joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) moveJoy(e); });
for (const ev of ['pointerup', 'pointercancel']) D.joy.addEventListener(ev, e => { if (e.pointerId === joyId) { joyId = null; input.joyX = input.joyY = 0; D.knob.style.transform = ''; } });
function moveJoy(e) {
  const r = D.joy.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const max = r.width / 2 - 10, l = Math.hypot(dx, dy);
  if (l > max) { dx *= max / l; dy *= max / l; }
  input.joyX = dx / max; input.joyY = dy / max;
  D.knob.style.transform = `translate(${dx}px,${dy}px)`;
}

// which fingers are on the screen (duel without a tilt sensor)
window.addEventListener('pointerdown', e => heldTouches.add(e.pointerId), true);
for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, e => heldTouches.delete(e.pointerId), true);

// drag-to-look on empty screen area (touch)
const drags = new Map();
window.addEventListener('pointerdown', e => {
  if (G.mode !== 'play') return;
  if (G.duel && (e.pointerType !== 'mouse' || e.button === 0)) { input.tap = tapTime(e); input.tapX = e.clientX; input.tapY = e.clientY; }
  if (e.pointerType === 'mouse') {
    if (!document.pointerLockElement && !isTouch && G.kind === 'pve') { cv.requestPointerLock?.(); }
    if (document.pointerLockElement || !isTouch) {
      if (e.button === 0) input.fire = true;
      if (e.button === 2) { G.aim = true; }
    }
    return;
  }
  if (G.kind === 'pve') drags.set(e.pointerId, { x: e.clientX, y: e.clientY });
});
window.addEventListener('pointermove', e => {
  if (G.mode !== 'play') return;
  if (e.pointerType === 'mouse') {
    if (document.pointerLockElement && G.kind === 'pve') {
      if (lockSkip > 0) { lockSkip--; return; }
      if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
      input.dragDX += e.movementX * 0.0022; input.dragDY -= e.movementY * 0.0022;
    }
    return;
  }
  const d = drags.get(e.pointerId);
  if (!d) return;
  const f = view.f / view.zoom;
  input.dragDX += -(e.clientX - d.x) / f * 1.4;
  input.dragDY += (e.clientY - d.y) / f * 1.4;
  d.x = e.clientX; d.y = e.clientY;
});
const endDrag = e => {
  drags.delete(e.pointerId);
  if (e.pointerType === 'mouse') { if (e.button === 0) input.fire = false; if (e.button === 2) G.aim = false; }
};
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);
window.addEventListener('contextmenu', e => e.preventDefault());
let lockSkip = 0;
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) lockSkip = 2;
  else if (G.mode === 'play' && !isTouch) pause();
});
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
onBack(() => { if (G.mode === 'title') return false; pause(); return true; });

window.addEventListener('keydown', e => {
  if (keys[e.code]) return; keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); activateOd(); }
  if (e.code === 'Escape' || e.code === 'KeyP') { (G.mode === 'paused' || G.menuOpen) ? resume() : pause(); }
  if (e.code === 'KeyQ') activateBarrier();
  if (e.code === 'KeyG') throwNade();
  if (e.code === 'KeyR') startReload();
  if (e.code === 'KeyF' || e.code === 'Enter') { input.fire = true; input.tap = tapTime(e); input.tapX = null; }
  if (e.code === 'ShiftLeft') G.aim = true;
  keyJoy();
});
window.addEventListener('keyup', e => {
  keys[e.code] = false;
  if (e.code === 'KeyF' || e.code === 'Enter') input.fire = false;
  if (e.code === 'ShiftLeft') G.aim = false;
  keyJoy();
});
function keyJoy() {
  if (joyId !== null) return;
  input.joyX = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  input.joyY = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
}

function syncSoundLabels() {
  const on = !Sfx.muted;
  D.sound.querySelector('span').textContent = '사운드 ' + (on ? 'ON' : 'OFF');
  D.sound.classList.toggle('off', !on);
  $('#pSound span').textContent = '사운드: ' + (on ? 'ON' : 'OFF');
}
// camera comic filter: remembered per phone, switches itself off when the phone cannot keep up
function syncToon() {
  const b = $('#btnToon'), p = $('#pToon'), t = toon.ok ? (toon.on ? 'ON' : 'OFF') : '불가';
  b.querySelector('span').textContent = '만화 화면 ' + t; b.classList.toggle('off', !toon.on); p.textContent = '만화 화면: ' + t;
}
function flipToon() { toon.set(!toon.on, true); localStorage.setItem('yg-toon', toon.on ? '1' : '0'); Sfx.init(); Sfx.ui(1200); syncToon(); }
const lite = () => body.classList.toggle('lite', Q.level > 2); lite();
Q.onChange = l => { resize(); lite(); if (l === Q.WORST && toon.on && !toon.forced) { toon.set(false); toon.slow(); } };
toon.slow = () => { syncToon(); alertText('느려져서 만화 화면을 껐어요', '#ffd91a'); };
toon.set(localStorage.getItem('yg-toon') !== '0'); syncToon();
$('#btnToon').addEventListener('click', flipToon);
$('#pToon').addEventListener('click', flipToon);
$('#btnGuide').addEventListener('click', () => { nadeList(); Sfx.init(); Sfx.ui(1200); D.guide.classList.remove('hidden'); D.guide.querySelector('.s-body').scrollTop = 0; });
$('#gClose').addEventListener('click', () => { Sfx.ui(800); D.guide.classList.add('hidden'); });
D.sound.addEventListener('click', () => { Sfx.init(); Sfx.setMuted(!Sfx.muted); syncSoundLabels(); Sfx.ui(1200); });
function setWeapon(w) {
  G.weapon = WPN_IDS.includes(w) ? w : 'rifle';
  localStorage.setItem('yg-weapon', G.weapon);
  gun.setKind(G.weapon);
  G.ammo = weapon().mag; G.rl = -1;
  let sel = null;
  document.querySelectorAll('.arm').forEach(el => { const on = el.dataset.w === G.weapon; el.classList.toggle('on', on); el.setAttribute('aria-checked', on); if (on) sel = el; });
  const info = $('#armInfo');
  if (info && sel) info.innerHTML = `<b>${WPN[G.weapon].name}</b>${sel.dataset.info || ''}`;
  if (sel) showArm(sel);
  drawHero();
}
// cover art: the selected weapon big, small inked pictures of all of them on the cards and in the guide.
// The factory colours are ready-made files (img/guns, drawn by gun.portrait); only a paint job is drawn here
const heroPics = {}, gunPic = f => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = gunFile(f); }), gunFile = f => `img/guns/${f}.webp?v=${window.__v.guns}`;
let painted = !!medals.apply().id && !!gun.portrait;
const heroPic = async id => heroPics[id] ||= (!painted && await gunPic(id + '-big')) || (gun.portrait ? gun.portrait(id, 1000, 620, { yaw: 0.5, pitch: 0.16 }) : null);
async function drawHero() {
  const c = $('#heroGun'), id = G.weapon; if (G.mode !== 'title') return;
  const src = await heroPic(id); if (!src || id !== G.weapon) return;
  c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0);
  c.classList.remove('in'); void c.offsetWidth; c.classList.add('in');
}
function drawArmPics() {
  for (const id of WPN_IDS) { const url = painted ? gun.portrait(id, 420, 150, { yaw: 0, pitch: 0.05 }).toDataURL() : gunFile(id); document.querySelectorAll(`img.gun-pic[data-gun="${id}"]`).forEach(i => { i.src = url; }); }
}
// guide: the ten grenades, drawn once
function nadeList() {
  const l = $('#nadeList'); if (l.firstChild) return;
  for (const id of WPN_IDS) {
    const li = document.createElement('li'), c = document.createElement('canvas'), d = document.createElement('div'), S = nadeOf(id); c.width = c.height = 138; drawNade(c.getContext('2d'), id, 69, 74, 42, 0.12);
    d.innerHTML = `<b>${S.kr}</b> <small>${WPN[id].kr}</small><p>${S.tip}</p>`; li.append(c, d); l.append(li);
  }
}
// keep the chosen card inside the swipe row (horizontal scroll only, the title itself must not jump)
function showArm(el, smooth = true) {
  const row = el.parentNode, l = el.offsetLeft - row.offsetLeft, r = l + el.offsetWidth;
  if (l < row.scrollLeft) row.scrollTo({ left: l - 4, behavior: smooth ? 'smooth' : 'auto' });
  else if (r > row.scrollLeft + row.clientWidth - 28) row.scrollTo({ left: r - row.clientWidth + 28, behavior: smooth ? 'smooth' : 'auto' });
}
document.querySelectorAll('.arm').forEach(el => el.addEventListener('click', () => { Sfx.init(); Sfx.reload(); setWeapon(el.dataset.w); }));
document.querySelectorAll('.arms-nav button').forEach(b => b.addEventListener('click', () => {
  Sfx.init(); Sfx.reload();
  const i = WPN_IDS.indexOf(G.weapon), n = WPN_IDS.length;
  setWeapon(WPN_IDS[(i + Number(b.dataset.d) + n) % n]);
}));
// a new paint: the cover and the weapon cards are drawn again
function repaint() {
  painted = !!medals.apply().id && !!gun.portrait; for (const k in heroPics) delete heroPics[k];
  drawHero(); drawArmPics(); gun.setKind(G.weapon);
}
setWeapon(G.weapon);
$('#btnMedal').addEventListener('click', () => { Sfx.init(); Sfx.ui(1300); medals.render($('#mdBody')); $('#medals').classList.remove('hidden'); });
$('#dClose').addEventListener('click', () => { Sfx.ui(800); $('#medals').classList.add('hidden'); });
$('#mdBody').addEventListener('click', e => { const b = e.target.closest('[data-paint]'); if (!b || b.disabled || !medals.choose(b.dataset.paint)) return; Sfx.reload(); medals.render($('#mdBody')); setTimeout(repaint, 30); });
// the cover asks how many play; each answer opens its own list of games
const gameMenus = document.querySelectorAll('.gmenu'), closeMenus = () => gameMenus.forEach(e => e.classList.add('hidden'));
for (const [b, m] of [['#btnOne', '#smenu'], ['#btnTwo', '#dmenu'], ['#btnParty', '#pmenu']]) $(b).addEventListener('click', () => { Sfx.init(); Sfx.ui(1200); titleMsg(''); $(m).classList.remove('hidden'); });
document.querySelectorAll('.g-back').forEach(b => b.addEventListener('click', () => { Sfx.ui(800); closeMenus(); }));
$('#btnVersus').addEventListener('click', () => begin('versus'));
$('#btnDuel').addEventListener('click', () => begin('duel'));
$('#btnHunt').addEventListener('click', () => begin('hunt'));
syncHuntBest();
$('#btnSolo').addEventListener('click', () => { G.pass = null; begin('solo'); });
// training: pick a chapter first (the tap on a chapter is what asks iOS for the motion sensor)
function syncChapters() {
  const b = pveBest(); document.querySelectorAll('.chap[data-ch]').forEach(el => { const i = Number(el.dataset.ch), m = el.querySelector('.c-rank'), v = i === DAILY ? (dailyBest().best ? dailyBest().best.toLocaleString() + '점' : '') : i === ENDLESS ? (b.e ? b.e + '파' : '') : b.r[i] || ''; m.textContent = v || (i === DAILY ? '오늘 도전!' : i === ENDLESS ? '기록 없음' : '도전!'); m.classList.toggle('got', !!v); });
  const day = dailyPlan(); $('#dayTxt').innerHTML = `${day.tw.name} · ${wpnOf(day.w).kr}`; $('#dayDate').textContent = `${Number(day.key.slice(5, 7))}/${Number(day.key.slice(8))}`;
  const done = b.r.filter(Boolean).length; $('#pveSub').textContent = b.e ? `무한 최고 ${b.e}파` : done ? `${done}/3장 돌파` : '3개 장 + 무한 습격';
}
syncChapters();
$('#btnPve').addEventListener('click', () => { Sfx.init(); Sfx.ui(1200); syncChapters(); $('#chapters').classList.remove('hidden'); });
$('#cClose').addEventListener('click', () => { Sfx.ui(800); $('#chapters').classList.add('hidden'); });
document.querySelectorAll('.chap[data-ch]').forEach(el => el.addEventListener('click', () => { G.ch = Number(el.dataset.ch); $('#chapters').classList.add('hidden'); begin('pve'); }));
$('#rNext').addEventListener('click', () => { Sfx.init(); G.ch = Math.min(ENDLESS, G.ch + 1); newGame(); });
$('#pResume').addEventListener('click', resume);
$('#pEnd').addEventListener('click', () => { Sfx.ui(); endSolo(); });
$('#pRecenter').addEventListener('click', () => {
  const live = G.enemies.find(e => e.alive), y = live ? live.a : view.yaw;
  if (oriLive()) { ori.yaw0 = wrapA(ori.yaw - y); ori.pOff = 0; } else { view.pitch = 0.05; view.yaw = y; }
  Sfx.ui();
});
$('#pSound').addEventListener('click', () => { Sfx.setMuted(!Sfx.muted); syncSoundLabels(); });
$('#pQuit').addEventListener('click', () => {
  D.pauseScr.classList.add('hidden');
  if (G.kind === 'pve') { G.mode = 'play'; endGame(false); } else if (G.party) party.forfeit(); else goTitle();
});
$('#rRetry').addEventListener('click', () => {
  Sfx.init();
  if (G.kind === 'pve') newGame();
  else if (G.kind === 'solo') beginSolo();
  else if (G.hunt) startHunt();
  else if (G.kind === 'versus') {
    if (!net.connected) { showLobby('상대와 연결되어 있지 않아요.'); return; }
    G.rematchMe = true;
    net.send({ t: 'rematch' });
    if (net.isHost && G.rematchFoe) hostStart(1);
    else $('#rRetryTxt').textContent = '상대 대기 중…';
  }
});
$('#rTitle').addEventListener('click', goTitle);
$('#rBook').addEventListener('click', () => { Sfx.init(); issue.open(Sfx); });
$('#rShare').addEventListener('click', () => shareText(G.shareLine));
async function shareLink(url, b) { Sfx.ui(1400); try { if (navigator.share) { await navigator.share({ title: '헥사 스트라이크 초대', url }); return; } await navigator.clipboard.writeText(url); const t = b.textContent; b.textContent = '복사됨!'; setTimeout(() => { b.textContent = t; }, 1500); } catch (e) { /* closed the share sheet */ } }

// lobby
D.lName.addEventListener('change', () => localStorage.setItem('yg-name', myName()));
const showRoom = () => { D.lMenu.classList.add('hidden'); D.lRoom.classList.remove('hidden'); D.lStart.classList.add('hidden'); G.foeKnown = false; lobbyErr(''); };
const WAIT = '친구가 들어오길 기다리는 중… 이 화면을 켜 두세요.';
$('#lHost').addEventListener('click', () => {
  Sfx.ui(1200); localStorage.setItem('yg-name', myName()); showRoom(); lobbyStatus('방을 여는 중…');
  const code = net.host(up => { if (net.connected || G.mode !== 'lobby') return; if (up) lobbyStatus(WAIT, 'ok'); else lobbyStatus('서버에 연결하는 중이에요. 인터넷이 켜져 있는지 봐 주세요.', 'err'); });
  drawQR($('#lQr'), link(net.room, code)); updateSlots();
});
function joinLobby(code) {
  Sfx.ui(1200); localStorage.setItem('yg-name', myName()); showRoom(); net.isHost = false; updateSlots(); lobbyStatus('방에 들어가는 중…'); net.join(code);
}
// the camera is on already here, so the reader looks through the same picture
$('#lJoin').addEventListener('click', async () => { Sfx.ui(1200); const r = await scanQR(cam.srcObject); if (!r || G.mode !== 'lobby') return; if (r.kind === net.room) joinLobby(r.secret); else { goTitle(); openInvite(r); } });
$('#lAgain').addEventListener('click', () => joinLobby(net.code));
$('#lShare').addEventListener('click', () => shareLink(link(net.room, net.code), $('#lShare')));
D.lStart.addEventListener('click', () => {
  if (!net.connected) return;
  Sfx.ui(1500);
  hostStart(1);
});
// surprise rules: the host's switch in the 1:1 lobby (off until asked for)
G.rulesOn = false;
function syncRuleBtn() { const b = $('#lRule'); b.classList.toggle('hidden', !(net.connected && net.isHost && !G.duel)); b.setAttribute('aria-pressed', G.rulesOn); if (!G.duel) $('#lStartS').textContent = G.rulesOn ? '3판 2선승 · 라운드마다 새 규칙' : '3판 2선승 · 체력 500'; }
$('#lRule').addEventListener('click', () => { G.rulesOn = !G.rulesOn; Sfx.ui(G.rulesOn ? 1600 : 900); if (G.rulesOn) Sfx.say('rule'); syncRuleBtn(); });
$('#lBack').addEventListener('click', goTitle);

// ---------------- party cup: the room lives in party.js, its matches are ordinary 1:1 matches played over net.link
let invite = readLink(location.href);
const party = createParty({
  Sfx, net, ids: WPN_IDS, wname: id => wpnOf(id).kr, weapon: () => G.weapon, setWeapon,
  myName: raw => (raw ? localStorage.getItem('yg-name') || '' : (localStorage.getItem('yg-name') || '').slice(0, 10) || '파일럿'),
  setName: n => { D.lName.value = n.trim().slice(0, 10); localStorage.setItem('yg-name', D.lName.value); },
  invite: () => (invite && invite.kind === 'p' ? invite.secret : ''), invited: r => { if (r) openInvite(r); else setInvite(null); },
  ruleName: m => (readRule(m, WPN_IDS) || {}).name || '', ruleHp: m => (readRule(m, WPN_IDS) || {}).hp || PV.hp,
  medal: (id, n) => medals.add(id, n), book: { reset: () => issue.reset(), get size() { return issue.size; }, finish: m => issue.finish(m), open: () => issue.open(Sfx) },
  quiet: () => duelQuiet(), camera: startCamera, stopCamera, title: goTitle, stream: () => cam.srcObject, shareLink,
  close: () => { $('#party').classList.add('hidden'); setInvite(null); },
  // inside the tap: sound, tilt permission, camera, body tracking
  async enter() {
    Sfx.init(); Sfx.loadVoice(); Sfx.loadLines(['next', 'final', 'ko', 'keep', 'king', 'champ', 'rule']);
    const ask = isTouch ? requestMotion() : null; G.duel = G.hunt = false; G.kind = 'versus'; G.sim = false; body.classList.remove('sim'); G.gyroOn = null; stopCamera();
    try { await startCamera(); } catch (e) { G.kind = null; $('#party').classList.add('hidden'); titleMsg('카메라를 켤 수 없어요. ' + NO_CAM); return false; }
    if (ask) await ask; G.gyroOn = true; D.title.classList.add('hidden'); $('#party').classList.add('hidden');
    if (!(await boot('versus'))) { goTitle(); return false; }
    G.mode = 'party'; keepAwake(true); return true;
  },
  fight(o) {
    Sfx.init(); G.party = o; G.duel = o.duel; G.hunt = false; G.kind = 'versus'; G.rulesOn = o.rules; G.menuOpen = false;
    net.link = o.send; net.isHost = o.first; DUEL.wins = o.duel ? o.wins : 3; PV.winsNeeded = o.duel ? 2 : o.wins;
    G.foe = { name: o.foe.name, hp: PV.hp, max: PV.hp, od: false, barrier: false, weapon: o.foe.w }; G.foeKnown = true; setModeClasses('versus'); gun.setKind(G.duel ? 'revolver' : G.weapon);
    D.lName.value = localStorage.getItem('yg-name') || '';
    if (o.first) hostStart(1);
  },
  leave: () => partyLeave(),
});
function partyLeave() {
  if (!G.party) return; G.party = null; net.link = null; DUEL.wins = 3; PV.winsNeeded = 2; G.rulesOn = false; setRule(null);
  if (G.duel) { duelStop(); G.duel = false; gun.setKind(G.weapon); }
  Sfx.stopMusic(); stopWeaponLoops(); input.fire = false; G.menuOpen = false; G.rstate = null; G.cut = null;
  for (const e of [D.result, D.pauseScr, D.hud, D.warning]) e.classList.add('hidden'); body.classList.remove('od', 'danger', 'duel', 'glitch');
  G.mode = 'party'; keepAwake(true);
}
$('#pmCup').addEventListener('click', () => { Sfx.ui(1300); closeMenus(); party.sheet(); });

// ---------------- invitations: a QR code or link leads straight into the room (one tap is needed, phones ask for permissions only then)
function setInvite(r) { invite = r; const u = new URL(location.href); if (r ? !readLink(u.href) || readLink(u.href).secret !== r.secret : u.hash) { u.hash = r ? r.kind + r.secret : ''; history.replaceState(null, '', u.href.replace(/#$/, '')); } }
function openInvite(r) {
  setInvite(r); if (r.kind === 'p') { party.sheet(); return; }
  $('#party').classList.add('hidden'); $('#ivName').value = localStorage.getItem('yg-name') || ''; $('#ivHead').textContent = r.kind === 'd' ? '결투 신청!' : '1:1 대전 신청!'; $('#ivKick').textContent = r.kind === 'd' ? 'QUICK DRAW!' : 'VERSUS!'; $('#invite').classList.remove('hidden');
}
$('#ivGo').addEventListener('click', () => { D.lName.value = $('#ivName').value.trim().slice(0, 10); localStorage.setItem('yg-name', D.lName.value); $('#invite').classList.add('hidden'); begin(invite && invite.kind === 'd' ? 'duel' : 'versus'); });
$('#ivClose').addEventListener('click', () => { Sfx.ui(800); $('#invite').classList.add('hidden'); setInvite(null); });
addEventListener('hashchange', () => { const r = readLink(location.href); if (!r) return; if (G.mode === 'title') openInvite(r); else location.reload(); });
if (invite) openInvite(invite);

// ---------------- one phone, many players: 러시안룰렛 (roulette.js, not in the Android app) and the bomb that is handed round (a variant of 원폰 모드)
const roulette = createRoulette({ Sfx, cam, toon, gun, detect: (v, n) => detectPose(v, n, 'faces'), quality: () => Q.L, medal: id => medals.add(id), weapon: () => G.weapon, title: goTitle });
$('#pmRoul')?.addEventListener('click', async () => {
  Sfx.init(); Sfx.ui(1200); titleMsg(''); closeMenus(); G.duel = G.hunt = false; G.sim = false; body.classList.remove('sim'); G.gyroOn = null;
  try { await startCamera('user'); } catch (e) { titleMsg('앞면 카메라를 켤 수 없어요. ' + NO_CAM); return; }
  D.title.classList.add('hidden'); if (!(await boot('solo'))) { goTitle(); return; }
  G.mode = 'roul'; body.classList.add('roul'); keepAwake(true); roulette.start();
});
$('#pmBomb').addEventListener('click', () => { G.pass = {}; begin('solo'); });
$('#paGot').addEventListener('click', passGot);

// the menu is shown once it is complete: guns, lettering. Pictures that do not arrive hold it up for 4 s at most
(async () => {
  try {
    if (painted) { drawArmPics(); gun.setKind(G.weapon); }
    const pics = [...document.querySelectorAll('.arms img')].map(i => i.decode().catch(() => {}));
    await Promise.race([Promise.all([heroPic(G.weapon), ...pics, document.fonts && document.fonts.ready]), wait(4000)]);
  } catch (e) { console.warn('cover art', e); }
  window.__load.done(); drawHero();
  if (!painted) for (const id of WPN_IDS) await heroPic(id);        // the other covers, so that choosing a gun shows it at once
})();

// debug hook for automated checks
window.__party = party; window.__roul = roulette; window.__net = net; window.__joinLobby = joinLobby;
window.__G = G;
window.__view = view; window.__nades = nades; window.__incoming = incoming;
window.__duel = { get s() { return DU; }, get h() { return HU; }, get o() { return outlaw; }, D: DUEL, ori };
