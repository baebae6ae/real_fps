// Cel shading for the 3D models (guns, hands, robots): three flat tones with printed dots between them, hard
// highlights, and a second pass that inks the outlines and creases, like a page of a comic book.
import * as THREE from '../lib/three/three.module.min.js';

const shared = { uTint: { value: new THREE.Vector3(1, 1, 1) }, uDpr: { value: 1 } };
let nextId = 0;
const HEAD = `
layout(location = 1) out highp vec4 gLine;
uniform float uId, uFar, uGloss, uMetal, uDpr; uniform vec3 uTint;
float lineDepth() { return clamp(1.0 / gl_FragCoord.w / uFar, 0.0, 1.0); }
vec3 toS(vec3 c) { return sRGBTransferOETF(vec4(clamp(c, 0.0, 1.0), 1.0)).rgb; }
`;
const LIT = `
{
  vec3 base = toS(diffuseColor.rgb), Li = reflectedLight.directDiffuse, V = normalize(vViewPosition);
  float l = max(Li.r, max(Li.g, Li.b));
  vec3 hue = mix(vec3(1.0), Li / max(l, 1e-3), step(1.15, l) * 0.55);
  #ifdef TOON_AO
    l *= mix(0.25, 1.0, smoothstep(0.3, 0.75, vAo));
  #endif
  float w = clamp(fwidth(l), 0.004, 0.08);
  float mid = smoothstep(0.13 - w, 0.13 + w, l), lit = smoothstep(0.5 - w, 0.5 + w, l);
  // printed dots carry the step from the shadow to the light side
  vec2 g = mat2(0.7071, -0.7071, 0.7071, 0.7071) * gl_FragCoord.xy / (uDpr * 4.2);
  float dt = length(fract(g) - 0.5), rad = 0.62 * (1.0 - smoothstep(0.13, 0.5, l));
  float dots = (1.0 - smoothstep(rad - 0.12, rad + 0.12, dt)) * step(0.02, rad);
  vec3 dark = base * vec3(0.36, 0.29, 0.56) + vec3(0.02, 0.005, 0.05), half1 = base * vec3(0.76, 0.70, 0.88);
  vec3 col = mix(dark, mix(mix(half1, dark, dots * 0.8), base, lit), mid);
  // metal: hard bands of reflected sky; gloss: one crisp highlight
  vec3 r = reflect(-V, normal);
  float band = smoothstep(-0.05, 0.05, sin(r.y * 6.5 + r.x * 2.2 + 0.6));
  col = mix(col, mix(col * 0.72, col * 1.18 + 0.1, band), uMetal * (0.35 + 0.65 * mid));
  float sp = pow(max(dot(normal, normalize(vec3(-0.35, 0.82, 0.45))), 0.0), mix(14.0, 46.0, uGloss));
  col = mix(col, vec3(1.0, 0.99, 0.95), smoothstep(0.62, 0.68, sp) * step(0.05, uGloss) * mid * 0.9);
  float rim = smoothstep(0.7, 0.76, 1.0 - max(dot(normal, V), 0.0)) * step(0.1, normal.x + normal.y * 0.4);
  col = mix(col, col * 0.4 + vec3(0.5, 0.62, 0.72), rim * 0.55);
  col = col * hue * uTint + toS(totalEmissiveRadiance);
  gl_FragColor = vec4(col, diffuseColor.a);
  #ifdef OPAQUE
    gl_FragColor.a = 1.0; gLine = vec4(normal.xy * 0.5 + 0.5, lineDepth(), uId);
  #else
    gLine = vec4(0.0);
  #endif
}`;
const FLAT = `
{
  gl_FragColor = vec4(toS(diffuseColor.rgb), diffuseColor.a);
  #ifdef OPAQUE
    gl_FragColor.a = 1.0; gLine = vec4(0.5, 0.5, lineDepth(), uId);
  #else
    gLine = vec4(0.0);
  #endif
}`;
// fine: thin ornaments keep their own colour, no ink is drawn on them (see `in2` in createInk)
function patch(mat, code, { ao = false, gloss = 0, metal = 0, far = 1.3, fine = false }) {
  const u = { uId: { value: fine ? 0.1 : 0.2 + 0.8 * ((nextId++ * 0.381966) % 1) }, uFar: { value: far }, uGloss: { value: gloss }, uMetal: { value: metal }, ...shared };
  if (ao) mat.defines = { ...mat.defines, TOON_AO: '' };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    if (ao) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float ao;\nvarying float vAo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAo = ao;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>${HEAD}${ao ? 'varying float vAo;' : ''}`)
      .replace('#include <lights_lambert_fragment>', '#include <lights_lambert_fragment>\nmaterial.diffuseColor = vec3(PI);')
      .replace('#include <opaque_fragment>', code).replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '');
  };
  mat.customProgramCacheKey = () => 'toon' + (ao ? 1 : 0) + (code === LIT ? 'l' : 'f');
  // clones (cooling magazines, spare cells) need the same treatment
  const clone = mat.clone.bind(mat);
  mat.clone = () => patch(clone(), code, { ao, gloss, metal, far, fine });
  return mat;
}
export function toon(color, o = {}) {
  const { ao, gloss, metal, far, fine, ...rest } = o, m = new THREE.MeshLambertMaterial({ color, ...rest });
  m.isToon = true; return patch(m, LIT, { ao, gloss, metal, far, fine });
}
export const flat = (color, o = {}) => { const { far, ...rest } = o; return patch(new THREE.MeshBasicMaterial({ color, toneMapped: false, ...rest }), FLAT, { far }); };

// Renders a scene into colour + "line" buffers, then draws the ink where silhouettes, creases or materials meet.
export function createInk(renderer) {
  let rt = null, S = -1;
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { tC: { value: null }, tL: { value: null }, px: { value: new THREE.Vector2() }, R: { value: 2 }, crease: { value: 0.62 }, dz: { value: 0.012 } },
    vertexShader: 'in vec3 position; out vec2 v; void main() { v = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `precision highp float; in vec2 v; out vec4 o; uniform sampler2D tC, tL; uniform vec2 px; uniform float R, crease, dz;
      float edge(vec4 c, vec2 d) {
        vec4 a = texture(tL, v + d), b = texture(tL, v - d); float in2 = step(0.15, a.a) * step(0.15, b.a) * step(0.15, c.a);
        float n = smoothstep(crease * 0.7, crease, distance(a.xy, b.xy) * 2.0), z = smoothstep(dz * 0.8, dz * 1.4, abs(a.z + b.z - 2.0 * c.z)), i = smoothstep(0.02, 0.05, abs(a.a - b.a));
        return in2 * max(n, max(z, i * 0.9));
      }
      void main() {
        vec4 c = texture(tC, v), g = texture(tL, v); float cov = c.a, s = 0.0;
        if (cov < 0.99) for (int i = 0; i < 8; i++) { float t = float(i) * 0.785398; cov = max(cov, texture(tC, v + vec2(cos(t), sin(t)) * px * R).a); }
        vec2 h = px * R * 0.42; if (g.a > 0.15) s = max(max(edge(g, vec2(h.x, 0.0)), edge(g, vec2(0.0, h.y))), max(edge(g, h * 0.7), edge(g, vec2(h.x, -h.y) * 0.7)));
        vec3 ink = vec3(0.043, 0.035, 0.07);
        o = vec4(mix(c.rgb, ink * c.a, s * 0.95) + ink * (1.0 - c.a) * cov, max(c.a, cov));
      }`,
  });
  const quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), mat);
  quad.frustumCulled = false; const qs = new THREE.Scene(), qc = new THREE.Camera(); qs.add(quad);
  const v2 = new THREE.Vector2();
  renderer.toneMapping = THREE.NoToneMapping;
  return {
    tint: shared.uTint.value, mat,
    // crop: [x, y, w, h] in buffer pixels from the bottom left. Everything outside is left alone
    render(scene, cam, { line = 2.4, dpr = 1, samples = 4, crop = null } = {}) {
      renderer.getDrawingBufferSize(v2);
      if (!rt || rt.width !== v2.x || rt.height !== v2.y || S !== samples) {
        if (rt) rt.dispose();
        rt = new THREE.WebGLRenderTarget(v2.x, v2.y, { count: 2, samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); S = samples;
        mat.uniforms.tC.value = rt.textures[0]; mat.uniforms.tL.value = rt.textures[1]; mat.uniforms.px.value.set(1 / v2.x, 1 / v2.y);
      }
      shared.uDpr.value = dpr; mat.uniforms.R.value = line * dpr;
      rt.scissorTest = !!crop; if (crop) { const p = Math.ceil(line * dpr) + 4; rt.scissor.set(crop[0] - p, crop[1] - p, crop[2] + p * 2, crop[3] + p * 2); } else rt.scissor.set(0, 0, v2.x, v2.y);
      renderer.setRenderTarget(rt); renderer.render(scene, cam);
      if (crop) { const r = renderer.getPixelRatio(); renderer.setScissor(crop[0] / r, crop[1] / r, crop[2] / r, crop[3] / r); renderer.setScissorTest(true); }
      renderer.setRenderTarget(null); renderer.render(qs, qc);
      if (crop) renderer.setScissorTest(false);
    },
  };
}
