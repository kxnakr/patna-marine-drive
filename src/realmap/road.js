// The real JP Ganga Path: both carriageways along their OSM polylines, median, parapets,
// embankment (west, at grade on the bund) or viaduct (east, bridge=yes), and median lamps.
import * as THREE from 'three';
import { Tiles } from './batch.js';
import { EMB, CW_IN, CW_OUT, PARAPET } from './data.js';
import { promenadeAt, PY } from './promenade.js';
import { shrubLook } from './road-look.js';   // [rx-road]   // real-life: riverside promenade instead of the parapet

const MEDIAN_MAX = 14;      // wider gaps get a kerb strip on each side and open ground between
const UP = [0, 1, 0];

// Sample the same mapped road envelopes used for driving. A ramp can open the
// outside parapet or the median only where it meets that edge at the same level.
export function mainRoadOpenings(cws, links) {
  const connects = way => way.mainConnection || way.grade?.includes('main');
  return new Map(cws.map(c => {
    const outer = new Uint8Array(c.n), inner = new Uint8Array(c.n), median = new Uint8Array(c.n);
    for (let i = 0; i < c.n - 1; i++) {
      const x = (c.x[i] + c.x[i + 1]) * 0.5, z = (c.z[i] + c.z[i + 1]) * 0.5;
      const nx = (c.nx[i] + c.nx[i + 1]) * 0.5, nz = (c.nz[i] + c.nz[i + 1]) * 0.5;
      const y = (c.elevation(i) + c.elevation(i + 1)) * 0.5;
      const reaches = (offset, clearance) =>
        links.levelAt(x + nx * offset, z + nz * offset, y, clearance, null, 0.55, connects);
      outer[i] = reaches(CW_OUT + 0.15, 0.55);
      inner[i] = reaches(CW_IN - 0.15, 0.45);
      if (inner[i] && c.gap[i] <= MEDIAN_MAX && reaches(-c.gap[i], 0.45)) median[i] = 1;
    }
    return [c, { outer, inner, median }];
  }));
}

export function buildRoad(cws, mats, tileSize = 500, opts = {}) {
  const withParapets = opts.parapets !== false;   // real-roads: parapets can be built later with openings (buildParapets)
  const T = new Tiles(tileSize);
  const lamps = [];
  const cDeck = new THREE.Color(0x9e9a92);
  const cKerbY = new THREE.Color(0xb9b4aa), cGrass = new THREE.Color(0x9aa078);   // [rx-road] kerb paint is in the shader
  const P = (c, i, off, y) => [c.x[i] + c.nx[i] * off, y + c.elevation(i), c.z[i] + c.nz[i] * off];
  for (const c of cws) {
    const open = opts.openings.get(c);
    for (let i = 0; i + 1 < c.n; i++) {
      const j = i + 1, mx = (c.x[i] + c.x[j]) / 2, mz = (c.z[i] + c.z[j]) / 2;
      const v0 = c.s[i] / 24, v1 = c.s[j] / 24;
      const bridge = c.b[i] === 1;
      const out = [c.nx[i], 0, c.nz[i]], inn = [-c.nx[i], 0, -c.nz[i]];
      // asphalt
      T.get(mx, mz, 'road').quad(P(c, i, CW_IN, 0.02), P(c, i, CW_OUT, 0.02), P(c, j, CW_OUT, 0.02), P(c, j, CW_IN, 0.02), UP, [[0, v0], [1, v0], [1, v1], [0, v1]]);
      // outer parapet (New Jersey style block, 1.0 m); [real-river] opts.gap opens it at the at-grade ghats
      if (withParapets && !(opts.gap && opts.gap(c, i))) parapet(T, c, i, j, 1);
      // median side
      const g0 = Math.min(c.gap[i], MEDIAN_MAX), g1 = Math.min(c.gap[j], MEDIAN_MAX);
      if (c.gap[i] > -CW_IN + 0.25) {
        const med = T.get(mx, mz, 'median');
        if (c.gap[i] <= MEDIAN_MAX) {
          // raised median up to the halfway line (the other carriageway draws the other half)
          // [rx-road] earth 2 cm below a painted black-and-yellow kerb (face + 18 cm top), uv.x = 2 → stripes, uv.y = s
          const paved = open.median[i];
          const my = paved ? 0.012 : c.dir > 0 ? 0.22 : 0.217;   // [rx-road] the two halves meet at the middle: no z-fighting
          const surface = paved ? T.get(mx, mz, 'junction') : med;
          surface.quad(P(c, i, CW_IN - 0.18, my), P(c, i, -g0 - 0.2, my), P(c, j, -g1 - 0.2, my), P(c, j, CW_IN - 0.18, my), UP, null, paved ? null : cGrass);
          if (!paved) {
          const kuv = [[2, c.s[i]], [2, c.s[j]], [2, c.s[j]], [2, c.s[i]]], K = T.get(mx, mz, 'conc');
          K.quad(P(c, i, CW_IN, 0), P(c, j, CW_IN, 0), P(c, j, CW_IN, 0.24), P(c, i, CW_IN, 0.24), out, kuv, cKerbY);
          K.quad(P(c, i, CW_IN, 0.24), P(c, j, CW_IN, 0.24), P(c, j, CW_IN - 0.18, 0.24), P(c, i, CW_IN - 0.18, 0.24), UP, kuv, cKerbY);
          }
        } else {
          // separated carriageways: inner parapet, then open air (viaduct) or an embankment slope
          const a = CW_IN;
          if (withParapets) parapet(T, c, i, j, -1);
          if (!bridge) {
            const w = Math.min(EMB * 2, c.gap[i] - 0.5 + CW_IN);
            T.get(mx, mz, 'slope').quad(P(c, i, a - 0.5, -0.4), P(c, j, a - 0.5, -0.4), P(c, j, a - 0.5 - w, -EMB - 0.3 - c.elevation(j)), P(c, i, a - 0.5 - w, -EMB - 0.3 - c.elevation(i)), [inn[0], 1, inn[2]]);
          }
        }
      }
      if (bridge) {
        // deck soffit, then a trapezoidal box girder under each carriageway (real-roads)
        const lo = c.gap[i] > MEDIAN_MAX ? CW_IN - 0.5 : -g0, lo1 = c.gap[j] > MEDIAN_MAX ? CW_IN - 0.5 : -g1;
        const con = T.get(mx, mz, 'conc');
        con.quad(P(c, i, lo, -1.0), P(c, i, PARAPET + 0.15, -1.0), P(c, j, PARAPET + 0.15, -1.0), P(c, j, lo1, -1.0), [0, -1, 0], null, cDeck);
        const gc = (CW_IN + CW_OUT) / 2;
        for (const sg of [-1, 1]) con.quad(P(c, i, gc + sg * 4.6, -1.0), P(c, j, gc + sg * 4.6, -1.0), P(c, j, gc + sg * 2.7, GIRDER), P(c, i, gc + sg * 2.7, GIRDER), [c.nx[i] * sg, -0.7, c.nz[i] * sg], null, cDeck);
        con.quad(P(c, i, gc - 2.7, GIRDER), P(c, i, gc + 2.7, GIRDER), P(c, j, gc + 2.7, GIRDER), P(c, j, gc - 2.7, GIRDER), [0, -1, 0], null, cDeck);
      } else if (!(opts.noRiverSlope && c.dir === 1)) {   // [real-river] river side: stone pitching in riverside.js
        // embankment slope on the outside, 1:2 down to the ground
        T.get(mx, mz, 'slope').quad(P(c, i, PARAPET + 0.15, -0.4), P(c, j, PARAPET + 0.15, -0.4), P(c, j, PARAPET + 0.15 + EMB * 2, -EMB - 0.3 - c.elevation(j)), P(c, i, PARAPET + 0.15 + EMB * 2, -EMB - 0.3 - c.elevation(i)), [out[0], 1, out[2]]);
      }
    }
  }
  // median lamps: on the eastbound side every 36 m, at the median middle (or the inner edge when separated)
  const cw = cws[0];
  for (let i = 3; i < cw.n; i += 9) {
    const sep = cw.gap[i] > MEDIAN_MAX;
    const off = sep ? CW_IN - 0.3 : -cw.gap[i];
    const x = cw.x[i] + cw.nx[i] * off, z = cw.z[i] + cw.nz[i] * off;
    lamps.push({ x, z, yaw: Math.atan2(cw.tx[i], cw.tz[i]), nx: cw.nx[i], nz: cw.nz[i], double: !sep, deckY: cw.elevation(i), y: cw.elevation(i) + (sep ? 0.95 : 0.22), road: cw, sample: i });
    if (sep) { const o = cws[1], j = (o.n * i / cw.n) | 0; const k = Math.max(0, Math.min(o.n - 1, j)); lamps.push({ x: o.x[k] + o.nx[k] * (CW_IN - 0.3), z: o.z[k] + o.nz[k] * (CW_IN - 0.3), yaw: 0, nx: o.nx[k], nz: o.nz[k], double: false, deckY: o.elevation(k), y: o.elevation(k) + 0.95, road: o, sample: k }); }
  }
  return { tiles: T, lamps };
}

const GIRDER = -2.6;   // box girder soffit under the viaduct deck
export function buildRoadPiers(cws, network, terrainAt, tileSize = 500) {
  const tiles = new Tiles(tileSize);
  const concrete = new THREE.Color(0xb9b4aa), dark = new THREE.Color(0x8d8a84);
  for (const c of cws) for (let i = 4; i < c.n - 4; i += 8) {
    if (c.b[i] !== 1) continue;
    const nx = c.nx[i], nz = c.nz[i];
    const x = c.x[i] + nx * 1.6, z = c.z[i] + nz * 1.6;
    const base = terrainAt(x, z) - 0.4, top = GIRDER + c.elevation(i);
    const cap = [-2.9, 0, 2.9].map(u => ({ x: x + nx * u, z: z + nz * u, r: 1.38, bottom: top - 1.3, top: top + 0.2 }));
    if (base >= top - 1.3 || !network.support(x, z, 0.95, base, top - 1.3, null, cap)) continue;
    pier(tiles.get(x, z, 'conc'), x, z, Math.atan2(nx, nz), base, top, concrete, dark);
  }
  return tiles;
}

export function pier(b, x, z, yaw, bot, top, c1, c2, size = {}) {
  // a rounded column (12 sides) under each carriageway with a hammerhead cap that tapers under the girder
  // local frame: a along the normal (across the road), w along the road
  const nx = Math.sin(yaw), nz = Math.cos(yaw), tx = nz, tz = -nx;
  const pt = (a, w, y) => [x + nx * a + tx * w, y, z + nz * a + tz * w];
  const capH = size.height ?? 1.3, r = size.r ?? 0.95, SIDES = 12;
  for (let k = 0; k < SIDES; k++) {
    const a0 = k / SIDES * Math.PI * 2, a1 = (k + 1) / SIDES * Math.PI * 2, am = (a0 + a1) / 2;
    const n = [nx * Math.cos(am) + tx * Math.sin(am), 0, nz * Math.cos(am) + tz * Math.sin(am)];
    b.quad(pt(Math.cos(a0) * r, Math.sin(a0) * r, bot), pt(Math.cos(a1) * r, Math.sin(a1) * r, bot), pt(Math.cos(a1) * r, Math.sin(a1) * r, top - capH), pt(Math.cos(a0) * r, Math.sin(a0) * r, top - capH), n, null, c2);
  }
  // hammerhead: wide at the top (bearings for the girder), narrowing to the column
  const cw = size.cap ?? 3.8, cb = size.neck ?? 1.25, cd = size.depth ?? 0.95;
  for (const s of [-1, 1]) {
    b.quad(pt(-cb, s * cd, top - capH), pt(cb, s * cd, top - capH), pt(cw, s * cd, top), pt(-cw, s * cd, top), [tx * s, 0, tz * s], null, c1);
    b.quad(pt(s * cb, -cd, top - capH), pt(s * cb, cd, top - capH), pt(s * cw, cd, top), pt(s * cw, -cd, top), [nx * s, -0.6, nz * s], null, c1);
  }
  b.quad(pt(-cb, -cd, top - capH), pt(cb, -cd, top - capH), pt(cb, cd, top - capH), pt(-cb, cd, top - capH), [0, -1, 0], null, c1);
  // bearing pads
  const pad = size.pads ?? 2.1;
  for (const a of [-pad, pad]) for (const s of [-1, 1]) b.quad(pt(a - 0.35, s * 0.35, top + 0.02), pt(a + 0.35, s * 0.35, top + 0.02), pt(a + 0.35, s * 0.35, top + 0.2), pt(a - 0.35, s * 0.35, top + 0.2), [tx * s, 0, tz * s], null, c2);
}

// Parapets share the same per-edge opening data as the raised median and lamps.
export function buildParapets(cws, openings, ghatGap, tileSize = 500) {
  const tiles = new Tiles(tileSize), concrete = new THREE.Color(0x8d8a84);
  for (const c of cws) {
    const open = openings.get(c);
    for (let i = 0; i + 1 < c.n; i++) {
      const ghat = ghatGap(c, i);
      if (!open.outer[i] && (!ghat || promenadeAt(c, i))) parapet(tiles, c, i, i + 1, 1);
      else if (c.b[i]) {
        const edge = (j, y) => [c.x[j] + c.nx[j] * (PARAPET + 0.15),
          c.elevation(j) + y, c.z[j] + c.nz[j] * (PARAPET + 0.15)];
        tiles.get(c.x[i], c.z[i], 'conc').quad(edge(i, 0.01), edge(i + 1, 0.01),
          edge(i + 1, -1), edge(i, -1), [c.nx[i], 0, c.nz[i]], null, concrete);
      }
      if (c.gap[i] > MEDIAN_MAX && !open.inner[i]) parapet(tiles, c, i, i + 1, -1);
    }
  }
  return tiles;
}
function parapet(T, c, i, j, side) {
  const P = (k, off, y) => [c.x[k] + c.nx[k] * off, y + c.elevation(k), c.z[k] + c.nz[k] * off];
  const mx = (c.x[i] + c.x[j]) / 2, mz = (c.z[i] + c.z[j]) / 2, con = T.get(mx, mz, 'conc'), bridge = c.b[i] === 1, h = 1.0;
  const out = [c.nx[i] * side, 0, c.nz[i] * side], inn = [-out[0], 0, -out[2]];
  const cConc = new THREE.Color(0xb9b4aa), cDark = new THREE.Color(0x8d8a84), bot = bridge ? -1.0 : -0.4;
  const a = side > 0 ? CW_OUT : CW_IN, b = side > 0 ? PARAPET + 0.15 : CW_IN - 0.5, s = side;
  if (side > 0 && promenadeAt(c, i)) {   // real-life: low kerb up to the promenade paving (src/realmap/promenade.js)
    // [rx-road] black-and-white painted kerb face (uv.x = 3, uv.y = s)
    con.quad(P(i, a, 0), P(j, a, 0), P(j, a, PY), P(i, a, PY), inn, [[3, c.s[i]], [3, c.s[j]], [3, c.s[j]], [3, c.s[i]]], cConc);
    con.quad(P(i, a, PY), P(j, a, PY), P(j, b, PY), P(i, b, PY), UP, null, cDark);
    return;
  }
  // [rx-road] New Jersey profile on the traffic side: 7.5 cm upstand, 55° lower slope to 33 cm, steep face to the top.
  // uv = (1, height above the road) so the shader can darken the grimy base.
  const prof = [[0, 0], [0, 0.075], [0.17, 0.33], [0.23, h]];
  for (let k = 0; k + 1 < prof.length; k++) {
    const [u0, v0] = prof[k], [u1, v1] = prof[k + 1];
    con.quad(P(i, a + u0 * s, v0), P(j, a + u0 * s, v0), P(j, a + u1 * s, v1), P(i, a + u1 * s, v1), [inn[0], (u1 - u0) * 1.5, inn[2]], [[1, v0], [1, v0], [1, v1], [1, v1]], cConc);
  }
  con.quad(P(i, a + 0.23 * s, h), P(j, a + 0.23 * s, h), P(j, b, h), P(i, b, h), UP, null, cConc);
  con.quad(P(i, b, h), P(j, b, h), P(j, b, bot), P(i, b, bot), out, null, cDark);
}

// Instanced median lamp posts. Returns { meshes, lampPos }.
export function buildLamps(lamps, headMat) {
  const pole = new THREE.CylinderGeometry(0.09, 0.14, 10, 6); pole.translate(0, 5, 0);
  const arm = new THREE.BoxGeometry(0.08, 0.08, 2.4); arm.translate(0, 10, 1.1);
  const arm2 = arm.clone(); arm2.rotateY(Math.PI);
  const head = new THREE.BoxGeometry(0.34, 0.12, 0.7); head.translate(0, 9.94, 2.2);
  const head2 = head.clone(); head2.rotateY(Math.PI);
  const metal = new THREE.MeshStandardMaterial({ color: 0x8b9096, roughness: 0.55, metalness: 0.6 });
  const n = lamps.length;
  const mPole = new THREE.InstancedMesh(mergeAll([pole, arm, arm2]), metal, n);
  const mHead = new THREE.InstancedMesh(mergeAll([head, head2]), headMat, n);
  const o = new THREE.Object3D(), lampPos = [];
  lamps.forEach((l, i) => {
    // arms point across the road (along the outward normal)
    o.position.set(l.x, l.y, l.z); o.rotation.set(0, Math.atan2(l.nx, l.nz), 0); o.updateMatrix();
    mPole.setMatrixAt(i, o.matrix); mHead.setMatrixAt(i, o.matrix);
    lampPos.push([l.x + l.nx * 2.2, l.y + 9.8, l.z + l.nz * 2.2, 1]);
  });
  mPole.castShadow = true;
  return { meshes: [mPole, mHead], lampPos };
}

function mergeAll(list) {
  const g = new THREE.BufferGeometry();
  const pos = [], nor = [], idx = []; let base = 0;
  for (const s of list) {
    const ni = s.index ? s.index.array : [...Array(s.attributes.position.count).keys()];
    pos.push(...s.attributes.position.array); nor.push(...s.attributes.normal.array);
    for (const k of ni) idx.push(k + base);
    base += s.attributes.position.count;
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

// Median planting (real-roads): clipped dusty shrubs and the odd bougainvillea on the raised median,
// clear of the median lamps. One instanced mesh.
export function buildMedianShrubs(cws, R = Math.random, quality = {}, openings) {
  const cw = cws[0], pts = [], median = openings.get(cw).median;
  const every = quality.low ? 3 : 2;
  for (let i = 1; i < cw.n - 1; i += every) {
    const g = cw.gap[i];
    if (g < 1.6 || g > MEDIAN_MAX || median[i - 1] || median[i]) continue;
    if (Math.abs(((i - 3) % 9 + 9) % 9) < 1) continue;   // a lamp stands here
    const along = (R() - 0.5) * 2.4, across = (R() - 0.5) * Math.max(0, Math.min(g, 3) - 1.2);
    const off = -g + across;
    pts.push([cw.x[i] + cw.nx[i] * off + cw.tx[i] * along, cw.z[i] + cw.nz[i] * off + cw.tz[i] * along, R(), cw.elevation(i)]);
  }
  // a clipped bush = three overlapping lumpy blobs (one geometry, instanced)
  const blob = (r, x, y, z, seed) => {
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position;
    const nm = g.attributes.normal;
    for (let k = 0; k < p.count; k++) {
      const vx = p.getX(k), vy = p.getY(k), vz = p.getZ(k), n = 1 + 0.16 * Math.sin(vx * 9.1 + seed) * Math.cos(vz * 8.3 + vy * 7.7) + 0.09 * Math.sin(vx * 23 + vz * 19 + seed * 3) * Math.cos(vy * 21 - vz * 7);
      p.setXYZ(k, vx * n + x, Math.max(-r * 0.35, vy) * n * 0.8 + y, vz * n + z);
      const L = Math.hypot(vx, vy * 1.2 + r * 0.3, vz) || 1; nm.setXYZ(k, vx / L, (vy * 1.2 + r * 0.3) / L, vz / L);   // soft, sky-facing normals
    }
    return g;
  };
  const parts = [blob(0.5, 0, 0.42, 0, 1), blob(0.42, 0.42, 0.34, 0.12, 2), blob(0.4, -0.36, 0.32, -0.16, 3)];
  const geo = mergeAll(parts);
  geo.translate(0, 0.22, 0);
  const mat = shrubLook();   // [rx-road] leaf-cluster shader
  // chunks of ~200 along the road so each is frustum-culled on its own
  const meshes = [], o = new THREE.Object3D(), col = new THREE.Color(), CH = 200;
  const greens = [0x4b5532, 0x535c36, 0x46512f, 0x5c613c, 0x4f5a36], bloom = [0x8a4a62, 0x94546a, 0x7e4a5e];
  for (let c0 = 0; c0 < pts.length; c0 += CH) {
    const part = pts.slice(c0, c0 + CH), im = new THREE.InstancedMesh(geo, mat, part.length);
    part.forEach(([x, z, r, y], j) => {
      const k = c0 + j, big = r > 0.93, s = big ? 1.3 + r * 0.2 : 0.8 + r * 0.4;
      o.position.set(x, y, z); o.rotation.set(0, r * 6.28, 0); o.scale.set(s * (0.9 + r * 0.3), s * (big ? 1.25 : 0.9), s); o.updateMatrix();
      im.setMatrixAt(j, o.matrix);
      col.setHex(big && r > 0.975 ? bloom[k % 3] : greens[k % greens.length]); col.multiplyScalar(0.92 + 0.16 * ((k * 7919) % 13) / 13);
      im.setColorAt(j, col);
    });
    im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
    meshes.push(im);
  }
  return { meshes, count: pts.length };
}

// [rx-road] road studs (cat's eyes) every 9 m, in the gaps of the dashes: amber on the yellow median edge line,
// red on the left (outer) edge line, white on the lane line. Returns [{ x, y, z, yaw, col, s, ci }].
export function roadStudPoints(cws, skip = () => false) {
  const pts = [];
  cws.forEach((c, ci) => {
    let i = 0;
    for (let s = 6; s < c.len - 4; s += 9) {
      while (i < c.n - 2 && c.s[i + 1] < s) i++;
      const t = (s - c.s[i]) / (c.s[i + 1] - c.s[i] || 1);
      const x = c.x[i] + (c.x[i + 1] - c.x[i]) * t, z = c.z[i] + (c.z[i + 1] - c.z[i]) * t;
      if (skip(c, i)) continue;
      const yaw = Math.atan2(c.tx[i], c.tz[i]);
      for (const [a, col] of [[0.27, 0xffb000], [3.9, 0xf4f4ee], [7.68, 0xe01810]]) {
        const u = CW_IN + a;
        pts.push({ x: x + c.nx[i] * u, y: 0.02 + c.elevation(i, s - c.s[i]), z: z + c.nz[i] * u, yaw, col, s, ci });
      }
    }
  });
  return pts;
}
