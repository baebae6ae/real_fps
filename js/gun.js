// First-person weapons, modeled in 3D (three.js) and composited onto the game canvas each frame.
//   rifle  : HX-02 "HORNET"  electromagnetic pulse carbine (bullpup, full auto)
//   sniper : LX-09 "LANCE"   charged positron-style long rifle (semi auto, scope)
// Everything is built from extruded armour profiles + primitives, so there is no model file to download.
// Look: physically based materials with procedural micro-surface maps, soft self-shadowing, image-based
// lighting sampled from the live camera feed (so the gun is lit by the room you are standing in) and a
// cheap bloom pass for the energy parts.
import * as THREE from '../lib/three/three.module.min.js';
import { RoundedBoxGeometry } from '../lib/three/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from '../lib/three/BufferGeometryUtils.js';
import { createGun as createGun2d } from './gun2d.js';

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
const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });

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
    if (mat.transparent || !(mat.isMeshStandardMaterial || mat.isMeshBasicMaterial)) return;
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
    m.castShadow = m.receiveShadow = !!mat.isMeshStandardMaterial;
    group.add(m); made.push(m);
  }
  bakeAO(made.filter(m => m.material.isMeshStandardMaterial), made);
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
// make a lit material use the baked 'ao' vertex attribute for ambient + reflection occlusion
function withAO(mat) {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float ao;\nvarying float vAo;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAo = ao;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAo;')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
      {
        float ambientOcclusion = vAo;
        reflectedLight.indirectDiffuse *= ambientOcclusion;
        #if defined( USE_CLEARCOAT )
          clearcoatSpecularIndirect *= ambientOcclusion;
        #endif
        #if defined( USE_SHEEN )
          sheenSpecularIndirect *= ambientOcclusion;
        #endif
        float dotNVo = saturate( dot( geometryNormal, geometryViewDir ) );
        reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNVo, ambientOcclusion, material.roughness );
        reflectedLight.directDiffuse *= mix(0.55, 1.0, ambientOcclusion);
      }`);
  };
  mat.customProgramCacheKey = () => 'ao1';
  return mat;
}

// ------------------------------------------------------------------ procedural surface maps
// tileable value noise (cx × cy lattice cells)
function vnoise(size, cx, cy) {
  const L = new Float32Array(cx * cy).map(() => Math.random());
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = y / size * cy, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty), y0 = iy % cy, y1 = (iy + 1) % cy;
    for (let x = 0; x < size; x++) {
      const fx = x / size * cx, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx), x0 = ix % cx, x1 = (ix + 1) % cx;
      const a = L[y0 * cx + x0], b = L[y0 * cx + x1], c = L[y1 * cx + x0], d = L[y1 * cx + x1];
      out[y * size + x] = (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
    }
  }
  return out;
}
function fbm(size, c0, oct, stretch = 1) {
  const out = new Float32Array(size * size); let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const c = c0 << o, n = vnoise(size, Math.max(1, Math.round(c / stretch)), c);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
// thin scratches carved into a height field (wraps around so the map still tiles)
function scratches(h, size, n, depth, maxLen, dir = null) {
  for (let k = 0; k < n; k++) {
    let x = Math.random() * size, y = Math.random() * size;
    const a = dir === null ? Math.random() * TAU : dir + rnd(-0.25, 0.25), len = rnd(4, maxLen), d = depth * rnd(0.4, 1);
    for (let s = 0; s < len; s++) {
      x += Math.cos(a); y += Math.sin(a);
      const i = ((Math.floor(y) % size + size) % size) * size + ((Math.floor(x) % size + size) % size);
      h[i] -= d * (1 - s / len * 0.6);
    }
  }
}
function texFrom(size, fill, srgb = false) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const cx = c.getContext('2d'), img = cx.createImageData(size, size);
  fill(img.data);
  cx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function normalTex(h, size, strength) {
  return texFrom(size, d => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const l = h[y * size + (x + size - 1) % size], r = h[y * size + (x + 1) % size];
      const u = h[((y + size - 1) % size) * size + x], b = h[((y + 1) % size) * size + x];
      let nx = (l - r) * strength, ny = (b - u) * strength, nz = 1;
      const k = 1 / Math.hypot(nx, ny, nz); nx *= k; ny *= k; nz *= k;
      const i = (y * size + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  });
}
function grayTex(v, size) {
  return texFrom(size, d => { for (let i = 0; i < v.length; i++) { const g = clamp(v[i], 0, 1) * 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = g; d[i * 4 + 3] = 255; } });
}
function surfaceMaps() {
  const S = 256;
  // satin paint: orange-peel + handling scratches; roughness has smudges / polished wear
  const hp = fbm(S, 32, 3); for (let i = 0; i < hp.length; i++) hp[i] *= 0.35;
  scratches(hp, S, 70, 0.6, 40);
  const rp = fbm(S, 3, 5); const sp = new Float32Array(S * S); scratches(sp, S, 70, -0.5, 40);
  for (let i = 0; i < rp.length; i++) rp[i] = 0.62 + rp[i] * 0.38 + sp[i];
  // polymer: fine stipple texture
  const hq = fbm(S, 64, 2); const hq2 = vnoise(S, 128, 128); for (let i = 0; i < hq.length; i++) hq[i] = hq[i] * 0.6 + hq2[i] * 0.6;
  const rq = fbm(S, 4, 4); for (let i = 0; i < rq.length; i++) rq[i] = 0.78 + rq[i] * 0.22;
  // brushed / machined metal: long streaks along one axis
  const hm = fbm(S, 64, 3, 24); scratches(hm, S, 50, 0.4, 60, 0);
  const rm = fbm(S, 64, 3, 24); const rm2 = fbm(S, 3, 4); for (let i = 0; i < rm.length; i++) rm[i] = 0.55 + rm[i] * 0.3 + rm2[i] * 0.2;
  // glove fabric: woven cross-hatch
  const hg = new Float32Array(S * S), gn = vnoise(S, 64, 64);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const a = Math.sin((x + y) / S * TAU * 24), b = Math.sin((x - y) / S * TAU * 24);
    hg[y * S + x] = Math.max(a, b) * 0.5 + gn[y * S + x] * 0.4;
  }
  // albedo grime: faint blotches + streaks so large painted faces aren't perfectly uniform
  const gm = fbm(S, 4, 5), gs = fbm(S, 8, 3, 12);
  for (let i = 0; i < gm.length; i++) gm[i] = 1 - Math.max(0, gm[i] - 0.45) * 0.55 - Math.max(0, gs[i] - 0.55) * 0.3;
  const grime = texFrom(S, d => { for (let i = 0; i < gm.length; i++) { const v = clamp(gm[i], 0, 1) * 255; d[i * 4] = v; d[i * 4 + 1] = v * 0.98; d[i * 4 + 2] = v * 0.95; d[i * 4 + 3] = 255; } }, true);
  return {
    grime,
    paintN: normalTex(hp, S, 1.6), paintR: grayTex(rp, S),
    polyN: normalTex(hq, S, 2.6), polyR: grayTex(rq, S),
    metalN: normalTex(hm, S, 1.4), metalR: grayTex(rm, S),
    gloveN: normalTex(hg, S, 1.8),
  };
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
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({
    map: tex, transparent: true, opacity, roughness: 0.6, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false,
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
  mesh(prism([[0.14, 0.02], [0.18, 0.054], [0.5, 0.054], [0.6, 0.03], [0.64, 0.0], [0.6, -0.026], [0.2, -0.03], [0.14, -0.012]], W + 0.014, 0.008), M.white, g);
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
  mesh(boxAt(0.034, 0.034, 0.36, 0, 0.012, 0.82), M.white, barrel);
  for (let i = 0; i < 5; i++) mesh(boxAt(0.038, 0.006, 0.05, 0, 0.026, 0.68 + i * 0.065), M.black, barrel);
  mesh(boxAt(0.0025, 0.004, 0.34, -0.0185, 0.0, 0.82), M.glow, barrel);
  mesh(cylAt(0.012, 0.011, 0.24, 0, 0.012, 1.11), M.metal, barrel);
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
  mesh(boxAt(0.02, 0.03, 0.03, 0, SV + 0.02, SU), M.white, g);                // turret
  mesh(cylAt(0.012, 0.012, 0.03, -0.034, SV, SU).rotateZ(0), M.mid, g);
  for (const u of [SU - 0.07, SU + 0.07]) mesh(boxAt(0.03, 0.05, 0.018, 0, 0.066, u), M.black, g);   // rings
  // grip, mag, guard
  const grip = new THREE.Group(); grip.position.set(0, -0.04, -0.3); grip.rotation.x = 0.32; g.add(grip);
  mesh(prism([[-0.024, 0], [0.024, 0], [0.028, -0.1], [-0.02, -0.105]], 0.036, 0.006), M.black, grip);
  const mag = new THREE.Group(); mag.position.set(0, -0.045, -0.42); mag.rotation.x = -0.05; g.add(mag);
  mag.userData.keep = true;
  mesh(prism([[-0.035, 0], [0.035, 0], [0.03, -0.08], [-0.035, -0.08]], 0.044, 0.005), M.white, mag);
  mesh(boxAt(0.046, 0.01, 0.07, 0, -0.066, 0), M.orange, mag);
  mesh(boxAt(0.047, 0.026, 0.05, 0, -0.035, 0.0), M.black, mag);
  mesh(boxAt(0.049, 0.016, 0.04, 0, -0.035, 0.0), M.cell, mag);
  mesh(prism([[0.32, -0.04], [0.38, -0.04], [0.38, -0.07], [0.37, -0.07], [0.37, -0.048], [0.33, -0.048]], 0.012, 0.002), M.dark, g);
  // skeletal stock + cheek rest
  mesh(prism([[-0.06, -0.12], [0.0, -0.12], [0.12, -0.04], [0.12, -0.02], [0.02, -0.06], [-0.03, -0.06]], 0.04, 0.005), M.black, g);
  mesh(prism([[-0.06, -0.01], [0.12, 0.0], [0.12, 0.026], [-0.04, 0.03]], 0.044, 0.005), M.white, g);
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
    rlPose: { x: -0.19, y: 0.12, z: 0.02, rx: 0.16, ry: -0.12, rz: -0.55 },
    parts: [barrel], imp: [1.7, 4.2, -2.2], lockTxt: 'BREECH LOCKED',
    rlT: { eject: 0.14, fetch: 0.27, seat: 0.5, rack: 0.76, ready: 0.9 }, grab: [0.56, 0.68],
    anim(s) { barrel.position.z = 0.1 * slide(s.since ?? 9, 0.03, 0.34); },
    // breech opened with the muzzle in the air, coolant screaming out of the ports; the barrel drops shut like a guillotine
    reload(p, R) {
      const up = smooth(0.01, 0.13, p) * (1 - easeIn(clamp((p - RL.rack + 0.09) / 0.09, 0, 1)));
      R.rx += 0.42 * up - 0.14 * R.rk; R.y += -0.17 * up - 0.03 * R.rk; R.x += 0.03 * up; R.z -= 0.14 * up; R.ry += 0.16 * up;
      barrel.position.z = 0.11 * smooth(0.06, 0.12, p) * (1 - easeIn(clamp((p - RL.rack + 0.05) / 0.05, 0, 1)));
    },
    fire(k, H) {
      const m = [0, 0.012, -1.27], c = H.col;
      for (const sx of [-1, 1]) {
        H.cone(m, [sx, 0.25, 0.25], { len: 170, w: 40, life: 0.17, c });
        H.cone(m, [sx, -0.2, 0.5], { len: 110, w: 26, life: 0.13, c });
        H.jet(m, [sx, 0.2, 0.3], { n: 14, sp: [300, 1100], spread: 0.5, life: [0.15, 0.4], c: H.hot });
        H.puff(m, [sx, 0.4, 0.2], { n: 4, sp: [60, 220], r: [16, 32], life: [0.6, 1.1], a: 0.34 });
      }
      H.ring(m, { r0: 12, r1: 190, life: 0.36, c, w: 6 });
      H.ring(m, { r0: 6, r1: 110, life: 0.26, c: '255,255,255', w: 3, hex: true });
      H.bolt([0, 0.03, -0.5], m, { n: 3, life: 0.22 });
      for (const o of ports) { const q = H.mid(o); H.puff(q, [-1, 0.5, 0.2], { n: 1, sp: [80, 200], r: [8, 14], life: [0.5, 0.9], a: 0.35 }); }
    },
    rfx(p, H) {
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
  mesh(prism([[R0, 0.052], [R1 - 0.12, 0.052], [R1 - 0.08, 0.06], [R0 + 0.04, 0.064]], 0.036, 0.003), M.red, top);
  mesh(prism([[R0, -0.034], [R1 - 0.16, -0.034], [R1 - 0.2, -0.042], [R0 + 0.02, -0.044]], 0.036, 0.003), M.red, bot);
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
    rlPose: { x: -0.12, y: 0.11, z: 0.04, rx: 0.18, ry: -0.22, rz: -0.58 },
    glow: [0.3, 0.8, 1], kick: [0.055, 0.14], flashI: 3.5, muzS: 1.35, title: 'VR-11 · RAILGUN',
    parts: [top, bot, coils], imp: [1.9, 4.8, 2.6], lockTxt: 'CELL LOCKED',
    rlT: { eject: 0.15, fetch: 0.28, seat: 0.52, rack: 0.76, ready: 0.89 }, grab: [0.58, 0.7],
    open(o) {
      hinge(top, 0.04, -0.47, 0.07 * o); top.position.y += 0.014 * o;
      hinge(bot, -0.02, -0.47, -0.025 * o); bot.position.y -= 0.006 * o;
      const k = 1 + 0.62 * o; coils.scale.set(k, k, 1); coils.position.y = 0.009 * (1 - k); coils.rotation.z = 0; coils.position.x = 0;
    },
    // rails spring apart and dump their heat, a new cell goes in, and the whole barrel clamps shut
    reload(p, R) {
      const o = easeOut(smooth(0.05, 0.13, p)) * (1 - easeIn(clamp((p - RL.rack + 0.05) / 0.05, 0, 1)));
      this.open(o);
      R.y += -0.09 * o - 0.02 * R.rk; R.z -= 0.1 * o; R.rz += 0.16 * o; R.ry += 0.1 * o; R.rx -= 0.05 * R.rk;
      const hot = o * (1 - smooth(0.1, 0.55, p)), z = spike(p, RL.rack, 0.09);
      const ch = p > RL.seat && p < RL.rack ? smooth(RL.seat, RL.rack, p) * (0.5 + Math.random()) : 0;
      M.railGlow.color.setRGB(1.7 * hot + 1.5 * z + 0.3 * ch, 0.5 * hot + 1.8 * z + 0.8 * ch, 0.1 * hot + 2 * z + ch);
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

const R_SPIN = p => p > 0.47 && p < 0.69;
// SG-04 "HIVE": pump-action scatter cannon with a revolving hex drum and a honeycomb muzzle
function buildShotgun(M, T) {
  const g = new THREE.Group();
  const W = 0.07, SX = -(W + 0.014) / 2;
  mesh(prism([[0.02, -0.07], [0.02, 0.03], [0.06, 0.05], [0.5, 0.05], [0.54, 0.03], [0.54, -0.03], [0.38, -0.05], [0.36, -0.066], [0.12, -0.066], [0.07, -0.07]], W, 0.007), M.dark, g);
  mesh(prism([[0.1, 0.028], [0.14, 0.072], [0.46, 0.072], [0.52, 0.052], [0.54, 0.02], [0.12, 0.0]], W + 0.014, 0.008), M.yellow, g);
  mesh(prism([[0.16, -0.004], [0.4, -0.004], [0.44, 0.02], [0.4, 0.046], [0.18, 0.046]], 0.006, 0.002), M.mid, g).position.x = SX - 0.002;
  // barrel housing + vents
  mesh(boxAt(0.076, 0.066, 0.3, 0, 0.01, 0.67), M.yellow, g);
  for (let i = 0; i < 6; i++) mesh(boxAt(0.08, 0.006, 0.026, 0, 0.044, 0.55 + i * 0.045), M.black, g);
  for (let i = 0; i < 5; i++) mesh(boxAt(0.004, 0.034, 0.014, SX - 0.002 + 0.006, 0.008, 0.58 + i * 0.045), M.black, g);
  // honeycomb muzzle
  mesh(boxAt(0.084, 0.074, 0.03, 0, 0.01, 0.835), M.dark, g);
  mesh(boxAt(0.088, 0.078, 0.008, 0, 0.01, 0.818), M.orange, g);
  const hexes = [[0, 0]];
  for (let i = 0; i < 6; i++) hexes.push([Math.cos(i * PI / 3 + PI / 6) * 0.022, Math.sin(i * PI / 3 + PI / 6) * 0.022]);
  for (const [x, y] of hexes) {
    const h = new THREE.CylinderGeometry(0.0092, 0.0092, 0.004, 6); h.rotateX(PI / 2); h.translate(x, 0.01 + y, -0.851);
    mesh(h, M.hexHot, g);
  }
  // pump forend (moves) + slide tube
  mesh(cylAt(0.011, 0.011, 0.3, 0, -0.03, 0.66, 10), M.metal, g);
  const pump = new THREE.Group(); pump.userData.keep = true; pump.position.set(0, -0.052, -0.66); g.add(pump);
  mesh(prism([[-0.1, -0.022], [0.1, -0.022], [0.112, 0.0], [0.1, 0.022], [-0.1, 0.022], [-0.112, 0]], 0.05, 0.006), M.black, pump);
  for (let i = 0; i < 6; i++) mesh(boxAt(0.054, 0.034, 0.007, 0, 0, -0.075 + i * 0.03), M.dark, pump);
  mesh(boxAt(0.052, 0.006, 0.08, 0, -0.024, 0), M.orange, pump);
  const grip = gripAt(g, M, 0.28, 0.32);
  // revolving hex drum = the magazine (6 shells, a window per face)
  const mag = new THREE.Group(); mag.position.set(0, -0.06, -0.42); g.add(mag); mag.userData.keep = true;
  const drum = new THREE.Group(); drum.position.set(0, -0.05, 0); mag.add(drum); drum.userData.keep = true;
  const dg = new THREE.CylinderGeometry(0.048, 0.048, 0.085, 6); dg.rotateX(PI / 2); mesh(dg, M.dark, drum);
  for (const z of [-0.045, 0.045]) { const c = new THREE.CylinderGeometry(0.044, 0.044, 0.008, 6); c.rotateX(PI / 2); c.translate(0, 0, z); mesh(c, M.yellow, drum); }
  const ax = new THREE.CylinderGeometry(0.012, 0.012, 0.1, 12); ax.rotateX(PI / 2); mesh(ax, M.metal, drum);
  for (let i = 0; i < 6; i++) {
    const a = i * PI / 3 + PI / 6;
    const w = new THREE.BoxGeometry(0.03, 0.004, 0.056); w.rotateZ(a - PI / 2); w.translate(Math.cos(a) * 0.0425, Math.sin(a) * 0.0425, 0);
    mesh(w, M.cell, drum);
  }
  mesh(boxAt(0.05, 0.02, 0.06, 0, -0.004, 0), M.dark, mag);       // drum hanger
  // stock
  mesh(prism([[-0.02, -0.11], [0.03, -0.11], [0.03, 0.03], [-0.02, 0.022]], W, 0.006), M.black, g);
  mesh(boxAt(W + 0.006, 0.13, 0.018, 0, -0.04, -0.03), M.yellow, g);
  const hs = holoSight(g, M, 0.3, 0.072, M.yellow);
  decal(T.sgA, 0.2, 0.05, SX - 0.0045, 0.03, 0.27, -1, g);
  decal(T.hazard, 0.26, 0.012, -0.0395, -0.016, 0.67, -1, g);
  rearScreen(g, M, 0.062, 0.035, -0.75);
  const port = new THREE.Vector3(0.04, 0.03, -0.36);
  return {
    group: g, muzzle: new THREE.Vector3(0, 0.01, -0.86), drum, pump,
    grip, fore: { pos: new THREE.Vector3(0, -0.052, -0.66) }, ...hs,
    hip: HIP(0.25, -0.31, -0.6), hipLand: HIP(0.33, -0.24, -0.58), hipRot: [0.24, 0.2, 0.09],
    adsDepth: 0.4, ads: 'sight', mag, magDepth: 0.1, shadowR: 0.55,
    rlPose: { x: -0.1, y: 0.1, z: 0.06, rx: 0.2, ry: -0.3, rz: -0.6 },
    glow: [1, 0.62, 0.15], kick: [0.07, 0.17], flashI: 4.5, muzS: 1.45, title: 'SG-04 · HIVE',
    drumA: 0, shellOut: false,
    parts: [pump], imp: [2.3, 5.4, -2.8], lockTxt: 'DRUM LOCKED',
    rlT: { eject: 0.11, fetch: 0.22, seat: 0.42, rack: 0.8, ready: 0.91 }, grab: [0.69, 0.75], hover: true,
    // drum out, drum in, then a full spin around the trigger finger and a one-handed-looking pump to finish
    reload(p, R) {
      const t = clamp((p - 0.45) / 0.25, 0, 1), sw = Math.sin(t * PI);
      R.spin = t > 0 && t < 1 ? TAU * easeInOut(t) : 0;
      R.z -= 0.26 * sw; R.y -= 0.03 * sw; R.x -= 0.07 * sw; R.rz += 0.3 * sw; R.ry += 0.35 * sw;
      const wind = smooth(0.42, 0.46, p) * (1 - smooth(0.46, 0.52, p)); R.rx -= 0.16 * wind;
      const q = smooth(0.752, 0.785, p) * (1 - smooth(RL.rack, RL.rack + 0.025, p));
      pump.position.z = -0.66 + 0.09 * q; R.hz += 0.09 * q; R.rx += 0.16 * q; R.y += 0.03 * q; R.z += 0.03 * q;
      drum.rotation.z += p > RL.seat ? TAU * 2 * easeOut(clamp((p - RL.seat) / 0.3, 0, 1)) : 0;
    },
    fire(k, H) {
      const m = this.muzzle, c = H.col;
      for (let i = 0; i < 5; i++) H.cone(m, [(i - 2) * 0.22, rnd(-0.12, 0.2), -1], { len: rnd(80, 140), w: rnd(18, 30), life: rnd(0.09, 0.15), c, min: 0.8 });
      for (const sx of [-1, 1]) H.cone([0, 0.02, -0.72], [sx, 0.7, 0.1], { len: 74, w: 18, life: 0.12, c });
      H.jet(m, [0, 0, -1], { n: 26, sp: [250, 1200], spread: 1.1, life: [0.12, 0.38], c: H.hot });
      H.jet(m, [0, 0.4, -1], { n: 12, sp: [60, 260], spread: 2.4, life: [0.5, 0.9], c: '255,140,50', g: 0.25 });
      H.puff(m, [0, 0.5, -0.6], { n: 8, sp: [40, 200], r: [18, 36], life: [0.6, 1.1], a: 0.34, c: '235,222,205' });
      H.ring(m, { r0: 10, r1: 130, life: 0.24, c, w: 6, hex: true });
      for (const [x, y] of hexes) H.ring([x, 0.01 + y, -0.855], { r0: 3, r1: 20, life: 0.3, c: '255,240,200', w: 2.5, hex: true });
    },
    rfx(p, H) {
      if (R_SPIN(p)) { if (H.chance(60)) H.jet(this.muzzle, [0, 0, -1], { n: 2, sp: [20, 160], spread: 2, life: [0.2, 0.45], c: H.col, g: 0.3 }); H.trail(this.muzzle); }
      if (H.at(RL.rack)) {
        H.ring([0, 0, -0.6], { r0: 14, r1: 150, life: 0.32, c: H.col, w: 6, hex: true });
        H.jet([0.04, 0.03, -0.36], [1, 0.6, 0], { n: 14, sp: [150, 700], spread: 0.9, life: [0.15, 0.4], c: H.hot });
        H.puff([0, 0.04, -0.62], [0, 1, 0], { n: 4, sp: [60, 180], r: [10, 22], life: [0.4, 0.8], a: 0.3 });
      }
    },
    anim(s, st) {
      // pump: back after the shot, forward again; the drum indexes one face per shell
      const t = s.since ?? 9;
      let off = 0;
      if (t > 0.12 && t < 0.44) { const p = (t - 0.12) / 0.32; off = p < 0.45 ? easeOut(p / 0.45) : 1 - easeInOut((p - 0.45) / 0.55); }
      pump.position.z = 0.66 * -1 + off * 0.075;
      st.handOff.set(0, 0, off * 0.075); st.tilt = off * 0.05;
      const tgt = ((s.mag || 6) - (s.ammo ?? 6)) * PI / 3;
      this.drumA = lerp(this.drumA, tgt, 1 - Math.exp(-st.dt * (t < 0.5 ? 14 : 8)));
      drum.rotation.z = this.drumA;
      if (t < 0.2) this.shellOut = false;
      if (!this.shellOut && t >= 0.22 && t < 0.6) { this.shellOut = true; st.eject(port); }
    },
    status: s => 'HIVE',
  };
}

// AC-7 "STORMCOIL": arc projector — glass tube with a live filament, copper coils, three-prong emitter
function buildArc(M, T) {
  const g = new THREE.Group();
  const W = 0.06, SX = -(W + 0.014) / 2;
  mesh(prism([[0.02, -0.058], [0.02, 0.03], [0.05, 0.046], [0.42, 0.046], [0.46, 0.03], [0.46, -0.03], [0.36, -0.042], [0.34, -0.058], [0.1, -0.058], [0.06, -0.058]], W, 0.006), M.dark, g);
  mesh(prism([[0.08, 0.03], [0.12, 0.064], [0.4, 0.064], [0.47, 0.04], [0.48, 0.0], [0.1, -0.006]], W + 0.014, 0.008), M.white, g);
  mesh(prism([[0.13, -0.004], [0.36, -0.004], [0.4, 0.02], [0.36, 0.048], [0.15, 0.048]], 0.006, 0.002), M.blue, g).position.x = SX - 0.002;
  mesh(boxAt(0.003, 0.004, 0.24, SX - 0.006, 0.024, 0.26), M.arcCoil, g);
  // glass discharge tube with filament and coils
  const TU = 0.62, TV = 0.012;
  mesh(cylAt(0.034, 0.034, 0.022, 0, TV, 0.47, 16), M.metal, g);
  mesh(cylAt(0.034, 0.034, 0.022, 0, TV, 0.775, 16), M.metal, g);
  const glass = mesh(cylAt(0.027, 0.027, 0.3, 0, TV, TU, 24), M.glass, g); glass.userData.keep = true;
  mesh(cylAt(0.0035, 0.0035, 0.3, 0, TV, TU, 8), M.arcCore, g);
  const helix = (r, turns, u0, u1, phase) => new THREE.CatmullRomCurve3(Array.from({ length: turns * 12 + 1 }, (_, i) => {
    const t = i / (turns * 12), a = t * turns * TAU + phase;
    return new THREE.Vector3(Math.cos(a) * r, TV + Math.sin(a) * r, -lerp(u0, u1, t));
  }));
  mesh(new THREE.TubeGeometry(helix(0.031, 9, 0.49, 0.755, 0), 220, 0.0028, 5), M.copper, g);
  mesh(new THREE.TubeGeometry(helix(0.014, 6, 0.5, 0.745, 1), 160, 0.0013, 4), M.arcCoil, g);
  for (let i = 0; i < 3; i++) { const a = PI / 2 + i * TAU / 3; mesh(cylAt(0.004, 0.004, 0.3, Math.cos(a) * 0.037, TV + Math.sin(a) * 0.037, TU, 6), M.dark, g); }
  // emitter head
  mesh(cylAt(0.036, 0.022, 0.05, 0, TV, 0.81, 12), M.white, g);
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
  mesh(prism([[-0.03, -0.01], [0.1, 0.0], [0.1, 0.026], [-0.02, 0.03]], 0.044, 0.005), M.white, g);
  mesh(boxAt(0.05, 0.14, 0.022, 0, -0.06, -0.03), M.dark, g);
  const hs = holoSight(g, M, 0.25, 0.064, M.blue);
  decal(T.arcA, 0.2, 0.05, SX - 0.0045, 0.026, 0.25, -1, g);
  rearScreen(g, M, 0.056, 0.03, -0.75);
  return {
    group: g, muzzle: new THREE.Vector3(0, TV, -0.91),
    grip, fore: { pos: new THREE.Vector3(0, -0.037, -0.62) }, ...hs,
    hip: HIP(0.245, -0.3, -0.6), hipLand: HIP(0.33, -0.235, -0.6), hipRot: [0.28, 0.24, 0.1],
    adsDepth: 0.42, ads: 'sight', mag, magDepth: 0.085, shadowR: 0.6,
    rlPose: { x: -0.1, y: 0.1, z: 0.06, rx: 0.2, ry: -0.3, rz: -0.6 },
    glow: [0.55, 0.62, 1], kick: [0.012, 0.03], flashI: 1.8, muzS: 0.9, title: 'AC-7 · STORMCOIL',
    imp: [0.05, 0.12, 0.5], lockTxt: 'CELL SYNCED',
    rlT: { eject: 0.16, fetch: 0.28, seat: 0.52, rack: 0.78, ready: 0.9 }, grab: [0.6, 0.72],
    // gun rolled onto its side so the cell shoots out like toast, palm-slap the new one, then the coils catch
    reload(p, R) {
      const w = smooth(0.0, 0.13, p) * (1 - easeInOut(clamp((p - 0.57) / 0.15, 0, 1)));
      R.rz -= 0.55 * w; R.ry += 0.14 * w; R.x -= 0.02 * w; R.y += 0.01 * w + 0.045 * R.e;
      const k = p > RL.seat ? smooth(RL.seat, RL.rack, p) * (1 - smooth(RL.ready, 1, p)) : 0;
      if (k > 0) {
        const f = k * (0.3 + Math.random() * 1.2) + 1.6 * R.rk;
        M.arcCore.color.setRGB(0.7 * f, 0.75 * f, 1.5 * f); M.arcCoil.color.setRGB(0.5 * f, 0.55 * f, 1.1 * f);
        R.x += rnd(-1, 1) * 0.0022 * k; R.y += rnd(-1, 1) * 0.0022 * k;
      }
      R.rx += 0.1 * R.rk;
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
      if (H.at(RL.eject)) H.cone([0, -0.05, -0.42], [0, -1, 0], { len: 120, w: 30, life: 0.18, c: '170,185,255' });
      if (p > RL.seat && p < RL.rack + 0.06 && H.chance(20 + 60 * smooth(RL.seat, RL.rack, p))) {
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

// MX-6 "SWARM": six-tube micro-missile pod on a compact carbine frame; empty tubes go dark
function buildSwarm(M, T) {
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
  // tubes: holes, glowing rims, missile noses (hidden as they fire)
  const tubes = [], noses = [], rims = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    const x = (c - 1) * 0.036, v = PV + (r ? -0.019 : 0.019), u = P1 + 0.0125;
    tubes.push(new THREE.Vector3(x, v, -u - 0.01));
    const h = new THREE.CylinderGeometry(0.0152, 0.0152, 0.004, 18); h.rotateX(PI / 2); h.translate(x, v, -u); mesh(h, M.black, pod);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0158, 0.0019, 4, 18).translate(x, v, -u - 0.001), M.port.clone());
    rim.userData.keep = true; rim.userData.glow = true; pod.add(rim); rims.push(rim);
    const nose = new THREE.Group(); nose.userData.keep = true; pod.add(nose);
    const cone = new THREE.ConeGeometry(0.0105, 0.03, 14); cone.rotateX(-PI / 2); cone.translate(x, v, -(P1 + 0.002));
    mesh(cone, M.white, nose);
    const band = new THREE.CylinderGeometry(0.0108, 0.0108, 0.004, 14); band.rotateX(PI / 2); band.translate(x, v, -(P1 - 0.008)); mesh(band, M.orange, nose);
    noses.push(nose);
  }
  // breech: six holes at the back, and the missiles that slide into them
  const slugs = [], breech = [];
  tubes.forEach((t, i) => {
    const z = -(P0 - 0.0205);
    const h = new THREE.CylinderGeometry(0.0145, 0.0145, 0.004, 18); h.rotateX(PI / 2); h.translate(t.x, t.y, z); mesh(h, M.black, pod);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0155, 0.0018, 4, 18).translate(t.x, t.y, z + 0.002), M.port.clone());
    rim.userData.keep = true; rim.userData.glow = true; pod.add(rim); breech.push(rim);
    const m = part(pod); m.visible = false; slugs.push(m);
    const c = new THREE.CylinderGeometry(0.0115, 0.0115, 0.09, 14); c.rotateX(PI / 2); c.translate(t.x, t.y, z); mesh(c, M.white, m);
    const n = new THREE.ConeGeometry(0.0115, 0.032, 14); n.rotateX(-PI / 2); n.translate(t.x, t.y, z - 0.061); mesh(n, M.orange, m);
    const e = new THREE.CylinderGeometry(0.0085, 0.0085, 0.004, 14); e.rotateX(PI / 2); e.translate(t.x, t.y, z + 0.047); mesh(e, M.glowHot, m);
    for (let q = 0; q < 4; q++) { const f = new THREE.BoxGeometry(0.002, 0.012, 0.022); f.translate(0, 0.015, 0); f.rotateZ(q * PI / 2 + PI / 4); f.translate(t.x, t.y, z + 0.034); mesh(f, M.dark, m); }
  });
  // seeker sensor on the camera side
  mesh(boxAt(0.016, 0.032, 0.06, -PW / 2 - 0.014, PV + 0.005, 0.52), M.dark, pod);
  const lens = new THREE.CircleGeometry(0.009, 16); lens.translate(0, 0, 0); const lm = mesh(lens, M.glow, pod);
  lm.position.set(-PW / 2 - 0.014, PV + 0.005, -0.551);
  // forend under the pod
  mesh(prism([[0.46, 0.03], [0.72, 0.03], [0.72, -0.018], [0.48, -0.018]], 0.05, 0.006), M.dark, g);
  for (let i = 0; i < 6; i++) mesh(boxAt(0.054, 0.004, 0.012, 0, -0.019, 0.5 + i * 0.035), M.black, g);
  const grip = gripAt(g, M, 0.28, 0.3);
  const mag = cellMag(g, M, 0.4, -0.04, M.olive);
  mesh(prism([[-0.03, -0.12], [0.03, -0.12], [0.05, 0.02], [-0.03, 0.016]], W, 0.006), M.black, g);
  mesh(prism([[-0.03, 0.0], [0.12, 0.004], [0.12, 0.03], [-0.02, 0.032]], 0.046, 0.005), M.sand, g);
  const hs = holoSight(pod, M, 0.4, PV + PH / 2 + 0.006, M.sand);
  decal(T.swA, 0.22, 0.05, -PW / 2 - 0.0065, PV + 0.004, 0.58, -1, pod);
  decal(T.hazard, 0.16, 0.01, -PW / 2 - 0.0065, PV - 0.03, 0.58, -1, pod);
  rearScreen(g, M, 0.05, 0.03, -0.7);
  return {
    group: g, muzzle: tubes[0].clone(), tubes, noses, rims,
    grip, fore: { pos: new THREE.Vector3(0, 0.006, -0.6) }, ...hs,
    hip: HIP(0.25, -0.33, -0.62), hipLand: HIP(0.34, -0.26, -0.62), hipRot: [0.24, 0.2, 0.09],
    adsDepth: 0.44, ads: 'sight', mag, magDepth: 0.085, shadowR: 0.6,
    rlPose: { x: -0.1, y: 0.09, z: 0.06, rx: 0.2, ry: -0.3, rz: -0.6 },
    glow: [1, 0.55, 0.2], kick: [0.04, 0.1], flashI: 2.5, muzS: 1.1, title: 'MX-6 · SWARM',
    parts: [pod, ...noses, ...slugs], imp: [1.1, 2.6, 1.8], lockTxt: 'POD LINKED',
    rlT: { eject: 0.13, fetch: 0.24, seat: 0.43, rack: 0.82, ready: 0.92 }, grab: [0.7, 0.8],
    LOAD: i => 0.47 + i * 0.045,
    // pod snaps open and blows six spent canisters over the shoulder; six fresh missiles ram home one after another
    reload(p, R) {
      const o = easeOut(clamp((p - 0.05) / 0.07, 0, 1)) * (1 - easeIn(clamp((p - RL.rack + 0.07) / 0.07, 0, 1)));
      hinge(pod, 0.036, -0.72, -0.6 * o); pod.position.y -= 0.004 * R.rk;
      R.y -= 0.17 * o; R.rz += 0.42 * o; R.ry += 0.16 * o; R.z -= 0.1 * o; R.x -= 0.02 * o; R.rx -= 0.06 * R.rk;
      let ram = 0;
      slugs.forEach((m, i) => {
        const t = (p - this.LOAD(i)) / 0.045;
        m.visible = t > 0 && t < 1.3 && o > 0.02; m.position.z = 0.3 * (1 - easeIn(clamp(t, 0, 1)));
        ram += spike(p, this.LOAD(i) + 0.045, 0.012);
      });
      R.z -= 0.012 * ram; R.rx -= 0.02 * ram; R.y -= 0.004 * ram;
    },
    fire(k, H) {
      const m = this.muzzle, b = [m.x, m.y, -0.34], c = H.col;
      H.cone(b, [rnd(-0.2, 0.2), 0.35, 1], { len: 120, w: 34, life: 0.14, c, min: 0.7 });
      H.jet(b, [0, 0.3, 1], { n: 16, sp: [200, 800], spread: 0.9, life: [0.15, 0.4], c: H.hot });
      H.puff(b, [0, 0.4, 1], { n: 6, sp: [60, 220], r: [14, 28], life: [0.5, 0.9], a: 0.3 });
      H.puff(m, [0, 0.4, -1], { n: 5, sp: [40, 160], r: [12, 24], life: [0.6, 1.1], a: 0.32 });
      H.jet(m, [0, 0, -1], { n: 12, sp: [200, 800], spread: 0.8, life: [0.12, 0.35], c: H.hot });
      H.ring(m, { r0: 6, r1: 80, life: 0.24, c, w: 5 });
    },
    rfx(p, H) {
      if (H.at(RL.eject)) tubes.forEach((t, i) => {
        const q = [t.x, t.y, -0.34];
        H.shell(H.pt(pod, q), [(t.x) * 14 + rnd(-0.2, 0.2), rnd(1.2, 2.1), rnd(0.5, 1.1)], 1.9);
        if (i % 2) { H.puff(H.pt(pod, q), [0, 0.6, 1], { n: 2, sp: [80, 260], r: [12, 24], life: [0.5, 0.9], a: 0.34 }); H.jet(H.pt(pod, q), [0, 0.7, 1], { n: 7, sp: [150, 600], spread: 1, life: [0.2, 0.5], c: '255,170,70' }); }
      });
      tubes.forEach((t, i) => { if (H.at(this.LOAD(i) + 0.045)) { const q = H.pt(pod, [t.x, t.y, -0.335]); H.ring(q, { r0: 5, r1: 38, life: 0.22, c: H.col, w: 4 }); H.jet(q, [0, 0.5, 1], { n: 6, sp: [120, 460], spread: 1.6, life: [0.1, 0.28], c: H.hot }); } });
      if (H.at(RL.rack)) {
        H.ring([0, 0.075, -0.36], { r0: 14, r1: 160, life: 0.32, c: H.col, w: 7, hex: true });
        for (const sx of [-1, 1]) { H.cone([sx * 0.05, 0.04, -0.36], [sx, 0.2, 0.2], { len: 90, w: 22, life: 0.16, c: H.col }); H.puff([sx * 0.05, 0.04, -0.4], [sx, 0.4, 0.3], { n: 3, sp: [80, 240], r: [12, 22], life: [0.4, 0.8], a: 0.32 }); }
      }
    },
    anim(s, st) {
      hinge(pod, 0.036, -0.72, 0); pod.position.z += 0.03 * slide(s.since ?? 9, 0.03, 0.16);
      if (!st.reloading) for (const m of slugs) m.visible = false;
      const n = noses.length, mag = s.mag || n;
      const rl = st.reloading ? s.rl : -1;
      const loaded = rl >= RL.eject ? noses.filter((o, i) => rl >= this.LOAD(i) + 0.045).length : s.od ? n : Math.round((s.ammo ?? mag) / mag * n);
      const fired = n - loaded;
      const isIn = i => (rl >= RL.eject ? i < loaded : i >= fired);
      noses.forEach((o, i) => { o.visible = isIn(i); });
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
    status: s => 'SWARM',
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
    const h = new THREE.CylinderGeometry(0.0088, 0.0088, 0.003, 14); h.rotateX(PI / 2); h.translate(c * 0.0185, n * 0.0185, -CL / 2 - 0.0006); mesh(h, M.black, cyl);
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
    parts: [barrel, crane, cyl, hammer, ...caps], imp: [2.2, 11, 3.4], lockTxt: 'SIX ROUNDS',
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
      H.puff(m, [0, 0.5, -0.5], { n: 9, sp: [40, 220], r: [18, 40], life: [0.7, 1.3], a: 0.4, c: '238,226,208' });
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

// ------------------------------------------------------------------ factory
export function createGun() {
  let renderer;
  try {
    const cv = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  } catch (e) { return fallback(); }
  if (!renderer.getContext()) return fallback();

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environmentIntensity = 0.8;
  const cam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);

  // lights: soft sky/ground fill + a shadow-casting key from above/behind the shooter + cool rim
  const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x1a1612, 0.15); scene.add(hemi);
  // key is a nearby soft spot (like a ceiling lamp / the sun through a window) so big faces get gradients
  const key = new THREE.SpotLight(0xfff1e2, 3, 0, 0.85, 0.9, 2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002; key.shadow.radius = 3;
  key.shadow.camera.near = 0.2; key.shadow.camera.far = 3;
  scene.add(key); scene.add(key.target);
  const KEY_DIR = new THREE.Vector3(-0.4, 1.0, -0.1).normalize(), KEY_D = 1.1;
  const rim = new THREE.DirectionalLight(0xbcd4ff, 0.9); rim.position.set(0.9, 0.35, -1.0); scene.add(rim);
  const flashL = new THREE.PointLight(0x9dffb0, 0, 1.2, 1.6); scene.add(flashL);
  const glowL = new THREE.PointLight(0x8cff3a, 0.05, 0.4, 2); scene.add(glowL);
  const fxL = new THREE.PointLight(0x9fe8ff, 0, 0.5, 2); scene.add(fxL);       // reload sparks / slam light

  // ---- materials: physically based, with procedural micro-surface detail
  const SM = surfaceMaps();
  SM.paintN.repeat.set(5, 5); SM.paintR.repeat.set(3, 3);
  SM.polyN.repeat.set(9, 9); SM.polyR.repeat.set(4, 4);
  SM.metalN.repeat.set(6, 6); SM.metalR.repeat.set(5, 5);
  SM.gloveN.repeat.set(14, 14); SM.grime.repeat.set(1.6, 1.6);
  const paint = (color, o = {}) => withAO(new THREE.MeshPhysicalMaterial({
    color, map: SM.grime, metalness: 0.05, roughness: 0.5, roughnessMap: SM.paintR, normalMap: SM.paintN, normalScale: new THREE.Vector2(0.35, 0.35),
    clearcoat: 0.8, clearcoatRoughness: 0.2, ...o,
  }));
  const poly = (color, o = {}) => withAO(new THREE.MeshStandardMaterial({
    color, map: SM.grime, metalness: 0.0, roughness: 0.78, roughnessMap: SM.polyR, normalMap: SM.polyN, normalScale: new THREE.Vector2(0.6, 0.6), ...o,
  }));
  const steel = (color, rough, o = {}) => withAO(new THREE.MeshStandardMaterial({
    color, metalness: 1.0, roughness: rough, roughnessMap: SM.metalR, normalMap: SM.metalN, normalScale: new THREE.Vector2(0.25, 0.25), ...o,
  }));
  const glowM = new THREE.MeshBasicMaterial({ color: 0x8cff3a, toneMapped: false });
  const M = {
    dark: poly(0x18191d),
    mid: steel(0x3c3f46, 0.45),
    black: poly(0x0c0d0f, { roughness: 0.9 }),
    metal: steel(0x9da2ab, 0.32),
    armor: paint(0x3a1d72),
    armorDS: paint(0x3a1d72, { side: THREE.DoubleSide }),
    armor2: paint(0x55369a, { metalness: 0.3, roughness: 0.4 }),
    white: paint(0xcdc8ba, { clearcoat: 0.4, roughness: 0.52 }),
    orange: paint(0xcf4f08, { clearcoat: 0.5 }),
    glove: withAO(new THREE.MeshPhysicalMaterial({
      color: 0x15161a, metalness: 0, roughness: 0.88, normalMap: SM.gloveN, normalScale: new THREE.Vector2(0.7, 0.7),
      sheen: 1, sheenColor: new THREE.Color(0x5a6070), sheenRoughness: 0.55,
    })),
    glow: glowM,
    glowHot: new THREE.MeshBasicMaterial({ color: 0xc8ffd0, toneMapped: false }),
    cell: new THREE.MeshBasicMaterial({ color: 0x8cff3a, toneMapped: false }),
    cellFull: new THREE.MeshBasicMaterial({ color: 0x8cff3a, toneMapped: false }),
    port: new THREE.MeshBasicMaterial({ color: 0x331a00, toneMapped: false }),
    holo: new THREE.MeshPhysicalMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide, iridescence: 1, iridescenceIOR: 1.5 }),
    reticle: null, screen: null,
    red: paint(0x6e121b),
    blued: steel(0x2a3448, 0.27),
    brass: steel(0xc9963a, 0.3),
    brassLit: new THREE.MeshStandardMaterial({ color: 0xe0ab4c, metalness: 0.9, roughness: 0.28, emissive: 0x4a2c08 }),
    walnut: paint(0x5e2a10, { metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.25, roughness: 0.5 }),
    yellow: paint(0xc39a1c, { clearcoat: 0.55, roughness: 0.48 }),
    olive: paint(0x4a5232, { clearcoat: 0.15, clearcoatRoughness: 0.45, roughness: 0.7 }),
    sand: paint(0xa8976e, { clearcoat: 0.12, clearcoatRoughness: 0.5, roughness: 0.72 }),
    blue: paint(0x1f3566, { metalness: 0.2, roughness: 0.42 }),
    copper: steel(0xc0703c, 0.3),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0.22, roughness: 0.04, metalness: 0, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }),
    railGlow: new THREE.MeshBasicMaterial({ color: 0x3ad0ff, toneMapped: false }),
    railCap: [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: 0x0a2030, toneMapped: false })),
    hexHot: new THREE.MeshBasicMaterial({ color: 0xffc060, toneMapped: false }),
    arcCore: new THREE.MeshBasicMaterial({ color: 0xaab4ff, toneMapped: false }),
    arcCoil: new THREE.MeshBasicMaterial({ color: 0x6070ff, toneMapped: false }),
    lens: withAO(new THREE.MeshPhysicalMaterial({
      color: 0x060c14, metalness: 0.2, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02,
      iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [250, 520], emissive: 0x06243a, emissiveIntensity: 0.6,
    })),
  };
  const recTex = decalTex(128, 128, (c, w, h) => {
    c.strokeStyle = '#ff2a40'; c.fillStyle = '#ff2a40'; c.lineWidth = 6;
    c.beginPath(); c.arc(w / 2, h / 2, 40, 0, PI * 2); c.stroke();
    c.beginPath(); c.arc(w / 2, h / 2, 6, 0, PI * 2); c.fill();
    for (let i = 0; i < 4; i++) { c.save(); c.translate(w / 2, h / 2); c.rotate(i * PI / 2); c.fillRect(-3, -60, 6, 14); c.restore(); }
  });
  M.reticle = new THREE.MeshBasicMaterial({ map: recTex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
  const scrCanvas = document.createElement('canvas'); scrCanvas.width = 256; scrCanvas.height = 112;
  const scrTex = new THREE.CanvasTexture(scrCanvas); scrTex.colorSpace = THREE.SRGBColorSpace;
  M.screen = new THREE.MeshBasicMaterial({ map: scrTex, toneMapped: false });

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
      c.font = `500 22px ${COND}`; c.fillText('HEX SCATTER CANNON  //  HIVE', 170, 34);
      c.font = `900 24px ${SERIF}`; c.fillText('六角散彈 — 近接制壓', 170, 64);
      c.fillStyle = '#16161a'; c.fillRect(6, 78, w - 12, 4);
      c.font = `500 18px ${COND}`; c.fillText('7-BORE HONEYCOMB  ·  6 CELL DRUM  ·  PUMP', 6, 108);
    }),
    arcA: decalTex(512, 128, (c, w) => {
      c.fillStyle = '#9fb0ff'; c.font = `700 54px ${COND}`; c.fillText('AC-7', 6, 56);
      c.fillStyle = 'rgba(255,255,255,.88)'; c.font = `500 22px ${COND}`; c.fillText('ARC PROJECTOR  //  STORMCOIL', 150, 34);
      c.font = `900 24px ${SERIF}`; c.fillText('放電投射器 — 自動追尾', 150, 64);
      c.fillStyle = '#9fb0ff'; c.fillRect(6, 78, w - 12, 4);
      c.fillStyle = 'rgba(255,255,255,.6)'; c.font = `500 18px ${COND}`; c.fillText('⚡ 120 kV  ·  CHAIN DISCHARGE  ·  KEEP HANDS ON GRIP', 6, 108);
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
  const weapons = { rifle: buildRifle(M, T), sniper: buildSniper(M, T), rail: buildRail(M, T), shotgun: buildShotgun(M, T), arc: buildArc(M, T), swarm: buildSwarm(M, T), revolver: buildRevolver(M, T) };
  Object.assign(weapons.rifle, { glow: [0.55, 1, 0.3], kick: [0.035, 0.07], flashI: 2.2, muzS: 1, title: 'HX-02 · EM-PULSE' });
  Object.assign(weapons.sniper, { glow: [0.55, 1, 0.3], kick: [0.06, 0.16], flashI: 4, muzS: 1.3, title: 'LX-09 · POSITRON' });
  for (const w of Object.values(weapons)) {
    bake(w.group); bake(w.mag); for (const o of w.parts || []) bake(o);
    // spare magazine the left hand brings in during a reload
    w.spare = w.mag.clone(); w.spare.visible = false;
    w.spare.traverse(o => { if (o.isMesh && o.material === M.cell) o.material = M.cellFull; });
    // where the left hand holds a magazine when it is seated (just under its base plate)
    const bottom = new THREE.Vector3(0, -w.magDepth - 0.006, 0).applyEuler(w.mag.rotation).add(w.mag.position);
    w.seat = bottom.add(new THREE.Vector3(0, -0.012, 0.032));
    w.spare.position.copy(w.mag.position).sub(w.seat);
    w.spare.rotation.copy(w.mag.rotation);
    w.group.traverse(o => { if (o.isMesh && o.material.isMeshStandardMaterial && !o.material.transparent) o.castShadow = o.receiveShadow = true; });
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
    for (const w of Object.values(weapons)) hands.L.remove(w.spare);
    hands.L.add(cur.spare);
    hands.R.quaternion.identity(); hands.R.rotation.set(cur.grip.rot, 0, 0); cur.group.position.set(0, 0, 0); cur.group.rotation.set(0, 0, 0);
    Object.assign(RL, RL0, cur.rlT);
    lastP = -1; shotN = null; kick.fill(0); kickV.fill(0); fx.length = 0;
  }

  // ---- image-based lighting from the live camera: the gun reflects and is lit by the real room
  const envCv = document.createElement('canvas'); envCv.width = 128; envCv.height = 64;
  const ectx = envCv.getContext('2d');
  const smp = document.createElement('canvas'); smp.width = 24; smp.height = 14;
  const sctx = smp.getContext('2d', { willReadFrequently: true });
  const envTex = new THREE.CanvasTexture(envCv);
  envTex.colorSpace = THREE.SRGBColorSpace;
  // environment scene: the (blurred) camera image on a sphere around us + soft "studio" panels that
  // give glossy paint and metal the crisp highlights real objects show
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), new THREE.MeshBasicMaterial({ map: envTex, side: THREE.BackSide, toneMapped: false })));
  const panel = (w, h, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m); return m;
  };
  const panels = [
    [panel(3.2, 1.6, -0.6, 3.4, -0.6), 5.0],    // overhead
    [panel(0.5, 2.6, -3.4, 0.6, 0.4), 2.2],     // left strip (shooter side)
    [panel(0.5, 2.6, 3.4, 0.8, -1.2), 1.4],     // right strip
    [panel(2.4, 1.0, 0.2, 1.2, 3.4), 1.1],      // behind the shooter
  ];
  let envRT = null, envAt = -1e9, envOk = false;
  const lit = { lum: 0.5, top: new THREE.Color(1, 1, 1), avg: new THREE.Color(1, 1, 1), bot: new THREE.Color(0.3, 0.3, 0.3) };
  const litT = { lum: 0.5, top: new THREE.Color(1, 1, 1), avg: new THREE.Color(1, 1, 1), bot: new THREE.Color(0.3, 0.3, 0.3) };
  function sampleEnv(src) {
    const vw = src.videoWidth || src.naturalWidth || src.width, vh = src.videoHeight || src.naturalHeight || src.height;
    if (!vw || !vh || (src.readyState !== undefined && src.readyState < 2)) return;
    let d;
    try { sctx.drawImage(src, 0, 0, 24, 14); d = sctx.getImageData(0, 0, 24, 14).data; } catch (e) { return; }
    const acc = (y0, y1) => {
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = 0; x < 24; x++) { const i = (y * 24 + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      return [r / n / 255, g / n / 255, b / n / 255];
    };
    buildEnv(acc(0, 14), acc(0, 5), acc(9, 14), true);
  }
  function buildEnv(A, Tp, B, real) {
    const css = c => `rgb(${c.map(v => Math.round(clamp(v, 0, 1) * 255)).join(',')})`;
    const sc = (c, k) => c.map(v => v * k);
    // sky -> horizon -> floor gradient, then the (blurred) camera view in front and a mirrored copy behind
    const gr = ectx.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, css(sc(Tp, 1.25))); gr.addColorStop(0.45, css(A)); gr.addColorStop(1, css(sc(B, 0.5)));
    ectx.globalAlpha = 1; ectx.fillStyle = gr; ectx.fillRect(0, 0, 128, 64);
    ectx.imageSmoothingEnabled = true;
    if (real) {
      // sphere uv: -z (straight ahead) sits at u = .75 and runs mirrored when seen from inside
      ectx.save(); ectx.translate(96, 0); ectx.scale(-1, 1); ectx.globalAlpha = 0.9; ectx.drawImage(smp, -36, 10, 72, 40); ectx.restore();
      ectx.globalAlpha = 0.5; ectx.drawImage(smp, -4, 10, 72, 40);
    }
    ectx.globalAlpha = 1;
    envTex.needsUpdate = true;
    const lum0 = A[0] * 0.2126 + A[1] * 0.7152 + A[2] * 0.0722;
    const tint = Tp.map(v => lerp(1, v / Math.max(0.05, ...Tp), 0.35));
    for (const [m, k] of panels) m.material.color.setRGB(...tint.map(v => v * k * lerp(0.35, 1.2, clamp(lum0 * 1.6, 0, 1))));
    const rt = pmrem.fromScene(envScene, 0.015, 0.1, 20);
    scene.environment = rt.texture;
    if (envRT) envRT.dispose();
    envRT = rt; envOk = real;
    litT.lum = lum0;
    const norm = c => { const m = Math.max(0.05, c[0], c[1], c[2]); return c.map(v => lerp(1, v / m, 0.45)); };
    litT.top.setRGB(...norm(Tp)); litT.avg.setRGB(...norm(A)); litT.bot.setRGB(...B.map(v => clamp(v * 0.8, 0.02, 0.6)));
  }

  buildEnv([0.42, 0.42, 0.44], [0.62, 0.63, 0.66], [0.2, 0.19, 0.18], false);

  // ---- bloom: render only the emissive parts small, blur, add back on top
  const bloomA = document.createElement('canvas'), bloomB = document.createElement('canvas');
  const bA = bloomA.getContext('2d'), bB = bloomB.getContext('2d');
  const canFilter = 'filter' in bB;
  const occluder = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const glowMats = new Set([M.glow, M.glowHot, M.cell, M.cellFull, M.screen, M.reticle, M.railGlow, ...M.railCap, M.hexHot, M.arcCore, M.arcCoil]);
  const swapped = [];
  function bloomPass(Wd, Hd, dpr) {
    const bw = Math.max(8, Math.round(Wd / 4)), bh = Math.max(8, Math.round(Hd / 4));
    scene.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const glow = glowMats.has(o.material) || (cur.ports && cur.ports.includes(o)) || o.userData.glow;
      if (glow) return;
      swapped.push(o, o.material);
      if (o.material.transparent) o.visible = false; else o.material = occluder;
    });
    renderer.setViewport(0, 0, bw, bh);
    const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
    renderer.render(scene, cam);
    renderer.toneMapping = tm;
    for (let i = 0; i < swapped.length; i += 2) { const o = swapped[i]; if (o.material === occluder) o.material = swapped[i + 1]; else o.visible = true; }
    swapped.length = 0;
    renderer.setViewport(0, 0, Wd, Hd);
    const pw = Math.round(bw * dpr), ph = Math.round(bh * dpr), H = renderer.domElement.height;
    const sw = Math.max(4, Math.round(Wd / 8)), sh = Math.max(4, Math.round(Hd / 8));
    if (bloomA.width !== sw || bloomA.height !== sh) { bloomA.width = bloomB.width = sw; bloomA.height = bloomB.height = sh; }
    bA.clearRect(0, 0, sw, sh);
    bA.drawImage(renderer.domElement, 0, H - ph, pw, ph, 0, 0, sw, sh);
    bB.clearRect(0, 0, sw, sh);
    if (canFilter) { bB.filter = 'blur(3px)'; bB.drawImage(bloomA, 0, 0); bB.filter = 'none'; }
    else { bB.drawImage(bloomA, 0, 0, sw / 4, sh / 4); bB.globalCompositeOperation = 'copy'; bB.drawImage(bloomB, 0, 0, sw / 4, sh / 4, 0, 0, sw, sh); bB.globalCompositeOperation = 'source-over'; }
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
    shell: (pos, v, size = 1) => ejectShell(xyz(pos, new THREE.Vector3()), v, size),
  };
  // soft round sprite per colour: much cheaper on phones than a new gradient for every puff
  const blobs = new Map();
  function blob(c) {
    let b = blobs.get(c);
    if (b) return b;
    b = document.createElement('canvas'); b.width = b.height = 64;
    const x = b.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, `rgba(${c},1)`); g.addColorStop(0.45, `rgba(${c},.55)`); g.addColorStop(1, `rgba(${c},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); blobs.set(c, b);
    return b;
  }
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
  const R = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, hx: 0, hy: 0, hz: 0, hrz: 0, spin: 0, sy: 0, srx: 0, e: 0, sk: 0, rk: 0 };   // reload pose scratch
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
    ctx.save();
    for (const f of fx) {
      f.t += dt;
      if (f.t >= f.life) continue;                       // dead: removed below, never drawn past its end
      const k = f.t / f.life;
      if (f.k === 'smoke') {
        const x = f.x + f.vx * f.t, y = f.y + f.vy * f.t, r = f.r * (1 + k * 2.2);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = (f.a ?? 0.32) * (1 - k); ctx.drawImage(blob(f.c || '215,218,228'), x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1;
        continue;
      }
      ctx.globalCompositeOperation = 'lighter';
      if (f.k === 'spark') {
        f.vy += 1500 * u * (f.g ?? 1) * dt; f.vx *= Math.exp(-2 * dt); f.vy *= Math.exp(-2 * dt);
        f.x += f.vx * dt; f.y += f.vy * dt;
        ctx.strokeStyle = `rgba(${f.c},${1 - k})`; ctx.lineWidth = f.w;
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x - f.vx * 0.028, f.y - f.vy * 0.028); ctx.stroke();
      } else if (f.k === 'flash') {
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
        g.addColorStop(0, `rgba(255,255,255,${0.9 * (1 - k)})`); g.addColorStop(0.3, `rgba(${f.c},${0.55 * (1 - k)})`); g.addColorStop(1, `rgba(${f.c},0)`);
        ctx.fillStyle = g; ctx.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      } else if (f.k === 'ring') {
        const r = lerp(f.r0, f.r1, easeOut(k));
        ctx.strokeStyle = `rgba(${f.c},${1 - k})`; ctx.lineWidth = f.w * (1 - k) + 0.5;
        ctx.beginPath();
        if (f.hex) for (let i = 0; i <= 6; i++) { const a = i / 6 * TAU + (f.rot || 0); ctx[i ? 'lineTo' : 'moveTo'](f.x + Math.cos(a) * r, f.y + Math.sin(a) * r * 0.8); }
        else ctx.arc(f.x, f.y, r, 0, TAU);
        ctx.stroke();
      } else if (f.k === 'cone') {
        // tongue of flame / plasma: bright root, tapering to nothing, shrinking back as it dies
        const l = f.len * (0.55 + 0.45 * easeOut(Math.min(1, k * 3))), w = f.w * (1 - k * 0.7), nx = -f.dy, ny = f.dx, ex = f.x + f.dx * l, ey = f.y + f.dy * l;
        const g = ctx.createLinearGradient(f.x, f.y, ex, ey), al = 1 - k * k;
        g.addColorStop(0, `rgba(255,255,255,${al})`); g.addColorStop(0.28, `rgba(${f.c},${0.85 * al})`); g.addColorStop(1, `rgba(${f.c},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(f.x - f.dx * w * 0.2, f.y - f.dy * w * 0.2);
        ctx.quadraticCurveTo(f.x + f.dx * l * 0.3 + nx * w, f.y + f.dy * l * 0.3 + ny * w, ex, ey);
        ctx.quadraticCurveTo(f.x + f.dx * l * 0.3 - nx * w, f.y + f.dy * l * 0.3 - ny * w, f.x - f.dx * w * 0.2, f.y - f.dy * w * 0.2);
        ctx.fill();
      } else if (f.k === 'streak') {
        ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(${f.c},${0.55 * (1 - k)})`; ctx.lineWidth = f.w * (1 - k) + 1; ctx.beginPath(); ctx.moveTo(f.x0, f.y0); ctx.lineTo(f.x, f.y); ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - k)})`; ctx.lineWidth = f.w * 0.25 * (1 - k) + 0.5; ctx.stroke();
      } else if (f.k === 'bolt') {
        // lightning pinned to two points of the gun, re-rolled every frame
        const A = scr(f.a), B = scr(f.b), dx = B.x - A.x, dy = B.y - A.y, j = Math.min(0.13, 7 * u / (Math.hypot(dx, dy) || 1) + 0.04);
        ctx.beginPath(); ctx.moveTo(A.x, A.y);
        for (let i = 1; i < 8; i++) { const q = i / 8, o = rnd(-j, j); ctx.lineTo(A.x + dx * q - dy * o, A.y + dy * q + dx * o); }
        ctx.lineTo(B.x, B.y);
        ctx.strokeStyle = `rgba(${f.c},${0.4 * (1 - k)})`; ctx.lineWidth = f.w * 4; ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,255,${1 - k * k})`; ctx.lineWidth = f.w; ctx.stroke();
      } else if (f.k === 'arc') {
        ctx.strokeStyle = `rgba(${f.c},${1 - k})`; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(f.x, f.y);
        for (let i = 1; i <= 6; i++) { const d = f.len * i / 6, j = rnd(-10, 10) * u; ctx.lineTo(f.x + Math.cos(f.a) * d - Math.sin(f.a) * j, f.y + Math.sin(f.a) * d + Math.cos(f.a) * j); }
        ctx.stroke();
      }
    }
    for (let i = fx.length - 1; i >= 0; i--) if (fx[i].t >= fx[i].life) fx.splice(i, 1);
    ctx.restore();
  }
  // "MAG LOCKED" tag that pops next to the well after a seat
  function drawLabel(ctx, dt, u, ammo, mag, col) {
    if (labelT <= 0) return;
    labelT = Math.max(0, labelT - dt * 1.25);
    const a = Math.min(1, labelT * 3), k = 1 - labelT;
    const x = wellS.x - 40 * u, y = wellS.y - 26 * u, tx = x - 70 * u - k * 10 * u, ty = y - 40 * u;
    ctx.save();
    ctx.globalAlpha = a;
    const c = `rgb(${col.map(v => Math.round(v * 255)).join(',')})`;
    ctx.strokeStyle = c; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(wellS.x, wellS.y); ctx.lineTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.font = `700 ${Math.round(15 * u)}px ${COND}`; ctx.textAlign = 'right'; ctx.fillStyle = c;
    ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 4;
    ctx.fillText(cur.lockTxt, tx, ty - 4 * u);
    ctx.font = `600 ${Math.round(11 * u)}px ${COND}`; ctx.fillStyle = '#fff';
    ctx.fillText(`CELL ${String(ammo).padStart(2, '0')}/${mag}  ·  SYNC OK`, tx, ty + 10 * u);
    ctx.restore();
  }

  setKind('rifle');
  if (window.__gunExpose) window.__gun3 = { scene, M, hands, weapons, renderer };

  const out = { muzzle: { x: 0, y: 0, s: 1 }, kind: () => kind, scope: () => cur.ads === 'scope' };
  let lastScr = 0, size = [0, 0, 0], quality = 2, slowT = 0, ema = 1 / 60;
  const v3 = new THREE.Vector3();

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

  function draw(ctx, Wd, Hd, s) {
    const nowMs = performance.now();
    const dt = s.dt ?? Math.min(0.05, (nowMs - lastNow) / 1000); lastNow = nowMs;
    // adaptive quality: drop bloom, then shadows, then resolution when frames get slow
    ema = lerp(ema, dt, 0.05);
    if (s.dt === undefined || !window.__gunNoAdapt) {
      if (ema > 1 / 38 && quality > 0) { slowT += dt; if (slowT > 2.5) { quality--; slowT = 0; size = [0, 0, 0]; } } else slowT = Math.max(0, slowT - dt);
    }
    const dpr = Math.min(ctx.getTransform().a || 1, quality > 0 ? 2 : 1.25);
    if (size[0] !== Wd || size[1] !== Hd || size[2] !== dpr) {
      size = [Wd, Hd, dpr];
      renderer.setPixelRatio(dpr); renderer.setSize(Wd, Hd, false);
      cam.aspect = Wd / Hd;
      cam.fov = Wd < Hd ? 58 : 46;
      cam.updateProjectionMatrix();
      key.castShadow = quality >= 1;
    }
    const u = Math.min(Wd, Hd) / 400;
    // ---- lighting follows the camera image
    if (s.env && nowMs - envAt > (envOk ? 2000 : 300)) { envAt = nowMs; sampleEnv(s.env); }
    const kL = 1 - Math.exp(-dt * 2.5);
    lit.lum = lerp(lit.lum, litT.lum, kL); lit.top.lerp(litT.top, kL); lit.avg.lerp(litT.avg, kL); lit.bot.lerp(litT.bot, kL);
    if (envOk) {
      scene.environmentIntensity = lerp(0.75, 1.0, clamp(1 - lit.lum * 1.6, 0, 1));
      key.intensity = lerp(1.1, 4.0, clamp(lit.lum * 1.5, 0, 1));
      key.color.copy(lit.top).lerp(new THREE.Color(1, 0.97, 0.92), 0.4);
      hemi.color.copy(lit.top); hemi.groundColor.copy(lit.bot); hemi.intensity = 0.15;
      rim.color.copy(lit.avg); rim.intensity = lerp(0.4, 1.0, lit.lum);
    }

    const TU = window.__gunTune;
    if (TU) {
      if (TU.tm) renderer.toneMapping = THREE[TU.tm + 'ToneMapping'];
      if (TU.exp) renderer.toneMappingExposure = TU.exp;
      if (TU.env !== undefined) scene.environmentIntensity = TU.env;
      if (TU.key !== undefined) key.intensity = TU.key;
      if (TU.cc !== undefined) for (const m of [M.armor, M.armorDS, M.armor2, M.white, M.orange]) { m.clearcoat = TU.cc; m.clearcoatRoughness = TU.ccr ?? m.clearcoatRoughness; }
    }
    const land = Wd > Hd * 1.1;
    const rl = s.rl ?? -1, reloading = rl >= 0;
    const a = s.aim;
    // ---- pose
    const hip = land ? cur.hipLand : cur.hip;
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
    const hr = cur.hipRot;
    rx = lerp(hr[0], 0, a) + s.recoil * cur.kick[1] + s.swayY * 0.02;
    ry = lerp(hr[1], 0, a) + s.swayX * 0.03;
    rz = lerp(hr[2], 0, a);
    // ---- weapon-specific moving parts (pump, drum, charge glow, missile tubes)
    const mag0 = s.mag || 30, ammo0 = s.ammo ?? mag0;
    st.dead = reloading ? rl >= RL.eject && rl < RL.seat : ammo0 === 0 && !s.od;
    st.reloading = reloading; st.dt = dt; st.jitter = 0; st.tilt = 0; st.handOff.set(0, 0, 0);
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
    R.spin = 0; R.sy = 0; R.srx = 0;
    if (reloading) {
      const p = rl, RP = cur.rlPose;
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
      cur.reload(p, R);
      px += R.x; py += R.y; pz += R.z; rx += R.rx; ry += R.ry; rz += R.rz;
      L.position.set(R.hx, R.hy, R.hz); L.rotation.set(0, 0, R.hrz);
      cur.mag.visible = !cur.loader && !(p >= RL.eject && p < RL.seat);
      cur.spare.visible = p >= RL.fetch + 0.02 && p < RL.seat;
      cur.spare.position.copy(cur.mag.position).sub(cur.seat); cur.spare.position.y += R.sy;
      cur.spare.rotation.copy(cur.mag.rotation); cur.spare.rotation.x += R.srx;
    } else {
      L.position.copy(cur.fore.pos).add(st.handOff); L.rotation.set(0, 0, 0);
      cur.mag.visible = !cur.loader; cur.spare.visible = false;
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
    glowL.color.setRGB(col[0], col[1], col[2]);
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
    cur.group.updateMatrixWorld(true);
    v3.copy(cur.muzzle); cur.group.localToWorld(v3); muzW.copy(v3);
    flashL.position.copy(v3).add(new THREE.Vector3(0.03, 0.04, 0.12));
    flashL.intensity = s.flash * cur.flashI;
    flashL.color.setRGB(...(s.flashRGB || [120, 255, 160]).map(v => v / 255));
    glowL.position.set(rig.position.x - 0.05, rig.position.y + 0.05, rig.position.z - 0.2);
    // magazine well on screen (for 2D effects)
    wellW.copy(cur.mag.position); cur.group.localToWorld(wellW);
    toScreen(wellW, Wd, Hd, wellS);
    fxL.position.copy(wellW).add(vA.set(-0.2, 0.02, 0.2));
    fxL.intensity = Math.max(0, fxL.intensity - dt * 6);

    // ---- shot fired: weapon-specific burst + recoil spring impulse
    scrW = Wd; scrH = Hd; fu = u; dtH = dt; trailT -= dt;
    const c3 = (s.od ? [1, 0.3, 0.4] : cur.glow.map(v => Math.min(1, v * 1.05 + 0.05))).map(v => Math.round(v * 255));
    H.col = c3.join(','); H.hot = c3.map(v => Math.round(lerp(v, 255, 0.6))).join(',');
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
      if (lp < RL.eject && rl >= RL.eject) { if (!cur.loader) ejectMag(u); fxL.color.setRGB(1, 0.55, 0.2); fxL.intensity = 0.3; }
      if (lp < RL.seat && rl >= RL.seat) { seatFx(u, s.od ? [1, 0.3, 0.4] : cur.glow.map(v => Math.min(1, v * 1.05 + 0.05))); fxL.color.setRGB(...cur.glow.map(v => lerp(v, 1, 0.3))); fxL.intensity = 0.45; }
      if (lp < RL.rack && rl >= RL.rack) rackFx(u, Wd, Hd);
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
      if (d.cell.isMeshBasicMaterial) d.cell.color.setRGB(lerp(1.4, 0.25, k), lerp(0.6, 0.03, k), lerp(0.2, 0.0, k));
      if (d.t < 0.5 && Math.random() < (d.small ? 0.3 : 0.7)) {
        const ps = toScreen(d.o.position, Wd, Hd, { x: 0, y: 0 });
        fx.push({ k: 'smoke', x: ps.x, y: ps.y, vx: rnd(-20, 20) * u, vy: rnd(-60, -20) * u, r: rnd(8, 16) * u * (1 + d.t * 3), t: 0, life: rnd(0.4, 0.7) });
        if (Math.random() < 0.5) fx.push({ k: 'spark', x: ps.x, y: ps.y, vx: rnd(-150, 150) * u, vy: rnd(-150, 50) * u, t: 0, life: 0.25, c: '255,170,80', w: 1.5 });
      }
      if (d.t > (d.small ? 0.9 : 1.4) || d.o.position.z > -0.02) { scene.remove(d.o); d.cell.dispose(); debris.splice(i, 1); }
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
    const doBloom = quality >= 2 && !hidden;
    if (hidden) renderer.clear();
    else {
      if (doBloom) bloomPass(Wd, Hd, dpr);
      renderer.shadowMap.needsUpdate = key.castShadow;
      renderer.render(scene, cam);
    }
    // project the muzzle for tracers/flash
    v3.project(cam);
    out.muzzle.x = (v3.x * 0.5 + 0.5) * Wd;
    out.muzzle.y = (-v3.y * 0.5 + 0.5) * Hd;
    out.muzzle.s = Math.min(Wd, Hd) / 600 * cur.muzS;
    if (cur.ads === 'scope' && a > 0.7) { out.muzzle.x = Wd * 0.62; out.muzzle.y = Hd * 1.02; }
    if (!hidden) {
      ctx.drawImage(renderer.domElement, 0, 0, Wd, Hd);
      if (doBloom) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.85 + surge * 0.6; ctx.drawImage(bloomB, 0, 0, Wd, Hd);
        ctx.globalAlpha = 0.45; ctx.drawImage(bloomA, 0, 0, Wd, Hd);
        ctx.restore();
      }
    }
    drawFx(ctx, dt, u);
    drawLabel(ctx, dt, u, ammo, mag, s.od ? [1, 0.3, 0.4] : cur.glow.map(v => Math.min(1, v * 1.05 + 0.05)));
  }

  return { draw, out, setKind, is3d: true, RL };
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
