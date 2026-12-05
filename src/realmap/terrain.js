// Ground from the OSM landcover raster (city, Ganga water, sand bars, parks, maidans, fields),
// the river surface, and ghats (steps down to the water at the real ghat locations).
import * as THREE from 'three';
import { riverSurface, riverDepthTexture } from '../river.js';
import { GROUND, WATER_Y } from './data.js';
import { Tiles } from './batch.js';
import { splatMaterial, fbm2 } from '../ground-pbr.js';   // [rx-ground]

export const LAND_RGB = [
  [150, 138, 116],  // 0 city ground (dusty)
  [96, 88, 70],     // 1 river bed (under water)
  [196, 178, 140],  // 2 sand
  [128, 134, 92],   // 3 wild grass / scrub
  [104, 130, 76],   // 4 park
  [140, 146, 92],   // 5 pitch / maidan
  [120, 128, 80],   // 6 farmland
  [160, 150, 126],  // 7 campus
  [118, 124, 92],   // 8 cemetery
];

// Height field on a regular grid (GRID m), sampled from the land raster: city/sand at ground level,
// the river bed dips below the water surface. groundAt interpolates the same grid as the mesh.
export class Terrain {
  constructor(land, GRID = 20) {
    this.land = land; this.G = GRID;
    this.x0 = land.x0; this.z0 = land.z0;
    this.nx = Math.floor((land.x1 - land.x0) / GRID) + 1; this.nz = Math.floor((land.z1 - land.z0) / GRID) + 1;
    const h = this.h = new Float32Array(this.nx * this.nz);
    for (let i = 0; i < this.nx; i++) for (let j = 0; j < this.nz; j++) {
      const x = this.x0 + i * GRID, z = this.z0 + j * GRID;
      const w = land.waterFrac(x, z, 2);
      const sand = land.classAt(x, z) === 2 ? 1 : 0;
      h[i * this.nz + j] = GROUND - 3.2 * w * w * (3 - 2 * w) - 0.25 * sand;
    }
  }
  at(x, z) {
    const fx = (x - this.x0) / this.G, fz = (z - this.z0) / this.G;
    const i = Math.max(0, Math.min(this.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(this.nz - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j)), H = this.h, N = this.nz;
    const a = H[i * N + j], b = H[(i + 1) * N + j], c = H[i * N + j + 1], d = H[(i + 1) * N + j + 1];
    // same triangle split as the mesh
    if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
    return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }
  // 1 km tiles of the height grid (only tiles within `keep(x, z)`; cells where `skip(i, j)` are drawn elsewhere)
  meshes(material, TILE = 1000, keep = () => true, skip = null) {
    const out = [], per = TILE / this.G;
    for (let ti = 0; ti * per < this.nx - 1; ti++) for (let tj = 0; tj * per < this.nz - 1; tj++) {
      const i0 = ti * per, j0 = tj * per, i1 = Math.min(this.nx - 1, i0 + per), j1 = Math.min(this.nz - 1, j0 + per);
      const cx = this.x0 + (i0 + i1) / 2 * this.G, cz = this.z0 + (j0 + j1) / 2 * this.G;
      if (!keep(cx, cz)) continue;
      const W = i1 - i0 + 1, D = j1 - j0 + 1;
      const pos = new Float32Array(W * D * 3), uv = new Float32Array(W * D * 2);
      const L = this.land, ex = L.x1 - L.x0, ez = L.z1 - L.z0;
      for (let a = 0; a < W; a++) for (let b = 0; b < D; b++) {
        const i = i0 + a, j = j0 + b, k = a * D + b, x = this.x0 + i * this.G, z = this.z0 + j * this.G;
        pos[k * 3] = x; pos[k * 3 + 1] = this.h[i * this.nz + j]; pos[k * 3 + 2] = z;
        uv[k * 2] = (z - L.z0) / ez; uv[k * 2 + 1] = (x - L.x0) / ex;
      }
      const idx = [];
      for (let a = 0; a + 1 < W; a++) for (let b = 0; b + 1 < D; b++) {
        if (skip && skip(i0 + a, j0 + b)) continue;   // [real-river] river region: src/realmap/riverside.js
        const p = a * D + b, q = (a + 1) * D + b, r = a * D + b + 1, s = (a + 1) * D + b + 1;
        // up-facing in (x north, z east): (q - p) x (r - p) = (+x) x (+z) = -y, so use p, r, q
        idx.push(p, r, q, s, q, r);
      }
      if (!idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.matrixAutoUpdate = false;
      out.push(m);
    }
    return out;
  }
}

export function landTexture(land) {
  const { w, h, data } = land; // png: row 0 = north (x1), column = z
  const rgba = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const cls = data[r * w + c], o = ((h - 1 - r) * w + c) * 4, col = LAND_RGB[cls] || LAND_RGB[0];
    rgba[o] = col[0]; rgba[o + 1] = col[1]; rgba[o + 2] = col[2]; rgba[o + 3] = 255;
  }
  const t = new THREE.DataTexture(rgba, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

// [rx-ground] Photo-real ground on the land raster: each land class gives weights for the eight PBR
// layers of ground-pbr.js (dirt, cracked silt, damp mud, sand | wet sand, grass, field soil, straw),
// broken up by noise so patches of grass, cracked pans and damp hollows have height-blended edges.
// (weights are stored in 8-bit textures: keep every value within 0..1)
const CLASS_W = [
  [0.5, 0.18, 0.12, 0, 0, 1, 0, 0.42],     // 0 city ground: trodden earth with grass wherever nobody walks
  [0, 0, 1, 0.2, 0.5, 0, 0, 0],            // 1 river bed
  [0, 0, 0, 1, 0, 0, 0, 0.05],             // 2 sand
  [0.18, 0.05, 0, 0.05, 0, 1, 0, 0.55],    // 3 wild grass / scrub
  [0.15, 0, 0, 0, 0, 0.9, 0, 0.45],        // 4 park
  [0.6, 0.15, 0, 0, 0, 0.35, 0, 0.6],      // 5 pitch / maidan (dusty, worn)
  [0.1, 0, 0, 0, 0, 1.0, 0.75, 0.15],      // 6 farmland: winter crop with bare tilled patches
  [0.4, 0.08, 0, 0, 0, 0.9, 0, 0.35],      // 7 campus
  [0.3, 0, 0, 0, 0, 0.5, 0, 0.6],          // 8 cemetery
];
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// per-layer noise factors (same formulas as the shader below)
function classMod(x, z) {
  const n1 = fbm2(x * 0.045, z * 0.045), n2 = fbm2(x * 0.11 + 19, z * 0.11 + 19), n3 = fbm2(x * 0.07 + 41, z * 0.07 + 41), n4 = fbm2(x * 0.21 + 5, z * 0.21 + 5);
  const g = sm(0.35, 0.7, n3);
  return [0.7 + 0.6 * n4, sm(0.5, 0.72, n1) * 1.6, sm(0.58, 0.78, n2) * 1.4, 1, 1, 0.25 + 1.4 * g, 0.8 + 0.4 * n4, 0.3 + 1.2 * g];
}
// share of the two grass layers at a point (drives the 3D grass density)
export function terrainGrass(land, x, z) {
  const c = CLASS_W[land.classAt(x, z)] || CLASS_W[0], m = classMod(x, z);
  let s = 0; const w = c.map((v, k) => { const q = v * m[k]; s += q; return q; });
  return s > 0 ? (w[5] + w[7]) / s : 0;
}
export function terrainMaterial(land) {
  const { w, h, data } = land;
  const a = new Uint8Array(w * h * 4), b = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const W = CLASS_W[data[r * w + c]] || CLASS_W[0], o = ((h - 1 - r) * w + c) * 4;
    for (let k = 0; k < 4; k++) { a[o + k] = W[k] * 255; b[o + k] = W[4 + k] * 255; }
  }
  const tex = (d) => { const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  const ex = land.cell * h, ez = land.cell * w;
  return splatMaterial(new THREE.MeshStandardMaterial({ roughness: 1 }), {
    key: 'realTerrain',
    uniforms: { gLW0: { value: tex(a) }, gLW1: { value: tex(b) }, gLand: { value: new THREE.Vector4(land.x0, land.z0, 1 / ex, 1 / ez) } },
    fdecl: 'uniform sampler2D gLW0, gLW1; uniform vec4 gLand;',
    weights: `
      vec2 p = vGW.xz;
      // the land raster has 8 m cells: wander its borders so fields and scrub do not end on a staircase
      vec2 wander = (vec2(gFbm(p * .021 + 61.), gFbm(p * .021 + 17.)) - .5) * 26. + (vec2(gFbm(p * .09 + 5.), gFbm(p * .09 + 33.)) - .5) * 7.;
      vec2 luv = vec2((vGW.z + wander.y - gLand.y) * gLand.w, (vGW.x + wander.x - gLand.x) * gLand.z);
      vec4 c0 = texture2D(gLW0, luv), c1 = texture2D(gLW1, luv);
      float n1 = gFbm(p * .045), n2 = gFbm(p * .11 + 19.), n3 = gFbm(p * .07 + 41.), n4 = gFbm(p * .21 + 5.);
      float g = smoothstep(.35, .7, n3);
      w0 = c0 * vec4(.7 + .6 * n4, smoothstep(.5, .72, n1) * 1.6, smoothstep(.58, .78, n2) * 1.4, 1.);
      w1 = c1 * vec4(1., .25 + 1.4 * g, .8 + .4 * n4, .3 + 1.2 * g);`,
  });
}

// Ganga surface: same silt-flow look as the compressed world, as one large subdivided plane.
export function buildWater(land, waterNormal, sky, model = null) {   // [rx-water] model: RiverModel for the depth texture
  const ex = land.x1 - land.x0, ez = land.z1 - land.z0;
  const geometry = new THREE.PlaneGeometry(ex,ez).rotateX(-Math.PI/2)
    .translate((land.x0+land.x1)*.5,WATER_Y,(land.z0+land.z1)*.5);
  const { material, flow } = riverSurface(waterNormal,sky,0,model ? riverDepthTexture(model, WATER_Y) : null);   // [rx-water]
  const mesh = new THREE.Mesh(geometry,material);
  mesh.receiveShadow = true;   // [rx-water] bridge, boat and parapet shadows fall on the silty water
  mesh.name = 'Ganga river';
  return { mesh, flow };
}

// A ghat: stone steps from the bank down into the water at the real location, with a small shrine,
// a saffron flag and a blue name board. Returns step zones for groundAt.
export function buildGhats(ghats, land, terrain, T) {
  const zones = [];
  const stone = new THREE.Color(0xc9b99a), stoneDark = new THREE.Color(0xa89a80), shrine = new THREE.Color(0xf2e8d6), saffron = new THREE.Color(0xf08a1c);
  for (const g of ghats) {
    // nearest water within 260 m (16 directions)
    let best = null;
    for (let a = 0; a < 16; a++) {
      const dx = Math.cos(a / 16 * Math.PI * 2), dz = Math.sin(a / 16 * Math.PI * 2);
      for (let r = 0; r < 260; r += 6) if (land.classAt(g.x + dx * r, g.z + dz * r) === 1) { if (!best || r < best.r) best = { r, dx, dz }; break; }
    }
    if (!best) continue;
    // stand the top step a little back from the water edge
    const ex = g.x + best.dx * Math.max(0, best.r - 14), ez = g.z + best.dz * Math.max(0, best.r - 14);
    const fx = best.dx, fz = best.dz, ux = -fz, uz = fx, W = 34, STEPS = 9, RUN = 1.4;
    const top = terrain.at(ex, ez) + 0.25;
    const B = T.get(ex, ez, 'ghat');
    for (let s = 0; s < STEPS; s++) {
      const y = top - s * 0.42, d0 = s * RUN, d1 = d0 + RUN;
      const P = (d, w, yy) => [ex + fx * d + ux * w, yy, ez + fz * d + uz * w];
      B.quad(P(d0, -W / 2, y), P(d0, W / 2, y), P(d1, W / 2, y), P(d1, -W / 2, y), [0, 1, 0], null, s % 2 ? stone : stoneDark);
      B.quad(P(d1, -W / 2, y), P(d1, W / 2, y), P(d1, W / 2, y - 0.42), P(d1, -W / 2, y - 0.42), [fx, 0, fz], null, stoneDark);
      for (const side of [-1, 1]) B.quad(P(d0, side * W / 2, y), P(d1, side * W / 2, y), P(d1, side * W / 2, WATER_Y - 2), P(d0, side * W / 2, WATER_Y - 2), [ux * side, 0, uz * side], null, stoneDark);
    }
    // landing behind the steps
    const P0 = (d, w, yy) => [ex + fx * d + ux * w, yy, ez + fz * d + uz * w];
    B.quad(P0(-10, -W / 2, top), P0(-10, W / 2, top), P0(0, W / 2, top), P0(0, -W / 2, top), [0, 1, 0], null, stone);
    // shrine (small white box + saffron flag pole) at one end of the landing
    const sx = ex - fx * 6 + ux * (W / 2 - 3), sz = ez - fz * 6 + uz * (W / 2 - 3);
    boxAt(B, sx, top, sz, 2.6, 3.2, 2.6, shrine);
    boxAt(B, sx, top + 3.2, sz, 1.2, 1.6, 1.2, saffron);
    boxAt(B, sx + ux * 2, top, sz + uz * 2, 0.08, 7, 0.08, stoneDark);
    boxAt(B, sx + ux * 2 + fx * 0.6, top + 6.2, sz + uz * 2 + fz * 0.6, 0.05, 0.7, 1.2, saffron);
    zones.push({ ...g, ex, ez, fx, fz, ux, uz, W, top, RUN, STEPS });
  }
  return zones;
}
function boxAt(B, x, y, z, w, h, d, col) {
  const a = [x - w / 2, z - d / 2], b = [x + w / 2, z + d / 2];
  B.quad([a[0], y + h, a[1]], [b[0], y + h, a[1]], [b[0], y + h, b[1]], [a[0], y + h, b[1]], [0, 1, 0], null, col);
  B.quad([a[0], y, a[1]], [b[0], y, a[1]], [b[0], y + h, a[1]], [a[0], y + h, a[1]], [0, 0, -1], null, col);
  B.quad([a[0], y, b[1]], [b[0], y, b[1]], [b[0], y + h, b[1]], [a[0], y + h, b[1]], [0, 0, 1], null, col);
  B.quad([a[0], y, a[1]], [a[0], y, b[1]], [a[0], y + h, b[1]], [a[0], y + h, a[1]], [-1, 0, 0], null, col);
  B.quad([b[0], y, a[1]], [b[0], y, b[1]], [b[0], y + h, b[1]], [b[0], y + h, a[1]], [1, 0, 0], null, col);
}
export function ghatHeight(zones, x, z) {
  for (const g of zones) {
    const dx = x - g.ex, dz = z - g.ez, d = dx * g.fx + dz * g.fz, w = dx * g.ux + dz * g.uz;
    if (Math.abs(w) > g.W / 2 || d < -10 || d > g.RUN * g.STEPS) continue;
    if (d < 0) return g.top;
    return g.top - Math.floor(d / g.RUN) * 0.42;
  }
  return null;
}
