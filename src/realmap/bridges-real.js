// Drivable bridges and flyovers of the real map, at their OpenStreetMap geometry (assets/osm/bridges.json).
//  - J.P. Setu (Digha–Sonpur): road on top of a steel truss with the railway inside it, the concrete approach from the
//    Digha junction (at Ganga Path level) climbing over the Ganga Path, and a train running the rail line.
//  - Mahatma Gandhi Setu (Gai Ghat–Hajipur): two carriageways, concrete approaches with wall piers, the rebuilt steel
//    through-trusses over the river, and the Gai Ghat ramps between the Ganga Path and the Setu.
//  - Atal Path (the Digha–AIIMS elevated corridor and the Atal Path flyover pieces) and the other city flyovers.
// Every deck is a polyline with a height per vertex and a half width, the same shape as a decoded junction link
// (links.js), so the world's LinkIndex answers heightAt / bounds for them: what you see is what you drive.
// Frame: x = metres north, z = metres east, y up; deck/Ganga Path level y = 0, city ground y = -10.
import * as THREE from 'three';
import { A, pbrTop } from '../assets.js';
import * as TX from '../tex.js';
import { Tiles } from './batch.js';
import { GROUND, WATER_Y, CW_IN, CW_OUT, PARAPET } from './data.js';
import { OpenLane, loopNearest, loopPoints, polyPoints } from './lanes.js';

export const JP_H = 16.5;     // J.P. Setu road deck (the rail deck inside the truss clears the Ganga Path by 6 m)
export const GS_H = 9.5;      // Gandhi Setu deck over the Ganga Path and the river
const CROSS = 8.8;            // any flyover passing over the Ganga Path
const FLY = 7.5;              // city flyover deck above the ground
const BAR = 0.45;             // crash barrier base
const STEP = 5;               // deck vertex spacing (m)
const UP = [0, 1, 0], DOWN = [0, -1, 0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

const poly = (flat) => { const p = []; for (let i = 0; i < flat.length; i += 2) p.push([flat[i], flat[i + 1]]); return p; };
function cumul(p) { const s = [0]; for (let i = 1; i < p.length; i++) s.push(s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return s; }
function resample(p, step) {
  const cum = cumul(p), L = cum[cum.length - 1], n = Math.max(1, Math.round(L / step)), out = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const s = L * k / n;
    while (j < p.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    out.push([p[j][0] + (p[j + 1][0] - p[j][0]) * t, p[j][1] + (p[j + 1][1] - p[j][1]) * t]);
  }
  return out;
}
// point + unit tangent at arc length s of a deck
function pointAt(d, s) {
  s = clamp(s, 0, d.len);
  let i = Math.min(d.p.length - 2, Math.max(0, Math.floor(s / d.step)));
  while (i < d.p.length - 2 && d.s[i + 1] < s) i++;
  while (i > 0 && d.s[i] > s) i--;
  const t = (s - d.s[i]) / (d.s[i + 1] - d.s[i] || 1), a = d.p[i], b = d.p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, y: d.y ? d.y[i] + (d.y[i + 1] - d.y[i]) * t : 0, tx: (b[0] - a[0]) / L, tz: (b[1] - a[1]) / L };
}
// nearest arc length on a deck to (x, z)
export function deckNearest(d, x, z) {
  let bs = 0, bd = Infinity;
  for (let i = 0; i + 1 < d.p.length; i++) {
    const [ax, az] = d.p[i], [bx, bz] = d.p[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1), dd = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
    if (dd < bd) { bd = dd; bs = d.s[i] + t * (d.s[i + 1] - d.s[i]); }
  }
  return { s: bs, d: Math.sqrt(bd) };
}

// join bridge pieces that continue each other into chains
function chains(list) {
  const pcs = list.map((b, k) => ({ k, b, p: poly(b.p), used: false })).filter((q) => q.b.k === 'road' && q.p.length > 1);
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 6;
  const dir = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
  const out = [];
  for (const q of pcs) {
    if (q.used) continue;
    q.used = true;
    let p = q.p.slice(); const mem = [q];
    for (let grown = true; grown;) {
      grown = false;
      for (const r of pcs) {
        if (r.used) continue;
        const cands = r.b.oneway ? [r.p] : [r.p, r.p.slice().reverse()];
        for (const rp of cands) {
          const e = p.length - 1;
          if (near(p[e], rp[0])) {
            const a = dir(p[e - 1], p[e]), b = dir(rp[0], rp[1]);
            if (a[0] * b[0] + a[1] * b[1] < 0.5) continue;
            p = p.concat(rp.slice(1)); r.used = true; mem.push(r); grown = true; break;
          }
          if (near(rp[rp.length - 1], p[0])) {
            const a = dir(rp[rp.length - 2], rp[rp.length - 1]), b = dir(p[0], p[1]);
            if (a[0] * b[0] + a[1] * b[1] < 0.5) continue;
            p = rp.concat(p.slice(1)); r.used = true; mem.push(r); grown = true; break;
          }
        }
      }
    }
    out.push({
      p, members: mem.map((m) => m.k), name: mem.map((m) => m.b.n).find((n) => n) || '',
      lanes: Math.max(...mem.map((m) => m.b.lanes || 2)), oneway: mem.every((m) => m.b.oneway), layer: Math.max(...mem.map((m) => m.b.layer || 1)),
    });
  }
  return out;
}

// =====================================================================
// geometry helpers (all into Tiles batches: one draw call per tile and material)
// =====================================================================
// square-section member from a to b ([x, y, z])
function beam(B, a, b, w, col, h = w) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz); if (L < 1e-3) return;
  const d = [dx / L, dy / L, dz / L];
  let ref = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let sx = d[1] * ref[2] - d[2] * ref[1], sy = d[2] * ref[0] - d[0] * ref[2], sz = d[0] * ref[1] - d[1] * ref[0];
  const sl = Math.hypot(sx, sy, sz); sx /= sl; sy /= sl; sz /= sl;
  const ux = sy * d[2] - sz * d[1], uy = sz * d[0] - sx * d[2], uz = sx * d[1] - sy * d[0];
  const hw = w / 2, hh = h / 2;
  const c = (p, a1, a2) => [p[0] + sx * a1 + ux * a2, p[1] + sy * a1 + uy * a2, p[2] + sz * a1 + uz * a2];
  const quads = [[hw, -hh, hw, hh, [sx, sy, sz]], [-hw, hh, -hw, -hh, [-sx, -sy, -sz]], [-hw, hh, hw, hh, [ux, uy, uz]], [hw, -hh, -hw, -hh, [-ux, -uy, -uz]]];
  for (const [a1, a2, b1, b2, n] of quads) B.quad(c(a, a1, a2), c(b, a1, a2), c(b, b1, b2), c(a, b1, b2), n, null, col);
}
// vertical prism (sides only + top) centred at (x, z)
function prism(B, x, z, r, y0, y1, col, sides = 8, rot = Math.PI / 8) {
  for (let k = 0; k < sides; k++) {
    const a0 = rot + k / sides * Math.PI * 2, a1 = rot + (k + 1) / sides * Math.PI * 2, am = (a0 + a1) / 2;
    B.quad([x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r], [x + Math.cos(a1) * r, y1, z + Math.sin(a1) * r], [x + Math.cos(a0) * r, y1, z + Math.sin(a0) * r], [Math.cos(am), 0, Math.sin(am)], null, col);
  }
}
// oriented box: centre, along-axis (tx, tz), half sizes (along, across, y range)
function obox(B, x, z, tx, tz, ha, hc, y0, y1, col, taperBottom = 1) {
  const lx = -tz, lz = tx;
  const P = (a, c, y, k = 1) => [x + tx * a * k + lx * c * k, y, z + tz * a * k + lz * c * k];
  const kb = taperBottom;
  const fc = [[ha, -hc, ha, hc, [tx, 0, tz]], [-ha, hc, -ha, -hc, [-tx, 0, -tz]], [-ha, hc, ha, hc, [lx, 0, lz]], [ha, -hc, -ha, -hc, [-lx, 0, -lz]]];
  for (const [a0, c0, a1, c1, n] of fc) B.quad([x + tx * a0 + lx * c0 * kb, y0, z + tz * a0 + lz * c0 * kb], [x + tx * a1 + lx * c1 * kb, y0, z + tz * a1 + lz * c1 * kb], P(a1, c1, y1), P(a0, c0, y1), n, null, col);
  B.quad(P(-ha, -hc, y1), P(ha, -hc, y1), P(ha, hc, y1), P(-ha, hc, y1), UP, null, col);
  B.quad([x - tx * ha - lx * hc * kb, y0, z - tz * ha - lz * hc * kb], [x + tx * ha - lx * hc * kb, y0, z + tz * ha - lz * hc * kb], [x + tx * ha + lx * hc * kb, y0, z + tz * ha + lz * hc * kb], [x - tx * ha + lx * hc * kb, y0, z - tz * ha + lz * hc * kb], DOWN, null, col);
}

// =====================================================================
export function buildRealBridges({ osm, index, cws, terrain, land, quality = {}, concMat, onNight, links = [] }) {
  const T = new Tiles(500);
  const tAt = (x, z) => terrain.at(x, z);
  const lamps = [];                       // { x, y, z, nx, nz } arm toward (nx, nz)
  const signs = [];                       // { lines, x, y, z, yaw, w, h, bg }
  const ticks = [];
  const L = land, inMap = (x, z) => x > L.x0 + 60 && x < L.x1 - 120 && z > L.z0 + 60 && z < L.z1 - 60;
  const water = (x, z) => tAt(x, z) < GROUND - 1.0;
  const gpq = {};
  // over the Ganga Path corridor (either carriageway, the median between them, or the parapet)?
  const overGP = (x, z, pad = 2) => {
    const r = index.query(x, z, 30, -1, gpq);
    return !!r && r.u < PARAPET + pad && r.u > -r.c.gap[r.i] - 1;
  };
  // the Ganga Path at deck level (not one of its own viaduct stretches) within `rad`
  const gpLevel = (x, z, rad = 32) => {
    const r = index.query(x, z, rad, -1, gpq); if (!r) return false;
    for (let k = -3; k <= 3; k++) { const j = clamp(r.i + k, 0, r.c.n - 1); if (r.c.b[j] === 1) return false; }
    return true;
  };

  // ---------------------------------------------------------------- decks
  const raw = chains(osm.bridges);
  const decks = [];
  const eb = cws[0];
  const ebS = (x, z) => { const r = index.query(x, z, 60, 0, {}); return r ? eb.s[r.i] : null; };
  for (const ch of raw) {
    let p = resample(ch.p, STEP);
    // keep the longest run inside the built map
    let best = [0, -1];
    for (let i = 0, a = -1; i <= p.length; i++) {
      const ok = i < p.length && inMap(p[i][0], p[i][1]);
      if (ok && a < 0) a = i;
      if (!ok && a >= 0) { if (i - 1 - a > best[1] - best[0]) best = [a, i - 1]; a = -1; }
    }
    if (best[1] - best[0] < 4) continue;
    const open = [best[0] > 0, best[1] < p.length - 1];
    p = p.slice(best[0], best[1] + 1);
    const len = cumul(p).at(-1);
    // a long layer-2 bridge crossing the Ganga Path is one of the two river bridges
    let kind = 'fly', crossS = null;
    for (const [x, z] of p) if (overGP(x, z, 0)) { crossS = ebS(x, z); break; }
    if (ch.layer >= 2 && len > 1200 && crossS !== null) kind = crossS < 4000 ? 'jp' : 'gs';
    else if (/atal/i.test(ch.name)) kind = 'atal';
    const d = { p, kind, name: ch.name, layer: ch.layer, lanes: ch.lanes, oneway: ch.oneway, open, members: ch.members, br: 1, ow: ch.oneway ? 1 : 0, id: 'osm-bridge-' + ch.members.join('-') };
    d.hwV = Math.max(1, ch.lanes) * 1.75 + (ch.oneway ? 1.0 : 1.5);
    if (kind === 'jp') {
      // the OSM bridge starts just past the Digha junction: lead it in from the junction slip-road node at grade
      const s0 = p[0]; let bn = null, bd = 60;
      for (const l of osm.road.links || []) for (const e of [[l.p[0], l.p[1]], [l.p[l.p.length - 2], l.p[l.p.length - 1]]]) {
        const dd = Math.hypot(e[0] - s0[0], e[1] - s0[1]);
        if (dd < bd && dd > 4 && gpLevel(e[0], e[1])) { bd = dd; bn = e; }
      }
      if (bn) d.p = resample([bn, ...p], STEP);
    }
    decks.push(d);
  }
  const jp = decks.find((d) => d.kind === 'jp');
  const gsList = decks.filter((d) => d.kind === 'gs');
  // northbound / southbound Gandhi Setu by which end is in the city (south)
  for (const d of gsList) d.tag = d.p[0][0] < d.p.at(-1)[0] ? 'gsN' : 'gsS';
  // the Atal Path elevated corridor (the long layer-2 pair): southbound starts at Digha
  for (const d of decks) if (d.kind === 'atal' && d.layer >= 2 && cumul(d.p).at(-1) > 2000) d.tag = d.p[0][0] > d.p.at(-1)[0] ? 'atalS' : 'atalN';
  if (jp) jp.tag = 'jp';

  // ---------------------------------------------------------------- Gai Ghat ramps (Ganga Path <-> Gandhi Setu)
  const gsN = decks.find((d) => d.tag === 'gsN'), gsS = decks.find((d) => d.tag === 'gsS');
  const fin = (d) => { d.s = cumul(d.p); d.len = d.s.at(-1); d.step = d.len / (d.p.length - 1); return d; };
  decks.forEach(fin);
  const ramps = [];
  if (gsN && gsS) {
    const hwR = 4.3, u0 = CW_OUT + hwR - 2.6;
    const cross = deckNearest(gsN, ...(() => { for (const [x, z] of gsN.p) if (overGP(x, z, 0)) return [x, z]; return gsN.p[0]; })());
    const cS = (() => { for (let i = 0; i < gsS.p.length; i++) if (overGP(gsS.p[i][0], gsS.p[i][1], 0)) return gsS.s[i]; return gsS.len / 2; })();
    const ci = index.query(gsN.p[Math.round(cross.s / gsN.step)][0], gsN.p[Math.round(cross.s / gsN.step)][1], 60, 0, {}).i;
    const ebAt = (i, u) => ({ x: eb.x[i] + eb.nx[i] * u, z: eb.z[i] + eb.nz[i] * u, tx: eb.tx[i], tz: eb.tz[i] });
    const hermite = (P0, T0, P1, T1, y0, y1, n = 90) => {
      const Lc = Math.hypot(P1.x - P0.x, P1.z - P0.z), k = Lc * 0.6, out = [], ys = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, h00 = 2 * t ** 3 - 3 * t ** 2 + 1, h10 = t ** 3 - 2 * t ** 2 + t, h01 = -2 * t ** 3 + 3 * t ** 2, h11 = t ** 3 - t ** 2;
        out.push([h00 * P0.x + h10 * k * T0[0] + h01 * P1.x + h11 * k * T1[0], h00 * P0.z + h10 * k * T0[1] + h01 * P1.z + h11 * k * T1[1]]);
      }
      const p = resample(out, STEP), s = cumul(p), Lr = s.at(-1);
      for (const v of s) ys.push(y0 + (y1 - y0) * smooth(v / Lr));
      return { p, y: ys };
    };
    const side = (d, s, x, z) => { const q = pointAt(d, s); return Math.sign((x - q.x) * -q.tz + (z - q.z) * q.tx) || 1; };   // + = left of travel
    // on-ramp: eastbound (river-side) carriageway, before the Setu -> climbs beside the Ganga Path -> merges onto the northbound deck
    {
      const i0 = Math.max(4, ci - Math.round(430 / (eb.len / eb.n)));
      const A0 = ebAt(i0, u0), sM = cross.s + 210, q = pointAt(gsN, sM);
      const sg = side(gsN, sM, A0.x, A0.z), off = sg * (gsN.hwV + hwR - 2.4);
      const B0 = { x: q.x - q.tz * off, z: q.z + q.tx * off };
      const r = hermite(A0, [A0.tx, A0.tz], B0, [q.tx, q.tz], 0, 0);
      const d = { p: r.p, kind: 'ramp', name: 'Gai Ghat ramp', hwV: hwR, oneway: true, ow: 1, br: 1, open: [false, false], id: 'gs-on', tag: 'gsOn', fixedY: true, merge: { deck: gsN, s0: sM - 70, s1: sM + 8, side: sg } };
      fin(d); d.yEnd = () => pointAt(gsN, sM).y; d.gpSide = side(d, 0, eb.x[i0], eb.z[i0]); ramps.push(d);
    }
    // off-ramp: southbound deck, before the Ganga Path -> descends -> joins the eastbound carriageway after the Setu
    {
      const sP = cS - 210, q = pointAt(gsS, sP);
      const i1 = Math.min(eb.n - 5, ci + Math.round(430 / (eb.len / eb.n)));
      const B1 = ebAt(i1, u0);
      const sg = side(gsS, sP, B1.x, B1.z), off = sg * (gsS.hwV + hwR - 2.4);
      const A1 = { x: q.x - q.tz * off, z: q.z + q.tx * off };
      const r = hermite(A1, [q.tx, q.tz], B1, [B1.tx, B1.tz], 0, 0);
      const d = { p: r.p, kind: 'ramp', name: 'Gai Ghat ramp', hwV: hwR, oneway: true, ow: 1, br: 1, open: [false, false], id: 'gs-off', tag: 'gsOff', fixedY: true, merge: { deck: gsS, s0: sP - 8, s1: sP + 70, side: sg } };
      fin(d); d.yStart = () => pointAt(gsS, sP).y; d.gpSide = side(d, d.len, eb.x[i1], eb.z[i1]); ramps.push(d);
    }
  }

  // ---------------------------------------------------------------- height profiles
  const endY = (d, e) => {
    if (d.open[e]) return null;
    const [x, z] = e ? d.p.at(-1) : d.p[0];
    if (gpLevel(x, z)) return 0;
    const c = land.classAt(x, z);
    if (d.kind === 'jp' || d.kind === 'gs') { if (c === 1 || c === 2 || water(x, z)) return null; }
    return tAt(x, z);
  };
  for (const d of decks) {
    const n = d.p.length, y = new Float64Array(n), G = d.kind === 'jp' || d.kind === 'gs' ? 0.04 : 0.06;
    for (let i = 0; i < n; i++) {
      const [x, z] = d.p[i];
      let t = d.kind === 'jp' ? JP_H : d.kind === 'gs' ? GS_H : tAt(x, z) + (d.layer >= 2 ? 9 : FLY);
      if (overGP(x, z, 4)) t = Math.max(t, d.kind === 'jp' ? JP_H : CROSS);
      y[i] = t;
    }
    // humps over the Ganga Path get approach grades
    for (let i = 1; i < n; i++) y[i] = Math.max(y[i], y[i - 1] - G * (d.s[i] - d.s[i - 1]));
    for (let i = n - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] - G * (d.s[i + 1] - d.s[i]));
    const e0 = endY(d, 0), e1 = endY(d, 1);
    for (let i = 0; i < n; i++) {
      if (e0 !== null) y[i] = clamp(y[i], e0 - G * d.s[i], e0 + G * d.s[i]);
      if (e1 !== null) y[i] = clamp(y[i], e1 - G * (d.len - d.s[i]), e1 + G * (d.len - d.s[i]));
    }
    // vertical curves
    for (let pass = 0; pass < 2; pass++) {
      const src = Float64Array.from(y);
      for (let i = 1; i < n - 1; i++) { const w = Math.min(7, i, n - 1 - i); let s = 0; for (let k = -w; k <= w; k++) s += src[i + k]; y[i] = s / (2 * w + 1); }
    }
    d.y = y;
  }
  for (const d of ramps) {
    const n = d.p.length, y0 = d.yStart ? d.yStart() : 0, y1 = d.yEnd ? d.yEnd() : 0;
    d.y = Float64Array.from(d.s, (s) => y0 + (y1 - y0) * smooth(s / d.len));
    decks.push(d);
  }
  for (const d of decks) d.hw = d.hwV - BAR - 0.05;   // drivable half width (inside the barriers)

  // ---------------------------------------------------------------- materials
  const deckMat = pbrTop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), A.tex.asphalt, 4.4, { asphalt: true, nor: 0.31, rough: 0.88 });
  const steelMat = pbrTop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.45 }), A.tex.concrete, 4, { k: 0.18, wall: true });
  const cAsph = new THREE.Color(0x1d1d1e), cWhite = new THREE.Color(0xd8d6cf), cYel = new THREE.Color(0xd9b545);
  const cBar = new THREE.Color(0xc9c4b8), cSlab = new THREE.Color(0xb4afa4), cGird = new THREE.Color(0xa9a397), cPier = new THREE.Color(0xa29c90), cDark = new THREE.Color(0x8a857b), cFoot = new THREE.Color(0x837d70);
  const cSteel = new THREE.Color(0x6a7177), cSteelGS = new THREE.Color(0x9aa2a7), cRail = new THREE.Color(0x3a3836), cPlate = new THREE.Color(0x55595c), cWire = new THREE.Color(0x3c3a36);

  // ---------------------------------------------------------------- frames
  const frames = (d) => d.p.map(([x, z], i) => {
    const a = d.p[Math.max(0, i - 1)], b = d.p[Math.min(d.p.length - 1, i + 1)], Lt = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const tx = (b[0] - a[0]) / Lt, tz = (b[1] - a[1]) / Lt;
    return { x, z, y: d.y[i], s: d.s[i], tx, tz, lx: -tz, lz: tx };
  });
  const at = (f, u, v) => [f.x + f.lx * u, f.y + v, f.z + f.lz * u];
  const atY = (f, u, y) => [f.x + f.lx * u, y, f.z + f.lz * u];
  const latN = (f, sg) => [f.lx * sg, 0, f.lz * sg];

  // river sections (steel trusses) per deck: s range over water, extended to the banks
  const riverRange = (d) => {
    let a = null, b = null;
    for (let i = 0; i < d.p.length; i++) if (water(d.p[i][0], d.p[i][1])) { if (a === null) a = d.s[i]; b = d.s[i]; }
    return a === null ? null : [a, b];
  };

  // ---------------------------------------------------------------- deck sweep
  const barGap = (d, s, sg) => {
    // a deck that starts / ends at a junction on the Ganga Path level: no barrier across the slip roads joining it
    if (d.kind !== 'ramp' && ((s < 14 && !d.open[0] && Math.abs(d.y[0]) < 0.6) || (d.len - s < 14 && !d.open[1] && Math.abs(d.y.at(-1)) < 0.6))) return true;
    // a Setu deck opens where a Gai Ghat ramp merges into / peels off it
    for (const r of ramps) if (r.merge.deck === d && sg === r.merge.side && s > r.merge.s0 && s < r.merge.s1) return true;
    if (d.kind === 'ramp') {
      const atSetu = d.tag === 'gsOn' ? d.len - s < 70 : s < 70, atGP = d.tag === 'gsOn' ? s < 75 : d.len - s < 75;
      if (atSetu && sg === -d.merge.side) return true;
      if (atGP && sg === d.gpSide) return true;
    }
    return false;
  };
  function sweep(d) {
    const F = frames(d), hw = d.hwV, n = F.length;
    const two = !d.oneway, lanesN = Math.max(1, d.lanes || 2);
    const truss = d.truss || null;     // [s0, s1] of a steel truss span section (no concrete girder there)
    for (let i = 0; i + 1 < n; i++) {
      const a = F[i], b = F[i + 1], mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, sm = (a.s + b.s) / 2;
      const D = T.get(mx, mz, 'deck'), C = T.get(mx, mz, 'conc');
      const e = hw - BAR;
      D.quad(at(a, -e, 0.03), at(a, e, 0.03), at(b, e, 0.03), at(b, -e, 0.03), UP, null, cAsph);
      // markings: edge lines, centre line (double yellow on two-way decks, dashes between same-way lanes)
      for (const sg of [-1, 1]) D.quad(at(a, sg * (e - 0.35), 0.05), at(a, sg * (e - 0.2), 0.05), at(b, sg * (e - 0.2), 0.05), at(b, sg * (e - 0.35), 0.05), UP, null, cWhite);
      if (two) for (const o of [-0.18, 0.08]) D.quad(at(a, o, 0.05), at(a, o + 0.1, 0.05), at(b, o + 0.1, 0.05), at(b, o, 0.05), UP, null, cYel);
      else if (lanesN >= 2 && (Math.floor(sm / 4.5) % 3 === 0)) for (let k = 1; k < lanesN; k++) { const o = -e + (2 * e) * k / lanesN; D.quad(at(a, o - 0.07, 0.05), at(a, o + 0.07, 0.05), at(b, o + 0.07, 0.05), at(b, o - 0.07, 0.05), UP, null, cWhite); }
      // New Jersey barriers
      for (const sg of [-1, 1]) {
        if (barGap(d, sm, sg)) { C.quad(at(a, sg * hw, 0), at(b, sg * hw, 0), at(b, sg * hw, -0.62), at(a, sg * hw, -0.62), latN(a, sg), null, cSlab); continue; }
        const pr = [[hw - 0.42, 0], [hw - 0.2, 0.32], [hw - 0.15, 1.0], [hw, 1.0], [hw, -0.62]];
        for (let k = 0; k + 1 < pr.length; k++) {
          const [u0, v0] = pr[k], [u1, v1] = pr[k + 1], nu = -(v1 - v0), nv = u1 - u0;
          C.quad(at(a, sg * u0, v0), at(b, sg * u0, v0), at(b, sg * u1, v1), at(a, sg * u1, v1), [a.lx * nu * sg, nv, a.lz * nu * sg], null, k === 3 ? cDark : cBar);
        }
      }
      // slab underside
      C.quad(at(a, -hw, -0.62), at(a, hw, -0.62), at(b, hw, -0.62), at(b, -hw, -0.62), DOWN, null, cSlab);
      // below the slab: ramp walls near the ground, a box girder on the approaches, nothing under a steel truss
      const ga = tAt(a.x, a.z), gb = tAt(b.x, b.z), clear = Math.min(a.y - ga, b.y - gb);
      const inTruss = truss && sm > truss[0] && sm < truss[1];
      if (clear < 3.2) {
        for (const sg of [-1, 1]) C.quad(at(a, sg * hw, -0.62), at(b, sg * hw, -0.62), atY(b, sg * hw, gb - 0.4), atY(a, sg * hw, ga - 0.4), latN(a, sg), null, cGird);
      } else if (!inTruss) {
        const gw = d.kind === 'jp' || d.kind === 'gs' ? 0.72 : 0.66, gb2 = d.kind === 'jp' ? 0.42 : 0.4, gd = d.kind === 'jp' ? -2.4 : -2.2;
        for (const sg of [-1, 1]) C.quad(at(a, sg * hw * gw, -0.62), at(b, sg * hw * gw, -0.62), at(b, sg * hw * gb2, gd), at(a, sg * hw * gb2, gd), [a.lx * sg, -0.6, a.lz * sg], null, cGird);
        C.quad(at(a, -hw * gb2, gd), at(a, hw * gb2, gd), at(b, hw * gb2, gd), at(b, -hw * gb2, gd), DOWN, null, cGird);
      }
    }
    // piers every ~30 m on the approaches and flyovers
    const span = d.kind === 'jp' || d.kind === 'gs' ? 34 : 30;
    let next = span * 0.6;
    for (let i = 0; i < n; i++) {
      const f = F[i]; if (f.s < next) continue;
      next = f.s + span;
      if (truss && f.s > truss[0] - 8 && f.s < truss[1] + 8) continue;
      const g = tAt(f.x, f.z), top = f.y - (d.kind === 'jp' ? 2.4 : 2.2);
      if (top - g < 2.2) continue;
      if (overGP(f.x, f.z, 3)) continue;                         // spans over the Ganga Path
      const C = T.get(f.x, f.z, 'conc');
      if (d.kind === 'gs') {   // the old Setu: wall piers
        obox(C, f.x, f.z, f.tx, f.tz, 1.1, hw * 0.78, g - 0.5, top - 0.9, cPier);
        obox(C, f.x, f.z, f.tx, f.tz, 1.4, hw * 0.95, top - 0.9, top, cPier);
      } else {                 // round column + hammerhead cap
        prism(C, f.x, f.z, d.kind === 'jp' ? 1.35 : 0.95, g - 0.5, top - 1.0, cPier, 10);
        obox(C, f.x, f.z, f.tx, f.tz, 1.0, hw * 0.82, top - 1.0, top, cPier, 0.35);
      }
      if (water(f.x, f.z)) prism(C, f.x, f.z, 2.4, WATER_Y - 1.5, WATER_Y + 0.7, cFoot, 12);
    }
    // lamps on the barriers, alternating sides
    if (d.kind !== 'ramp' || d.len > 120) for (let s = 18, k = 0; s < d.len - 10; s += 38, k++) {
      const q = pointAt(d, s), sg = k % 2 ? 1 : -1;
      if (q.y - tAt(q.x, q.z) < 1.5 && d.kind !== 'jp') continue;
      if (barGap(d, s, sg)) continue;
      lamps.push({ x: q.x - q.tz * sg * (hw - 0.2), y: q.y + 1.0, z: q.z + q.tx * sg * (hw - 0.2), nx: q.tz * sg, nz: -q.tx * sg });
    }
    // gore nose: yellow crash cushion and chevrons where a Gai Ghat ramp closes beside the Setu deck
    if (d.kind === 'ramp') {
      const e = d.tag === 'gsOn' ? d.len - 2 : 2, q = pointAt(d, e), B = T.get(q.x, q.z, 'conc'), sg = d.merge.side;
      for (let k = 0; k < 4; k++) { const u = (hw - 1.0 - k * 1.7) * -sg; obox(B, q.x - q.tz * u, q.z + q.tx * u, q.tx, q.tz, 0.9, 0.8, q.y, q.y + 0.95, (k & 1) ? new THREE.Color(0x202020) : new THREE.Color(0xe8b818)); }
    }
    // barricade where the deck runs off the built map (and at a dead end in the air)
    for (const e of [0, 1]) if (d.open[e] || (d.kind === 'gs' && e === (d.tag === 'gsN' ? 1 : 0))) {
      const q = pointAt(d, e ? d.len - 1.2 : 1.2), B = T.get(q.x, q.z, 'conc');
      for (let u = -hw + 0.8; u < hw; u += 1.6) obox(B, q.x - q.tz * u, q.z + q.tx * u, q.tx, q.tz, 0.25, 0.7, q.y, q.y + 0.9, (Math.round(u / 1.6) & 1) ? new THREE.Color(0xf0f0f0) : new THREE.Color(0xc02020));
    }
    return F;
  }

  // ---------------------------------------------------------------- J.P. Setu: steel truss + railway
  const rail = { x: [], z: [], y: [], n: 0 };
  let trainGroup = null;
  if (jp) {
    const cr = (() => { for (let i = 0; i < jp.p.length; i++) if (overGP(jp.p[i][0], jp.p[i][1], 0)) return jp.s[i]; return 600; })();
    jp.crossS = cr;
    const SPAN = 123, X0 = cr + 26, NSP = Math.floor((jp.len - X0) / SPAN), X1 = X0 + NSP * SPAN;
    jp.truss = [X0, X1];
    sweep(jp);
    const YT = JP_H - 0.9, YB = YT - 9.6, RAIL_Y = YB + 0.55, HT = 4.9;
    jp.railY = RAIL_Y;
    for (let k = 0; k < NSP; k++) {
      const qa = pointAt(jp, X0 + k * SPAN + 0.6), qb = pointAt(jp, X0 + (k + 1) * SPAN - 0.6);
      const S = T.get((qa.x + qb.x) / 2, (qa.z + qb.z) / 2, 'steel');
      const dx = qb.x - qa.x, dz = qb.z - qa.z, Ls = Math.hypot(dx, dz), tx = dx / Ls, tz = dz / Ls, lx = -tz, lz = tx, P = 12, pl = Ls / P;
      const pt = (t, u, y) => [qa.x + tx * t + lx * u, y, qa.z + tz * t + lz * u];
      for (const u of [-HT, HT]) {
        beam(S, pt(0, u, YB), pt(Ls, u, YB), 0.85, cSteel, 0.7);
        beam(S, pt(pl, u, YT), pt(Ls - pl, u, YT), 0.85, cSteel, 0.75);
        beam(S, pt(0, u, YB), pt(pl, u, YT), 0.8, cSteel);
        beam(S, pt(Ls, u, YB), pt(Ls - pl, u, YT), 0.8, cSteel);
        for (let i = 1; i < P - 1; i++) {
          const ta = i * pl, tb = ta + pl;
          if (i % 2) beam(S, pt(ta, u, YT), pt(tb, u, YB), 0.45, cSteel); else beam(S, pt(ta, u, YB), pt(tb, u, YT), 0.45, cSteel);
          beam(S, pt(ta, u, YB), pt(ta, u, YT), 0.3, cSteel);
        }
        beam(S, pt(Ls - pl, u, YB), pt(Ls - pl, u, YT), 0.3, cSteel);
      }
      for (let i = 0; i <= P; i++) {
        const t = i * pl;
        beam(S, pt(t, -HT, YT), pt(t, HT, YT), 0.55, cSteel);                 // deck cross girders
        beam(S, pt(t, -HT, YB), pt(t, HT, YB), 0.6, cSteel);                  // floor beams
        if (i < P && i % 2 === 0) { beam(S, pt(t, -HT + 0.3, RAIL_Y + 6.2), pt(t, 0.2, RAIL_Y + 6.2), 0.12, cSteelGS); beam(S, pt(t, 0, RAIL_Y + 5.2), pt(t, 0, RAIL_Y + 6.2), 0.08, cSteelGS); }
      }
      // rail deck plate, rails, inspection walkway, contact + catenary wires
      S.quad(pt(0, -3.3, YB + 0.42), pt(0, 3.3, YB + 0.42), pt(Ls, 3.3, YB + 0.42), pt(Ls, -3.3, YB + 0.42), UP, null, cPlate);
      S.quad(pt(0, -3.3, YB + 0.05), pt(Ls, -3.3, YB + 0.05), pt(Ls, 3.3, YB + 0.05), pt(0, 3.3, YB + 0.05), DOWN, null, cPlate);
      for (const r of [-0.76, 0.76]) beam(S, pt(0, r, RAIL_Y), pt(Ls, r, RAIL_Y), 0.1, cRail, 0.16);
      beam(S, pt(0, 0, RAIL_Y + 5.2), pt(Ls, 0, RAIL_Y + 5.2), 0.04, cWire);
      beam(S, pt(0, 0, RAIL_Y + 6.1), pt(Ls, 0, RAIL_Y + 6.1), 0.04, cWire);
    }
    // twin-column piers on well foundations at every truss support
    for (let k = 0; k <= NSP; k++) {
      const q = pointAt(jp, X0 + k * SPAN), g = tAt(q.x, q.z), top = YB - 1.9, C = T.get(q.x, q.z, 'conc');
      if (overGP(q.x, q.z, 3)) continue;
      for (const u of [-4.3, 4.3]) prism(C, q.x - q.tz * u, q.z + q.tx * u, 1.6, g - 0.5, top, cPier, 12);
      obox(C, q.x, q.z, q.tx, q.tz, 1.8, 6.2, top, top + 1.6, cPier);
      if (water(q.x, q.z)) obox(C, q.x, q.z, q.tx, q.tz, 3.6, 7.6, WATER_Y - 1.5, WATER_Y + 1.0, cFoot);
    }
    // rail: the Digha rail viaduct (OSM) -> straight onto the truss at the crossing -> along the truss
    const rb = osm.bridges.filter((b) => b.k === 'rail').map((b) => poly(b.p));
    const q0 = pointAt(jp, cr);
    // the rail approach bridge whose end is nearest the crossing, oriented to end there
    let app = null, ad = 1500;
    for (const p of rb) for (const rev of [false, true]) {
      const pp = rev ? p.slice().reverse() : p, e = pp.at(-1), dd = Math.hypot(e[0] - q0.x, e[1] - q0.z);
      const along = (q0.x - e[0]) * q0.tx + (q0.z - e[1]) * q0.tz;
      if (dd < ad && along > 50 && cumul(pp).at(-1) > 600) { ad = dd; app = pp; }
    }
    const rp = [];
    if (app) rp.push(...resample(app, 4));
    const t0 = pointAt(jp, cr - 60);
    rp.push([t0.x, t0.z]);
    for (let s = cr; s <= X1 + 0.1; s += 4) { const q = pointAt(jp, s); rp.push([q.x, q.z]); }
    const rr = resample(rp, 2), rs = cumul(rr), sJoin = rs.at(-1) - (X1 - cr) - 40, g0 = tAt(rr[0][0], rr[0][1]) + 1.2;
    for (let i = 0; i < rr.length; i++) { rail.x.push(rr[i][0]); rail.z.push(rr[i][1]); rail.y.push(rs[i] >= sJoin ? RAIL_Y : g0 + (RAIL_Y - g0) * smooth(rs[i] / sJoin)); }
    rail.n = rr.length;
    // rail approach viaduct (box deck, rails, side walls, piers)
    for (let i = 0; i + 3 < rail.n && rs[i] < sJoin + 20; i += 3) {
      const j = i + 3, ax = rail.x[i], az = rail.z[i], bx = rail.x[j], bz = rail.z[j], Ls = Math.hypot(bx - ax, bz - az) || 1, lx = -(bz - az) / Ls, lz = (bx - ax) / Ls;
      const ya = rail.y[i], yb = rail.y[j], C = T.get(ax, az, 'conc');
      const P = (x, z, u, y) => [x + lx * u, y, z + lz * u];
      C.quad(P(ax, az, -3.2, ya - 0.2), P(ax, az, 3.2, ya - 0.2), P(bx, bz, 3.2, yb - 0.2), P(bx, bz, -3.2, yb - 0.2), UP, null, cSlab);
      for (const sg of [-1, 1]) {
        C.quad(P(ax, az, sg * 3.2, ya + 0.9), P(bx, bz, sg * 3.2, yb + 0.9), P(bx, bz, sg * 3.2, yb - 1.3), P(ax, az, sg * 3.2, ya - 1.3), [lx * sg, 0, lz * sg], null, cGird);
        C.quad(P(ax, az, sg * 3.0, ya + 0.9), P(bx, bz, sg * 3.0, yb + 0.9), P(bx, bz, sg * 3.2, yb + 0.9), P(ax, az, sg * 3.2, ya + 0.9), UP, null, cBar);
      }
      C.quad(P(ax, az, -3.2, ya - 1.3), P(ax, az, 3.2, ya - 1.3), P(bx, bz, 3.2, yb - 1.3), P(bx, bz, -3.2, yb - 1.3), DOWN, null, cDark);
      const S = T.get(ax, az, 'steel');
      for (const r of [-0.76, 0.76]) beam(S, P(ax, az, r, ya), P(bx, bz, r, yb), 0.1, cRail, 0.16);
      const g = tAt(ax, az);
      if ((i / 3) % 5 === 0 && ya - 1.3 - g > 1.5 && !overGP(ax, az, 3)) obox(C, ax, az, (bx - ax) / Ls, (bz - az) / Ls, 0.8, 2.3, g - 0.4, ya - 1.3, cPier);
    }
    // the train (WAP-7 style loco + LHB coaches), back and forth over the bridge
    const tr = buildTrain(rail, onNight); ticks.push(tr.tick); trainGroup = tr.group;
  }

  // ---------------------------------------------------------------- Mahatma Gandhi Setu: through trusses over the river
  for (const d of gsList) {
    const rr = riverRange(d);
    if (rr) {
      // the steel spans cover the river; the Gai Ghat ramp joins on the concrete approach, clear of them
      const SSP = 121, m = ramps.find((r) => r.merge.deck === d)?.merge;
      let a0 = rr[0] - 40, a1 = rr[1] + 40;
      if (m && d.tag === 'gsN') a0 = Math.max(a0, m.s1 + 25);
      if (m && d.tag === 'gsS') a1 = Math.min(a1, m.s0 - 25);
      const NS = Math.max(1, Math.round((a1 - a0) / SSP));
      d.truss = d.tag === 'gsS' ? [Math.max(2, a1 - NS * SSP), a1] : [a0, Math.min(d.len - 2, a0 + NS * SSP)];
    }
    sweep(d);
    if (!d.truss) continue;
    const yb = GS_H - 1.0, yt = yb + 9.2, zo = d.hwV + 0.3, SSP = 121;
    const NS = Math.floor((d.truss[1] - d.truss[0]) / SSP);
    for (let k = 0; k < NS; k++) {
      const qa = pointAt(d, d.truss[0] + k * SSP + 0.6), qb = pointAt(d, d.truss[0] + (k + 1) * SSP - 0.6);
      const S = T.get((qa.x + qb.x) / 2, (qa.z + qb.z) / 2, 'steel');
      const dx = qb.x - qa.x, dz = qb.z - qa.z, Ls = Math.hypot(dx, dz), tx = dx / Ls, tz = dz / Ls, lx = -tz, lz = tx, P = 12, pl = Ls / P;
      const pt = (t, u, y) => [qa.x + tx * t + lx * u, y, qa.z + tz * t + lz * u];
      for (const u of [-zo, zo]) {
        beam(S, pt(0, u, yb), pt(Ls, u, yb), 0.9, cSteelGS, 0.75);
        beam(S, pt(pl, u, yt), pt(Ls - pl, u, yt), 0.9, cSteelGS, 0.8);
        beam(S, pt(0, u, yb), pt(pl, u, yt), 0.85, cSteelGS);
        beam(S, pt(Ls, u, yb), pt(Ls - pl, u, yt), 0.85, cSteelGS);
        for (let i = 1; i < P - 1; i++) {
          const ta = i * pl, tb = ta + pl;
          if (i % 2) beam(S, pt(ta, u, yt), pt(tb, u, yb), 0.5, cSteelGS); else beam(S, pt(ta, u, yb), pt(tb, u, yt), 0.5, cSteelGS);
          beam(S, pt(ta, u, yb), pt(ta, u, yt), 0.32, cSteelGS);
        }
        beam(S, pt(Ls - pl, u, yb), pt(Ls - pl, u, yt), 0.32, cSteelGS);
      }
      for (let i = 1; i < P; i++) {
        const t = i * pl;
        beam(S, pt(t, -zo, yb - 0.3), pt(t, zo, yb - 0.3), 0.7, cSteelGS, 0.4);
        beam(S, pt(t, -zo, yt), pt(t, zo, yt), 0.45, cSteelGS);
        if (i < P - 1) beam(S, pt(t, -zo, yt), pt(t + pl, zo, yt), 0.22, cSteelGS);
      }
      for (const t of [pl, Ls - pl]) { beam(S, pt(t, -zo, yt - 0.9), pt(t, zo, yt - 0.9), 0.35, cSteelGS, 1.5); for (const sg of [-1, 1]) beam(S, pt(t, sg * zo, yt - 1.6), pt(t, sg * (zo - 1.8), yt - 0.2), 0.3, cSteelGS); }
    }
    // the old hollow concrete river piers with cutwaters
    for (let k = 0; k <= NS; k++) {
      const q = pointAt(d, d.truss[0] + k * SSP), g = tAt(q.x, q.z), top = GS_H - 2.6, C = T.get(q.x, q.z, 'conc');
      if (overGP(q.x, q.z, 3)) continue;
      obox(C, q.x, q.z, q.tx, q.tz, 2.1, zo + 0.6, g - 0.5, top, cPier);
      for (const sg of [-1, 1]) prism(C, q.x - q.tz * sg * (zo + 0.6), q.z + q.tx * sg * (zo + 0.6), 2.1, g - 0.5, top, cPier, 10);
      obox(C, q.x, q.z, q.tx, q.tz, 2.7, zo + 2.2, top, top + 1.4, cDark);
      if (water(q.x, q.z)) obox(C, q.x, q.z, q.tx, q.tz, 3.1, zo + 3.0, WATER_Y - 1.5, WATER_Y + 0.8, cFoot);
    }
  }
  // ---------------------------------------------------------------- everything else
  for (const d of decks) if (d !== jp && !gsList.includes(d)) sweep(d);

  // ---------------------------------------------------------------- rail bridges that are not part of J.P. Setu (visual)
  {
    const jpNear = (x, z) => jp && deckNearest(jp, x, z).d < 30;
    for (const b of osm.bridges) {
      if (b.k !== 'rail') continue;
      const p = resample(poly(b.p), 6);
      if (p.some(([x, z]) => jpNear(x, z) || (rail.n && Math.hypot(x - rail.x[0], z - rail.z[0]) < 20))) continue;
      const crosses = p.some(([x, z]) => overGP(x, z, 0));
      for (let i = 0; i + 1 < p.length; i++) {
        const [ax, az] = p[i], [bx, bz] = p[i + 1], Lg = Math.hypot(bx - ax, bz - az); if (Lg < 1 || !inMap(ax, az)) continue;
        const ga = tAt(ax, az), y = crosses ? CROSS : Math.max(ga + (b.layer >= 3 ? 11 : 6), GROUND + 5);
        const lx = -(bz - az) / Lg * 3.4, lz = (bx - ax) / Lg * 3.4, C = T.get(ax, az, 'conc');
        C.quad([ax + lx, y, az + lz], [ax - lx, y, az - lz], [bx - lx, y, bz - lz], [bx + lx, y, bz + lz], UP, null, cSlab);
        for (const s of [1, -1]) C.quad([ax + lx * s, y + 1.0, az + lz * s], [bx + lx * s, y + 1.0, bz + lz * s], [bx + lx * s, y - 1.8, bz + lz * s], [ax + lx * s, y - 1.8, az + lz * s], [lx * s, 0, lz * s], null, cGird);
        C.quad([ax + lx, y - 1.8, az + lz], [ax - lx, y - 1.8, az - lz], [bx - lx, y - 1.8, bz - lz], [bx + lx, y - 1.8, bz + lz], DOWN, null, cDark);
        if (i % 5 === 0 && !overGP(ax, az, 3)) obox(C, ax, az, (bx - ax) / Lg, (bz - az) / Lg, 0.8, 2.2, ga - 0.4, y - 1.8, cPier);
      }
    }
  }

  // ---------------------------------------------------------------- signs with the real names
  {
    const lq = {};
    const gpPoint = (c, s, u) => { const i = clamp(Math.round(s / (c.len / (c.n - 1))), 0, c.n - 1); return { x: c.x[i] + c.nx[i] * u, z: c.z[i] + c.nz[i] * u, tx: c.tx[i], tz: c.tz[i], i }; };
    const post = (lines, q, sg = 1, bg = '#0d5a2a', w = 4.2, h = 1.6, y = 1.0) =>   // on top of the parapet
      signs.push({ lines, x: q.x, y, z: q.z, yaw: Math.atan2(-q.tx, -q.tz), w, h, bg, post: true });
    const sAt = (c, x, z) => { const r = index.query(x, z, 80, cws.indexOf(c), lq); return r ? c.s[r.i] : null; };
    const wb = cws[1];
    if (jp) {
      const s = sAt(wb, jp.p[0][0], jp.p[0][1]);
      if (s !== null) post(['जेपी सेतु · सोनपुर ←', 'J.P. SETU · SONPUR ←'], gpPoint(wb, s - 320, PARAPET - 0.2));
      const q = pointAt(jp, 24); signs.push({ lines: ['जेपी सेतु', 'J.P. SETU · DIGHA – SONPUR'], x: q.x + q.tz * (jp.hwV - 0.8), y: q.y, z: q.z - q.tx * (jp.hwV - 0.8), yaw: Math.atan2(-q.tx, -q.tz), w: 3.6, h: 1.5, bg: '#0d5a2a', post: true });
    }
    const on = ramps.find((r) => r.tag === 'gsOn');
    if (on) {
      const s = sAt(eb, on.p[0][0], on.p[0][1]);
      if (s !== null) post(['गांधी सेतु · हाजीपुर ↖', 'GANDHI SETU · HAJIPUR ↖'], gpPoint(eb, s - 380, PARAPET - 0.2));
      const q = pointAt(on, 30); signs.push({ lines: ['गांधी सेतु · हाजीपुर', 'GANDHI SETU · HAJIPUR ↑'], x: q.x + q.tz * (on.hwV - 0.8), y: q.y, z: q.z - q.tx * (on.hwV - 0.8), yaw: Math.atan2(-q.tx, -q.tz), w: 3.6, h: 1.5, bg: '#0d5a2a', post: true });
    }
    for (const d of gsList) if (d.truss) { const q = pointAt(d, d.truss[0] + 10.6); signs.push({ lines: ['महात्मा गांधी सेतु', 'MAHATMA GANDHI SETU'], x: q.x, y: q.y + 4.6, z: q.z, yaw: Math.atan2(-q.tx, -q.tz), w: 4.2, h: 1.6, bg: '#0d5a2a' }); }
    const atal = (osm.road.links || []).find((l) => l.id === 748845458);
    if (atal) { const s = sAt(wb, atal.p[0], atal.p[1]); if (s !== null) post(['अटल पथ · एम्स ←', 'ATAL PATH · AIIMS ←'], gpPoint(wb, s - 300, PARAPET - 0.2), 1, '#0b4f9c'); }
    // distance boards along both carriageways
    const named = [['Digha', 'दीघा'], ['Gandhi Maidan', 'गांधी मैदान'], ['Patna Medical College and Hospital', 'पी.एम.सी.एच.', 'PMCH'], ['Gaighat', 'गायघाट']];
    const pts = named.map(([n, hi, short]) => {
      const p = [...osm.poi.ghats, ...osm.poi.places, ...osm.poi.pois].find((q) => q.n === n); if (!p) return null;
      const s = sAt(eb, p.x, p.z) ?? (index.query(p.x, p.z, 3000, 0, lq) ? eb.s[lq.i] : null);
      return s === null ? null : { s, hi, en: (short || n).toUpperCase() };
    }).filter(Boolean);
    for (let s = 1800; s < eb.len - 800; s += 3600) {
      const ahead = pts.filter((p) => p.s > s + 600).slice(0, 2);
      if (ahead.length) post([ahead.map((p) => p.hi + ' ' + Math.round((p.s - s) / 1000)).join(' · '), ahead.map((p) => p.en + ' ' + Math.round((p.s - s) / 1000) + ' km').join(' · ')], gpPoint(eb, s, PARAPET - 0.2), 1, '#0d5a2a', 3.6, 1.6);
      const back = pts.filter((p) => p.s < s - 600).slice(-2).reverse();
      const sw = wb.len - s;   // westbound carriageway runs the other way
      if (back.length) post([back.map((p) => p.hi + ' ' + Math.round((s - p.s) / 1000)).join(' · '), back.map((p) => p.en + ' ' + Math.round((s - p.s) / 1000) + ' km').join(' · ')], gpPoint(wb, sw, PARAPET - 0.2), 1, '#0d5a2a', 3.6, 1.6);
    }
  }

  // ---------------------------------------------------------------- meshes
  const meshes = T.meshes({ deck: deckMat, conc: concMat, steel: steelMat }, { shadow: { conc: true, steel: true } });
  // lamps: pole + single arm + head, instanced
  const lampPos = [];
  if (lamps.length) {
    const pole = new THREE.CylinderGeometry(0.08, 0.13, 9, 6); pole.translate(0, 4.5, 0);
    const arm = new THREE.BoxGeometry(0.07, 0.07, 2.0); arm.translate(0, 8.95, 0.95);
    const head = new THREE.BoxGeometry(0.3, 0.12, 0.62); head.translate(0, 8.88, 1.9);
    const metal = new THREE.MeshStandardMaterial({ color: 0x8b9096, roughness: 0.55, metalness: 0.6 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xffe3b0, emissiveIntensity: 0 });
    onNight((n) => { headMat.emissiveIntensity = 0.2 + n * 3; });
    const mp = new THREE.InstancedMesh(mergeGeo([pole, arm]), metal, lamps.length), mh = new THREE.InstancedMesh(head, headMat, lamps.length), o = new THREE.Object3D();
    lamps.forEach((l, i) => { o.position.set(l.x, l.y, l.z); o.rotation.set(0, Math.atan2(l.nx, l.nz), 0); o.updateMatrix(); mp.setMatrixAt(i, o.matrix); mh.setMatrixAt(i, o.matrix); lampPos.push([l.x + l.nx * 1.9, l.y + 8.8, l.z + l.nz * 1.9, 1]); });
    mp.castShadow = true;
    meshes.push(mp, mh);
  }
  // signs: one material per board (a handful), steel posts merged
  if (signs.length) {
    const postT = new Tiles(100000);
    for (const sg of signs) {
      const t = TX.signTexture(sg.lines, { w: 1024, h: 384, bg: sg.bg, fg: '#ffffff', border: '#ffffff', font: (j) => (j === 0 ? 'bold 92px "Kohinoor Devanagari", "Noto Sans Devanagari", Arial' : 'bold 70px Arial') });
      const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 });
      onNight((n) => { m.emissiveIntensity = n * 0.5; });
      const hgt = sg.post ? 2.6 : 0, g = new THREE.PlaneGeometry(sg.w, sg.h); g.rotateY(sg.yaw); g.translate(sg.x, sg.y + hgt + sg.h / 2 + 0.3, sg.z);
      meshes.push(new THREE.Mesh(g, m));
      const bx = -Math.sin(sg.yaw) * 0.05, bz = -Math.cos(sg.yaw) * 0.05, B = postT.get(0, 0, 'post');
      const tx = Math.cos(sg.yaw), tz = -Math.sin(sg.yaw);
      obox(B, sg.x + bx, sg.z + bz, tx, tz, sg.w / 2 + 0.05, 0.03, sg.y + hgt + 0.25, sg.y + hgt + sg.h + 0.35, new THREE.Color(0x6a6e72));
      if (sg.post) for (const e of [-1, 1]) prism(B, sg.x + bx * 2 + tx * e * sg.w * 0.35, sg.z + bz * 2 + tz * e * sg.w * 0.35, 0.06, sg.y, sg.y + hgt + sg.h + 0.3, new THREE.Color(0x8a8f94), 6);
    }
    meshes.push(...postT.meshes({ post: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 }) }, { shadow: { post: true } }));
  }

  if (trainGroup) meshes.push(trainGroup);
  for (const d of decks) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of d.p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } d.box = [x0, z0, x1, z1]; }
  const R = {
    decks, ramps, jp, gsList, meshes, lampPos, rail,
    update: (t, dt) => { for (const f of ticks) f(t, dt); },
    // traffic through-routes over the bridges and ramps (lanePaths = the Ganga Path lane loops, links = decoded junction links)
    routes(lanePaths, links) {
      const lane = lanePaths[1], out = [], KEEP = 1.85, RUN = 1400;
      const byId = (id) => links.find((l) => l.id === id);
      const lenOf = (w) => w.s[w.s.length - 1];
      const near = (w, pt) => deckNearest(w, pt[0], pt[1]).s;
      const add = (name, parts) => { const pts = parts.flat(); if (pts.length > 20) out.push(new OpenLane(pts, name)); };
      if (jp) {
        // Digha junction: the slip road from the westbound carriageway to the bridge, and the one-way road back to the Digha end
        const lA = byId(1095704502), lB = byId(1013473991);
        if (lA) { const g = lA.p[0], sJ = loopNearest(lane, g[0], g[1]); add('jpN', [loopPoints(lane, lane.wrap(sJ - RUN), sJ), polyPoints(lA, 0, lenOf(lA)), polyPoints(jp, 0, jp.len, KEEP)]); }
        if (lB) { const g = lB.p.at(-1), sE = loopNearest(lane, g[0], g[1]); add('jpS', [polyPoints(jp, jp.len, 0, KEEP), polyPoints(lB, 0, lenOf(lB)), loopPoints(lane, sE, lane.wrap(sE + RUN))]); }
      }
      const on = ramps.find((r) => r.tag === 'gsOn'), off = ramps.find((r) => r.tag === 'gsOff');
      if (on && gsN) { const s0 = loopNearest(lane, on.p[0][0], on.p[0][1]), sM = near(gsN, on.p.at(-1)); add('gsN', [loopPoints(lane, lane.wrap(s0 - RUN), s0), polyPoints(on, 0, on.len - 50), polyPoints(gsN, sM + 15, gsN.len, KEEP)]); }
      if (off && gsS) { const s1 = loopNearest(lane, off.p.at(-1)[0], off.p.at(-1)[1]), sP = near(gsS, off.p[0]); add('gsS', [polyPoints(gsS, 0, Math.max(0, sP - 15), KEEP), polyPoints(off, 50, off.len), loopPoints(lane, s1, lane.wrap(s1 + RUN))]); }
      const lC = byId(748845458), aS = decks.find((d) => d.tag === 'atalS'), aN = decks.find((d) => d.tag === 'atalN');
      if (lC && aS) { const g = lC.p[0], sJ = loopNearest(lane, g[0], g[1]), sA = near(aS, lC.p.at(-1)); add('atalS', [loopPoints(lane, lane.wrap(sJ - RUN), sJ), polyPoints(lC, 0, lenOf(lC), 1.8), polyPoints(aS, sA + 20, aS.len, KEEP)]); }
      if (lC && aN) { const g = lC.p[0], sJ = loopNearest(lane, g[0], g[1]), sA = near(aN, lC.p.at(-1)); add('atalN', [polyPoints(aN, 0, Math.max(0, sA - 20), KEEP), polyPoints(lC, lenOf(lC), 0, 1.8), loopPoints(lane, sJ, lane.wrap(sJ + RUN))]); }
      return out;
    },
    // height a junction link end should take when it meets a deck (or the Ganga Path at grade beyond the usual reach)
    endAt(x, z) {
      let best = null, bd = 32;
      for (const d of decks) {
        const b = d.box; if (x < b[0] - 40 || x > b[2] + 40 || z < b[1] - 40 || z > b[3] + 40) continue;
        const r = deckNearest(d, x, z); if (r.d < bd) { bd = r.d; best = pointAt(d, r.s).y; }
      }
      if (best !== null) return best;
      const r = index.query(x, z, 32, -1, gpq);
      if (r && r.d > 14 && gpLevel(x, z)) return 0;
      return null;
    },
  };
  return R;
}

// openings in the Ganga Path's parapets where a ramp, a link or a deck joins at grade: [{ ci, i0, i1, side }]
export function parapetGaps(cws, index, ways) {
  const gaps = [], q = {};
  for (const w of ways) {
    const hw = w.hwV ?? w.hw ?? 4;
    for (let i = 0; i + 1 < w.p.length; i++) {
      const [ax, az] = w.p[i], [bx, bz] = w.p[i + 1], Ls = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(Ls / 2));
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = w.y[i] + (w.y[i + 1] - w.y[i]) * t;
        if (Math.abs(y) > 1.2) continue;
        const r = index.query(x, z, 24, -1, q); if (!r) continue;
        const outer = Math.abs(r.u - PARAPET) < hw + 0.6, inner = r.c.gap[r.i] > 14 && Math.abs(r.u - (CW_IN - 0.3)) < hw + 0.6;
        if (!outer && !inner) continue;
        const m = Math.ceil((hw + 2) / 4);
        gaps.push({ c: r.c, i0: r.i - m, i1: r.i + m, side: outer ? 1 : -1 });
      }
    }
  }
  return gaps;
}

function mergeGeo(list) {
  const pos = [], nor = [], idx = []; let base = 0;
  for (const s of list) {
    const ni = s.index ? s.index.array : [...Array(s.attributes.position.count).keys()];
    pos.push(...s.attributes.position.array); nor.push(...s.attributes.normal.array);
    for (const k of ni) idx.push(k + base);
    base += s.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

// ---------------------------------------------------------------- the train
function buildTrain(rail, onNight) {
  const group = new THREE.Group();
  const mkTex = (draw, w = 1024, h = 128) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const coachSide = (lit) => (g, w, h) => {
    g.fillStyle = lit ? '#000' : '#8a1f1f'; g.fillRect(0, 0, w, h);
    if (!lit) { g.fillStyle = '#b9b9b2'; g.fillRect(0, 34, w, 4); g.fillRect(0, 74, w, 4); g.fillStyle = '#5e1414'; g.fillRect(0, h - 10, w, 10); }
    for (let x = 70; x < w - 70; x += 52) { g.fillStyle = lit ? '#ffd796' : '#1a2026'; g.fillRect(x, 42, 36, 27); }
    if (!lit) { g.fillStyle = '#4a1010'; for (const x of [14, w - 50]) g.fillRect(x, 26, 36, 92); }
  };
  const locoSide = (g, w, h) => {
    g.fillStyle = '#ece4cf'; g.fillRect(0, 0, w, h); g.fillStyle = '#b3261e'; g.fillRect(0, 70, w, 58);
    g.fillStyle = '#1f3f8a'; g.fillRect(0, 62, w, 8); g.fillStyle = '#1a2026'; g.fillRect(24, 22, 70, 34); g.fillRect(w - 94, 22, 70, 34);
    g.fillStyle = '#7a7a76'; for (let x = 180; x < w - 180; x += 40) g.fillRect(x, 18, 24, 36);
  };
  const flatUV = (geo, u, v) => { const uv = geo.attributes.uv; for (let i = 8; i < 24; i++) uv.setXY(i, u, v); return geo; };
  const body = (L) => { const g = new THREE.BoxGeometry(3.1, 3.3, L); g.translate(0, 2.75, 0); return flatUV(g, 0.5, 0.97); };
  const cMat = new THREE.MeshStandardMaterial({ map: mkTex(coachSide(false)), emissiveMap: mkTex(coachSide(true)), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.5, metalness: 0.2 });
  const lMat = new THREE.MeshStandardMaterial({ map: mkTex(locoSide), roughness: 0.5, metalness: 0.2 });
  onNight((n) => { cMat.emissiveIntensity = n * 1.2; });
  const NC = 18, CL = 22.3, GAP = 1.0, LL = 20.5;
  const roof = (L, col) => { const g = new THREE.CylinderGeometry(1.75, 1.75, L, 12, 1, false, Math.PI - 0.9, 1.8); g.rotateX(Math.PI / 2); g.scale(1.13, 0.55, 1); g.translate(0, 3.8, 0); return g; };
  const fMat = new THREE.MeshStandardMaterial({ color: 0x7c8186, roughness: 0.6, metalness: 0.3 });
  const under = new THREE.MeshStandardMaterial({ color: 0x252729, roughness: 0.8 });
  const bogie = (L) => { const g = new THREE.BoxGeometry(2.4, 0.9, L - 2); g.translate(0, 0.85, 0); return g; };
  const coachB = new THREE.InstancedMesh(body(CL), cMat, NC), coachR = new THREE.InstancedMesh(roof(CL), fMat, NC), coachU = new THREE.InstancedMesh(bogie(CL), under, NC);
  const locoB = new THREE.InstancedMesh(body(LL), lMat, 1), locoR = new THREE.InstancedMesh(roof(LL), fMat, 1), locoU = new THREE.InstancedMesh(bogie(LL), under, 1);
  const all = [coachB, coachR, coachU, locoB, locoR, locoU];
  for (const m of all) { m.frustumCulled = false; m.castShadow = true; group.add(m); }
  const st = { s: rail.n * 0.4, dir: 1, wait: 0 }, SP = 22 / 2, TRAIN = (LL + NC * (CL + GAP)) / 2, o = new THREE.Object3D();   // rail samples are 2 m apart
  const at2 = (s, dir) => {
    const u = clamp(dir > 0 ? s : rail.n - 1 - s, 0, rail.n - 2), i = Math.floor(u), t = u - i;
    const x = rail.x[i] + (rail.x[i + 1] - rail.x[i]) * t, z = rail.z[i] + (rail.z[i + 1] - rail.z[i]) * t, y = rail.y[i] + (rail.y[i + 1] - rail.y[i]) * t;
    const j = Math.min(rail.n - 1, i + 3), h = Math.max(0, i - 3);
    let yaw = Math.atan2(rail.x[j] - rail.x[h], rail.z[j] - rail.z[h]); if (dir < 0) yaw += Math.PI;
    const pitch = Math.atan2(rail.y[j] - rail.y[h], 12) * (dir > 0 ? -1 : 1);
    return { x, y, z, yaw, pitch };
  };
  const put = (im, i, p) => { o.position.set(p.x, p.y + 0.08, p.z); o.rotation.set(p.pitch, p.yaw, 0, 'YXZ'); o.updateMatrix(); im.setMatrixAt(i, o.matrix); };
  const tick = (t, dt) => {
    if (st.wait > 0) { st.wait -= dt; return; }
    st.s += SP * dt;
    if (st.s > rail.n + TRAIN) { st.s = 0; st.dir = -st.dir; st.wait = 20 + Math.random() * 25; }
    const head = at2(st.s - LL / 4, st.dir); put(locoB, 0, head); put(locoR, 0, head); put(locoU, 0, head);
    for (let i = 0; i < NC; i++) { const p = at2(st.s - (LL + GAP) / 2 - (i + 0.5) * (CL + GAP) / 2, st.dir); put(coachB, i, p); put(coachR, i, p); put(coachU, i, p); }
    for (const m of all) m.instanceMatrix.needsUpdate = true;
  };
  return { group, tick };
}
