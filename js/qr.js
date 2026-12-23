// Small QR code maker (byte mode, level L, versions 1-5: up to 106 letters), enough for a room link.
const DATA = [0, 19, 34, 55, 80, 108], ECC = [0, 7, 10, 15, 20, 26];
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)], v = DATA.findIndex((d, i) => i && bytes.length + 2 <= d); if (v < 1) return null;
  // data bits: mode, length, bytes, padding
  const bits = [], put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach(b => put(b, 8)); put(0, Math.min(4, DATA[v] * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2)); for (let i = 0; data.length < DATA[v]; i++) data.push(i % 2 ? 0x11 : 0xec);
  // error correction
  let gen = [1]; for (let i = 0; i < ECC[v]; i++) { const g = new Array(gen.length + 1).fill(0); gen.forEach((c, j) => { g[j] ^= c; g[j + 1] ^= mul(c, EXP[i]); }); gen = g; }
  const rem = data.concat(new Array(ECC[v]).fill(0)); for (let i = 0; i < data.length; i++) { const f = rem[i]; if (f) gen.forEach((c, j) => { rem[i + j] ^= mul(c, f); }); }
  const words = data.concat(rem.slice(data.length));

  const n = 17 + 4 * v, m = Array.from({ length: n }, () => new Array(n).fill(null)), fixed = m.map(r => r.map(() => false));
  const set = (x, y, b) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = b ? 1 : 0; fixed[y][x] = true; } };
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
  if (v > 1) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(n - 7 + dx, n - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  for (let i = 8; i < n - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  const format = mask => {
    const d = 8 | mask; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537); const f = ((d << 10) | r) ^ 0x5412, b = i => (f >> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, b(i)); set(8, 7, b(6)); set(8, 8, b(7)); set(7, 8, b(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, b(i)); for (let i = 8; i < 15; i++) set(8, n - 15 + i, b(i)); set(8, n - 8, 1);
  };
  format(0);
  let i = 0; for (let right = n - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let q = 0; q < n; q++) for (let j = 0; j < 2; j++) { const x = right - j, up = ((right + 1) & 2) === 0, y = up ? n - 1 - q : q; if (!fixed[y][x]) { m[y][x] = i < words.length * 8 ? (words[i >> 3] >> (7 - (i & 7))) & 1 : 0; i++; } } }
  const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => ((x / 3 | 0) + (y / 2 | 0)) % 2, (x, y) => (x * y) % 2 + (x * y) % 3, (x, y) => ((x * y) % 2 + (x * y) % 3) % 2, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2];
  const flip = k => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[k](x, y) === 0) m[y][x] ^= 1; };
  const cost = () => {
    let p = 0, dark = 0;
    for (const at of [(a, b) => m[a][b], (a, b) => m[b][a]]) for (let a = 0; a < n; a++) { let run = 0, last = -1, s = ''; for (let b = 0; b < n; b++) { const c = at(a, b); s += c; if (c === last) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else { run = 1; last = c; } } p += 40 * ((s.match(/(?=10111010000|00001011101)/g) || []).length); }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { dark += m[y][x]; if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3; }
    return p + 10 * Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n));
  };
  let best = 0, low = 1e9; for (let k = 0; k < 8; k++) { flip(k); format(k); const c = cost(); if (c < low) { low = c; best = k; } flip(k); }
  flip(best); format(best); return m;
}
export function drawQR(cv, text, dark = '#0b0912') {
  const m = qrMatrix(text); if (!m) return false;
  const n = m.length, q = 4, s = 6; cv.width = cv.height = (n + q * 2) * s; const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = dark;
  m.forEach((r, y) => r.forEach((b, x) => { if (b) c.fillRect((x + q) * s, (y + q) * s, s, s); })); return true;
}
