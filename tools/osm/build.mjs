// Project the cached OSM corridor (tools/osm/cache/*.json, from fetch.mjs) into game metres and
// write compact files to assets/osm/:
//   road.json       both carriageways of JP Ganga Path, resampled every 4 m, with bridge flags
//   buildings.json  footprints near the road (decimetres) + type + height
//   streets.json    city street centrelines (decimetres) + class
//   poi.json        named shops / amenities / landmarks, ghats, places
//   bridges.json    JP Setu, Gandhi Setu, Atal Path and other named bridges
//   land.png        8 m landcover raster (one class id per pixel, grey PNG) + land.json (its frame)
//
// Frame: equirectangular around 25.62N 85.14E. Game x = metres NORTH (river side), z = metres EAST,
// y = up. That is a proper rotation of east/north/up, so the map is not mirrored, and it matches the
// compressed game (road along z, Ganga at +x).
// Data (c) OpenStreetMap contributors, ODbL 1.0.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const CACHE = process.env.PATNA_OSM_CACHE || path.join(HERE, 'cache');
const landOnly = process.argv.includes('--land-only');
const OUT = path.resolve(HERE, '../../assets/osm');
fs.mkdirSync(OUT, { recursive: true });
const load = (n) => {
  const f = path.join(CACHE, n + '.json');
  if (!fs.existsSync(f)) {
    // partial strips from an unfinished fetch are still usable
    const parts = fs.readdirSync(CACHE).filter((p) => p.startsWith(n + '.part'));
    if (parts.length) {
      console.warn(`(${n}: using ${parts.length} partial strips)`);
      const seen = new Set(), out = [];
      for (const p of parts) for (const e of JSON.parse(fs.readFileSync(path.join(CACHE, p), 'utf8')).elements) if (!seen.has(e.type + e.id)) { seen.add(e.type + e.id); out.push(e); }
      return out;
    }
    console.warn(`(no cache for ${n}: run fetch.mjs; continuing without it)`); return [];
  }
  return JSON.parse(fs.readFileSync(f, 'utf8')).elements;
};

export const LAT0 = 25.62, LON0 = 85.14, RE = 6371008.8, D2R = Math.PI / 180;
const KX = RE * D2R, KZ = RE * D2R * Math.cos(LAT0 * D2R);
const proj = (lat, lon) => [(lat - LAT0) * KX, (lon - LON0) * KZ];
const r1 = (v) => Math.round(v * 10) / 10;
const dm = (v) => Math.round(v * 10);
const hash = (n) => { let h = (n * 2654435761) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };

// ---------------------------------------------------------------- road
const roads = load('roads');
function buildRoad() {
  const key = (p) => p.lat.toFixed(7) + ',' + p.lon.toFixed(7);
  const nodes = new Map(), adj = new Map();
  for (const w of roads) {
    const t = w.tags || {};
    if (!(t.highway === 'motorway' || (t.highway === 'tertiary' && /Ganga Path/.test(t.name || '')))) continue;
    if (/AIIMS|Kacchi|Bidupur/i.test(t.name || '')) continue;
    const g = w.geometry, closed = g.length > 3 && key(g[0]) === key(g[g.length - 1]);
    const oneway = t.oneway === 'yes' || closed || t.junction === 'roundabout';
    const br = t.bridge ? 1 : 0;
    for (let i = 0; i + 1 < g.length; i++) {
      const a = key(g[i]), b = key(g[i + 1]);
      nodes.set(a, g[i]); nodes.set(b, g[i + 1]);
      const [ax, az] = proj(g[i].lat, g[i].lon), [bx, bz] = proj(g[i + 1].lat, g[i + 1].lon);
      const len = Math.hypot(bx - ax, bz - az);
      const add = (u, v) => { if (!adj.has(u)) adj.set(u, []); adj.get(u).push({ v, len, br }); };
      add(a, b); if (!oneway) add(b, a);
    }
  }
  const nearest = (lat, lon) => { let best, bd = 1e18; for (const [k, p] of nodes) { const d = (p.lat - lat) ** 2 + (p.lon - lon) ** 2; if (d < bd) { bd = d; best = k; } } return best; };
  function dijkstra(s, t) {
    const dist = new Map([[s, 0]]), prev = new Map(), done = new Set();
    const open = [s];
    while (open.length) {
      let bi = 0; for (let i = 1; i < open.length; i++) if (dist.get(open[i]) < dist.get(open[bi])) bi = i;
      const u = open.splice(bi, 1)[0];
      if (done.has(u)) continue; done.add(u);
      if (u === t) break;
      for (const e of adj.get(u) || []) {
        const nd = dist.get(u) + e.len;
        if (nd < (dist.get(e.v) ?? Infinity)) { dist.set(e.v, nd); prev.set(e.v, [u, e.br]); open.push(e.v); }
      }
    }
    if (!prev.has(t)) throw new Error('road: no route');
    const out = []; let u = t, br = 0;
    while (u) { const p = nodes.get(u); out.push([...proj(p.lat, p.lon), br]); const pr = prev.get(u); if (!pr) break; br = pr[1]; u = pr[0]; }
    out.reverse();
    // the bridge flag of each vertex = the edge that leaves it
    for (let i = 0; i + 1 < out.length; i++) out[i][2] = out[i + 1][2];
    return out;
  }
  const eb = dijkstra(nearest(25.65135, 85.08505), nearest(25.56834, 85.26404));
  const wb = dijkstra(nearest(25.56839, 85.26396), nearest(25.65126, 85.08491));
  return { eb: resample(eb), wb: resample(wb) };
}
// Chaikin-smooth corners (keeps the shape within a metre or two), then resample every STEP metres.
function resample(pts, STEP = 4) {
  let p = pts;
  for (let k = 0; k < 2; k++) {
    const q = [p[0]];
    for (let i = 0; i + 1 < p.length; i++) {
      const a = p[i], b = p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 3) { q.push(b); continue; }
      const f = Math.min(0.25, 6 / L);
      q.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2]], [b[0] - (b[0] - a[0]) * f, b[1] - (b[1] - a[1]) * f, a[2]]);
    }
    q.push(p[p.length - 1]); p = q;
  }
  const cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const total = cum[cum.length - 1], n = Math.floor(total / STEP) + 1;
  const x = [], z = [], b = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.min(total, i * STEP);
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    x.push(r1(p[j][0] + (p[j + 1][0] - p[j][0]) * t)); z.push(r1(p[j][1] + (p[j + 1][1] - p[j][1]) * t)); b.push(p[j][2] || 0);
  }
  // drop flag flicker shorter than 40 m
  for (let i = 0; i < n; i++) if (b[i] !== b[i - 1]) { let k = i; while (k < n && b[k] === b[i]) k++; if (k - i < 10 && i > 0) for (let m = i; m < k; m++) b[m] = b[i - 1]; }
  return { x, z, b, len: Math.round(total) };
}
const road = buildRoad();

// distance to the road (both carriageways) via a 100 m segment grid
const CELL = 100, grid = new Map();
for (const c of [road.eb, road.wb]) for (let i = 0; i + 1 < c.x.length; i++) {
  const k = Math.floor(c.x[i] / CELL) + ',' + Math.floor(c.z[i] / CELL);
  if (!grid.has(k)) grid.set(k, []); grid.get(k).push([c.x[i], c.z[i], c.x[i + 1], c.z[i + 1]]);
}
function roadDist(x, z, maxR = 2000) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), R = Math.ceil(maxR / CELL);
  let best = Infinity;
  for (let ring = 0; ring <= R; ring++) {
    if (best < (ring - 1) * CELL) break;
    for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
      for (const [ax, az, bx, bz] of grid.get((cx + i) + ',' + (cz + j)) || []) {
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------- junction ramps (motorway_link) + side pieces
function buildLinks() {
  const out = [];
  for (const w of roads) {
    const t = w.tags || {};
    if (!/^motorway(_link)?$/.test(t.highway) || /AIIMS|Kacchi|Bidupur/i.test(t.name || '')) continue;
    const pts = w.geometry.map((p) => proj(p.lat, p.lon));
    const d = pts.map((p) => roadDist(p[0], p[1], 400));
    let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (t.highway === 'motorway' && Math.max(...d) < 9) continue;     // part of the main carriageways
    if (len < 15 || Math.min(...d) > 300) continue;
    const s = [pts[0]]; for (let i = 1; i < pts.length; i++) { const q = s[s.length - 1]; if (Math.hypot(pts[i][0] - q[0], pts[i][1] - q[1]) > 2 || i === pts.length - 1) s.push(pts[i]); }
    out.push({ id: w.id, br: t.bridge ? 1 : 0, ow: t.oneway === 'yes' ? 1 : 0, lanes: +(t.lanes || (t.oneway === 'yes' ? 1 : 2)), p: s.flatMap((q) => [r1(q[0]), r1(q[1])]), d: s.map((q) => Math.min(999, Math.round(roadDist(q[0], q[1], 400)))) });
  }
  return out;
}
const links = buildLinks();

// ---------------------------------------------------------------- geometry helpers
function simplify(pts, tol) { // Douglas-Peucker on [[x,z]...]
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [ax, az] = pts[a], [bx, bz] = pts[b], L = Math.hypot(bx - ax, bz - az) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (az - pts[i][1]) - (ax - pts[i][0]) * (bz - az)) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// closed ring: split at the vertex farthest from the first one, simplify both halves
function simplifyRing(r, tol) {
  if (r.length < 5) return r;
  let k = 0, bd = -1; for (let i = 1; i < r.length; i++) { const d = (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2; if (d > bd) { bd = d; k = i; } }
  const a = simplify(r.slice(0, k + 1), tol), b = simplify(r.slice(k).concat([r[0]]), tol);
  return a.concat(b.slice(1, -1));
}
const area = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
// join open member ways of a multipolygon into rings / chains
function joinWays(ways) {
  const chains = ways.filter((w) => w.length > 1).map((w) => w.slice());
  const same = (a, b) => Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < chains.length && !merged; i++) {
      const A = chains[i]; if (same(A[0], A[A.length - 1])) continue;
      for (let j = i + 1; j < chains.length; j++) {
        const B = chains[j]; if (same(B[0], B[B.length - 1])) continue;
        let C = null;
        if (same(A[A.length - 1], B[0])) C = A.concat(B.slice(1));
        else if (same(A[A.length - 1], B[B.length - 1])) C = A.concat(B.slice(0, -1).reverse());
        else if (same(A[0], B[B.length - 1])) C = B.concat(A.slice(1));
        else if (same(A[0], B[0])) C = B.slice().reverse().concat(A.slice(1));
        if (C) { chains[i] = C; chains.splice(j, 1); merged = true; break; }
      }
    }
  }
  return chains;
}
// geometry of an element as lists of chains (outer, inner); nulls from bbox clipping split chains
function chainsOf(e) {
  const split = (g) => { const out = []; let cur = []; for (const p of g || []) { if (!p) { if (cur.length > 1) out.push(cur); cur = []; } else cur.push(proj(p.lat, p.lon)); } if (cur.length > 1) out.push(cur); return out; };
  if (e.type === 'way') return { outer: split(e.geometry), inner: [] };
  if (e.type === 'relation') {
    const outer = [], inner = [];
    for (const m of e.members || []) if (m.type === 'way') (m.role === 'inner' ? inner : outer).push(...split(m.geometry));
    return { outer: joinWays(outer), inner: joinWays(inner) };
  }
  return { outer: [], inner: [] };
}

// ---------------------------------------------------------------- buildings
const BUFFER = 1100;
const TYPE = (b) => {
  if (/^(house|residential|detached|semidetached_house|terrace|bungalow|dormitory)$/.test(b)) return 1;
  if (/^(apartments|flats|hotel)$/.test(b)) return 2;
  if (/^(commercial|retail|office|shop|supermarket|mall|kiosk_mall)$/.test(b)) return 3;
  if (/^(industrial|warehouse|shed|factory|garage|garages|hangar|service|storage_tank|parking|transformer_tower)$/.test(b)) return 4;
  if (/^(temple|mosque|church|chapel|religious|shrine|gurudwara|cathedral|monastery)$/.test(b)) return 5;
  if (/^(school|college|university|hospital|government|public|civic|train_station|stadium|kindergarten|library|museum)$/.test(b)) return 6;
  if (/^(hut|roof|kiosk|cabin|construction|ruins|toilets|bunker)$/.test(b)) return 7;
  return 0;
};
function storeys(type, a, id) {
  const r = hash(id), r2 = hash(id + 17);
  switch (type) {
    case 1: return 2 + (r < 0.45 ? 0 : r < 0.85 ? 1 : 2);
    case 2: return 4 + Math.floor(r * 5);
    case 3: return 2 + Math.floor(r * 4);
    case 4: return 1;
    case 5: return 2;
    case 6: return 2 + Math.floor(r * 3);
    case 7: return 1;
    default: return a < 45 ? 1 + Math.floor(r * 2) : a > 900 ? 2 + Math.floor(r * 3) : 2 + Math.floor(r * 3.2 + r2 * 0.6); // Patna: 2-5 storeys, mostly 3
  }
}
const bout = [];
let bskip = 0, named = 0;
for (const e of load('buildings')) {
  const t = e.tags || {};
  const { outer } = chainsOf(e);
  for (let ring of outer) {
    if (ring.length < 4) continue;
    const first = ring[0], last = ring[ring.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.05) ring = ring.slice(0, -1);
    ring = simplifyRing(ring, 0.25);
    if (ring.length < 3) continue;
    let a = area(ring);
    if (Math.abs(a) < 10) { bskip++; continue; }
    if (a < 0) { ring.reverse(); a = -a; }                       // counter-clockwise in (x, z)
    let cx = 0, cz = 0; for (const p of ring) { cx += p[0]; cz += p[1]; } cx /= ring.length; cz /= ring.length;
    if (roadDist(cx, cz, BUFFER + 100) > BUFFER) continue;
    const type = TYPE(t.building || 'yes');
    let h = parseFloat(t.height || t['building:height']);
    const lv = parseFloat(t['building:levels']);
    let src = 'tag';
    if (!(h > 0)) { h = lv > 0 ? lv * 3.2 + 0.9 : NaN; }
    if (!(h > 0)) { src = 'est'; h = type === 4 ? 4.5 + hash(e.id) * 3 : type === 7 ? 3 + hash(e.id) : type === 5 ? 8 + hash(e.id) * 6 : storeys(type, a, e.id) * 3.2 + 0.9; }
    const flat = [];
    const ox = dm(ring[0][0]), oz = dm(ring[0][1]);
    flat.push(ox, oz);
    let px = ox, pz = oz;
    for (let i = 1; i < ring.length; i++) { const qx = dm(ring[i][0]), qz = dm(ring[i][1]); flat.push(qx - px, qz - pz); px = qx; pz = qz; }
    const rec = [type, Math.round(h * 10), src === 'tag' ? 1 : 0, flat];
    const nm = t.name || t['name:en'];
    if (nm) { rec.push(nm); named++; }
    bout.push(rec);
  }
}
// Microsoft Global ML Building Footprints (ODbL) fill the gaps in OSM coverage (fetch-msb.mjs).
// An OSM footprint wins wherever the two overlap.
let msKept = 0;
{
  const f = path.join(CACHE, 'msbuildings.json');
  if (fs.existsSync(f)) {
    const osmGrid = new Map(), G = 30;
    const decoded = bout.map((r) => { const pts = []; let x = 0, z = 0; for (let i = 0; i < r[3].length; i += 2) { x += r[3][i]; z += r[3][i + 1]; pts.push([x / 10, z / 10]); } return pts; });
    decoded.forEach((pts, k) => {
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      for (let i = Math.floor(x0 / G); i <= Math.floor(x1 / G); i++) for (let j = Math.floor(z0 / G); j <= Math.floor(z1 / G); j++) { const key = i + ',' + j; if (!osmGrid.has(key)) osmGrid.set(key, []); osmGrid.get(key).push(k); }
    });
    const inside = (pts, x, z) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    const covered = (pts, cx, cz) => {
      for (const k of osmGrid.get(Math.floor(cx / G) + ',' + Math.floor(cz / G)) || []) {
        const o = decoded[k];
        if (inside(o, cx, cz)) return true;
        let ox = 0, oz = 0; for (const p of o) { ox += p[0]; oz += p[1]; } ox /= o.length; oz /= o.length;
        if (inside(pts, ox, oz)) return true;
      }
      return false;
    };
    const ms = JSON.parse(fs.readFileSync(f, 'utf8')).buildings;
    for (const b of ms) {
      let ring = b.c.map(([lat, lon]) => proj(lat, lon));
      if (ring.length > 3 && Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) < 0.05) ring = ring.slice(0, -1);
      ring = simplifyRing(ring, 0.3);
      if (ring.length < 3) continue;
      let a = area(ring); if (Math.abs(a) < 12) continue;
      if (a < 0) { ring.reverse(); a = -a; }
      let cx = 0, cz = 0; for (const p of ring) { cx += p[0]; cz += p[1]; } cx /= ring.length; cz /= ring.length;
      const rd = roadDist(cx, cz, BUFFER + 100);
      if (rd > BUFFER) continue;
      // canopies and false detections on the carriageway itself (toll plaza roof, parked trucks)
      if (rd < 16 || ring.some((p) => roadDist(p[0], p[1], 40) < 9)) continue;
      if (covered(ring, cx, cz)) continue;
      const id = Math.abs(Math.round(cx * 7 + cz * 13));
      const h = b.h > 0 ? b.h : storeys(0, a, id) * 3.2 + 0.9;
      const flat = []; const ox = dm(ring[0][0]), oz = dm(ring[0][1]); flat.push(ox, oz);
      let px = ox, pz = oz;
      for (let i = 1; i < ring.length; i++) { const qx = dm(ring[i][0]), qz = dm(ring[i][1]); flat.push(qx - px, qz - pz); px = qx; pz = qz; }
      bout.push([0, Math.round(h * 10), b.h > 0 ? 3 : 2, flat]);
      msKept++;
    }
  }
}
bout.sort((a, b) => a[3][1] - b[3][1]);

// ---------------------------------------------------------------- streets
const SCLASS = { trunk: 0, primary: 0, secondary: 1, tertiary: 2, unclassified: 3, residential: 3, living_street: 3, service: 4, pedestrian: 5 };
const sout = [];
for (const e of load('streets')) {
  const t = e.tags || {};
  const cls = SCLASS[(t.highway || '').replace('_link', '')];
  if (cls === undefined || t.area === 'yes') continue;
  if (/Ganga Path|Marine Drive/i.test(t.name || '')) continue;
  for (let ch of chainsOf(e).outer) {
    if (!ch.some((p) => roadDist(p[0], p[1], 1700) < 1600)) continue;
    ch = simplify(ch, 0.8);
    const flat = []; let px = 0, pz = 0;
    for (const p of ch) { const qx = dm(p[0]), qz = dm(p[1]); flat.push(qx - px, qz - pz); px = qx; pz = qz; }
    const rec = [cls, t.bridge ? 1 : 0, flat];
    if (t.name && cls <= 2) rec.push(t.name);
    sout.push(rec);
  }
}

// ---------------------------------------------------------------- POIs, ghats, places
const pois = [], ghats = [], places = [];
const seen = new Set();
const KEYS = ['shop', 'amenity', 'tourism', 'leisure', 'historic', 'office', 'healthcare', 'craft', 'man_made', 'building'];
for (const e of load('poi')) {
  const t = e.tags || {}, c = e.type === 'node' ? e : e.center;
  if (!c || !t.name) continue;
  const [x, z] = proj(c.lat, c.lon), d = roadDist(x, z, 2600);
  const id = t.name + '|' + Math.round(x / 30) + '|' + Math.round(z / 30);
  if (seen.has(id)) continue; seen.add(id);
  if (t.place) { places.push({ n: t.name, hi: t['name:hi'], k: t.place, x: r1(x), z: r1(z) }); continue; }
  if (/ghat/i.test(t.name) && !t.shop && !/road|path|bridge|setu|station|halt/i.test(t.name) && (t.amenity !== 'bank')) {
    if (d < 2500) ghats.push({ n: t.name, hi: t['name:hi'], x: r1(x), z: r1(z), d: Math.round(d) });
    if (!t.amenity && !t.leisure && !t.tourism) continue;
  }
  if (d > 1200) continue;
  const k = KEYS.find((kk) => t[kk]);
  if (!k) continue;
  pois.push({ n: t.name, hi: t['name:hi'] || undefined, k, v: t[k], x: r1(x), z: r1(z), d: Math.round(d) });
}

// ---------------------------------------------------------------- bridges
const bridges = [];
for (const e of load('bridges')) {
  const t = e.tags || {};
  if (/AIIMS|Kacchi/i.test(t.name || '')) { /* Atal Path elevated is kept below */ }
  const nm = t.name || t['name:en'] || '';
  if (!t.bridge || t.bridge === 'no') continue;
  for (const ch of chainsOf(e).outer) {
    const s = simplify(ch, 1);
    let len = 0; for (let i = 1; i < s.length; i++) len += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
    if (len < 120) continue;
    // only the river crossings and elevated roads that touch the Ganga Path corridor
    const near = s.some((p) => roadDist(p[0], p[1], 1300) < 1200);
    const major = /Setu|Sonpur|Digha|Atal/i.test(nm) || (t.railway && len > 600);
    if (!near && !major) continue;
    if (!major && len < 300) continue;
    bridges.push({ n: nm, k: t.railway ? 'rail' : 'road', layer: +(t.layer || 1), lanes: +(t.lanes || 2), oneway: t.oneway === 'yes' ? 1 : 0, p: s.flatMap((p) => [r1(p[0]), r1(p[1])]) });
  }
}
// the elevated AIIMS-Digha corridor (Atal Path) from the roads layer
for (const w of roads) {
  const t = w.tags || {};
  if (!/AIIMS/i.test(t.name || '') || !t.bridge) continue;
  const s = simplify(chainsOf(w).outer[0], 1);
  bridges.push({ n: 'Atal Path', k: 'road', layer: 2, lanes: 2, oneway: 1, p: s.flatMap((p) => [r1(p[0]), r1(p[1])]) });
}

// ---------------------------------------------------------------- landcover raster
const LAND = { cell: 8, x0: -7300, x1: 8300, z0: -8100, z1: 14100 };
const NX = Math.round((LAND.x1 - LAND.x0) / LAND.cell), NZ = Math.round((LAND.z1 - LAND.z0) / LAND.cell);
const raster = new Uint8Array(NX * NZ); // row = x (north) index, column = z (east) index
const classOf = (t) => {
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.water) return 1;
  if (t.natural === 'sand' || t.natural === 'beach') return 2;
  if (/^(wetland|scrub|grassland)$/.test(t.natural || '') || t.landuse === 'meadow') return 3;
  if (/^(park|garden|playground)$/.test(t.leisure || '') || /^(grass|recreation_ground|village_green)$/.test(t.landuse || '')) return 4;
  if (/^(pitch|stadium)$/.test(t.leisure || '')) return 5;
  if (/^(farmland|orchard|forest)$/.test(t.landuse || '')) return 6;
  if (t.amenity) return 7;
  if (t.landuse === 'cemetery') return 8;
  return 0;
};
const ORDER = [7, 6, 3, 4, 8, 5, 1, 2];
const river = load('river'), riverIds = new Set(river.map((e) => e.type + e.id));   // unclipped water / sand ways
const feats = [...river, ...load('land').filter((e) => !riverIds.has(e.type + e.id))].map((e) => ({ e, c: classOf(e.tags || {}) })).filter((f) => f.c);
const counts = {};
for (const cls of ORDER) for (const { e, c } of feats) {
  if (c !== cls) continue;
  const { outer, inner } = chainsOf(e);
  const segs = [];
  for (const ch of [...outer, ...inner]) {
    const closed = Math.hypot(ch[0][0] - ch[ch.length - 1][0], ch[0][1] - ch[ch.length - 1][1]) < 0.5;
    if (e.type === 'way' && !closed) continue; // open ways are not areas
    for (let i = 0; i + 1 < ch.length; i++) segs.push(ch[i], ch[i + 1]);
  }
  if (!segs.length) continue;
  // even-odd fill, scanning each z column from south to north (banks cross columns cleanly)
  let zmin = Infinity, zmax = -Infinity;
  for (const p of segs) { zmin = Math.min(zmin, p[1]); zmax = Math.max(zmax, p[1]); }
  const c0 = Math.max(0, Math.floor((zmin - LAND.z0) / LAND.cell)), c1 = Math.min(NZ - 1, Math.ceil((zmax - LAND.z0) / LAND.cell));
  const xs = [];
  for (let col = c0; col <= c1; col++) {
    const zc = LAND.z0 + (col + 0.5) * LAND.cell; xs.length = 0;
    for (let s = 0; s < segs.length; s += 2) {
      const a = segs[s], b = segs[s + 1];
      if ((a[1] <= zc) === (b[1] <= zc)) continue;
      xs.push(a[0] + (zc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
    }
    if (xs.length < 2) continue;
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const r0 = Math.max(0, Math.ceil((xs[k] - LAND.x0) / LAND.cell - 0.5)), r1_ = Math.min(NX - 1, Math.floor((xs[k + 1] - LAND.x0) / LAND.cell - 0.5));
      for (let row = r0; row <= r1_; row++) raster[row * NZ + col] = cls;
    }
  }
  counts[cls] = (counts[cls] || 0) + 1;
}
// grey PNG writer
function png(w, h, data) {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (buf) => { let c = -1; for (const b of buf) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (type, body) => { const len = Buffer.alloc(4); len.writeUInt32BE(body.length); const tb = Buffer.concat([Buffer.from(type), body]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(tb)); return Buffer.concat([len, tb, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; Buffer.from(data.buffer, data.byteOffset + y * w, w).copy(raw, y * (w + 1) + 1); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// image rows = x (north), flipped so north is up; columns = z (east)
const img = new Uint8Array(NX * NZ);
for (let row = 0; row < NX; row++) img.set(raster.subarray(row * NZ, row * NZ + NZ), (NX - 1 - row) * NZ);
fs.writeFileSync(path.join(OUT, 'land.png'), png(NZ, NX, img));

// ---------------------------------------------------------------- write
const meta = { src: 'OpenStreetMap contributors, ODbL 1.0', lat0: LAT0, lon0: LON0, axes: 'x = metres north, z = metres east, y = up', built: new Date().toISOString().slice(0, 10) };
const write = (n, o) => { const s = JSON.stringify(o); fs.writeFileSync(path.join(OUT, n), s); return (s.length / 1024).toFixed(0) + ' KB'; };
if (!landOnly) {
  console.log('road      ', write('road.json', { meta, ...road, links }), `eb ${road.eb.len} m, wb ${road.wb.len} m, ${links.length} ramps`);
  console.log('buildings ', write('buildings.json', { meta, fmt: '[type, height dm, source (0 OSM est. height, 1 OSM tagged height, 2 Microsoft est. height, 3 Microsoft height), [x0,z0, dx,dz...] dm, name?]', b: bout }), `${bout.length} kept (${bout.length - msKept} OSM, ${named} named, ${bskip} tiny skipped; ${msKept} Microsoft footprints)`);
  console.log('streets   ', write('streets.json', { meta, fmt: '[class, bridge, [dx,dz...] dm delta from 0, name?]', s: sout }), `${sout.length}`);
  console.log('poi       ', write('poi.json', { meta, pois, ghats, places }), `${pois.length} pois, ${ghats.length} ghats, ${places.length} places`);
  console.log('bridges   ', write('bridges.json', { meta, bridges }), bridges.map((b) => b.n || b.k).join(', '));
}
console.log('land      ', write('land.json', { meta, ...LAND, w: NZ, h: NX, rows: 'png row 0 = north edge (x1); column 0 = z0', classes: ['city', 'water', 'sand', 'wild', 'park', 'pitch', 'farm', 'campus', 'cemetery'] }), JSON.stringify(counts));

// Include raw node connectivity when the complete road, bridge and street layers are present.
if (!landOnly && ['roads', 'bridges', 'streets'].every(name => fs.existsSync(path.join(CACHE, name + '.json')))) {
  await import('./topology.mjs');
}
