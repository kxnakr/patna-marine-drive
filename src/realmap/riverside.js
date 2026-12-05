// [real-river] The river side of the real-scale map: stone-pitched embankment slope, ghats at their real
// positions (stairs from the road down to the sand / water, gates, chhatris, the Gandhi Ghat aarti
// platforms), the sandy floodplain and diara with seasonal fields, the Ganga channel bed, kans grass,
// the far bank's tree line, country boats and the sand that blows onto the road at Digha.
// Heights live in a 10 m grid (river-model.js) that replaces the 20 m Terrain in the river region, so
// everything here is walkable through terrain.at / groundAt.
import * as THREE from 'three';
import { A, pbrTop } from '../assets.js';
import * as TX from '../tex.js';
import { countryBoat, naavMaterial, naavBoatman, NAAV_DRAFT } from '../patna.js';   // [rx-water]
import { buildRiverLife } from './river-life.js';   // [rx-water]
import { tintPatch } from '../geo.js';   // [rx-water]
import { box, cyl, paint, merge, rng } from '../geo.js';
import { Tiles } from './batch.js';
import { GROUND, WATER_Y, CW_OUT, PARAPET } from './data.js';
import { RiverModel, G2 } from './river-model.js';
import { splatMaterial, pitchingMaterial as stonePitching } from '../ground-pbr.js';   // [rx-ground]
import { impostorCard, impostorMaterial, treeMatrix, pickSpecies, speciesTint } from './trees.js';   // [rx-ground]
import { promenadeAt, PU1 as PROM_U1, PY as PROM_Y, BANK_TOP, LEDGE as PROM_LEDGE } from './promenade.js';   // real-life

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const LON_M = 111320 * Math.cos(25.62 * Math.PI / 180);   // metres per degree east at lat0 (data.js frame)

// Ghats missing from the OSM extract: placed on the riverfront at their known longitude (approximate).
const EXTRA_GHATS = [
  { n: 'Bans Ghat', hi: 'बांस घाट', lon: 85.1290 },
  { n: 'Collectorate Ghat', hi: 'कलेक्टरेट घाट', lon: 85.1430 },
  { n: 'Kali Ghat', hi: 'काली घाट', lon: 85.1640 },
  { n: 'Gandhi Ghat', hi: 'गांधी घाट', lon: 85.1735, aarti: true },
  { n: 'Mahendru Ghat', hi: 'महेन्द्रू घाट', lon: 85.1815 },
];
const RENAME = { 'Ganga Ghat entranvr': ['LCT Ghat', 'एल.सी.टी. घाट'], Gaighat: ['Gai Ghat', 'गाय घाट'], 'Digha Ghat': ['Digha Ghat', 'दीघा घाट'], 'Dhobi Ghat': ['Dhobi Ghat', 'धोबी घाट'] };

// at-grade ghat: landing behind the parapet gap, then 40 steps down the 1:2 embankment
const AG = { UL: PARAPET + 0.15 + 2.5, N: 40, RUN: 0.5, Y0: 0.02, YB: -9.88, LAND: 6 };
AG.RISE = (AG.Y0 - AG.YB) / AG.N; AG.UB = AG.UL + AG.N * AG.RUN;
// ghat under the viaduct: platform at ground level from under the deck, then broad steps into the water
const EV = { U0: -8, U1: 16, N: 12, RUN: 1.1, RISE: 0.34, Y: GROUND + 0.3 };

// Snap the ghats onto the river side of the river-side carriageway.
export function ghatSites(poiGhats, eb) {
  const out = [];
  const add = (n, hi, i, extra = {}) => {
    i = Math.max(6, Math.min(eb.n - 7, i));
    if (i < 30 || i > eb.n - 30) return;                     // beyond the road ends (turnaround pads)
    if (out.some((o) => Math.abs(o.s - eb.s[i]) < 260)) return;
    const elevated = eb.b[i] === 1;
    const W = extra.aarti ? 70 : elevated ? 44 : 14;
    out.push({ n, hi, i, s: eb.s[i], ox: eb.x[i], oz: eb.z[i], nx: eb.nx[i], nz: eb.nz[i], tx: eb.tx[i], tz: eb.tz[i], elevated, W, ...extra,
      x: eb.x[i] + eb.nx[i] * 20, z: eb.z[i] + eb.nz[i] * 20 });
  };
  for (const g of poiGhats) {
    if (!RENAME[g.n] && !/patna ghat/i.test(g.n)) continue;   // skip the railway line / the ghat west of the road end
    let bi = 0, bd = Infinity;
    for (let i = 0; i < eb.n; i++) { const d = (eb.x[i] - g.x) ** 2 + (eb.z[i] - g.z) ** 2; if (d < bd) { bd = d; bi = i; } }
    const [n, hi] = RENAME[g.n] || [g.n, g.hi || g.n];
    add(n, hi, bi, { osm: true });
  }
  for (const g of EXTRA_GHATS) {
    const z = (g.lon - 85.14) * LON_M;
    let bi = 0, bd = Infinity;
    for (let i = 0; i < eb.n; i++) { const d = Math.abs(eb.z[i] - z); if (d < bd) { bd = d; bi = i; } }
    add(g.n, g.hi, bi, { approx: true, aarti: !!g.aarti });
  }
  out.sort((a, b) => a.s - b.s);
  return out;
}

// Options for road.js: the river-side slope is built here, and the parapet opens at the at-grade ghats.
export function riverRoadOptions(sites) {
  const ag = sites.filter((s) => !s.elevated);
  return {
    noRiverSlope: true,
    gap: (c, i) => {
      if (c.dir !== 1) return false;
      const x = (c.x[i] + c.x[i + 1]) / 2, z = (c.z[i] + c.z[i + 1]) / 2;
      return ag.some((g) => Math.abs((x - g.ox) * g.tx + (z - g.oz) * g.tz) < g.W / 2 + 2.3 && Math.abs((x - g.ox) * g.nx + (z - g.oz) * g.nz) < 30);
    },
  };
}

// ------------------------------------------------------------------------------------------------
export function buildRiverside(scene, { land, terrain, eb, sites, stream, quality = {}, R = rng(20251205) }) {
  const t0 = performance.now();
  const M = new RiverModel(land, eb);
  const { NX, NZ, H, D } = M;
  const add = (m, range) => { scene.add(m); if (range) stream.add(m, range); return m; };
  const rr = (a, b) => a + R() * (b - a);
  const local = (g, x, z) => ({ u: (x - g.ox) * g.nx + (z - g.oz) * g.nz, w: (x - g.ox) * g.tx + (z - g.oz) * g.tz });
  const P = (g, u, w, y) => [g.ox + g.nx * u + g.tx * w, y, g.oz + g.nz * u + g.tz * w];

  // ---------- carve the water up to the steps of the ghats under the viaduct ----------
  for (const g of sites) {
    if (!g.elevated) continue;
    // the platform runs out from under the viaduct to the river's edge (polygon edge straight out)
    let uw = 400;
    for (let u = 8; u < 400; u += 4) { const x = g.ox + g.nx * u, z = g.oz + g.nz * u; if (M.sample(D, x, z) > -6) { uw = u; break; } }
    // (sand in front, as at Collectorate Ghat in the dry season: a short flight down onto the sand)
    g.U0 = EV.U0; g.U1 = uw > 120 ? EV.U1 : Math.max(EV.U1, uw - 4); g.N = uw > 120 ? 2 : EV.N;
    // where the viaduct stands out in the river bed, the ghat is on the city bank behind it, stepping down towards the deck
    let ub = 0;
    for (let u = 0; u > -400; u -= 4) { const x = g.ox + g.nx * u, z = g.oz + g.nz * u; if (M.sample(D, x, z) < -4) { ub = u; break; } }
    if (ub < -14) { g.U0 = ub - 12; g.U1 = ub + 3; g.bank = true; }
    const r = g.W / 2 + 200;
    const i0 = Math.max(0, Math.floor((g.ox - r - M.x0) / G2)), i1 = Math.min(NX - 1, Math.ceil((g.ox + r - M.x0) / G2));
    const j0 = Math.max(0, Math.floor((g.oz - r - M.z0) / G2)), j1 = Math.min(NZ - 1, Math.ceil((g.oz + r - M.z0) / G2));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = i * NZ + j; if (!M.R[k]) continue;
      const { u, w } = local(g, M.x0 + i * G2, M.z0 + j * G2), aw = Math.abs(w);
      if (g.bank) continue;
      if (u > g.U0 - 2 && u < g.U1 + 1 && aw < g.W / 2 + 2) { H[k] = Math.min(H[k], EV.Y - 0.15); continue; }
      if (u < g.U1 - 2 || u > g.U1 + 170) continue;
      const wt = smooth(g.W / 2 + 40, g.W / 2 + 4, aw) * smooth(g.U1 + 170, g.U1 + 90, u) * smooth(-45, -12, D[k]);
      const target = WATER_Y - 0.6 - (u - g.U1) * 0.05;
      H[k] = H[k] + (Math.min(H[k], target) - H[k]) * wt;
    }
  }

  // ---------- hand the river region to the 20 m Terrain ----------
  const TNZ = terrain.nz, TNX = terrain.nx;
  const mine = new Uint8Array(TNX * TNZ);
  for (let I = 0; I + 1 < TNX; I++) for (let J = 0; J + 1 < TNZ; J++) {
    let all = 1;
    for (let a = 0; a <= 2 && all; a++) for (let b = 0; b <= 2; b++) { const i = 2 * I + a, j = 2 * J + b; if (i >= NX || j >= NZ || !M.R[i * NZ + j]) { all = 0; break; } }
    mine[I * TNZ + J] = all;
  }
  for (let I = 0; I < TNX; I++) for (let J = 0; J < TNZ; J++) {
    const i = 2 * I, j = 2 * J; if (i >= NX || j >= NZ) continue;
    const k = i * NZ + j; if (M.R[k]) terrain.h[I * TNZ + J] = H[k];
  }
  // where the coarse terrain draws a cell, the fine nodes on its edges follow its straight edges
  const TH = terrain.h;
  for (let I = 0; I + 1 < TNX; I++) for (let J = 0; J + 1 < TNZ; J++) {
    if (mine[I * TNZ + J]) continue;
    const a = TH[I * TNZ + J], b = TH[(I + 1) * TNZ + J], c = TH[I * TNZ + J + 1], d = TH[(I + 1) * TNZ + J + 1];
    const set = (i, j, v) => { if (i < NX && j < NZ) H[i * NZ + j] = v; };
    set(2 * I + 1, 2 * J, (a + b) / 2); set(2 * I + 1, 2 * J + 2, (c + d) / 2);
    set(2 * I, 2 * J + 1, (a + c) / 2); set(2 * I + 2, 2 * J + 1, (b + d) / 2);
  }
  const fineAt = (x, z) => {
    const fx = (x - M.x0) / G2, fz = (z - M.z0) / G2;
    const i = Math.max(0, Math.min(NX - 2, Math.floor(fx))), j = Math.max(0, Math.min(NZ - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j));
    const a = H[i * NZ + j], b = H[(i + 1) * NZ + j], c = H[i * NZ + j + 1], d = H[(i + 1) * NZ + j + 1];
    if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
    return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  };
  const isMine = (x, z) => {
    const I = Math.floor((x - terrain.x0) / terrain.G), J = Math.floor((z - terrain.z0) / terrain.G);
    return I >= 0 && J >= 0 && I < TNX - 1 && J < TNZ - 1 && mine[I * TNZ + J] === 1;
  };
  const baseAt = terrain.at.bind(terrain);
  terrain.at = (x, z) => (isMine(x, z) ? fineAt(x, z) : baseAt(x, z));
  const groundY = (x, z) => terrain.at(x, z);
  const wet = (x, z) => M.inR(x, z) && groundY(x, z) < WATER_Y - 0.45;

  // ---------- floodplain / diara / channel bed mesh (1 km tiles, 10 m grid) ----------
  const fieldMat = floodplainMaterial();
  // [rx-ground] per-vertex layer weights for the PBR splat: (sand, wet sand / silt, grass, channel mud)
  const gwAt = (x, z, d, dr, mainK) => {
    const s = d - M.beach(x, z);
    const n2 = 0.5 + 0.5 * Math.sin(x * 0.0093 + z * 0.0051 + Math.sin(z * 0.0031) * 2) * Math.sin(z * 0.0079 - x * 0.0047);
    let grass = smooth(0.55, 0.85, n2) * smooth(30, 60, dr) * smooth(-20, -60, s) * 0.6;
    grass = Math.max(grass, (mainK ? 0.25 * smooth(700, 1600, dr) : 0.8) * smooth(-30, -160, s));
    const wet = smooth(-16, -1, s), mud = smooth(1, 8, s);
    return [Math.max(0.05, 1 - grass - wet), wet, grass, mud];
  };
  // field strips run out from the embankment towards the river: the road normal, on a smooth 200 m lattice
  const BL = 200, BX = Math.ceil((land.x1 - land.x0) / BL) + 1, BZ = Math.ceil((land.z1 - land.z0) / BL) + 1, bdir = new Float32Array(BX * BZ * 2);
  for (let a = 0; a < BX; a++) for (let b = 0; b < BZ; b++) {
    const x = land.x0 + a * BL, z = land.z0 + b * BL; let bi = 0, bd = Infinity;
    for (let i = 0; i < eb.n; i += 8) { const d = (eb.x[i] - x) ** 2 + (eb.z[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    bdir[(a * BZ + b) * 2] = eb.nx[bi]; bdir[(a * BZ + b) * 2 + 1] = eb.nz[bi];
  }
  const gradDir = (x, z) => {
    const fa = (x - land.x0) / BL, fb = (z - land.z0) / BL, a = Math.min(BX - 2, Math.floor(fa)), b = Math.min(BZ - 2, Math.floor(fb)), ta = fa - a, tb = fb - b;
    let dx = 0, dz = 0;
    for (const [da, db, w] of [[0, 0, (1 - ta) * (1 - tb)], [1, 0, ta * (1 - tb)], [0, 1, (1 - ta) * tb], [1, 1, ta * tb]]) { const o = ((a + da) * BZ + b + db) * 2; dx += bdir[o] * w; dz += bdir[o + 1] * w; }
    const L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L];
  };
  const PER = 50;   // 20 m cells per 1 km tile
  let fpTris = 0;
  for (let TI = 0; TI * PER < TNX - 1; TI++) for (let TJ = 0; TJ * PER < TNZ - 1; TJ++) {
    const I0 = TI * PER, J0 = TJ * PER, I1 = Math.min(TNX - 1, I0 + PER), J1 = Math.min(TNZ - 1, J0 + PER);
    // only tiles near the road corridor (the far bank beyond ~3.5 km is lost in the haze anyway)
    let near = false;
    for (const [a, b] of [[I0, J0], [I1, J0], [I0, J1], [I1, J1], [(I0 + I1) >> 1, (J0 + J1) >> 1]]) if (M.dRoad[Math.min(NX - 1, 2 * a) * NZ + Math.min(NZ - 1, 2 * b)] < 3600) near = true;
    if (!near) continue;
    const i0 = 2 * I0, j0 = 2 * J0, i1 = Math.min(NX - 1, 2 * I1), j1 = Math.min(NZ - 1, 2 * J1), Wd = j1 - j0 + 1;
    const remap = new Int32Array((i1 - i0 + 1) * Wd).fill(-1), pos = [], col = [], fld = [], idx = [];
    const vert = (i, j) => {
      const l = (i - i0) * Wd + (j - j0); if (remap[l] >= 0) return remap[l];
      const k = i * NZ + j, x = M.x0 + i * G2, z = M.z0 + j * G2, h = H[k], d = D[k], dr = M.dRoad[k];
      pos.push(x, h, z);
      col.push(...gwAt(x, z, d, dr, M.main[k]));   // [rx-ground]
      const patch = smooth(-0.2, 0.25, Math.sin(x * 0.0041 - z * 0.0023 + 0.6) * Math.sin(z * 0.0029 + x * 0.0011) + 0.15);
      const fm = smooth(-70, -150, d) * smooth(34, 60, dr) * patch;
      const [dx, dz] = fm > 0.01 ? gradDir(x, z) : [1, 0];
      fld.push(fm, dx, dz);
      return (remap[l] = pos.length / 3 - 1);
    };
    for (let I = I0; I < I1; I++) for (let J = J0; J < J1; J++) {
      if (!mine[I * TNZ + J]) continue;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
        const i = 2 * I + a, j = 2 * J + b;
        const p = vert(i, j), q = vert(i + 1, j), r = vert(i, j + 1), s = vert(i + 1, j + 1);
        idx.push(p, r, q, s, q, r);
      }
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('gw', new THREE.Float32BufferAttribute(col, 4));   // [rx-ground] splat weights
    g.setAttribute('fld', new THREE.Float32BufferAttribute(fld, 3));
    g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, fieldMat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.name = 'floodplain ' + TI + ':' + TJ;
    add(m, 3600); fpTris += idx.length / 3;
  }

  // ---------- stone-pitched embankment slope on the river side ----------
  const agSites = sites.filter((s) => !s.elevated);
  const inGhat = (x, z, pad) => agSites.some((g) => { const l = local(g, x, z); return Math.abs(l.w) < g.W / 2 + pad && Math.abs(l.u) < 40; });
  const ST = new Tiles(500);
  {
    const Q = (i, u, y) => [eb.x[i] + eb.nx[i] * u, y, eb.z[i] + eb.nz[i] * u];
    const u0 = PARAPET + 0.15, u1 = u0 + 20, u2 = u1 + 2.6;
    for (let i = 0; i + 1 < eb.n; i++) {
      if (eb.b[i] === 1 || eb.b[i + 1] === 1) continue;
      const j = i + 1, mx = (eb.x[i] + eb.x[j]) / 2, mz = (eb.z[i] + eb.z[j]) / 2;
      if (inGhat(mx, mz, 0.6)) continue;
      const v0 = eb.s[i] / 2.5, v1 = eb.s[j] / 2.5, up = [eb.nx[i], 2, eb.nz[i]];
      const B = ST.get(mx, mz, 'pitch');
      // real-life: where the promenade runs, the pitching starts under its outer edge (steeper, same toe)
      const pr = promenadeAt(eb, i) && promenadeAt(eb, j), ua = pr ? PROM_U1 : u0, ya = pr ? BANK_TOP : -0.4;
      B.quad(Q(i, ua, ya), Q(j, ua, ya), Q(j, u1, -10.3), Q(i, u1, -10.3), up, [[pr ? 3 : 0, v0], [pr ? 3 : 0, v1], [8.9, v1], [8.9, v0]]);
      B.quad(Q(i, u1, -10.3), Q(j, u1, -10.3), Q(j, u2, -11.6), Q(i, u2, -11.6), up, [[8.9, v0], [8.9, v1], [10.1, v1], [10.1, v0]]);
    }
  }
  const pitchMat = stonePitching({ waterY: WATER_Y });   // [rx-ground] real stone pitching PBR, world-scaled
  for (const m of ST.meshes({ pitch: pitchMat })) add(m, 2600);

  // ---------- ghats ----------
  const GT = new Tiles(500), props = [], boards = [];
  const cStone = new THREE.Color(0xcdbb9a), cStoneD = new THREE.Color(0xb3a283), cWall = new THREE.Color(0xc2a77f), cPlat = new THREE.Color(0xd2c4a6);
  const stepsAt = (B, g, u0, y0, N, run, rise, W) => {
    for (let k = 0; k < N; k++) {
      const y = y0 - (k + 1) * rise, a = u0 + k * run, b = a + run, c = k % 2 ? cStone : cStoneD;
      B.quad(P(g, a, -W / 2, y), P(g, a, W / 2, y), P(g, b, W / 2, y), P(g, b, -W / 2, y), [0, 1, 0], null, c);
      B.quad(P(g, a, -W / 2, y + rise), P(g, a, W / 2, y + rise), P(g, a, W / 2, y), P(g, a, -W / 2, y), [g.nx, 0, g.nz], null, cStoneD);
    }
  };
  const slab = (B, g, ua, ub, wa, wb, y, yb, c) => {   // box in the ghat frame (top + 4 sides)
    B.quad(P(g, ua, wa, y), P(g, ua, wb, y), P(g, ub, wb, y), P(g, ub, wa, y), [0, 1, 0], null, c);
    B.quad(P(g, ua, wa, y), P(g, ua, wb, y), P(g, ua, wb, yb), P(g, ua, wa, yb), [-g.nx, 0, -g.nz], null, cStoneD);
    B.quad(P(g, ub, wa, y), P(g, ub, wb, y), P(g, ub, wb, yb), P(g, ub, wa, yb), [g.nx, 0, g.nz], null, cStoneD);
    B.quad(P(g, ua, wa, y), P(g, ub, wa, y), P(g, ub, wa, yb), P(g, ua, wa, yb), [-g.tx, 0, -g.tz], null, cStoneD);
    B.quad(P(g, ua, wb, y), P(g, ub, wb, y), P(g, ub, wb, yb), P(g, ua, wb, yb), [g.tx, 0, g.tz], null, cStoneD);
  };
  // sloping side wall (cheek) from (ua, ya) to (ub, yb) at w in [wa, wb]
  const cheek = (B, g, ua, ya, ub, yb, wa, wb, bottom) => {
    B.quad(P(g, ua, wa, ya), P(g, ua, wb, ya), P(g, ub, wb, yb), P(g, ub, wa, yb), [g.nx * 0.3, 1, g.nz * 0.3], null, cWall);
    for (const w of [wa, wb]) B.quad(P(g, ua, w, ya), P(g, ub, w, yb), P(g, ub, w, bottom), P(g, ua, w, bottom), [g.tx * Math.sign(w), 0, g.tz * Math.sign(w)], null, cWall);
    B.quad(P(g, ub, wa, yb), P(g, ub, wb, yb), P(g, ub, wb, bottom), P(g, ub, wa, bottom), [g.nx, 0, g.nz], null, cWall);
  };
  const ob = (g, u, w) => ({ x: g.ox + g.nx * u + g.tx * w, z: g.oz + g.nz * u + g.tz * w });
  const yawOf = (g) => Math.atan2(g.nx, g.nz);
  const chhatri = (g, u, w, y, s = 1) => {
    const { x, z } = ob(g, u, w), parts = [];
    parts.push(paint(box(3.4 * s, 0.5, 3.4 * s, x, y + 0.25, z), 0xc9b08a));
    for (const a of [-1, 1]) for (const b of [-1, 1]) parts.push(paint(cyl(0.13 * s, 0.16 * s, 2.5 * s, 8, x + a * 1.3 * s, y + 0.5 + 1.25 * s, z + b * 1.3 * s), 0xeee4d0));
    parts.push(paint(box(3.3 * s, 0.28 * s, 3.3 * s, x, y + 0.5 + 2.5 * s + 0.14 * s, z), 0xe2d4ba));
    const dome = new THREE.SphereGeometry(1.45 * s, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2); dome.translate(x, y + 0.5 + 2.78 * s, z);
    parts.push(paint(dome, 0xf1e8d8));
    parts.push(paint(cyl(0.05, 0.12, 0.7 * s, 6, x, y + 0.5 + 4.5 * s, z), 0xb88a3a));
    props.push(...parts);
  };
  const flag = (g, u, w, y, h = 7) => {
    const { x, z } = ob(g, u, w);
    props.push(paint(cyl(0.05, 0.07, h, 6, x, y + h / 2, z), 0x8a7a64));
    const f = new THREE.BufferGeometry();
    f.setAttribute('position', new THREE.Float32BufferAttribute([0, h, 0, 0, h - 0.9, 0, 1.4, h - 0.3, 0.15], 3)); f.computeVertexNormals();
    f.rotateY(yawOf(g) + 1.2); f.translate(x, y, z);
    props.push(paint(f, 0xe8781e));
  };
  const temple = (g, u, w, y) => {   // small shikhara shrine
    const { x, z } = ob(g, u, w);
    props.push(paint(box(3, 0.4, 3, x, y + 0.2, z), 0xb59a78), paint(box(2.2, 2.2, 2.2, x, y + 1.5, z), 0xefe2c8));
    const sh = new THREE.ConeGeometry(1.45, 3.2, 8, 1); sh.translate(x, y + 4.2, z); props.push(paint(sh, 0xe9d3b0));
    props.push(paint(cyl(0.18, 0.28, 0.3, 8, x, y + 5.95, z), 0xc0943e));
    props.push(paint(box(0.06, 1.3, 0.8, x + g.nx * 1.12, y + 1.1, z + g.nz * 1.12, yawOf(g)), 0x3a2a20));
    flag(g, u, w + 1.6, y + 2.6, 3.5);
  };
  const board = (g, u, w, y, wide, faceRoad) => {
    const t = TX.signTexture([g.hi, g.n.toUpperCase()], { w: 512, h: 170, bg: '#1b4e77', font: (i) => (i ? 'bold 50px Arial' : 'bold 54px "Kohinoor Devanagari", "Noto Sans Devanagari", sans-serif') });
    const pl = new THREE.PlaneGeometry(wide, wide * 170 / 512);
    pl.rotateY(yawOf(g) + (faceRoad ? Math.PI : 0));
    const { x, z } = ob(g, u, w); pl.translate(x, y, z);
    boards.push(new THREE.Mesh(pl, new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 })));
  };
  const zones = [];
  for (const g of sites) {
    const B = GT.get(g.ox, g.oz, 'ghat'), W = g.W;
    if (!g.elevated) {
      // real-life: on the promenade the landing is the paving itself and the steps start at its railing
      const pr = g.prom = promenadeAt(eb, g.i);
      const UL = g.UL = pr ? PROM_U1 : AG.UL, Y0 = g.Y0 = pr ? PROM_Y : AG.Y0;
      g.RUN = (AG.UB - UL) / AG.N; g.RISE = (Y0 - AG.YB) / AG.N;
      const gU = pr ? PROM_U1 - 0.3 : PARAPET - 0.1, gY = pr ? PROM_Y : 1.12;
      // landing through the parapet gap, steps down the embankment, landing on the sand
      if (!pr) slab(B, g, CW_OUT, UL, -W / 2, W / 2, Y0, -0.6, cPlat);   // real-life: else the promenade paving is the landing
      stepsAt(B, g, UL, Y0, AG.N, g.RUN, g.RISE, W);
      slab(B, g, AG.UB, AG.UB + AG.LAND, -W / 2 - 0.6, W / 2 + 0.6, AG.YB, -10.7, cPlat);
      for (const sd of [-1, 1]) {
        const wa = sd * W / 2, wb = sd * (W / 2 + 0.6);
        const lo = Math.min(wa, wb), hi = Math.max(wa, wb);
        // piers continuing the parapet (wide enough to cover the parapet's 4 m cut), then the cheek wall
        if (pr) {   // real-life: piers end the promenade railing on both sides of the opening
          const pa = sd > 0 ? W / 2 : -W / 2 - 1.4, pb = sd > 0 ? W / 2 + 1.4 : -W / 2;
          slab(B, g, PROM_U1 - PROM_LEDGE - 0.15, PROM_U1 + 0.02, pa, pb, PROM_Y + 0.9, BANK_TOP - 0.3, cWall);
          cheek(B, g, PROM_U1 + 0.02, PROM_Y + 0.9, AG.UB, AG.YB + 0.9, lo, hi, -10.6);
        } else {
          const pa = sd > 0 ? W / 2 : -W / 2 - 4.6, pb = sd > 0 ? W / 2 + 4.6 : -W / 2;
          slab(B, g, CW_OUT - 0.05, PARAPET + 0.3, pa, pb, 1.12, -0.5, cWall);
          cheek(B, g, PARAPET + 0.3, 1.12, AG.UB, AG.YB + 0.9, lo, hi, -10.6);
        }
        // gate pillars on the piers + lintel with the name board
        const { x, z } = ob(g, gU, sd * (W / 2 + (pr ? 0.7 : 1.2)));
        const pY = pr ? PROM_Y + 0.9 : gY;
        props.push(paint(box(1.0, 5.2, 1.0, x, pY + 2.6, z, yawOf(g)), 0xe6d8c0), paint(box(1.3, 0.5, 1.3, x, pY + 5.45, z, yawOf(g)), 0xd07a2a));
      }
      const L = ob(g, gU, 0), lY = (pr ? PROM_Y + 0.9 : gY) + 5.18;
      props.push(paint(box(W + (pr ? 2.4 : 3.4), 0.9, 0.8, L.x, lY, L.z, yawOf(g) + Math.PI / 2), 0xe6d8c0));
      board(g, gU - 0.45, 0, lY, Math.min(9, W * 0.6), true);
      board(g, gU + 0.45, 0, lY, Math.min(9, W * 0.6), false);
      const yb = AG.YB;
      chhatri(g, AG.UB + 3, W / 2 + 4.5, yb - 0.1);
      if (/Digha/.test(g.n)) temple(g, AG.UB + 4, -W / 2 - 5, yb - 0.1); else flag(g, AG.UB + 2, -W / 2 - 2, yb);
      zones.push({ ...g, reach: (AG.UB + AG.LAND + g.W) ** 2, kind: 'grade', ex: ob(g, AG.UB, 0).x, ez: ob(g, AG.UB, 0).z,
        top: UL, run: g.RUN, rise: g.RISE, steps: AG.N, y0: Y0, land: [AG.UB, AG.UB + AG.LAND], landY: AG.YB });   // real-life: step frame for the crowd
    } else {
      // ground-level ghat beside / under the viaduct: platform, broad steps into the Ganga, retaining walls
      slab(B, g, g.U0, g.U1, -W / 2, W / 2, EV.Y, EV.Y - 0.9, cPlat);
      stepsAt(B, g, g.U1, EV.Y, g.N, EV.RUN, EV.RISE, W);
      const uEnd = g.U1 + g.N * EV.RUN, yEnd = EV.Y - g.N * EV.RISE;
      for (const sd of [-1, 1]) {
        const lo = sd > 0 ? W / 2 : -W / 2 - 0.9, hi = sd > 0 ? W / 2 + 0.9 : -W / 2;
        slab(B, g, g.U0, g.U1, lo, hi, EV.Y + 0.75, EV.Y - 1.5, cWall);
        cheek(B, g, g.U1, EV.Y + 0.75, uEnd, yEnd + 1.2, lo, hi, yEnd - 1.5);
      }
      // gate at the landward end, name board, shrines and a flag
      for (const sd of [-1, 1]) {
        const { x, z } = ob(g, g.U0 + 2, sd * 7);
        props.push(paint(box(1.0, 5.2, 1.0, x, EV.Y + 2.6, z, yawOf(g)), 0xe6d8c0), paint(box(1.3, 0.5, 1.3, x, EV.Y + 5.45, z, yawOf(g)), 0xd07a2a));
      }
      const L = ob(g, g.U0 + 2, 0);
      props.push(paint(box(15.4, 0.9, 0.8, L.x, EV.Y + 5.7, L.z, yawOf(g) + Math.PI / 2), 0xe6d8c0));
      board(g, g.U0 + 1.55, 0, EV.Y + 5.7, 8, true);
      board(g, g.U0 + 2.45, 0, EV.Y + 5.7, 8, false);
      chhatri(g, g.U1 - 4, -W / 2 + 3, EV.Y);
      chhatri(g, g.U1 - 4, W / 2 - 3, EV.Y, 0.8);
      flag(g, g.U1 - 1, W / 2 - 7, EV.Y, 8);
      if (g.aarti) {
        // NIT / Gandhi Ghat evening Ganga aarti: a row of raised platforms (chowki) with canopies and lamp stands
        const n = 7;
        for (let k = 0; k < n; k++) {
          const w = (k - (n - 1) / 2) * 7.5, { x, z } = ob(g, g.U1 - 2.4, w), yy = EV.Y, yaw = yawOf(g);
          props.push(paint(box(2.8, 0.8, 2.8, x, yy + 0.4, z, yaw), 0xc9a27a), paint(box(3.0, 0.08, 3.0, x, yy + 0.84, z, yaw), 0xb0322a));
          for (const a of [-1, 1]) for (const b of [-1, 1]) {
            const px = x + (g.nx * a + g.tx * b) * 1.3, pz = z + (g.nz * a + g.tz * b) * 1.3;
            props.push(paint(cyl(0.05, 0.05, 2.6, 6, px, yy + 0.88 + 1.3, pz), 0xd8b45a));
          }
          const roof = new THREE.ConeGeometry(2.15, 1.1, 4, 1); roof.rotateY(Math.PI / 4 + yaw); roof.translate(x, yy + 0.88 + 2.6 + 0.55, z);
          props.push(paint(roof, k % 2 ? 0xd8662a : 0xc4342c));
          // brass lamp stand (multi-tier aarti lamp) and a conch stand
          props.push(paint(cyl(0.22, 0.3, 0.12, 10, x, yy + 0.94, z), 0xb08a3a), paint(cyl(0.04, 0.05, 1.0, 6, x, yy + 1.5, z), 0xb08a3a));
          for (let t = 0; t < 3; t++) props.push(paint(cyl(0.32 - t * 0.08, 0.26 - t * 0.07, 0.06, 10, x, yy + 1.35 + t * 0.28, z), 0xc89a3e));
        }
        // the aarti stage backdrop (white arched screen) at the landward edge
        const S = ob(g, g.U0 + 6, 0);
        props.push(paint(box(30, 0.5, 4, S.x, EV.Y + 0.25, S.z, yawOf(g) + Math.PI / 2), 0xd9c9a8));
        for (let k = -3; k <= 3; k++) { const p = ob(g, g.U0 + 5, k * 4.6); props.push(paint(box(0.5, 4.2, 0.5, p.x, EV.Y + 2.6, p.z), 0xf1e8d8)); }
        props.push(paint(box(29, 0.7, 0.7, S.x - g.nx, EV.Y + 5, S.z - g.nz, yawOf(g) + Math.PI / 2), 0xf1e8d8));
      }
      zones.push({ ...g, reach: (g.U1 + g.N * EV.RUN + g.W) ** 2, kind: 'elevated', ex: ob(g, g.U1, 0).x, ez: ob(g, g.U1, 0).z,
        top: g.U1, run: EV.RUN, rise: EV.RISE, steps: g.N, y0: EV.Y, land: [g.U0, g.U1], landY: EV.Y });   // real-life: step frame for the crowd
    }
  }
  const ghatMat = pbrTop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), A.tex.concrete, 2, { k: 0.5, nor: 0.5 });
  for (const m of GT.meshes({ ghat: ghatMat })) { m.castShadow = true; add(m, 2400); }
  if (props.length) {
    const pm = new THREE.Mesh(merge(props), pbrTop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), A.tex.wall, 1.8, { k: 0.45, wall: true }));
    pm.castShadow = pm.receiveShadow = true; add(pm);
  }
  for (const b of boards) add(b, 1500);

  // walkable ghat heights (null = not on a ghat)
  const ghatAt = (x, z) => {
    for (const g of zones) {
      const dx = x - g.ox, dz = z - g.oz; if (dx * dx + dz * dz > g.reach) continue;
      const u = dx * g.nx + dz * g.nz, w = Math.abs(dx * g.tx + dz * g.tz);
      if (g.kind === 'grade') {
        if (w > g.W / 2 || u < PARAPET + 0.15 || u > AG.UB + AG.LAND) continue;
        if (u < g.UL) return g.Y0;
        if (u >= AG.UB) return AG.YB;
        return g.Y0 - (Math.floor((u - g.UL) / g.RUN) + 1) * g.RISE;
      }
      if (w > g.W / 2 + 0.9 || u < g.U0 || u > g.U1 + g.N * EV.RUN) continue;
      if (w > g.W / 2) return u < g.U1 ? EV.Y + 0.75 : null;
      if (u < g.U1) return EV.Y;
      return EV.Y - (Math.floor((u - g.U1) / EV.RUN) + 1) * EV.RISE;
    }
    return null;
  };
  // walkers may step off the deck through the parapet gap of an at-grade ghat
  const gateAt = (x, z) => {
    for (const g of zones) {
      if (g.kind !== 'grade') continue;
      const dx = x - g.ox, dz = z - g.oz; if (dx * dx + dz * dz > 6400) continue;
      const u = dx * g.nx + dz * g.nz, w = Math.abs(dx * g.tx + dz * g.tz);
      if (w < g.W / 2 - 0.4 && u > CW_OUT - 2 && u < AG.UB + AG.LAND) return true;
    }
    return false;
  };

  // ---------- sand blown onto the road at Digha ----------
  {
    const pos = [], col = [], idx = [];
    for (let i = 0; i + 1 < eb.n && eb.s[i] < 3150 && false; i++) {   // [rx-road] the Digha drifts are drawn by the road shader now (road-look.js)
      if (eb.b[i] === 1) continue;
      const s = eb.s[i];
      // wind-blown drifts banked against the parapet, now and then fanning out over the slow lane
      const wd = 0.7 + 3.4 * Math.max(0, Math.sin(s * 0.0137) * Math.sin(s * 0.0041 + 1)) ** 1.5 + 1.8 * Math.max(0, Math.sin(s * 0.071 + 0.4)) ** 4;
      const base = pos.length / 3;
      for (const [u, a] of [[CW_OUT - 0.02, 0.97], [CW_OUT - wd * 0.55, 0.8], [CW_OUT - wd, 0]]) {
        pos.push(eb.x[i] + eb.nx[i] * u, 0.035, eb.z[i] + eb.nz[i] * u); col.push(1, 1, 1, a);
      }
      if (i > 0 && eb.b[i - 1] !== 1 && base >= 3) for (let k = 0; k < 2; k++) idx.push(base - 3 + k, base - 3 + k + 1, base + k, base + k, base - 3 + k + 1, base + k + 1);
    }
    if (idx.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
      g.setIndex(idx); g.computeBoundingSphere();
      const m = pbrTop(new THREE.MeshStandardMaterial({ color: 0xcdb48c, vertexColors: true, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), A.tex.sand, 3, { k: 0.7, nor: 0.4 });
      const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 1; mesh.receiveShadow = true; add(mesh);
    }
  }

  // ---------- kans grass on the sand (instanced clumps in 250 m chunks, streamed) ----------
  let kansCount = 0;
  {
    const clump = kansClump(R), mat = new THREE.MeshStandardMaterial({ roughness: 0.98, side: THREE.DoubleSide, vertexColors: true });
    const chunks = new Map(), max = quality.low ? 16000 : 45000;
    const prob = quality.low ? 0.45 : 1;
    for (let i = 0; i < NX; i += 1) for (let j = 0; j < NZ; j += 1) {
      const k = i * NZ + j; if (!M.R[k]) continue;
      const dr = M.dRoad[k]; if (dr < 24 || dr > 1700) continue;
      const x = M.x0 + i * G2, z = M.z0 + j * G2, s = D[k] - M.beach(x, z);
      if (s > -8) continue;
      if (inGhat(x, z, 6)) continue;
      const kn = 0.5 + 0.5 * Math.sin(x * 0.023 + z * 0.017 + Math.sin(z * 0.009) * 2) * Math.sin(z * 0.019 - x * 0.011 + 0.7);
      const patchF = smooth(-0.2, 0.25, Math.sin(x * 0.0041 - z * 0.0023 + 0.6) * Math.sin(z * 0.0029 + x * 0.0011) + 0.15);
      const field = smooth(-70, -150, D[k]) * smooth(34, 60, dr) * patchF;
      let p = smooth(0.62, 0.9, kn) * (1 - field) * 0.75;
      p += smooth(24, 30, dr) * (1 - smooth(60, 110, dr)) * 0.3 * kn;      // a fringe at the foot of the embankment
      p += (1 - smooth(-30, -10, s)) * smooth(-60, -30, s) * 0.25;          // and along the top of the river bank
      if (R() > p * prob) continue;
      const cx = Math.floor(x / 250), cz = Math.floor(z / 250), key = cx + ':' + cz;
      let c = chunks.get(key); if (!c) chunks.set(key, c = []);
      const n = 2 + (R() * 3 | 0);   // [rx-ground] bigger clumps, fewer of them
      for (let q = 0; q < n; q++) { const px = x + rr(-5, 5), pz = z + rr(-5, 5); c.push([px, groundY(px, pz), pz, rr(0.8, 1.25)]); }
    }
    let total = 0; for (const c of chunks.values()) total += c.length;
    const keep = Math.min(1, max / Math.max(1, total)), o = new THREE.Object3D();
    for (const [key, list0] of chunks) {
      const list = keep < 1 ? list0.filter(() => R() < keep) : list0; if (!list.length) continue;
      const im = new THREE.InstancedMesh(clump, mat, list.length);
      let sx = 0, sz = 0;
      list.forEach(([x, y, z, s], i) => { o.position.set(x, y - 0.05, z); o.rotation.set(0, R() * 6.28, 0); o.scale.set(s, s * rr(0.85, 1.3), s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); sx += x; sz += z; });
      im.castShadow = !quality.low; im.receiveShadow = true; im.name = 'kans ' + key;
      im.computeBoundingSphere();
      scene.add(im);
      stream.items.push({ mesh: im, range: 420, c: new THREE.Vector3(sx / list.length, 0, sz / list.length), r: 180 });
      kansCount += list.length;
    }
  }

  // ---------- the far bank and diara islands: tree line and village groves (impostor cards) ----------
  let treeCount = 0;
  {
    const spots = [], max = quality.low ? 3500 : 9000;
    for (let i = 0; i < NX; i += 2) for (let j = 0; j < NZ; j += 2) {
      const k = i * NZ + j; if (!M.R[k]) continue;
      const dr = M.dRoad[k]; if (dr < 450 || dr > 3700) continue;
      const x = M.x0 + i * G2 + rr(-9, 9), z = M.z0 + j * G2 + rr(-9, 9), d = D[k], s = d - M.beach(x, z);
      if (s > -25 || M.main[k]) continue;   // trees on the islands and the far bank, the floodplain below the road stays open
      const vn = 0.5 + 0.5 * Math.sin(x * 0.0061 + z * 0.0043 + 1.1) * Math.sin(z * 0.0057 - x * 0.0031);
      const line = smooth(-30, -60, s) * (1 - smooth(-200, -320, s)) * 0.3;
      const grove = smooth(-260, -400, s) * smooth(0.62, 0.8, vn) * 0.55;
      if (R() < line + grove + 0.004) spots.push([x, groundY(x, z), z, rr(1.1, 1.8)]);
    }
    if (spots.length > max) { for (let i = spots.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; [spots[i], spots[j]] = [spots[j], spots[i]]; } spots.length = max; }
    const card = impostorCard(), im = impostorMaterial('river', 0xd4d8c4);   // [rx-ground] neem impostor
    const mesh = new THREE.InstancedMesh(card, im, spots.length), o = new THREE.Object3D();
    spots.forEach(([x, y, z, s], i) => { const k = pickSpecies(R()); mesh.setMatrixAt(i, treeMatrix(x, y - 0.2, z, s * 0.85, k, R() * 6.28)); mesh.setColorAt(i, speciesTint(k)); });
    mesh.frustumCulled = false; mesh.name = 'far bank trees'; scene.add(mesh);
    treeCount = spots.length;
  }

  // ---------- country boats: pulled up at the ghats, and rowing on the channel ----------
  const boats = [];
  {
    for (const g of zones) {
      // the waterline straight out from the ghat
      let wl = null;
      for (let u = 12; u < 3200; u += 4) { const p = ob(g, u, 0); if (groundY(p.x, p.z) < WATER_Y - 0.12) { wl = u; break; } }
      if (wl === null) continue;
      for (let k = 0; k < 3; k++) {
        const w = (k - 1) * 4.2 + (g.W / 2 + 6) * (k === 2 ? 1 : 0.0) + rr(-0.6, 0.6), p = ob(g, wl + 1.5, w + (g.elevated ? g.W / 2 + 8 : 0));
        boats.push({ x: p.x, z: p.z, yaw: yawOf(g) + rr(-0.25, 0.25), v: 0, beached: true, ph: R() * 6 });
      }
      for (let k = 0; k < 3; k++) {
        const p = ob(g, wl + rr(40, 360), rr(-300, 300));
        if (!wet(p.x, p.z)) continue;
        const dir = R() < 0.5 ? 1 : -1;
        boats.push({ x: p.x, z: p.z, ox: p.x, oz: p.z, dx: g.tx * dir, dz: g.tz * dir, v: rr(1.2, 3.2), ph: R() * 6 });
      }
    }
  }
  // [rx-water] PBR plank boats floating at their draft, boatmen poling the moving ones (and sitting in
  // some pulled-up ones), soft V wakes behind the moving boats, hyacinth and flotsam drifting on the current
  const boatMesh = new THREE.InstancedMesh(countryBoat(), naavMaterial(), Math.max(1, boats.length));
  boatMesh.count = boats.length; boatMesh.frustumCulled = false; boatMesh.castShadow = true; boatMesh.receiveShadow = true; boatMesh.name = 'country boats';
  scene.add(boatMesh);
  const moving = boats.filter((b) => !b.beached), sitters = boats.filter((b) => b.beached && R() < 0.4);
  const crewMat = tintPatch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), 'naav-crew');
  const crew = [[naavBoatman(true), moving], [naavBoatman(false), sitters]].map(([geo, list], k) => {
    const m = new THREE.InstancedMesh(geo, crewMat, Math.max(1, list.length));
    m.count = list.length; m.frustumCulled = false; m.castShadow = true; m.name = k ? 'boatmen (sitting)' : 'boatmen (poling)';
    const shirts = [0xe9e4d6, 0x8e9aa6, 0x6d4f3a, 0xc9b27a, 0x7c8c6a, 0xb8b0a2, 0x9b5a3c];
    list.forEach((b, i) => { b.crew = [m, i]; m.setColorAt(i, new THREE.Color(shirts[Math.floor(R() * shirts.length)])); });
    scene.add(m); return m;
  });
  const wake = new THREE.InstancedMesh(new THREE.PlaneGeometry(5.5, 18).rotateX(-Math.PI / 2).translate(0, 0, -9),
    new THREE.MeshBasicMaterial({ map: TX.wakeTexture(), color: 0xb4ab98, opacity: 0.32, transparent: true, depthWrite: false }), Math.max(1, moving.length));
  wake.count = moving.length; wake.frustumCulled = false; wake.renderOrder = 1; wake.name = 'country boat wakes';
  scene.add(wake);
  const life = buildRiverLife(scene, { model: M, waterY: WATER_Y, quality });
  const bo = new THREE.Object3D();
  const placeBoats = (t, dt) => {
    let wi = 0;
    boats.forEach((b, i) => {
      if (!b.beached && dt) {
        const nx = b.x + b.dx * b.v * dt, nz = b.z + b.dz * b.v * dt;
        if (!wet(nx + b.dx * 6, nz + b.dz * 6) || Math.hypot(nx - b.ox, nz - b.oz) > 700) { b.dx = -b.dx; b.dz = -b.dz; }
        else { b.x = nx; b.z = nz; }
      }
      const gy = groundY(b.x, b.z), afloat = gy < WATER_Y - NAAV_DRAFT - 0.05;
      // afloat: keel NAAV_DRAFT under the surface, bobbing; pulled up: resting on the sand, a little nose-up
      const y = afloat ? WATER_Y - NAAV_DRAFT + Math.sin(t * 1.3 + b.ph) * (b.beached ? 0.02 : 0.045) : Math.max(WATER_Y - NAAV_DRAFT, gy - 0.04);
      bo.position.set(b.x, y, b.z);
      const roll = afloat ? Math.sin(t * 1.1 + b.ph) * (b.beached ? 0.015 : 0.035) : 0.03;
      bo.rotation.set(afloat ? Math.sin(t * 0.9 + b.ph) * 0.02 : -0.04, b.beached ? b.yaw : Math.atan2(b.dx, b.dz), roll);
      bo.updateMatrix(); boatMesh.setMatrixAt(i, bo.matrix);
      if (b.crew) b.crew[0].setMatrixAt(b.crew[1], bo.matrix);
      if (!b.beached) {
        bo.position.y = WATER_Y + 0.02; bo.rotation.set(0, Math.atan2(b.dx, b.dz), 0); bo.scale.setScalar(0.6 + b.v * 0.18);
        bo.updateMatrix(); wake.setMatrixAt(wi++, bo.matrix); bo.scale.setScalar(1);
      }
    });
    boatMesh.instanceMatrix.needsUpdate = true; wake.instanceMatrix.needsUpdate = true;
    crew.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
  };
  placeBoats(0, 0);
  let lastT = 0;
  const update = (t) => { const dt = Math.min(0.1, Math.max(0, t - lastT)); lastT = t; placeBoats(t, dt); life.update(t); };

  // minimap: the river region in its real dry-season colours (sand, fields, the wet channel)
  const paintMinimap = (g2, L) => {
    const Lw = L.w, Lh = L.h, img = g2.getImageData(0, 0, Lh, Lw), px = img.data;
    for (let r = 0; r < Lh; r++) for (let c = 0; c < Lw; c++) {
      const x = L.x1 - (r + 0.5) * L.cell, z = L.z0 + (c + 0.5) * L.cell;
      const i = Math.round((x - M.x0) / G2), j = Math.round((z - M.z0) / G2);
      if (i < 0 || j < 0 || i >= NX || j >= NZ) continue;
      const k = i * NZ + j; if (!M.R[k]) continue;
      const h = H[k], o = (c * Lh + (Lh - 1 - r)) * 4;
      let col = h < WATER_Y - 0.05 ? [22, 56, 74] : M.main[k] ? [120, 108, 82] : [86, 92, 62];
      if (h >= WATER_Y - 0.05 && D[k] < -90 && M.dRoad[k] > 45 && Math.sin(x * 0.0041 - z * 0.0023 + 0.6) * Math.sin(z * 0.0029 + x * 0.0011) + 0.15 > 0.02) col = [66, 84, 50];
      px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2];
    }
    g2.putImageData(img, 0, 0);
  };

  const stats = { ms: Math.round(performance.now() - t0), ghats: zones.length, fpTris, kans: kansCount, trees: treeCount, boats: boats.length };
  console.info('[realmap river]', JSON.stringify(stats), zones.map((z) => z.n + (z.approx ? '~' : '') + '@' + Math.round(z.s) + (z.kind === 'elevated' ? '[' + Math.round(z.U0) + ',' + Math.round(z.U1) + (z.bank ? ' bank' : '') + ']' : '')).join(', '));
  // [rx-ground] grass share of the floodplain splat at a point (3D grass density); 0 off the floodplain mesh
  const grassAt = (x, z) => {
    if (!isMine(x, z)) return -1;
    if (groundY(x, z) < WATER_Y + 0.3) return 0;
    const k = M.idx(x, z); if (k < 0 || k >= D.length) return 0;
    const [sd, , gr] = gwAt(x, z, D[k], M.dRoad[k], M.main[k]);
    return gr / (sd + gr + 1e-3);
  };
  return { model: M, zones, paintMinimap, skipCell: (i, j) => mine[i * TNZ + j] === 1, ghatAt, gateAt, update, stats, wet, grassAt };
}

// ------------------------------------------------------------------------------------------------
// [rx-ground] Sandy floodplain on the PBR splat (ground-pbr.js): dry river sand, wet sand and silt at the
// waterline, cracked silt pans where the flood left mud, dry grass, and seasonal field strips (tilled soil
// with furrows, or wheat / mustard / vegetable rows) running out from the embankment.
function floodplainMaterial() {
  return splatMaterial(new THREE.MeshStandardMaterial({ roughness: 1 }), {
    key: 'realFloodplain',
    vdecl: 'attribute vec4 gw; attribute vec3 fld; varying vec4 vGw; varying vec3 vFld;',
    vertex: 'vGw = gw; vFld = fld;',
    fdecl: `varying vec4 vGw; varying vec3 vFld; float fRow; vec3 fTint;
      float rh(float n) { return fract(sin(n * 12.9898) * 43758.5453); }`,
    weights: `
      vec2 p = vGW.xz;
      float n1 = gFbm(p * .04 + 3.), n2 = gFbm(p * .13 + 11.), n3 = gFbm(p * .07 + 41.);
      float sand = vGw.x, wetW = vGw.y, grass = vGw.z, mud = vGw.w;
      // silt left by the last flood: cracked pans on the lower sand, damp mud in the hollows
      float silt = smoothstep(.55, .72, n1) * (.12 + wetW);
      w0 = vec4(0., silt * sand * 1.5, mud + wetW * smoothstep(.55, .75, n2) * .6, sand * (.8 + .4 * n2));
      w1 = vec4(wetW * 1.1, grass * (.2 + .9 * smoothstep(.45, .75, n3)), 0., grass * (.6 + .8 * (1. - smoothstep(.35, .7, n3))));
      gsWet = smoothstep(${(WATER_Y + 0.55).toFixed(2)}, ${(WATER_Y + 0.04).toFixed(2)}, vGW.y);
      w1.x += gsWet * 2.;
      fRow = 0.; fTint = vec3(1.);
      if (vFld.x > .01) {
        vec2 dir = normalize(vFld.yz + vec2(1e-4)), per = vec2(-dir.y, dir.x);
        float a = dot(p, dir), b = dot(p, per);
        // hand-dug boundaries wander a little, and some farmers hold two strips side by side
        b += (gFbm(p * .034 + 9.) - .5) * 9.; a += (gFbm(p * .027 + 71.) - .5) * 14.;
        float k = floor(b / 17.), lb = fract(b / 17.), wide = 17., pair = floor(k * .5);
        if (rh(pair * 3.7) < .42) { lb = (lb + k - pair * 2.) * .5; k = pair * 2.; wide = 34.; }
        float a2 = a + rh(k) * 140., kk = floor(a2 / 110.), la = fract(a2 / 110.);
        float h = rh(k * 7.13 + kk * 1.91);
        float px = fwidth(b);
        float edge = min(min(lb, 1. - lb) * wide, min(la, 1. - la) * 110.);
        float inF = smoothstep(.0, .6, vFld.x) * smoothstep(.35, .9 + px, edge);
        // crop strips (wheat, young wheat, mustard) grow as rows on the grass layer, the rest is tilled soil
        float crop = h < .72 ? 1. : 0.;
        float furrow = .5 + .5 * sin(b * 7.85), fine = 1. - smoothstep(.15, .7, px);
        w0 *= 1. - inF; w1 *= 1. - inF;
        w1.z += inF * (1. - crop * (.3 + .7 * furrow * fine));
        w1.y += inF * crop * (.3 + .9 * mix(.6, furrow, fine));
        // standing wheat, young wheat, a few plots of mustard; fallow soil is duller than the red field texture
        vec3 cropTint = h < .34 ? vec3(.5, .78, .3) : h < .62 ? vec3(.68, .9, .42) : vec3(1.02, 1.04, .4);
        fTint = mix(vec3(1.), mix(vec3(.84, .86, .76), cropTint, crop) * (.86 + .26 * rh(h * 31.7 + k)), inF);
        fRow = inF * (1. - crop) * (1. - furrow) * fine;
      }`,
    post: `
      diffuseColor.rgb *= fTint;
      diffuseColor.rgb *= 1. - fRow * .22;`,
  });
}

// [rx-ground] One kans (Saccharum spontaneum) clump: a tuft of arching leaf blades with tall culms,
// each carrying a big silky white-silver plume (a fan of feathery strands), 1.4 - 2.8 m tall.
function kansClump(R) {
  const parts = [];
  const leaf = () => {
    const a = R() * Math.PI * 2, L = 0.7 + R() * 0.8, w = 0.025 + R() * 0.015, arch = 0.3 + R() * 0.5, P = [], N = 5;
    for (let k = 0; k <= N; k++) { const t = k / N, h = L * Math.sin(t * 1.35) * 0.9, o = arch * t * t * L, ww = w * (1 - t * 0.9); P.push([o - ww * 0, h, -ww], [o, h, ww]); }
    const pos = [], idx = [];
    P.forEach((p) => pos.push(p[0], p[1], p[2]));
    for (let k = 0; k < N; k++) { const b = k * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.rotateY(a); g.computeVertexNormals();
    return paint(g.toNonIndexed(), R() < 0.5 ? 0x8a8a52 : 0xa49f68);
  };
  for (let j = 0; j < 14; j++) parts.push(leaf());
  for (let j = 0; j < 7; j++) {
    const x = (R() - 0.5) * 0.35, z = (R() - 0.5) * 0.35, h = 1.3 + R() * 1.4, lean = (R() - 0.5) * 0.35, ang = R() * Math.PI * 2;
    const st = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([x - 0.008, 0, z, x + 0.008, 0, z, x + lean, h, z], 3));
    st.computeVertexNormals(); parts.push(paint(st, 0x9a9466));
    // plume: 7 feathery strands fanning from the culm top
    for (let k = 0; k < 7; k++) {
      const a = ang + (k - 3) * 0.22, L = 0.35 + R() * 0.25, dx = Math.cos(a) * 0.1 + lean * 0.3, dz = Math.sin(a) * 0.1, w = 0.03;
      const px = x + lean, py = h - 0.1;
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
        px - w * Math.sin(a), py, z + w * Math.cos(a), px + w * Math.sin(a), py, z - w * Math.cos(a), px + dx, py + L, z + dz,
      ], 3));
      g.computeVertexNormals(); parts.push(paint(g, R() < 0.6 ? 0xe4e0d4 : 0xcfc8b6));
    }
  }
  return merge(parts);
}
