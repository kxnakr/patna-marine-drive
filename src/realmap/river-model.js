// [real-river] The river side of the real map as a 10 m height grid (pure JS, no three.js, so it can be
// checked in node). Built from the OSM land raster and the Ganga Path centreline:
//  - region R: everything on the river side of the eastbound (river-side) carriageway, found by flood
//    fill from the north edge with the road as a wall (extended past both road ends)
//  - inside R: the OSM water polygon is the dry-season channel; a sand beach runs round its edge, the
//    land between the road and the channel (and every island / the far bank) is the sandy floodplain
//    (diara) at ~1 m above the water, with seasonal fields where it is wide.
// Frame: x = metres north, z = metres east (see data.js).
import { WATER_Y } from './data.js';

export const G2 = 10;            // grid step (m); every second node coincides with the 20 m Terrain grid

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const SQ2 = Math.SQRT2;

// two-pass chamfer distance (metres) to the nearest seed node
function chamfer(seed, NX, NZ, G) {
  const N = NX * NZ, d = new Float32Array(N), A = G, B = G * SQ2;
  for (let k = 0; k < N; k++) d[k] = seed[k] ? 0 : 1e9;
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
    const k = i * NZ + j; let v = d[k]; if (v === 0) continue;
    if (i > 0) { const u = k - NZ; v = Math.min(v, d[u] + A); if (j > 0) v = Math.min(v, d[u - 1] + B); if (j < NZ - 1) v = Math.min(v, d[u + 1] + B); }
    if (j > 0) v = Math.min(v, d[k - 1] + A);
    d[k] = v;
  }
  for (let i = NX - 1; i >= 0; i--) for (let j = NZ - 1; j >= 0; j--) {
    const k = i * NZ + j; let v = d[k]; if (v === 0) continue;
    if (i < NX - 1) { const u = k + NZ; v = Math.min(v, d[u] + A); if (j > 0) v = Math.min(v, d[u - 1] + B); if (j < NZ - 1) v = Math.min(v, d[u + 1] + B); }
    if (j < NZ - 1) v = Math.min(v, d[k + 1] + A);
    d[k] = v;
  }
  return d;
}

export class RiverModel {
  // land: Land (classAt), eb: Carriageway (river-side carriageway, outward normal = river)
  constructor(land, eb) {
    const G = G2;
    this.x0 = land.x0; this.z0 = land.z0;
    const NX = this.NX = Math.floor((land.x1 - land.x0) / G) + 1, NZ = this.NZ = Math.floor((land.z1 - land.z0) / G) + 1;
    const N = NX * NZ;
    // ---- wall along the road (1 = road / city side, 2 = under the river half of the deck)
    const wall = new Uint8Array(N);
    const mark = (px, pz, nx, nz, rad) => {
      const ci = Math.round((px - this.x0) / G), cj = Math.round((pz - this.z0) / G);
      for (let a = -rad; a <= rad; a++) for (let b = -rad; b <= rad; b++) {
        const i = ci + a, j = cj + b; if (i < 0 || j < 0 || i >= NX || j >= NZ) continue;
        const k = i * NZ + j, x = this.x0 + i * G, z = this.z0 + j * G;
        const u = (x - px) * nx + (z - pz) * nz;
        if (u <= 3) wall[k] = 1; else if (!wall[k]) wall[k] = 2;
      }
    };
    for (let i = 0; i < eb.n; i++) mark(eb.x[i], eb.z[i], eb.nx[i], eb.nz[i], 1);
    // extend the wall past both ends of the road to the raster edge
    const extend = (i, sgn) => {
      let x = eb.x[i], z = eb.z[i]; const tx = eb.tx[i] * sgn, tz = eb.tz[i] * sgn;
      for (let s = 0; s < 40000; s += 5) {
        x += tx * 5; z += tz * 5;
        if (x < land.x0 || x > land.x1 || z < land.z0 || z > land.z1) break;
        mark(x, z, eb.nx[i], eb.nz[i], 1);
      }
    };
    extend(0, -1); extend(eb.n - 1, 1);
    // ---- flood fill from the north edge
    const R = this.R = new Uint8Array(N);
    const stack = new Int32Array(N); let sp = 0;
    for (let j = 0; j < NZ; j++) { const k = (NX - 1) * NZ + j; if (!wall[k]) { R[k] = 1; stack[sp++] = k; } }
    while (sp) {
      const k = stack[--sp], i = (k / NZ) | 0, j = k - i * NZ;
      if (i > 0 && !R[k - NZ] && !wall[k - NZ]) { R[k - NZ] = 1; stack[sp++] = k - NZ; }
      if (i < NX - 1 && !R[k + NZ] && !wall[k + NZ]) { R[k + NZ] = 1; stack[sp++] = k + NZ; }
      if (j > 0 && !R[k - 1] && !wall[k - 1]) { R[k - 1] = 1; stack[sp++] = k - 1; }
      if (j < NZ - 1 && !R[k + 1] && !wall[k + 1]) { R[k + 1] = 1; stack[sp++] = k + 1; }
    }
    for (let k = 0; k < N; k++) if (wall[k] === 2) R[k] = 1;
    // ---- distances: to water, to land, to the road wall
    const water = new Uint8Array(N), landN = new Uint8Array(N), road = new Uint8Array(N);
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      const k = i * NZ + j, w = land.classAt(this.x0 + i * G, this.z0 + j * G) === 1;
      water[k] = w ? 1 : 0; landN[k] = w ? 0 : 1; road[k] = wall[k] ? 1 : 0;
    }
    const dW = chamfer(water, NX, NZ, G), dL = chamfer(landN, NX, NZ, G);
    this.dRoad = chamfer(road, NX, NZ, G);
    // signed distance to the polygon edge: + in the water, - on land
    const D = this.D = new Float32Array(N);
    for (let k = 0; k < N; k++) D[k] = water[k] ? dL[k] : -dW[k];
    // the mask has 8 m cells, so its edge is a staircase and so is every contour of the distance:
    // two box blurs round the steps off into a natural bank line
    const tmp = new Float32Array(N);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
        let s = 0, n = 0; for (let b = Math.max(0, j - 2); b <= Math.min(NZ - 1, j + 2); b++) { s += D[i * NZ + b]; n++; }
        tmp[i * NZ + j] = s / n;
      }
      for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
        let s = 0, n = 0; for (let a = Math.max(0, i - 2); a <= Math.min(NX - 1, i + 2); a++) { s += tmp[a * NZ + j]; n++; }
        D[i * NZ + j] = s / n;
      }
    }
    // ---- heights
    const H = this.H = new Float32Array(N);
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      const k = i * NZ + j; if (!R[k]) { H[k] = NaN; continue; }
      const x = this.x0 + i * G, z = this.z0 + j * G;
      H[k] = this.profile(x, z, D[k], this.dRoad[k]);
    }
    // ---- the floodplain joined to the embankment (mainland) vs islands and the far bank
    const main = this.main = new Uint8Array(N); sp = 0;
    const dry = (k) => R[k] === 1 && H[k] > WATER_Y + 0.05;
    for (let k = 0; k < N; k++) if (dry(k) && this.dRoad[k] < 30) { main[k] = 1; stack[sp++] = k; }
    while (sp) {
      const k = stack[--sp], i = (k / NZ) | 0, j = k - i * NZ;
      for (const q of [i > 0 ? k - NZ : -1, i < NX - 1 ? k + NZ : -1, j > 0 ? k - 1 : -1, j < NZ - 1 ? k + 1 : -1])
        if (q >= 0 && !main[q] && dry(q)) { main[q] = 1; stack[sp++] = q; }
    }
  }
  floodplain(x, z) {
    return WATER_Y + 0.95 + 0.24 * Math.sin(x * 0.013 + z * 0.007) * Math.sin(z * 0.011 - x * 0.004) + 0.08 * Math.sin(x * 0.051 + z * 0.031);
  }
  beach(x, z) { return 18 + 20 * (0.5 + 0.5 * Math.sin(z * 0.0037 + x * 0.0021) * Math.sin(z * 0.0011 + 1.3)); }
  // ground height from the signed water distance D and the distance to the road
  profile(x, z, D, dRoad) {
    const FP = this.floodplain(x, z), s = D - this.beach(x, z);
    let h;
    if (s <= 0) { const t = Math.min(1, -s / 40); h = WATER_Y - 0.06 + (FP - WATER_Y + 0.06) * (1 - (1 - t) * (1 - t)); }
    else h = WATER_Y - 0.06 - Math.min(5.5, 0.3 + s * 0.055);
    // the embankment toe: keep the ground just under the stone pitching
    if (dRoad < 34) h = Math.min(h, -10.4 + (h + 10.4) * smooth(22, 34, dRoad));
    return h;
  }
  idx(x, z) { return Math.round((x - this.x0) / G2) * this.NZ + Math.round((z - this.z0) / G2); }
  inR(x, z) { const i = Math.round((x - this.x0) / G2), j = Math.round((z - this.z0) / G2); return i >= 0 && j >= 0 && i < this.NX && j < this.NZ && this.R[i * this.NZ + j] === 1; }
  // bilinear-ish sample of a node field (nearest node)
  sample(arr, x, z) { const i = Math.max(0, Math.min(this.NX - 1, Math.round((x - this.x0) / G2))), j = Math.max(0, Math.min(this.NZ - 1, Math.round((z - this.z0) / G2))); return arr[i * this.NZ + j]; }
}
