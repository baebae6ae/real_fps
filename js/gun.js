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

// reload timeline (fractions of the reload time) — shared with main.js for sounds / ammo
export const RL = { eject: 0.13, fetch: 0.27, seat: 0.55, rack: 0.68, ready: 0.86 };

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
  // shroud + barrel
  mesh(cylAt(0.024, 0.022, 0.12, 0, 0.012, 0.62, 6), M.mid, g);
  for (let i = 0; i < 4; i++) mesh(cylAt(0.026, 0.026, 0.008, 0, 0.012, 0.58 + i * 0.03, 6), M.black, g);
  mesh(cylAt(0.014, 0.014, 0.14, 0, 0.012, 0.73, 6), M.metal, g);
  for (let i = 0; i < 5; i++) mesh(cylAt(0.019, 0.019, 0.006, 0, 0.012, 0.68 + i * 0.022, 6), M.dark, g);
  mesh(boxAt(0.006, 0.022, 0.012, 0, 0.034, 0.77), M.orange, g);
  // muzzle: cross-port brake
  const MU = 0.81;
  mesh(boxAt(0.04, 0.04, 0.05, 0, 0.012, MU), M.dark, g);
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) mesh(boxAt(dx ? 0.004 : 0.012, dy ? 0.004 : 0.012, 0.03, dx * 0.0205, 0.012 + dy * 0.0205, MU), M.glowHot, g);
  mesh(boxAt(0.044, 0.044, 0.008, 0, 0.012, MU + 0.022), M.orange, g);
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
  // long fluted barrel shroud (square) + barrel + big brake
  mesh(boxAt(0.034, 0.034, 0.36, 0, 0.012, 0.82), M.white, g);
  for (let i = 0; i < 5; i++) mesh(boxAt(0.038, 0.006, 0.05, 0, 0.026, 0.68 + i * 0.065), M.black, g);
  mesh(boxAt(0.0025, 0.004, 0.34, -0.0185, 0.0, 0.82), M.glow, g);
  mesh(cylAt(0.012, 0.011, 0.24, 0, 0.012, 1.11), M.metal, g);
  const MU = 1.27;
  mesh(boxAt(0.05, 0.044, 0.1, 0, 0.012, MU), M.dark, g);
  for (let i = 0; i < 4; i++) mesh(boxAt(0.054, 0.03, 0.012, 0, 0.012, MU - 0.036 + i * 0.024), M.black, g);
  mesh(boxAt(0.056, 0.006, 0.1, 0, 0.036, MU), M.orange, g);
  mesh(boxAt(0.03, 0.03, 0.006, 0, 0.012, MU + 0.052), M.glowHot, g);
  // offset front sight post
  mesh(boxAt(0.006, 0.03, 0.012, -0.012, 0.045, 0.96), M.orange, g);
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
  decal(T.sniperB, 0.2, 0.026, -0.0175, 0.012, 0.82, -1, g);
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
  };

  const hands = buildHands(M);
  bake(hands.R); bake(hands.L);
  const weapons = { rifle: buildRifle(M, T), sniper: buildSniper(M, T) };
  for (const w of Object.values(weapons)) {
    bake(w.group); bake(w.mag);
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
    kind = k in weapons ? k : 'rifle';
    if (cur) rig.remove(cur.group);
    cur = weapons[kind];
    rig.add(cur.group);
    // hands follow this weapon's grip points
    cur.group.add(hands.R); cur.group.add(hands.L);
    hands.R.position.copy(cur.grip.pos); hands.R.rotation.set(cur.grip.rot, 0, 0);
    hands.L.position.copy(cur.fore.pos); hands.L.rotation.set(0, 0, 0);
    for (const w of Object.values(weapons)) hands.L.remove(w.spare);
    hands.L.add(cur.spare);
    lastP = -1;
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
  const glowMats = new Set([M.glow, M.glowHot, M.cell, M.cellFull, M.screen, M.reticle]);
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
      fx.push({ k: 'spark', x: mu.x, y: mu.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80 * u, t: 0, life: rnd(0.15, 0.4), c: '200,255,220', w: rnd(1, 2), g: 0.2 });
    }
    for (let i = 0; i < 6; i++) fx.push({ k: 'smoke', x: mu.x, y: mu.y, vx: dx / l * rnd(40, 120) * u, vy: rnd(-140, -60) * u, r: rnd(10, 22) * u, t: 0, life: rnd(0.5, 0.9) });
    fx.push({ k: 'flash', x: mu.x, y: mu.y, r: 70 * u, t: 0, life: 0.12, c: '180,255,200' });
  }
  function drawFx(ctx, dt, u) {
    if (!fx.length && !labelT) return;
    ctx.save();
    for (const f of fx) {
      f.t += dt;
      const k = f.t / f.life;
      if (f.k === 'smoke') {
        const x = f.x + f.vx * f.t, y = f.y + f.vy * f.t, r = f.r * (1 + k * 2.2);
        ctx.globalCompositeOperation = 'source-over';
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(215,218,228,${0.32 * (1 - k)})`); g.addColorStop(1, 'rgba(215,218,228,0)');
        ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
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
    ctx.fillText('MAG LOCKED', tx, ty - 4 * u);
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
    const lbl = s.od ? 'LIMIT' : rl >= 0 ? (rl < RL.seat ? 'RELOAD' : 'LOCKED') : ammo === 0 ? 'EMPTY' : kind === 'sniper' ? ((s.ready ?? 1) < 1 ? 'CHARGE' : 'READY') : low ? 'LOW' : 'PULSE';
    if (!(rl >= 0 && rl < RL.seat && Math.sin(s.t * 20) < 0)) c.fillText(lbl, 10, 30);
    c.textAlign = 'right'; c.fillText(s.od ? '∞' : String(ammo).padStart(2, '0') + '/' + mag, w - 10, 30); c.textAlign = 'left';
    const n = Math.min(mag, 15);
    for (let i = 0; i < n; i++) {
      const on = s.od || i / n < ammo / mag;
      c.fillStyle = on ? (s.od ? '#ff3050' : low ? '#ffb21a' : '#8cff3a') : '#14201a';
      c.fillRect(10 + i * (236 / n), 48, 236 / n - 4, 34);
    }
    if (rl >= 0) { c.fillStyle = '#fff'; c.fillRect(10, 88, 236 * Math.min(1, rl / RL.ready), 4); }
    c.fillStyle = 'rgba(140,255,58,.6)'; c.font = `500 16px ${COND}`; c.fillText(kind === 'sniper' ? 'LX-09 · POSITRON' : 'HX-02 · EM-PULSE', 10, 108);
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
    pz += s.recoil * (kind === 'sniper' ? 0.06 : 0.035);
    const hr = cur.hipRot;
    rx = lerp(hr[0], 0, a) + s.recoil * (kind === 'sniper' ? 0.16 : 0.07) + s.swayY * 0.02;
    ry = lerp(hr[1], 0, a) + s.swayX * 0.03;
    rz = lerp(hr[2], 0, a);
    // ---- reload choreography: cant the gun, magazine blows out, hand slams a fresh one in, rack, settle
    const L = hands.L;
    if (reloading) {
      const p = rl;
      const c = smooth(0, 0.12, p) * (1 - smooth(0.7, 0.92, p));
      const e = spike(p, RL.eject, 0.035), st = spike(p, RL.seat, 0.045), rk = spike(p, RL.rack, 0.05);
      const fumble = p > RL.eject && p < RL.seat ? Math.sin(p * 90) * 0.003 : 0;
      const RP = cur.rlPose;
      px += RP.x * c + fumble; py += RP.y * c + 0.012 * e + 0.03 * st; pz += RP.z * c + 0.05 * rk;
      rx += RP.rx * c + 0.05 * e - 0.07 * st + 0.16 * rk;
      ry += RP.ry * c;
      rz += RP.rz * c + 0.14 * st;
      // left hand path (gun space)
      const F = cur.fore.pos, S = cur.seat;
      const OFF = vA.set(F.x - 0.12, F.y - 0.36, F.z + 0.26);
      const S2x = S.x, S2y = S.y - 0.07, S2z = S.z + 0.025;
      let hx, hy, hz, hrz = 0;
      if (p < 0.08) { hx = F.x; hy = F.y; hz = F.z; }
      else if (p < RL.fetch) { const t = easeIn((p - 0.08) / (RL.fetch - 0.08)); hx = lerp(F.x, OFF.x, t); hy = lerp(F.y, OFF.y, t); hz = lerp(F.z, OFF.z, t); hrz = -0.5 * t; }
      else if (p < 0.31) { hx = OFF.x; hy = OFF.y; hz = OFF.z; hrz = -0.5; }
      else if (p < 0.5) { const t = easeOut((p - 0.31) / 0.19); hx = lerp(OFF.x, S2x, t); hy = lerp(OFF.y, S2y, t); hz = lerp(OFF.z, S2z, t); hrz = lerp(-0.5, 0, t); }
      else if (p < RL.seat) { const t = easeIn((p - 0.5) / (RL.seat - 0.5)); hx = lerp(S2x, S.x, t); hy = lerp(S2y, S.y, t); hz = lerp(S2z, S.z, t); }
      else if (p < 0.6) { hx = S.x; hy = S.y - 0.004 * st; hz = S.z; }
      else if (p < 0.8) { const t = easeInOut((p - 0.6) / 0.2); hx = lerp(S.x, F.x, t); hy = lerp(S.y, F.y, t) - Math.sin(t * PI) * 0.05; hz = lerp(S.z, F.z, t); }
      else { hx = F.x; hy = F.y; hz = F.z; }
      L.position.set(hx, hy, hz); L.rotation.set(0, 0, hrz);
      cur.mag.visible = !(p >= RL.eject && p < RL.seat);
      cur.spare.visible = p >= RL.fetch + 0.02 && p < RL.seat;
    } else {
      L.position.copy(cur.fore.pos); L.rotation.set(0, 0, 0);
      cur.mag.visible = true; cur.spare.visible = false;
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
    let col = s.od ? [1, 0.18, 0.25] : [0.55, 1, 0.3];
    const flick = Math.random() < 0.15 ? 0.05 : 0.22;
    col = col.map((v, i) => lerp(v, [flick, 0.02, 0.03][i], emptyGlow));
    const pulse = 0.8 + 0.2 * Math.sin(s.t * 6);
    const sg = surge * surge;
    const gc = col.map(v => lerp(v * pulse, 1.6, sg));
    M.glow.color.setRGB(gc[0], gc[1], gc[2]);
    M.glowHot.color.setRGB(lerp(col[0], 1, 0.5 + s.flash * 0.5), lerp(col[1], 1, 0.5 + s.flash * 0.5), lerp(col[2], 1, 0.5 + s.flash * 0.5));
    // the magazine's cell window shows remaining charge
    const fr = s.od ? 1 : reloading && rl >= RL.seat ? 1 : ammo / mag;
    const cc = s.od ? [1, 0.2, 0.3] : fr > 0.25 ? [0.55, 1, 0.3] : [1, 0.6, 0.1];
    M.cell.color.setRGB(...cc.map(v => lerp(0.03, v, Math.max(0.08, fr)) * (1 + sg)));
    M.cellFull.color.setRGB(...(s.od ? [1, 0.2, 0.3] : [0.55, 1, 0.3]).map(v => v * (0.85 + 0.15 * pulse)));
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
    flashL.intensity = s.flash * (kind === 'sniper' ? 4 : 2.2);
    flashL.color.setRGB(...(s.flashRGB || [120, 255, 160]).map(v => v / 255));
    glowL.position.set(rig.position.x - 0.05, rig.position.y + 0.05, rig.position.z - 0.2);
    // magazine well on screen (for 2D effects)
    wellW.copy(cur.mag.position); cur.group.localToWorld(wellW);
    toScreen(wellW, Wd, Hd, wellS);
    fxL.position.copy(wellW).add(vA.set(-0.2, 0.02, 0.2));
    fxL.intensity = Math.max(0, fxL.intensity - dt * 6);

    // reload events (edge-triggered so skipped frames still fire them)
    if (reloading) {
      const lp = lastP < 0 ? 0 : lastP;
      if (lp < RL.eject && rl >= RL.eject) { ejectMag(u); fxL.color.setRGB(1, 0.55, 0.2); fxL.intensity = 0.3; }
      if (lp < RL.seat && rl >= RL.seat) { seatFx(u, s.od ? [1, 0.3, 0.4] : [0.55, 1, 0.35]); fxL.color.setRGB(0.6, 1, 0.7); fxL.intensity = 0.45; }
      if (lp < RL.rack && rl >= RL.rack) rackFx(u, Wd, Hd);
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
      d.cell.color.setRGB(lerp(1.4, 0.25, k), lerp(0.6, 0.03, k), lerp(0.2, 0.0, k));
      if (d.t < 0.5 && Math.random() < 0.7) {
        const ps = toScreen(d.o.position, Wd, Hd, { x: 0, y: 0 });
        fx.push({ k: 'smoke', x: ps.x, y: ps.y, vx: rnd(-20, 20) * u, vy: rnd(-60, -20) * u, r: rnd(8, 16) * u * (1 + d.t * 3), t: 0, life: rnd(0.4, 0.7) });
        if (Math.random() < 0.5) fx.push({ k: 'spark', x: ps.x, y: ps.y, vx: rnd(-150, 150) * u, vy: rnd(-150, 50) * u, t: 0, life: 0.25, c: '255,170,80', w: 1.5 });
      }
      if (d.t > 1.4 || d.o.position.z > -0.02) { scene.remove(d.o); d.cell.dispose(); debris.splice(i, 1); }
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
    out.muzzle.s = Math.min(Wd, Hd) / 600 * (kind === 'sniper' ? 1.3 : 1);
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
    drawLabel(ctx, dt, u, ammo, mag, s.od ? [1, 0.3, 0.4] : [0.55, 1, 0.35]);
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
