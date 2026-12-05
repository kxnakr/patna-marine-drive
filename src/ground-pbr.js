// [rx-ground] Photo-real ground: eight CC0 Poly Haven PBR sets (albedo + height, normal + roughness) in two
// texture arrays, blended per pixel by height (the two strongest layers only), with world-space
// anti-tiling, macro noise and a second projection on steep faces. Every ground surface (city mud,
// embankment slopes, floodplain, sand, fields, the compact world's city ground) uses this one shader
// with its own weight source, so the look stays consistent and the cost is one set of samplers.
import * as THREE from 'three';

const ROOT = new URL('../', import.meta.url).href;
// layer: [file, tile size in metres (real-world size of the scan), albedo tint]
export const LAYERS = [
  ['dirt', 2.0, [1.12, 1.06, 0.98]],                           // 0 dry dusty soil
  ['mud_cracked_dry_riverbed_002', 2.2, [0.92, 0.88, 0.82]],   // 1 cracked dry silt
  ['brown_mud_02', 1.5, [0.95, 0.93, 0.9]],                   // 2 damp mud
  ['dense_sand', 1.8, [1.02, 1.0, 0.96]],                     // 3 river sand
  ['damp_beach_sand', 2.0, [0.9, 0.88, 0.85]],                // 4 wet sand at the waterline
  ['sparse_grass', 2.0, [1.15, 1.2, 0.9]],                   // 5 patchy grass
  ['farm_soil', 2.0, [1.08, 1.0, 0.92]],                      // 6 tilled field soil
  ['withered_grass', 2.0, [0.92, 1.02, 0.74]],                  // 7 dry straw grass
];
export const L = { DIRT: 0, CRACK: 1, DAMP: 2, SAND: 3, WET: 4, GRASS: 5, FIELD: 6, STRAW: 7 };
const RES = 1024;

let shared = null;
// Two DataArrayTextures, filled asynchronously (materials can be built before the pixels arrive).
export function groundSet() {
  if (shared) return shared;
  const n = LAYERS.length;
  const mk = (srgb) => {
    const t = new THREE.DataArrayTexture(new Uint8Array(RES * RES * 4 * n).fill(128), RES, RES, n);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const alb = mk(true), nrm = mk(false);
  const decode = async (url) => {
    const blob = await (await fetch(url)).blob();
    const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const cv = new OffscreenCanvas(RES, RES), cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(bmp, 0, 0, RES, RES); bmp.close?.();
    return cx.getImageData(0, 0, RES, RES).data;
  };
  const ready = Promise.all(LAYERS.map(async ([f], k) => {
    const base = ROOT + 'assets/tex/ground/' + f;
    const [c, nr, h] = await Promise.all([decode(base + '_c.jpg'), decode(base + '_n.jpg'), decode(base + '_h.jpg')]);
    const A = alb.image.data, N = nrm.image.data, o = k * RES * RES * 4;
    for (let i = 0; i < RES * RES * 4; i += 4) {
      A[o + i] = c[i]; A[o + i + 1] = c[i + 1]; A[o + i + 2] = c[i + 2]; A[o + i + 3] = h[i];
      N[o + i] = nr[i]; N[o + i + 1] = nr[i + 1]; N[o + i + 2] = nr[i + 2]; N[o + i + 3] = 255;
    }
  })).then(() => { alb.needsUpdate = true; nrm.needsUpdate = true; }).catch((e) => console.warn('[ground] textures', e));
  const tile = new Float32Array(8), tint = [];
  LAYERS.forEach(([, s, t], k) => { tile[k] = 1 / s; tint.push(new THREE.Vector3(...t)); });
  shared = { alb, nrm, ready, tile, tint, near: { tex: null, size: { value: 128 }, on: { value: 0 } } };
  return shared;
}

// Shared GLSL: noise (sine-free, so the JS port in noise2 matches), the splat and its helpers.
export const NOISE_GLSL = `
  float gHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y); }
  float gFbm(vec2 p) { return gNoise(p) * .5 + gNoise(p * 2.03 + 7.1) * .3 + gNoise(p * 4.1 + 3.7) * .2; }`;
// JS twin of gHash / gNoise / gFbm (used to place grass where the shader paints grass)
const fr = (x) => x - Math.floor(x);
function hash2(x, y) {
  let a = fr(x * 0.1031), b = fr(y * 0.1031), c = fr(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33); a += d; b += d; c += d;
  return fr((a + b) * c);
}
export function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export const fbm2 = (x, y) => noise2(x, y) * 0.5 + noise2(x * 2.03 + 7.1, y * 2.03 + 7.1) * 0.3 + noise2(x * 4.1 + 3.7, y * 4.1 + 3.7) * 0.2;

const SPLAT_GLSL = `
  uniform highp sampler2DArray gAlb, gNrm;
  uniform float gTile[8];
  uniform vec3 gTint[8];
  uniform sampler2D gNear; uniform float gNearSize, gNearOn;
  vec3 gsN; float gsR; float gsWet;
  ${NOISE_GLSL}
  // anti-tiling: a second rotated, offset lookup blended in by noise
  void gTex(vec2 uv, float layer, float m, out vec4 a, out vec4 n) {
    vec2 uv2 = mat2(.8, -.6, .6, .8) * uv * .63 + vec2(.37, .71);
    a = mix(texture(gAlb, vec3(uv, layer)), texture(gAlb, vec3(uv2, layer)), m);
    n = mix(texture(gNrm, vec3(uv, layer)), texture(gNrm, vec3(uv2, layer)), m);
  }
  // one layer at a world point: top projection, plus a side projection on steep faces
  void gLayer(vec3 wp, vec3 wn, int k, out vec4 a, out vec3 nW, out float r) {
    float s = gTile[k], m = smoothstep(.3, .7, gNoise(wp.xz * .045 + float(k) * 7.3));
    vec4 ta, tn; gTex(wp.xz * s, float(k), m, ta, tn);
    vec2 t2 = tn.xy * 2. - 1.;
    nW = vec3(t2.x, 0., -t2.y);
    a = ta; r = tn.z;
    float side = 1. - smoothstep(.62, .86, wn.y);
    if (side > .01) {
      bool xf = abs(wn.x) > abs(wn.z);
      vec2 su = (xf ? wp.zy : wp.xy) * s;
      vec4 sa, sn; gTex(su, float(k), m, sa, sn);
      vec2 s2 = sn.xy * 2. - 1.;
      vec3 sw = xf ? vec3(0., -s2.y, s2.x) : vec3(s2.x, -s2.y, 0.);
      a = mix(a, sa, side); r = mix(r, sn.z, side); nW = mix(nW, sw, side);
    }
    // the grass scan is a dry olive brown: keep its blades and shading, give it a living green
    if (k == 5) {
      float dry = gNoise(wp.xz * .023 + 31.) * .6 + gNoise(wp.xz * .19 + 3.) * .4;
      a.rgb = mix(a.rgb, mix(vec3(.56, 1.02, .34), vec3(.95, .98, .42), smoothstep(.35, .8, dry)) * dot(a.rgb, vec3(.3, .59, .11)) * 1.5, .72);
    }
    a.rgb *= gTint[k];
  }
  // w0: layers 0-3, w1: layers 4-7 (any scale). Height-blends the two strongest layers.
  vec3 groundSplat(vec3 wp, vec3 wn, vec4 w0, vec4 w1, float bump) {
    float w[8] = float[8](w0.x, w0.y, w0.z, w0.w, w1.x, w1.y, w1.z, w1.w);
    int i1 = 0, i2 = 1; float b1 = -1., b2 = -1.;
    for (int k = 0; k < 8; k++) { float v = w[k]; if (v > b1) { b2 = b1; i2 = i1; b1 = v; i1 = k; } else if (v > b2) { b2 = v; i2 = k; } }
    vec4 a1, a2; vec3 n1, n2; float r1, r2;
    gLayer(wp, wn, i1, a1, n1, r1);
    float t = 0.;
    if (b2 > .02) {
      gLayer(wp, wn, i2, a2, n2, r2);
      float s = b1 + b2, h1 = a1.a + b1 / s * 1.5, h2 = a2.a + b2 / s * 1.5, ma = max(h1, h2) - .18;
      float q1 = max(h1 - ma, 0.), q2 = max(h2 - ma, 0.);
      t = q2 / max(q1 + q2, 1e-4);
    } else { a2 = a1; n2 = n1; r2 = r1; }
    vec3 alb = mix(a1.rgb, a2.rgb, t);
    vec3 tn = mix(n1, n2, t) * bump;
    gsN = normalize(wn + tn);
    gsR = mix(r1, r2, t);
    // macro variation: broad light/dark and warm/cool drift so nothing repeats at distance
    float M1 = gFbm(wp.xz * .011), M2 = gFbm(wp.xz * .047 + 13.);
    alb *= .84 + .3 * M1;
    alb *= mix(vec3(1.04, 1., .95), vec3(.96, .99, 1.04), M2);
    // wet sand / mud right at the waterline (darker, glossier)
    alb *= 1. - .38 * gsWet; gsR = mix(gsR, .35, gsWet * .8);
    return alb;
  }
  float gNearGrass(vec3 wp) {
    if (gNearOn < .5) return 0.;
    return texture(gNear, wp.xz / gNearSize).g;
  }`;

// Patch a MeshStandardMaterial into a splat-ground material. `weights` is GLSL that sets vec4 w0, w1
// (and may set gsWet) from vGW (world position), vGN (world normal) and whatever `vdecl` / `fdecl` declare.
export function splatMaterial(mat, { weights, vdecl = '', fdecl = '', vertex = '', key, bump = 1, post = '', uniforms = {} }) {
  const S = groundSet();
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.gAlb = { value: S.alb }; sh.uniforms.gNrm = { value: S.nrm };
    sh.uniforms.gTile = { value: S.tile }; sh.uniforms.gTint = { value: S.tint };
    sh.uniforms.gNear = { get value() { return S.near.tex; } };
    sh.uniforms.gNearSize = S.near.size; sh.uniforms.gNearOn = S.near.on;
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGW; varying vec3 vGN;\n' + vdecl)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vGW = (modelMatrix * vec4(transformed, 1.0)).xyz; vGN = normalize(mat3(modelMatrix) * objectNormal);
        ${vertex}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGW; varying vec3 vGN;\n' + SPLAT_GLSL + fdecl)
      .replace('#include <map_fragment>', `
        vec4 w0 = vec4(1, 0, 0, 0), w1 = vec4(0); gsWet = 0.;
        {
${weights}
        }
        vec3 gAlbedo = groundSplat(vGW, normalize(vGN), w0, w1, ${bump.toFixed(2)});
        diffuseColor.rgb *= gAlbedo;
        ${post}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(gsR, .3, 1.);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(gsN, 0.0)).xyz);');
  };
  const k0 = mat.customProgramCacheKey?.() || '';
  mat.customProgramCacheKey = () => k0 + '|splat:' + key;
  return mat;
}

// Bare-ground weights from noise alone (embankment slopes, open city mud): dusty soil with cracked
// silt pans, damp hollows, and patches of dry grass and straw. `grass` scales the grass share.
export function soilWeights({ grass = 1, damp = 1, crack = 1 } = {}) {
  return `
    vec2 p = vGW.xz;
    float n1 = gFbm(p * .045), n2 = gFbm(p * .11 + 19.), n3 = gFbm(p * .07 + 41.), n4 = gFbm(p * .21 + 5.);
    w0.x = .55 + .3 * n4;                                       // dry soil
    w0.y = smoothstep(.55, .72, n1) * 1.3 * ${crack.toFixed(2)};  // cracked silt pans
    w0.z = smoothstep(.6, .78, n2) * ${damp.toFixed(2)};          // damp hollows
    float gr = smoothstep(.42, .66, n3) * ${grass.toFixed(2)};
    gr = max(gr, gNearGrass(vGW));
    w1.y = gr * (.6 + .8 * n4);                                 // patchy grass
    w1.w = gr * (1.3 - .8 * n4) * .9;                           // straw`;
}
// JS twin of soilWeights' grass share (grass blade density on these surfaces)
export function soilGrass(x, z, grass = 1) {
  const n3 = fbm2(x * 0.07 + 41, z * 0.07 + 41);
  const t = Math.max(0, Math.min(1, (n3 - 0.42) / 0.24));
  return t * t * (3 - 2 * t) * grass;
}

// Plain ground material from noise weights (slopes, compact-world mud).
export function soilMaterial({ grass = 1, damp = 1, crack = 1, color = 0xffffff, key = 'soil', polygonOffset = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 1 });
  if (polygonOffset) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; }
  return splatMaterial(m, { weights: soilWeights({ grass, damp, crack }), key: key + grass + damp + crack });
}

// Stone pitching / riprap: hand-set irregular stones in mortar (Poly Haven coral_stone_wall, 2 m tile)
// projected in world space on the slope plane, with silt and algae towards the water.
let stoneTex = null;
export function stoneTextures() {
  if (stoneTex) return stoneTex;
  const tl = new THREE.TextureLoader();
  const T = (f, srgb) => { const t = tl.load(ROOT + 'assets/tex/ground/' + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  stoneTex = { c: T('coral_stone_wall_c.jpg', true), n: T('coral_stone_wall_n.jpg', false) };
  return stoneTex;
}
export function pitchingMaterial({ waterY = -10.2, tile = 2.2 } = {}) {
  const t = stoneTextures();
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.sC = { value: t.c }; sh.uniforms.sN = { value: t.n };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSW; varying vec3 vSN;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvSW = (modelMatrix * vec4(transformed, 1.0)).xyz; vSN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSW; varying vec3 vSN; uniform sampler2D sC, sN; vec3 sNW; float sR;
        ${NOISE_GLSL}`)
      .replace('#include <map_fragment>', `
        // slope-plane coordinates: along the bank (horizontal) and down the slope (true length)
        vec3 nn = normalize(vSN), hz = normalize(vec3(nn.x, 0., nn.z) + 1e-5);
        vec3 al = normalize(cross(vec3(0, 1, 0), hz)), dn = normalize(cross(nn, al));
        vec2 uv = vec2(dot(vSW, al), dot(vSW, dn)) / ${tile.toFixed(2)};
        float m = smoothstep(.35, .65, gNoise(vSW.xz * .06));
        vec2 uv2 = uv * vec2(-1., 1.) + vec2(.43, .19);
        vec4 c = mix(texture2D(sC, uv), texture2D(sC, uv2), m);
        vec4 nr = mix(texture2D(sN, uv), texture2D(sN, uv2 ), m);
        vec2 t2 = nr.xy * 2. - 1.; if (m > .5) t2.x = -t2.x;
        sNW = normalize(nn + al * t2.x * 1.2 - dn * t2.y * 1.2);
        sR = nr.z;
        vec3 col = c.rgb * vec3(1.02, .98, .92);
        // stone-to-stone colour variation, river silt caked low on the bank, algae at the waterline
        col *= .86 + .28 * gFbm(vSW.xz * .9);
        col *= mix(vec3(1.), vec3(1.05, .98, .88), gFbm(vSW.xz * .05 + 3.));
        float silt = smoothstep(${(waterY + 4.5).toFixed(2)}, ${(waterY + 0.8).toFixed(2)}, vSW.y) * (.55 + .45 * gFbm(vSW.xz * .3));
        col = mix(col, col * .5 + vec3(.2, .17, .13), silt * .55);
        float alg = smoothstep(${(waterY + 1.2).toFixed(2)}, ${(waterY + 0.1).toFixed(2)}, vSW.y);
        col = mix(col, col * vec3(.55, .6, .45), alg * .6);
        float dust = smoothstep(.55, .8, gFbm(vSW.xz * .18 + 9.)) * (1. - silt);
        col = mix(col, vec3(.62, .56, .47), dust * .3);
        diffuseColor.rgb *= col;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(sR, .45, 1.);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(sNW, 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => 'stonePitching' + waterY + tile;
  return m;
}
