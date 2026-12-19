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
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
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

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const [[x0, y0], [x1, y1]] of ENERGY) {
      ctx.strokeStyle = `rgba(${rgb},${0.18 * pulse})`; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.strokeStyle = `rgba(${rgb},${0.85 * pulse})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
    // emitter core
    const eg = ctx.createRadialGradient(300, 159, 0, 300, 159, 26 + s.flash * 30);
    eg.addColorStop(0, `rgba(255,255,255,${0.55 + s.flash * 0.45})`);
    eg.addColorStop(0.3, `rgba(${rgb},${0.55 * pulse + s.flash * 0.4})`);
    eg.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = eg; ctx.fillRect(250, 110, 100, 100);
    // tritium sight dots + fluorescent front post
    for (const [x, y] of [[264, 246], [336, 246]]) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, 9);
      g.addColorStop(0, 'rgba(200,255,170,1)'); g.addColorStop(0.35, 'rgba(120,255,80,.8)'); g.addColorStop(1, 'rgba(120,255,80,0)');
      ctx.fillStyle = g; ctx.fillRect(x - 9, y - 9, 18, 18);
    }
    const fg = ctx.createRadialGradient(300, 128, 0, 300, 128, 16);
    fg.addColorStop(0, 'rgba(255,170,60,.7)'); fg.addColorStop(1, 'rgba(255,120,0,0)');
    ctx.fillStyle = fg; ctx.fillRect(284, 112, 32, 32);
    for (const [x, y] of RAIL_LIGHTS) {
      ctx.fillStyle = `rgba(${rgb},${0.5 + 0.5 * pulse})`;
      ctx.fillRect(x - 3, y - 1.5, 6, 3);
    }

    // rear display: energy cells + readout
    const bars = 10, filled = Math.ceil((1 - heat) * bars);
    for (let i = 0; i < bars; i++) {
      const on = i < filled;
      const c = s.overheated ? rgb : s.od ? '255,60,80' : i >= bars - 2 ? '255,150,40' : '110,255,150';
      ctx.fillStyle = `rgba(${c},${on ? 0.9 : 0.1})`;
      ctx.fillRect(252 + i * 10, 302, 7, 19);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = '700 9px "Oswald",Arial,sans-serif';
    ctx.fillStyle = s.overheated ? `rgba(${rgb},1)` : s.od ? 'rgba(255,90,100,1)' : 'rgba(140,255,170,.9)';
    ctx.textAlign = 'left';
    ctx.fillText(s.overheated ? 'OVERHEAT' : s.od ? 'LIMIT' : 'PLASMA', 252, 296);
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round((1 - heat) * 100)).padStart(3, '0'), 348, 296);

    // muzzle flash light spilling onto the gun
    if (s.flash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      const fr = s.od ? '255,60,80' : '140,255,180';
      const lg = ctx.createRadialGradient(300, 160, 0, 300, 160, 260);
      lg.addColorStop(0, `rgba(${fr},${0.4 * s.flash})`); lg.addColorStop(1, `rgba(${fr},0)`);
      ctx.fillStyle = lg; ctx.fillRect(40, -100, 520, 520);
      ctx.globalCompositeOperation = 'source-over';
    }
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
