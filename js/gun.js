// First-person weapons, modeled in 3D (three.js) and composited onto the game canvas each frame.
//   rifle  : HX-02 "HORNET"  electromagnetic pulse carbine (bullpup, full auto)
//   sniper : LX-09 "LANCE"   charged positron-style long rifle (semi auto, scope)
// Everything is built from extruded armour profiles + primitives, so there is no model file to download.
import * as THREE from '../lib/three/three.module.min.js';
import { RoomEnvironment } from '../lib/three/RoomEnvironment.js';
import { createGun as createGun2d } from './gun2d.js';

const lerp = (a, b, t) => a + (b - a) * t;
const PI = Math.PI;

// ------------------------------------------------------------------ helpers
const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });

// side profile (u = along the barrel from the butt, v = up) extruded sideways by `w`
function prism(pts, w, bevel = 0.004) {
  const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
  const b = Math.min(bevel, w * 0.3);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, w - b * 2), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -(w - b * 2) / 2);
  g.rotateY(PI / 2);              // u -> -z (forward), extrusion -> x
  g.computeVertexNormals();
  return g;
}
// box positioned in gun space: x (side), v (up), u (along)
function boxAt(w, h, len, x, v, u) {
  const g = new THREE.BoxGeometry(w, h, len);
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
  mesh(prism([[-0.05, 0], [0.05, 0], [0.045, -0.13], [-0.055, -0.125]], 0.05, 0.006), M.armor, mag);
  mesh(boxAt(0.052, 0.012, 0.096, 0, -0.04, 0), M.orange, mag);
  mesh(boxAt(0.052, 0.01, 0.07, 0, -0.112, -0.005), M.dark, mag);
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
    adsDepth: 0.42, ads: 'sight',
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
    ports.push(mesh(hg, M.port, g));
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
  mesh(prism([[-0.035, 0], [0.035, 0], [0.03, -0.08], [-0.035, -0.08]], 0.044, 0.005), M.white, mag);
  mesh(boxAt(0.046, 0.01, 0.07, 0, -0.06, 0), M.orange, mag);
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
    adsDepth: 0.2, ads: 'scope',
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
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;
  const cam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);

  const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x120810, 0.35); scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff4ea, 3.2); key.position.set(-0.5, 1.0, 0.35); scene.add(key);
  const rim = new THREE.DirectionalLight(0xff8a30, 1.6); rim.position.set(0.8, 0.3, -1.0); scene.add(rim);
  const flashL = new THREE.PointLight(0x9dffb0, 0, 1.2, 1.6); scene.add(flashL);
  const glowL = new THREE.PointLight(0x8cff3a, 0.06, 0.4, 2); scene.add(glowL);

  // materials
  const glowM = new THREE.MeshBasicMaterial({ color: 0x8cff3a, toneMapped: false });
  const M = {
    dark: std(0x23252d, 0.75, 0.38),
    mid: std(0x3d414d, 0.8, 0.32),
    black: std(0x0d0e12, 0.5, 0.55),
    metal: std(0x8d93a0, 1.0, 0.22),
    armor: std(0x5b2fb3, 0.35, 0.32),
    armorDS: std(0x5b2fb3, 0.35, 0.32, { side: THREE.DoubleSide }),
    armor2: std(0x8a63e6, 0.3, 0.3),
    white: std(0xe4e0d6, 0.15, 0.42),
    orange: std(0xff7a00, 0.25, 0.4),
    glove: std(0x1b1d29, 0.1, 0.78),
    glow: glowM,
    glowHot: new THREE.MeshBasicMaterial({ color: 0xc8ffd0, toneMapped: false }),
    port: new THREE.MeshBasicMaterial({ color: 0x331a00, toneMapped: false }),
    holo: new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
    reticle: null, screen: null,
    lens: new THREE.MeshStandardMaterial({ color: 0x0b1a2a, metalness: 0.9, roughness: 0.05, emissive: 0x0a3050, emissiveIntensity: 0.6 }),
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
  const weapons = { rifle: buildRifle(M, T), sniper: buildSniper(M, T) };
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
  }
  setKind('rifle');

  const out = { muzzle: { x: 0, y: 0, s: 1 }, kind: () => kind, scope: () => cur.ads === 'scope' };
  let lastScr = 0, size = [0, 0, 0];
  const v3 = new THREE.Vector3();

  function paintScreen(s) {
    const c = scrCanvas.getContext('2d'), w = 256, h = 112;
    c.fillStyle = '#050807'; c.fillRect(0, 0, w, h);
    const heat = s.heat, red = s.od || s.overheated;
    c.font = `700 26px ${COND}`; c.fillStyle = red ? '#ff3050' : '#8cff3a';
    c.fillText(s.od ? 'LIMIT' : s.overheated ? 'OVERHEAT' : kind === 'sniper' ? ((s.ready ?? 1) < 1 ? 'CHARGE' : 'READY') : 'PULSE', 10, 30);
    c.textAlign = 'right'; c.fillText(String(Math.round((1 - heat) * 100)).padStart(3, '0'), w - 10, 30); c.textAlign = 'left';
    for (let i = 0; i < 12; i++) {
      const on = i / 12 < 1 - heat;
      c.fillStyle = on ? (i < 3 ? '#ff7a00' : red ? '#ff3050' : '#8cff3a') : '#14201a';
      c.fillRect(10 + i * 20, 48, 16, 34);
    }
    c.fillStyle = 'rgba(140,255,58,.6)'; c.font = `500 16px ${COND}`; c.fillText(kind === 'sniper' ? 'LX-09 · POSITRON' : 'HX-02 · EM-PULSE', 10, 104);
    scrTex.needsUpdate = true;
  }

  function draw(ctx, Wd, Hd, s) {
    const dpr = Math.min(ctx.getTransform().a || 1, 2);
    if (size[0] !== Wd || size[1] !== Hd || size[2] !== dpr) {
      size = [Wd, Hd, dpr];
      renderer.setPixelRatio(dpr); renderer.setSize(Wd, Hd, false);
      cam.aspect = Wd / Hd;
      cam.fov = Wd < Hd ? 58 : 46;
      cam.updateProjectionMatrix();
    }
    const land = Wd > Hd * 1.1;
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
    const P = window.__gunPose;
    if (P) { px = P.x ?? px; py = P.y ?? py; pz = P.z ?? pz; rx = P.rx ?? rx; ry = P.ry ?? ry; rz = P.rz ?? rz; if (P.fov && cam.fov !== P.fov) { cam.fov = P.fov; cam.updateProjectionMatrix(); } }
    rig.position.set(px, py, pz);
    rig.rotation.set(rx, ry, rz, 'YXZ');

    // ---- energy colour
    const heat = s.heat;
    const col = s.od ? [1, 0.18, 0.25]
      : s.overheated ? (Math.sin(s.t * 30) > 0 ? [1, 0.15, 0.2] : [0.35, 0.03, 0.06])
      : heat < 0.5 ? [lerp(0.5, 1, heat * 2), 1, lerp(0.3, 0.2, heat * 2)] : [1, lerp(0.8, 0.25, (heat - 0.5) * 2), 0.15];
    const pulse = 0.8 + 0.2 * Math.sin(s.t * 6);
    M.glow.color.setRGB(col[0] * pulse, col[1] * pulse, col[2] * pulse);
    M.glowHot.color.setRGB(lerp(col[0], 1, 0.5 + s.flash * 0.5), lerp(col[1], 1, 0.5 + s.flash * 0.5), lerp(col[2], 1, 0.5 + s.flash * 0.5));
    glowL.color.setRGB(col[0], col[1], col[2]);
    if (cur.ports) {
      const c = s.ready ?? 1, full = c >= 1 ? 0.15 * Math.sin(s.t * 8) : 0;
      cur.ports.forEach((p, i) => {
        const k = Math.max(0.12, Math.min(1, c * 6 - i * 0.85)) + full + s.flash;
        p.material = p.material === M.port ? p.material.clone() : p.material;
        p.material.color.setRGB(lerp(0.2, 1, k), lerp(0.1, s.od ? 0.3 : 0.95, k), lerp(0, s.od ? 0.35 : 0.85, k));
      });
    }
    if (cur.reticle) cur.reticle.material.opacity = 0.35 + 0.65 * a;
    // muzzle light
    cur.group.updateMatrixWorld(true); rig.updateMatrixWorld(true);
    v3.copy(cur.muzzle); cur.group.localToWorld(v3);
    flashL.position.copy(v3).add(new THREE.Vector3(0.03, 0.04, 0.12));
    flashL.intensity = s.flash * (kind === 'sniper' ? 4 : 2.2);
    flashL.color.setRGB(...(s.flashRGB || [120, 255, 160]).map(v => v / 255));
    glowL.position.set(rig.position.x - 0.05, rig.position.y + 0.05, rig.position.z - 0.2);
    const now = performance.now();
    if (now - lastScr > 120) { lastScr = now; paintScreen(s); }

    const dbg = window.__gunDebugCam;
    if (dbg) { cam.position.set(...dbg.pos); cam.lookAt(...dbg.look); } else { cam.position.set(0, 0, 0); cam.rotation.set(0, 0, 0); }
    if (cur.ads === 'scope' && a > 0.7) { renderer.clear(); } else renderer.render(scene, cam);
    // project the muzzle for tracers/flash
    v3.project(cam);
    out.muzzle.x = (v3.x * 0.5 + 0.5) * Wd;
    out.muzzle.y = (-v3.y * 0.5 + 0.5) * Hd;
    out.muzzle.s = Math.min(Wd, Hd) / 600 * (kind === 'sniper' ? 1.3 : 1);
    if (cur.ads === 'scope' && a > 0.7) { out.muzzle.x = Wd * 0.62; out.muzzle.y = Hd * 1.02; return; }
    ctx.drawImage(renderer.domElement, 0, 0, Wd, Hd);
  }

  return { draw, out, setKind, is3d: true };
}

function fallback() {
  const g = createGun2d();
  g.setKind = () => {};
  g.out.kind = () => 'rifle';
  g.out.scope = () => false;
  return g;
}
