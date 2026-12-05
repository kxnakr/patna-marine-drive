// Junction ramps from OSM (highway=motorway_link and side pieces of the motorway): they leave the
// Ganga Path deck at road level and come down to the city streets, as at the real junctions.
// Drivable: the world height and bounds functions use LinkIndex.
import * as THREE from 'three';
import { GROUND } from './data.js';

const ATTACH = 14;   // a vertex this close to a carriageway centreline sits at deck level

// endAt(x, z): height for a free end that meets a bridge deck or the Ganga Path at grade (real-roads), else null
export function decodeLinks(list, terrainAt, endAt = null) {
  return list.map((l) => {
    const p = []; for (let i = 0; i < l.p.length; i += 2) p.push([l.p[i], l.p[i + 1]]);
    const n = p.length, s = [0];
    for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    // anchors: attached vertices at deck level, free ends at the ground
    const anchor = new Array(n).fill(null);
    for (let i = 0; i < n; i++) if (l.d[i] < ATTACH) anchor[i] = 0;
    if (anchor[0] === null) anchor[0] = endAt?.(p[0][0], p[0][1]) ?? terrainAt(p[0][0], p[0][1]);
    if (anchor[n - 1] === null) anchor[n - 1] = endAt?.(p[n - 1][0], p[n - 1][1]) ?? terrainAt(p[n - 1][0], p[n - 1][1]);
    const y = new Float64Array(n);
    let a = 0;
    for (let i = 0; i < n; i++) {
      if (anchor[i] !== null) { y[i] = anchor[i]; a = i; continue; }
      let b = i; while (anchor[b] === null) b++;
      const t = (s[i] - s[a]) / (s[b] - s[a] || 1), e = t * t * (3 - 2 * t);
      y[i] = anchor[a] + (anchor[b] - anchor[a]) * e;
    }
    const hw = Math.max(1, l.lanes) * 1.8 + 0.9;
    return { p, s, y, hw, br: l.br, ow: l.ow, id: l.id };
  });
}

export class LinkIndex {
  constructor(links, cell = 25) {
    this.cell = cell; this.map = new Map(); this.links = links;
    links.forEach((l, li) => {
      for (let i = 0; i + 1 < l.p.length; i++) {
        const [ax, az] = l.p[i], [bx, bz] = l.p[i + 1], r = l.hw + 2;
        for (let gx = Math.floor((Math.min(ax, bx) - r) / cell); gx <= Math.floor((Math.max(ax, bx) + r) / cell); gx++)
          for (let gz = Math.floor((Math.min(az, bz) - r) / cell); gz <= Math.floor((Math.max(az, bz) + r) / cell); gz++) {
            const k = gx * 100003 + gz; let arr = this.map.get(k); if (!arr) this.map.set(k, arr = []); arr.push(li, i);
          }
      }
    });
  }
  // the link segment at (x, z) whose height is near `y` (if given), preferring one the point is inside: { l, d, y, hw, px, pz }
  query(x, z, y, out = {}) {
    const arr = this.map.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell));
    if (!arr) return null;
    let best = null, bd = 1e9;
    for (let k = 0; k < arr.length; k += 2) {
      const l = this.links[arr[k]], i = arr[k + 1];
      const [ax, az] = l.p[i], [bx, bz] = l.p[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
      const ly = l.y[i] + (l.y[i + 1] - l.y[i]) * t;
      if (y !== undefined && Math.abs(ly - y) > 3) continue;
      // rank by distance outside the road edge, so where links and decks overlap at a junction the one you are on wins
      const ex = d - l.hw;
      if (ex < bd) { bd = ex; best = { l, d, y: ly, px, pz }; }
    }
    if (!best) return null;
    Object.assign(out, best, { hw: best.l.hw });
    return out;
  }
}

export function buildLinks(links, T, terrainAt) {
  const cAsph = new THREE.Color(0x5d5e61), cWall = new THREE.Color(0xa9a59c), cDark = new THREE.Color(0x85827c);
  for (const l of links) {
    for (let i = 0; i + 1 < l.p.length; i++) {
      const [ax, az] = l.p[i], [bx, bz] = l.p[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.2) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L, hw = l.hw, ya = l.y[i] + 0.035, yb = l.y[i + 1] + 0.035;
      const ext = 0.8;  // overlap the next segment a little to close the joints at bends
      const ex = (bx - ax) / L * ext, ez = (bz - az) / L * ext;
      const P = (x, z, s, yy) => [x + nx * hw * s, yy, z + nz * hw * s];
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const B = T.get(mx, mz, 'link');
      B.quad(P(ax - ex, az - ez, -1, ya), P(ax - ex, az - ez, 1, ya), P(bx + ex, bz + ez, 1, yb), P(bx + ex, bz + ez, -1, yb), [0, 1, 0], [[0, l.s[i] / 24], [1, l.s[i] / 24], [1, l.s[i + 1] / 24], [0, l.s[i + 1] / 24]], cAsph);
      const ga = terrainAt(ax, az), gb = terrainAt(bx, bz);
      const raised = Math.max(ya - ga, yb - gb) > 0.8;
      if (!raised) continue;
      const W = T.get(mx, mz, 'conc');
      for (const sd of [-1, 1]) {
        // parapet
        W.quad(P(ax, az, sd, ya), P(bx, bz, sd, yb), P(bx, bz, sd, yb + 0.9), P(ax, az, sd, ya + 0.9), [-nx * sd, 0, -nz * sd], null, cWall);
        W.quad(P(ax, az, sd * 1.06, ya + 0.9), P(bx, bz, sd * 1.06, yb + 0.9), P(bx, bz, sd * 1.06, l.br ? yb - 1.4 : gb - 0.3), P(ax, az, sd * 1.06, l.br ? ya - 1.4 : ga - 0.3), [nx * sd, 0, nz * sd], null, cDark);
        W.quad(P(ax, az, sd, ya + 0.9), P(bx, bz, sd, yb + 0.9), P(bx, bz, sd * 1.06, yb + 0.9), P(ax, az, sd * 1.06, ya + 0.9), [0, 1, 0], null, cWall);
      }
      if (l.br) {
        W.quad(P(ax, az, -1.06, ya - 1.4), P(ax, az, 1.06, ya - 1.4), P(bx, bz, 1.06, yb - 1.4), P(bx, bz, -1.06, yb - 1.4), [0, -1, 0], null, cDark);
        if (i % 3 === 0 && ya - ga > 3) {
          const c0 = [ax - nx * 0.8, az - nz * 0.8], c1 = [ax + nx * 0.8, az + nz * 0.8], ux = (bx - ax) / L * 0.7, uz = (bz - az) / L * 0.7;
          for (const sd of [-1, 1]) {
            W.quad([c0[0] + ux * sd, ga - 0.3, c0[1] + uz * sd], [c1[0] + ux * sd, ga - 0.3, c1[1] + uz * sd], [c1[0] + ux * sd, ya - 1.4, c1[1] + uz * sd], [c0[0] + ux * sd, ya - 1.4, c0[1] + uz * sd], [ux * sd, 0, uz * sd], null, cDark);
            const e0 = sd < 0 ? c0 : c1;
            W.quad([e0[0] - ux, ga - 0.3, e0[1] - uz], [e0[0] + ux, ga - 0.3, e0[1] + uz], [e0[0] + ux, ya - 1.4, e0[1] + uz], [e0[0] - ux, ya - 1.4, e0[1] - uz], [nx * sd, 0, nz * sd], null, cDark);
          }
        }
      }
    }
  }
  void GROUND;
}
