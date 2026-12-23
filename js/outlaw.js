// The ten wanted gunslingers of the solo duel: jointed 3D robots built from primitives and rendered to their own
// canvas, which the game draws life-size into the camera picture. Metres, feet at y = 0, facing +z (the player).
import * as THREE from '../lib/three/three.module.min.js';
import { RoundedBoxGeometry } from '../lib/three/RoundedBoxGeometry.js';
import { mergeGeometries } from '../lib/three/BufferGeometryUtils.js';

const PI = Math.PI, TAU = PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const easeOut = t => 1 - (1 - t) ** 3;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ms = time from the signal to their shot. hat: brim radius, brim curl, crown height, crown top radius
export const OUTLAWS = [
  { id: 'jack', name: '녹슨 잭', en: 'RUSTY JACK', ms: 1900, prize: 100, say: '삐걱… 삐걱… 준비됐나?', eye: 'two', glow: 0xffb040, metal: 0x8a4a28, cloth: 0x4c3d2c, trim: 0x9c8a62, coat: 'vest', hat: [0.25, 0.03, 0.13, 0.105], rust: 1, slim: 1, tall: 0.96 },
  { id: 'bonnie', name: '덜컹 보니', en: 'RATTLE BONNIE', ms: 1650, prize: 200, say: '눈 깜빡하면 끝이야.', eye: 'visor', glow: 0x6fe0ff, metal: 0x8d949c, cloth: 0x7a2430, trim: 0xd8c8a0, coat: 'poncho', hat: [0.29, 0.05, 0.12, 0.09], slim: 0.9, tall: 0.94 },
  { id: 'moro', name: '외눈 모로', en: 'ONE-EYE MORO', ms: 1450, prize: 400, say: '눈은 하나면 충분하다.', eye: 'mono', glow: 0xff3a30, metal: 0x4d5a4a, cloth: 0x2d3326, trim: 0xa9793a, coat: 'vest', hat: [0.19, 0.045, 0.14, 0.13], bowler: 1, slim: 1.14, tall: 0.98, cigar: 1 },
  { id: 'gray', name: '장의사 그레이', en: 'UNDERTAKER GRAY', ms: 1280, prize: 700, say: '치수는 벌써 재 뒀소.', eye: 'two', glow: 0xb8ff9a, metal: 0x9a9a98, cloth: 0x141418, trim: 0x6a6a70, coat: 'duster', hat: [0.17, 0.01, 0.27, 0.12], slim: 0.88, tall: 1.06 },
  { id: 'rita', name: '전갈 리타', en: 'SCORPION RITA', ms: 1140, prize: 1200, say: '한 방이면 돼. 따끔할 거야.', eye: 'visor', glow: 0xff50c0, metal: 0x3a2140, cloth: 0x7b1c56, trim: 0xe0a030, coat: 'poncho', hat: [0.32, 0.075, 0.11, 0.08], slim: 0.9, tall: 0.99, horns: 1 },
  { id: 'dutch', name: '황금니 더치', en: 'GOLD-TOOTH DUTCH', ms: 1020, prize: 2000, say: '네 목은 얼마짜리냐?', eye: 'two', glow: 0xffe060, metal: 0xb98a2c, cloth: 0x4a2a14, trim: 0xf0c860, coat: 'vest', hat: [0.3, 0.06, 0.15, 0.11], slim: 1.22, tall: 1.0, cigar: 1, teeth: 1 },
  { id: 'harper', name: '유령 하퍼', en: 'GHOST HARPER', ms: 920, prize: 3500, say: '…', eye: 'mono', glow: 0xd8f4ff, metal: 0xd4d6d8, cloth: 0xb8bcc0, trim: 0x8e98a4, coat: 'duster', hat: [0.28, 0.03, 0.13, 0.1], slim: 0.92, tall: 1.04 },
  { id: 'thunder', name: '천둥 부인', en: 'MADAME THUNDER', ms: 840, prize: 6000, say: '소리가 들릴 땐 이미 늦었어요.', eye: 'visor', glow: 0xa890ff, metal: 0x2c3050, cloth: 0x2a1c5c, trim: 0xc8c0ff, coat: 'duster', hat: [0.36, 0.05, 0.1, 0.09], slim: 0.92, tall: 1.05, horns: 1 },
  { id: 'cain', name: '번개손 카인', en: 'QUICKHAND CAIN', ms: 770, prize: 10000, say: '내 손을 본 사람은 없다.', eye: 'cross', glow: 0x50ffd0, metal: 0x22262a, cloth: 0x0f3a3a, trim: 0x30c0a0, coat: 'poncho', hat: [0.27, 0.055, 0.14, 0.1], slim: 1.02, tall: 1.05 },
  { id: 'zero', name: '석양의 제로', en: 'SUNDOWN ZERO', ms: 700, prize: 20000, say: '해가 지기 전에 끝내자.', eye: 'cross', glow: 0xff5a1a, metal: 0x17151a, cloth: 0x5a0d10, trim: 0xe8a028, coat: 'duster', hat: [0.34, 0.06, 0.17, 0.11], slim: 1.12, tall: 1.16, horns: 1, boss: 1 },
];

// ---------------------------------------------------------------- textures: worn metal and coarse cloth
function noiseTex(size, paint) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'); paint(x, size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
function wornTex(rust) {
  const t = noiseTex(256, (x, s) => {
    x.fillStyle = '#d8d8d8'; x.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) {
      const r = 4 + Math.random() ** 3 * 46, px = Math.random() * s, py = Math.random() * s, d = Math.random() < 0.6;
      for (const ox of [0, -s, s]) for (const oy of [0, -s, s]) {
        const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, r);
        const c = rust && d ? '96,44,18' : d ? '60,58,60' : '250,248,240';
        g.addColorStop(0, `rgba(${c},${0.22 + rust * 0.2})`); g.addColorStop(1, `rgba(${c},0)`);
        x.fillStyle = g; x.fillRect(px + ox - r, py + oy - r, r * 2, r * 2);
      }
    }
    x.strokeStyle = 'rgba(255,255,255,.5)';
    for (let i = 0; i < 70; i++) { x.lineWidth = 0.4 + Math.random(); const a = Math.random() * TAU, l = 6 + Math.random() * 34, px = Math.random() * s, py = Math.random() * s; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); }
  });
  t.colorSpace = THREE.SRGBColorSpace; return t;
}
function clothTex() {
  const t = noiseTex(256, (x, s) => {
    x.fillStyle = '#cfcac2'; x.fillRect(0, 0, s, s);
    for (let i = 0; i < s; i += 2) { x.fillStyle = `rgba(0,0,0,${0.1 + Math.random() * 0.16})`; x.fillRect(i, 0, 1, s); x.fillRect(0, i, s, 1); }
    for (let i = 0; i < 90; i++) { const r = 10 + Math.random() * 40, px = Math.random() * s, py = Math.random() * s, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, `rgba(${Math.random() < 0.5 ? '40,30,20' : '255,235,205'},.16)`); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }
  });
  t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(3, 2); return t;
}

// ---------------------------------------------------------------- building
const add = (g, mat, p, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = m.receiveShadow = !mat.isMeshBasicMaterial; p.add(m); return m; };
const box = (w, h, d, r = 0.2) => new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * r);
const cyl = (a, b, h, n = 20, open = false, t0 = 0, tl = TAU) => new THREE.CylinderGeometry(a, b, h, n, 1, open, t0, tl);
const ball = r => new THREE.SphereGeometry(r, 20, 14);
const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 6, 16);
const joint = (p, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };

// hanging cloth: an open tube with folds that deepen towards a ragged hem; gap = opening at the front (radians)
function drape(rTop, rBot, h, gap, depth = 0.75, folds = 9, seed = 1, rag = 1) {
  const nx = 72, ny = 14, pos = [], uv = [], idx = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const v = j / ny, u = i / nx, a = gap / 2 + u * (TAU - gap);             // a = 0 is the front
    const r = lerp(rTop, rBot, v ** 0.8) * (1 + 0.1 * v * Math.sin(a * folds + seed) + 0.05 * v * Math.sin(a * folds * 1.9 + seed * 3));
    const ragged = rag && j === ny ? 0.022 * Math.sin(a * 23 + seed) + 0.016 * Math.sin(a * 41) : 0;
    pos.push(Math.sin(a) * r, -h * v + ragged, Math.cos(a) * r * depth); uv.push(u * 2, v);
    if (i < nx && j < ny) { const k = j * (nx + 1) + i; idx.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
// a flat ribbon that follows the folds of a drape at height v
function stripe(r0, v, depth, folds, seed) {
  const n = 96, pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j < 2; j++) {
    const a = i / n * TAU, r = (r0 + 0.006 + j * 0.014) * (1 + 0.1 * v * Math.sin(a * folds + seed) + 0.05 * v * Math.sin(a * folds * 1.9 + seed * 3));
    pos.push(Math.sin(a) * r, -j * 0.026, Math.cos(a) * r * depth); uv.push(i / 12, j);
    if (i < n && !j) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
// one lathe for brim + crown, brim curled up at the sides
function hatGeo([brim, curl, ch, ct], bowler) {
  const p = [[0.0, ch], [ct * 0.5, ch * (bowler ? 0.985 : 0.93)], [ct * 0.86, ch * (bowler ? 0.86 : 1)], [ct, ch * (bowler ? 0.6 : 0.93)], [0.123, 0.03], [0.128, 0.008], [brim * 0.72, 0.004], [brim, 0.012], [brim, 0.002], [brim * 0.7, -0.008], [0.115, -0.006]].map(q => new THREE.Vector2(...q));
  const g = new THREE.LatheGeometry(p, 56), a = g.attributes.position;
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i), y = a.getY(i), z = a.getZ(i), r = Math.hypot(x, z);
    if (r > 0.13 && y < 0.03) a.setY(i, y + curl * 1.45 * ((r - 0.12) / (brim - 0.12)) ** 2 * ((x / r) ** 2 * 1.5 - 0.12));
    else if (!bowler && y > ch * 0.8 && Math.abs(x) < 0.035) a.setY(i, y - 0.024);          // the crease along the crown
  }
  g.computeVertexNormals(); return g;
}
function revolver(M) {
  const g = new THREE.Group();                           // grip at the origin, barrel along -y (it hangs in the hand)
  add(box(0.03, 0.05, 0.09), M.dark, g, 0, 0, -0.03, 0.35);
  add(box(0.032, 0.1, 0.05), M.steel, g, 0, -0.06, 0.012);
  add(cyl(0.03, 0.03, 0.062, 12), M.steel, g, 0, -0.085, 0.012);
  add(cyl(0.013, 0.015, 0.2, 10), M.steel, g, 0, -0.21, 0.026);
  add(cyl(0.017, 0.017, 0.012, 10), M.trim, g, 0, -0.305, 0.026);
  add(box(0.006, 0.01, 0.018), M.trim, g, 0, -0.3, 0.046);
  const mz = joint(g, 0, -0.33, 0.026);
  return { g, mz };
}

function build(o, TX) {
  const std = (color, metalness, roughness, e = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...e });
  const worn = o.rust ? TX.rust : TX.worn;
  const M = {
    metal: std(o.metal, 0.72, 0.44, { map: worn, bumpMap: worn, bumpScale: 0.6 }), steel: std(0x858b94, 0.85, 0.32, { map: TX.worn }), dark: std(0x1b1c20, 0.55, 0.55),
    trim: std(o.trim, 0.8, 0.34, { map: TX.worn }), leather: std(0x3a2214, 0.05, 0.62, { map: TX.cloth }),
    cloth: std(o.cloth, 0, 0.92, { map: TX.cloth, bumpMap: TX.cloth, bumpScale: 1.2, side: THREE.DoubleSide }), hat: std(new THREE.Color(o.cloth).multiplyScalar(0.72), 0, 0.88, { map: TX.cloth, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ color: o.glow, toneMapped: false }),
  };
  const s = o.slim, root = new THREE.Group(), B = { root };
  const fall = B.fall = joint(root, 0, 0, 0);                    // tips over backwards from the heels
  const hips = B.hips = joint(fall, 0, 0.98, 0);
  // legs: a wide, slightly bowed stance
  B.leg = [];
  for (const d of [-1, 1]) {
    const th = joint(hips, d * 0.1 * s, -0.03, 0); th.rotation.z = d * 0.13;
    add(cap(0.066 * s, 0.26), M.cloth, th, 0, -0.2, 0); add(ball(0.066), M.steel, th, 0, -0.43, 0.004);
    add(box(0.1, 0.11, 0.05, 0.35), M.metal, th, 0, -0.43, 0.052);
    const sh = joint(th, 0, -0.43, 0); sh.rotation.z = -d * 0.09;
    add(cyl(0.062, 0.05, 0.36, 14), M.metal, sh, 0, -0.22, 0); add(cyl(0.028, 0.028, 0.3, 10), M.steel, sh, d * 0.055, -0.2, -0.02);
    add(cyl(0.082, 0.064, 0.2, 18), M.leather, sh, 0, -0.33, 0); add(cyl(0.085, 0.085, 0.022, 18), M.trim, sh, 0, -0.235, 0);
    const ft = joint(sh, 0, -0.46, 0); ft.rotation.set(0, d * 0.32, -d * 0.04);
    add(box(0.105, 0.085, 0.25, 0.4), M.leather, ft, 0, 0.0, 0.055); add(box(0.112, 0.022, 0.265, 0.3), M.dark, ft, 0, -0.045, 0.055);
    add(new THREE.TorusGeometry(0.032, 0.006, 6, 10), M.trim, ft, 0, 0.0, -0.115, 0, PI / 2);
    B.leg.push({ th, sh, ft });
  }
  add(box(0.27 * s, 0.15, 0.19, 0.3), M.dark, hips, 0, 0, 0);
  // gun belt, slung low to the right (the viewer's left)
  const belt = add(new THREE.TorusGeometry(0.165 * s, 0.021, 8, 40), M.leather, hips, 0, -0.005, 0, PI / 2, 0.14); belt.scale.set(1, 0.8, 1.9);
  add(box(0.075, 0.055, 0.02, 0.25), M.trim, hips, 0.01, 0.0, 0.14 * s + 0.01); add(new THREE.CircleGeometry(0.014, 6), M.glow, hips, 0.01, 0, 0.14 * s + 0.0215);
  for (let i = 0; i < 9; i++) { const a = 0.5 + i * 0.2; add(cyl(0.006, 0.006, 0.036, 6), M.trim, hips, Math.sin(a) * 0.182 * s, 0.0, Math.cos(a) * 0.15 * s); }
  const hol = joint(hips, -0.185 * s, -0.09, 0.02); hol.rotation.z = -0.1;
  add(box(0.05, 0.2, 0.1, 0.35), M.leather, hol, 0, -0.06, 0); add(box(0.054, 0.022, 0.106, 0.3), M.trim, hol, 0, 0.0, 0);
  B.holGun = revolver(M).g; B.holGun.position.set(0, 0.075, 0); hol.add(B.holGun);
  // torso
  const spine = B.spine = joint(hips, 0, 0.07, 0);
  add(cyl(0.08, 0.095, 0.16, 16), M.dark, spine, 0, 0.07, 0); for (const y of [0.03, 0.075, 0.12]) add(new THREE.TorusGeometry(0.093, 0.011, 8, 26), M.steel, spine, 0, y, 0, PI / 2);
  for (const d of [-1, 1]) add(cyl(0.013, 0.013, 0.17, 8), M.steel, spine, d * 0.1, 0.08, 0.04, 0, 0, d * 0.12);
  const chest = B.chest = joint(spine, 0, 0.14, 0);
  const ch = add(cyl(0.2 * s, 0.13 * s, 0.32, 10), M.metal, chest, 0, 0.17, 0, 0, PI / 10); ch.scale.z = 0.7;
  add(box(0.34 * s, 0.075, 0.2, 0.45), M.metal, chest, 0, 0.32, 0);
  add(box(0.13, 0.15, 0.05, 0.3), M.dark, chest, 0.0, 0.19, 0.125 * s); for (let i = 0; i < 4; i++) add(box(0.1, 0.012, 0.02, 0.3), M.steel, chest, 0, 0.14 + i * 0.03, 0.15 * s);
  const st = new THREE.Shape(); for (let i = 0; i < 12; i++) { const r = i % 2 ? 0.02 : 0.042, a = i / 12 * TAU; st[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r); }
  add(new THREE.ExtrudeGeometry(st, { depth: 0.006, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 }), M.trim, chest, 0.1 * s, 0.275, 0.137 * s, -0.12, 0.25);
  for (const d of [-1, 1]) { const sp = add(ball(0.082), M.metal, chest, d * 0.23 * s, 0.31, 0); sp.scale.set(1, 0.95, 1.05); add(new THREE.TorusGeometry(0.076, 0.008, 6, 22), M.trim, chest, d * 0.235 * s, 0.31, 0, 0, PI / 2); }
  // bandolier across the chest
  if (o.coat === 'vest') {
    const bd = joint(chest, 0, 0.17, 0); bd.rotation.z = 0.72; bd.scale.z = 0.8;
    add(new THREE.TorusGeometry(0.215 * s, 0.016, 6, 44), M.leather, bd, 0, 0, 0, PI / 2).scale.set(1, 1, 2.2);
    for (let i = -5; i <= 5; i++) { const a = i * 0.17; add(cyl(0.0085, 0.0085, 0.052, 8), M.trim, bd, Math.sin(a) * 0.236 * s, 0, Math.cos(a) * 0.236 * s); }
    add(drape(0.212 * s, 0.205 * s, 0.4, 1.5, 0.76, 6, 2), M.cloth, chest, 0, 0.35, 0);
  }
  B.coat = joint(chest, 0, 0.36, 0);
  if (o.coat === 'poncho') {
    add(drape(0.1, 0.42 * s, 0.62, 0, 0.72, 7, 4), M.cloth, B.coat, 0, 0.03, 0);
    for (const [y, r] of [[-0.47, 0.375], [-0.52, 0.392]]) { const v = (0.03 - y) / 0.62, R0 = lerp(0.1, 0.42 * s, v ** 0.8); add(stripe(R0, v, 0.72, 7, 4), M.trim, B.coat, 0, y, 0); }
  } else if (o.coat === 'duster') {
    B.tail = joint(chest, 0, 0.02, 0); add(drape(0.196 * s, 0.33 * s, 0.98, 1.25, 0.82, 6, 5), M.cloth, B.tail);
    add(drape(0.232 * s, 0.206 * s, 0.4, 1.0, 0.8, 6, 5, 0), M.cloth, B.coat, 0, 0.0, 0);
    for (const d of [-1, 1]) add(drape(0.07, 0.115, 0.17, 0, 1, 4, 3 + d), M.cloth, chest, d * 0.225 * s, 0.385, 0, 0, 0, d * 0.35);        // shoulder capes
    for (const d of [-1, 1]) add(box(0.075, 0.26, 0.018, 0.3), M.hat, B.coat, d * 0.1 * s, -0.1, 0.165 * s, -0.08, d * 0.45, d * 0.24);
  }
  // neck, bandana, head
  add(cyl(0.045, 0.055, 0.12, 14), M.steel, chest, 0, 0.4, 0);
  add(new THREE.TorusGeometry(0.075, 0.03, 10, 26), o.coat === 'poncho' ? M.hat : new THREE.MeshStandardMaterial({ color: o.trim, roughness: 0.9, map: TX.cloth }), chest, 0, 0.39, 0.0, PI / 2 + 0.12);
  const head = B.head = joint(chest, 0, 0.445, 0); head.scale.setScalar(1.14);
  const sk = add(ball(0.112), M.metal, head, 0, 0.11, -0.005); sk.scale.set(0.92, 1.12, 1);
  add(box(0.15, 0.1, 0.13, 0.32), M.metal, head, 0, 0.03, 0.03); add(box(0.172, 0.055, 0.12, 0.3), M.dark, head, 0, 0.108, 0.052);
  for (const d of [-1, 1]) { add(cyl(0.03, 0.03, 0.03, 14), M.trim, head, d * 0.105, 0.095, 0, 0, 0, PI / 2); add(cyl(0.004, 0.004, 0.05, 6), M.steel, head, d * 0.066, 0.02, 0.09, 0.2); }
  for (let i = -2; i <= 2; i++) add(box(0.018, 0.034, 0.012, 0.3), o.teeth ? M.trim : M.steel, head, i * 0.022, 0.018, 0.096);
  B.eyes = joint(head, 0, 0.11, 0.113);
  if (o.eye === 'two') for (const d of [-1, 1]) { add(new THREE.TorusGeometry(0.024, 0.006, 8, 20), M.steel, head, d * 0.042, 0.11, 0.112); add(new THREE.CircleGeometry(0.018, 20), M.glow, B.eyes, d * 0.042, 0, 0.002); }
  else if (o.eye === 'visor') add(box(0.14, 0.015, 0.008, 0.4), M.glow, B.eyes);
  else if (o.eye === 'mono') { add(new THREE.TorusGeometry(0.034, 0.009, 8, 26), M.trim, head, 0, 0.11, 0.114); add(new THREE.CircleGeometry(0.026, 24), M.glow, B.eyes, 0, 0, 0.003); add(new THREE.CircleGeometry(0.009, 16), M.dark, B.eyes, 0, 0, 0.005); }
  else { add(box(0.14, 0.013, 0.008, 0.4), M.glow, B.eyes); add(box(0.013, 0.075, 0.008, 0.4), M.glow, B.eyes, 0, -0.018, 0.001); }
  if (o.horns) for (const d of [-1, 1]) add(new THREE.ConeGeometry(0.018, 0.12, 10), M.trim, head, d * 0.125, 0.15, 0, 0, 0, -d * 1.0);
  if (o.cigar) { add(cyl(0.008, 0.008, 0.075, 8), M.leather, head, 0.04, 0.0, 0.13, PI / 2 - 0.15, 0, -0.35); add(ball(0.009), new THREE.MeshBasicMaterial({ color: 0xff6a20, toneMapped: false }), head, 0.052, -0.006, 0.168); }
  const hat = B.hat = joint(head, 0, 0.165, -0.008); 
  add(hatGeo(o.hat, o.bowler), M.hat, hat); add(cyl(0.1275, 0.1345, 0.032, 40, true), M.trim, hat, 0, 0.026, 0);
  // arms
  B.arm = [];
  for (const d of [-1, 1]) {                                  // [0] = gun arm (robot's right, the viewer's left)
    const up = joint(chest, d * 0.245 * s, 0.31, 0);
    add(cap(0.05, 0.15), o.coat === 'duster' ? M.cloth : M.dark, up, 0, -0.13, 0);
    if (o.coat !== 'duster') { add(cyl(0.056, 0.05, 0.11, 14), M.metal, up, 0, -0.15, 0); for (const z of [-1, 1]) add(cyl(0.009, 0.009, 0.2, 8), M.steel, up, d * 0.03, -0.15, z * 0.045); } add(ball(0.05), M.metal, up, 0, -0.27, 0);
    const fo = joint(up, 0, -0.27, 0);
    add(cyl(0.05, 0.036, 0.2, 14), o.coat === 'duster' ? M.cloth : M.metal, fo, 0, -0.13, 0); add(cyl(0.05, 0.054, 0.05, 16), M.trim, fo, 0, -0.21, 0);
    const ha = joint(fo, 0, -0.27, 0);
    add(box(0.05, 0.08, 0.075, 0.35), M.dark, ha, 0, -0.02, 0);
    const fing = [];
    for (let i = 0; i < 4; i++) { const f = joint(ha, 0, -0.055, -0.027 + i * 0.018); add(cap(0.0088, 0.045), M.steel, f, 0, -0.03, 0); fing.push(f); }
    add(cap(0.0095, 0.035), M.steel, ha, -d * 0.02, -0.03, 0.045, -0.7);
    B.arm.push({ up, fo, ha, fing });
  }
  const gun = revolver(M); B.gun = gun.g; B.mz = gun.mz; B.gun.position.set(0, -0.055, 0.02); B.gun.scale.setScalar(1.35); B.arm[0].ha.add(B.gun);
  // one mesh per joint and material: a few dozen draw calls instead of hundreds
  const groups = []; root.traverse(g => { if (!g.isMesh) groups.push(g); });
  for (const g of groups) {
    const by = new Map();
    for (const m of g.children) if (m.isMesh) { if (!by.has(m.material)) by.set(m.material, []); by.get(m.material).push(m); }
    for (const [mat, list] of by) {
      if (list.length < 2) continue;
      const geo = mergeGeometries(list.map(m => { m.updateMatrix(); const q = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix); q.clearGroups(); return q; }), false);
      for (const m of list) { g.remove(m); m.geometry.dispose(); }
      add(geo, mat, g);
    }
  }
  root.scale.setScalar(o.tall);
  B.dispose = () => { root.traverse(m => m.geometry && m.geometry.dispose()); for (const k in M) M[k].dispose(); };
  return B;
}

// ---------------------------------------------------------------- stage
// The picture covers a window in the plane of the robot: x -W2..W2, y Y0..Y1, seen from `eye` metres up at distance `dist`.
export const STAGE = { W2: 1.2, Y0: -0.4, Y1: 2.6, dist: 3.4, eye: 1.4 };
export function createOutlaw() {
  const cv = document.createElement('canvas');
  let R;
  try { R = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, premultipliedAlpha: true }); } catch (e) { return null; }
  R.toneMapping = THREE.ACESFilmicToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.setClearColor(0, 0);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(), bust = new THREE.PerspectiveCamera(21, 0.8, 0.1, 10);
  const TX = { worn: wornTex(0), rust: wornTex(1), cloth: clothTex() };
  // a dusky street for reflections: dark ground, bright horizon, soft window lights
  const pm = new THREE.PMREMGenerator(R), es = new THREE.Scene();
  const sky = noiseTex(128, (x, s) => { const g = x.createLinearGradient(0, 0, 0, s); g.addColorStop(0, '#8b95a5'); g.addColorStop(0.42, '#c9c0b4'); g.addColorStop(0.5, '#f0d8b4'); g.addColorStop(0.54, '#4a4038'); g.addColorStop(1, '#15120f'); x.fillStyle = g; x.fillRect(0, 0, s, s); });
  sky.colorSpace = THREE.SRGBColorSpace; es.add(new THREE.Mesh(new THREE.SphereGeometry(5, 24, 16), new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide })));
  for (const [x, y, z, w, h, c] of [[-3, 2.6, 2.6, 1.6, 2, 5], [3.4, 1.4, 1, 0.8, 2.4, 3], [0, 4, -1, 2.5, 1.4, 3]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c, c * 0.95, c * 0.86), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 1, 0); es.add(m); }
  scene.environment = pm.fromScene(es, 0.03).texture;
  const key = new THREE.DirectionalLight(0xfff0dc, 3.6); key.position.set(-2.2, 4, 3); key.target.position.set(0, 1, 0); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 1.6, bottom: -1.6, near: 1, far: 9 }); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.012; key.shadow.radius = 5;
  const rim = new THREE.DirectionalLight(0xffb070, 1.7); rim.position.set(2.4, 2.4, -3);
  const mzl = new THREE.PointLight(0xffb050, 0, 4); scene.add(key, key.target, rim, mzl);
  // match the brightness and tint of the room
  const pc = document.createElement('canvas'); pc.width = pc.height = 8; const px = pc.getContext('2d', { willReadFrequently: true });
  let amb = [0.45, 0.45, 0.45], ambT = 0;
  function sample(src, t) {
    if (!src || t - ambT < 0.4) return; ambT = t;
    try { px.drawImage(src, 0, 0, 8, 8); const d = px.getImageData(0, 0, 8, 8).data, s = [0, 0, 0]; for (let i = 0; i < 256; i++) if (i % 4 < 3) s[i % 4] += d[i] / 16320; if (s[0] + s[1] + s[2] > 0.01) amb = amb.map((v, i) => lerp(v, s[i], 0.5)); } catch (e) { /* no frame yet */ }
  }
  let B = null, spec = null; const v = new THREE.Vector3();
  function set(o) { if (B) { scene.remove(B.root); B.dispose(); } spec = o; B = build(o, TX); scene.add(B.root); }

  // s: { t, draw: 0..1 (gun coming up), shot: s since their shot or -1, hit: s since they were hit or -1, won: s or -1, tense: 0..1 }
  function pose(s) {
    const t = s.t, br = Math.sin(t * 1.7), d = s.draw, h = s.hit, dead = h >= 0;
    const [ga, la] = B.arm;
    const kick = s.shot >= 0 ? Math.exp(-s.shot * 9) : 0, w = s.won > 0.5 ? smooth(0.5, 0.9, s.won) : 0;
    const out = d > 0.22; B.gun.visible = out; B.holGun.visible = !out;
    // gun arm: hovering over the holster -> straight at the player -> (won) muzzle up, blowing the smoke away
    const reach = smooth(0, 0.24, d), up = easeOut(clamp((d - 0.24) / 0.76, 0, 1)), tw = Math.sin(t * 9) * 0.03 * (1 - d) * (0.3 + s.tense);
    ga.up.rotation.set(lerp(lerp(0.34, 0.5, reach), -1.5, up) - kick * 0.1 + w * 0.65, 0, lerp(-0.42, -0.02, up));
    ga.fo.rotation.set(lerp(lerp(-0.62, -0.78, reach), -0.06, up) - kick * 0.3 - w * 1.6, 0, lerp(0.5, 0.03, up));
    ga.ha.rotation.set(lerp(0.25, 0, up) + tw - kick * 0.25, 0, lerp(0.1, 0, up));
    ga.fing.forEach((f, i) => { f.rotation.x = 0; f.rotation.z = out ? 1.7 : -0.35 + 0.25 * Math.sin(t * 7 + i * 0.9) * (0.35 + s.tense); f.scale.y = out ? 0.8 : 1; });
    la.up.rotation.set(0.12 + br * 0.015 + d * 0.25, 0, 0.3); la.fo.rotation.set(-0.5 - d * 0.3, 0, -0.35); la.fing.forEach((f, i) => { f.rotation.z = -0.3 - i * 0.04; });
    B.hips.position.set(0, 0.98 + br * 0.003 - d * 0.03, 0); B.hips.rotation.y = d * 0.22;
    B.spine.rotation.set(0.05 + br * 0.012 - kick * 0.12, 0, 0); B.chest.rotation.set(br * 0.01, -d * 0.14, 0);
    B.head.rotation.set(0.09 - d * 0.07 - w * 0.12, Math.sin(t * 0.6) * 0.05 * (1 - d) - d * 0.08, 0.03 * Math.sin(t * 0.43));
    B.coat.rotation.set(br * 0.015 + kick * 0.05, 0, 0.012 * Math.sin(t * 1.1)); if (B.tail) B.tail.rotation.set(0.03 * Math.sin(t * 1.3) + d * 0.06, 0, 0.025 * Math.sin(t * 0.9));
    B.fall.rotation.set(0, 0, 0); B.fall.position.set(0, 0, 0); B.hat.position.set(0, 0.165, -0.008); B.hat.rotation.set(-0.13, 0, 0.02);
    B.eyes.visible = true;
    if (dead) {
      const k = clamp(h / 0.85, 0, 1), f = k * k * (1.25 - 0.25 * k), j = Math.exp(-h * 7);
      B.fall.rotation.set(-1.45 * f, 0.35 * f, 0.1 * f); B.fall.position.set(0, 0.06 * f, -0.12 * easeOut(k));
      B.spine.rotation.x = -0.5 * j - 0.12 * f; B.head.rotation.set(0.5 * j - 0.35 * f, 0.3 * f, 0.2 * f);
      ga.up.rotation.set(-1.2 * easeOut(k), 0, -0.4 - 0.9 * easeOut(k)); ga.fo.rotation.set(-0.5, 0, 0); la.up.rotation.set(-1.1 * easeOut(k), 0, 0.4 + 0.9 * easeOut(k)); la.fo.rotation.set(-0.4, 0, 0);
      const e = Math.min(h, 1.3); B.hat.position.set(0.25 * e, 0.165 + 2.1 * e - 2.6 * e * e, -0.3 * e); B.hat.rotation.set(0.1 + 7 * e, 0, 4 * e);   // the hat flies off
      B.eyes.visible = h < 0.9 && Math.sin(h * 70) > -0.3;
    }
  }
  function render(px1, s, src) {
    if (!B) return;
    sample(src, s.t);
    const W = Math.round(clamp(px1, 200, 1000)), H = Math.round(W * (STAGE.Y1 - STAGE.Y0) / (2 * STAGE.W2));
    if (cv.width !== W || cv.height !== H) R.setSize(W, H, false);
    pose(s);
    const lum = (amb[0] + amb[1] + amb[2]) / 3, ex = clamp(0.72 + lum * 1.3, 0.8, 1.7), m = lum + 0.08;
    R.toneMappingExposure = ex; key.color.setRGB(...amb.map(c => lerp(1, (c + 0.08) / m, 0.65)));
    if (s.shot >= 0 && s.shot < 0.09) { B.root.updateMatrixWorld(true); B.mz.getWorldPosition(mzl.position); mzl.position.z += 0.15; mzl.intensity = 9; } else mzl.intensity = 0;
    const n = 0.5, k = n / STAGE.dist; cam.position.set(0, STAGE.eye, STAGE.dist); cam.near = n; cam.far = 12;
    cam.projectionMatrix.makePerspective(-STAGE.W2 * k, STAGE.W2 * k, (STAGE.Y1 - STAGE.eye) * k, (STAGE.Y0 - STAGE.eye) * k, n, 12); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    R.render(scene, cam);
  }
  // wanted-poster portrait into a 2D canvas
  function portrait(c) {
    pose({ t: 1.2, draw: 0, shot: -1, hit: -1, won: -1, tense: 0 });
    const w = c.width, h = c.height; R.setSize(w, h, false); R.toneMappingExposure = 1.7; mzl.intensity = 0; key.color.set(0xffffff);
    const y = 1.72 * spec.tall; bust.aspect = w / h; bust.position.set(-0.6, y - 0.12, 2.75); bust.lookAt(0, y - 0.02, 0); bust.updateProjectionMatrix();
    R.render(scene, bust); const x = c.getContext('2d'); x.clearRect(0, 0, w, h); x.drawImage(cv, 0, 0);
  }
  const at = (o, x = 0, y = 0, z = 0) => { o.localToWorld(v.set(x, y, z)); return [v.x, v.y, v.z]; };
  // world positions the game needs: pose landmarks (MediaPipe numbering) and the muzzle
  function joints() {
    B.root.updateMatrixWorld(true);
    const [g, l] = B.arm, [lg0, lg1] = B.leg;
    return { 0: at(B.head, 0, 0.1, 0.11), 7: at(B.head, -0.11, 0.1, 0), 8: at(B.head, 0.11, 0.1, 0), 11: at(g.up), 12: at(l.up), 13: at(g.fo), 14: at(l.fo), 15: at(g.ha), 16: at(l.ha),
      23: at(lg0.th), 24: at(lg1.th), 25: at(lg0.sh), 26: at(lg1.sh), 27: at(lg0.ft), 28: at(lg1.ft), muzzle: at(B.mz) };
  }
  // where a world point lands in the picture plane (metres from the robot's feet)
  const flat = ([x, y, z]) => { const k = STAGE.dist / (STAGE.dist - z); return { x: x * k, y: STAGE.eye + (y - STAGE.eye) * k }; };
  return { cv, flat, set, render, portrait, joints, get spec() { return spec; } };
}
