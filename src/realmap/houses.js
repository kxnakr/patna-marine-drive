// Real OSM / Microsoft footprints dressed as Patna houses (the same facade atlas, paints and roof clutter
// as the compact world's mohalla, src/city-houses.js), streamed by distance:
//  - far LOD (all footprints, built once in city.js): one quad per wall with a repeating facade, inset a
//    little so the near version covers it without any swap;
//  - near detail (tiles of TILE m around the camera, built on demand and disposed again): every real wall
//    split into whole bays fitted to its length, one atlas cell per bay and storey (windows with parallax
//    rooms behind the glass, shops on street fronts, blank party walls where houses touch), chhajjas, sills,
//    slab bands, corner piers, balconies, parapets, stair rooms, water tanks, rebar, clothes lines and a
//    soft contact shadow on the ground.
import * as THREE from 'three';
import { A, pbrTop } from '../assets.js';
import { rng } from '../geo.js';
import { HouseKit, FH, PLINTH, patchWalls, paintFor } from '../city-houses.js';
import { buildAtlas, CELL, cellUV, grillTexture } from '../city-atlas.js';
import { GROUND } from './data.js';

export const TILE = 160;

// signed area in (x, z); footprints from tools/osm/build.mjs are counter-clockwise (positive)
export function areaOf(pts) { let a = 0; for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
export function centroid(pts) { let x = 0, z = 0; for (const p of pts) { x += p[0]; z += p[1]; } return [x / pts.length, z / pts.length]; }
export function pointIn(pts, x, z) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; }
  return c;
}
const hash2 = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };

// Building spec, decided once per footprint (deterministic from its position) so the far LOD and the
// near detail agree: storeys, kind, paint, parapet. Heights snap to whole storeys.
export function specFor(b, landmark) {
  if (b.spec) return b.spec;
  const [cx, cz] = centroid(b.pts);
  const R = rng((Math.floor(cx * 10) * 73856093) ^ (Math.floor(cz * 10) * 19349663));
  const area = Math.abs(areaOf(b.pts));
  let floors = Math.max(1, Math.min(18, Math.round((b.h - 0.9) / FH)));
  // Microsoft heights are estimates: break up runs of equal heights a little (Patna: 2-5 storeys, mostly 3-4)
  if (!b.osm || !b.tagged) { const r = R(); if (area < 40) floors = Math.min(floors, 2); else if (r < 0.18) floors = Math.max(1, floors - 1); else if (r > 0.86 && floors < 6) floors++; }
  let kind = 'plaster';
  const kr = R();
  if (b.type === 4 || b.type === 7 || (area < 22 && floors === 1)) kind = 'shed';
  else if (b.type === 5) kind = 'temple';
  else if (b.type === 6 || landmark) kind = 'inst';
  else if (b.type === 2 || (floors >= 6 && area > 180)) kind = 'apt';
  else if (kr < 0.07) kind = 'brick';
  else if (kr < 0.11) kind = 'cement';
  if (kind === 'shed') floors = 1;
  const s = {
    floors, kind, paint: landmark?.paint ?? (kind === 'temple' ? (R() < 0.5 ? 0xf0e6d2 : 0xe9b26a) : paintFor(R)),
    parapet: kind === 'shed' ? 0 : kind === 'apt' || kind === 'inst' ? 1.0 : R() < 0.85 ? 0.85 + R() * 0.25 : 0,
    unfinished: kind !== 'apt' && kind !== 'inst' && kind !== 'temple' && R() < (kind === 'brick' ? 0.5 : 0.13),
    seed: (R() * 1e9) | 0, area,
  };
  if (s.unfinished) s.parapet = 0;
  s.top = PLINTH + floors * FH;
  b.h = s.top;
  b.spec = s;
  return s;
}

// ---------------------------------------------------------------- polygon house kit
class PolyKit extends HouseKit {
  constructor() { super({ ground: GROUND }); this.at(0, 0, 0); this.cx = 0; this.tiles = new Map(); }
  tile() {
    if (!this.T) this.T = { W: new KBuf(true), D: new KBuf(false), G: new KBuf(true), O: new AOBuf() };
    return this.T;
  }
}
class KBuf { constructor(uv) { this.P = []; this.N = []; this.C = []; this.U = uv ? [] : null; this.I = []; }
  get empty() { return this.I.length === 0; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    if (this.U) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    g.setIndex(this.P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
    g.computeBoundingSphere();
    return g;
  }
}
// contact shadow strips on the ground (black, vertex alpha)
class AOBuf { constructor() { this.P = []; this.C = []; this.I = []; }
  get empty() { return this.I.length === 0; }
  quad(a, b, c, d, aIn, aOut) {
    const i = this.P.length / 3;
    this.P.push(...a, ...b, ...c, ...d);
    this.C.push(0, 0, 0, aIn, 0, 0, 0, aIn, 0, 0, 0, aOut, 0, 0, 0, aOut);
    this.I.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 4));
    g.setIndex(this.I); g.computeBoundingSphere();
    return g;
  }
}

const col = new THREE.Color(), WHITE = new THREE.Color(1, 1, 1);
const pick = (R, a) => a[(R() * a.length) | 0];

// ctx: { R, role(ax, az, bx, bz, nx, nz) -> { role: 'party'|'street'|'open', cls, near } , groundAt }
function polyHouse(K, b, ctx) {
  const s = specFor(b), R = rng(s.seed);
  const { W, D, G, O } = K.tile();
  let pts = b.pts;
  if (areaOf(pts) < 0) pts = pts.slice().reverse();
  const n = pts.length;
  const [cx, cz] = centroid(pts);
  const wall = new THREE.Color(s.paint), dark = wall.clone().multiplyScalar(0.8);
  const concrete = new THREE.Color(0x9a958b).multiplyScalar(0.85 + R() * 0.25);
  const kind = s.kind, apt = kind === 'apt' || kind === 'inst', brick = kind === 'brick', cement = kind === 'cement', shed = kind === 'shed';
  const tint = brick || cement ? WHITE : wall;
  const floors = s.floors, topY = s.top;
  const winA = pick(R, CELL.win), winB = R() < 0.6 ? winA : pick(R, CELL.win);
  const sideA = pick(R, CELL.side), sideB = pick(R, CELL.side), plain = CELL.side[(R() * 4) | 0];
  const aptCell = kind === 'inst' ? CELL.apt[R() < 0.5 ? 0 : 2] : CELL.apt[(R() * 4) | 0];
  const halfBrick = kind === 'plaster' && floors > 1 && R() < 0.1;
  const balcony = !shed && !brick && floors > 1 && R() < 0.45, cage = balcony && R() < 0.45;
  const shopHouse = b.type === 3 || b.shop;
  // lowest ground under the footprint: the plinth reaches down to it
  let base = 0; for (const [x, z] of pts) base = Math.min(base, ctx.groundAt(x, z) - GROUND);
  base -= 0.35;
  const exposedEdges = [];
  for (let i = 0; i < n; i++) {
    const A_ = pts[i], B_ = pts[(i + 1) % n];
    const L = Math.hypot(B_[0] - A_[0], B_[1] - A_[1]); if (L < 0.25) continue;
    const ux = (B_[0] - A_[0]) / L, uz = (B_[1] - A_[1]) / L, nx = uz, nz = -ux;   // outward (CCW)
    const ex = ctx.role(A_[0], A_[1], B_[0], B_[1], nx, nz, L);
    const role = ex.role;
    // viewer-left / right ends of the wall seen from outside
    const Lp = B_, Rp = A_;
    const nb = L < 1.7 ? 1 : Math.max(1, Math.round(L / 3.2));
    const door = (R() * nb) | 0;
    const shops = role === 'street' && !apt && !brick && !shed && (shopHouse || (ex.cls <= 2 ? R() < 0.7 : ex.cls <= 3 ? R() < 0.35 : R() < 0.12));
    const balc = balcony && role === 'street' && nb >= 2;
    const lane = ex.lane;   // a neighbour close in front (gali): darker, fewer windows
    if (role !== 'party') exposedEdges.push({ A: A_, B: B_, L, ux, uz, nx, nz, role });
    // plinth band down to the ground
    K.face(W, Lp, Rp, base, PLINTH * 0.6, CELL.cement, WHITE, 0, (PLINTH * 0.6 - base) / 3.2);
    for (let f = 0; f < floors; f++) {
      const y0 = f === 0 ? PLINTH * 0.6 : PLINTH + f * FH, y1 = PLINTH + (f + 1) * FH;
      const isBrick = brick || (halfBrick && f === floors - 1);
      for (let k = 0; k < nb; k++) {
        const t0 = k / nb, t1 = (k + 1) / nb;
        const bl = [Lp[0] + (Rp[0] - Lp[0]) * t0, Lp[1] + (Rp[1] - Lp[1]) * t0], br = [Lp[0] + (Rp[0] - Lp[0]) * t1, Lp[1] + (Rp[1] - Lp[1]) * t1];
        let cell, win = false, c = isBrick || cement ? WHITE : wall;
        if (nb === 1 && L < 1.7) cell = isBrick ? CELL.brickPlain : apt ? CELL.aptBlank : plain;
        else if (shed) cell = R() < 0.7 ? CELL.cement : (R() < 0.5 ? CELL.tin : CELL.brickPlain);
        else if (role === 'party') cell = isBrick ? CELL.brickPlain : cement ? CELL.cement : apt ? CELL.aptBlank : (R() < 0.6 ? sideA : sideB);
        else if (role === 'street') {
          if (apt) { cell = f === 0 ? (shops || R() < 0.3 ? CELL.aptShop : CELL.aptStair) : (k === door && kind === 'apt' ? CELL.aptStair : aptCell); win = f > 0 && cell === aptCell; }
          else if (isBrick) { cell = f === 0 ? (k === door ? CELL.brickDoor : CELL.brickGrill) : (R() < 0.5 ? CELL.brickWin : CELL.brickGrill); win = true; }
          else if (cement) { cell = f === 0 && k === door ? CELL.door : CELL.cementWin; win = true; }
          else if (f === 0) {
            if (shops && k !== door) cell = R() < 0.55 ? pick(R, CELL.shopOpen) : pick(R, CELL.shopShut);
            else if (k === door) cell = R() < 0.7 ? CELL.door : CELL.stairOpen;
            else { cell = R() < 0.7 ? CELL.groundWin : CELL.posters; win = cell === CELL.groundWin; }
          } else if (balc) { cell = k === door ? CELL.balconyDoor : (k % 2 ? winA : winB); win = cell !== CELL.balconyDoor; }
          else { cell = k % 2 ? winA : winB; win = true; }
        } else {   // open side / back
          const r = R();
          if (apt) { cell = r < 0.75 ? aptCell : CELL.aptSide; win = cell === aptCell; }
          else if (isBrick) { cell = r < 0.5 ? CELL.brickWin : CELL.brick; }
          else if (cement) cell = r < 0.5 ? CELL.cementWin : CELL.cement;
          else if (f === 0 && lane) cell = r < 0.2 ? CELL.door : r < 0.5 ? CELL.posters : sideA;
          else { cell = r < (lane ? 0.25 : 0.4) ? pick(R, CELL.sideWin) : r < 0.55 ? CELL.bathroom : r < (lane ? 0.62 : 0.8) ? winA : sideA; win = cell === winA; }
        }
        const v0 = f === 0 ? (PLINTH * 0.6 - PLINTH) / FH : 0;
        K.face(W, bl, br, y0, y1, cell, c, v0, 1);
        // contact AO: darken the plaster tint toward the foot of the ground floor (lanes darker)
        if (f === 0) { const k0 = W.C.length - 12, a = lane || role === 'party' ? 0.62 : 0.78; for (let q = 0; q < 6; q++) W.C[k0 + q] *= a; }
        if (!win) continue;
        const mx = (bl[0] + br[0]) / 2, mz = (bl[1] + br[1]) / 2, bw = L / nb;
        const sun = isBrick || cement ? concrete : dark;
        const lint = (f === 0 ? PLINTH : y0) + 2.32;
        if (!(apt && R() < 0.4)) K.obox(D, mx + nx * 0.3, lint, mz + nz * 0.3, ux, uz, Math.min(bw * 0.38, 1.0), 0.05, 0.3, sun, true);
        if (f > 0 && R() < 0.07) {   // desert cooler hung in the window
          const cc = col.setHex([0x9c9a8e, 0x7d8a8c, 0x8b6d4e, 0xb9b3a2][(R() * 4) | 0]).clone();
          K.obox(D, mx + nx * 0.36, y0 + 1.45, mz + nz * 0.36, ux, uz, 0.42, 0.45, 0.34, cc, true);
        } else if (f > 0 && R() < 0.06) {   // split AC outdoor unit
          K.obox(D, mx + ux * bw * 0.32 + nx * 0.22, y0 + 0.55, mz + uz * bw * 0.32 + nz * 0.22, ux, uz, 0.4, 0.28, 0.16, col.setHex(0xd9d6cc).clone(), true);
        }
      }
      if (f > 0 && role !== 'party' && !shed) {   // floor slab band
        K.obox(D, (Lp[0] + Rp[0]) / 2 + nx * 0.04, PLINTH + f * FH - 0.04, (Lp[1] + Rp[1]) / 2 + nz * 0.04, ux, uz, L / 2 + 0.04, 0.08, 0.06, brick ? concrete : dark, true);
      }
      // shop sunshade along the street front
      if (f === 0 && shops) K.obox(D, (Lp[0] + Rp[0]) / 2 + nx * 0.5, 2.85, (Lp[1] + Rp[1]) / 2 + nz * 0.5, ux, uz, L / 2, 0.06, 0.5, dark, true);
      // balcony slab, parapet and grill cage
      if (balc && f >= 1) {
        const mx = (Lp[0] + Rp[0]) / 2, mz = (Lp[1] + Rp[1]) / 2, half = Math.min(L / 2 - 0.2, 3.2 + R() * 2), dep = 1.05;
        const y = PLINTH + f * FH;
        K.obox(D, mx + nx * dep / 2, y - 0.07, mz + nz * dep / 2, ux, uz, half, 0.09, dep / 2, dark, true);
        K.obox(D, mx + nx * (dep - 0.06), y + 0.47, mz + nz * (dep - 0.06), ux, uz, half, 0.47, 0.06, wall, true);
        K.obox(D, mx + nx * (dep - 0.06), y + 0.97, mz + nz * (dep - 0.06), ux, uz, half + 0.02, 0.03, 0.09, dark);
        for (const sg of [-1, 1]) K.obox(D, mx + ux * sg * half + nx * dep / 2, y + 0.47, mz + uz * sg * half + nz * dep / 2, nx, nz, dep / 2, 0.47, 0.06, wall);
        if (cage) {
          const pl = [mx + ux * half + nx * dep, mz + uz * half + nz * dep], pr = [mx - ux * half + nx * dep, mz - uz * half + nz * dep];
          const yA = y + 1.0, yB = y + FH - 0.12, u1 = half * 2;
          K.quad(G, [[pl[0], yA, pl[1]], [pr[0], yA, pr[1]], [pr[0], yB, pr[1]], [pl[0], yB, pl[1]]], [nx, 0, nz], [0, 0, u1, 0, u1, yB - yA, 0, yB - yA], WHITE);
        }
      }
    }
    // roof slab lip, parapet (outer band, inner face, cap)
    if (role !== 'party' && !shed) K.obox(D, (Lp[0] + Rp[0]) / 2 + nx * 0.07, topY - 0.07, (Lp[1] + Rp[1]) / 2 + nz * 0.07, ux, uz, L / 2 + 0.07, 0.08, 0.08, brick ? concrete : dark, true);
    if (s.parapet) {
      const ph = s.parapet;
      K.faceS(W, Lp, Rp, topY, topY + ph, brick ? CELL.brickPlain : apt ? CELL.aptBlank : plain, tint, 0, ph / 3.2);
      const iL = [Lp[0] - nx * 0.18, Lp[1] - nz * 0.18], iR = [Rp[0] - nx * 0.18, Rp[1] - nz * 0.18];
      K.faceS(W, iR, iL, topY, topY + ph, CELL.parapetIn, tint, 0, ph / 3.2);
      K.obox(D, (Lp[0] + Rp[0]) / 2 - nx * 0.09, topY + ph + 0.03, (Lp[1] + Rp[1]) / 2 - nz * 0.09, ux, uz, L / 2 + 0.05, 0.03, 0.12, dark);
    }
    // ground contact shadow
    if (role !== 'party') {
      const ga = ctx.groundAt(A_[0], A_[1]) + 0.05, gb = ctx.groundAt(B_[0], B_[1]) + 0.05, w = lane ? 1.0 : 1.7;
      O.quad([A_[0], ga, A_[1]], [B_[0], gb, B_[1]], [B_[0] + nx * w, gb, B_[1] + nz * w], [A_[0] + nx * w, ga, A_[1] + nz * w], lane ? 0.5 : 0.42, 0);
    }
  }
  // corner piers (RCC columns standing slightly proud) on exposed corners
  if (!shed && !apt) for (let i = 0; i < n; i++) {
    const p = pts[i], prev = pts[(i + n - 1) % n], next = pts[(i + 1) % n];
    const ax = p[0] - prev[0], az = p[1] - prev[1], bx = next[0] - p[0], bz = next[1] - p[1];
    if (ax * bz - az * bx < 0) continue;   // reflex corner
    const L = Math.hypot(bx, bz); if (L < 1.5) continue;
    if (ctx.party(p[0] + (bz / L - ax / Math.hypot(ax, az)) * 0.6, p[1] + (-bx / L - az / Math.hypot(ax, az)) * 0.6)) continue;
    K.obox(D, p[0], topY / 2 + 0.1, p[1], bx / L, bz / L, 0.12, topY / 2 - 0.1, 0.12, brick ? concrete : wall.clone().multiplyScalar(0.93));
  }
  // roof slab (triangulated footprint)
  roof(K, W, pts, topY, shed);
  if (shed) return;
  if (kind === 'temple') { shikhara(K, D, cx, cz, Math.sqrt(s.area) * 0.32, topY, wall); return; }
  // roof clutter: stair room (mumty), water tanks, rebar on unfinished houses, clothes line
  const ed = exposedEdges.length ? exposedEdges : [{ ux: 1, uz: 0 }];
  let lon = ed[0]; for (const e of ed) if (e.L > (lon.L || 0)) lon = e;
  const ux = lon.ux ?? 1, uz = lon.uz ?? 0, wx = -uz, wz = ux;
  const fits = (x, z, hu, hw) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([a, c]) => pointIn(pts, x + ux * hu * a + wx * hw * c, z + uz * hu * a + wz * hw * c));
  const spot = (hu, hw) => {
    for (let k = 0; k < n; k++) { const t = 0.5 + R() * 0.15, x = cx + (pts[k][0] - cx) * t, z = cz + (pts[k][1] - cz) * t; if (fits(x, z, hu + 0.3, hw + 0.3)) return [x, z]; }
    return fits(cx, cz, hu + 0.3, hw + 0.3) ? [cx, cz] : null;
  };
  let tankAt = null, tankY = topY;
  if (!s.unfinished && floors > 1 && s.area > 30 && R() < (apt ? 0.9 : 0.6)) {
    const hu = 1.5, hw = 1.35, mh = 2.5, p = spot(hu, hw);
    if (p) {
      const [mx, mz] = p, P = (a, c) => [mx + ux * hu * a + wx * hw * c, mz + uz * hu * a + wz * hw * c];
      const mc = brick ? CELL.brickPlain : plain;
      K.face(W, P(-1, 1), P(1, 1), topY, topY + mh, mc, tint, 0, mh / 3.2);
      K.face(W, P(1, -1), P(-1, -1), topY, topY + mh, mc, tint, 0, mh / 3.2);
      K.face(W, P(1, 1), P(1, -1), topY, topY + mh, brick ? CELL.brickDoor : CELL.stairOpen, tint, 0, mh / 3.2);
      K.face(W, P(-1, -1), P(-1, 1), topY, topY + mh, mc, tint, 0, mh / 3.2);
      K.obox(D, mx, topY + mh + 0.05, mz, ux, uz, hu + 0.12, 0.06, hw + 0.12, concrete, true);
      tankAt = [mx, mz]; tankY = topY + mh + 0.11;
    }
  }
  const tanks = s.unfinished ? (R() < 0.3 ? 1 : 0) : apt ? 2 + ((R() * 3) | 0) : R() < 0.82 ? (R() < 0.25 ? 2 : 1) : 0;
  const black = col.setHex(0x171716).clone();
  for (let k = 0; k < tanks; k++) {
    let p = tankAt && k < 2 ? [tankAt[0] + wx * (k ? 1.2 : -0.1) * (k ? 1 : 0), tankAt[1] + wz * (k ? 1.2 : 0)] : spot(0.8, 0.8);
    if (!p) continue;
    let y = tankAt && k < 2 ? tankY : topY;
    const r = 0.5 + R() * 0.2, th = 0.95 + R() * 0.35;
    if (!(tankAt && k < 2) && R() < 0.4) { for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.box(D, p[0] + a * r * 0.7, y + 0.6, p[1] + c * r * 0.7, 0.03, 0.6, 0.03, col.setHex(0x3a3d3b)); y += 1.2; }
    K.cyl(D, p[0], y, p[1], r, th, 9, R() < 0.12 ? col.setHex(0xd8d4c8).clone() : black);
    K.cyl(D, p[0], y + th, p[1], r * 0.35, 0.12, 6, black);
  }
  if (s.unfinished) {   // column stubs with rusty rebar sticking out
    const rust = col.setHex(0x5b3d2a).clone();
    for (let i = 0; i < n; i++) {
      const p = pts[i], x = p[0] + (cx - p[0]) * 0.04, z = p[1] + (cz - p[1]) * 0.04;
      K.box(D, x, topY + 0.15, z, 0.15, 0.15, 0.15, concrete);
      const len = 0.7 + R() * 0.7;
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.cyl(D, x + a * 0.09, topY + 0.3, z + c * 0.09, 0.016, len * (0.85 + R() * 0.3), 3, rust, false);
    }
  }
  if (R() < 0.3 && s.area > 40) {   // clothes line with washing
    const p = spot(2.2, 0.3);
    if (p) {
      const pole = col.setHex(0x55575a).clone(), a = [p[0] - ux * 2.2, p[1] - uz * 2.2], b2 = [p[0] + ux * 2.2, p[1] + uz * 2.2];
      for (const q of [a, b2]) K.box(D, q[0], topY + 0.9, q[1], 0.025, 0.9, 0.025, pole);
      K.obox(D, p[0], topY + 1.75, p[1], ux, uz, 2.2, 0.008, 0.008, pole);
      for (let k = 0; k < 5; k++) {
        if (R() < 0.3) continue;
        const t = -1.8 + k * 0.9, h = 0.5 + R() * 0.5;
        K.obox(D, p[0] + ux * t, topY + 1.75 - h / 2, p[1] + uz * t, ux, uz, 0.3 + R() * 0.15, h / 2, 0.01, col.setHSL(R(), 0.35 + R() * 0.4, 0.35 + R() * 0.35).clone());
      }
    }
  }
  if (R() < 0.12) {   // dish antenna on a short mast
    const p = spot(0.4, 0.4);
    if (p) { K.box(D, p[0], topY + 0.5, p[1], 0.03, 0.5, 0.03, col.setHex(0x444444)); K.cyl(D, p[0], topY + 0.95, p[1], 0.32, 0.05, 8, col.setHex(0xd6d3cc)); }
  }
}

function roof(K, W, pts, y, shed) {
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  let tris; try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { return; }
  const [u0, vb, u1, vt] = cellUV(shed ? CELL.tin : CELL.roof);
  const i0 = W.P.length / 3;
  for (const p of pts) {
    K._p(W, p[0], y + 0.01, p[1]); K._n(W, 0, 1, 0); W.C.push(1, 1, 1);
    // world-space metres folded into the cell (roof cell is plain concrete, seams do not show)
    const fu = ((p[1] / 3.2) % 1 + 1) % 1, fv = ((p[0] / 3.2) % 1 + 1) % 1;
    W.U.push(u0 + (u1 - u0) * (0.2 + fu * 0.6), vb + (vt - vb) * (0.2 + fv * 0.6));
  }
  for (const [a, b, c] of tris) {
    const A_ = pts[a], B_ = pts[b], C_ = pts[c];
    const ny = (B_[1] - A_[1]) * (C_[0] - A_[0]) - (B_[0] - A_[0]) * (C_[1] - A_[1]);
    if (ny > 0) W.I.push(i0 + a, i0 + b, i0 + c); else W.I.push(i0 + a, i0 + c, i0 + b);
  }
}

function shikhara(K, D, x, z, r, y, c) {
  r = Math.max(1.2, Math.min(r, 4)); const h = r * 2.6, top = new THREE.Color(0xe8902a);
  const P = [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]];
  for (let i = 0; i < 4; i++) {
    const a = P[i], b = P[(i + 1) % 4], mx = (a[0] + b[0]) / 2 - x, mz = (a[1] + b[1]) / 2 - z, L = Math.hypot(mx, mz);
    K.quad(D, [[a[0], y, a[1]], [b[0], y, b[1]], [x, y + h, z], [x, y + h, z]], [mx / L, 0.4, mz / L], null, i % 2 ? c : c.clone().multiplyScalar(0.9));
  }
  K.cyl(D, x, y + h - 0.2, z, 0.35, 0.6, 8, top);
  K.box(D, x, y + h + 1.2, z, 0.03, 0.9, 0.03, col.setHex(0x555555));
  K.obox(D, x + 0.4, y + h + 1.7, z, 1, 0, 0.4, 0.25, 0.01, top);
}

// ---------------------------------------------------------------- streaming manager
export function realHouses(scene, { buildings, groundAt, streets, streetCls, onNight, quality, extraShadow = true }) {
  const low = !!quality.low;
  const RANGE = low ? 230 : 330, DROP = RANGE + 160;
  // materials (one set for every tile)
  const atlas = buildAtlas();
  const wallMat = pbrTop(new THREE.MeshStandardMaterial({ map: atlas.map, emissiveMap: atlas.emissive, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: 0.93 }),
    A.tex.wall, 3.2, { k: 0.32, wall: true, tint: 1.1 });
  patchWalls(wallMat, GROUND);
  const detailMat = pbrTop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), A.tex.concrete, 2.6, { k: 0.5, nor: 0.25 });
  const grillMat = new THREE.MeshStandardMaterial({ map: grillTexture(), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, color: 0x2a2f2c, roughness: 0.55, metalness: 0.35 });
  const aoMat = new THREE.MeshBasicMaterial({ color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  onNight((n) => { wallMat.emissiveIntensity = n * 0.55; wallMat.userData.uRoomDay.value = 1 - n; });

  // bucket footprints into tiles; spatial grid for party-wall tests
  const tiles = new Map(), grid = new Map(), G = 24;
  const gk = (i, j) => i * 100003 + j;
  buildings.forEach((b) => {
    if (b.noDetail) return;
    const [cx, cz] = centroid(b.pts);
    const k = Math.floor(cx / TILE) + ':' + Math.floor(cz / TILE);
    let t = tiles.get(k); if (!t) tiles.set(k, t = { k, x: (Math.floor(cx / TILE) + 0.5) * TILE, z: (Math.floor(cz / TILE) + 0.5) * TILE, list: [], meshes: null });
    t.list.push(b);
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of b.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    b.bb = [x0, z0, x1, z1];
    for (let i = Math.floor(x0 / G); i <= Math.floor(x1 / G); i++) for (let j = Math.floor(z0 / G); j <= Math.floor(z1 / G); j++) { const q = gk(i, j); let a = grid.get(q); if (!a) grid.set(q, a = []); a.push(b); }
  });
  const party = (x, z, self) => {
    for (const b of grid.get(gk(Math.floor(x / G), Math.floor(z / G))) || []) {
      if (b === self) continue; const bb = b.bb;
      if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue;
      if (pointIn(b.pts, x, z)) return true;
    }
    return false;
  };
  const role = (self) => (ax, az, bx, bz, nx, nz, L) => {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    // touching neighbour: probe 0.8 m out at three points along the wall
    let hits = 0;
    for (const t of [0.2, 0.5, 0.8]) if (party(ax + (bx - ax) * t + nx * 0.8, az + (bz - az) * t + nz * 0.8, self)) hits++;
    if (hits >= 2) return { role: 'party' };
    const lane = party(mx + nx * 3.2, mz + nz * 3.2, self);
    const st = streetCls(mx + nx * 2, mz + nz * 2, 9);
    if (st >= 0 && L > 2.5) return { role: 'street', cls: st, lane };
    return { role: 'open', lane };
  };

  // street segments per tile for the electric poles and their sagging wires
  const segs = new Map();
  for (const st of streets || []) if (st.cls >= 1 && st.cls <= 4) for (let i = 0; i + 1 < st.pts.length; i++) {
    const [ax, az] = st.pts[i], [bx, bz] = st.pts[i + 1];
    const k = Math.floor((ax + bx) / 2 / TILE) + ':' + Math.floor((az + bz) / 2 / TILE);
    let a = segs.get(k); if (!a) segs.set(k, a = []); a.push([ax, az, bx, bz, st.cls]);
  }
  const poleC = new THREE.Color(0x8e8a82), wireC = new THREE.Color(0x1a1a1a), tfC = new THREE.Color(0x5d625e);
  const poles = (K, k) => {
    const { D } = K.tile();
    for (const [ax, az, bx, bz, cls] of segs.get(k) || []) {
      const L = Math.hypot(bx - ax, bz - az); if (L < 20) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, off = [13, 10, 8, 6, 4.5][cls] / 2 + 0.7, nx = -uz * off, nz = ux * off;
      let prev = null;
      for (let t = 6; t < L - 4; t += 30) {
        const x = ax + ux * t + nx, z = az + uz * t + nz, g = groundAt(x, z) - GROUND;
        if (party(x, z, null)) { prev = null; continue; }
        K.box(D, x, g + 4.3, z, 0.1, 4.3, 0.1, poleC);
        K.obox(D, x, g + 8.1, z, -uz, ux, 0.7, 0.05, 0.05, poleC);   // cross arm
        if (((t / 30) | 0) % 5 === 2) K.obox(D, x + ux * 0.5, g + 6.2, z + uz * 0.5, ux, uz, 0.45, 0.6, 0.35, tfC, true);   // transformer
        if (prev) for (const w of [-0.6, 0, 0.6]) {   // three wires sagging in four pieces
          const sx = prev[0] - uz * w, sz = prev[1] + ux * w, ex = x - uz * w, ez = z + ux * w, y0 = prev[2] + 8.15, y1 = g + 8.15;
          for (let q = 0; q < 4; q++) {
            const a0 = q / 4, a1 = (q + 1) / 4, sag = (a) => 4 * a * (1 - a) * 0.9;
            const pa = [sx + (ex - sx) * a0, y0 + (y1 - y0) * a0 - sag(a0), sz + (ez - sz) * a0], pb = [sx + (ex - sx) * a1, y0 + (y1 - y0) * a1 - sag(a1), sz + (ez - sz) * a1];
            K.quad(D, [[pa[0], pa[1] - 0.02, pa[2]], [pb[0], pb[1] - 0.02, pb[2]], [pb[0], pb[1] + 0.02, pb[2]], [pa[0], pa[1] + 0.02, pa[2]]], [-uz, 0, ux], null, wireC);
            K.quad(D, [[pb[0], pb[1] - 0.02, pb[2]], [pa[0], pa[1] - 0.02, pa[2]], [pa[0], pa[1] + 0.02, pa[2]], [pb[0], pb[1] + 0.02, pb[2]]], [uz, 0, -ux], null, wireC);
          }
        }
        prev = [x, z, g];
      }
    }
  };
  const K = new PolyKit();
  const build = (t) => {
    K.T = null;
    for (const b of t.list) polyHouse(K, b, { role: role(b), party: (x, z) => party(x, z, b), groundAt });
    poles(K, t.k);
    const out = [];
    const T = K.T; if (!T) { t.meshes = []; return; }
    if (!T.W.empty) { const m = new THREE.Mesh(T.W.geometry(), wallMat); m.receiveShadow = true; m.castShadow = !low && extraShadow; out.push(m); }
    if (!T.D.empty) { const m = new THREE.Mesh(T.D.geometry(), detailMat); m.receiveShadow = true; m.castShadow = !low; out.push(m); }
    if (!T.G.empty && !low) out.push(new THREE.Mesh(T.G.geometry(), grillMat));
    if (!T.O.empty) { const m = new THREE.Mesh(T.O.geometry(), aoMat); m.renderOrder = 1; out.push(m); }
    for (const m of out) { m.matrixAutoUpdate = false; m.name = 'houses ' + t.k; scene.add(m); }
    t.meshes = out; K.T = null;
  };
  const drop = (t) => { for (const m of t.meshes) { scene.remove(m); m.geometry.dispose(); } t.meshes = null; };
  const list = [...tiles.values()];
  const last = new THREE.Vector3(1e9, 0, 1e9);
  const stats = { built: 0, live: 0 };
  return {
    stats, tiles: list,
    // build the tiles near the camera (closest first) within a time budget; drop far ones
    update(cam, force = false) {
      const jump = cam.distanceTo(last) > 120 || force;
      last.copy(cam);
      const want = [];
      for (const t of list) {
        const d = Math.hypot(t.x - cam.x, t.z - cam.z);
        if (t.meshes && d > DROP) drop(t);
        else if (!t.meshes && d < RANGE + TILE * 0.7) want.push([d, t]);
      }
      want.sort((a, b) => a[0] - b[0]);
      const t0 = performance.now();
      for (const [, t] of want) { build(t); stats.built++; if (!jump && performance.now() - t0 > 6) break; }
      const dt = performance.now() - t0; if (!jump) stats.maxMs = Math.max(stats.maxMs || 0, Math.round(dt));
      stats.live = list.reduce((a, t) => a + (t.meshes ? 1 : 0), 0);
    },
  };
}
