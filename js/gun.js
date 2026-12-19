// Procedural first-person plasma carbine — a tiny flat-shaded 3D renderer for the weapon and gloved hands.
// Camera space: x right, y up, z forward (into the screen). Units ≈ metres.

const V = (x, y, z) => ({ x, y, z });
const sub = (a, b) => V(a.x - b.x, a.y - b.y, a.z - b.z);
const add = (a, b) => V(a.x + b.x, a.y + b.y, a.z + b.z);
const mul = (a, s) => V(a.x * s, a.y * s, a.z * s);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const norm = a => { const l = Math.hypot(a.x, a.y, a.z) || 1; return V(a.x / l, a.y / l, a.z / l); };
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const FACES = [[0, 2, 6, 4], [1, 5, 7, 3], [0, 4, 5, 1], [2, 3, 7, 6], [0, 1, 3, 2], [4, 6, 7, 5]];

function buildPart(p0, p1, w0, h0, w1, h1, color, opt = {}) {
  p0 = V(...p0); p1 = V(...p1);
  const fwd = norm(sub(p1, p0));
  const upG = Math.abs(fwd.y) > 0.95 ? V(0, 0, 1) : V(0, 1, 0);
  const right = norm(cross(upG, fwd));
  const up = cross(fwd, right);
  const verts = [];
  for (let i = 0; i < 8; i++) {
    const end = i & 4 ? p1 : p0;
    const w = (i & 4 ? w1 : w0) / 2, h = (i & 4 ? h1 : h0) / 2;
    verts.push(add(add(end, mul(right, i & 1 ? w : -w)), mul(up, i & 2 ? h : -h)));
  }
  return { verts, center: mul(add(p0, p1), 0.5), rgb: hex(color), emissive: !!opt.emissive, name: opt.name };
}

// ---------- model ----------
const P = [];
const box = (x0, x1, y0, y1, z0, z1, c, o) =>
  P.push(buildPart([(x0 + x1) / 2, (y0 + y1) / 2, z0], [(x0 + x1) / 2, (y0 + y1) / 2, z1], x1 - x0, y1 - y0, x1 - x0, y1 - y0, c, o));
const taper = (x0, x1, y0, y1, z0, z1, s, c, o) =>
  P.push(buildPart([(x0 + x1) / 2, (y0 + y1) / 2, z0], [(x0 + x1) / 2, (y0 + y1) / 2, z1], x1 - x0, y1 - y0, (x1 - x0) * s, (y1 - y0) * s, c, o));
const seg = (a, b, w0, h0, w1, h1, c, o) => P.push(buildPart(a, b, w0, h0, w1, h1, c, o));

// right arm + glove on the grip
seg([0.06, -0.34, 0.02], [0.0, -0.11, 0.27], 0.11, 0.1, 0.085, 0.075, '#1b1c22');
seg([0.05, -0.30, 0.06], [0.0, -0.13, 0.22], 0.06, 0.106, 0.05, 0.08, '#4a2585');          // armour plate
seg([0.0, -0.13, 0.24], [0.0, -0.05, 0.36], 0.095, 0.08, 0.085, 0.07, '#121216');            // fist
seg([-0.03, -0.09, 0.30], [-0.045, -0.04, 0.37], 0.03, 0.03, 0.026, 0.026, '#18181d');      // thumb
box(-0.045, 0.045, -0.06, -0.035, 0.32, 0.37, '#26262e');                                     // knuckle guard
// left arm + glove supporting the shroud
seg([-0.30, -0.34, 0.12], [-0.04, -0.085, 0.60], 0.11, 0.1, 0.085, 0.075, '#1b1c22');
seg([-0.27, -0.30, 0.16], [-0.06, -0.10, 0.56], 0.04, 0.104, 0.035, 0.079, '#3a1f6a');
seg([-0.05, -0.09, 0.58], [0.0, -0.055, 0.72], 0.1, 0.06, 0.09, 0.05, '#121216');
box(-0.05, 0.05, -0.04, -0.025, 0.62, 0.70, '#26262e');
// weapon body
box(-0.02, 0.02, -0.11, -0.04, 0.27, 0.33, '#1d1e25');                                        // grip
taper(-0.042, 0.042, -0.045, 0.045, 0.24, 0.62, 0.9, '#2b2d37', { name: 'recv' });                              // receiver
taper(-0.032, 0.032, 0.045, 0.062, 0.26, 0.60, 0.9, '#3d2370');                                // top cover
box(-0.012, 0.012, 0.062, 0.074, 0.29, 0.64, '#101014');                                       // rail
box(-0.02, -0.005, 0.074, 0.09, 0.30, 0.322, '#0c0c0f');                                       // rear sight L
box(0.005, 0.02, 0.074, 0.09, 0.30, 0.322, '#0c0c0f');                                         // rear sight R
box(0.042, 0.05, -0.025, 0.03, 0.32, 0.56, '#4a2585');                                         // side armour R
box(-0.05, -0.042, -0.025, 0.03, 0.32, 0.56, '#4a2585');                                       // side armour L
box(-0.026, 0.026, -0.13, -0.045, 0.42, 0.52, '#23242c');                                      // power cell
taper(-0.032, 0.032, -0.022, 0.042, 0.60, 0.99, 0.85, '#3a2068');                              // barrel shroud
box(-0.006, 0.006, 0.03, 0.044, 0.62, 0.95, '#111115');                                        // shroud spine
box(-0.0045, 0.0045, 0.036, 0.068, 0.90, 0.915, '#ff8a1c', { emissive: true });                // front sight (fluo)
taper(-0.022, 0.022, -0.012, 0.034, 0.99, 1.05, 0.9, '#17171c');                              // muzzle brake

const MODEL = P;
const MUZZLE = V(0, 0.011, 1.06);
const PIVOT = V(0, -0.06, 0.32);
const COILS = [0.66, 0.73, 0.80, 0.87];
const ENERGY_LINES = [
  [V(0.051, 0.002, 0.33), V(0.051, 0.002, 0.55)],
  [V(-0.051, 0.002, 0.33), V(-0.051, 0.002, 0.55)],
  [V(0.028, 0.03, 0.62), V(0.024, 0.027, 0.97)],
  [V(-0.028, 0.03, 0.62), V(-0.024, 0.027, 0.97)],
];
const LIGHT = norm(V(-0.35, 0.9, -0.35));

export function createGun() {
  const tmp = MODEL.map(p => ({ ...p, tv: p.verts.map(() => V(0, 0, 0)), sv: p.verts.map(() => ({ x: 0, y: 0 })) }));
  const faces = [];
  const out = { muzzle: { x: 0, y: 0, s: 1 }, sight: { x: 0, y: 0 } };

  function transformFactory(s, W, H) {
    const f = Math.min(W, H) * 1.9;
    const cx = W / 2, cy = H / 2;
    // hip → ADS blend
    const a = s.aim;
    const land = W > H * 1.1;
    const ox = (land ? 0.12 : 0.085) * (1 - a) + s.swayX * 0.02;
    const oy = (land ? -0.135 : -0.17) * (1 - a) + -0.08 * a + s.swayY * 0.012 + s.recoil * 0.012 + Math.sin(s.t * 1.6) * 0.0025 * (1 - a);
    const oz = 0.3 - 0.05 * s.recoil - a * 0.04;
    const pitch = s.recoil * 0.09 + s.swayY * 0.03;
    const yaw = -s.swayX * 0.04 + (1 - a) * -0.13;
    const roll = s.swayX * 0.05 + (1 - a) * 0.05 + s.recoil * 0.02 * Math.sin(s.t * 40);
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cyw = Math.cos(yaw), syw = Math.sin(yaw), cr = Math.cos(roll), sr = Math.sin(roll);
    const T = (v, o) => {
      let x = v.x - PIVOT.x, y = v.y - PIVOT.y, z = v.z - PIVOT.z;
      // pitch (around x): positive raises the muzzle
      let y1 = y * cp + z * sp, z1 = -y * sp + z * cp; y = y1; z = z1;
      // yaw (around y)
      let x1 = x * cyw + z * syw; z1 = -x * syw + z * cyw; x = x1; z = z1;
      // roll (around z)
      x1 = x * cr - y * sr; y1 = x * sr + y * cr; x = x1; y = y1;
      o.x = x + PIVOT.x + ox; o.y = y + PIVOT.y + oy; o.z = z + PIVOT.z + oz;
      return o;
    };
    const Pj = (v, o) => { const z = Math.max(0.03, v.z); o.x = cx + f * v.x / z; o.y = cy - f * v.y / z; return o; };
    return { T, Pj, f };
  }

  function draw(ctx, W, H, s) {
    const { T, Pj, f } = transformFactory(s, W, H);
    faces.length = 0;
    const mzW = T(MUZZLE, V(0, 0, 0));
    const flash = s.flash;

    for (const p of tmp) {
      for (let i = 0; i < 8; i++) { T(p.verts[i], p.tv[i]); Pj(p.tv[i], p.sv[i]); }
      const c = T(p.center, V(0, 0, 0));
      for (const fi of FACES) {
        const a = p.tv[fi[0]], b = p.tv[fi[1]], d = p.tv[fi[3]];
        let n = norm(cross(sub(b, a), sub(d, a)));
        const fc = mul(add(add(p.tv[fi[0]], p.tv[fi[1]]), add(p.tv[fi[2]], p.tv[fi[3]])), 0.25);
        if (dot(n, sub(fc, c)) < 0) n = mul(n, -1);
        if (dot(n, fc) >= 0) continue; // back-facing
        let br;
        if (p.emissive) br = 1.25;
        else {
          br = 0.28 + 0.62 * Math.max(0, dot(n, LIGHT));
          br += 0.35 * Math.pow(Math.max(0, dot(n, LIGHT)), 12);
          if (flash > 0) {
            const toM = sub(mzW, fc), dist = Math.hypot(toM.x, toM.y, toM.z);
            br += flash * 1.6 * Math.max(0, dot(n, norm(toM))) / (1 + dist * dist * 18);
          }
        }
        faces.push({ p, fi, z: fc.z, br, n });
      }
    }
    faces.sort((a, b) => b.z - a.z);

    const fr = s.od ? [255, 60, 60] : s.flashRGB;
    for (const F of faces) {
      const sv = F.p.sv, rgb = F.p.rgb;
      let r = rgb[0] * F.br, g = rgb[1] * F.br, b = rgb[2] * F.br;
      if (flash > 0 && !F.p.emissive) { const k = flash * 0.25 * Math.max(0, F.br - 0.3); r += fr[0] * k; g += fr[1] * k; b += fr[2] * k; }
      const v0 = sv[F.fi[0]], v2 = sv[F.fi[2]];
      const grd = ctx.createLinearGradient(v0.x, v0.y, v2.x, v2.y);
      grd.addColorStop(0, `rgb(${r * 0.78 | 0},${g * 0.78 | 0},${b * 0.78 | 0})`);
      grd.addColorStop(0.55, `rgb(${r | 0},${g | 0},${b | 0})`);
      grd.addColorStop(1, `rgb(${Math.min(255, r * 1.25 + 8) | 0},${Math.min(255, g * 1.25 + 8) | 0},${Math.min(255, b * 1.25 + 10) | 0})`);
      ctx.fillStyle = F.p.emissive ? `rgb(${r | 0},${g | 0},${b | 0})` : grd;
      ctx.beginPath();
      ctx.moveTo(sv[F.fi[0]].x, sv[F.fi[0]].y);
      for (let k = 1; k < 4; k++) ctx.lineTo(sv[F.fi[k]].x, sv[F.fi[k]].y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${0.05 + 0.1 * Math.min(1, F.br)})`;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // rear display on the receiver: energy bars
    {
      const recv = tmp.find(p => p.name === 'recv');
      const q = [recv.sv[0], recv.sv[1], recv.sv[3], recv.sv[2]]; // back face (bl, br, tr, tl)
      const qp = (u, v) => {
        const x0 = q[0].x + (q[1].x - q[0].x) * u, y0 = q[0].y + (q[1].y - q[0].y) * u;
        const x1 = q[3].x + (q[2].x - q[3].x) * u, y1 = q[3].y + (q[2].y - q[3].y) * u;
        return [x0 + (x1 - x0) * v, y0 + (y1 - y0) * v];
      };
      const bars = 8, filled = Math.ceil((1 - s.heat) * bars);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < bars; i++) {
        const u0 = 0.18 + i * 0.08, u1 = u0 + 0.055;
        const on = i < filled;
        const col = s.overheated ? (Math.sin(s.t * 30) > 0 ? '255,40,60' : '80,0,10') : s.od ? '255,70,70' : i >= bars - 2 ? '255,140,30' : '80,255,120';
        ctx.fillStyle = `rgba(${col},${on ? 0.9 : 0.12})`;
        const a = qp(u0, 0.3), b = qp(u1, 0.3), c = qp(u1, 0.7), d = qp(u0, 0.7);
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    // energy lines & coils (additive glow)
    const heat = s.heat;
    const er = s.od ? 255 : heat < 0.5 ? 140 + heat * 230 : 255;
    const eg = s.od ? 40 : heat < 0.5 ? 255 - heat * 120 : 195 - (heat - 0.5) * 360;
    const eb = s.od ? 60 : heat < 0.5 ? 58 : 30;
    const pulse = s.overheated ? (Math.sin(s.t * 28) * 0.5 + 0.5) : 0.75 + 0.25 * Math.sin(s.t * 6);
    const ecol = `${er | 0},${Math.max(0, eg) | 0},${eb | 0}`;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const pa = { x: 0, y: 0 }, pb = { x: 0, y: 0 };
    for (const [a, b] of ENERGY_LINES) {
      const A = Pj(T(a, V(0, 0, 0)), pa), B = Pj(T(b, V(0, 0, 0)), pb);
      const w = f / 600;
      ctx.strokeStyle = `rgba(${ecol},${0.22 * pulse})`; ctx.lineWidth = 9 * w;
      ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
      ctx.strokeStyle = `rgba(${ecol},${0.95 * pulse})`; ctx.lineWidth = 2.2 * w;
      ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
    }
    const rr = 0.037, N = 16, ca = 1 - s.aim * 0.75;
    for (let ci = 0; ci < COILS.length; ci++) {
      const z = COILS[ci];
      const lit = (0.55 + 0.45 * Math.sin(s.t * 9 - ci * 1.3 + s.heat * 6)) * ca;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const an = (i / N) * Math.PI * 2;
        const v = T(V(Math.cos(an) * rr * (1 - ci * 0.04), 0.011 + Math.sin(an) * rr * 0.9 * (1 - ci * 0.04), z), V(0, 0, 0));
        Pj(v, pa);
        i ? ctx.lineTo(pa.x, pa.y) : ctx.moveTo(pa.x, pa.y);
      }
      const w = f / 600;
      ctx.strokeStyle = `rgba(${ecol},${0.22 * lit * pulse})`; ctx.lineWidth = 6 * w; ctx.stroke();
      ctx.strokeStyle = `rgba(${ecol},${0.9 * lit * pulse})`; ctx.lineWidth = 1.4 * w; ctx.stroke();
    }
    // front-sight glow
    const fs = Pj(T(V(0, 0.07, 0.907), V(0, 0, 0)), pa);
    const gr = ctx.createRadialGradient(fs.x, fs.y, 0, fs.x, fs.y, f * 0.03);
    gr.addColorStop(0, 'rgba(255,150,40,.5)'); gr.addColorStop(1, 'rgba(255,120,0,0)');
    ctx.fillStyle = gr; ctx.fillRect(fs.x - f * 0.03, fs.y - f * 0.03, f * 0.06, f * 0.06);
    ctx.globalCompositeOperation = 'source-over';

    Pj(mzW, out.muzzle);
    out.muzzle.s = f / Math.max(0.1, mzW.z) * 0.02;
    return out;
  }

  return { draw, out };
}
