// First-person weapons, modeled in 3D (three.js) and composited onto the game canvas each frame.
//   rifle  : HX-02 "HORNET"  electromagnetic pulse carbine (bullpup, full auto)
//   sniper : LX-09 "LANCE"   charged positron-style long rifle (semi auto, scope)
//   gatling: TY-20 "TYPHOON" rotary cannon · gravity: GV-3 "COLLAPSE" singularity launcher · disc: RB-5 "RIPSAW" saw-blade launcher
// Everything is built from extruded armour profiles + primitives, so there is no model file to download.
// Look: comic book. Flat tones, printed dots and ink outlines (toonmat.js); the brightness and tint of the room
// are sampled from the camera, so the gun still belongs to the place you are standing in.
import * as THREE from '../lib/three/three.module.min.js';
import { RoundedBoxGeometry } from '../lib/three/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from '../lib/three/BufferGeometryUtils.js';
import { createGun as createGun2d } from './gun2d.js';
import { toon, flat, createInk } from './toonmat.js';
import * as K from './comic.js';

// reload timeline of the weapon in hand (fractions of its reload time) — shared with main.js for sounds / ammo.
// setKind() overwrites the values, because every weapon has its own choreography.
const RL0 = { eject: 0.13, fetch: 0.27, seat: 0.55, rack: 0.68, ready: 0.86 };
export const RL = { ...RL0 };

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const spike = (p, at, w) => (p < at ? 0 : Math.exp(-(p - at) / w));
const easeIn = t => t * t * t;
const easeOut = t => 1 - (1 - t) ** 3;
const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const rnd = (a, b) => a + Math.random() * (b - a);
const PI = Math.PI, TAU = PI * 2;

// ------------------------------------------------------------------ helpers

// side profile (u = along the barrel from the butt, v = up) extruded sideways by `w`, with rounded edges
function prism(pts, w, bevel = 0.004) {
  const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
  const b = Math.min(bevel * 1.15, w * 0.3);
  let g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, w - b * 2), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: b > 0.0015 ? 3 : 1, curveSegments: 4 });
  g.translate(0, 0, -(w - b * 2) / 2);
  g.rotateY(PI / 2);              // u -> -z (forward), extrusion -> x
  g.deleteAttribute('uv');
  g = toCreasedNormals(g, 0.62);  // smooth across the bevels, hard at real corners
  return g;
}
// box positioned in gun space: x (side), v (up), u (along) — edges rounded so they catch highlights
function boxAt(w, h, len, x, v, u) {
  const m = Math.min(w, h, len);
  const g = m > 0.0055 ? new RoundedBoxGeometry(w, h, len, 2, Math.min(0.0032, m * 0.24)) : new THREE.BoxGeometry(w, h, len);
  g.translate(x, v, -u);
  return g;
}
function cylAt(r0, r1, len, x, v, u, seg = 20) {
  const g = new THREE.CylinderGeometry(r1, r0, len, seg);   // r0 at the rear, r1 at the front
  g.rotateX(-PI / 2);
  g.translate(x, v, -u);
  return g;
}
function capsuleBetween(a, b, r, mat) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len), 4, 10), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  return m;
}
// a sub-assembly that moves on its own (baked separately from the body)
function part(g) { const p = new THREE.Group(); p.userData.keep = true; g.add(p); return p; }
// turn a part around a point other than its origin
function hinge(o, py, pz, rx) { const c = Math.cos(rx), n = Math.sin(rx); o.rotation.x = rx; o.position.y = py - (py * c - pz * n); o.position.z = pz - (py * n + pz * c); }
// 0 -> 1 -> 0 slide: slams back, returns slower
const slide = (t, back, ret) => (t < 0 || t > back + ret ? 0 : t < back ? easeOut(t / back) : 1 - easeInOut((t - back) / ret));
// choreography: keys [p, x, y, z, rx, ry, rz, ease] (ease: 1 slam in, 2 shoot out, default smooth); [p] or [p, ease] = resting pose
const EASE = [t => t * t * (3 - 2 * t), easeIn, easeOut];
function track(keys, p, home, o) {
  let i = 0; while (i < keys.length - 1 && p >= keys[i + 1][0]) i++;
  const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)], t = b === a ? 0 : clamp((p - a[0]) / (b[0] - a[0]), 0, 1), e = EASE[(b.length > 2 ? b[7] : b[1]) || 0](t), v = (k, j) => (k.length > 2 ? k[j + 1] || 0 : home[j] || 0);
  for (let j = 0; j < 6; j++) o[j] = lerp(v(a, j), v(b, j), e);
  return o;
}
function mesh(g, mat, parent) { const m = new THREE.Mesh(g, mat); parent.add(m); return m; }

// Merge every static mesh of a group into one mesh per material (few draw calls, so shadows stay cheap),
// and give everything consistent box-projected UVs in metres for the micro-surface maps.
function boxUV(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); } else if (ay >= az) { u = p.getX(i); v = p.getZ(i); } else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u; uv[i * 2 + 1] = v;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
function bake(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const byMat = new Map(), dead = [];
  group.traverse(o => {
    if (!o.isMesh || o === group) return;
    for (let p = o; p && p !== group; p = p.parent) if (p.userData.keep) return;
    const mat = o.material;
    if (mat.transparent || !(mat.isToon || mat.isMeshBasicMaterial)) return;
    let g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.clearGroups();
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat).push(g); dead.push(o);
  });
  for (const o of dead) { o.parent.remove(o); o.geometry.dispose(); }
  const made = [];
  for (const [mat, list] of byMat) {
    const g = mergeGeometries(list, false);
    boxUV(g);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = !!mat.isToon;
    group.add(m); made.push(m);
  }
  bakeAO(made.filter(m => m.material.isToon), made);
}

// Ambient occlusion baked per vertex: every triangle near a vertex, in front of its surface, blocks some
// of the sky it sees. Stored in an 'ao' attribute and applied to indirect light only (see withAO).
function bakeAO(receivers, occluders) {
  const R = 0.045, R2 = R * R, inv = 1 / R;
  const tc = [], grid = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (const m of occluders) {
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      e1.subVectors(b, a); e2.subVectors(c, a); e1.cross(e2);
      const area = e1.length() * 0.5;
      if (area < 1e-8) continue;
      // big faces are split into a few samples so their occlusion is spread out
      const n = area > 4e-4 ? 4 : 1;
      for (let k = 0; k < n; k++) {
        let u = n === 1 ? 1 / 3 : Math.random(), v = n === 1 ? 1 / 3 : Math.random();
        if (u + v > 1) { u = 1 - u; v = 1 - v; }
        const x = a.x + (b.x - a.x) * u + (c.x - a.x) * v, y = a.y + (b.y - a.y) * u + (c.y - a.y) * v, z = a.z + (b.z - a.z) * u + (c.z - a.z) * v;
        const id = tc.length / 7;
        tc.push(x, y, z, area / n, e1.x / (area * 2), e1.y / (area * 2), e1.z / (area * 2));
        const key = `${Math.floor(x * inv)},${Math.floor(y * inv)},${Math.floor(z * inv)}`;
        let cell = grid.get(key); if (!cell) grid.set(key, cell = []); cell.push(id);
      }
    }
  }
  for (const m of receivers) {
    const p = m.geometry.attributes.position, nr = m.geometry.attributes.normal;
    const ao = new Float32Array(p.count), memo = new Map();
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i), nx = nr.getX(i), ny = nr.getY(i), nz = nr.getZ(i);
      const mk = `${Math.round(px * 2e3)},${Math.round(py * 2e3)},${Math.round(pz * 2e3)},${Math.round(nx * 8)},${Math.round(ny * 8)},${Math.round(nz * 8)}`;
      const hit = memo.get(mk);
      if (hit !== undefined) { ao[i] = hit; continue; }
      // sample a little above the surface so the vertex's own faces don't count
      const sx = px + nx * 0.0015, sy = py + ny * 0.0015, sz = pz + nz * 0.0015;
      const gx = Math.floor(sx * inv), gy = Math.floor(sy * inv), gz = Math.floor(sz * inv);
      let occ = 0;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const cell = grid.get(`${gx + dx},${gy + dy},${gz + dz}`);
        if (!cell) continue;
        for (const id of cell) {
          const o = id * 7, ddx = tc[o] - sx, ddy = tc[o + 1] - sy, ddz = tc[o + 2] - sz;
          const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
          if (d2 > R2 || d2 < 1e-9) continue;
          const d = Math.sqrt(d2), cr = (ddx * nx + ddy * ny + ddz * nz) / d;
          if (cr <= 0.08) continue;
          const ce = Math.abs(ddx * tc[o + 4] + ddy * tc[o + 5] + ddz * tc[o + 6]) / d;
          const A = tc[o + 3];
          occ += A * cr * (0.3 + 0.7 * ce) / (PI * d2 + A) * (1 - d / R);
        }
      }
      const v = clamp(1 - occ * 1.6, 0.18, 1);
      memo.set(mk, v); ao[i] = v;
    }
    m.geometry.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
  }
}
// canvas decals --------------------------------------------------------
function decalTex(w, h, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function decal(tex, w, h, x, v, u, side = -1, parent, opacity = 1) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), toon(0xffffff, {
    map: tex, transparent: true, opacity, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false,
  }));
  m.rotation.y = side < 0 ? -PI / 2 : PI / 2;
  m.position.set(x, v, -u);
  parent.add(m);
  return m;
}
const COND = '"Oswald","Arial Narrow",Arial,sans-serif';
const SERIF = '"Noto Serif KR","Noto Serif CJK KR",serif';
function hazard(ctx, x, y, w, h, a = '#ffb21a', b = '#111') {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = b; ctx.fillRect(x, y, w, h); ctx.fillStyle = a;
  for (let i = -h; i < w + h; i += h * 1.2) { ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + h * 0.6, y + h); ctx.lineTo(x + i + h * 1.2, y); ctx.lineTo(x + i + h * 0.6, y); ctx.fill(); }
  ctx.restore();
}

// ------------------------------------------------------------------ hands
// gauntlet: a short tapered armoured sleeve from `a` (wrist) to `b` (towards the elbow)
function gauntlet(M, a, b, r) {
  const g = new THREE.Group();
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  g.position.copy(A);
  // local y = along the arm, local z = the side facing the camera (armour plate side)
  const y = B.clone().sub(A).normalize();
  const pref = new THREE.Vector3(-1, 0.7, 0.6).normalize();
  const z = pref.sub(y.clone().multiplyScalar(pref.dot(y))).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const len = A.distanceTo(B);
  const sleeve = new THREE.CylinderGeometry(r * 1.25, r, len, 8); sleeve.translate(0, len / 2, 0);
  mesh(sleeve, M.glove, g);
  const plate = new THREE.CylinderGeometry(r * 1.38, r * 1.12, len * 0.62, 8, 1, true, -0.9, 1.8); plate.translate(0, len * 0.55, 0);
  mesh(plate, M.armorDS, g);
  const band = new THREE.CylinderGeometry(r * 1.16, r * 1.16, len * 0.08, 8); band.translate(0, len * 0.16, 0);
  mesh(band, M.orange, g);
  const ln = new THREE.BoxGeometry(r * 0.12, len * 0.5, r * 0.12); ln.translate(0, len * 0.56, r * 1.4);
  mesh(ln, M.glow, g);
  return g;
}
function buildHands(M) {
  const R = new THREE.Group(), L = new THREE.Group();
  const glove = M.glove, plate = M.armor;
  // ---- right hand on a vertical grip (grip axis = local y going down, front = -z, camera side = -x)
  const fr = 0.0088;
  for (let i = 0; i < 3; i++) {                     // middle, ring, pinky wrap the grip
    const y = -0.038 - i * 0.02, s = 1 - i * 0.08;
    R.add(capsuleBetween([0.028, y, 0.012], [0.026, y - 0.002, -0.026 * s], fr, glove));
    R.add(capsuleBetween([0.026, y - 0.002, -0.026 * s], [-0.004, y - 0.003, -0.034 * s], fr, glove));
    R.add(capsuleBetween([-0.004, y - 0.003, -0.034 * s], [-0.024, y - 0.002, -0.016 * s], fr * 0.95, glove));
    R.add(new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.011, 0.014), plate).translateX(-0.028).translateY(y).translateZ(-0.01));
  }
  // index finger straight along the receiver (trigger discipline)
  R.add(capsuleBetween([0.028, -0.014, 0.0], [0.024, -0.01, -0.04], fr, glove));
  R.add(capsuleBetween([0.024, -0.01, -0.04], [-0.004, -0.006, -0.074], fr * 0.95, glove));
  R.add(capsuleBetween([-0.004, -0.006, -0.074], [-0.024, -0.004, -0.09], fr * 0.9, glove));
  // thumb over the camera side
  R.add(capsuleBetween([0.022, -0.006, 0.03], [-0.022, 0.006, 0.024], 0.0115, glove));
  R.add(capsuleBetween([-0.022, 0.006, 0.024], [-0.034, 0.01, -0.01], 0.01, glove));
  // palm + back-of-hand armour
  R.add(new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.08, 0.05), glove).translateX(0.036).translateY(-0.05).translateZ(0.022));
  const back = new THREE.Mesh(prism([[0, 0], [0.05, 0.004], [0.058, 0.04], [0.05, 0.072], [0.0, 0.076]], 0.012, 0.003), plate);
  back.position.set(0.062, -0.086, 0.046); R.add(back);
  R.add(gauntlet(M, [0.04, -0.085, 0.045], [0.075, -0.2, 0.2], 0.03));

  // ---- left hand around a horizontal handguard (origin = handguard centre, axis -z, camera side -x)
  const hw = 0.022, hh = 0.017;
  for (let i = 0; i < 4; i++) {                     // fingers curl up the far side and over the top
    const z = -0.006 - i * 0.019, s = 1 - Math.abs(i - 1.2) * 0.06;
    L.add(capsuleBetween([0.006, -hh - 0.008, z], [hw + 0.007, -hh + 0.002, z - 0.002], fr * s, glove));
    L.add(capsuleBetween([hw + 0.007, -hh + 0.002, z - 0.002], [hw + 0.008, hh - 0.002, z - 0.004], fr * 0.95 * s, glove));
    L.add(capsuleBetween([hw + 0.008, hh - 0.002, z - 0.004], [hw - 0.004, hh + 0.007, z - 0.006], fr * 0.85 * s, glove));
  }
  L.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.018, 0.085), glove).translateX(-0.004).translateY(-hh - 0.012).translateZ(-0.03));
  L.add(capsuleBetween([-hw - 0.004, -hh - 0.004, 0.006], [-hw - 0.008, -0.004, -0.04], 0.011, glove));   // thumb along the near side
  L.add(capsuleBetween([-hw - 0.008, -0.004, -0.04], [-hw - 0.006, 0.004, -0.07], 0.0095, glove));
  const lp = new THREE.Mesh(prism([[0, 0], [0.08, 0], [0.086, 0.012], [0.004, 0.016]], 0.046, 0.003), plate);
  lp.position.set(-0.004, -hh - 0.036, -0.004); L.add(lp);
  L.add(gauntlet(M, [-0.008, -hh - 0.02, 0.02], [-0.07, -0.16, 0.13], 0.029));
  return { R, L };
}

// ------------------------------------------------------------------ weapons
function buildRifle(M, T) {
  const g = new THREE.Group();
  const W = 0.058;
  // main receiver (bullpup body)
  mesh(prism([[0, -0.11], [0, 0.03], [0.025, 0.046], [0.4, 0.046], [0.47, 0.03], [0.5, 0.0], [0.5, -0.03], [0.36, -0.042], [0.33, -0.058], [0.1, -0.058], [0.05, -0.11]], W, 0.006), M.dark, g);
  // armoured upper shell
  mesh(prism([[0.06, 0.03], [0.1, 0.062], [0.27, 0.066], [0.3, 0.05], [0.56, 0.05], [0.62, 0.02], [0.63, -0.012], [0.58, -0.02], [0.06, -0.006]], W + 0.016, 0.007), M.armor, g);
  // side cheek plates (camera side) + vents
  mesh(prism([[0.33, -0.016], [0.56, -0.016], [0.6, 0.012], [0.55, 0.04], [0.36, 0.04]], 0.008, 0.002), M.mid, g).position.x = -(W + 0.016) / 2 - 0.003;
  for (let i = 0; i < 6; i++) mesh(boxAt(0.004, 0.032, 0.012, -(W + 0.016) / 2 - 0.007, 0.012, 0.39 + i * 0.025), M.black, g);
  // energy lines (glow)
  mesh(boxAt(0.003, 0.004, 0.42, -(W + 0.016) / 2 - 0.002, 0.052, 0.34), M.glow, g);
  mesh(boxAt(0.003, 0.004, 0.2, -(W + 0.016) / 2 - 0.002, -0.004, 0.18), M.glow, g);
  mesh(boxAt(0.05, 0.003, 0.06, 0, 0.0675, 0.18), M.glow, g);
  // top rail (low profile) + panel seams
  mesh(boxAt(0.024, 0.004, 0.2, 0, 0.068, 0.2), M.black, g);
  for (let i = 0; i < 10; i++) mesh(boxAt(0.028, 0.004, 0.008, 0, 0.071, 0.11 + i * 0.02), M.dark, g);
  for (const u of [0.3, 0.42, 0.5]) mesh(boxAt(W + 0.018, 0.002, 0.003, 0, 0.0505 + (u < 0.31 ? 0.012 : 0), u), M.black, g);
  // raised secondary plate on the camera side
  mesh(prism([[0.08, -0.004], [0.27, -0.004], [0.3, 0.016], [0.27, 0.046], [0.11, 0.046]], 0.006, 0.002), M.armor2, g).position.x = -(W + 0.016) / 2 - 0.002;
  // holographic sight
  const sightU = 0.2, sightV = 0.118;
  mesh(boxAt(0.036, 0.016, 0.07, 0, 0.084, sightU), M.dark, g);
  const fr = prism([[-0.002, 0], [0.012, 0], [0.012, 0.004], [0.0, 0.004]], 0.004, 0);
  const ring = new THREE.Group(); ring.position.set(0, sightV, -sightU); g.add(ring);
  const rs = 0.024;
  mesh(new THREE.BoxGeometry(0.006, rs * 2 + 0.006, 0.012).translate(-rs, 0, 0), M.armor, ring);
  mesh(new THREE.BoxGeometry(0.006, rs * 2 + 0.006, 0.012).translate(rs, 0, 0), M.armor, ring);
  mesh(new THREE.BoxGeometry(rs * 2 + 0.006, 0.006, 0.012).translate(0, rs, 0), M.armor, ring);
  mesh(new THREE.BoxGeometry(rs * 2 + 0.006, 0.006, 0.012).translate(0, -rs, 0), M.dark, ring);
  mesh(new THREE.BoxGeometry(0.01, 0.004, 0.01).translate(-rs, rs + 0.005, 0), M.orange, ring);
  mesh(new THREE.PlaneGeometry(rs * 2, rs * 2), M.holo, ring);
  const reticle = mesh(new THREE.PlaneGeometry(rs * 1.4, rs * 1.4).translate(0, 0, -0.001), M.reticle, ring);
  fr.dispose();
  // shroud + barrel (slides back on every shot, and on the charging stroke)
  const barrel = part(g);
  mesh(cylAt(0.024, 0.022, 0.12, 0, 0.012, 0.62, 6), M.mid, barrel);
  for (let i = 0; i < 4; i++) mesh(cylAt(0.026, 0.026, 0.008, 0, 0.012, 0.58 + i * 0.03, 6), M.black, barrel);
  mesh(cylAt(0.014, 0.014, 0.14, 0, 0.012, 0.73, 6), M.metal, barrel);
  for (let i = 0; i < 5; i++) mesh(cylAt(0.019, 0.019, 0.006, 0, 0.012, 0.68 + i * 0.022, 6), M.dark, barrel);
  mesh(boxAt(0.006, 0.022, 0.012, 0, 0.034, 0.77), M.orange, barrel);
  // muzzle: cross-port brake
  const MU = 0.81;
  mesh(boxAt(0.04, 0.04, 0.05, 0, 0.012, MU), M.dark, barrel);
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) mesh(boxAt(dx ? 0.004 : 0.012, dy ? 0.004 : 0.012, 0.03, dx * 0.0205, 0.012 + dy * 0.0205, MU), M.glowHot, barrel);
  mesh(boxAt(0.044, 0.044, 0.008, 0, 0.012, MU + 0.022), M.orange, barrel);
  // under-barrel rail + foregrip block
  mesh(prism([[0.42, -0.02], [0.62, -0.02], [0.62, -0.05], [0.44, -0.05]], 0.04, 0.004), M.dark, g);
  // pistol grip + trigger guard
  const grip = new THREE.Group(); grip.position.set(0, -0.04, -0.36); grip.rotation.x = 0.3; g.add(grip);
  mesh(prism([[-0.024, 0], [0.024, 0], [0.028, -0.1], [-0.02, -0.105]], 0.036, 0.006), M.black, grip).rotation.y = 0;
  mesh(prism([[0.38, -0.04], [0.44, -0.04], [0.44, -0.075], [0.43, -0.075], [0.43, -0.048], [0.39, -0.048]], 0.012, 0.002), M.dark, g);
  // bullpup magazine (behind the grip)
  const mag = new THREE.Group(); mag.position.set(0, -0.055, -0.21); mag.rotation.x = 0.08; g.add(mag);
  mag.userData.keep = true;
  mesh(prism([[-0.05, 0], [0.05, 0], [0.045, -0.13], [-0.055, -0.125]], 0.05, 0.006), M.armor, mag);
  mesh(boxAt(0.052, 0.012, 0.096, 0, -0.04, 0), M.orange, mag);
  mesh(boxAt(0.054, 0.012, 0.074, 0, -0.118, -0.005), M.dark, mag);
  // energy-cell window: shows how much charge (ammo) is left
  mesh(boxAt(0.054, 0.042, 0.06, 0, -0.077, 0.002), M.black, mag);
  mesh(boxAt(0.056, 0.03, 0.05, 0, -0.077, 0.002), M.cell, mag);
  for (let i = 0; i < 4; i++) mesh(boxAt(0.058, 0.03, 0.003, 0, -0.077, -0.018 + i * 0.012), M.black, mag);
  // stock with hexagonal capacitor drum
  const drum = new THREE.CylinderGeometry(0.04, 0.04, W + 0.024, 6); drum.rotateZ(PI / 2); drum.translate(0, -0.03, -0.075);
  mesh(drum, M.mid, g);
  const core = new THREE.CylinderGeometry(0.022, 0.022, W + 0.03, 6); core.rotateZ(PI / 2); core.translate(0, -0.03, -0.075);
  mesh(core, M.glow, g);
  mesh(prism([[-0.02, -0.12], [0.03, -0.12], [0.03, 0.03], [-0.02, 0.02]], W + 0.004, 0.006), M.black, g);
  // power cable from drum to shroud
  const cable = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.046, -0.03, 0.06), new THREE.Vector3(-0.058, -0.05, -0.12), new THREE.Vector3(-0.05, -0.03, -0.3), new THREE.Vector3(-0.045, -0.025, -0.4)]), 24, 0.0065, 8);
  mesh(cable, M.orange, g);
  // decals on the camera side
  const sx = -(W + 0.016) / 2 - 0.0035;
  decal(T.rifleA, 0.2, 0.05, sx - 0.0001, 0.03, 0.17, -1, g);
  decal(T.rifleB, 0.12, 0.03, -0.0315, -0.03, 0.27, -1, g);
  decal(T.hazard, 0.1, 0.012, sx, -0.0, 0.5, -1, g);
  mesh(boxAt(0.024, 0.004, 0.04, 0, 0.067, 0.45), M.orange, g);
  // rear status screen (faces the eye)
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.022), M.screen);
  scr.position.set(0, 0.06, -0.028); scr.rotation.x = -0.75; g.add(scr);
  return {
    group: g, muzzle: new THREE.Vector3(0, 0.012, -(MU + 0.03)),
    grip: { pos: new THREE.Vector3(0, -0.04, -0.36), rot: 0.3 }, fore: { pos: new THREE.Vector3(0, -0.035, -0.49) },
    sight: new THREE.Vector3(0, sightV, -sightU), reticle,
    hip: new THREE.Vector3(0.245, -0.305, -0.6), hipLand: new THREE.Vector3(0.33, -0.24, -0.6), hipRot: [0.38, 0.37, 0.1],
    adsDepth: 0.42, ads: 'sight', mag, magDepth: 0.125, shadowR: 0.5,
    rlPose: { x: -0.085, y: 0.1, z: 0.06, rx: 0.2, ry: -0.3, rz: -0.6 },
    parts: [barrel], imp: [0.4, 0.7, 1.5], lockTxt: 'MAG LOCKED',
    rlT: { eject: 0.12, fetch: 0.25, seat: 0.5, rack: 0.72, ready: 0.86 }, grab: [0.55, 0.62],
    anim(s) { barrel.position.z = 0.026 * slide(s.since ?? 9, 0.025, 0.08); },
    // flick the empty magazine out sideways, flip the fresh one in the air, slam it, then haul the shroud back
    reload(p, R) {
      const w = smooth(0, 0.08, p) * (1 - smooth(0.09, 0.125, p)), fl = spike(p, RL.eject, 0.07);
      R.rz += 0.6 * w - 0.7 * fl; R.x += 0.05 * fl - 0.02 * w; R.rx += 0.12 * fl; R.y += 0.02 * fl;
      const t = clamp((p - 0.28) / 0.15, 0, 1);
      if (t > 0 && t < 1) { R.sy = Math.sin(t * PI) * 0.13; R.srx = -TAU * easeInOut(t); R.hy -= 0.03 * Math.sin(t * PI); }
      const q = smooth(0.625, 0.69, p) * (1 - smooth(RL.rack - 0.01, RL.rack + 0.01, p));
      barrel.position.z = 0.06 * q; R.hz += 0.06 * q; R.rx -= 0.06 * q; R.z += 0.02 * q;
    },
    fire(k, H) {
      const m = this.muzzle, c = H.col;
      H.jet(m, [0, 0, -1], { n: 9, sp: [260, 900], spread: 0.55, life: [0.08, 0.2], c: H.hot });
      for (const d of [[1, 0.3, 0.1], [-1, 0.3, 0.1]]) H.cone([0, m.y, m.z + 0.04], d, { len: 46, w: 11, life: 0.07, c });
      H.ring(m, { r0: 5, r1: 34, life: 0.15, c, w: 3, hex: true });
      if (Math.random() < 0.5) H.puff(m, [0, 0.6, -0.3], { n: 1, sp: [20, 60], r: [7, 12], life: [0.3, 0.5], a: 0.2 });
      H.shell([0.04, 0.03, -0.3], [rnd(0.8, 1.4), rnd(0.8, 1.3), rnd(0.1, 0.5)]);
    },
    rfx(p, H) {
      if (H.at(RL.eject)) H.cone([-0.02, -0.06, -0.21], [-0.4, -1, 0.1], { len: 90, w: 26, life: 0.16, c: '255,170,70' });
      if (H.at(RL.rack)) { H.ring([0, 0.012, -0.62], { r0: 10, r1: 90, life: 0.28, c: H.col, w: 5, hex: true }); H.bolt([0, 0.05, -0.1], [0, 0.05, -0.6], { n: 3, life: 0.2 }); }
    },
  };
}

function buildSniper(M, T) {
  const g = new THREE.Group();
  const W = 0.056;
  // receiver
  mesh(prism([[0.1, -0.04], [0.1, 0.03], [0.12, 0.045], [0.52, 0.045], [0.56, 0.02], [0.56, -0.03], [0.5, -0.045], [0.12, -0.045]], W, 0.006), M.dark, g);
  // white armour shell
  mesh(prism([[0.14, 0.02], [0.18, 0.054], [0.5, 0.054], [0.6, 0.03], [0.64, 0.0], [0.6, -0.026], [0.2, -0.03], [0.14, -0.012]], W + 0.014, 0.008), M.snow, g);
  mesh(prism([[0.3, -0.03], [0.6, -0.03], [0.58, -0.052], [0.34, -0.052]], W + 0.006, 0.004), M.orange, g);
  // capacitor bank on the camera side: 2x3 hex ports
  const cap = prism([[0.22, -0.02], [0.44, -0.02], [0.46, 0.0], [0.44, 0.04], [0.22, 0.04]], 0.02, 0.003);
  const capM = mesh(cap, M.dark, g); capM.position.x = -(W + 0.014) / 2 - 0.009;
  const ports = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    const hg = new THREE.CylinderGeometry(0.011, 0.011, 0.006, 6); hg.rotateZ(PI / 2);
    hg.translate(-(W + 0.014) / 2 - 0.021, -0.003 + r * 0.03, -(0.26 + c * 0.065));
    const pm = mesh(hg, M.port.clone(), g); pm.userData.keep = true; ports.push(pm);
    const rim = new THREE.CylinderGeometry(0.015, 0.015, 0.004, 6); rim.rotateZ(PI / 2);
    rim.translate(-(W + 0.014) / 2 - 0.019, -0.003 + r * 0.03, -(0.26 + c * 0.065));
    mesh(rim, M.black, g);
  }
  // long fluted barrel shroud (square) + barrel + big brake: the whole assembly recoils into the receiver
  const barrel = part(g);
  mesh(boxAt(0.034, 0.034, 0.36, 0, 0.012, 0.82), M.snow, barrel);
  for (let i = 0; i < 5; i++) mesh(boxAt(0.038, 0.006, 0.05, 0, 0.026, 0.68 + i * 0.065), M.black, barrel);
  mesh(boxAt(0.0025, 0.004, 0.34, -0.0185, 0.0, 0.82), M.glow, barrel);
  mesh(cylAt(0.012, 0.011, 0.24, 0, 0.012, 1.11), M.metal, barrel);
  // lance cell: one long glowing cartridge per reload, laid into the gap in front of the receiver
  const rod = o => { mesh(cylAt(0.0135, 0.0135, 0.1, 0, 0, 0, 12), M.cellFull, o); for (const u of [-0.046, 0, 0.046]) mesh(cylAt(0.0165, 0.0165, 0.014, 0, 0, u, 12), u ? M.orange : M.snow, o); return o; };
  const cell = rod(part(g)), held = rod(part(new THREE.Group())); cell.position.set(0, 0.014, -0.705); cell.visible = false;
  const MU = 1.27;
  mesh(boxAt(0.05, 0.044, 0.1, 0, 0.012, MU), M.dark, barrel);
  for (let i = 0; i < 4; i++) mesh(boxAt(0.054, 0.03, 0.012, 0, 0.012, MU - 0.036 + i * 0.024), M.black, barrel);
  mesh(boxAt(0.056, 0.006, 0.1, 0, 0.036, MU), M.orange, barrel);
  mesh(boxAt(0.03, 0.03, 0.006, 0, 0.012, MU + 0.052), M.glowHot, barrel);
  // offset front sight post
  mesh(boxAt(0.006, 0.03, 0.012, -0.012, 0.045, 0.96), M.orange, barrel);
  // folded bipod
  for (const sx of [-0.012, 0.012]) mesh(boxAt(0.006, 0.006, 0.26, sx, -0.018, 0.83), M.black, g);
  // scope
  const SU = 0.34, SV = 0.092;
  mesh(cylAt(0.024, 0.024, 0.24, 0, SV, SU, 24), M.dark, g);
  mesh(cylAt(0.024, 0.034, 0.05, 0, SV, SU + 0.14, 24), M.dark, g);
  mesh(cylAt(0.034, 0.03, 0.03, 0, SV, SU - 0.135, 24), M.dark, g);
  mesh(cylAt(0.036, 0.036, 0.012, 0, SV, SU + 0.16, 24), M.orange, g);
  const lens = new THREE.CircleGeometry(0.029, 24); lens.translate(0, SV, -(SU - 0.151)); lens.rotateY(0);
  const lensBack = new THREE.Mesh(lens, M.lens); lensBack.rotation.y = 0; g.add(lensBack);
  mesh(boxAt(0.02, 0.03, 0.03, 0, SV + 0.02, SU), M.snow, g);                // turret
  mesh(cylAt(0.012, 0.012, 0.03, -0.034, SV, SU).rotateZ(0), M.mid, g);
  for (const u of [SU - 0.07, SU + 0.07]) mesh(boxAt(0.03, 0.05, 0.018, 0, 0.066, u), M.black, g);   // rings
  // grip, mag, guard
  const grip = new THREE.Group(); grip.position.set(0, -0.04, -0.3); grip.rotation.x = 0.32; g.add(grip);
  mesh(prism([[-0.024, 0], [0.024, 0], [0.028, -0.1], [-0.02, -0.105]], 0.036, 0.006), M.black, grip);
  const mag = new THREE.Group(); mag.position.set(0, -0.045, -0.42); mag.rotation.x = -0.05; g.add(mag);
  mag.userData.keep = true;
  mesh(prism([[-0.035, 0], [0.035, 0], [0.03, -0.08], [-0.035, -0.08]], 0.044, 0.005), M.snow, mag);
  mesh(boxAt(0.046, 0.01, 0.07, 0, -0.066, 0), M.orange, mag);
  mesh(boxAt(0.047, 0.026, 0.05, 0, -0.035, 0.0), M.black, mag);
  mesh(boxAt(0.049, 0.016, 0.04, 0, -0.035, 0.0), M.cell, mag);
  mesh(prism([[0.32, -0.04], [0.38, -0.04], [0.38, -0.07], [0.37, -0.07], [0.37, -0.048], [0.33, -0.048]], 0.012, 0.002), M.dark, g);
  // skeletal stock + cheek rest
  mesh(prism([[-0.06, -0.12], [0.0, -0.12], [0.12, -0.04], [0.12, -0.02], [0.02, -0.06], [-0.03, -0.06]], 0.04, 0.005), M.black, g);
  mesh(prism([[-0.06, -0.01], [0.12, 0.0], [0.12, 0.026], [-0.04, 0.03]], 0.044, 0.005), M.snow, g);
  mesh(boxAt(0.05, 0.14, 0.022, 0, -0.06, -0.06), M.dark, g);
  // cables from capacitor to barrel
  const sx = -(W + 0.014) / 2;
  for (const [o, mat] of [[0, M.orange], [0.012, M.black]]) {
    const c = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx - 0.012, -0.02 - o, -0.45), new THREE.Vector3(sx - 0.02, -0.04 - o, -0.55), new THREE.Vector3(-0.024, -0.03 - o, -0.66), new THREE.Vector3(-0.018, -0.012 - o, -0.72)]), 24, 0.006, 8);
    mesh(c, mat, g);
  }
  decal(T.sniperA, 0.22, 0.032, sx - 0.0005, 0.035, 0.36, -1, g);
  decal(T.sniperB, 0.2, 0.026, -0.0175, 0.012, 0.82, -1, barrel);
  decal(T.hazard, 0.14, 0.012, -0.031, -0.04, 0.45, -1, g);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.044, 0.02), M.screen);
  scr.position.set(-0.002, 0.048, -0.105); scr.rotation.x = -0.9; g.add(scr);
  return {
    group: g, muzzle: new THREE.Vector3(0, 0.012, -(MU + 0.06)), ports,
    grip: { pos: new THREE.Vector3(0, -0.04, -0.3), rot: 0.32 }, fore: { pos: new THREE.Vector3(0, 0.012, -0.68) },
    sight: new THREE.Vector3(0, SV, -SU),
    hip: new THREE.Vector3(0.25, -0.3, -0.56), hipLand: new THREE.Vector3(0.33, -0.22, -0.55), hipRot: [0.2, 0.15, 0.08],
    adsDepth: 0.2, ads: 'scope', mag, magDepth: 0.08, shadowR: 0.8,
    parts: [barrel, cell], held, focus: new THREE.Vector3(0, 0.014, -0.7), imp: [1.7, 4.2, -2.2], word: '텅!', lockTxt: 'BREECH LOCKED',
    rlT: { eject: 0.14, fetch: 0.24, seat: 0.48, rack: 0.76, ready: 0.9 },
    anim(s) { barrel.position.z = 0.1 * slide(s.since ?? 9, 0.03, 0.34); cell.visible = false; },
    // break-forward breech: the barrel is thrown ahead, a long cell goes into the gap from the side, and the hand hauls the barrel home
    rl: {
      gun: [[0], [0.12, -0.045, 0.03, -0.2, 0.2, 0.36, -0.1], [0.4, -0.055, 0.05, -0.2, 0.24, 0.396, -0.14], [0.5, -0.035, 0.05, -0.2, 0.2, 0.36, -0.02], [0.66, -0.065, 0.04, -0.22, 0.26, 0.403, -0.12], [0.76, -0.035, 0.03, -0.12, 0.2, 0.331, -0.06, 1], [0.84, -0.015, 0.03, -0.12, 0.16, 0.259, -0.06], [1]],
      hand: [[0], [0.06], [0.2, -0.2, -0.3, -0.5, 0, 0, -0.6], [0.38, -0.13, 0.0, -0.7, 0, 0, -1.1, 2], [0.42, -0.14, 0.0, -0.7, 0, 0, -1.2], [0.48, -0.012, 0.014, -0.7, 0, 0, -1.2, 1], [0.53, -0.02, 0.012, -0.7, 0, 0, -1.2], [0.62, -0.02, -0.005, -0.93, 0, 0, -0.5], [0.67, 0, 0.008, -0.93, 0, 0, -0.4], [0.76, 0, 0.008, -0.8, 0, 0, -0.4, 1], [0.82, 0, 0.008, -0.8, 0, 0, -0.3], [0.96]],
    },
    reload(p, R) {
      const out = p < 0.67 ? easeOut(clamp((p - 0.08) / 0.06, 0, 1)) : 1 - easeIn(clamp((p - 0.67) / 0.09, 0, 1));
      barrel.position.z = -0.13 * out; held.visible = p > 0.18 && p < RL.seat; cell.visible = p < RL.eject || (p >= RL.seat && p < RL.rack);
      R.rx += 0.1 * R.rk; R.y -= 0.035 * R.rk;
    },
    fire(k, H) {
      const m = [0, 0.012, -1.27], c = H.col;
      for (const sx of [-1, 1]) {
        H.cone(m, [sx, 0.25, 0.25], { len: 170, w: 40, life: 0.17, c });
        H.cone(m, [sx, -0.2, 0.5], { len: 110, w: 26, life: 0.13, c });
        H.jet(m, [sx, 0.2, 0.3], { n: 14, sp: [300, 1100], spread: 0.5, life: [0.15, 0.4], c: H.hot });
        H.puff(m, [sx, 0.4, 0.2], { n: 4, sp: [60, 220], r: [9, 18], life: [0.42, 0.77], a: 0.34 });
      }
      H.ring(m, { r0: 12, r1: 190, life: 0.36, c, w: 6 });
      H.ring(m, { r0: 6, r1: 110, life: 0.26, c: '255,255,255', w: 3, hex: true });
      H.bolt([0, 0.03, -0.5], m, { n: 3, life: 0.22 });
      for (const o of ports) { const q = H.mid(o); H.puff(q, [-1, 0.5, 0.2], { n: 1, sp: [80, 200], r: [8, 14], life: [0.5, 0.9], a: 0.35 }); }
    },
    rfx(p, H) {
      if (H.at(RL.eject)) {
        H.toss(cell, [0, 0.03, -0.705], [0.25, 2.3, 0.5], [9, 1, 2]);
        H.puff([0, 0.03, -0.7], [0, 1, 0], { n: 8, sp: [120, 420], r: [14, 30], life: [0.5, 1], a: 0.36 });
        for (const sx of [-1, 1]) H.cone([0, 0.014, -0.7], [sx, 0.35, 0], { len: 110, w: 26, life: 0.18, c: '255,255,255' });
      }
      if (H.at(RL.seat)) { H.ring([0, 0.014, -0.7], { r0: 10, r1: 80, life: 0.25, c: H.col, w: 5 }); H.jet([0, 0.014, -0.7], [1, 0.3, 0], { n: 12, sp: [160, 600], spread: 1, life: [0.12, 0.3], c: H.hot }); }
      if (p > RL.eject && p < RL.seat) for (const o of ports) if (H.chance(16)) H.puff(H.mid(o), [-1, 0.7, 0.1], { n: 1, sp: [140, 320], r: [7, 14], life: [0.35, 0.7], a: 0.4 });
      ports.forEach((o, i) => { if (H.at(RL.seat + 0.03 + i * 0.03)) { const q = H.mid(o); H.ring(q, { r0: 3, r1: 30, life: 0.25, c: H.col, w: 3, hex: true }); H.jet(q, [-1, 0.2, 0], { n: 5, sp: [100, 380], spread: 0.9, life: [0.12, 0.3], c: H.hot }); } });
      if (H.at(RL.rack)) {
        H.ring([0, 0.012, -0.62], { r0: 14, r1: 170, life: 0.34, c: H.col, w: 6, hex: true });
        for (const sx of [-1, 1]) H.cone([0, 0.012, -0.62], [sx, 0.5, 0], { len: 100, w: 24, life: 0.16, c: H.col });
        H.puff([0, 0.03, -0.62], [0, 1, 0], { n: 6, sp: [60, 200], r: [12, 26], life: [0.5, 0.9], a: 0.32 });
        H.bolt([0, 0.04, -0.2], [0, 0.03, -1.2], { n: 4, life: 0.3 });
      }
    },
  };
}

// ---- shared parts for the newer weapons
function gripAt(g, M, u, rot = 0.3) {
  const grip = new THREE.Group(); grip.position.set(0, -0.04, -u); grip.rotation.x = rot; g.add(grip);
  mesh(prism([[-0.024, 0], [0.024, 0], [0.028, -0.1], [-0.02, -0.105]], 0.036, 0.006), M.black, grip);
  mesh(prism([[u + 0.02, -0.04], [u + 0.08, -0.04], [u + 0.08, -0.075], [u + 0.07, -0.075], [u + 0.07, -0.048], [u + 0.03, -0.048]], 0.012, 0.002), M.dark, g);
  return { pos: new THREE.Vector3(0, -0.04, -u), rot };
}
// holographic sight sitting on a surface at height `top`
function holoSight(g, M, u, top, frame = M.armor) {
  const v = top + 0.05, rs = 0.024;
  mesh(boxAt(0.036, 0.03, 0.07, 0, top + 0.013, u), M.dark, g);
  const ring = new THREE.Group(); ring.position.set(0, v, -u); g.add(ring);
  mesh(new THREE.BoxGeometry(0.006, rs * 2 + 0.006, 0.012).translate(-rs, 0, 0), frame, ring);
  mesh(new THREE.BoxGeometry(0.006, rs * 2 + 0.006, 0.012).translate(rs, 0, 0), frame, ring);
  mesh(new THREE.BoxGeometry(rs * 2 + 0.006, 0.006, 0.012).translate(0, rs, 0), frame, ring);
  mesh(new THREE.BoxGeometry(rs * 2 + 0.006, 0.006, 0.012).translate(0, -rs, 0), M.dark, ring);
  mesh(new THREE.BoxGeometry(0.01, 0.004, 0.01).translate(-rs, rs + 0.005, 0), M.orange, ring);
  mesh(new THREE.PlaneGeometry(rs * 2, rs * 2), M.holo, ring);
  const reticle = mesh(new THREE.PlaneGeometry(rs * 1.4, rs * 1.4).translate(0, 0, -0.001), M.reticle, ring);
  return { sight: new THREE.Vector3(0, v, -u), reticle };
}
// energy-cell magazine (box type) with a charge window
function cellMag(g, M, u, v, body, depth = 0.085, rot = -0.04) {
  const mag = new THREE.Group(); mag.position.set(0, v, -u); mag.rotation.x = rot; g.add(mag);
  mag.userData.keep = true;
  mesh(prism([[-0.036, 0], [0.036, 0], [0.031, -depth], [-0.036, -depth]], 0.046, 0.005), body, mag);
  mesh(boxAt(0.048, 0.01, 0.072, 0, -depth + 0.012, 0), M.orange, mag);
  mesh(boxAt(0.049, 0.028, 0.05, 0, -depth * 0.48, 0), M.black, mag);
  mesh(boxAt(0.051, 0.018, 0.04, 0, -depth * 0.48, 0), M.cell, mag);
  return mag;
}
function rearScreen(g, M, v, u, rx = -0.8) {
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.022), M.screen);
  scr.position.set(0, v, -u); scr.rotation.x = rx; g.add(scr);
}
const HIP = (x, y, z) => new THREE.Vector3(x, y, z);

// VR-11 "SPIKE" railgun: two exposed rails, the gap between them glows as the capacitors charge
function buildRail(M, T) {
  const g = new THREE.Group();
  const W = 0.062, SX = -(W + 0.014) / 2;
  mesh(prism([[0.02, -0.06], [0.02, 0.035], [0.05, 0.05], [0.44, 0.05], [0.48, 0.03], [0.48, -0.04], [0.36, -0.05], [0.34, -0.062], [0.12, -0.062], [0.07, -0.06]], W, 0.006), M.dark, g);
  mesh(prism([[0.08, 0.03], [0.12, 0.066], [0.4, 0.066], [0.46, 0.05], [0.5, 0.02], [0.5, -0.012], [0.1, -0.006]], W + 0.014, 0.007), M.red, g);
  mesh(prism([[0.14, -0.002], [0.36, -0.002], [0.4, 0.02], [0.36, 0.05], [0.16, 0.05]], 0.006, 0.002), M.mid, g).position.x = SX - 0.002;
  for (let i = 0; i < 5; i++) mesh(boxAt(0.004, 0.026, 0.01, SX - 0.006, 0.02, 0.2 + i * 0.03), M.black, g);
  // capacitor canisters on the camera side: light up one by one while charging
  for (let i = 0; i < 3; i++) {
    const u = 0.16 + i * 0.07, x = SX - 0.013;
    mesh(cylAt(0.0125, 0.0125, 0.06, x, -0.034, u, 12), M.mid, g);
    for (const d of [-0.026, 0.026]) mesh(cylAt(0.0148, 0.0148, 0.007, x, -0.034, u + d, 12), M.black, g);
    mesh(cylAt(0.0135, 0.0135, 0.028, x, -0.034, u, 12), M.railCap[i], g);
  }
  // the rails
  const top = part(g), bot = part(g), coils = part(g);         // open like a flower during the reload
  const R0 = 0.47, R1 = 1.0, RLn = R1 - R0, RU = (R0 + R1) / 2;
  mesh(boxAt(0.032, 0.02, RLn, 0, 0.042, RU), M.mid, top);
  mesh(boxAt(0.032, 0.02, RLn, 0, -0.024, RU), M.mid, bot);
  mesh(boxAt(0.022, 0.003, RLn - 0.02, 0, 0.0305, RU), M.railGlow, top);
  mesh(boxAt(0.022, 0.003, RLn - 0.02, 0, -0.0125, RU), M.railGlow, bot);
  mesh(boxAt(0.004, 0.004, RLn - 0.04, 0, 0.009, RU), M.railGlow, g);
  mesh(prism([[R0, 0.052], [R1 - 0.12, 0.052], [R1 - 0.08, 0.06], [R0 + 0.04, 0.064]], 0.036, 0.003), M.red2, top);
  mesh(prism([[R0, -0.034], [R1 - 0.16, -0.034], [R1 - 0.2, -0.042], [R0 + 0.02, -0.044]], 0.036, 0.003), M.red2, bot);
  for (let u = 0.52; u < 0.98; u += 0.075) for (const sx of [-1, 1]) mesh(boxAt(0.005, 0.09, 0.014, sx * 0.0185, 0.009, u), M.dark, g);
  // accelerator coils
  for (const u of [0.6, 0.74, 0.88]) {
    const t = new THREE.TorusGeometry(0.057, 0.0075, 6, 6); t.rotateZ(PI / 6); t.translate(0, 0.009, -u); mesh(t, M.copper, coils);
    const t2 = new THREE.TorusGeometry(0.057, 0.0022, 4, 6); t2.rotateZ(PI / 6); t2.translate(0, 0.009, -u - 0.009); mesh(t2, M.railGlow, coils);
  }
  // prongs
  mesh(prism([[R1, 0.032], [R1 + 0.055, 0.036], [R1 + 0.065, 0.046], [R1, 0.052]], 0.03, 0.003), M.dark, top);
  mesh(prism([[R1, -0.034], [R1 + 0.065, -0.028], [R1 + 0.055, -0.018], [R1, -0.014]], 0.03, 0.003), M.dark, bot);
  mesh(boxAt(0.034, 0.006, 0.01, 0, 0.056, R1 - 0.01), M.orange, top);
  // harpoon spike: dropped in from the muzzle, pulled down between the rails by the magnets
  const spikeOf = o => { mesh(cylAt(0.0125, 0.0125, 0.11, 0, 0, 0, 6), M.metal, o); mesh(cylAt(0.0125, 0.001, 0.045, 0, 0, 0.0775, 6), M.orange, o); mesh(cylAt(0.0145, 0.0145, 0.02, 0, 0, -0.03, 6), M.railGlow, o); for (let q = 0; q < 4; q++) { const f = new THREE.BoxGeometry(0.003, 0.018, 0.034); f.translate(0, 0.016, 0.045); f.rotateZ(q * PI / 2 + PI / 4); mesh(f, M.red, o); } return o; };
  const slug = spikeOf(part(g)), held = spikeOf(part(new THREE.Group())); slug.visible = false;
  // handguard under the lower rail
  mesh(prism([[0.52, -0.034], [0.74, -0.034], [0.74, -0.076], [0.54, -0.076]], 0.046, 0.006), M.dark, g);
  for (let i = 0; i < 6; i++) mesh(boxAt(0.05, 0.004, 0.012, 0, -0.077, 0.56 + i * 0.03), M.black, g);
  const grip = gripAt(g, M, 0.3, 0.3);
  const mag = cellMag(g, M, 0.43, -0.046, M.red);
  // stock
  mesh(prism([[-0.03, -0.12], [0.03, -0.12], [0.05, 0.03], [-0.03, 0.022]], W, 0.006), M.black, g);
  mesh(boxAt(W + 0.006, 0.13, 0.016, 0, -0.045, -0.035), M.dark, g);
  const hs = holoSight(g, M, 0.27, 0.066, M.red);
  mesh(cylAt(0.006, 0.006, 0.4, SX + 0.012, 0.064, 0.3, 8), M.black, g);
  decal(T.railA, 0.2, 0.05, SX - 0.0035, 0.024, 0.27, -1, g);
  decal(T.hazard, 0.12, 0.01, SX - 0.0035, -0.004, 0.42, -1, g);
  rearScreen(g, M, 0.058, 0.03, -0.75);
  return {
    group: g, muzzle: new THREE.Vector3(0, 0.009, -(R1 + 0.07)),
    grip, fore: { pos: new THREE.Vector3(0, -0.055, -0.63) }, ...hs,
    hip: HIP(0.25, -0.3, -0.6), hipLand: HIP(0.33, -0.23, -0.6), hipRot: [0.2, 0.15, 0.08],
    adsDepth: 0.36, ads: 'sight', mag, magDepth: 0.085, shadowR: 0.7,
    glow: [0.3, 0.8, 1], kick: [0.055, 0.14], flashI: 3.5, muzS: 1.35, title: 'VR-11 · RAILGUN', held, focus: new THREE.Vector3(0, 0.03, -0.56),
    parts: [top, bot, coils, slug], imp: [1.9, 4.8, 2.6], word: '쿠웅!', lockTxt: 'SPIKE LOADED',
    rlT: { eject: 0.13, fetch: 0.22, seat: 0.54, rack: 0.76, ready: 0.89 },
    // muzzle loader: the gun stands on end, a spike goes in at the top and is sucked down to the breech
    rl: {
      gun: [[0], [0.15, -0.16, -0.18, -0.44, 0.66, 0.12, -0.12], [0.38, -0.17, -0.21, -0.48, 0.7, 0.16, -0.14], [0.54, -0.17, -0.24, -0.48, 0.72, 0.16, -0.14, 1], [0.68, -0.16, -0.18, -0.44, 0.7, 0.14, -0.12], [0.76, -0.13, -0.06, -0.3, 0.5, 0.1, -0.06, 1], [1]],
      hand: [[0], [0.05], [0.18, -0.2, -0.16, -0.7, 0, 0, -0.5], [0.34, -0.05, 0.05, -1.22, 0, 0, -0.8, 2], [0.4, 0, 0.009, -1.16, 0, 0, -0.9], [0.44, -0.03, 0.02, -1.18, 0, 0, -0.9], [0.6, -0.2, -0.04, -0.95, 0, 0, -0.6], [0.8]],
    },
    open(o) {
      hinge(top, 0.04, -0.47, 0.07 * o); top.position.y += 0.014 * o;
      hinge(bot, -0.02, -0.47, -0.025 * o); bot.position.y -= 0.006 * o;
      const k = 1 + 0.62 * o; coils.scale.set(k, k, 1); coils.position.y = 0.009 * (1 - k); coils.rotation.z = 0; coils.position.x = 0;
    },
    reload(p, R) {
      const o = easeOut(smooth(0.05, 0.13, p)) * (1 - easeIn(clamp((p - RL.rack + 0.05) / 0.05, 0, 1))); this.open(o * 0.8);
      held.visible = p > 0.16 && p < 0.405; const f = clamp((p - 0.405) / (RL.seat - 0.405), 0, 1); slug.visible = p >= 0.405 && p < RL.rack; slug.position.set(0, 0.009, -lerp(1.16, 0.55, f * f)); slug.rotation.z = 9 * f;
      R.rx -= 0.05 * R.rk; R.y -= 0.03 * R.sk;
      const hot = o * (1 - smooth(0.1, 0.4, p)), z = spike(p, RL.rack, 0.09), pull = p > 0.34 && p < RL.seat ? 0.4 + 1.2 * f : 0, ch = p > RL.seat && p < RL.rack ? smooth(RL.seat, RL.rack, p) * (0.5 + Math.random()) : 0;
      M.railGlow.color.setRGB(1.7 * hot + 1.5 * z + 0.3 * (ch + pull), 0.5 * hot + 1.8 * z + 0.8 * (ch + pull), 0.1 * hot + 2 * z + ch + pull);
    },
    fire(k, H) {
      const m = this.muzzle, c = H.col, q = 0.35 + 0.65 * k;
      for (const sx of [-1, 1]) {
        H.cone([0, 0.009, -1.0], [sx, 0.1, 0.35], { len: 210 * q, w: 34 * q, life: 0.12 + 0.1 * k, c });
        H.jet([0, 0.009, -1.0], [sx, 0.1, 0.2], { n: Math.round(16 * q), sp: [300, 1300], spread: 0.6, life: [0.15, 0.4], c: H.hot, g: 0.4 });
      }
      H.cone(m, [0, 1, 0.15], { len: 120 * q, w: 22 * q, life: 0.16, c });
      H.ring(m, { r0: 10, r1: 230 * q, life: 0.4, c, w: 7, hex: true });
      H.ring(m, { r0: 5, r1: 130 * q, life: 0.28, c: '255,255,255', w: 3, hex: true, rot: PI / 6 });
      H.bolt([0, 0.05, -0.45], [0, 0.05, -1.05], { n: Math.round(1 + 2 * k), life: 0.16 + 0.16 * k });
      H.bolt([0, -0.03, -0.45], [0, -0.03, -1.05], { n: Math.round(1 + k), life: 0.16 + 0.16 * k });
      H.puff([0, 0.03, -0.9], [0, 1, 0.2], { n: Math.round(7 * q), sp: [40, 150], r: [14, 28], life: [0.7, 1.2], a: 0.3 });
      this.hotK = k;
    },
    idle(s, H) {
      const t = s.since ?? 9;
      if (t > 0.1 && t < 1 && H.chance(12 * (this.hotK || 0))) H.puff([0, 0.06, -rnd(0.55, 1.0)], [0, 1, 0], { n: 1, sp: [30, 70], r: [6, 12], life: [0.5, 0.9], a: 0.22 });
      if ((s.charge || 0) > 0.25 && H.chance(26 * s.charge)) H.bolt([0, 0.055, -rnd(0.5, 0.65)], [0, rnd(-0.03, 0.05), -rnd(0.85, 1.06)], { n: 1, life: 0.09 });
      if ((s.charge || 0) > 0.1 && H.chance(40 * s.charge)) H.suck(this.muzzle, { c: H.col, r: 60 + 60 * s.charge });
    },
    rfx(p, H) {
      if (H.at(RL.eject)) for (let i = 0; i < 4; i++) H.shell([0, 0.02, -0.6 - i * 0.1], [rnd(-1.3, 1.3), rnd(0.7, 1.5), rnd(0.2, 0.7)], 0.9);
      if (p > 0.405 && p < RL.seat) { H.jet(slug.position.clone(), [0, 0, -1], { n: 3, sp: [120, 520], spread: 1, life: [0.12, 0.3], c: H.hot }); if (H.chance(40)) H.bolt([0, 0.045, slug.position.z], [0, -0.03, slug.position.z], { n: 1, life: 0.08 }); }
      [0.88, 0.74, 0.6].forEach((u, i) => { if (H.at(0.405 + (RL.seat - 0.405) * Math.sqrt((1.16 - u) / 0.61))) H.ring([0, 0.009, -u], { r0: 14, r1: 90, life: 0.24, c: H.col, w: 5, hex: true }); });
      if (H.at(RL.seat)) { H.ring([0, 0.009, -0.55], { r0: 10, r1: 130, life: 0.3, c: H.col, w: 6 }); for (const sx of [-1, 1]) H.cone([0, 0.009, -0.5], [sx, 0.3, 0.2], { len: 90, w: 24, life: 0.16, c: H.col }); }
      if (H.at(0.06)) for (const u of [0.6, 0.74, 0.88]) H.puff([0, 0.04, -u], [0, 1, 0], { n: 3, sp: [80, 240], r: [10, 22], life: [0.5, 0.9], a: 0.4 });
      if (p > 0.08 && p < RL.seat && H.chance(22)) H.puff([0, 0.04, -rnd(0.5, 1)], [0, 1, 0], { n: 1, sp: [50, 140], r: [8, 16], life: [0.5, 0.8], a: 0.26, c: '255,205,170' });
      if (p > RL.seat && p < RL.rack && H.chance(34)) { const u = rnd(0.5, 0.95); H.bolt([0, 0.07, -u], [0, -0.04, -u - rnd(-0.05, 0.08)], { n: 1, life: 0.09 }); }
      if (H.at(RL.rack)) {
        for (const u of [0.6, 0.74, 0.88]) H.ring([0, 0.009, -u], { r0: 16, r1: 120, life: 0.3, c: H.col, w: 5, hex: true });
        H.jet(this.muzzle, [0, 0, -1], { n: 24, sp: [200, 900], spread: 1.6, life: [0.15, 0.4], c: H.hot });
        H.bolt([0, 0.05, -0.1], this.muzzle, { n: 5, life: 0.32 });
        H.flash(this.muzzle, { r: 120, life: 0.18, c: H.col });
      }
    },
    anim(s, st) {
      const k = s.charge || 0, heat = Math.exp(-(s.since ?? 9) * 4.5), warm = Math.exp(-(s.since ?? 9) * 1.5) * (this.hotK || 0);
      this.open(0.35 * slide(s.since ?? 9, 0.03, 0.4) * (this.hotK || 0));
      coils.rotation.z = 0;
      const base = s.od ? [1, 0.25, 0.35] : [0.3, 0.8, 1];
      const fl = k > 0 ? 0.8 + Math.random() * 0.4 : 1;
      const lvl = st.dead ? 0.04 : 0.1 + 0.06 * Math.sin(s.t * 5) + k * 1.7 * fl;
      M.railGlow.color.setRGB(...base.map((v, i) => v * lvl + heat * 1.2 + warm * [1.1, 0.35, 0.05][i]));
      M.railCap.forEach((m, i) => {
        const on = st.dead ? 0 : clamp(k * 3 - i, 0, 1);
        m.color.setRGB(...base.map(v => v * (0.06 + on * 1.4 * fl) + heat * 0.5));
      });
      st.jitter = k * (k >= 1 ? 0.0022 : 0.0012);
    },
    status: s => ((s.charge || 0) > 0 ? ((s.charge >= 1) ? 'FULL' : 'CHG ' + Math.round(s.charge * 100)) : 'RAIL'),
  };
}

// SG-04 "HIVE": scatter cannon with a block of six barrels that breaks open to load; spent barrels go dark, the pump cocks the next one
function buildShotgun(M, T) {
  const g = new THREE.Group();
  const W = 0.06;
  mesh(prism([[0.02, -0.058], [0.02, 0.02], [0.05, 0.036], [0.46, 0.036], [0.46, -0.03], [0.36, -0.042], [0.34, -0.058], [0.1, -0.058], [0.06, -0.058]], W, 0.006), M.dark, g);
  const P0 = 0.36, P1 = 0.74, PU = (P0 + P1) / 2, PV = 0.075, PW = 0.114, PH = 0.078;
  const pod = part(g);                                          // breaks open at the front hinge to reload
  mesh(boxAt(PW, PH, P1 - P0, 0, PV, PU), M.olive, pod);
  mesh(prism([[P0 + 0.02, PV + PH / 2], [P1 - 0.04, PV + PH / 2], [P1 - 0.06, PV + PH / 2 + 0.012], [P0 + 0.05, PV + PH / 2 + 0.014]], PW - 0.02, 0.004), M.sand, pod);
  for (const sx of [-1, 1]) mesh(boxAt(0.006, PH * 0.78, (P1 - P0) * 0.78, sx * (PW / 2 + 0.003), PV, PU - 0.02), M.sand, pod);
  for (const u of [0.43, 0.6]) mesh(boxAt(PW + 0.008, PH + 0.008, 0.016, 0, PV, u), M.dark, pod);
  mesh(boxAt(PW + 0.01, PH + 0.01, 0.012, 0, PV, P1 + 0.006), M.dark, pod);
  mesh(boxAt(PW, PH, 0.012, 0, PV, P0 - 0.004), M.black, pod);
  for (let i = 0; i < 4; i++) mesh(boxAt(PW - 0.01, 0.004, 0.014, 0, PV - PH / 2 + 0.014 + i * 0.017, P0 - 0.012), M.dark, pod);
  // barrels: holes and glowing rims
  const tubes = [], rims = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    const x = (c - 1) * 0.036, v = PV + (r ? -0.019 : 0.019), u = P1 + 0.0125;
    tubes.push(new THREE.Vector3(x, v, -u - 0.01));
    const h = new THREE.CylinderGeometry(0.0152, 0.0152, 0.004, 18); h.rotateX(PI / 2); h.translate(x, v, -u); mesh(h, M.black, pod);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0158, 0.0019, 4, 18).translate(x, v, -u - 0.001), M.port.clone());
    rim.userData.keep = true; rim.userData.glow = true; pod.add(rim); rims.push(rim);
  }
  // breech: six holes at the back, and the fat shells that slide into them
  const slugs = [], breech = [];
  tubes.forEach((t, i) => {
    const z = -(P0 - 0.0205);
    const h = new THREE.CylinderGeometry(0.0145, 0.0145, 0.004, 18); h.rotateX(PI / 2); h.translate(t.x, t.y, z); mesh(h, M.black, pod);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0155, 0.0018, 4, 18).translate(t.x, t.y, z + 0.002), M.port.clone());
    rim.userData.keep = true; rim.userData.glow = true; pod.add(rim); breech.push(rim);
    const m = part(pod); m.visible = false; slugs.push(m);
    mesh(cylAt(0.0125, 0.0125, 0.074, t.x, t.y, -z + 0.012, 14), M.ammo, m); mesh(cylAt(0.0105, 0.0105, 0.004, t.x, t.y, -z + 0.05, 14), M.white, m);
    mesh(cylAt(0.0135, 0.0135, 0.022, t.x, t.y, -z - 0.034, 14), M.brass, m); mesh(cylAt(0.0055, 0.0055, 0.004, t.x, t.y, -z - 0.046, 10), M.dark, m);
  });
  // carrier frame: brings all six shells at once
  const held = part(new THREE.Group()); for (const y of [-1, 1]) mesh(boxAt(PW - 0.004, 0.007, 0.012, 0, y * (PH / 2 - 0.004), -0.054), M.orange, held); mesh(boxAt(0.012, PH - 0.004, 0.012, 0, 0, -0.054), M.dark, held); mesh(boxAt(0.03, 0.022, 0.03, 0, 0, -0.072), M.orange, held);
  for (const x of [-1, 1]) mesh(boxAt(0.005, PH - 0.01, 0.06, x * (PW / 2 - 0.004), 0, -0.024), M.sand, held);
  // range finder on the camera side
  mesh(boxAt(0.016, 0.032, 0.06, -PW / 2 - 0.014, PV + 0.005, 0.42), M.dark, pod);
  const lens = new THREE.CircleGeometry(0.009, 16); lens.translate(0, 0, 0); const lm = mesh(lens, M.glow, pod);
  lm.position.set(-PW / 2 - 0.014, PV + 0.005, -0.451);
  // pump forend under the barrels, on its slide tube
  mesh(cylAt(0.011, 0.011, 0.3, 0, 0.014, 0.6, 10), M.metal, g);
  const pump = part(g); mesh(prism([[0.49, 0.03], [0.71, 0.03], [0.71, -0.018], [0.51, -0.018]], 0.05, 0.006), M.dark, pump);
  for (let i = 0; i < 6; i++) mesh(boxAt(0.054, 0.004, 0.012, 0, -0.019, 0.52 + i * 0.033), M.black, pump);
  const grip = gripAt(g, M, 0.28, 0.3);
  const mag = cellMag(g, M, 0.4, -0.04, M.olive);
  mesh(prism([[-0.03, -0.12], [0.03, -0.12], [0.05, 0.02], [-0.03, 0.016]], W, 0.006), M.black, g);
  mesh(prism([[-0.03, 0.0], [0.12, 0.004], [0.12, 0.03], [-0.02, 0.032]], 0.046, 0.005), M.sand, g);
  const hs = holoSight(pod, M, 0.4, PV + PH / 2 + 0.006, M.sand);
  decal(T.sgA, 0.2, 0.05, -PW / 2 - 0.0065, PV + 0.004, 0.566, -1, pod);
  decal(T.hazard, 0.16, 0.01, -PW / 2 - 0.0065, PV - 0.026, 0.566, -1, pod);
  rearScreen(g, M, 0.05, 0.03, -0.7);
  return {
    group: g, muzzle: tubes[0].clone(), tubes, rims, pump,
    grip, fore: { pos: new THREE.Vector3(0, 0.006, -0.6) }, ...hs,
    hip: HIP(0.25, -0.33, -0.62), hipLand: HIP(0.34, -0.26, -0.62), hipRot: [0.24, 0.2, 0.09],
    adsDepth: 0.44, ads: 'sight', mag, magDepth: 0.085, shadowR: 0.6,
    glow: [1, 0.62, 0.15], kick: [0.07, 0.17], flashI: 4.5, muzS: 1.45, title: 'SG-04 · HIVE',
    parts: [pod, pump, ...slugs], held, focus: new THREE.Vector3(0, 0.05, -0.36), imp: [2.3, 5.4, -2.8], word: '쑤욱!', lockTxt: 'SIX IN',
    rlT: { eject: 0.13, fetch: 0.22, seat: 0.47, rack: 0.8, ready: 0.92 },
    LOAD: i => 0.475 + i * 0.024,
    // the barrels break open, spit out six empty shells, and a whole six-pack is rammed in with the heel of the hand
    rl: {
      gun: [[0], [0.12, -0.12, -0.08, -0.06, 0.12, -0.14, 0.14], [0.4, -0.12, -0.08, -0.07, 0.12, -0.14, 0.12], [0.66, -0.12, -0.07, -0.07, 0.14, -0.12, 0.1], [0.8, -0.09, 0.0, 0, 0.14, -0.1, 0, 1], [1]],
      hand: [[0], [0.05], [0.2, -0.2, -0.3, -0.3, 0, 0, -0.5], [0.68, -0.05, 0.05, -0.2], [0.75, -0.06, 0.2, -0.3, 0, 0, -1.5], [0.8, -0.03, 0.13, -0.42, 0, 0, -1.6, 1], [0.86, -0.06, 0.13, -0.42, 0, 0, -1.4], [0.98]],
    },
    reload(p, R) {
      const o = easeOut(clamp((p - 0.05) / 0.07, 0, 1)) * (1 - easeIn(clamp((p - RL.rack + 0.07) / 0.07, 0, 1)));
      hinge(pod, 0.036, -0.72, -0.6 * o); pod.position.y -= 0.004 * R.rk; R.rx -= 0.06 * R.rk;
      // the pack rides in the frame of the open pod: swings in from the left, lines up, slams home
      const k = 1 - easeOut(clamp((p - 0.2) / 0.19, 0, 1)), d = p < 0.41 ? 0.17 : lerp(0.17, 0.045, easeIn(clamp((p - 0.41) / 0.06, 0, 1))), off = [-0.2 * k, -0.24 * k, d + 0.1 * k], on = p > 0.2 && p < 0.66;
      let ram = 0; slugs.forEach((m, i) => { const t = easeIn(clamp((p - this.LOAD(i) + 0.02) / 0.02, 0, 1)); m.visible = p > 0.2 && p < this.LOAD(i) + 0.03 && o > 0.02; m.position.set(off[0], off[1], lerp(off[2] + 0.045, 0, t)); ram += spike(p, this.LOAD(i), 0.01); });
      if (on) {
        pod.updateMatrix(); const back = smooth(0.62, 0.66, p), v = this.v.set(off[0], 0.075 + off[1], -0.34 + off[2] + 0.1 + 0.1 * back).applyMatrix4(pod.matrix); R.hx = v.x; R.hy = v.y; R.hz = v.z; R.hrx = pod.rotation.x; R.hrz = -0.35 * k;
      }
      held.visible = p > 0.2 && p < 0.63; R.z -= 0.012 * ram + 0.03 * R.sk; R.rx -= 0.02 * ram; R.y -= 0.004 * ram;
    },
    v: new THREE.Vector3(),
    fire(k, H) {
      const m = this.muzzle, c = H.col;
      for (let i = 0; i < 5; i++) H.cone(m, [(i - 2) * 0.22, rnd(-0.12, 0.2), -1], { len: rnd(80, 140), w: rnd(18, 30), life: rnd(0.09, 0.15), c, min: 0.8 });
      for (const sx of [-1, 1]) H.cone([sx * PW / 2, PV, -0.62], [sx, 0.7, 0.1], { len: 74, w: 18, life: 0.12, c });
      H.jet(m, [0, 0, -1], { n: 26, sp: [250, 1200], spread: 1.1, life: [0.12, 0.38], c: H.hot });
      H.jet(m, [0, 0.4, -1], { n: 12, sp: [60, 260], spread: 2.4, life: [0.5, 0.9], c: '255,140,50', g: 0.25 });
      H.puff(m, [0, 0.5, -0.6], { n: 8, sp: [40, 200], r: [10, 20], life: [0.42, 0.77], a: 0.34, c: '235,222,205' });
      H.ring(m, { r0: 10, r1: 130, life: 0.24, c, w: 6, hex: true });
    },
    rfx(p, H) {
      if (H.at(RL.eject)) tubes.forEach((t, i) => {
        const q = [t.x, t.y, -0.34];
        H.shell(H.pt(pod, q), [(t.x) * 14 + rnd(-0.2, 0.2), rnd(1.2, 2.1), rnd(0.5, 1.1)], 1.9);
        if (i % 2) { H.puff(H.pt(pod, q), [0, 0.6, 1], { n: 1, sp: [120, 300], r: [10, 18], life: [0.35, 0.6], a: 0.34 }); H.jet(H.pt(pod, q), [0, 0.7, 1], { n: 7, sp: [150, 600], spread: 1, life: [0.2, 0.5], c: '255,170,70' }); }
      });
      if (H.at(RL.seat)) { const q = H.pt(pod, [0, 0.075, -0.33]); H.ring(q, { r0: 16, r1: 130, life: 0.3, c: H.col, w: 7, hex: true }); H.puff(q, [0, 0.8, 0.6], { n: 6, sp: [80, 260], r: [12, 24], life: [0.4, 0.8], a: 0.34 }); }
      if (H.at(0.63)) H.toss(held, H.pt(pod, [0, 0.075, -0.2]), [-1.1, 1.0, 0.9], [7, 3, 5]);
      tubes.forEach((t, i) => { if (H.at(this.LOAD(i))) { const q = H.pt(pod, [t.x, t.y, -0.335]); H.ring(q, { r0: 5, r1: 38, life: 0.22, c: H.col, w: 4 }); H.jet(q, [0, 0.5, 1], { n: 6, sp: [120, 460], spread: 1.6, life: [0.1, 0.28], c: H.hot }); } });
      if (H.at(RL.rack)) {
        H.ring([0, 0.075, -0.36], { r0: 14, r1: 160, life: 0.32, c: H.col, w: 7, hex: true });
        for (const sx of [-1, 1]) { H.cone([sx * 0.05, 0.04, -0.36], [sx, 0.2, 0.2], { len: 90, w: 22, life: 0.16, c: H.col }); H.puff([sx * 0.05, 0.04, -0.4], [sx, 0.4, 0.3], { n: 3, sp: [80, 240], r: [12, 22], life: [0.4, 0.8], a: 0.32 }); }
      }
    },
    anim(s, st) {
      // recoil runs through the barrels, then the pump goes back and forward again
      const t = s.since ?? 9; let off = 0;
      if (t > 0.12 && t < 0.44) { const p = (t - 0.12) / 0.32; off = p < 0.45 ? easeOut(p / 0.45) : 1 - easeInOut((p - 0.45) / 0.55); }
      hinge(pod, 0.036, -0.72, 0); pod.position.z += 0.03 * slide(t, 0.03, 0.16);
      pump.position.z = off * 0.075; st.handOff.set(0, 0, off * 0.075); st.tilt = off * 0.05;
      if (!st.reloading) for (const m of slugs) m.visible = false;
      const n = tubes.length, mag = s.mag || n;
      const rl = st.reloading ? s.rl : -1;
      const loaded = rl >= RL.eject ? tubes.filter((o, i) => rl >= this.LOAD(i)).length : s.od ? n : Math.round((s.ammo ?? mag) / mag * n);
      const fired = n - loaded;
      const isIn = i => (rl >= RL.eject ? i < loaded : i >= fired);
      breech.forEach((m, i) => { const g = isIn(i) ? [0.3, 1.2, 0.5] : [1.2, 0.25, 0.06], q = st.reloading ? 1 : 0.25; m.material.color.setRGB(g[0] * q, g[1] * q, g[2] * q); });
      const fresh = Math.exp(-(s.since ?? 9) * 3);
      rims.forEach((m, i) => {
        let k;
        if (rl >= RL.eject) k = isIn(i) ? 0.9 : 0.05;
        else if (st.dead) k = 0.03;
        else if (i < fired) k = i === fired - 1 ? 0.15 + fresh * 1.5 : 0.05;
        else k = i === fired ? 0.6 + 0.4 * Math.sin(s.t * 9) : 0.35;
        const c = s.od ? [1, 0.25, 0.3] : i < fired ? [1, 0.35, 0.1] : [1, 0.6, 0.2];
        m.material.color.setRGB(...c.map(v => v * k));
      });
      const idx = clamp(fired - ((s.since ?? 9) < 0.25 ? 1 : 0), 0, n - 1);
      this.muzzle.copy(tubes[idx]);
    },
    status: s => 'HIVE',
  };
}

// AC-7 "STORMCOIL": arc projector — glass tube with a live filament, copper coils, three-prong emitter
function buildArc(M, T) {
  const g = new THREE.Group();
  const W = 0.06, SX = -(W + 0.014) / 2;
  mesh(prism([[0.02, -0.058], [0.02, 0.03], [0.05, 0.046], [0.42, 0.046], [0.46, 0.03], [0.46, -0.03], [0.36, -0.042], [0.34, -0.058], [0.1, -0.058], [0.06, -0.058]], W, 0.006), M.dark, g);
  mesh(prism([[0.08, 0.03], [0.12, 0.064], [0.4, 0.064], [0.47, 0.04], [0.48, 0.0], [0.1, -0.006]], W + 0.014, 0.008), M.trim, g);
  mesh(prism([[0.13, -0.004], [0.36, -0.004], [0.4, 0.02], [0.36, 0.048], [0.15, 0.048]], 0.006, 0.002), M.blue, g).position.x = SX - 0.002;
  mesh(boxAt(0.003, 0.004, 0.24, SX - 0.006, 0.024, 0.26), M.arcCoil, g);
  // glass discharge tube with filament and coils
  const TU = 0.62, TV = 0.012;
  mesh(cylAt(0.034, 0.034, 0.022, 0, TV, 0.47, 16), M.metal, g);
  mesh(cylAt(0.034, 0.034, 0.022, 0, TV, 0.775, 16), M.metal, g);
  const helix = (r, turns, u0, u1, phase) => new THREE.CatmullRomCurve3(Array.from({ length: turns * 12 + 1 }, (_, i) => {
    const t = i / (turns * 12), a = t * turns * TAU + phase;
    return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, -lerp(u0, u1, t));
  }));
  // the whole tube is swapped like a light bulb
  const bulb = o => {
    mesh(cylAt(0.027, 0.027, 0.3, 0, 0, 0, 24), M.glass, o).userData.keep = true; mesh(cylAt(0.0035, 0.0035, 0.3, 0, 0, 0, 8), M.arcCore, o);
    mesh(new THREE.TubeGeometry(helix(0.031, 9, -0.13, 0.135, 0), 220, 0.0028, 5), M.copper, o); mesh(new THREE.TubeGeometry(helix(0.014, 6, -0.12, 0.125, 1), 160, 0.0013, 4), M.arcCoil, o);
    for (const u of [-0.143, 0.143]) mesh(cylAt(0.0295, 0.0295, 0.014, 0, 0, u, 16), M.orange, o); return o;
  };
  const tube = bulb(part(g)), held = part(new THREE.Group()); tube.position.set(0, TV, -TU);
  mesh(cylAt(0.026, 0.026, 0.29, 0, 0, 0, 20), M.tubeLit, held); for (const u of [-0.09, -0.045, 0, 0.045, 0.09]) mesh(cylAt(0.0285, 0.0285, 0.008, 0, 0, u, 20), M.copper, held); for (const u of [-0.143, 0.143]) mesh(cylAt(0.0305, 0.0305, 0.024, 0, 0, u, 16), M.orange, held);      // fresh one: brightly lit
  for (let i = 0; i < 3; i++) { const a = PI / 2 + i * TAU / 3; mesh(cylAt(0.004, 0.004, 0.3, Math.cos(a) * 0.037, TV + Math.sin(a) * 0.037, TU, 6), M.dark, g); }
  // emitter head
  mesh(cylAt(0.036, 0.022, 0.05, 0, TV, 0.81, 12), M.trim, g);
  mesh(cylAt(0.038, 0.038, 0.008, 0, TV, 0.79, 12), M.orange, g);
  const ball = new THREE.IcosahedronGeometry(0.016, 1); ball.translate(0, TV, -0.845); mesh(ball, M.metal, g);
  for (let i = 0; i < 3; i++) {
    const a = PI / 2 + i * TAU / 3, c = Math.cos(a), sn = Math.sin(a);
    g.add(capsuleBetween([c * 0.03, TV + sn * 0.03, -0.81], [c * 0.014, TV + sn * 0.014, -0.9], 0.0045, M.copper));
    const tip = new THREE.SphereGeometry(0.006, 10, 8); tip.translate(c * 0.014, TV + sn * 0.014, -0.905); mesh(tip, M.arcCore, g);
  }
  // top induction coils
  for (const u of [0.17, 0.29]) {
    const t = new THREE.TorusGeometry(0.019, 0.0075, 8, 18); t.rotateX(PI / 2); t.translate(0, 0.078, -u); mesh(t, M.copper, g);
    mesh(cylAt(0.009, 0.009, 0.03, 0, 0.078, u, 10).rotateX(0), M.arcCoil, g);
    mesh(boxAt(0.02, 0.012, 0.02, 0, 0.068, u), M.dark, g);
  }
  // handguard under the tube
  mesh(prism([[0.5, -0.016], [0.74, -0.016], [0.74, -0.058], [0.52, -0.058]], 0.046, 0.006), M.dark, g);
  mesh(boxAt(0.05, 0.004, 0.18, 0, -0.06, 0.62), M.blue, g);
  const grip = gripAt(g, M, 0.28, 0.3);
  const mag = cellMag(g, M, 0.42, -0.044, M.blue);
  mesh(prism([[-0.03, -0.12], [0.02, -0.12], [0.1, -0.045], [0.1, -0.025], [0.02, -0.06], [-0.03, -0.06]], 0.04, 0.005), M.black, g);
  mesh(prism([[-0.03, -0.01], [0.1, 0.0], [0.1, 0.026], [-0.02, 0.03]], 0.044, 0.005), M.trim, g);
  mesh(boxAt(0.05, 0.14, 0.022, 0, -0.06, -0.03), M.dark, g);
  const hs = holoSight(g, M, 0.25, 0.064, M.blue);
  decal(T.arcA, 0.2, 0.05, SX - 0.0045, 0.026, 0.25, -1, g);
  rearScreen(g, M, 0.056, 0.03, -0.75);
  return {
    group: g, muzzle: new THREE.Vector3(0, TV, -0.91),
    grip, fore: { pos: new THREE.Vector3(0, -0.037, -0.62) }, ...hs,
    hip: HIP(0.245, -0.3, -0.6), hipLand: HIP(0.33, -0.235, -0.6), hipRot: [0.28, 0.24, 0.1],
    adsDepth: 0.42, ads: 'sight', mag, magDepth: 0.085, shadowR: 0.6,
    glow: [0.55, 0.62, 1], kick: [0.012, 0.03], flashI: 1.8, muzS: 0.9, title: 'AC-7 · STORMCOIL',
    parts: [tube], held, focus: new THREE.Vector3(0, TV + 0.03, -TU), imp: [0.05, 0.12, 0.5], word: '끼릭!', lockTxt: 'TUBE SYNCED',
    rlT: { eject: 0.13, fetch: 0.22, seat: 0.46, rack: 0.76, ready: 0.9 },
    // the burnt-out tube pops and shatters; a new one is set in from above and screwed tight until the lightning catches
    rl: {
      gun: [[0], [0.11, -0.055, 0.0, -0.12, 0.1, 0.18, 0.2], [0.13, -0.055, -0.03, -0.12, 0.06, 0.18, 0.22], [0.4, -0.065, 0.02, -0.14, 0.12, 0.27, 0.16], [0.46, -0.065, -0.02, -0.14, 0.08, 0.27, 0.16, 1], [0.72, -0.065, 0.02, -0.14, 0.12, 0.27, 0.1], [0.78, -0.025, 0.03, -0.06, 0.16, 0.144, 0.05], [1]],
      hand: [[0], [0.05], [0.18, -0.24, -0.06, -0.5, 0, 0, -1.2], [0.36, -0.08, 0.17, -0.6, 0.25, 0, -1.7, 2], [0.4, -0.03, 0.15, -0.62, 0, 0, -1.8], [0.46, 0, TV, -TU, 0, 0, -1.8, 1], [0.72, 0, TV, -TU, 0, 0, -1.8], [0.78, -0.1, 0.06, -0.58, 0, 0, -1.3], [0.94]],
    },
    reload(p, R) {
      held.visible = p > 0.16 && p < RL.seat; tube.visible = p < RL.eject || p >= RL.seat;
      const w = p < 0.13 ? Math.sin(p * 160) * 0.004 * smooth(0.03, 0.12, p) : 0; tube.position.y = TV + Math.abs(w) * 1.5; tube.position.x = w;
      // two turns of the wrist: grip, twist, let go, twist again
      let tw = 0, grip = 0; for (const a0 of [0.5, 0.61]) { const q = clamp((p - a0) / 0.07, 0, 1), back = clamp((p - a0 - 0.07) / 0.035, 0, 1); tw += easeOut(q); grip += easeOut(q) * (1 - smooth(0, 1, back)); }
      tube.rotation.z = -1.5 * tw; if (p > 0.48 && p < 0.74) { R.hrz -= 0.95 * grip - 0.3; R.rz -= 0.08 * grip; }
      const lit = p < RL.eject ? 0.05 : p < RL.seat ? 0.7 + 0.3 * Math.sin(p * 90) : p < RL.rack ? (tw > 0.5 && Math.random() < 0.25 + 0.3 * tw ? 0.3 + Math.random() * 1.2 : 0.06) : (1 - smooth(RL.ready, 1, p)) * (0.6 + Math.random()) + 1.6 * R.rk;
      if (p < 0.985) { M.arcCore.color.setRGB(0.7 * lit, 0.75 * lit, 1.5 * lit); M.arcCoil.color.setRGB(0.5 * lit, 0.55 * lit, 1.1 * lit); }
      const k = p > 0.6 ? smooth(0.6, RL.rack, p) * (1 - smooth(RL.ready, 1, p)) : 0; R.x += rnd(-1, 1) * 0.0022 * k; R.y += rnd(-1, 1) * 0.0022 * k; R.rx += 0.1 * R.rk;
    },
    fire(k, H) {
      const a = Math.random() * TAU, r = 0.038;
      H.bolt([Math.cos(a) * r, 0.012 + Math.sin(a) * r, -0.5], [Math.cos(a + 2) * r, 0.012 + Math.sin(a + 2) * r, -0.8], { n: 1, life: 0.1 });
      if (Math.random() < 0.6) H.bolt([0, 0.09, -0.17], [0, 0.09, -0.29], { n: 1, life: 0.09 });
      H.jet(this.muzzle, [0, 0, -1], { n: 5, sp: [150, 700], spread: 1.8, life: [0.1, 0.28], c: H.hot, g: 0.5 });
      if (Math.random() < 0.3) H.ring(this.muzzle, { r0: 6, r1: 60, life: 0.2, c: H.col, w: 2.5 });
      if (Math.random() < 0.25) H.puff([0, 0.05, -0.6], [0, 1, 0], { n: 1, sp: [30, 80], r: [7, 13], life: [0.4, 0.7], a: 0.16 });
    },
    rfx(p, H) {
      const at = [0, 0.012, -0.62];
      if (H.at(RL.eject)) {
        for (let i = 0; i < 9; i++) H.shard([rnd(-0.02, 0.02), 0.03, -rnd(0.5, 0.75)], [rnd(-1.2, 0.9), rnd(0.7, 2.1), rnd(0, 0.8)]);
        for (const u of [0.52, 0.62, 0.72]) H.jet([0, 0.03, -u], [0, 1, 0], { n: 9, sp: [200, 760], spread: 1.7, life: [0.2, 0.5], c: '200,236,255' });
        H.puff(at, [0, 1, 0], { n: 3, sp: [80, 220], r: [10, 18], life: [0.35, 0.6], a: 0.3 }); H.flash(at, { r: 110, life: 0.16, c: '200,236,255' });
      }
      if (H.at(RL.seat)) for (const u of [0.48, 0.77]) { H.ring([0, 0.012, -u], { r0: 6, r1: 60, life: 0.24, c: H.col, w: 4 }); H.jet([0, 0.012, -u], [0, 1, 0], { n: 6, sp: [120, 420], spread: 2, life: [0.1, 0.28], c: H.hot }); }
      if (p > 0.5 && p < RL.rack + 0.06 && H.chance(14 + 60 * smooth(0.55, RL.rack, p))) {
        const u0 = rnd(0.05, 0.5), u1 = u0 + rnd(0.15, 0.45);
        H.bolt([rnd(-0.03, 0.03), rnd(-0.03, 0.07), -u0], [rnd(-0.03, 0.03), rnd(-0.03, 0.07), -Math.min(0.9, u1)], { n: 1, life: 0.1 });
      }
      if (H.at(RL.rack)) {
        for (let i = 0; i < 7; i++) H.bolt(this.muzzle, [rnd(-0.22, 0.22), rnd(-0.16, 0.24), -0.95 - rnd(0, 0.2)], { n: 1, life: rnd(0.12, 0.28) });
        H.flash(this.muzzle, { r: 130, life: 0.2, c: H.col });
        H.ring(this.muzzle, { r0: 10, r1: 150, life: 0.34, c: H.col, w: 5 });
        H.jet(this.muzzle, [0, 0, -1], { n: 22, sp: [150, 800], spread: 3, life: [0.15, 0.45], c: H.hot, g: 0.4 });
      }
    },
    anim(s, st) {
      const a = s.arc || 0, base = s.od ? [1, 0.3, 0.45] : [0.55, 0.62, 1];
      const fl = a > 0 ? 0.5 + Math.random() * 1.3 : 1;
      const lvl = st.dead ? 0.03 : 0.25 + 0.12 * Math.sin(s.t * 3) + a * 1.6 * fl;
      M.arcCore.color.setRGB(...base.map(v => Math.min(2.5, v * lvl + a * 0.5 * fl)));
      M.arcCoil.color.setRGB(...base.map(v => v * (st.dead ? 0.03 : 0.2 + a * 1.1 * (0.6 + Math.random() * 0.8))));
      st.jitter = a * 0.0011;
    },
    status: s => ((s.arc || 0) >= 1 ? 'LINK' : (s.arc || 0) > 0 ? 'ARC' : 'COIL'),
  };
}

// MX-6 "SWARM": shoulder-fired missile launcher. A round throw-away tube with an exhaust bell lies in a cradle; six missile
// noses look out of the front. To reload, the whole empty tube flies off and a fresh one is dropped in
function buildSwarm(M, T) {
  const g = new THREE.Group();
  const R0 = 0.06, TV = 0.085, PU = 0.4, HX = -(R0 + 0.042), HU = 0.18, TOP = TV + R0;     // tube radius, height of its axis, its middle, the carrying handle
  const spots = Array.from({ length: 6 }, (_, i) => [Math.sin(i * PI / 3) * 0.036, Math.cos(i * PI / 3) * 0.036]);
  // one tube around its own middle, forward = -z
  const shape = p => {
    mesh(cylAt(R0, R0, 0.58, 0, 0, 0.03, 28), M.olive, p);
    mesh(cylAt(R0 + 0.009, R0 + 0.009, 0.034, 0, 0, 0.305, 28), M.dark, p); mesh(cylAt(R0 + 0.004, R0 + 0.004, 0.012, 0, 0, 0.276, 28), M.orange, p);
    mesh(cylAt(R0 + 0.003, R0 + 0.003, 0.03, 0, 0, 0.245, 28), M.sand, p); mesh(cylAt(R0 - 0.004, R0 - 0.004, 0.004, 0, 0, 0.3225, 28), M.black, p);
    mesh(cylAt(R0 + 0.005, R0 + 0.005, 0.02, 0, 0, -0.262, 28), M.dark, p); mesh(cylAt(R0 + 0.003, R0 + 0.003, 0.022, 0, 0, -0.232, 28), M.sand, p);
    mesh(cylAt(0.09, 0.046, 0.085, 0, 0, -0.312, 28), M.mid, p); mesh(cylAt(0.094, 0.092, 0.01, 0, 0, -0.355, 28), M.dark, p); mesh(cylAt(0.078, 0.078, 0.004, 0, 0, -0.3595, 28), M.black, p); mesh(cylAt(0.04, 0.04, 0.004, 0, 0, -0.3615, 20), M.orange, p);
    mesh(boxAt(0.016, 0.06, 0.24, -R0 + 0.006, 0, -0.07), M.sand, p);
    for (const d of [-0.045, 0.045]) mesh(boxAt(0.05, 0.014, 0.014, HX / 2 - 0.03, 0, HU + d), M.dark, p);
    mesh(cylAt(0.012, 0.012, 0.12, HX, 0, HU, 14), M.black, p);
  };
  const nose = (p, [x, y]) => { mesh(cylAt(0.0142, 0.0142, 0.03, x, y, 0.332, 16), M.white, p); mesh(cylAt(0.0142, 0.0095, 0.02, x, y, 0.357, 16), M.ammo, p); mesh(cylAt(0.0095, 0.002, 0.018, x, y, 0.376, 16), M.ammo, p); };
  const pod = part(g); pod.position.set(0, TV, -PU); shape(pod);
  const tubes = [], noses = [], rims = [];
  for (const q of spots) {
    tubes.push(new THREE.Vector3(q[0], TV + q[1], -(PU + 0.33)));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0168, 0.0022, 5, 20).translate(q[0], q[1], -0.3255), M.port.clone()); rim.userData.keep = true; rim.userData.glow = true; pod.add(rim); rims.push(rim);
    const n = part(pod); nose(n, q); noses.push(n);
  }
  mesh(cylAt(0.012, 0.012, 0.006, 0, 0, 0.326, 16), M.glow, pod);                                                    // the seeker's eye
  decal(T.swA, 0.21, 0.0525, -R0 - 0.0026, 0.002, -0.07, -1, pod);
  // the fresh tube in the left hand, held by its handle
  const held = part(new THREE.Group()), fresh = new THREE.Group(); fresh.position.set(-HX, 0, HU); held.add(fresh); shape(fresh); for (const q of spots) nose(fresh, q);
  // cradle, grip stock, shoulder rest
  const band = up => new THREE.TorusGeometry(R0 + 0.007, 0.0065, 6, 22, PI).rotateZ(up ? 0 : PI).scale(1, 1, 2.4), RU = [0.17, 0.485];
  for (const u of RU) mesh(band(false).translate(0, TV, -u), M.black, g);
  mesh(prism([[0.13, 0.03], [0.53, 0.03], [0.5, -0.012], [0.38, -0.044], [0.21, -0.044], [0.17, -0.01]], 0.05, 0.006), M.dark, g);
  mesh(boxAt(0.053, 0.012, 0.16, 0, 0.004, 0.32), M.orange, g);
  mesh(prism([[0.03, 0.034], [0.15, 0.034], [0.15, 0.008], [0.12, 0.012], [0.09, 0.004], [0.06, -0.016], [0.03, -0.034]], 0.062, 0.006), M.black, g);
  mesh(boxAt(0.016, 0.022, 0.35, R0 + 0.013, TV, 0.327), M.dark, g);
  const grip = gripAt(g, M, 0.27, 0.3);
  // battery and coolant bottle in front of the trigger
  const mag = part(g); mag.position.set(0, -0.032, -0.425); mag.rotation.x = -0.5;
  mesh(cylAt(0.021, 0.021, 0.07, 0, -0.012, 0.01, 18), M.mid, mag); mesh(cylAt(0.0225, 0.0225, 0.018, 0, -0.012, 0.012, 18), M.cell, mag); mesh(cylAt(0.024, 0.02, 0.014, 0, -0.012, 0.048, 18), M.orange, mag);
  // upper half of the clamps with the sight: swings open to the right
  const lid = part(g); for (const u of RU) { mesh(band(true).translate(0, TV, -u), M.black, lid); mesh(boxAt(0.014, 0.026, 0.034, -R0 - 0.011, TV + 0.004, u), M.orange, lid); }
  mesh(boxAt(0.034, 0.014, 0.35, 0, TOP + 0.012, 0.327), M.dark, lid);
  const hs = holoSight(lid, M, 0.47, TOP + 0.016, M.sand); rearScreen(lid, M, TOP + 0.026, 0.41, -0.7);
  return {
    group: g, muzzle: tubes[0].clone(), tubes, noses, rims,
    grip, fore: { pos: new THREE.Vector3(HX, TV, -(PU + HU) + 0.03) }, ...hs,
    hip: HIP(0.25, -0.33, -0.62), hipLand: HIP(0.34, -0.26, -0.62), hipRot: [0.24, 0.2, 0.09],
    adsDepth: 0.4, ads: 'sight', mag, magDepth: 0.05, shadowR: 0.6,
    glow: [1, 0.55, 0.2], kick: [0.04, 0.1], flashI: 2.5, muzS: 1.1, title: 'MX-6 · SWARM',
    parts: [pod, lid, ...noses], held, focus: new THREE.Vector3(0, TV, -0.4), imp: [1.1, 2.6, 1.8], word: '철컹!', lockTxt: 'NEW TUBE',
    rlT: { eject: 0.14, fetch: 0.22, seat: 0.47, rack: 0.8, ready: 0.92 },
    LOAD: i => 0.53 + i * 0.036,
    // the clamps spring open, the empty tube shoots away on its last gas, a fresh tube is dropped into the cradle, the six
    // seekers wake up one after another, and a slap closes the clamps
    rl: {
      gun: [[0], [0.12, -0.1, 0.0, -0.1, 0.1, 0.12, 0.2], [0.4, -0.1, -0.02, -0.1, 0.06, 0.12, 0.16], [0.7, -0.1, 0.0, -0.08, 0.1, 0.16, 0.12], [0.8, -0.07, 0.0, 0, 0.08, 0.08, 0.02, 1], [1]],
      hand: [[0], [0.05], [0.2, -0.34, -0.36, -0.36, 0.3, 0, -0.5], [0.4, HX - 0.03, TV + 0.17, -(PU + HU) + 0.06, 0.1, 0, 0.12], [0.47, HX, TV, -(PU + HU) + 0.03, 0, 0, 0, 1], [0.66, HX, TV, -(PU + HU) + 0.03], [0.74, -0.17, TOP + 0.13, -0.32, 0, 0, -0.9], [0.8, -0.035, TOP + 0.03, -0.3, 0, 0, -1.5, 1], [0.86, -0.05, TOP + 0.05, -0.3, 0, 0, -1.4], [0.98]],
    },
    reload(p, R) {
      const o = easeOut(clamp((p - 0.07) / 0.06, 0, 1)) * (1 - easeIn(clamp((p - RL.rack + 0.05) / 0.05, 0, 1)));
      this.open(1.95 * o);
      pod.visible = p < RL.eject || p >= RL.seat; held.visible = p > 0.2 && p < RL.seat;
      pod.position.y = TV + 0.012 * o * (p < RL.eject ? 1 : 0) - 0.006 * R.sk;
      let wake = 0; for (let i = 0; i < 6; i++) wake += spike(p, this.LOAD(i), 0.01); R.z -= 0.004 * wake; R.y -= 0.02 * R.sk; R.rx -= 0.05 * R.sk;
    },
    open(a) { const x = R0 + 0.013, c = Math.cos(-a), n = Math.sin(-a); lid.rotation.z = -a; lid.position.set(x - (x * c - TV * n), TV - (x * n + TV * c), 0); },
    fire(k, H) {
      const m = this.muzzle, b = [0, TV, -0.03], c = H.col;
      H.cone(b, [rnd(-0.2, 0.2), 0.35, 1], { len: 150, w: 46, life: 0.16, c, min: 0.7 });
      H.jet(b, [0, 0.3, 1], { n: 16, sp: [200, 800], spread: 0.9, life: [0.15, 0.4], c: H.hot });
      H.puff(b, [0, 0.4, 1], { n: 7, sp: [60, 240], r: [16, 32], life: [0.5, 0.9], a: 0.3 });
      H.puff(m, [0, 0.4, -1], { n: 5, sp: [40, 160], r: [7, 13], life: [0.42, 0.77], a: 0.32 });
      H.jet(m, [0, 0, -1], { n: 12, sp: [200, 800], spread: 0.8, life: [0.12, 0.35], c: H.hot });
      H.ring(m, { r0: 6, r1: 80, life: 0.24, c, w: 5 });
    },
    rfx(p, H) {
      if (H.at(0.07)) for (const u of RU) H.jet([-R0, TV, -u], [-1, 0.5, 0.2], { n: 6, sp: [120, 460], spread: 1.4, life: [0.1, 0.28], c: H.hot });
      if (H.at(RL.eject)) {
        H.toss(pod, [0, TV + 0.03, -PU], [-0.75, 2.0, -1.5], [3.4, 1.2, 2.2]);
        const b = [0, TV, -0.06]; H.cone(b, [0.1, -0.2, 1], { len: 170, w: 50, life: 0.2, c: H.col, min: 0.7 });
        for (const u of [0.1, 0.3, 0.5, 0.7]) H.puff([0, TV, -u], [0, 0.8, 0.5], { n: 3, sp: [80, 320], r: [14, 30], life: [0.4, 0.9], a: 0.34 });
        H.ring([0, TV, -PU], { r0: 14, r1: 140, life: 0.28, c: H.col, w: 6 });
      }
      if (H.at(RL.seat)) {
        H.ring([0, TV, -PU], { r0: 16, r1: 170, life: 0.32, c: H.col, w: 8, hex: true });
        for (const u of RU) { H.puff([-R0, TV - 0.03, -u], [-1, 0.3, 0.3], { n: 4, sp: [80, 280], r: [12, 24], life: [0.4, 0.8], a: 0.34 }); H.jet([-R0, TV - 0.03, -u], [-1, 0.2, 0.2], { n: 8, sp: [150, 600], spread: 1.4, life: [0.12, 0.32], c: H.hot }); }
      }
      tubes.forEach((t, i) => { if (H.at(this.LOAD(i))) { const q = [t.x, t.y, t.z - 0.05]; H.ring(q, { r0: 4, r1: 34, life: 0.24, c: '110,255,130', w: 4 }); H.flash(q, { r: 22, life: 0.12, c: '110,255,130' }); } });
      if (H.at(RL.rack)) {
        H.ring([0, TOP, -0.32], { r0: 14, r1: 160, life: 0.32, c: H.col, w: 7, hex: true });
        for (const u of RU) { H.jet([-R0, TV, -u], [-1, 0.2, 0.2], { n: 9, sp: [150, 640], spread: 1.2, life: [0.12, 0.32], c: H.hot }); H.puff([-R0, TV, -u], [-1, 0.4, 0.3], { n: 3, sp: [80, 240], r: [12, 22], life: [0.4, 0.8], a: 0.32 }); }
      }
    },
    anim(s, st) {
      pod.position.set(0, TV, -PU + 0.02 * slide(s.since ?? 9, 0.03, 0.16)); if (!st.reloading) { pod.visible = true; held.visible = false; this.open(0); }
      const n = noses.length, mag = s.mag || n, rl = st.reloading ? s.rl : -1, fresh = rl >= RL.seat;
      const fired = fresh || s.od ? 0 : n - Math.round((s.ammo ?? mag) / mag * n);
      noses.forEach((o, i) => { o.visible = i >= fired; });
      const glow = Math.exp(-(s.since ?? 9) * 3);
      rims.forEach((m, i) => {
        let k, c = s.od ? [1, 0.25, 0.3] : i < fired ? [1, 0.35, 0.1] : [1, 0.6, 0.2];
        if (fresh) { const on = rl >= this.LOAD(i); k = on ? 1 : 0.08; if (on) c = [0.35, 1.2, 0.45]; }
        else if (st.dead || rl >= RL.eject) k = 0.03;
        else if (i < fired) k = i === fired - 1 ? 0.15 + glow * 1.5 : 0.05;
        else k = i === fired ? 0.6 + 0.4 * Math.sin(s.t * 9) : 0.35;
        m.material.color.setRGB(...c.map(v => v * k));
      });
      this.muzzle.copy(tubes[clamp(fired - ((s.since ?? 9) < 0.25 ? 1 : 0), 0, n - 1)]);
    },
    status: s => 'SWARM',
  };
}

// TY-20 "TYPHOON": six-barrel rotary cannon. The cluster really turns, heats up red and coasts down
function buildGatling(M, T) {
  const g = new THREE.Group(), W = 0.074, SX = -(W + 0.014) / 2, V = 0.004;
  mesh(prism([[0.02, -0.066], [0.02, 0.034], [0.06, 0.052], [0.4, 0.052], [0.44, 0.03], [0.44, -0.04], [0.36, -0.056], [0.12, -0.064]], W, 0.007), M.dark, g);
  mesh(prism([[0.09, 0.026], [0.13, 0.072], [0.36, 0.072], [0.44, 0.046], [0.46, 0.0], [0.34, -0.012], [0.12, -0.002]], W + 0.014, 0.008), M.red, g);
  mesh(prism([[0.15, 0.0], [0.33, -0.004], [0.4, 0.02], [0.35, 0.048], [0.17, 0.05]], 0.006, 0.002), M.black, g).position.x = SX - 0.002;
  mesh(boxAt(0.003, 0.006, 0.2, SX - 0.006, 0.058, 0.25), M.orange, g);
  // motor housing: fat drum with cooling fins
  mesh(cylAt(0.05, 0.05, 0.07, 0, V, 0.485, 20), M.black, g);
  for (let i = 0; i < 3; i++) mesh(cylAt(0.055, 0.055, 0.009, 0, V, 0.465 + i * 0.02, 20), M.metal, g);
  mesh(cylAt(0.056, 0.05, 0.02, 0, V, 0.532, 20), M.red, g);
  // fixed shroud: half cage under the barrels, so the spin stays visible
  for (const a of [-0.35, 0.35, PI, PI - 0.8, PI + 0.8]) mesh(cylAt(0.005, 0.005, 0.3, Math.sin(a) * 0.055, V - Math.abs(Math.cos(a)) * 0.052 * (Math.cos(a) > 0 ? -1 : 1), 0.68, 8), M.dark, g);
  mesh(new THREE.TorusGeometry(0.053, 0.008, 8, 24).translate(0, V, -0.83), M.red2, g);
  // the cluster
  const br = part(g); br.position.set(0, V, 0);
  const R6 = 0.031;
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU, x = Math.cos(a) * R6, y = Math.sin(a) * R6;
    mesh(cylAt(0.0115, 0.0105, 0.38, x, y, 0.71, 12), i % 2 ? M.metal : M.mid, br);
    mesh(cylAt(0.0135, 0.0135, 0.03, x, y, 0.905, 12), M.dark, br);
    mesh(cylAt(0.0075, 0.0075, 0.004, x, y, 0.922, 10), M.glowHot, br);
  }
  for (const u of [0.6, 0.74, 0.875]) mesh(cylAt(0.045, 0.045, 0.014, 0, 0, u, 6), u > 0.8 ? M.orange : M.black, br);
  mesh(cylAt(0.012, 0.004, 0.4, 0, 0, 0.72, 10), M.metal, br);
  // carry handle on top, held by the left hand
  mesh(boxAt(0.02, 0.05, 0.02, 0, 0.08, 0.4), M.dark, g);
  mesh(prism([[0.4, -0.052], [0.62, -0.076], [0.62, -0.1], [0.38, -0.082]], 0.042, 0.006), M.black, g);
  mesh(boxAt(0.046, 0.006, 0.12, 0, -0.098, 0.55), M.orange, g);
  const grip = gripAt(g, M, 0.24, 0.3);
  // belt drum hanging under the receiver
  const mag = new THREE.Group(); mag.position.set(0, -0.058, -0.37); g.add(mag); mag.userData.keep = true;
  const dg = new THREE.CylinderGeometry(0.056, 0.056, 0.078, 18); dg.rotateZ(PI / 2); dg.translate(0, -0.06, 0); mesh(dg, M.dark, mag);
  for (const x of [-0.041, 0.041]) { const c = new THREE.CylinderGeometry(0.048, 0.048, 0.007, 18); c.rotateZ(PI / 2); c.translate(x, -0.06, 0); mesh(c, M.red2, mag); const c2 = new THREE.CylinderGeometry(0.02, 0.02, 0.011, 6); c2.rotateZ(PI / 2); c2.translate(x, -0.06, 0); mesh(c2, M.cell, mag); }
  mesh(boxAt(0.05, 0.03, 0.05, 0, -0.006, 0), M.black, mag);
  for (let i = 0; i < 4; i++) { const a = PI * 0.12 + i * 0.3; const b = new THREE.CylinderGeometry(0.005, 0.005, 0.05, 8); b.rotateZ(PI / 2); b.translate(0, -0.06 + Math.sin(a) * 0.058, -Math.cos(a) * 0.058); mesh(b, M.brass, mag); }
  mesh(prism([[-0.03, -0.1], [0.03, -0.1], [0.05, -0.03], [0.04, 0.03], [-0.03, 0.024]], W, 0.007), M.black, g);
  mesh(boxAt(W + 0.006, 0.12, 0.018, 0, -0.036, -0.036), M.red2, g);
  const hs = holoSight(g, M, 0.26, 0.072, M.red);
  decal(T.gtA, 0.2, 0.05, SX - 0.0052, 0.024, 0.255, -1, g);
  decal(T.hazard, 0.12, 0.012, SX + 0.002, -0.032, 0.38, -1, g);
  rearScreen(g, M, 0.062, 0.035, -0.75);
  const port = new THREE.Vector3(0.045, 0.0, -0.36);
  // feed hatch on the near side and a long brass belt that runs into it
  const FX = SX - 0.008, hatch = part(g); hatch.position.set(FX, 0.052, 0); mesh(prism([[0.17, -0.052], [0.32, -0.052], [0.34, -0.03], [0.32, 0.002], [0.17, 0.002]], 0.01, 0.003), M.red, hatch); mesh(boxAt(0.012, 0.012, 0.06, -0.006, -0.044, 0.25), M.orange, hatch); mesh(boxAt(0.004, 0.044, 0.13, SX - 0.006, 0.026, 0.25), M.black, g);
  const round = o => { mesh(cylAt(0.0088, 0.0088, 0.062, 0, 0, 0, 10), M.brass, o); mesh(cylAt(0.008, 0.002, 0.026, 0, 0, 0.044, 10), M.glowHot, o); mesh(boxAt(0.024, 0.005, 0.016, 0, 0, 0.012), M.black, o); return o; };
  const belt = Array.from({ length: 15 }, () => { const b = round(part(g)); b.visible = false; return b; });
  return {
    group: g, muzzle: new THREE.Vector3(0, V + R6, -0.93), br, ang: 0, casing: 0, heat: 0,
    grip, fore: { pos: new THREE.Vector3(0, -0.086, -0.55) }, ...hs,
    hip: HIP(0.25, -0.3, -0.62), hipLand: HIP(0.33, -0.235, -0.6), hipRot: [0.24, 0.22, 0.09],
    adsDepth: 0.42, ads: 'sight', mag, magDepth: 0.11, shadowR: 0.6,
    glow: [1, 0.45, 0.12], kick: [0.018, 0.035], flashI: 2.6, muzS: 1.15, title: 'TY-20 · TYPHOON', parts: [br, hatch, ...belt], focus: new THREE.Vector3(FX, 0.03, -0.25), imp: [0.55, 0.9, 1.6], word: '탕!', lockTxt: 'BELT FED',
    rlT: { eject: 0.1, fetch: 0.18, seat: 0.46, rack: 0.85, ready: 0.93 },
    // belt feed: hatch up, a long belt is laid in, the hatch is slapped shut and the spinning barrels drag the belt in
    rl: {
      gun: [[0], [0.1, -0.08, 0.05, -0.16, 0.05, 0.399, -0.06], [0.42, -0.08, 0.06, -0.16, 0.06, 0.427, -0.1], [0.46, -0.07, 0.03, -0.16, 0.04, 0.399, 0.04, 1], [0.6, -0.08, 0.06, -0.14, 0.08, 0.342, -0.04], [0.85, -0.04, 0.06, 0.0, 0.16, 0.152, 0], [1]],
      hand: [[0], [0.04], [0.09, -0.1, 0.0, -0.25, 0, 0, -1.2], [0.2, -0.26, -0.24, -0.2, 0, 0, -0.7], [0.36, -0.1, 0.0, -0.25, 0, 0, -1.0, 2], [0.38, -0.1, 0.0, -0.25, 0, 0, -1.0], [0.42, -0.17, 0.1, -0.25, 0, 0, -1.5], [0.46, -0.075, 0.035, -0.25, 0, 0, -1.5, 1], [0.52, -0.08, 0.035, -0.25, 0, 0, -1.5], [0.66], [1]],
    },
    reload(p, R) {
      const up = easeOut(clamp((p - 0.05) / 0.05, 0, 1)) * (1 - easeIn(clamp((p - 0.42) / 0.04, 0, 1))); hatch.rotation.z = -2.1 * up;
      // the belt hangs from the hatch in a swinging curve; while it runs, rounds move up the curve and vanish inside
      const here = smooth(0.2, 0.36, p), run = clamp((p - 0.5) / 0.33, 0, 1), used = (run * run * 0.5 + run * 0.5) * belt.length, sway = Math.sin(p * 26) * 0.012;
      belt.forEach((b, i) => {
        const s = (i - used) * 0.0235, on = p > 0.2 && s > -0.012; b.visible = on; if (!on) return; const q = Math.max(0, s), a = Math.min(1.45, q * 9), bend = q < 0.16 ? q : 0.16;
        b.position.set(FX - 0.004 - Math.sin(Math.min(1.45, bend * 9)) * 0.09 - q * 0.12 + sway * q * 6 - 0.22 * (1 - here), 0.026 + 0.014 * Math.sin(Math.min(PI, q * 26)) - Math.max(0, q - 0.05) * 1.05 - 0.26 * (1 - here), -0.25 + (run > 0 && run < 1 ? rnd(-1, 1) * 0.003 : 0)); b.rotation.z = a;
      });
      const w = p > 0.5 ? smooth(0.5, 0.78, p) * (1 - smooth(0.9, 1, p)) : 0; this.ang += w * 0.9; br.rotation.z = this.ang; this.heat = Math.max(this.heat, w);
      if (w) { R.x += rnd(-1, 1) * 0.003 * w; R.y += rnd(-1, 1) * 0.003 * w; R.rz += 0.06 * w; }
    },
    fire(k, H) {
      const m = this.muzzle, c = H.col;
      H.cone(m, [rnd(-0.15, 0.15), rnd(-0.1, 0.2), -1], { len: rnd(70, 130), w: rnd(16, 26), life: 0.07, c, min: 0.8 });
      if (Math.random() < 0.6) H.jet(m, [0, 0, -1], { n: 5, sp: [250, 1000], spread: 0.8, life: [0.1, 0.26], c: H.hot });
      if (Math.random() < 0.18) H.puff(m, [0, 0.8, -0.4], { n: 2, sp: [40, 130], r: [12, 22], life: [0.5, 0.9], a: 0.28 });
      if (++this.casing % 3 === 0) H.shell(port, [rnd(1.0, 1.7), rnd(0.8, 1.5), rnd(0.1, 0.6)], 0.7);
    },
    rfx(p, H) {
      const F = [FX, 0.026, -0.25];
      if (H.at(RL.eject)) { H.puff(F, [-0.6, 1, 0], { n: 6, sp: [60, 200], r: [12, 26], life: [0.5, 0.9], a: 0.3 }); for (let i = 0; i < 6; i++) H.shell([FX - 0.01, 0.02, -0.2 - i * 0.02], [rnd(-1.2, -0.3), rnd(0.2, 1.1), rnd(0, 0.5)], 0.8); }
      if (H.at(RL.seat)) { H.ring(F, { r0: 10, r1: 110, life: 0.26, c: H.col, w: 6 }); H.jet(F, [-1, 0.5, 0], { n: 14, sp: [180, 700], spread: 1.6, life: [0.12, 0.32], c: H.hot }); }
      if (p > 0.5 && p < 0.83 && H.chance(46)) { H.jet(F, [-0.6, 1, 0.3], { n: 2, sp: [160, 560], spread: 0.9, life: [0.12, 0.3], c: H.hot }); if (H.chance(20)) H.shell(port, [rnd(0.8, 1.5), rnd(0.8, 1.6), rnd(0, 0.5)], 0.7); }
      if (p > 0.6 && p < 0.92 && H.chance(70)) { const a = rnd(0, TAU); H.jet([Math.cos(a) * 0.05, V + Math.sin(a) * 0.05, -0.83], [Math.cos(a + 1.5), Math.sin(a + 1.5), 0], { n: 2, sp: [160, 620], spread: 0.4, life: [0.12, 0.34], c: H.hot }); }
      if (H.at(RL.rack)) { H.ring(this.muzzle, { r0: 12, r1: 150, life: 0.32, c: H.col, w: 6 }); H.cone(this.muzzle, [0, 0.2, -1], { len: 150, w: 34, life: 0.18, c: H.col, min: 0.8 }); H.jet(this.muzzle, [0, 0, -1], { n: 18, sp: [200, 900], spread: 1.4, life: [0.12, 0.36], c: H.hot }); }
    },
    anim(s, st) {
      hatch.rotation.z = 0; for (const b of belt) b.visible = false; const k = s.spin || 0; this.ang += st.dt * 34 * k; br.rotation.z = this.ang;
      this.heat = lerp(this.heat, k > 0.9 && (s.since ?? 9) < 0.2 ? 1 : 0, 1 - Math.exp(-st.dt * 1.4)); st.jitter = k * 0.0011; st.tilt = -0.02 * k;
    },
    status: s => ((s.spin || 0) >= 1 ? 'MAX RPM' : (s.spin || 0) > 0 ? 'SPIN UP' : 'IDLE'),
  };
}

// GV-3 "COLLAPSE": three claws hold a caged singularity; the gyroscope rings around it never stop
function buildGravity(M, T) {
  const g = new THREE.Group(), W = 0.066, SX = -(W + 0.014) / 2, V = 0.014, CU = 0.72;
  mesh(prism([[0.02, -0.06], [0.02, 0.03], [0.07, 0.05], [0.44, 0.05], [0.52, 0.026], [0.52, -0.02], [0.4, -0.05], [0.1, -0.06]], W, 0.007), M.dark, g);
  mesh(prism([[0.07, 0.026], [0.12, 0.068], [0.38, 0.068], [0.5, 0.04], [0.53, 0.012], [0.36, 0.0], [0.1, 0.0]], W + 0.014, 0.009), M.trim, g);
  mesh(prism([[0.14, 0.004], [0.36, 0.006], [0.42, 0.026], [0.35, 0.05], [0.16, 0.05]], 0.006, 0.002), M.armor, g).position.x = SX - 0.002;
  mesh(prism([[0.1, -0.012], [0.4, -0.012], [0.44, -0.03], [0.12, -0.04]], W + 0.008, 0.004), M.armor, g);
  mesh(boxAt(0.003, 0.004, 0.2, SX - 0.0065, 0.006, 0.26), M.gravRing, g);
  // field coils between body and claws
  for (let i = 0; i < 3; i++) mesh(cylAt(0.04 - i * 0.002, 0.04 - i * 0.002, 0.012, 0, V, 0.54 + i * 0.02, 20), i === 1 ? M.gravRing : M.mid, g);
  mesh(cylAt(0.034, 0.02, 0.03, 0, V, 0.61, 16), M.armor, g);
  // caged singularity and its rings
  const core = part(g); core.position.set(0, V, -CU); mesh(new THREE.IcosahedronGeometry(0.036, 3), M.gravCore, core);
  const r1 = part(g), r2 = part(g); for (const [q, R, m] of [[r1, 0.051, M.gravRing], [r2, 0.062, M.gravRing]]) { q.position.set(0, V, -CU); mesh(new THREE.TorusGeometry(R, 0.0062, 8, 36), m, q); for (const a of [0, PI]) mesh(new THREE.BoxGeometry(0.012, 0.012, 0.012).translate(Math.cos(a) * R, Math.sin(a) * R, 0), M.orange, q); }
  // the next core: floats in on its own, nobody touches it
  const orb = part(g); orb.visible = false; mesh(new THREE.IcosahedronGeometry(0.031, 3), M.orbHot, orb); mesh(new THREE.TorusGeometry(0.052, 0.0075, 8, 32), M.orbRing, orb); mesh(new THREE.TorusGeometry(0.044, 0.006, 8, 32).rotateX(PI / 2), M.gravCore, orb);
  // claws, hinged at the collar
  const claws = [0, 1, 2].map(i => {
    const a = PI / 2 + i * TAU / 3, c = part(g); c.rotation.z = a - PI / 2; c.position.set(0, V, -0.6);
    const q = part(c); mesh(prism([[0, 0.026], [0.03, 0.062], [0.13, 0.086], [0.23, 0.058], [0.262, 0.022], [0.226, 0.04], [0.13, 0.066], [0.045, 0.046], [0.02, 0.02]], 0.028, 0.005), M.trim, q);
    mesh(prism([[0.05, 0.07], [0.13, 0.092], [0.2, 0.073], [0.13, 0.082]], 0.014, 0.003), M.armor2, q); mesh(boxAt(0.012, 0.012, 0.014, 0, 0.026, 0.252), M.gravRing, q); return q;
  });
  mesh(prism([[0.44, -0.024], [0.6, -0.03], [0.6, -0.066], [0.46, -0.066]], 0.046, 0.006), M.black, g); mesh(boxAt(0.05, 0.005, 0.1, 0, -0.067, 0.53), M.armor2, g);
  const grip = gripAt(g, M, 0.27, 0.3), mag = cellMag(g, M, 0.39, -0.046, M.armor, 0.09);
  mesh(prism([[-0.03, -0.11], [0.02, -0.11], [0.09, -0.045], [0.09, 0.02], [-0.03, 0.03]], 0.044, 0.006), M.dark, g); mesh(boxAt(0.052, 0.13, 0.02, 0, -0.04, -0.034), M.armor, g);
  const hs = holoSight(g, M, 0.25, 0.068, M.armor);
  decal(T.gvA, 0.2, 0.05, SX - 0.0052, 0.03, 0.26, -1, g); rearScreen(g, M, 0.058, 0.035, -0.75);
  return {
    group: g, muzzle: new THREE.Vector3(0, V, -0.8), rings: 0, open: 0,
    grip, fore: { pos: new THREE.Vector3(0, -0.046, -0.53) }, ...hs,
    hip: HIP(0.245, -0.3, -0.62), hipLand: HIP(0.33, -0.235, -0.6), hipRot: [0.26, 0.23, 0.1],
    adsDepth: 0.42, ads: 'sight', mag, magDepth: 0.09, shadowR: 0.6,
    glow: [0.72, 0.4, 1], kick: [0.06, 0.13], flashI: 3.2, muzS: 1.35, title: 'GV-3 · COLLAPSE', parts: [core, r1, r2, orb, ...claws], focus: new THREE.Vector3(0, V, -CU), imp: [2, 4, 2], word: '쑤우욱', lockTxt: 'CORE CAGED',
    rlT: { eject: 0.13, fetch: 0.2, seat: 0.56, rack: 0.78, ready: 0.9 },
    // no hands: an open palm lifts a new core, it circles the gun once and falls into the claws by itself
    rl: {
      gun: [[0], [0.14, -0.065, 0.06, -0.2, 0.18, 0.272, 0.12], [0.36, -0.045, 0.09, -0.22, 0.1, 0.24, -0.12], [0.56, -0.075, 0.05, -0.2, 0.2, 0.288, 0.08], [0.74, -0.065, 0.08, -0.22, 0.16, 0.256, 0], [0.78, -0.035, 0.05, -0.12, 0.22, 0.208, 0, 1], [1]],
      hand: [[0], [0.05], [0.18, -0.16, -0.24, -0.5, 0.2, 0, -0.2], [0.32, -0.13, -0.07, -0.66, 0.3, 0, 0], [0.42, -0.14, -0.05, -0.68, 0.5, 0, 0.1], [0.56, -0.12, -0.08, -0.6, 0.1, 0, -0.3], [0.74, -0.12, -0.07, -0.62, 0.2, 0, -0.2], [0.78, -0.09, -0.05, -0.56, 0, 0, -0.3, 1], [0.94]],
    },
    reload(p, R) {
      const f = clamp((p - 0.36) / (RL.seat - 0.36), 0, 1), lift = smooth(0.2, 0.34, p), a = PI + f * TAU * 1.5, r = 0.15 * (1 - f * f), bobY = Math.sin(p * 30) * 0.004;
      orb.visible = p > 0.2 && p < RL.seat; orb.scale.setScalar(0.35 + 0.65 * lift);
      if (f <= 0) orb.position.set(lerp(-0.15, -0.13, lift), lerp(-0.12, 0.02, lift) + bobY, lerp(-0.6, -0.66, lift)); else { const q = smooth(0, 0.2, f); orb.position.set(lerp(-0.13, Math.cos(a) * r, q), lerp(0.02, V + Math.sin(a) * r, q), lerp(-0.66, -CU, q)); }
      orb.rotation.set(p * 20, p * 26, 0);
      R.y += Math.sin(p * 16) * 0.008; const k = p > RL.seat ? smooth(RL.seat, RL.rack, p) * (1 - smooth(RL.ready, 1, p)) : 0; if (k) { R.x += rnd(-1, 1) * 0.0026 * k; R.y += rnd(-1, 1) * 0.0026 * k; }
      R.rx += 0.14 * R.rk; R.z += 0.02 * R.rk;
    },
    fire(k, H) {
      const m = this.muzzle, c = H.col; for (let i = 0; i < 3; i++) H.ring(m, { r0: 10 + i * 14, r1: 90 + i * 45, life: 0.26 + i * 0.07, c: i % 2 ? '255,255,255' : c, w: 6 - i });
      for (const q of [0, 1, 2]) { const a = PI / 2 + q * TAU / 3; H.bolt([Math.cos(a) * 0.05, V + Math.sin(a) * 0.05, -0.84], [Math.cos(a + 2.1) * 0.07, V + Math.sin(a + 2.1) * 0.07, -0.68], { n: 1, life: 0.2, c, w: 2 }); }
      H.jet(m, [0, 0, -1], { n: 18, sp: [150, 760], spread: 2.4, life: [0.15, 0.42], c: H.hot, g: 0.2 }); H.puff(m, [0, 0.4, -0.8], { n: 5, sp: [40, 160], r: [8, 15], life: [0.35, 0.63], a: 0.3 });
    },
    idle(s, H) { if ((s.since ?? 9) > 0.8 && H.chance(5)) H.suck(this.muzzle, { c: H.col, r: 70 }); },
    rfx(p, H) {
      if (H.at(RL.eject)) { H.ring([0, V, -CU], { r0: 40, r1: 6, life: 0.24, c: H.col, w: 6 }); H.puff([0, V, -CU], [0, 1, 0], { n: 7, sp: [40, 160], r: [12, 26], life: [0.4, 0.8], a: 0.3 }); }
      if (p > 0.22 && p < RL.seat) { H.trail(orb.position.clone()); if (H.chance(30)) H.suck(orb.position.clone(), { c: H.col, r: 60 }); }
      if (H.at(RL.seat)) { H.ring([0, V, -CU], { r0: 120, r1: 8, life: 0.28, c: H.col, w: 7 }); H.ring([0, V, -CU], { r0: 80, r1: 6, life: 0.22, c: '255,255,255', w: 4 }); }
      if (p > RL.seat && p < RL.rack && H.chance(80)) H.suck([0, V, -CU], { c: Math.random() < 0.4 ? '255,255,255' : H.col, r: 130 });
      if (H.at(RL.rack)) { H.flash([0, V, -CU], { r: 150, life: 0.22, c: H.col }); H.ring([0, V, -CU], { r0: 10, r1: 190, life: 0.4, c: H.col, w: 7 }); H.ring([0, V, -CU], { r0: 6, r1: 120, life: 0.3, c: '255,255,255', w: 4 }); for (let i = 0; i < 5; i++) H.bolt([0, V, -CU], [rnd(-0.12, 0.12), rnd(-0.08, 0.14), -CU + rnd(-0.12, 0.1)], { n: 1, life: rnd(0.12, 0.28), c: H.col }); }
    },
    anim(s, st) {
      orb.visible = false; const rl = s.rl ?? -1, t = s.since ?? 9; this.rings += st.dt * (2.2 + 9 * Math.exp(-t * 2.5) + (rl > RL.seat ? 14 : 0));
      r1.rotation.set(this.rings, this.rings * 0.7, 0); r2.rotation.set(-this.rings * 0.6, 0, this.rings * 0.9);
      const op = rl >= 0 ? (rl < RL.rack ? smooth(0.03, 0.13, rl) * 0.62 : 0.62 * (1 - easeOut(clamp((rl - RL.rack) / 0.05, 0, 1)))) : t < 0.5 ? 0.3 * Math.sin(Math.min(1, t / 0.5) * PI) : 0;
      this.open = op; claws.forEach(c => { c.rotation.x = op; });
      const grow = rl >= 0 ? (rl < RL.eject ? 1 - rl / RL.eject * 0.5 : rl < RL.seat ? 0.01 : easeOut(clamp((rl - RL.seat) / (RL.rack - RL.seat), 0, 1))) : st.dead ? 0.01 : Math.min(1, 0.1 + t * 1.4);
      core.scale.setScalar(Math.max(0.01, grow) * (1 + 0.05 * Math.sin(s.t * 9))); const c = s.od ? [1, 0.25, 0.4] : [0.72, 0.4, 1], f = st.dead ? 0.1 : 0.8 + 0.3 * Math.sin(s.t * 5); M.gravRing.color.setRGB(...c.map(v => v * f));
    },
    status: s => (s.charge ? 'CHARGE' : 'STABLE'),
  };
}

// toothed blade lying flat (axis = y)
function sawBlade(R, teeth, h) {
  const sh = new THREE.Shape(); for (let i = 0; i < teeth; i++) { const a = i / teeth * TAU, b = a + TAU / teeth * 0.78; sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * R * 0.82, Math.sin(a) * R * 0.82); sh.lineTo(Math.cos(b) * R, Math.sin(b) * R); } sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false }); g.translate(0, 0, -h / 2); g.rotateX(PI / 2); g.deleteAttribute('uv'); return toCreasedNormals(g, 0.5);
}
// RB-5 "RIPSAW": throws spinning blades from a flat launch deck; the next blade rises out of the stack
function buildDisc(M, T) {
  const g = new THREE.Group(), W = 0.062, SX = -(W + 0.014) / 2, DU = 0.68, DV = 0.03;
  mesh(prism([[0.02, -0.06], [0.02, 0.028], [0.06, 0.044], [0.42, 0.044], [0.5, 0.012], [0.5, -0.03], [0.38, -0.05], [0.1, -0.058]], W, 0.006), M.dark, g);
  mesh(prism([[0.08, 0.024], [0.12, 0.064], [0.38, 0.064], [0.47, 0.03], [0.5, 0.004], [0.34, -0.008], [0.1, -0.004]], W + 0.014, 0.008), M.teal, g);
  mesh(prism([[0.14, 0.002], [0.34, 0.0], [0.4, 0.018], [0.34, 0.046], [0.16, 0.046]], 0.006, 0.002), M.trim, g).position.x = SX - 0.002;
  // launch deck: two rails with a gap for the blade, orange guard teeth at the front
  for (const x of [-1, 1]) {
    mesh(prism([[0.44, -0.006], [0.86, 0.004], [0.9, 0.014], [0.86, 0.022], [0.44, 0.018]], 0.02, 0.004), M.trim, g).position.x = x * 0.05;
    mesh(boxAt(0.024, 0.012, 0.06, x * 0.05, 0.02, 0.86), M.orange, g); mesh(boxAt(0.005, 0.005, 0.34, x * 0.038, 0.02, 0.66), M.glow, g);
  }
  mesh(prism([[0.42, -0.034], [0.8, -0.022], [0.8, -0.006], [0.42, 0.004]], 0.092, 0.006), M.dark, g); mesh(cylAt(0.018, 0.018, 0.02, 0, 0, 0, 16).rotateX(PI / 2).translate(0, 0.004, -DU), M.metal, g);
  mesh(prism([[0.48, -0.03], [0.68, -0.026], [0.68, -0.058], [0.5, -0.062]], 0.046, 0.006), M.black, g); mesh(boxAt(0.05, 0.005, 0.12, 0, -0.061, 0.58), M.teal, g);
  // blade on the deck, canted towards the shooter so its face shows
  const cant = part(g); cant.position.set(0, DV + 0.03, -DU); cant.rotation.z = 0.62;
  const blade = part(cant); mesh(sawBlade(0.108, 14, 0.008), M.metal, blade); mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.012, 24), M.teal, blade); mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.018, 6), M.orange, blade);
  for (let i = 0; i < 3; i++) mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.014, 10).translate(Math.cos(i * TAU / 3) * 0.047, 0, Math.sin(i * TAU / 3) * 0.047), M.black, blade);
  const grip = gripAt(g, M, 0.27, 0.3);
  // stack of spare blades = the magazine
  const mag = new THREE.Group(); mag.position.set(0, -0.05, -0.4); g.add(mag); mag.userData.keep = true;
  mesh(boxAt(0.05, 0.095, 0.06, 0, -0.045, 0), M.dark, mag);
  for (let i = 0; i < 5; i++) { mesh(sawBlade(0.052, 12, 0.005).translate(0, -0.018 - i * 0.015, 0), i % 2 ? M.mid : M.metal, mag); } mesh(boxAt(0.056, 0.012, 0.066, 0, -0.094, 0), M.orange, mag); mesh(boxAt(0.054, 0.07, 0.02, 0, -0.045, 0), M.cell, mag);
  mesh(prism([[-0.03, -0.1], [0.02, -0.1], [0.1, -0.04], [0.1, 0.02], [-0.03, 0.026]], 0.044, 0.006), M.black, g); mesh(boxAt(0.052, 0.12, 0.02, 0, -0.036, -0.034), M.teal, g);
  // starter cord: pulley on the near side, a line and a handle
  const PX = SX - 0.012, PV = 0.008, PU = 0.42; { const c = new THREE.CylinderGeometry(0.026, 0.026, 0.016, 18); c.rotateZ(PI / 2); c.translate(PX, PV, -PU); mesh(c, M.orange, g); const h = new THREE.CylinderGeometry(0.01, 0.01, 0.02, 6); h.rotateZ(PI / 2); h.translate(PX, PV, -PU); mesh(h, M.black, g); }
  const cord = part(g); cord.visible = false; mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 1, 6).translate(0, 0.5, 0), M.white, cord);
  const held = part(new THREE.Group()); mesh(cylAt(0.011, 0.011, 0.075, 0, 0, 0.02, 10), M.orange, held);
  const hs = holoSight(g, M, 0.24, 0.064, M.teal);
  decal(T.rbA, 0.19, 0.0475, SX - 0.0052, 0.024, 0.25, -1, g); rearScreen(g, M, 0.054, 0.033, -0.75);
  return {
    group: g, muzzle: new THREE.Vector3(0, DV, -0.9), blade, ang: 0, w: 0,
    grip, fore: { pos: new THREE.Vector3(0, -0.044, -0.58) }, ...hs,
    hip: HIP(0.245, -0.29, -0.6), hipLand: HIP(0.33, -0.235, -0.6), hipRot: [0.3, 0.24, 0.12],
    adsDepth: 0.42, ads: 'sight', mag, magDepth: 0.1, shadowR: 0.6,
    glow: [0.25, 0.95, 0.92], kick: [0.05, 0.08], flashI: 2, muzS: 1.1, title: 'RB-5 · RIPSAW', parts: [blade, cord], held, focus: new THREE.Vector3(0, DV + 0.05, -DU), imp: [1.8, 1.6, 3.4], word: '채앵!', lockTxt: 'BLADE SET',
    rlT: { eject: 0.1, fetch: 0.16, seat: 0.36, rack: 0.76, ready: 0.88 },
    // a blade is tossed onto the spindle like a frisbee, then the starter cord: one cough, a second pull, and it screams
    rl: {
      gun: [[0], [0.1, -0.11, 0.05, -0.08, 0.14, 0.14, 0.06], [0.33, -0.11, 0.06, -0.08, 0.16, 0.16, 0.06], [0.36, -0.11, 0.02, -0.08, 0.06, 0.16, 0.1, 1], [0.46, -0.1, 0.06, -0.08, 0.14, 0.24, 0], [0.52, -0.08, 0.05, -0.05, 0.1, 0.14, 0.1, 1], [0.62, -0.1, 0.06, -0.08, 0.16, 0.24, -0.02], [0.7, -0.11, 0.06, -0.1, 0.18, 0.28, -0.04], [0.76, -0.07, 0.05, -0.02, 0.08, 0.1, 0.14, 1], [0.86, -0.05, 0.04, -0.02, 0.1, 0.1, 0.04], [1]],
      hand: [[0], [0.04], [0.12, -0.2, -0.24, -0.4, 0, 0, -0.5], [0.2, -0.15, -0.04, -0.5, 0, 0, -0.9, 2], [0.27, -0.2, -0.1, -0.4, 0, 0, -0.7], [0.42, PX - 0.05, PV - 0.01, -PU, 0, 0, -1.1], [0.46, PX - 0.03, PV, -PU, 0, 0, -1.1], [0.52, -0.2, -0.13, -0.12, 0, 0, -0.8, 2], [0.62, PX - 0.03, PV, -PU, 0, 0, -1.1], [0.69, PX - 0.03, PV, -PU, 0, 0, -1.1], [0.76, -0.26, -0.18, -0.02, 0, 0, -0.7, 2], [0.8, -0.24, -0.2, -0.08, 0, 0, -0.6], [0.96]],
    },
    up: new THREE.Vector3(0, 1, 0), v: new THREE.Vector3(),
    reload(p, R) {
      // flight of the blade: from the palm in a high arc onto the deck
      const f = clamp((p - 0.17) / (RL.seat - 0.17), 0, 1); blade.visible = p > 0.13; blade.position.set(0, 0, 0); this.w = p < RL.seat ? 34 : p < 0.52 ? 5 : p < 0.62 ? 26 : p < RL.rack ? 9 : 60;
      if (p < RL.seat) blade.position.set(-0.17 * (1 - f), 0.24 * Math.sin(f * PI) * (1 - f * 0.4) - 0.1 * (1 - f) * (1 - f), 0.16 * (1 - f)); blade.position.y -= 0.02 * R.sk;
      const on = p > 0.44 && p < 0.8; held.visible = on; cord.visible = on;
      if (on) { const v = this.v.set(R.hx - PX, R.hy - PV, R.hz + PU), l = Math.max(0.001, v.length()); cord.position.set(PX, PV, -PU); cord.scale.set(1, l, 1); cord.quaternion.setFromUnitVectors(this.up, v.divideScalar(l)); }
      const shake = spike(p, 0.52, 0.04) * 0.5 + (p > RL.rack ? 1 - smooth(RL.ready, 1, p) : 0); R.x += rnd(-1, 1) * 0.005 * shake; R.y += rnd(-1, 1) * 0.005 * shake; R.rx += 0.12 * R.rk;
    },
    fire(k, H) {
      const m = this.muzzle, c = H.col; H.ring(m, { r0: 10, r1: 120, life: 0.22, c, w: 6 }); for (const sx of [-1, 1]) { H.cone([sx * 0.05, DV, -0.86], [sx * 0.5, 0.2, -1], { len: 86, w: 18, life: 0.12, c, min: 0.7 }); H.jet([sx * 0.05, DV, -0.84], [sx * 0.6, 0.4, -0.6], { n: 9, sp: [200, 900], spread: 0.6, life: [0.12, 0.36], c: '255,210,110' }); }
      H.puff([0, 0.03, -0.6], [0, 1, 0.3], { n: 3, sp: [40, 130], r: [10, 20], life: [0.4, 0.7], a: 0.25 });
    },
    rfx(p, H) {
      const hub = [0, DV + 0.03, -DU], ex = [PX, PV, -PU + 0.05];
      if (H.at(RL.eject)) { H.jet(hub, [0, 1, 0.2], { n: 10, sp: [160, 560], spread: 1.6, life: [0.15, 0.4], c: '255,215,120' }); H.puff(hub, [0, 1, 0], { n: 4, sp: [40, 150], r: [10, 20], life: [0.4, 0.8], a: 0.3 }); }
      if (H.at(RL.seat)) { H.ring(hub, { r0: 16, r1: 140, life: 0.28, c: H.col, w: 6 }); H.jet(hub, [0, 1, 0], { n: 18, sp: [200, 760], spread: 2.6, life: [0.14, 0.4], c: '255,225,140' }); }
      // exhaust: a cough on the first pull, a roar on the second
      if (H.at(0.52)) H.puff(ex, [-1, 0.6, 0.6], { n: 6, sp: [100, 300], r: [12, 24], life: [0.5, 1], a: 0.4, c: '190,190,200' });
      if (H.at(RL.rack)) { H.puff(ex, [-1, 0.6, 0.6], { n: 9, sp: [140, 420], r: [14, 30], life: [0.5, 1.1], a: 0.4, c: '190,190,200' }); H.cone(ex, [-1, 0.5, 0.5], { len: 120, w: 30, life: 0.18, c: '255,140,40' }); }
      if (p > RL.rack && p < 0.95 && H.chance(60)) { const q = rnd(0, TAU); H.jet([Math.cos(q) * 0.1, DV + 0.03, -DU + Math.sin(q) * 0.1], [Math.cos(q + 1.5), 0.4, Math.sin(q + 1.5)], { n: 2, sp: [200, 720], spread: 0.4, life: [0.14, 0.4], c: '255,215,120' }); }
      if (H.at(RL.rack)) { H.ring([0, DV, -DU], { r0: 20, r1: 170, life: 0.34, c: H.col, w: 6 }); H.flash([0, DV, -DU], { r: 90, life: 0.16, c: H.col }); H.jet([0, DV, -DU], [0, 0.6, 0], { n: 20, sp: [200, 820], spread: 3, life: [0.15, 0.42], c: '255,220,130' }); }
    },
    anim(s, st) {
      const t = s.since ?? 9, gone = st.dead || t < 0.3, up = easeOut(clamp((t - 0.3) / 0.2, 0, 1)); cord.visible = false; blade.position.set(0, -0.05 * (1 - up), 0);
      blade.visible = st.reloading || !gone; if (!st.reloading) this.w = lerp(this.w, t < 0.9 ? 30 : 7, 1 - Math.exp(-st.dt * 6)); this.ang += this.w * st.dt; blade.rotation.y = this.ang;
    },
    status: () => 'RIPSAW',
  };
}

// RV-6 "SUNDOWN": the duel revolver. Blued steel, brass and walnut, with a plasma core behind the cylinder.
// Fired from the hip: the left hand fans the hammer after every shot.
function buildRevolver(M, T) {
  const g = new THREE.Group();
  const CU = 0.118, CV = 0.034, CR = 0.03, CL = 0.066, BV = CV + 0.0185;     // cylinder centre / radius / length, bore height
  // frame: recoil shield, top strap, lower frame, front post
  mesh(prism([[0.022, -0.02], [0.012, 0.03], [0.03, 0.062], [0.05, 0.079], [0.083, 0.079], [0.083, -0.012], [0.06, -0.02]], 0.03, 0.005), M.blued, g);
  mesh(prism([[0.045, 0.067], [0.045, 0.08], [0.175, 0.084], [0.19, 0.078], [0.19, 0.067]], 0.026, 0.004), M.blued, g);
  mesh(prism([[0.05, -0.02], [0.05, 0.001], [0.19, 0.001], [0.19, -0.008], [0.165, -0.02]], 0.026, 0.004), M.blued, g);
  mesh(prism([[0.153, -0.012], [0.153, 0.076], [0.196, 0.078], [0.2, 0.02], [0.19, -0.012]], 0.028, 0.005), M.blued, g);
  mesh(prism([[0.028, 0.0], [0.024, 0.03], [0.038, 0.056], [0.078, 0.056], [0.078, 0.0]], 0.034, 0.003), M.brass, g);        // engraved side plate
  for (const [u, v] of [[0.036, 0.008], [0.068, 0.008], [0.068, 0.048]]) { const c = new THREE.CylinderGeometry(0.0032, 0.0032, 0.037, 6); c.rotateZ(PI / 2); c.translate(0, v, -u); mesh(c, M.metal, g); }
  // barrel: heavy octagon, vent rib, ejector housing, glowing conduit, hexagonal muzzle crown
  const barrel = part(g), B0 = 0.19, B1 = 0.43, BU = (B0 + B1) / 2;
  mesh(cylAt(0.0195, 0.0165, B1 - B0, 0, BV, BU, 8), M.blued, barrel);
  mesh(boxAt(0.011, 0.008, B1 - B0 - 0.01, 0, BV + 0.024, BU), M.blued, barrel);
  for (let i = 0; i < 6; i++) mesh(boxAt(0.0125, 0.006, 0.018, 0, BV + 0.0185, 0.215 + i * 0.036), M.black, barrel);
  mesh(cylAt(0.0085, 0.0085, 0.17, 0, BV - 0.027, 0.275, 12), M.blued, barrel);
  mesh(cylAt(0.0062, 0.0062, 0.02, 0, BV - 0.027, 0.368, 10), M.brass, barrel);
  for (const sx of [-1, 1]) mesh(boxAt(0.003, 0.0035, 0.15, sx * 0.0178, BV + 0.002, 0.3), M.glow, barrel);
  for (const u of [0.2, 0.232, 0.398]) mesh(cylAt(0.0215, 0.0215, 0.007, 0, BV, u, 8), M.brass, barrel);
  mesh(cylAt(0.0225, 0.0205, 0.024, 0, BV, B1 + 0.006, 6), M.dark, barrel);
  mesh(cylAt(0.0105, 0.0105, 0.004, 0, BV, B1 + 0.0185, 16), M.hexHot, barrel);
  mesh(prism([[0.408, BV + 0.02], [0.43, BV + 0.02], [0.427, BV + 0.044], [0.42, BV + 0.044]], 0.005, 0.001), M.brass, barrel);
  mesh(boxAt(0.024, 0.01, 0.014, 0, 0.087, 0.055), M.black, g);                  // rear notch
  // cylinder on its crane: swings out to the left, spins on its own axis
  const crane = part(g); crane.position.set(-0.014, 0.0, 0);
  mesh(boxAt(0.01, 0.034, 0.012, 0.007, CV * 0.45, 0.158), M.metal, crane);
  const cyl = part(crane); cyl.position.set(0.014, CV, -CU);
  const cg = new THREE.CylinderGeometry(CR, CR, CL, 24); cg.rotateX(PI / 2); mesh(cg, M.blued, cyl);
  for (const z of [-0.024, 0.027]) { const r = new THREE.CylinderGeometry(CR + 0.0012, CR + 0.0012, 0.005, 24); r.rotateX(PI / 2); r.translate(0, 0, z); mesh(r, M.brass, cyl); }
  const ax = new THREE.CylinderGeometry(0.006, 0.006, CL + 0.012, 10); ax.rotateX(PI / 2); mesh(ax, M.metal, cyl);
  const caps = [];
  for (let i = 0; i < 6; i++) {
    const a = PI / 2 + i * PI / 3, c = Math.cos(a), n = Math.sin(a), b = a + PI / 6;
    const fl = new THREE.CapsuleGeometry(0.0075, 0.026, 4, 10); fl.rotateX(PI / 2); fl.translate(Math.cos(b) * (CR + 0.002), Math.sin(b) * (CR + 0.002), -0.012); mesh(fl, M.black, cyl);
    const wn = new THREE.BoxGeometry(0.007, 0.003, 0.022); wn.rotateZ(a - PI / 2); wn.translate(c * CR, n * CR, 0.004); mesh(wn, M.cell, cyl);
    const h = new THREE.CylinderGeometry(0.0088, 0.0088, 0.003, 14); h.rotateX(PI / 2); h.translate(c * 0.0185, n * 0.0185, -CL / 2 - 0.0006); mesh(h, M.black, cyl); const h2 = h.clone(); h2.translate(0, 0, CL + 0.001); mesh(h2, M.black, cyl);
    const cap = part(cyl); caps.push(cap);
    const r = new THREE.CylinderGeometry(0.0098, 0.0098, 0.004, 14); r.rotateX(PI / 2); r.translate(c * 0.0185, n * 0.0185, CL / 2 + 0.002); mesh(r, M.brass, cap);
    const pr = new THREE.CylinderGeometry(0.0036, 0.0036, 0.002, 10); pr.rotateX(PI / 2); pr.translate(c * 0.0185, n * 0.0185, CL / 2 + 0.0045); mesh(pr, M.cellFull, cap);
  }
  // hammer (cocks back) and trigger
  const hammer = part(g); hammer.position.set(0, 0.04, -0.034);
  mesh(prism([[-0.006, 0], [0.01, 0], [0.012, 0.03], [0.006, 0.04], [-0.016, 0.05], [-0.022, 0.044], [-0.006, 0.03]], 0.011, 0.002), M.metal, hammer);
  mesh(boxAt(0.016, 0.004, 0.012, 0, 0.0475, -0.016), M.brass, hammer);
  mesh(prism([[0.075, -0.018], [0.082, -0.018], [0.088, -0.046], [0.08, -0.05]], 0.007, 0.0015), M.metal, g);
  const guard = new THREE.TorusGeometry(0.026, 0.0036, 8, 20, PI); guard.rotateY(PI / 2); guard.rotateX(PI); guard.translate(0, -0.02, -0.084); mesh(guard, M.brass, g);
  // walnut plow-handle grip with a brass butt cap
  const grip = new THREE.Group(); grip.position.set(0, -0.012, -0.034); grip.rotation.x = 0.34; g.add(grip);
  mesh(prism([[-0.022, 0.018], [0.024, 0.006], [0.022, -0.05], [0.034, -0.108], [-0.014, -0.122], [-0.028, -0.06]], 0.035, 0.009), M.walnut, grip);
  mesh(prism([[0.036, -0.1], [0.034, -0.114], [-0.014, -0.128], [-0.018, -0.114]], 0.037, 0.004), M.brass, grip);
  const med = new THREE.CylinderGeometry(0.0075, 0.0075, 0.039, 6); med.rotateX(0); med.rotateZ(PI / 2); med.translate(0, -0.012, 0.002); mesh(med, M.glow, grip);
  decal(T.rvA, 0.13, 0.0162, -0.0202, BV + 0.0125, 0.305, -1, barrel);
  // speed loader (the "magazine" the left hand brings in)
  const OPEN = 1.75, mag = part(g); mag.position.set(-0.062, -0.012, -0.052);
  const hub = new THREE.CylinderGeometry(0.02, 0.024, 0.016, 6); hub.rotateX(PI / 2); mesh(hub, M.brass, mag);
  const knob = new THREE.CylinderGeometry(0.009, 0.009, 0.022, 12); knob.rotateX(PI / 2); knob.translate(0, 0, 0.016); mesh(knob, M.dark, mag);
  for (let i = 0; i < 6; i++) { const a = i * PI / 3, r = new THREE.CylinderGeometry(0.0078, 0.0078, 0.042, 12); r.rotateX(PI / 2); r.translate(Math.cos(a) * 0.0185, Math.sin(a) * 0.0185, -0.026); mesh(r, M.brass, mag); const t = new THREE.ConeGeometry(0.0074, 0.014, 12); t.rotateX(-PI / 2); t.translate(Math.cos(a) * 0.0185, Math.sin(a) * 0.0185, -0.054); mesh(t, M.cell, mag); }
  return {
    group: g, muzzle: new THREE.Vector3(0, BV, -(B1 + 0.03)), loader: true,
    grip: { pos: grip.position.clone(), rot: 0.34 }, fore: { pos: new THREE.Vector3(-0.13, -0.17, 0.02) }, sight: new THREE.Vector3(0, 0.1, -0.055), reticle: null,
    hip: HIP(0.062, -0.165, -0.47), hipLand: HIP(0.16, -0.14, -0.46), hipRot: [0.17, 0.12, 0.05],
    adsDepth: 0.4, ads: 'sight', mag, magDepth: 0.02, shadowR: 0.4,
    rlPose: { x: -0.05, y: 0.045, z: -0.04, rx: 0.34, ry: -0.42, rz: -0.3 },
    glow: [1, 0.62, 0.2], kick: [0.05, 0.3], flashI: 4.5, muzS: 1.5, title: 'RV-6 · SUNDOWN',
    works: { crane, cyl, hammer, caps, OPEN, CL, ring: 0.0185 }, parts: [barrel, crane, cyl, hammer, ...caps], imp: [2.2, 11, 3.4], lockTxt: 'SIX ROUNDS',
    rlT: { eject: 0.19, fetch: 0.3, seat: 0.53, rack: 0.7, ready: 0.93 }, grab: [0.56, 0.64],
    turn: 0, shotsN: 0,
    anim(s, st) {
      const t = s.since ?? 9, left = s.ammo ?? 6;
      crane.rotation.z = 0;
      // hammer drops on the shot; the left palm rakes it back, which also turns the cylinder one chamber
      const cock = t < 0.1 ? 0 : easeOut(clamp((t - 0.1) / 0.09, 0, 1));
      hammer.rotation.x = 0.75 * cock;
      this.turn = lerp(this.turn, (6 - left) * PI / 3, 1 - Math.exp(-st.dt * (t > 0.1 ? 26 : 3)));
      cyl.rotation.z = this.turn;
      if (t > 0.03 && t < 0.34) {
        const k = t < 0.1 ? easeOut((t - 0.03) / 0.07) : t < 0.17 ? 1 : 1 - easeInOut((t - 0.17) / 0.17), back = t < 0.1 ? 0 : easeOut(clamp((t - 0.1) / 0.08, 0, 1));
        st.handOff.set(0.128 * k, 0.262 * k, (-0.055 + 0.085 * back) * k);
      }
      if (!st.reloading) for (const c of caps) c.visible = true;
    },
    reload(p, R) {
      // muzzle up, cylinder kicked out, brass rains down; six fresh rounds, a long spin, wrist-flick shut, twirl
      const o = easeOut(clamp((p - 0.05) / 0.07, 0, 1)) * (1 - easeIn(clamp((p - RL.rack + 0.035) / 0.035, 0, 1)));
      crane.rotation.z = OPEN * o; hammer.rotation.x = 0.4 * o;
      const dump = smooth(0.1, 0.18, p) * (1 - smooth(0.26, 0.36, p));
      R.rx += 0.62 * dump - 0.1 * R.rk; R.y += 0.03 * dump; R.rz += 0.1 * o;
      const flick = smooth(0.62, 0.67, p) * (1 - smooth(RL.rack - 0.01, RL.rack + 0.03, p));
      R.rz -= 0.5 * flick; R.x -= 0.03 * flick; R.rz += 0.35 * R.rk;
      const sp = clamp((p - RL.seat - 0.01) / (RL.rack - RL.seat), 0, 1.6);
      cyl.rotation.z = (p < RL.seat ? 0 : TAU * 5 * easeOut(Math.min(1, sp / 1.6)));
      this.turn = 0;
      for (const c of caps) c.visible = p < RL.eject || p > RL.seat;
      const t = clamp((p - 0.76) / 0.16, 0, 1);
      if (t > 0 && t < 1) { R.spin = TAU * 2 * easeInOut(t); R.z -= 0.05 * Math.sin(t * PI); }
      this.spinning = t > 0 && t < 1;
    },
    fire(k, H) {
      const m = this.muzzle, c = H.col;
      for (let i = 0; i < 4; i++) H.cone(m, [(i - 1.5) * 0.2, rnd(-0.1, 0.25), -1], { len: rnd(110, 180), w: rnd(22, 36), life: rnd(0.1, 0.17), c: i % 2 ? '255,110,40' : c, min: 0.85 });
      // cylinder-gap flash: two blades of fire out of the sides
      for (const sx of [-1, 1]) { H.cone([sx * 0.02, BV, -0.152], [sx, 0.35, 0], { len: 95, w: 15, life: 0.12, c }); H.jet([sx * 0.02, BV, -0.152], [sx, 0.3, 0], { n: 8, sp: [200, 800], spread: 0.5, life: [0.1, 0.3], c: H.hot }); }
      H.jet(m, [0, 0.1, -1], { n: 28, sp: [250, 1300], spread: 0.9, life: [0.12, 0.42], c: H.hot });
      H.jet(m, [0, 0.4, -1], { n: 12, sp: [60, 280], spread: 2.2, life: [0.5, 1], c: '255,140,50', g: 0.25 });
      H.puff(m, [0, 0.5, -0.5], { n: 9, sp: [40, 220], r: [10, 22], life: [0.49, 0.91], a: 0.4, c: '238,226,208' });
      H.ring(m, { r0: 10, r1: 170, life: 0.28, c, w: 6 });
      H.ring(m, { r0: 5, r1: 90, life: 0.2, c: '255,255,255', w: 3, hex: true });
    },
    idle(s, H) {
      const t = s.since ?? 9;
      if (t > 0.12 && t < 2.6 && H.chance(16)) H.puff(this.muzzle, [0, 1, 0], { n: 1, sp: [24, 60], r: [5, 10], life: [0.7, 1.3], a: 0.26 * (1 - t / 3), c: '235,230,220' });
      if (s.twirl) { H.trail(this.muzzle); if (H.chance(50)) H.jet(this.muzzle, [0, 0, -1], { n: 1, sp: [20, 140], spread: 2.4, life: [0.2, 0.5], c: H.col, g: 0.3 }); }
    },
    rfx(p, H) {
      const C = [-0.062, -0.01, -0.09];
      if (H.at(0.11)) { H.ring(C, { r0: 6, r1: 60, life: 0.2, c: H.col, w: 4 }); H.puff(C, [-0.4, 1, 0.4], { n: 4, sp: [60, 200], r: [10, 20], life: [0.5, 0.9], a: 0.36, c: '235,226,210' }); }
      if (H.at(RL.eject)) for (let i = 0; i < 6; i++) H.shell([C[0] + rnd(-0.02, 0.02), C[1] + rnd(-0.02, 0.02), -0.06], [rnd(-0.5, 0.3), rnd(-0.1, 0.7), rnd(0.35, 0.9)], 1);
      if (p > RL.seat + 0.02 && p < RL.rack && H.chance(60)) H.jet(C, [-0.6, 1, 0], { n: 2, sp: [120, 460], spread: 1.6, life: [0.1, 0.25], c: H.col });
      if (H.at(RL.rack)) { H.ring([0, CV, -CU], { r0: 10, r1: 130, life: 0.28, c: H.col, w: 6, hex: true }); H.jet([0, CV, -CU], [-1, 0.6, 0], { n: 16, sp: [200, 800], spread: 1.2, life: [0.15, 0.4], c: H.hot }); }
      if (this.spinning) H.trail(this.muzzle);
    },
    status: () => 'DUEL',
  };
}

// DM-2 "SOL & LUNA": a pair of flintlock muskets, one in each hand. Right: crimson lacquer and gold, left: navy and silver.
// The guns fire in turn. To reload both are thrown in the air, catch a new flint crystal up there and are caught again.
function buildMusket(M, T, hands) {
  const g = new THREE.Group(), BV = 0.046, GY = -0.012, GZ = -0.034, GR = -0.3;
  const tube = (pts, r, n = 24) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => new THREE.Vector3(...q))), n, r, 6);
  function pistol(s, wood, gold, fine, gemM) {                    // s: side (x) of the lock, the one that faces the player
    const side = part(g), gun = part(side), barrel = part(gun);
    // stock: a slim forend that swells at the lock and runs into the bird's-head grip
    mesh(prism([[0.004, 0.0], [-0.012, 0.022], [-0.004, 0.04], [0.04, 0.046], [0.43, 0.043], [0.447, 0.034], [0.43, 0.022], [0.22, 0.014], [0.14, 0.0], [0.1, -0.014], [0.04, -0.018]], 0.028, 0.007), wood, gun);
    const grip = new THREE.Group(); grip.position.set(0, GY, GZ); grip.rotation.x = GR; gun.add(grip);
    mesh(prism([[-0.02, 0.03], [0.03, 0.03], [0.022, -0.01], [0.014, -0.05], [0.018, -0.088], [0.03, -0.108], [0.012, -0.128], [-0.014, -0.124], [-0.022, -0.09], [-0.022, -0.04]], 0.03, 0.009), wood, grip);
    const pom = new THREE.SphereGeometry(0.026, 14, 10); pom.scale(0.92, 0.8, 1.1); pom.translate(0, -0.122, -0.008); mesh(pom, gold, grip);
    const pg = new THREE.OctahedronGeometry(0.013, 0); pg.translate(0, -0.143, -0.008); mesh(pg, gemM, grip);
    for (const v of [-0.006, -0.098]) mesh(boxAt(0.0325, 0.006, 0.044, 0, v, v > -0.05 ? 0.002 : -0.001), gold, grip);
    // barrel: blued octagon, then round
    mesh(cylAt(0.0195, 0.0165, 0.2, 0, BV, 0.125, 8), M.blued, barrel); mesh(cylAt(0.0142, 0.0128, 0.28, 0, BV, 0.36, 18), M.blued, barrel);
    // straight to the very end: a slim octagon again, engraved gold bands and a plain ring round the bore
    mesh(cylAt(0.0143, 0.0143, 0.088, 0, BV, 0.531, 8), M.blued, barrel); mesh(cylAt(0.0166, 0.0166, 0.012, 0, BV, 0.573, 8), gold, barrel); mesh(cylAt(0.0158, 0.0158, 0.005, 0, BV, 0.552, 8), gold, barrel);
    const bore = new THREE.CircleGeometry(0.0098, 18); bore.rotateY(PI); bore.translate(0, BV, -0.5795); mesh(bore, M.black, barrel);
    for (const x of [-1, 1]) { const d = new THREE.OctahedronGeometry(0.0078, 0); d.scale(0.3, 0.8, 1.9); d.translate(x * 0.0138, BV, -0.522); mesh(d, fine, barrel); }
    for (const u of [0.452, 0.468]) mesh(cylAt(0.0158, 0.0158, 0.0045, 0, BV, u, 18), gemM, barrel);
    for (const [u, r] of [[0.03, 0.0235], [0.218, 0.0198], [0.232, 0.018], [0.34, 0.0166], [0.46, 0.0172], [0.485, 0.0172]]) mesh(cylAt(r, r, 0.008, 0, BV, u, u < 0.22 ? 8 : 18), gold, barrel);
    // vines wound around it, with leaves
    for (const h of [0, PI]) {
      const p = []; for (let i = 0; i <= 26; i++) { const q = i / 26, a = h + q * TAU * 1.75, r = q < 0.44 ? 0.0198 - q * 0.004 : 0.0152; p.push([Math.cos(a) * r, BV + Math.sin(a) * r, -(0.045 + q * 0.4)]); }
      mesh(tube(p, 0.0026, 64), fine, barrel);
      for (let i = 1; i < 9; i++) { const q = p[i * 3 - 1], l = new THREE.OctahedronGeometry(0.0092, 0); l.scale(0.55, 0.55, 1.4); l.rotateY(i % 2 ? 0.7 : -0.7); l.translate(q[0] * 1.14, BV + (q[1] - BV) * 1.14, q[2]); mesh(l, fine, barrel); }
    }
    mesh(prism([[0.545, BV + 0.013], [0.566, BV + 0.013], [0.56, BV + 0.027], [0.555, BV + 0.027]], 0.005, 0.001), gold, barrel);
    // ramrod, trigger guard with a curled tail, trigger
    mesh(cylAt(0.0038, 0.0038, 0.28, 0, 0.015, 0.33, 8), gold, gun); mesh(cylAt(0.0064, 0.0046, 0.018, 0, 0.015, 0.475, 10), gold, gun); for (const u of [0.22, 0.4]) mesh(cylAt(0.007, 0.007, 0.016, 0, 0.0145, u, 10), gold, gun);
    const guard = new THREE.TorusGeometry(0.027, 0.0044, 8, 20, PI); guard.rotateY(PI / 2); guard.rotateX(PI); guard.translate(0, -0.02, -0.084); mesh(guard, gold, gun);
    mesh(tube([[0, -0.02, -0.11], [0, -0.03, -0.128], [0, -0.022, -0.144], [0, -0.012, -0.134], [0, -0.018, -0.127]], 0.004), gold, gun);
    mesh(prism([[0.074, -0.018], [0.081, -0.018], [0.087, -0.044], [0.079, -0.047]], 0.007, 0.0015), gold, gun);
    for (const x of [-1, 1]) {
      // scrollwork on both flanks: a spiral with a runner along the forend, and a fan of three feathers
      const sp = []; for (let i = 0; i <= 22; i++) { const a = i / 22 * TAU * 1.25, r = 0.0135 * (1 - i / 27); sp.push([x * 0.0152, 0.027 + Math.sin(a) * r, -(0.168 + Math.cos(a) * r)]); } mesh(tube(sp, 0.0027, 44), fine, gun);
      mesh(tube([[x * 0.0152, 0.0385, -0.17], [x * 0.0152, 0.034, -0.21], [x * 0.0152, 0.024, -0.245], [x * 0.0152, 0.031, -0.285], [x * 0.0152, 0.037, -0.32], [x * 0.0152, 0.028, -0.355], [x * 0.0152, 0.033, -0.395], [x * 0.0152, 0.036, -0.42]], 0.0027, 40), fine, gun);
      for (let i = 0; i < 7; i++) { const u = 0.19 + i * 0.034, l = new THREE.OctahedronGeometry(0.0085, 0); l.scale(0.3, 0.5, 1.3); l.rotateX(i % 2 ? 0.8 : -0.8); l.translate(x * 0.0152, [0.031, 0.022, 0.03, 0.038, 0.029, 0.034, 0.036][i] + (i % 2 ? 0.005 : -0.005), -u - 0.012); mesh(l, fine, gun); }
      for (const [v, w, r] of [[-0.03, 0.002, 0.0085], [-0.055, 0.0, 0.0062], [-0.076, 0.003, 0.0046]]) { const d = new THREE.OctahedronGeometry(r, 0); d.scale(0.35, 1.25, 0.9); d.translate(x * 0.0155, v, -w); mesh(d, fine, grip); };
      for (let i = 0; i < 3; i++) { const f = mesh(prism([[0.0, 0], [-0.03, 0.006], [-0.074 + i * 0.012, 0.024], [-0.052 + i * 0.01, 0.005], [-0.02, -0.008]], 0.005, 0.0012), gold, gun); f.position.set(x * (0.017 + i * 0.0016), 0.052 - i * 0.0125, -0.155 + i * 0.01); f.rotation.set(-0.5 + i * 0.26, x * 0.34, 0); }
    }
    // lock: plate, pan, frizzen, and the cock that holds a glowing flint crystal
    mesh(prism([[-0.004, 0.012], [-0.006, 0.032], [0.022, 0.042], [0.1, 0.04], [0.126, 0.028], [0.108, 0.012], [0.05, 0.006]], 0.007, 0.002), gold, gun).position.x = s * 0.0155;
    const hub = new THREE.CylinderGeometry(0.008, 0.008, 0.012, 12); hub.rotateZ(PI / 2); hub.translate(s * 0.022, 0.028, -0.036); mesh(hub, M.dark, gun);
    mesh(boxAt(0.016, 0.006, 0.022, s * 0.024, 0.046, 0.088), M.dark, gun); mesh(boxAt(0.011, 0.003, 0.015, s * 0.024, 0.0495, 0.088), gemM, gun);
    mesh(prism([[0.098, 0.046], [0.105, 0.046], [0.112, 0.064], [0.104, 0.078], [0.098, 0.077], [0.103, 0.063]], 0.013, 0.002), M.metal, gun).position.x = s * 0.024;
    const cock = part(gun); cock.position.set(s * 0.024, 0.028, -0.036);
    mesh(prism([[-0.005, 0], [0.006, -0.002], [0.004, 0.015], [0.016, 0.026], [0.014, 0.036], [0.028, 0.04], [0.028, 0.045], [0.0, 0.046], [-0.007, 0.056], [-0.012, 0.054], [-0.007, 0.042], [-0.003, 0.03], [-0.009, 0.016]], 0.008, 0.0016), gold, cock);
    const fl = new THREE.OctahedronGeometry(0.0085, 0); fl.scale(0.7, 0.8, 1.5); fl.translate(0, 0.05, -0.022); mesh(fl, gemM, cock);
    // the jewel on top of the breech: it holds the shots, and is thrown out when they are gone
    const seat = new THREE.CylinderGeometry(0.0125, 0.017, 0.01, 8); seat.translate(0, BV + 0.024, -0.052); mesh(seat, gold, gun);
    const gem = part(gun); gem.position.set(0, BV + 0.036, -0.052);
    const gm = new THREE.OctahedronGeometry(0.0142, 0); gm.scale(0.86, 1, 1.1); mesh(gm, gemM, gem);
    // tassel
    const tas = part(gun); tas.position.set(0, -0.116, 0.008); const cord = new THREE.CylinderGeometry(0.002, 0.002, 0.03, 6); cord.translate(0, -0.015, 0); mesh(cord, gold, tas); const bead = new THREE.SphereGeometry(0.0072, 10, 8); bead.translate(0, -0.032, 0); mesh(bead, gold, tas); const fr = new THREE.CylinderGeometry(0.0055, 0.0115, 0.044, 9); fr.translate(0, -0.058, 0); mesh(fr, M.orange, tas);
    // its own hand (a mirrored right hand for the left one)
    const hand = hands.R.clone(); hand.userData.keep = true; hand.position.set(0, GY, GZ); hand.rotation.set(GR, 0, 0); if (s > 0) hand.scale.x = -1; side.add(hand);
    return { side, gun, barrel, cock, gem, tas, hand, pan: [s * 0.024, 0.052, -0.088], t: 9, v: 0 };
  }
  const P = [pistol(-1, M.crimson, M.brass, M.goldF, M.gemR), pistol(1, M.navy, M.silver, M.silverF, M.gemL)], COL = ['255,176,50', '90,190,255'], HOT = ['255,236,170', '215,242,255'];
  const mag = part(g), muz = new THREE.Vector3(0, BV, -0.584), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), O = { x: 0.1, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
  return {
    group: g, muzzle: new THREE.Vector3(0, BV, -0.584), loader: true, twin: [new THREE.Vector3(), new THREE.Vector3()], dir: new THREE.Vector3(0, 0, -1), dirs: [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1)], own: P.map(p => p.hand), now: 0,
    grip: { pos: new THREE.Vector3(0, 0, 0), rot: 0 }, fore: { pos: new THREE.Vector3(0, 0, 0) }, sight: new THREE.Vector3(0, 0.17, 0), reticle: null, focus: new THREE.Vector3(0, 0.06, -0.12),
    hip: HIP(0, -0.155, -0.43), hipLand: HIP(0, -0.15, -0.43), hipRot: [0.06, 0, 0], adsDepth: 0.4, ads: 'sight', mag, magDepth: 0.02, shadowR: 0.5,
    rl: { gun: [[0], [1]], hand: [[0], [1]] }, glow: [1, 0.7, 0.24], kick: [0.012, 0.03], flashI: 4.2, muzS: 1.4, title: 'DM-2 · SOL & LUNA', imp: [0.35, 1.1, 0.5], lockTxt: 'SOL & LUNA', word: '탁! 탁!',
    rlT: { eject: 0.12, fetch: 0.2, seat: 0.53, rack: 0.77, ready: 0.92 }, grab: [0.5, 0.6], parts: P.flatMap(p => [p.side, p.gun, p.barrel, p.cock, p.gem, p.tas]), shotAt: null,
    // where each barrel points from, in the space of the whole weapon
    aimAt() { P.forEach((p, i) => { m4.multiplyMatrices(p.side.matrix, p.gun.matrix); this.twin[i].copy(muz).applyMatrix4(m4); q4.setFromRotationMatrix(m4); this.dirs[i].set(0, 0, -1).applyQuaternion(q4); }); this.muzzle.copy(this.twin[this.now]); this.dir.copy(this.dirs[this.now]); },
    at(i, v) { return new THREE.Vector3(...v).applyMatrix4(P[i].gun.matrix).applyMatrix4(P[i].side.matrix); },
    anim(s, st) {
      if (s.shot !== undefined && s.shot !== this.shotAt) { if (this.shotAt !== null) P[this.now = s.side ? 1 : 0].t = 0; this.shotAt = s.shot; }
      const a = s.aim || 0, rl = st.reloading ? s.rl : -1;
      P.forEach((p, i) => {
        const S = i ? -1 : 1, t = (p.t += st.dt), up = t < 0.045 ? easeOut(t / 0.045) : Math.exp(-(t - 0.045) / 0.1), bob = Math.sin(s.t * 1.7 + i * 2.2) * 0.0022 * (1 - a);
        O.x = lerp(lerp(st.land ? 0.26 : 0.1, st.land ? 0.17 : 0.083, st.up), st.land ? 0.2 : 0.092, a); O.y = bob + 0.014 * up; O.z = 0.075 * up; O.rx = 0.3 * up; O.ry = lerp(lerp(0, st.land ? 0.16 : 0.055, st.up), 0.02, a); O.rz = lerp(0.24, 0.1, a) + 0.12 * up; let spin = 0, hy = 0, hr = 0, lift = 0, lx = 0, far = 0;
        let ck = t < 0.02 ? 1 - t / 0.02 : t < 0.2 ? 0 : easeOut(clamp((t - 0.2) / 0.12, 0, 1)), gem = !st.dead;
        if (rl >= 0) {
          const d = i * 0.03, q = clamp((rl - 0.17 - d) / (RL.seat - 0.17 - (i ? 0 : 0.03)), 0, 1), air = q > 0 && q < 1, catchK = spike(rl, RL.seat - (i ? 0 : 0.03) + d * 0, 0.05);
          // muzzles up, spent jewels out, then up they go
          const lean = smooth(0, 0.09, rl) * (1 - smooth(0.15, 0.24, rl)); O.rx += 0.62 * lean; O.y += 0.012 * lean - 0.05 * smooth(0.1, 0.165, rl) * (1 - smooth(0.165, 0.22, rl)); O.rz += 0.35 * lean;
          if (air) { const w = Math.sin(q * PI); lift = 4 * q * (1 - q) * 0.3; lx = -S * 0.012 * w; far = 0.34 * w; O.x = lerp(O.x, 0.07, w); O.ry *= 1 - w; O.rz *= 1 - w; spin = S * TAU * 2 * (q < 0.5 ? easeOut(q * 2) * 0.55 : 0.55 + 0.45 * ((q - 0.5) * 2)); hy = -0.2 * Math.sin(q * PI); hr = -0.3 * Math.sin(q * PI); }
          O.y -= 0.045 * catchK; O.rx -= 0.16 * catchK;
          gem = rl < RL.eject || rl > 0.37 + d; ck = rl < RL.rack - 0.03 ? 0.1 : clamp((rl - RL.rack + 0.03) / 0.03, 0, 1);
          // one turn around the finger each, in opposite directions, then the barrels are struck together
          const w = clamp((rl - 0.58) / 0.13, 0, 1); if (w > 0 && w < 1) { spin = -S * TAU * easeInOut(w); O.z -= 0.2 * Math.sin(w * PI); O.y += 0.04 * Math.sin(w * PI); }
          const X = smooth(0.69, RL.rack, rl) * (1 - smooth(RL.rack + 0.03, 0.93, rl)); O.x = lerp(O.x, 0.052, X); O.rz = lerp(O.rz, 0.85, X); O.ry = lerp(O.ry, 0.3, X); O.y += 0.05 * X; O.rx += 0.3 * X; const hit = spike(rl, RL.rack, 0.03); O.x += 0.02 * hit; O.rx += 0.1 * hit;
        }
        p.side.position.set(S * O.x, O.y, O.z); p.side.rotation.set(O.rx, S * O.ry, -S * O.rz, 'YXZ');
        hinge(p.gun, GY, GZ, spin); p.gun.position.y += lift; p.gun.position.x = lx; p.gun.position.z -= far; p.hand.position.set(0, GY + hy, GZ - hy * 0.2); p.hand.rotation.set(GR + hr, 0, 0);
        p.cock.rotation.x = -0.35 + 0.95 * ck; p.gem.visible = gem; p.gem.rotation.y = s.t * 1.6 + i; p.tas.rotation.x = -(O.rx + spin) * 0.8 + Math.sin(s.t * 3 + i) * 0.12 + 0.5 * up;
        this.spinning = rl > 0.17 && rl < 0.71;
      });
      const lit = st.dead ? 0.3 : 0.9 + 0.1 * Math.sin(s.t * 6), od = s.od; M.gemR.color.setRGB(1 * lit, (od ? 0.1 : 0.2) * lit, 0.16 * lit); M.gemL.color.setRGB((od ? 1 : 0.16) * lit, (od ? 0.1 : 0.72) * lit, (od ? 0.3 : 1) * lit);
    },
    reload() {},
    fire(k, H) {
      const i = this.now, m = this.muzzle, D = this.dir, c = H.od ? H.col : COL[i], hot = H.od ? H.hot : HOT[i], pan = this.at(i, P[i].pan), S = i ? -1 : 1;
      // the pan flashes first: a spit of fire beside the barrel, then the barrel
      H.cone(pan, [-S * 0.5, 1, 0.1], { len: 78, w: 17, life: 0.13, c }); H.jet(pan, [-S * 0.4, 1, 0.2], { n: 9, sp: [120, 620], spread: 0.8, life: [0.14, 0.36], c: hot }); H.puff(pan, [0, 1, 0.2], { n: 3, sp: [50, 150], r: [9, 18], life: [0.5, 0.9], a: 0.4, c: '244,238,228' });
      for (let j = 0; j < 5; j++) H.cone(m, [D.x + (j - 2) * 0.22, D.y + rnd(-0.12, 0.3), D.z], { len: rnd(90, 160) * (j === 2 ? 1.25 : 1), w: rnd(20, 34), life: rnd(0.1, 0.18), c: j % 2 ? c : hot, min: 0.85 });
      H.jet(m, [D.x, D.y + 0.1, D.z], { n: 26, sp: [240, 1250], spread: 1, life: [0.14, 0.45], c: hot }); H.jet(m, [D.x, D.y + 0.5, D.z], { n: 12, sp: [60, 300], spread: 2.4, life: [0.5, 1.1], c, g: 0.25 });
      H.puff(m, [S * 0.9, 0.6, -0.2], { n: 7, sp: [90, 300], r: [9, 20], life: [0.35, 0.7], a: 0.42, c: '244,238,228' });
      H.ring(m, { r0: 8, r1: 140, life: 0.26, c, w: 6 }); H.ring(m, { r0: 5, r1: 80, life: 0.2, c: '255,255,255', w: 3, hex: true });
    },
    idle(s, H) { P.forEach((p, i) => { if (p.t > 0.1 && p.t < 1.8 && H.chance(13)) H.puff(this.twin[i], [0, 1, 0], { n: 1, sp: [24, 60], r: [5, 10], life: [0.6, 1.1], a: 0.26, c: '240,235,226' }); }); },
    rfx(p, H) {
      const jewel = i => this.at(i, [0, BV + 0.036, -0.052]);
      if (H.at(RL.eject)) [0, 1].forEach(i => { const q = jewel(i), S = i ? -1 : 1; H.toss(P[i].gem, q, [S * rnd(0.1, 0.3), rnd(1.1, 1.5), rnd(0.2, 0.5)], [rnd(6, 12), rnd(-8, 8), 5]); H.flash(q, { r: 62, life: 0.16, c: COL[i] }); H.jet(q, [S * 0.3, 1, 0], { n: 14, sp: [200, 760], spread: 1, life: [0.16, 0.4], c: HOT[i] }); H.puff(this.twin[i], [0, 1, 0], { n: 4, sp: [60, 200], r: [10, 20], life: [0.5, 0.9], a: 0.36, c: '240,235,226' }); });
      if (p > 0.18 && p < 0.53) [0, 1].forEach(i => { if (H.chance(38)) H.jet(this.twin[i], [0, 0, -1], { n: 1, sp: [20, 160], spread: 3, life: [0.25, 0.6], c: COL[i], g: 0.25 }); if (p > 0.24 && p < 0.37 && H.chance(46)) H.suck(jewel(i), { c: COL[i], r: 70 }); });
      [0, 1].forEach(i => { if (H.at(0.375 + i * 0.03)) { const q = jewel(i); H.flash(q, { r: 80, life: 0.18, c: COL[i] }); H.ring(q, { r0: 6, r1: 96, life: 0.28, c: COL[i], w: 5, hex: true }); H.jet(q, [0, 1, 0], { n: 12, sp: [160, 620], spread: 3.1, life: [0.15, 0.4], c: HOT[i] }); } });
      [0, 1].forEach(i => { if (H.at(RL.seat - (i ? 0 : 0.03))) { const q = this.at(i, [0, 0, -0.05]); H.ring(q, { r0: 10, r1: 120, life: 0.3, c: COL[i], w: 6 }); H.jet(q, [0, 1, 0], { n: 12, sp: [160, 600], spread: 2.4, life: [0.15, 0.35], c: HOT[i] }); } });
      if (H.at(RL.rack)) { const q = this.twin[0].clone().add(this.twin[1]).multiplyScalar(0.5); q.z += 0.12; H.flash(q, { r: 150, life: 0.2, c: '255,240,190' }); H.ring(q, { r0: 10, r1: 190, life: 0.34, c: COL[0], w: 7, hex: true }); H.ring(q, { r0: 6, r1: 130, life: 0.28, c: COL[1], w: 5, hex: true }); for (const c of HOT) H.jet(q, [0, 1, 0], { n: 18, sp: [260, 1050], spread: 3.1, life: [0.18, 0.5], c }); }
    },
    // emblem for the cards: crossed, without hands
    show(on) {
      for (const p of P) { p.hand.visible = !on; p.gem.visible = true; p.cock.rotation.x = 0.5; p.tas.rotation.x = 0; hinge(p.gun, GY, GZ, 0); p.gun.position.x = 0; }
      if (!on) return; M.gemR.color.setRGB(1, 0.2, 0.16); M.gemL.color.setRGB(0.16, 0.72, 1);
      P[0].side.position.set(-0.06, 0, 0); P[0].side.rotation.set(0.26, 0, 0); P[1].side.position.set(0.06, 0, -0.44); P[1].side.rotation.set(0, 0, 0); P[1].side.quaternion.setFromEuler(new THREE.Euler(0, PI, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.26, 0, 0)));
    },
    status: () => 'DUET',
  };
}

// ------------------------------------------------------------------ factory
// How every gun is held while it is ready: low and to the side, the barrel straight ahead, so that the muzzle stays well
// away from the crosshair, the target can be seen and a shot has a way to fly. For a reload the gun comes up to hip/hipRot.
// upright phone: position, angles; lying phone: position, angles
const HV = new THREE.Vector3();
const REST = {
  rifle: [[0.222, -0.26, -0.6], [0.107, 0.109, 0.1], [0.42, -0.24, -0.6], [-0.02, -0.021, 0.1]],
  sniper: [[0.222, -0.255, -0.56], [0.025, 0.037, 0.08], [0.42, -0.22, -0.55], [-0.082, -0.111, 0.08]],
  rail: [[0.222, -0.255, -0.6], [0.057, 0.065, 0.08], [0.42, -0.23, -0.6], [-0.058, -0.08, 0.08]],
  shotgun: [[0.222, -0.285, -0.62], [0.056, 0.049, 0.09], [0.42, -0.26, -0.62], [-0.086, -0.108, 0.09]],
  arc: [[0.222, -0.255, -0.6], [0.084, 0.093, 0.1], [0.42, -0.235, -0.6], [-0.036, -0.042, 0.1]],
  swarm: [[0.222, -0.285, -0.62], [0.022, 0.102, 0.09], [0.42, -0.26, -0.62], [-0.124, -0.054, 0.09]],
  gatling: [[0.222, -0.255, -0.62], [0.053, 0.085, 0.09], [0.42, -0.235, -0.6], [-0.064, -0.05, 0.09]],
  gravity: [[0.222, -0.255, -0.62], [0.106, 0.096, 0.1], [0.42, -0.235, -0.6], [-0.021, -0.007, 0.1]],
  disc: [[0.222, -0.245, -0.6], [0.055, 0.073, 0.12], [0.42, -0.235, -0.6], [-0.055, -0.042, 0.12]],
  revolver: [[0.1, -0.165, -0.5], [0.014, 0.022, 0.05], [0.27, -0.2, -0.5], [-0.015, -0.108, 0.05]],
  musket: [[0, -0.16, -0.45], [-0.02, 0, 0], [0, -0.17, -0.47], [-0.05, 0, 0]],
};
export function createGun() {
  let renderer;
  try {
    const cv = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  } catch (e) { return fallback(); }
  if (!renderer.getContext()) return fallback();

  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;                  // the cel shader cuts it into hard steps anyway
  renderer.shadowMap.autoUpdate = false;

  const ink = createInk(renderer);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);

  // one hard key light from above/behind the shooter: the cel shader turns it into three flat tones
  const key = new THREE.DirectionalLight(0xffffff, 1);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.003;
  Object.assign(key.shadow.camera, { left: -0.75, right: 0.75, top: 0.75, bottom: -0.75, near: 0.1, far: 2.6 });
  scene.add(key); scene.add(key.target);
  const KEY_DIR = new THREE.Vector3(-0.62, 1.0, 0.34).normalize(), KEY_D = 1.2;
  const flashL = new THREE.PointLight(0x9dffb0, 0, 1.2, 1.2); scene.add(flashL);
  const fxL = new THREE.PointLight(0x9fe8ff, 0, 0.5, 1.2); scene.add(fxL);       // reload sparks / slam light

  // ---- materials: flat comic colours. gloss = one crisp highlight, metal = hard reflection bands
  const lac = (color, o = {}) => toon(color, { ao: true, gloss: 0.8, ...o });
  const poly = (color, o = {}) => toon(color, { ao: true, ...o });
  const steel = (color, o = {}) => toon(color, { ao: true, gloss: 0.5, metal: 1, ...o });
  const M = {
    dark: poly(0x333647),
    mid: steel(0x6c7489, { metal: 0.7 }),
    black: poly(0x20222f),
    metal: steel(0xb4bfd2),
    armor: lac(0x6d2fe0),
    armorDS: lac(0x6d2fe0, { side: THREE.DoubleSide }),
    armor2: lac(0x9a66ff),
    white: lac(0xfdf6e3),
    orange: lac(0xff7a0a),
    glove: poly(0x2c3044),
    glow: flat(0x8cff3a),
    glowHot: flat(0xc8ffd0),
    cell: flat(0x8cff3a),
    cellFull: flat(0x8cff3a),
    port: flat(0x331a00),
    holo: flat(0x7fe6ff, { transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    reticle: null, screen: null,
    red: lac(0xe0203c),
    blued: steel(0x4d63a0),
    crimson: lac(0xc01433), navy: lac(0x2347b8), silver: steel(0xdfe8f6, { metal: 0.8 }), goldF: toon(0xffcf3c, { ao: true, gloss: 0.3, fine: true }), silverF: toon(0xe6f0ff, { ao: true, gloss: 0.3, fine: true }), gemR: flat(0xff4a3a), gemL: flat(0x46c8ff),       // the musket pair
    brass: steel(0xffc23d, { metal: 0.8 }),
    brassLit: toon(0xffcf52, { gloss: 0.8, metal: 0.8 }),
    walnut: lac(0xb4581f, { gloss: 0.5 }),
    snow: lac(0xfdf6e3), trim: lac(0xfdf6e3), red2: lac(0xe0203c), ammo: lac(0xe0203c),       // white bodies, white and red second colours, red shells and missile tips (never painted)
    olive: lac(0x8a9c3a, { gloss: 0.3 }),
    sand: lac(0xe8cd8c, { gloss: 0.3 }),
    blue: lac(0x2b62e6),
    copper: steel(0xf08a48, { metal: 0.8 }),
    glass: flat(0xbfe4ff, { transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide }),
    railGlow: flat(0x3ad0ff),
    railCap: [0, 1, 2].map(() => flat(0x0a2030)),
    hexHot: flat(0xffc060),
    arcCore: flat(0xaab4ff),
    arcCoil: flat(0x6070ff),
    teal: lac(0x10b8b2),
    gravCore: flat(0x0b0615),
    gravRing: flat(0xb866ff),
    shard: flat(0xd4f1ff), orbRing: flat(0xb45cff), orbHot: flat(0xf3e2ff), tubeLit: flat(0xb9d6ff),
    lens: toon(0x1d6fb8, { ao: true, gloss: 1, metal: 0.8 }),
  };
  const recTex = decalTex(128, 128, (c, w, h) => {
    c.strokeStyle = '#ff2a40'; c.fillStyle = '#ff2a40'; c.lineWidth = 6;
    c.beginPath(); c.arc(w / 2, h / 2, 40, 0, PI * 2); c.stroke();
    c.beginPath(); c.arc(w / 2, h / 2, 6, 0, PI * 2); c.fill();
    for (let i = 0; i < 4; i++) { c.save(); c.translate(w / 2, h / 2); c.rotate(i * PI / 2); c.fillRect(-3, -60, 6, 14); c.restore(); }
  });
  M.reticle = flat(0xffffff, { map: recTex, transparent: true, depthWrite: false });
  const scrCanvas = document.createElement('canvas'); scrCanvas.width = 256; scrCanvas.height = 112;
  const scrTex = new THREE.CanvasTexture(scrCanvas); scrTex.colorSpace = THREE.SRGBColorSpace;
  M.screen = flat(0xffffff, { map: scrTex });

  const T = {
    rifleA: decalTex(512, 128, (c, w, h) => {
      c.fillStyle = '#ff7a00'; c.font = `700 54px ${COND}`; c.fillText('HX-02', 6, 56);
      c.fillStyle = 'rgba(255,255,255,.85)'; c.font = `500 22px ${COND}`; c.fillText('EM-PULSE CARBINE  //  HEX-LINE', 170, 34);
      c.font = `900 24px ${SERIF}`; c.fillText('電磁加速式 制式小銃', 170, 64);
      c.fillStyle = '#ff7a00'; c.fillRect(6, 78, 500, 4);
      c.fillStyle = 'rgba(255,255,255,.6)'; c.font = `500 18px ${COND}`; c.fillText('LOT 2026-0412   ⚠ DO NOT DISCHARGE NEAR PERSONNEL', 6, 108);
    }),
    rifleB: decalTex(256, 64, (c) => { c.fillStyle = '#ffb21a'; c.font = `700 30px ${COND}`; c.fillText('SAFE  ◆  AUTO', 8, 42); }),
    sniperA: decalTex(512, 80, (c, w) => {
      c.fillStyle = '#16161a'; c.font = `700 40px ${COND}`; c.fillText('LX-09  LANCE', 6, 42);
      c.font = `900 22px ${SERIF}`; c.fillText('陽電子狙撃砲', 290, 40);
      c.fillStyle = '#ff7a00'; c.fillRect(6, 52, w - 12, 6);
      c.fillStyle = '#16161a'; c.font = `500 16px ${COND}`; c.fillText('POSITRON ACCELERATOR — CHARGE BEFORE FIRE', 6, 76);
    }),
    sniperB: decalTex(512, 64, (c) => { c.fillStyle = '#16161a'; c.font = `700 34px ${COND}`; c.fillText('HIGH ENERGY  —  危険  —  KEEP CLEAR', 8, 44); }),
    hazard: decalTex(256, 32, (c, w, h) => hazard(c, 0, 0, w, h)),
    railA: decalTex(512, 128, (c, w) => {
      c.fillStyle = '#ff3b3b'; c.font = `700 54px ${COND}`; c.fillText('VR-11', 6, 56);
      c.fillStyle = 'rgba(255,255,255,.88)'; c.font = `500 22px ${COND}`; c.fillText('LINEAR RAIL ACCELERATOR  //  SPIKE', 170, 34);
      c.font = `900 24px ${SERIF}`; c.fillText('電磁投射砲 — 充電後射擊', 170, 64);
      c.fillStyle = '#3ad0ff'; c.fillRect(6, 78, w - 12, 4);
      c.fillStyle = 'rgba(255,255,255,.6)'; c.font = `500 18px ${COND}`; c.fillText('⚠ HIGH VOLTAGE — HOLD TRIGGER TO CHARGE', 6, 108);
    }),
    sgA: decalTex(512, 128, (c, w) => {
      c.fillStyle = '#16161a'; c.font = `700 54px ${COND}`; c.fillText('SG-04', 6, 56);
      c.font = `500 22px ${COND}`; c.fillText('SIX-BARREL SCATTER CANNON  //  HIVE', 170, 34);
      c.font = `900 24px ${SERIF}`; c.fillText('六連裝 散彈砲 — 近接制壓', 170, 64);
      c.fillStyle = '#16161a'; c.fillRect(6, 78, w - 12, 4);
      c.font = `500 18px ${COND}`; c.fillText('⚠ BREAK OPEN TO LOAD  ·  PUMP ACTION', 6, 108);
    }),
    arcA: decalTex(512, 128, (c, w) => {
      c.fillStyle = '#9fb0ff'; c.font = `700 54px ${COND}`; c.fillText('AC-7', 6, 56);
      c.fillStyle = 'rgba(255,255,255,.88)'; c.font = `500 22px ${COND}`; c.fillText('ARC PROJECTOR  //  STORMCOIL', 150, 34);
      c.font = `900 24px ${SERIF}`; c.fillText('放電投射器 — 自動追尾', 150, 64);
      c.fillStyle = '#9fb0ff'; c.fillRect(6, 78, w - 12, 4);
      c.fillStyle = 'rgba(255,255,255,.6)'; c.font = `500 18px ${COND}`; c.fillText('⚡ 120 kV  ·  CHAIN DISCHARGE  ·  KEEP HANDS ON GRIP', 6, 108);
    }),
    gtA: decalTex(512, 128, (c, w) => {
      c.fillStyle = '#fff'; c.font = `700 54px ${COND}`; c.fillText('TY-20', 6, 56); c.font = `500 22px ${COND}`; c.fillText('ROTARY CANNON  //  TYPHOON', 170, 34);
      c.font = `900 24px ${SERIF}`; c.fillText('六銃身 回轉機關砲', 170, 64); c.fillStyle = '#ffd91a'; c.fillRect(6, 78, w - 12, 4); c.fillStyle = '#fff'; c.font = `500 18px ${COND}`; c.fillText('⚠ HOT BARRELS  ·  900 RPM  ·  HOLD TO SPIN UP', 6, 108);
    }),
    gvA: decalTex(512, 128, (c, w) => {
      c.fillStyle = '#fff'; c.font = `700 54px ${COND}`; c.fillText('GV-3', 6, 56); c.font = `500 22px ${COND}`; c.fillText('SINGULARITY LAUNCHER  //  COLLAPSE', 150, 34);
      c.font = `900 24px ${SERIF}`; c.fillText('重力崩壞砲 — 吸入注意', 150, 64); c.fillStyle = '#e3c4ff'; c.fillRect(6, 78, w - 12, 4); c.fillStyle = '#fff'; c.font = `500 18px ${COND}`; c.fillText('⚠ LOOSE OBJECTS WILL BE PULLED IN', 6, 108);
    }),
    rbA: decalTex(512, 128, (c, w) => {
      c.fillStyle = '#0d5f5c'; c.font = `700 54px ${COND}`; c.fillText('RB-5', 6, 56); c.font = `500 22px ${COND}`; c.fillText('BLADE LAUNCHER  //  RIPSAW', 150, 34);
      c.font = `900 24px ${SERIF}`; c.fillText('圓鋸投射器 — 往復切斷', 150, 64); c.fillStyle = '#ff7a00'; c.fillRect(6, 78, w - 12, 4); c.fillStyle = '#0d5f5c'; c.font = `500 18px ${COND}`; c.fillText('⚠ BLADES RETURN TO SENDER', 6, 108);
    }),
    rvA: decalTex(512, 64, (c) => { c.fillStyle = '#e9b95a'; c.font = `700 40px ${COND}`; c.fillText('RV-6  SUNDOWN', 6, 46); c.font = `900 30px ${SERIF}`; c.fillText('一擊必殺 — 決鬪用', 262, 44); }),
    swA: decalTex(512, 128, (c, w) => {
      c.fillStyle = '#1b1c14'; c.font = `700 54px ${COND}`; c.fillText('MX-6', 6, 56);
      c.font = `500 22px ${COND}`; c.fillText('MICRO MISSILE POD  //  SWARM', 150, 34);
      c.font = `900 24px ${SERIF}`; c.fillText('誘導彈發射器 — 六連裝', 150, 64);
      c.fillStyle = '#c2410c'; c.fillRect(6, 78, w - 12, 4);
      c.fillStyle = '#1b1c14'; c.font = `500 18px ${COND}`; c.fillText('⚠ BACKBLAST AREA — KEEP CLEAR BEHIND', 6, 108);
    }),
  };

  const hands = buildHands(M);
  bake(hands.R); bake(hands.L);
  const weapons = { rifle: buildRifle(M, T), sniper: buildSniper(M, T), rail: buildRail(M, T), shotgun: buildShotgun(M, T), arc: buildArc(M, T), swarm: buildSwarm(M, T), gatling: buildGatling(M, T), gravity: buildGravity(M, T), disc: buildDisc(M, T), revolver: buildRevolver(M, T), musket: buildMusket(M, T, hands) };
  Object.assign(weapons.rifle, { glow: [0.55, 1, 0.3], kick: [0.035, 0.07], flashI: 2.2, muzS: 1, title: 'HX-02 · EM-PULSE' });
  Object.assign(weapons.sniper, { glow: [0.55, 1, 0.3], kick: [0.06, 0.16], flashI: 4, muzS: 1.3, title: 'LX-09 · POSITRON' });
  for (const w of Object.values(weapons)) {
    bake(w.group); bake(w.mag); for (const o of w.parts || []) bake(o);
    // spare magazine the left hand brings in during a reload
    w.spare = w.mag.clone(); w.spare.visible = false;
    w.spare.traverse(o => { if (o.isMesh && o.material === M.cell) o.material = M.cellFull; });
    if (w.held) { bake(w.held); w.held.visible = false; w.held.traverse(o => { if (o.isMesh && o.material.isToon && !o.material.transparent) o.castShadow = o.receiveShadow = true; }); }
    // where the left hand holds a magazine when it is seated (just under its base plate)
    const bottom = new THREE.Vector3(0, -w.magDepth - 0.006, 0).applyEuler(w.mag.rotation).add(w.mag.position);
    w.seat = bottom.add(new THREE.Vector3(0, -0.012, 0.032));
    w.spare.position.copy(w.mag.position).sub(w.seat);
    w.spare.rotation.copy(w.mag.rotation);
    w.group.traverse(o => { if (o.isMesh && o.material.isToon && !o.material.transparent) o.castShadow = o.receiveShadow = true; });
  }
  hands.L.add(weapons.rifle.spare);
  const rig = new THREE.Group(); scene.add(rig);         // hip/ADS pose + recoil
  let cur = null, kind = '';

  function setKind(k) {
    if (k === kind) return;
    kind = Object.prototype.hasOwnProperty.call(weapons, k) ? k : 'rifle';
    if (cur) rig.remove(cur.group);
    cur = weapons[kind];
    rig.add(cur.group);
    // hands follow this weapon's grip points
    cur.group.add(hands.R); cur.group.add(hands.L);
    hands.R.position.copy(cur.grip.pos); hands.R.rotation.set(cur.grip.rot, 0, 0);
    hands.L.position.copy(cur.fore.pos); hands.L.rotation.set(0, 0, 0);
    hands.R.visible = hands.L.visible = !cur.twin; if (cur.show) cur.show(false);
    for (const w of Object.values(weapons)) { hands.L.remove(w.spare); if (w.held) { hands.L.remove(w.held); w.held.visible = false; } }
    hands.L.add(cur.spare); cur.spare.visible = false; if (cur.held) hands.L.add(cur.held);
    hands.R.quaternion.identity(); hands.R.rotation.set(cur.grip.rot, 0, 0); cur.group.position.set(0, 0, 0); cur.group.rotation.set(0, 0, 0);
    Object.assign(RL, RL0, cur.rlT);
    lastP = -1; shotN = null; kick.fill(0); kickV.fill(0); fx.length = 0;
  }

  // ---- brightness and tint of the room, from the live camera
  const smp = document.createElement('canvas'); smp.width = 12; smp.height = 8;
  const sctx = smp.getContext('2d', { willReadFrequently: true });
  let envAt = -1e9; const room = [1, 1, 1], roomT = [1, 1, 1];
  function sampleEnv(src) {
    const vw = src.videoWidth || src.naturalWidth || src.width;
    if (!vw || (src.readyState !== undefined && src.readyState < 2)) return;
    let d;
    try { sctx.drawImage(src, 0, 0, 12, 8); d = sctx.getImageData(0, 0, 12, 8).data; } catch (e) { return; }
    const c = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) c[j] += d[i + j] / 255 / 96;
    const m = Math.max(0.06, ...c), lum = (c[0] + c[1] + c[2]) / 3, k = lerp(0.78, 1.06, clamp(lum * 2, 0, 1));
    for (let j = 0; j < 3; j++) roomT[j] = lerp(1, c[j] / m, 0.18) * k;
  }

  // ---- reload: ejected magazines (3D debris) + screen-space sparks / shockwaves
  const debris = [];
  const fx = [];
  let lastP = -1, surge = 0, emptyGlow = 0, lastNow = performance.now(), labelT = 0;
  const wellW = new THREE.Vector3(), wellS = { x: 0, y: 0 }, muzW = new THREE.Vector3();
  const vA = new THREE.Vector3(), qA = new THREE.Quaternion(), sA = new THREE.Vector3();
  // gun-space effect helpers handed to each weapon's fire() / rfx() / idle()
  let shotN = null, scrW = 1, scrH = 1, fu = 1, lpH = 0, pH = 0, dtH = 0, trailT = 0;
  const kick = [0, 0, 0, 0], kickV = [0, 0, 0, 0];          // recoil spring: z, pitch, yaw, roll
  const vB = new THREE.Vector3(), vC = new THREE.Vector3(), trailP = { x: 0, y: 0 };
  const xyz = (v, o) => (Array.isArray(v) ? o.set(v[0], v[1], v[2]) : o.copy(v));
  const qn = n => Math.max(1, Math.round(n * [0.4, 0.7, 1][quality]));
  const put = f => { if (fx.length > 230) fx.splice(0, 12); f.t = 0; fx.push(f); };
  const scr = v => toScreen(cur.group.localToWorld(xyz(v, vB)), scrW, scrH, { x: 0, y: 0 });
  // screen position of a point plus the on-screen direction (and foreshortening) of a gun-space direction there
  function aim2(pos, dir, min) {
    const a = scr(pos);
    xyz(dir, vC).normalize().multiplyScalar(0.06);
    const b = scr(xyz(pos, vB).clone().add(vC));
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    return { x: a.x, y: a.y, dx: dx / l, dy: dy / l, f: clamp(l / (34 * fu), min, 1.25) };
  }
  const H = {
    col: '140,255,170', hot: '255,255,255',
    at: t => lpH < t && pH >= t,
    chance: perSec => Math.random() < perSec * dtH * [0.4, 0.7, 1][quality],
    pt: (o, q) => xyz(q, new THREE.Vector3()).applyMatrix4(o.matrix),
    mid: o => { if (!o.userData.mid) { o.geometry.computeBoundingBox(); o.userData.mid = o.geometry.boundingBox.getCenter(new THREE.Vector3()); } return o.userData.mid; },
    jet(pos, dir, { n, sp, spread, life, c, g = 0.7, w = 1 }) {
      const d = aim2(pos, dir, 0.4), a0 = Math.atan2(d.dy, d.dx);
      for (let i = qn(n); i > 0; i--) {
        const a = a0 + rnd(-1, 1) * spread * Math.random() * 1.4, v = rnd(sp[0], sp[1]) * fu * d.f;
        put({ k: 'spark', x: d.x, y: d.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rnd(life[0], life[1]), c, w: rnd(1, 2.4) * w * Math.sqrt(fu), g });
      }
    },
    puff(pos, dir, { n, sp, r, life, a = 0.3, c }) {
      const d = aim2(pos, dir, 0.35);
      for (let i = qn(n); i > 0; i--) {
        const v = rnd(sp[0], sp[1]) * fu * d.f, j = rnd(-0.5, 0.5);
        put({ k: 'smoke', x: d.x + rnd(-5, 5) * fu, y: d.y + rnd(-5, 5) * fu, vx: (d.dx - d.dy * j) * v, vy: (d.dy + d.dx * j) * v - 20 * fu, r: rnd(r[0], r[1]) * fu, life: rnd(life[0], life[1]), a, c });
      }
    },
    cone(pos, dir, { len, w, life, c, min = 0.5 }) { const d = aim2(pos, dir, min); put({ k: 'cone', x: d.x, y: d.y, dx: d.dx, dy: d.dy, len: len * fu * d.f, w: w * fu, life, c }); },
    ring(pos, o) { const q = scr(pos); put({ k: 'ring', x: q.x, y: q.y, ...o, r0: o.r0 * fu, r1: o.r1 * fu }); },
    flash(pos, o) { const q = scr(pos); put({ k: 'flash', x: q.x, y: q.y, ...o, r: o.r * fu }); },
    bolt(a, b, { n, life, c = H.col, w = 1.5 }) { for (let i = 0; i < n; i++) put({ k: 'bolt', a: xyz(a, new THREE.Vector3()), b: xyz(b, new THREE.Vector3()), life: life * rnd(0.7, 1.2), c, w: w * Math.sqrt(fu) }); },
    // motes pulled into a point (charging)
    suck(pos, { c, r }) { const q = scr(pos), a = rnd(0, TAU), l = rnd(0.16, 0.28), d = r * fu * rnd(0.6, 1.1); put({ k: 'spark', x: q.x + Math.cos(a) * d, y: q.y + Math.sin(a) * d, vx: -Math.cos(a) * d / l * 1.2, vy: -Math.sin(a) * d / l * 1.2, life: l, c, w: 1.6, g: 0 }); },
    // light streak behind a fast-moving point
    trail(pos) { const q = scr(pos); if (trailT > 0) put({ k: 'streak', x: q.x, y: q.y, x0: trailP.x, y0: trailP.y, life: 0.22, c: H.col, w: 9 * fu }); trailP.x = q.x; trailP.y = q.y; trailT = 0.1; },
    // a copy of a part thrown away in 3D; and splinters of glass
    toss(o, pos, vel, w) {
      const m = o.clone(), cell = M.cell.clone(); m.visible = true; m.traverse(q => { if (q.isMesh && (q.material === M.cellFull || q.material === M.railGlow)) { q.material = cell; q.userData.glow = true; } });
      m.position.copy(xyz(pos, vB)); cur.group.localToWorld(m.position); m.quaternion.copy(rig.quaternion); scene.add(m); debris.push({ o: m, v: new THREE.Vector3(...vel).applyQuaternion(rig.quaternion), w: new THREE.Vector3(...w), t: 0, cell });
    },
    shard(pos, vel) {
      if (debris.length > 13) return; const m = new THREE.Mesh(shardGeo, M.shard); m.position.copy(xyz(pos, vB)); cur.group.localToWorld(m.position); m.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6)); m.scale.setScalar(rnd(0.7, 1.7)); scene.add(m);
      debris.push({ o: m, v: new THREE.Vector3(...vel).applyQuaternion(rig.quaternion), w: new THREE.Vector3(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14)), t: 0, small: true });
    },
    shell: (pos, v, size = 1) => ejectShell(xyz(pos, new THREE.Vector3()), v, size),
  };
  function toScreen(v, Wd, Hd, o) { vA.copy(v).project(cam); o.x = (vA.x * 0.5 + 0.5) * Wd; o.y = (-vA.y * 0.5 + 0.5) * Hd; return o; }

  function ejectMag(u) {
    const m = cur.mag.clone();
    m.visible = true;
    cur.mag.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    const cell = M.cell.clone(); cell.color.setRGB(1, 0.45, 0.1);
    m.traverse(o => { if (o.isMesh && o.material === M.cell) { o.material = cell; o.userData.glow = true; } });
    scene.add(m);
    // pops down/out of the well, kicked towards the shooter and spinning
    const v = new THREE.Vector3(-0.5, -1.4, 0.1).applyQuaternion(rig.quaternion).add(new THREE.Vector3(0.35, 0.95, 1.05));
    debris.push({ o: m, v, w: new THREE.Vector3(rnd(6, 10), rnd(-4, 4), rnd(4, 8)), t: 0, cell });
    // sparks + vented gas from the well
    for (let i = 0; i < 34; i++) {
      const a = rnd(0, TAU), sp = rnd(160, 640) * u;
      fx.push({ k: 'spark', x: wellS.x, y: wellS.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.8 + 120 * u, t: 0, life: rnd(0.25, 0.6), c: Math.random() < 0.3 ? '255,255,235' : '255,170,70', w: rnd(1.2, 2.6) });
    }
    for (let i = 0; i < 9; i++) fx.push({ k: 'smoke', x: wellS.x + rnd(-10, 10) * u, y: wellS.y + rnd(-6, 14) * u, vx: rnd(-70, 70) * u, vy: rnd(-120, -30) * u, r: rnd(14, 30) * u, t: 0, life: rnd(0.6, 1.1) });
    fx.push({ k: 'flash', x: wellS.x, y: wellS.y, r: 90 * u, t: 0, life: 0.16, c: '255,160,60' });
    fx.push({ k: 'ring', x: wellS.x, y: wellS.y, r0: 8 * u, r1: 70 * u, t: 0, life: 0.25, c: '255,170,60', w: 3 });
  }
  // SG-04: spent hex shell flicked out of the port while pumping
  const shardGeo = new THREE.CylinderGeometry(0.012, 0.004, 0.003, 3);
  const shellGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.032, 6), caseGeo = new THREE.CylinderGeometry(0.0078, 0.0078, 0.044, 14);
  function ejectShell(port, vel, size = 1) {
    if (debris.length > 13) return;
    const brass = !!cur.loader, cell = (brass ? M.brassLit : M.cell).clone();
    const m = new THREE.Mesh(brass ? caseGeo : shellGeo, cell); m.userData.glow = !brass;
    m.position.copy(port); cur.group.localToWorld(m.position);
    m.quaternion.copy(rig.quaternion); m.rotateX(PI / 2);
    scene.add(m);
    m.scale.setScalar(size);
    const v = (vel ? new THREE.Vector3(...vel) : new THREE.Vector3(rnd(1.1, 1.6), rnd(1.0, 1.5), rnd(0.2, 0.6))).applyQuaternion(rig.quaternion);
    debris.push({ o: m, v, w: new THREE.Vector3(rnd(8, 14), rnd(-6, 6), rnd(-6, 6)), t: 0, cell, small: true });
  }
  const R = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, hx: 0, hy: 0, hz: 0, hrx: 0, hry: 0, hrz: 0, spin: 0, sy: 0, srx: 0, e: 0, sk: 0, rk: 0 };   // reload pose scratch
  const tk = [0, 0, 0, 0, 0, 0], ZERO = [0, 0, 0];
  const hv = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], qB = new THREE.Quaternion();
  const st = { dead: false, reloading: false, dt: 0, jitter: 0, tilt: 0, handOff: new THREE.Vector3(), eject: p => ejectShell(p) };
  function seatFx(u, col) {
    const c = `${Math.round(col[0] * 255)},${Math.round(col[1] * 255)},${Math.round(col[2] * 255)}`;
    fx.push({ k: 'flash', x: wellS.x, y: wellS.y, r: 130 * u, t: 0, life: 0.2, c: '230,255,240' });
    fx.push({ k: 'ring', x: wellS.x, y: wellS.y, r0: 12 * u, r1: 190 * u, t: 0, life: 0.42, c, w: 5, hex: true });
    fx.push({ k: 'ring', x: wellS.x, y: wellS.y, r0: 6 * u, r1: 120 * u, t: 0, life: 0.3, c: '255,255,255', w: 2.5, hex: true, rot: PI / 6 });
    for (let i = 0; i < 26; i++) {
      const a = rnd(0, TAU), sp = rnd(220, 760) * u;
      fx.push({ k: 'spark', x: wellS.x, y: wellS.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: rnd(0.15, 0.4), c: Math.random() < 0.5 ? '255,255,255' : c, w: rnd(1.2, 2.4), g: 0.3 });
    }
    for (let i = 0; i < 5; i++) fx.push({ k: 'arc', x: wellS.x, y: wellS.y, a: rnd(0, TAU), len: rnd(50, 120) * u, t: 0, life: rnd(0.08, 0.16), c });
    surge = 1; labelT = 1;
  }
  function rackFx(u, Wd, Hd) {
    const mu = toScreen(muzW, Wd, Hd, { x: 0, y: 0 });
    const dx = mu.x - wellS.x, dy = mu.y - wellS.y, l = Math.hypot(dx, dy) || 1;
    for (let i = 0; i < 18; i++) {
      const a = Math.atan2(dy, dx) + rnd(-0.9, 0.9), sp = rnd(120, 420) * u;
      fx.push({ k: 'spark', x: mu.x, y: mu.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80 * u, t: 0, life: rnd(0.15, 0.4), c: H.hot, w: rnd(1, 2), g: 0.2 });
    }
    for (let i = 0; i < 6; i++) fx.push({ k: 'smoke', x: mu.x, y: mu.y, vx: dx / l * rnd(40, 120) * u, vy: rnd(-140, -60) * u, r: rnd(10, 22) * u, t: 0, life: rnd(0.5, 0.9) });
    fx.push({ k: 'flash', x: mu.x, y: mu.y, r: 70 * u, t: 0, life: 0.12, c: H.col });
  }
  function drawFx(ctx, dt, u) {
    if (!fx.length && !labelT) return;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const smoke = [], sparks = new Map(), tick = K.twos(lastNow / 1000), o = clamp(1.7 * u, 1.4, 3);
    for (const f of fx) {
      f.t += dt;
      if (f.t >= f.life) continue;                       // dead: removed below, never drawn past its end
      const k = f.t / f.life; f.s ??= Math.random() * 99;
      if (f.k === 'smoke') smoke.push([f.x + f.vx * f.t, f.y + f.vy * f.t, f.r * 0.62 * (1 + k * 1.3) * Math.min(1, (1 - k) * 1.8)]);
      else if (f.k === 'spark') {
        f.vy += 1500 * u * (f.g ?? 1) * dt; f.vx *= Math.exp(-2 * dt); f.vy *= Math.exp(-2 * dt);
        f.x += f.vx * dt; f.y += f.vy * dt; f.kk = k;
        if (!sparks.has(f.c)) sparks.set(f.c, []); sparks.get(f.c).push(f);
      }
    }
    K.puffs(ctx, smoke, '#fff', '#c6c2da', o);
    for (const f of fx) {
      if (f.t >= f.life || f.k === 'smoke' || f.k === 'spark') continue;
      const k = f.t / f.life;
      if (f.k === 'flash') K.burst(ctx, f.x, f.y, f.r * 0.62 * (0.7 + 0.5 * easeOut(k)) * (1 - k * k), f.c, { seed: f.s + tick, n: 10, lw: o });
      else if (f.k === 'ring') {
        const r = lerp(f.r0, f.r1, easeOut(k));
        ctx.beginPath();
        if (f.hex) { for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + (f.rot || 0); ctx[i ? 'lineTo' : 'moveTo'](f.x + Math.cos(a) * r, f.y + Math.sin(a) * r * 0.8); } ctx.closePath(); }
        else ctx.arc(f.x, f.y, r, 0, TAU);
        if (k < 0.92) K.inkStroke(ctx, K.tone(f.c), f.w * 1.5 * (1 - k), o);
      } else if (f.k === 'cone') {
        // tongue of flame / plasma: three flat colours, shrinking back as it dies
        const L = f.len * (0.55 + 0.45 * easeOut(Math.min(1, k * 3))) * (1 - k * k * 0.6), W = f.w * 1.15 * (1 - k * 0.85), nx = -f.dy, ny = f.dx, j = 1 + 0.18 * (K.hash(tick + f.s) - 0.5);
        const tongue = q => {
          const l = L * q * j, w = W * q, ex = f.x + f.dx * l, ey = f.y + f.dy * l; ctx.beginPath(); ctx.moveTo(f.x - f.dx * w * 0.3, f.y - f.dy * w * 0.3);
          ctx.quadraticCurveTo(f.x + f.dx * l * 0.3 + nx * w, f.y + f.dy * l * 0.3 + ny * w, ex, ey); ctx.quadraticCurveTo(f.x + f.dx * l * 0.3 - nx * w, f.y + f.dy * l * 0.3 - ny * w, f.x - f.dx * w * 0.3, f.y - f.dy * w * 0.3); ctx.closePath();
        };
        tongue(1); K.inkFill(ctx, K.tone(f.c), o); tongue(0.72); ctx.fillStyle = K.tone(f.c, 0.55); ctx.fill(); tongue(0.45); ctx.fillStyle = '#fff'; ctx.fill();
      } else if (f.k === 'streak') K.taper(ctx, f.x0, f.y0, f.x, f.y, f.w * (1 - k), f.w * 0.5 * (1 - k), K.tone(f.c, 0.4), o * 0.7);
      else if (f.k === 'bolt') {
        // lightning pinned to two points of the gun, re-drawn on twos
        const A = scr(f.a), B = scr(f.b), dx = B.x - A.x, dy = B.y - A.y, j = Math.min(0.16, 9 * u / (Math.hypot(dx, dy) || 1) + 0.05), pts = [[A.x, A.y]];
        for (let i = 1; i < 7; i++) { const q = i / 7, d = (K.hash(tick * 9 + f.s + i) - 0.5) * 2 * j; pts.push([A.x + dx * q - dy * d, A.y + dy * q + dx * d]); }
        pts.push([B.x, B.y]); K.bolt(ctx, pts, f.c, f.w * 1.1 * (1 - k * 0.6));
      } else if (f.k === 'arc') {
        const pts = [[f.x, f.y]];
        for (let i = 1; i <= 5; i++) { const d = f.len * i / 5, j = rnd(-10, 10) * u; pts.push([f.x + Math.cos(f.a) * d - Math.sin(f.a) * j, f.y + Math.sin(f.a) * d + Math.cos(f.a) * j]); }
        K.bolt(ctx, pts, f.c, 1.3 * (1 - k));
      }
    }
    if (sparks.size) {
      const one = f => { const q = (1 - f.kk) * f.w; K.taperPath(ctx, f.x - f.vx * 0.03, f.y - f.vy * 0.03, f.x, f.y, 0.3, q * 2.1); };
      ctx.beginPath(); for (const l of sparks.values()) l.forEach(one); ctx.strokeStyle = K.INK; ctx.lineWidth = o * 1.5; ctx.stroke();
      for (const [c, l] of sparks) { ctx.beginPath(); l.forEach(one); ctx.fillStyle = K.tone(c); ctx.fill(); }
    }
    for (let i = fx.length - 1; i >= 0; i--) if (fx[i].t >= fx[i].life) fx.splice(i, 1);
    ctx.restore();
  }
  // "CLACK!" lettering plus a small caption next to the magazine well after a seat
  function drawLabel(ctx, dt, u, ammo, mag, col) {
    if (labelT <= 0) return;
    labelT = Math.max(0, labelT - dt * 1.25);
    const k = 1 - labelT, p = K.popK(k), x = Math.max(74 * u, wellS.x - 112 * u), y = wellS.y - 58 * u, c = `rgb(${col.map(v => Math.round(v * 255)).join(',')})`;
    ctx.save();
    K.letter(ctx, cur.word || '철컥!', x, y, 46 * u * p, { rot: -0.14, col: c, hot: '#fff' });
    if (k > 0.1 && k < 0.88) K.tag(ctx, `${cur.lockTxt}  ${ammo}/${mag}`, x, y + 34 * u, { size: Math.round(13 * u), col: c, align: 'center', font: K.F_EN });
    ctx.restore();
  }

  setKind('rifle');
  if (window.__gunExpose) window.__gun3 = { scene, M, hands, weapons, renderer };

  const out = { muzzle: { x: 0, y: 0, s: 1 }, kind: () => kind, scope: () => cur.ads === 'scope' };
  let lastScr = 0, size = [0, 0, 0], quality = 2, tickN = 0, crop = null, cropOf = null, age = 0;
  const v3 = new THREE.Vector3(), ZERO3 = new THREE.Vector3();

  function paintScreen(s) {
    const c = scrCanvas.getContext('2d'), w = 256, h = 112;
    c.fillStyle = '#050807'; c.fillRect(0, 0, w, h);
    const mag = s.mag || 30, ammo = s.ammo ?? mag, rl = s.rl ?? -1;
    const low = ammo <= Math.ceil(mag * 0.25);
    const red = s.od || ammo === 0 || (rl >= 0 && rl < RL.seat);
    c.font = `700 26px ${COND}`; c.fillStyle = red ? '#ff3050' : low ? '#ffb21a' : '#8cff3a';
    const lbl = s.od ? 'LIMIT' : rl >= 0 ? (rl < RL.seat ? 'RELOAD' : 'LOCKED') : ammo === 0 ? 'EMPTY' : kind === 'sniper' ? ((s.ready ?? 1) < 1 ? 'CHARGE' : 'READY') : cur.status ? cur.status(s) : low ? 'LOW' : 'PULSE';
    if (!(rl >= 0 && rl < RL.seat && Math.sin(s.t * 20) < 0)) c.fillText(lbl, 10, 30);
    c.textAlign = 'right'; c.fillText(s.od ? '∞' : String(ammo).padStart(2, '0') + '/' + mag, w - 10, 30); c.textAlign = 'left';
    const n = Math.min(mag, 15);
    for (let i = 0; i < n; i++) {
      const on = s.od || i / n < ammo / mag;
      c.fillStyle = on ? (s.od ? '#ff3050' : low ? '#ffb21a' : '#8cff3a') : '#14201a';
      c.fillRect(10 + i * (236 / n), 48, 236 / n - 4, 34);
    }
    if (rl >= 0) { c.fillStyle = '#fff'; c.fillRect(10, 88, 236 * Math.min(1, rl / RL.ready), 4); }
    c.fillStyle = 'rgba(140,255,58,.6)'; c.font = `500 16px ${COND}`; c.fillText(cur.title, 10, 108);
    scrTex.needsUpdate = true;
  }

  // the part of the screen the weapon and hands cover: only that is drawn, inked and copied
  const pC = new THREE.Vector3(), mC = new THREE.Matrix4();
  function bounds(Wd, Hd, u, dpr) {
    if (!cur.hull || cur.twin) {                            // the pair moves apart and together: measured every time
      cur.hull = []; mC.copy(cur.group.matrixWorld).invert();
      cur.group.traverse(o => {
        if (!o.isMesh) return; for (let p = o; p && p !== cur.group; p = p.parent) if (!p.visible) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox;
        for (let i = 0; i < 8; i++) { const c = new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(o.matrixWorld).applyMatrix4(mC); cur.hull.push(c.x, c.y, c.z); }
      });
    }
    const fy = 1 / Math.tan(cam.fov * PI / 360), fx = fy / cam.aspect, m = mC.copy(cur.group.matrixWorld), A = cur.hull; let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
    for (let i = 0; i < A.length; i += 3) {
      pC.set(A[i], A[i + 1], A[i + 2]).applyMatrix4(m); const z = Math.max(0.03, -pC.z), x = pC.x * fx / z, y = pC.y * fy / z;      // beside or behind the eye: runs off the edge it leans to
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const pw = renderer.domElement.width, ph = renderer.domElement.height, pad = 16 * u * dpr;
    x0 = Math.max(0, Math.floor((x0 + 1) / 2 * pw - pad)); x1 = Math.min(pw, Math.ceil((x1 + 1) / 2 * pw + pad)); y0 = Math.max(0, Math.floor((y0 + 1) / 2 * ph - pad)); y1 = Math.min(ph, Math.ceil((y1 + 1) / 2 * ph + pad));
    return [x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0)];
  }

  function draw(ctx, Wd, Hd, s) {
    const nowMs = performance.now();
    const dt = s.dt ?? Math.min(0.05, (nowMs - lastNow) / 1000); lastNow = nowMs;
    // picture quality is decided for the whole game in quality.js
    const q = s.q || { gun: 2, msaa: 4, sh: 1, half: false, fx: 2 }; quality = q.fx; tickN++; if (cropOf !== cur) { cropOf = cur; crop = null; }
    const dpr = Math.min(window.devicePixelRatio || 1, q.gun);
    if (size[0] !== Wd || size[1] !== Hd || size[2] !== dpr) {
      size = [Wd, Hd, dpr];
      renderer.setPixelRatio(dpr); renderer.setSize(Wd, Hd, false);
      cam.aspect = Wd / Hd;
      cam.fov = Wd < Hd ? 58 : 46;
      cam.updateProjectionMatrix();
      renderer.shadowMap.needsUpdate = true; crop = null;
    }
    const u = Math.min(Wd, Hd) / 400;
    // ---- lighting follows the camera image
    if (s.env && nowMs - envAt > 700) { envAt = nowMs; sampleEnv(s.env); }
    const kL = 1 - Math.exp(-dt * 2.5);
    for (let i = 0; i < 3; i++) room[i] = lerp(room[i], roomT[i], kL);
    ink.tint.set(...room);
    const land = Wd > Hd * 1.1;
    const rl = s.rl ?? -1, reloading = rl >= 0;
    const a = s.aim;
    // ---- pose
    const up = reloading ? smooth(0, 0.1, rl) * (1 - smooth(0.9, 1, rl)) : 0, rest = REST[kind], hp = land ? cur.hipLand : cur.hip, r0 = rest[land ? 2 : 0], r1 = rest[land ? 3 : 1];
    const hip = HV.set(lerp(r0[0], hp.x, up), lerp(r0[1], hp.y, up), lerp(r0[2], hp.z, up));
    let px, py, pz, rx = 0, ry = 0, rz = 0;
    if (cur.ads === 'sight') {
      // centre the holo sight on the crosshair
      px = lerp(hip.x, -cur.sight.x, a); py = lerp(hip.y, -cur.sight.y, a); pz = lerp(hip.z, -cur.sight.z - cur.adsDepth, a);
    } else {
      // sniper: lower out of the way, the scope overlay takes over
      const d = Math.min(1, a * 1.4);
      px = lerp(hip.x, 0.12, d); py = lerp(hip.y, -0.62, d); pz = lerp(hip.z, -0.5, d);
    }
    const bob = 1 - a;
    px += s.swayX * 0.012 + Math.sin(s.t * 1.3) * 0.002 * bob;
    py += s.swayY * 0.008 + Math.sin(s.t * 2.1) * 0.0025 * bob;
    pz += s.recoil * cur.kick[0];
    const hr = i => lerp(r1[i], cur.hipRot[i], up);
    rx = lerp(hr(0), 0, a) + s.recoil * cur.kick[1] + s.swayY * 0.02;
    ry = lerp(hr(1), 0, a) + s.swayX * 0.03;
    rz = lerp(hr(2), 0, a);
    // ---- weapon-specific moving parts (pump, drum, charge glow, missile tubes)
    const mag0 = s.mag || 30, ammo0 = s.ammo ?? mag0;
    st.dead = reloading ? rl >= RL.eject && rl < RL.seat : ammo0 === 0 && !s.od;
    st.reloading = reloading; st.dt = dt; st.jitter = 0; st.tilt = 0; st.land = land; st.up = up; st.handOff.set(0, 0, 0);
    if (cur.anim) cur.anim(s, st);
    if (st.jitter) { px += rnd(-1, 1) * st.jitter; py += rnd(-1, 1) * st.jitter; }
    rx += st.tilt;
    // ---- recoil spring on top of the plain kick: overshoots and rattles back into place
    for (let left = dt; left > 0; left -= 0.012) {
      const h = Math.min(0.012, left);
      for (let i = 0; i < 4; i++) { kickV[i] += (-520 * kick[i] - 21 * kickV[i]) * h; kick[i] += kickV[i] * h; }
    }
    pz += kick[0]; rx += kick[1]; ry += kick[2]; rz += kick[3];
    // ---- reload: shared skeleton (cant the gun, left hand fetches and slams a magazine), each weapon adds its own moves
    const L = hands.L;
    R.spin = 0; R.sy = 0; R.srx = 0; R.hrx = R.hry = 0;
    if (reloading) {
      const p = rl, RP = cur.rlPose;
      if (cur.rl) {
        // this weapon has a choreography of its own
        const e = spike(p, RL.eject, 0.035), sk = spike(p, RL.seat, 0.045), rk = spike(p, RL.rack, 0.05), F = cur.fore.pos; R.e = e; R.sk = sk; R.rk = rk;
        track(cur.rl.gun, p, ZERO, tk); R.x = tk[0]; R.y = tk[1] + 0.012 * e + 0.015 * sk; R.z = tk[2] + 0.05 * rk; R.rx = tk[3] + 0.05 * e - 0.04 * sk + 0.1 * rk; R.ry = tk[4]; R.rz = tk[5] + 0.06 * sk;
        track(cur.rl.hand, p, [F.x, F.y, F.z], tk); R.hx = tk[0]; R.hy = tk[1]; R.hz = tk[2]; R.hrx = tk[3]; R.hry = tk[4]; R.hrz = tk[5];
      } else {
      const c = smooth(0, 0.12, p) * (1 - smooth(RL.rack + 0.02, Math.max(0.94, RL.ready + 0.04), p));
      const e = spike(p, RL.eject, 0.035), sk = spike(p, RL.seat, 0.045), rk = spike(p, RL.rack, 0.05);
      const fumble = p > RL.eject && p < RL.seat ? Math.sin(p * 90) * 0.003 : 0;
      R.e = e; R.sk = sk; R.rk = rk;
      R.x = RP.x * c + fumble; R.y = RP.y * c + 0.012 * e + 0.03 * sk; R.z = RP.z * c + 0.05 * rk;
      R.rx = RP.rx * c + 0.05 * e - 0.07 * sk + 0.16 * rk; R.ry = RP.ry * c; R.rz = RP.rz * c + 0.14 * sk;
      // left hand path (gun space)
      const F = cur.fore.pos, S = cur.seat, [g0, g1] = cur.grab;
      const O = hv[0].set(F.x - 0.12, F.y - 0.36, F.z + 0.26), S2 = hv[1].set(S.x, S.y - 0.07, S.z + 0.025), V = hv[2].set(F.x - 0.13, F.y - 0.12, F.z + 0.2);
      const t0 = RL.eject * 0.6, t1 = RL.fetch + 0.04, t2 = RL.seat - 0.05, t3 = RL.seat + 0.05;
      const go = (A, B, t) => { R.hx = lerp(A.x, B.x, t); R.hy = lerp(A.y, B.y, t); R.hz = lerp(A.z, B.z, t); };
      R.hrz = 0;
      if (p < t0) go(F, F, 0);
      else if (p < t1) { const t = easeIn(clamp((p - t0) / (RL.fetch - t0), 0, 1)); go(F, O, t); R.hrz = -0.5 * t; }
      else if (p < t2) { const t = easeOut((p - t1) / (t2 - t1)); go(O, S2, t); R.hrz = -0.5 * (1 - t); }
      else if (p < RL.seat) go(S2, S, easeIn((p - t2) / 0.05));
      else if (p < t3) { go(S, S, 0); R.hy -= 0.004 * sk; }
      else if (cur.hover && p < g0) go(S, V, easeOut(clamp((p - t3) / 0.08, 0, 1)));
      else if (p < g0) go(S, S, 0);
      else if (p < g1) { const t = easeInOut((p - g0) / (g1 - g0)); go(cur.hover ? V : S, F, t); R.hy -= Math.sin(t * PI) * 0.05; }
      else go(F, F, 0);
      }
      cur.reload(p, R);
      px += R.x; py += R.y; pz += R.z; rx += R.rx; ry += R.ry; rz += R.rz;
      L.position.set(R.hx, R.hy, R.hz); L.rotation.set(R.hrx, R.hry, R.hrz);
      cur.mag.visible = !!cur.rl || !cur.loader && !(p >= RL.eject && p < RL.seat);
      cur.spare.visible = !cur.rl && p >= RL.fetch + 0.02 && p < RL.seat;
      cur.spare.position.copy(cur.mag.position).sub(cur.seat); cur.spare.position.y += R.sy;
      cur.spare.rotation.copy(cur.mag.rotation); cur.spare.rotation.x += R.srx;
    } else {
      L.position.copy(cur.fore.pos).add(st.handOff); L.rotation.set(0, 0, 0);
      cur.mag.visible = !cur.loader; cur.spare.visible = false; if (cur.held) cur.held.visible = false;
    }
    // duel: drawn from the holster (1 = down at the hip, out of sight), and the winner's twirl
    if (s.holster) { const h = s.holster; py -= 0.52 * h; pz += 0.1 * h; rx -= 0.9 * h; rz -= 0.5 * h * (1 - h) * 2; }
    if (s.twirl) R.spin = s.twirl;
    // full spin around the trigger finger: the gun turns, the hands don't
    const gp = cur.grip.pos;
    hinge(cur.group, gp.y, gp.z, R.spin);
    hands.R.position.copy(gp); hands.R.rotation.set(cur.grip.rot, 0, 0);
    if (R.spin) {
      qB.setFromAxisAngle(vA.set(1, 0, 0), -R.spin);
      for (const h of [hands.R, L]) { h.position.sub(cur.group.position).applyQuaternion(qB); h.quaternion.premultiply(qB); }
    }
    const P = window.__gunPose;
    if (P) { px = P.x ?? px; py = P.y ?? py; pz = P.z ?? pz; rx = P.rx ?? rx; ry = P.ry ?? ry; rz = P.rz ?? rz; if (P.fov && cam.fov !== P.fov) { cam.fov = P.fov; cam.updateProjectionMatrix(); } }
    rig.position.set(px, py, pz);
    rig.rotation.set(rx, ry, rz, 'YXZ');
    rig.updateMatrixWorld(true);

    // ---- energy colour: green pulse, red in LIMIT, dead/flickering while the magazine is out, white surge on seat
    surge = Math.max(0, surge - dt * 2.2);
    const mag = s.mag || 30, ammo = s.ammo ?? mag;
    const dead = reloading ? rl >= RL.eject && rl < RL.seat : ammo === 0 && !s.od;
    emptyGlow = lerp(emptyGlow, dead ? 1 : 0, 1 - Math.exp(-dt * 12));
    let col = s.od ? [1, 0.18, 0.25] : cur.glow;
    const flick = Math.random() < 0.15 ? 0.05 : 0.22;
    col = col.map((v, i) => lerp(v, [flick, 0.02, 0.03][i], emptyGlow));
    const pulse = 0.8 + 0.2 * Math.sin(s.t * 6);
    const sg = surge * surge;
    const gc = col.map(v => lerp(v * pulse, 1.6, sg));
    M.glow.color.setRGB(gc[0], gc[1], gc[2]);
    M.glowHot.color.setRGB(lerp(col[0], 1, 0.5 + s.flash * 0.5), lerp(col[1], 1, 0.5 + s.flash * 0.5), lerp(col[2], 1, 0.5 + s.flash * 0.5));
    // the magazine's cell window shows remaining charge
    const fr = s.od ? 1 : reloading && rl >= RL.seat ? 1 : ammo / mag;
    const cc = s.od ? [1, 0.2, 0.3] : fr > 0.25 ? cur.glow : [1, 0.6, 0.1];
    M.cell.color.setRGB(...cc.map(v => lerp(0.03, v, Math.max(0.08, fr)) * (1 + sg)));
    M.cellFull.color.setRGB(...(s.od ? [1, 0.2, 0.3] : cur.glow).map(v => v * (0.85 + 0.15 * pulse)));
    if (cur.ports) {
      const c = reloading ? (rl < RL.seat ? 0 : clamp((rl - RL.seat) / (RL.rack - RL.seat), 0, 1)) : (s.ready ?? 1);
      const full = c >= 1 ? 0.15 * Math.sin(s.t * 8) : 0;
      cur.ports.forEach((p, i) => {
        const k = Math.max(dead ? 0.03 : 0.12, Math.min(1, c * 6 - i * 0.85)) + full + s.flash + sg;
        p.material.color.setRGB(lerp(0.2, 1, k), lerp(0.1, s.od ? 0.3 : 0.95, k), lerp(0, s.od ? 0.35 : 0.85, k));
      });
    }
    if (cur.reticle) cur.reticle.material.opacity = 0.35 + 0.65 * a;
    // muzzle light
    cur.group.updateMatrixWorld(true); if (cur.twin) cur.aimAt();
    v3.copy(cur.muzzle); cur.group.localToWorld(v3); muzW.copy(v3);
    flashL.position.copy(v3).add(new THREE.Vector3(0.03, 0.04, 0.12));
    flashL.intensity = s.flash * cur.flashI * 0.05;
    flashL.color.setRGB(...(s.flashRGB || [120, 255, 160]).map(v => v / 255));
    // magazine well on screen (for 2D effects)
    wellW.copy(cur.focus || cur.mag.position); cur.group.localToWorld(wellW);
    toScreen(wellW, Wd, Hd, wellS);
    fxL.position.copy(wellW).add(vA.set(-0.2, 0.02, 0.2));
    fxL.intensity = Math.max(0, fxL.intensity - dt * 6);

    // ---- shot fired: weapon-specific burst + recoil spring impulse
    scrW = Wd; scrH = Hd; fu = u; dtH = dt; trailT -= dt;
    const c3 = (s.od ? [1, 0.3, 0.4] : cur.glow.map(v => Math.min(1, v * 1.05 + 0.05))).map(v => Math.round(v * 255));
    H.col = c3.join(','); H.hot = c3.map(v => Math.round(lerp(v, 255, 0.6))).join(',');
    H.od = !!s.od;
    const scoped = cur.ads === 'scope' && a > 0.7;
    if (s.shot !== undefined && s.shot !== shotN) {
      if (shotN !== null) {
        const k = s.shotK ?? 1, m = (0.35 + 0.65 * k) * (1 - 0.6 * a) * (s.od ? 1.15 : 1), im = cur.imp;
        kickV[0] += im[0] * m; kickV[1] += im[1] * m; kickV[2] += rnd(-0.35, 0.35) * im[1] * m; kickV[3] += im[2] * m * (im[2] < 0 ? 1 : Math.random() < 0.5 ? -1 : 1);
        if (!scoped) cur.fire(k, H);
      }
      shotN = s.shot;
    }
    if (cur.idle && !reloading) cur.idle(s, H);
    // reload events (edge-triggered so skipped frames still fire them)
    if (reloading) {
      const lp = lastP < 0 ? 0 : lastP;
      if (lp < RL.eject && rl >= RL.eject) { if (!cur.loader && !cur.rl) ejectMag(u); fxL.color.setRGB(1, 0.55, 0.2); fxL.intensity = 0.3; }
      if (lp < RL.seat && rl >= RL.seat) { if (cur.rl) surge = labelT = 1; else seatFx(u, s.od ? [1, 0.3, 0.4] : cur.glow.map(v => Math.min(1, v * 1.05 + 0.05))); fxL.color.setRGB(...cur.glow.map(v => lerp(v, 1, 0.3))); fxL.intensity = 0.45; }
      if (lp < RL.rack && rl >= RL.rack && !cur.rl) rackFx(u, Wd, Hd);
      lpH = lp; pH = rl; cur.rfx(rl, H);
    }
    lastP = rl;
    // ejected magazines: simple ballistic flight with spin, cell cools from white-hot to dark
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i];
      d.t += dt;
      d.v.y -= 7.5 * dt;
      d.o.position.addScaledVector(d.v, dt);
      d.o.rotation.x += d.w.x * dt; d.o.rotation.y += d.w.y * dt; d.o.rotation.z += d.w.z * dt;
      const k = Math.min(1, d.t / 0.7);
      if (d.cell && d.cell.isMeshBasicMaterial) d.cell.color.setRGB(lerp(1.4, 0.25, k), lerp(0.6, 0.03, k), lerp(0.2, 0.0, k));
      if (d.t < 0.5 && Math.random() < (d.small ? 0.3 : 0.7)) {
        const ps = toScreen(d.o.position, Wd, Hd, { x: 0, y: 0 });
        fx.push({ k: 'smoke', x: ps.x, y: ps.y, vx: rnd(-20, 20) * u, vy: rnd(-60, -20) * u, r: rnd(8, 16) * u * (1 + d.t * 3), t: 0, life: rnd(0.4, 0.7) });
        if (Math.random() < 0.5) fx.push({ k: 'spark', x: ps.x, y: ps.y, vx: rnd(-150, 150) * u, vy: rnd(-150, 50) * u, t: 0, life: 0.25, c: '255,170,80', w: 1.5 });
      }
      if (d.t > (d.small ? 0.9 : 1.4) || d.o.position.z > -0.02) { scene.remove(d.o); if (d.cell) d.cell.dispose(); debris.splice(i, 1); }
    }

    const now = performance.now();
    if (now - lastScr > 120) { lastScr = now; paintScreen(s); }

    const dbg = window.__gunDebugCam;
    if (dbg) { cam.position.set(...dbg.pos); cam.lookAt(...dbg.look); } else { cam.position.set(0, 0, 0); cam.rotation.set(0, 0, 0); }
    // shadow camera hugs the weapon
    key.target.position.copy(rig.position).add(vA.set(0, 0, -cur.shadowR * 0.5).applyQuaternion(rig.quaternion));
    key.position.copy(key.target.position).addScaledVector(KEY_DIR, KEY_D);
    key.target.updateMatrixWorld();

    const hidden = cur.ads === 'scope' && a > 0.7 && !debris.length;
    if (hidden) renderer.clear();
    else {
      if (!q.half || !crop || ++age > 2 || (age > 1 && !s.busy)) {           // light mode: every second frame, not together with a new camera picture
        age = 0;
        if (tickN % q.sh === 0 || reloading) renderer.shadowMap.needsUpdate = true;
        crop = !reloading && !debris.length && !R.spin && !dbg && !P ? bounds(Wd, Hd, u, dpr) : [0, 0, renderer.domElement.width, renderer.domElement.height];
        ink.render(scene, cam, { line: 2.3 * clamp(u, 0.85, 1.5), dpr, samples: q.msaa, crop });
      }
    }
    // project the muzzle for tracers/flash
    v3.project(cam);
    out.muzzle.x = (v3.x * 0.5 + 0.5) * Wd;
    out.muzzle.y = (-v3.y * 0.5 + 0.5) * Hd;
    out.muzzle.s = Math.min(Wd, Hd) / 600 * cur.muzS;
    out.twin = cur.twin ? cur.twin.map(v => toScreen(cur.group.localToWorld(vB.copy(v)), Wd, Hd, { x: 0, y: 0 })) : null;
    if (cur.ads === 'scope' && a > 0.7) { out.muzzle.x = Wd * 0.62; out.muzzle.y = Hd * 1.02; }
    if (!hidden) {
      const cv = renderer.domElement, [x, y, w, h] = crop, kx = Wd / cv.width, ky = Hd / cv.height, top = cv.height - y - h;
      if (w > 0 && h > 0) ctx.drawImage(cv, x, top, w, h, x * kx, top * ky, w * kx, h * ky);
    }
    drawFx(ctx, dt, u);
    drawLabel(ctx, dt, u, ammo, mag, s.od ? [1, 0.3, 0.4] : cur.glow.map(v => Math.min(1, v * 1.05 + 0.05)));
  }

  // the revolver as an actor (러시안룰렛): every moving part is posed from outside, in front of a fixed eye
  // s: pos, rot (YXZ), look {x, y, k}: point the barrel at a spot of the screen, crane 0..1, cyl angle, hammer 0..1,
  //    caps: loaded chambers, bullets: [{ i: chamber, off: [x, y, z] from it, rot }], hand: { p, r } or null, grip: show the right hand
  let rounds = null;
  function stage(ctx, Wd, Hd, s) {
    if (kind !== 'revolver') setKind('revolver');
    const q = s.q || { gun: 2, msaa: 4 }, dpr = Math.min(window.devicePixelRatio || 1, q.gun), W0 = cur.works, u = Math.min(Wd, Hd) / 400;
    if (size[0] !== Wd || size[1] !== Hd || size[2] !== dpr) { size = [Wd, Hd, dpr]; renderer.setPixelRatio(dpr); renderer.setSize(Wd, Hd, false); cam.aspect = Wd / Hd; cam.updateProjectionMatrix(); }
    const fov = s.fov || (Wd < Hd ? 58 : 46); if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    const shine = rounds ? null : M.brassLit.clone();
    if (!rounds) rounds = Array.from({ length: 3 }, () => {
      const b = new THREE.Group(), add = (r0, r1, h, z, m) => { const g = new THREE.CylinderGeometry(r1, r0, h, 18); g.rotateX(-PI / 2); g.translate(0, 0, z); const o = mesh(g, m, b); o.castShadow = o.receiveShadow = true; };
      add(0.0102, 0.0102, 0.0035, 0.0018, M.brass); add(0.0032, 0.0032, 0.001, 0.0038, M.black); add(0.0084, 0.0084, 0.036, -0.018, shine); add(0.0088, 0.0088, 0.003, -0.033, M.black); add(0.0082, 0.0066, 0.01, -0.0395, M.ammo); add(0.0066, 0.0024, 0.009, -0.0488, M.ammo); return b;
    });
    ink.tint.set(1.04, 1.03, 1); const gl = cur.glow, pulse = 0.8 + 0.2 * Math.sin(performance.now() / 160); M.glow.color.setRGB(...gl.map(v => v * pulse)); M.glowHot.color.setRGB(...gl.map(v => lerp(v, 1, 0.6))); M.cell.color.setRGB(...gl); M.cellFull.color.setRGB(...gl);
    cur.mag.visible = cur.spare.visible = false; cur.group.position.set(0, 0, 0); cur.group.rotation.set(0, 0, 0);
    W0.crane.rotation.z = W0.OPEN * (s.crane || 0); W0.cyl.rotation.z = s.cyl || 0; W0.hammer.rotation.x = 0.75 * (s.hammer || 0); W0.caps.forEach((c, i) => { c.visible = !!s.caps[i]; });
    // pose, with the barrel turned towards a spot of the screen
    let [rx, ry, rz] = s.rot; const [px, py, pz] = s.pos;
    if (s.look) { const t = Math.tan(cam.fov * PI / 360), D = 2.4, dx = (s.look.x / Wd * 2 - 1) * t * cam.aspect * D - px, dy = (1 - s.look.y / Hd * 2) * t * D - py - 0.05, dz = -D - pz, k = s.look.k ?? 1; rx = lerp(rx, Math.atan2(dy, Math.hypot(dx, dz)), k); ry = lerp(ry, Math.atan2(-dx, -dz), k); }
    rig.position.set(px, py, pz); rig.rotation.set(rx, ry, rz, 'YXZ');
    hands.R.visible = s.grip !== false; hands.R.position.copy(cur.grip.pos); hands.R.rotation.set(cur.grip.rot, 0, 0);
    hands.L.visible = !!s.hand; if (s.hand) { hands.L.position.set(...s.hand.p); hands.L.rotation.set(...s.hand.r); }
    // cartridges on their way into the chambers
    rounds.forEach((b, n) => {
      const o = (s.bullets || [])[n]; if (!o) { if (b.parent) b.parent.remove(b); return; } if (b.parent !== W0.cyl) W0.cyl.add(b);
      const a = PI / 2 + o.i * PI / 3, back = -(W0.crane.rotation.z + W0.cyl.rotation.z), c = Math.cos(back), n0 = Math.sin(back), [x, y, z] = o.off;
      b.position.set(Math.cos(a) * W0.ring + x * c - y * n0, Math.sin(a) * W0.ring + x * n0 + y * c, W0.CL / 2 + z); b.rotation.set(...(o.rot || [0, 0, 0])); b.scale.setScalar(o.k || 1);
    });
    cam.position.set(0, 0, 0); cam.rotation.set(0, 0, 0); rig.updateMatrixWorld(true);
    flashL.position.copy(cur.muzzle); cur.group.localToWorld(flashL.position); flashL.intensity = (s.flash || 0) * 0.22; flashL.color.setRGB(1, 0.7, 0.3); fxL.intensity = 0;
    key.target.position.copy(rig.position).add(vA.set(0, 0, -0.16).applyQuaternion(rig.quaternion)); key.position.copy(key.target.position).addScaledVector(KEY_DIR, KEY_D); key.target.updateMatrixWorld(); renderer.shadowMap.needsUpdate = true;
    ink.render(scene, cam, { line: 2.3 * clamp(u, 0.85, 1.5), dpr, samples: q.msaa });
    ctx.drawImage(renderer.domElement, 0, 0, Wd, Hd);
    const at = (v, o) => { v3.copy(v); o.localToWorld(v3); v3.project(cam); return { x: (v3.x * 0.5 + 0.5) * Wd, y: (0.5 - v3.y * 0.5) * Hd }; }, c0 = at(ZERO3, W0.cyl), c1 = at(vA.set(0, 0.03, 0.033), W0.cyl), face = at(vA.set(0, 0, 0.034), W0.cyl);
    return { muzzle: at(cur.muzzle, cur.group), cyl: c0, face, r: Math.hypot(c1.x - face.x, c1.y - face.y), shell: s.bullets && s.bullets.length ? at(vA.set(0.004, 0.006, -0.02), rounds[s.bullets.length - 1]) : null, hammer: at(W0.hammer.position, cur.group) };
  }
  // back to the game's own weapon, everything as it was
  function unstage(k) {
    if (rounds) for (const b of rounds) if (b.parent) b.parent.remove(b);
    const w = weapons.revolver; w.works.crane.rotation.z = 0; w.works.caps.forEach(c => { c.visible = true; }); hands.R.visible = hands.L.visible = true; w.hull = null; size = [0, 0, 0]; lastScr = 0; crop = null; kind = ''; setKind(k);
  }

  // a weapon on its own, without hands: cover art, weapon cards, guide. Seen from the decal side
  const pcam = new THREE.PerspectiveCamera(16, 1, 0.05, 30), box = new THREE.Box3(), b1 = new THREE.Box3();
  function portrait(k, w, h, { yaw = 0, pitch = 0.08, fill = 0.94 } = {}) {
    const back = kind; if (k !== kind) setKind(k);
    const g = cur.group; g.remove(hands.R, hands.L);
    rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); cur.mag.visible = !cur.loader; if (cur.reticle) cur.reticle.visible = false;
    const fl = [flashL.intensity, fxL.intensity]; flashL.intensity = fxL.intensity = 0;
    M.glow.color.setRGB(...cur.glow); M.glowHot.color.setRGB(...cur.glow.map(v => lerp(v, 1, 0.6))); M.cell.color.setRGB(...cur.glow); M.cellFull.color.setRGB(...cur.glow);
    if (cur.show) cur.show(true);
    paintScreen({ t: 0 }); ink.tint.set(1.04, 1.03, 1); scene.updateMatrixWorld(true);
    box.makeEmpty(); g.traverse(o => { if (!o.isMesh || !o.castShadow) return; for (let q = o; q; q = q.parent) if (!q.visible) return; o.geometry.computeBoundingBox(); box.union(b1.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); });
    const c = box.getCenter(new THREE.Vector3()), dir = new THREE.Vector3(-Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.sin(yaw) * Math.cos(pitch));
    pcam.aspect = w / h; pcam.updateProjectionMatrix();
    // fit: project the box corners, scale the distance, re-centre
    const D0 = 5, p = new THREE.Vector3(), up = new THREE.Vector3(), rt = new THREE.Vector3(); let D = D0;
    for (let it = 0; it < 4; it++) {
      pcam.position.copy(c).addScaledVector(dir, D); pcam.lookAt(c); pcam.updateMatrixWorld(true);
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (let i = 0; i < 8; i++) { p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(pcam); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      const hh = Math.tan(8 * PI / 180) * D; rt.setFromMatrixColumn(pcam.matrixWorld, 0); up.setFromMatrixColumn(pcam.matrixWorld, 1);
      c.addScaledVector(rt, (x0 + x1) / 2 * hh * pcam.aspect).addScaledVector(up, (y0 + y1) / 2 * hh);
      D *= Math.max((x1 - x0) / 2, (y1 - y0) / 2) / fill;
    }
    pcam.position.copy(c).addScaledVector(dir, D); pcam.lookAt(c); pcam.updateMatrixWorld(true);
    key.target.position.copy(box.getCenter(p)); key.position.copy(key.target.position).addScaledVector(KEY_DIR, KEY_D); key.target.updateMatrixWorld(); key.castShadow = true; renderer.shadowMap.needsUpdate = true;
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); ink.render(scene, pcam, { line: Math.max(1.6, w / 260), dpr: 1, samples: 4 });
    const o = document.createElement('canvas'); o.width = w; o.height = h; o.getContext('2d').drawImage(renderer.domElement, 0, 0);
    [flashL.intensity, fxL.intensity] = fl; size = [0, 0, 0]; if (cur.reticle) cur.reticle.visible = true; lastScr = 0;
    kind = ''; setKind(back); return o;
  }

  // paint job: only the coloured armour plates change (null = as designed)
  // a paint job recolours the body (a), the second colour (b) and the small accents (o) of every gun, whatever its own colours are
  const COATS = { a: ['armor', 'armorDS', 'snow', 'red', 'olive', 'blue', 'teal', 'blued'], b: ['armor2', 'sand', 'trim', 'red2', 'walnut', 'crimson', 'navy'], o: ['orange'] }, factory = {};
  for (const k in COATS) for (const n of COATS[k]) factory[n] = M[n].color.getHex();
  function setPaint(p) { for (const k in COATS) for (const n of COATS[k]) M[n].color.set(p ? p[k] : factory[n]); }
  return { draw, out, setKind, portrait, setPaint, stage, unstage, is3d: true, RL };
}

function fallback() {
  const g = createGun2d();
  // the sprite gun only knows heat/overheat: show the magazine as "heat" and dip it during reloads
  const draw2d = g.draw;
  g.draw = (ctx, W, H, s) => {
    const rl = s.rl ?? -1, mag = s.mag || 30;
    const dip = rl >= 0 ? Math.sin(Math.min(1, rl / RL.ready) * PI) : 0;
    ctx.save(); ctx.translate(dip * W * 0.05, dip * H * 0.25);
    draw2d(ctx, W, H, { ...s, heat: s.od ? 0 : 1 - (s.ammo ?? mag) / mag, overheated: rl >= 0 && rl < RL.seat });
    ctx.restore();
  };
  g.setKind = () => {};
  g.out.kind = () => 'rifle';
  g.out.scope = () => false;
  return g;
}
