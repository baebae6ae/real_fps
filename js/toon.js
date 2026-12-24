// Turns the live camera picture into a comic: smoothed flat colours, ink lines and printed dots in the shadows.
// Runs on its own small WebGL canvas laid over the <video>; body tracking keeps reading the untouched video.
const VS = 'attribute vec2 p; varying vec2 v; void main(){ v = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';
// pass 1: crop to the screen (object-fit: cover), smooth away noise but keep edges
const FS_A = `precision mediump float; varying vec2 v; uniform sampler2D t; uniform vec2 sc, px;
void main(){ vec2 u = (vec2(v.x, 1.0 - v.y) - 0.5) * sc + 0.5; vec3 c = texture2D(t, u).rgb, s = c; float w = 1.0;
  for (int i = 0; i < 5; i++) { float a = float(i) * 1.2566 + 0.3, r = 1.9; vec3 q = texture2D(t, u + vec2(cos(a), sin(a)) * px * r).rgb; float k = exp(-dot(q - c, q - c) * 26.0); s += q * k; w += k; }
  gl_FragColor = vec4(s / w, 1.0); }`;
// pass 2: posterise, ink, dots, mood colours
const FS_B = `precision mediump float; varying vec2 v; uniform sampler2D t; uniform vec2 px, res; uniform float amt, dim; uniform vec3 c0, c1, c2;
float L(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
void main(){
  vec3 c = texture2D(t, v).rgb, n = texture2D(t, v + vec2(0.0, px.y)).rgb, s = texture2D(t, v - vec2(0.0, px.y)).rgb, e = texture2D(t, v + vec2(px.x, 0.0)).rgb, w = texture2D(t, v - vec2(px.x, 0.0)).rgb;
  vec3 av = (c * 2.0 + n + s + e + w) / 6.0; float small = L(av), big = 0.0; vec3 far = vec3(0.0);
  for (int i = 0; i < 5; i++) { float a = float(i) * 1.2566 + 0.39; far += texture2D(t, v + vec2(cos(a), sin(a)) * px * 3.0).rgb; }
  far /= 5.0; big = L(far);
  float line = smoothstep(0.075, 0.2, (big - small) / (big + 0.14));
  vec3 g = abs(e - w) + abs(n - s); line = max(line, smoothstep(0.42, 0.9, max(g.r, max(g.g, g.b)) / (big + 0.3)) * 0.85);
  // flat steps of light
  float l = pow(clamp(small, 0.0, 1.0), 0.82), k = l * 5.0, q = (floor(k) + smoothstep(0.36, 0.64, fract(k))) / 5.0 + 0.05;
  vec3 col = av * (q / max(small, 0.04)); float m = L(col); col = clamp(mix(vec3(m), col, 1.45), 0.0, 1.0);
  col = mix(col, vec3(1.0, 0.985, 0.93), smoothstep(0.86, 1.0, l) * 0.7);
  // dots in the shade
  vec2 h = mat2(0.7071, -0.7071, 0.7071, 0.7071) * (v * res) / 5.0; float r = 0.46 * (1.0 - smoothstep(0.1, 0.5, l)), d = 1.0 - smoothstep(r - 0.1, r + 0.1, length(fract(h) - 0.5));
  col *= 1.0 - 0.42 * d * step(0.03, r);
  float y = clamp(L(col), 0.0, 1.0); vec3 duo = y < 0.5 ? mix(c0, c1, y * 2.0) : mix(c1, c2, y * 2.0 - 1.0); col = mix(col, duo, amt) * dim;
  gl_FragColor = vec4(mix(col, vec3(0.043, 0.035, 0.07), line * 0.92), 1.0); }`;

const MOODS = {
  '': { amt: 0, dim: 1, c: [[0, 0, 0], [0.5, 0.5, 0.5], [1, 1, 1]] },
  od: { amt: 0.82, dim: 1, c: [[0.09, 0, 0.06], [1, 0.13, 0.27], [1, 0.93, 0.72]] },               // LIMIT: red and black print
  dusk: { amt: 0.5, dim: 1, c: [[0.12, 0.04, 0.1], [0.95, 0.42, 0.14], [1, 0.93, 0.7]] },            // duel, before the draw
  noir: { amt: 1, dim: 0.62, c: [[0.05, 0.04, 0.09], [0.48, 0.45, 0.56], [1, 0.97, 0.9]] },          // waiting for the signal
};
export function createToon(before) {
  const cv = document.createElement('canvas'); cv.id = 'toon'; before.after(cv);
  const T = { cv, on: false, ok: false, slow: null, forced: false, render() {}, redraw() {}, still() { return null; }, set() { return false; } };
  let gl; try { gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }); } catch (e) { /* unsupported */ }
  if (!gl) return T;
  const prog = fs => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link');
    const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  };
  const tex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  let A, B, vid, mid, fbo;
  try {
    A = prog(FS_A); B = prog(FS_B); vid = tex(); mid = tex(); fbo = gl.createFramebuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  } catch (e) { console.warn('comic filter off:', e.message); return T; }
  T.ok = true;
  let w = 0, h = 0, lastTime = -1, have = false, key = '', wait = 0, fresh = true, asked = null;
  const cur = { amt: 0, dim: 1, c: MOODS[''].c };
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); T.ok = false; T.set(false); });

  T.set = (on, byUser) => { T.on = !!on && T.ok; if (byUser) T.forced = !!on; wait = 0; lastTime = -1; have = false; document.body.classList.toggle('toon', T.on); cv.style.visibility = 'hidden'; return T.on; };
  function paint() {
    gl.viewport(0, 0, w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(B.p); gl.bindTexture(gl.TEXTURE_2D, mid);
    gl.uniform2f(B.u.px, 1 / w, 1 / h); gl.uniform2f(B.u.res, w, h); gl.uniform1f(B.u.amt, cur.amt); gl.uniform1f(B.u.dim, cur.dim); cur.c.forEach((c, i) => gl.uniform3fv(B.u['c' + i], c)); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // one still picture (a canvas) through the same print, as a new canvas. The live picture is drawn again on the next frame
  T.still = (src, W2, H2) => {
    if (!T.ok || !T.on) return null; const out = document.createElement('canvas'); out.width = W2; out.height = H2;
    try {
      cv.width = w = W2; cv.height = h = H2; gl.bindTexture(gl.TEXTURE_2D, mid); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mid, 0);
      gl.bindTexture(gl.TEXTURE_2D, vid); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.viewport(0, 0, w, h); gl.useProgram(A.p); gl.uniform2f(A.u.sc, 1, 1); gl.uniform2f(A.u.px, 1 / w, 1 / h); gl.drawArrays(gl.TRIANGLES, 0, 3); paint(); out.getContext('2d').drawImage(cv, 0, 0);
    } catch (e) { return null; } finally { w = h = 0; lastTime = -1; have = false; fresh = true; wait = 0; }
    return out;
  };
  T.redraw = () => { if (T.on && have) paint(); };
  T.render = (video, W, H, dt, mood = '', q = { toon: 420, fps: 60 }) => {
    if (!T.on || video.readyState < 2 || !video.videoWidth) return;
    const s = Math.min(q.toon, Math.min(W, H) * (window.devicePixelRatio || 1)) / Math.min(W, H), nw = Math.round(W * s), nh = Math.round(H * s);
    let dirty = false;
    if (nw !== w || nh !== h) { w = cv.width = nw; h = cv.height = nh; gl.bindTexture(gl.TEXTURE_2D, mid); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mid, 0); lastTime = -1; dirty = true; }
    const M = MOODS[mood] || MOODS['']; if (mood !== key) { key = mood; if (M.amt) cur.c = M.c; if (!mood) { cur.amt = 0; cur.dim = 1; } dirty = true; }        // back to colour at once: that is the signal's punch
    if (Math.abs(cur.amt - M.amt) + Math.abs(cur.dim - M.dim) > 0.004) { const k = 1 - Math.exp(-dt * 9); cur.amt += (M.amt - cur.amt) * k; cur.dim += (M.dim - cur.dim) * k; dirty = true; }
    // only when the camera has a new picture (some browsers move currentTime on every frame, so ask properly where possible)
    if (video.requestVideoFrameCallback && asked !== video.srcObject) { asked = video.srcObject; fresh = true; const src = asked, next = () => { if (asked !== src) return; fresh = true; video.requestVideoFrameCallback(next); }; video.requestVideoFrameCallback(next); }
    wait -= dt; const isNew = lastTime < 0 || (wait <= 0.004 && (video.requestVideoFrameCallback && wait > -0.2 ? fresh : video.currentTime !== lastTime));
    if (isNew) {
      wait = Math.max(0, wait) + 1 / q.fps; fresh = false;
      lastTime = video.currentTime; const vw = video.videoWidth, vh = video.videoHeight, k = Math.max(W / vw, H / vh);
      gl.bindTexture(gl.TEXTURE_2D, vid);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video); } catch (e) { return; }
      gl.viewport(0, 0, w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.useProgram(A.p); gl.uniform2f(A.u.sc, W / (vw * k), H / (vh * k)); gl.uniform2f(A.u.px, W / (vw * k) / w, H / (vh * k) / h); gl.drawArrays(gl.TRIANGLES, 0, 3); have = dirty = true;
    }
    if (dirty && have) { paint(); cv.style.visibility = 'visible'; }
    return isNew;
  };
  return T;
}
