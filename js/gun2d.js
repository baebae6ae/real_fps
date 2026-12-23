// First-person PX-7 plasma pistol: an illustrated sprite (img/gun.svg) with live glow, display and recoil drawn on top.
const SRC = new URL('../img/gun.svg', import.meta.url).href;
const SW = 600, SH = 640;
const SIGHT = { x: 300, y: 122 };   // top of the front sight post (sprite coords)
const MUZZLE = { x: 300, y: 152 };

const ENERGY = [
  [[227, 262], [276, 174]], [[373, 262], [324, 174]],   // outer plate edges
  [[212, 268], [270, 170]], [[388, 268], [330, 170]],   // chamfers
];
const RAIL_LIGHTS = [[214, 330], [386, 330]];

export function createGun() {
  const img = new Image();
  let loaded = false;
  let cache = null, cacheK = 0;
  img.onload = () => { loaded = true; cacheK = 0; };
  img.src = SRC;
  const out = { muzzle: { x: 0, y: 0, s: 1 } };

  function raster(k) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(SW * k); c.height = Math.ceil(SH * k);
    const x = c.getContext('2d'), w = c.width, h = c.height; x.drawImage(img, 0, 0, w, h);
    // same comic treatment as the 3D guns: few flat tones, strong colour, ink outline
    try {
      const d = x.getImageData(0, 0, w, h), p = d.data;
      for (let i = 0; i < p.length; i += 4) {
        const m = (p[i] * 0.3 + p[i + 1] * 0.6 + p[i + 2] * 0.1) || 1, q = (Math.round(Math.pow(m / 255, 0.7) * 4) / 4 * 235 + 14) / m;
        for (let j = 0; j < 3; j++) p[i + j] = Math.max(0, Math.min(255, (m + (p[i + j] - m) * 1.5) * q));
        p[i + 3] = p[i + 3] > 120 ? 255 : 0;
      }
      x.putImageData(d, 0, 0);
      const s = document.createElement('canvas'); s.width = w; s.height = h; const y = s.getContext('2d'); y.drawImage(c, 0, 0); y.globalCompositeOperation = 'source-in'; y.fillStyle = '#0b0912'; y.fillRect(0, 0, w, h);
      x.globalCompositeOperation = 'destination-over'; for (let i = 0; i < 12; i++) x.drawImage(s, Math.cos(i * 0.524) * 5 * k, Math.sin(i * 0.524) * 5 * k);
    } catch (e) { /* plain sprite */ }
    cache = c; cacheK = k;
  }

  function draw(ctx, W, H, s) {
    const dpr = ctx.getTransform().a || 1;
    const land = W > H * 1.1;
    const k = (land ? H * 0.95 : Math.min(W * 1.32, H * 0.72)) / SW;
    if (loaded && Math.abs(cacheK - k * dpr * 1.1) > 0.01) raster(k * dpr * 1.1);

    const a = s.aim;
    // anchor = front sight top; ADS puts it right under the crosshair
    const hipX = W / 2 + (land ? W * 0.16 : W * 0.07), hipY = H / 2 + H * (land ? 0.16 : 0.09);
    const ax = lerp(hipX, W / 2, a) + s.swayX * 18 * k + Math.sin(s.t * 1.3) * 2 * (1 - a);
    const ay = lerp(hipY, H / 2 + 3, a) + s.swayY * 12 * k + s.recoil * 26 * k + Math.sin(s.t * 2.1) * 2.5 * (1 - a);
    const rot = lerp(land ? -0.05 : -0.035, 0, a) - s.recoil * 0.045 + s.swayX * 0.03;
    const sc = k * lerp(0.95, 1.08, a) * (1 + s.recoil * 0.025);

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(rot);
    ctx.scale(sc, sc);
    ctx.translate(-SIGHT.x, -SIGHT.y);

    if (cache) ctx.drawImage(cache, 0, 0, SW, SH);

    // ---- live overlays (sprite space)
    const heat = s.heat;
    const col = s.od ? [255, 50, 70]
      : s.overheated ? (Math.sin(s.t * 30) > 0 ? [255, 40, 60] : [90, 10, 20])
      : heat < 0.5 ? [lerp(120, 255, heat * 2), 255, lerp(150, 70, heat * 2)]
      : [255, lerp(210, 60, (heat - 0.5) * 2), 40];
    const rgb = col.map(v => v | 0).join(',');
    const pulse = 0.75 + 0.25 * Math.sin(s.t * 6);

    const dot = (x, y, r, c) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = '#0b0912'; ctx.fill(); ctx.beginPath(); ctx.arc(x, y, r * 0.66, 0, 7); ctx.fillStyle = c; ctx.fill(); };
    ctx.lineCap = 'round';
    for (const [[x0, y0], [x1, y1]] of ENERGY) for (const [c, w] of [['#0b0912', 9], [`rgb(${rgb})`, 5], ['#fff', 1.6]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
    dot(300, 159, 13 + s.flash * 14, s.flash > 0.3 ? '#fff' : `rgb(${rgb})`);
    for (const [x, y] of [[264, 246], [336, 246]]) dot(x, y, 6, '#7dff2e');
    dot(300, 128, 7, '#ff7a00');
    for (const [x, y] of RAIL_LIGHTS) {
      ctx.fillStyle = `rgba(${rgb},${0.5 + 0.5 * pulse})`;
      ctx.fillRect(x - 3, y - 1.5, 6, 3);
    }

    // rear display: energy cells + readout
    const bars = 10, filled = Math.ceil((1 - heat) * bars);
    for (let i = 0; i < bars; i++) {
      const on = i < filled;
      const c = s.overheated ? rgb : s.od ? '255,60,80' : i >= bars - 2 ? '255,150,40' : '110,255,150';
      ctx.fillStyle = on ? `rgb(${c})` : '#2d2440';
      ctx.fillRect(252 + i * 10, 302, 7, 19);
    }
    ctx.font = '700 9px "Oswald",Arial,sans-serif';
    ctx.fillStyle = s.overheated ? `rgba(${rgb},1)` : s.od ? 'rgba(255,90,100,1)' : 'rgba(140,255,170,.9)';
    ctx.textAlign = 'left';
    ctx.fillText(s.overheated ? 'RELOAD' : s.od ? 'LIMIT' : 'PLASMA', 252, 296);
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round((1 - heat) * 100)).padStart(3, '0'), 348, 296);
    ctx.restore();

    const dx = (MUZZLE.x - SIGHT.x) * sc, dy = (MUZZLE.y - SIGHT.y) * sc;
    out.muzzle.x = ax + dx * Math.cos(rot) - dy * Math.sin(rot);
    out.muzzle.y = ay + dx * Math.sin(rot) + dy * Math.cos(rot);
    out.muzzle.s = sc;
    return out;
  }

  return { draw, out };
}

function lerp(a, b, t) { return a + (b - a) * t; }
