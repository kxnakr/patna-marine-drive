// Ground from the OSM landcover raster (city, Ganga water, sand bars, parks, maidans, fields),
// the river surface, and ghats (steps down to the water at the real ghat locations).
import * as THREE from 'three';
import { GROUND, WATER_Y } from './data.js';
import { Tiles } from './batch.js';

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
  // 1 km tiles of the height grid (only tiles within `keep(x, z)`)
  meshes(material, TILE = 1000, keep = () => true) {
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
        const p = a * D + b, q = (a + 1) * D + b, r = a * D + b + 1, s = (a + 1) * D + b + 1;
        // up-facing in (x north, z east): (q - p) x (r - p) = (+x) x (+z) = -y, so use p, r, q
        idx.push(p, r, q, s, q, r);
      }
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

// Ganga surface: same silt-flow look as the compressed world, as one large subdivided plane.
export function buildWater(land, waterNormal) {
  const ex = land.x1 - land.x0, ez = land.z1 - land.z0;
  const g = new THREE.PlaneGeometry(ez, ex, 64, 40); g.rotateX(-Math.PI / 2);
  // PlaneGeometry after rotateX: its x -> world x? rotateX keeps x; plane's y -> -z. Map plane x to world z.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const px = p.getX(i), pz = p.getZ(i); p.setXYZ(i, -pz + land.x0 + ex / 2, WATER_Y, px + land.z0 + ez / 2); }
  g.computeVertexNormals();
  // the swap above mirrors the plane: make sure it faces up
  if (g.attributes.normal.getY(0) < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } g.computeVertexNormals(); }
  const flow = { value: 0 }, sun = { value: new THREE.Vector3(0, 1, 0) }, daylight = { value: 1 }, sunset = { value: 0 };
  const wm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.37, metalness: 0.08, envMapIntensity: 0.36 });
  wm.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { riverNormals: { value: waterNormal }, flow, daylight, sunset, riverSun: sun });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRiver;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRiver = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRiver; uniform sampler2D riverNormals; uniform float flow, daylight, sunset; uniform vec3 riverSun;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 uv = vRiver.xz;
        vec2 warp = vec2(sin(uv.y*.021+uv.x*.039), sin(uv.x*.012-uv.y*.021)) * .15;
        vec3 broad = texture2D(riverNormals, vec2(uv.x * .025, uv.y * .014 - flow * .013) + warp).rgb;
        vec3 fine = texture2D(riverNormals, vec2(uv.y * .036 + flow * .019, uv.x * .059 - flow * .009) - warp.yx).rgb;
        vec3 distanceWave = texture2D(riverNormals, uv * .00185).rgb;
        float footprint = max(length(dFdx(uv)), length(dFdy(uv)));
        vec2 ripples = (broad.xy - .5) * .24 / (1.0 + .035 * footprint) + (fine.yx - .5) * .30 / (1.0 + .16 * footprint);
        vec3 viewRay = normalize(cameraPosition - vRiver);
        float grazing = pow(1.0 - max(0.0, viewRay.y), 3.2);
        float current = (distanceWave.x - .5) * .021 + (broad.z - 1.0) * .057;
        vec3 sediment = vec3(.128, .105, .073) + current;
        vec3 reflectedSky = mix(vec3(.20, .265, .30), vec3(.27, .278, .31), sunset);
        float facing = max(0.0, dot(normalize(vec2(-viewRay.x, -viewRay.z) + vec2(.0001)), normalize(riverSun.xz)));
        reflectedSky += sunset * vec3(.22, .093, .032) * pow(facing, 7.0);
        diffuseColor.rgb = mix(vec3(.011, .019, .027), mix(sediment, reflectedSky, grazing), daylight);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize((viewMatrix * vec4(normalize(vec3(ripples.x, 1.0, ripples.y)), 0.0)).xyz);`)
      .replace('#include <opaque_fragment>', `
        float glitter = pow(max(0.0, dot(reflect(-riverSun, normalize(vec3(ripples.x, 1.0, ripples.y))), viewRay)), 122.0);
        outgoingLight += vec3(.95, .51, .24) * glitter * daylight * sunset * .14;
        #include <opaque_fragment>`);
  };
  wm.customProgramCacheKey = () => 'ganga-real-silt';
  const mesh = new THREE.Mesh(g, wm);
  mesh.matrixAutoUpdate = false;
  return { mesh, flow, sun, daylight, sunset };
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
