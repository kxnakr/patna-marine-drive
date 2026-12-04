// The real JP Ganga Path: both carriageways along their OSM polylines, median, parapets,
// embankment (west, at grade on the bund) or viaduct (east, bridge=yes), median lamps and end pads.
import * as THREE from 'three';
import { Tiles } from './batch.js';
import { EMB, CW_IN, CW_OUT, PARAPET } from './data.js';

const MEDIAN_MAX = 14;      // wider gaps get a kerb strip on each side and open ground between
const UP = [0, 1, 0];

export function buildRoad(cws, mats, tileSize = 500) {
  const T = new Tiles(tileSize);
  const lamps = [];
  const cConc = new THREE.Color(0xb9b4aa), cConcDark = new THREE.Color(0x8d8a84), cDeck = new THREE.Color(0x9e9a92);
  const cKerbY = new THREE.Color(0xd8c070), cGrass = new THREE.Color(0x9aa078);
  const P = (c, i, off, y) => [c.x[i] + c.nx[i] * off, y, c.z[i] + c.nz[i] * off];
  for (const c of cws) {
    for (let i = 0; i + 1 < c.n; i++) {
      const j = i + 1, mx = (c.x[i] + c.x[j]) / 2, mz = (c.z[i] + c.z[j]) / 2;
      const v0 = c.s[i] / 24, v1 = c.s[j] / 24;
      const bridge = c.b[i] === 1;
      const out = [c.nx[i], 0, c.nz[i]], inn = [-c.nx[i], 0, -c.nz[i]];
      // asphalt
      T.get(mx, mz, 'road').quad(P(c, i, CW_IN, 0.02), P(c, i, CW_OUT, 0.02), P(c, j, CW_OUT, 0.02), P(c, j, CW_IN, 0.02), UP, [[0, v0], [1, v0], [1, v1], [0, v1]]);
      // outer parapet (New Jersey style block, 1.0 m)
      {
        const a = CW_OUT, b = PARAPET + 0.15, h = 1.0;
        const con = T.get(mx, mz, 'conc');
        con.quad(P(c, i, a, 0), P(c, j, a, 0), P(c, j, a + 0.12, h), P(c, i, a + 0.12, h), inn, null, cConc);
        con.quad(P(c, i, a + 0.12, h), P(c, j, a + 0.12, h), P(c, j, b, h), P(c, i, b, h), UP, null, cConc);
        con.quad(P(c, i, b, h), P(c, j, b, h), P(c, j, b, bridge ? -1.9 : -0.4), P(c, i, b, bridge ? -1.9 : -0.4), out, null, cConcDark);
      }
      // median side
      const g0 = Math.min(c.gap[i], MEDIAN_MAX), g1 = Math.min(c.gap[j], MEDIAN_MAX);
      if (c.gap[i] > -CW_IN + 0.25) {
        const med = T.get(mx, mz, 'median');
        if (c.gap[i] <= MEDIAN_MAX) {
          // raised median up to the halfway line (the other carriageway draws the other half)
          med.quad(P(c, i, CW_IN, 0.22), P(c, i, -g0, 0.22), P(c, j, -g1, 0.22), P(c, j, CW_IN, 0.22), UP, null, cGrass);
          T.get(mx, mz, 'conc').quad(P(c, i, CW_IN, 0), P(c, j, CW_IN, 0), P(c, j, CW_IN, 0.24), P(c, i, CW_IN, 0.24), out, null, cKerbY);
        } else {
          // separated carriageways: inner parapet, then open air (viaduct) or an embankment slope
          const a = CW_IN, h = 1.0, con = T.get(mx, mz, 'conc');
          con.quad(P(c, i, a, 0), P(c, j, a, 0), P(c, j, a - 0.12, h), P(c, i, a - 0.12, h), out, null, cConc);
          con.quad(P(c, i, a - 0.12, h), P(c, j, a - 0.12, h), P(c, j, a - 0.5, h), P(c, i, a - 0.5, h), UP, null, cConc);
          con.quad(P(c, i, a - 0.5, h), P(c, j, a - 0.5, h), P(c, j, a - 0.5, bridge ? -1.9 : -0.4), P(c, i, a - 0.5, bridge ? -1.9 : -0.4), inn, null, cConcDark);
          if (!bridge) {
            const w = Math.min(EMB * 2, c.gap[i] - 0.5 + CW_IN);
            T.get(mx, mz, 'slope').quad(P(c, i, a - 0.5, -0.4), P(c, j, a - 0.5, -0.4), P(c, j, a - 0.5 - w, -EMB - 0.3), P(c, i, a - 0.5 - w, -EMB - 0.3), [inn[0], 1, inn[2]]);
          }
        }
      }
      if (bridge) {
        // deck soffit
        const lo = c.gap[i] > MEDIAN_MAX ? CW_IN - 0.5 : -g0, lo1 = c.gap[j] > MEDIAN_MAX ? CW_IN - 0.5 : -g1;
        T.get(mx, mz, 'conc').quad(P(c, i, lo, -1.9), P(c, i, PARAPET + 0.15, -1.9), P(c, j, PARAPET + 0.15, -1.9), P(c, j, lo1, -1.9), [0, -1, 0], null, cDeck);
      } else {
        // embankment slope on the outside, 1:2 down to the ground
        T.get(mx, mz, 'slope').quad(P(c, i, PARAPET + 0.15, -0.4), P(c, j, PARAPET + 0.15, -0.4), P(c, j, PARAPET + 0.15 + EMB * 2, -EMB - 0.3), P(c, i, PARAPET + 0.15 + EMB * 2, -EMB - 0.3), [out[0], 1, out[2]]);
      }
    }
    // piers under the viaduct every ~32 m (one per carriageway, under its centre)
    for (let i = 4; i < c.n - 4; i += 8) {
      if (c.b[i] !== 1) continue;
      const x = c.x[i] + c.nx[i] * 1.6, z = c.z[i] + c.nz[i] * 1.6, yaw = Math.atan2(c.nx[i], c.nz[i]);
      const con = T.get(x, z, 'conc');
      pier(con, x, z, yaw, cConc, cConcDark);
    }
  }
  // median lamps: on the eastbound side every 36 m, at the median middle (or the inner edge when separated)
  const cw = cws[0];
  for (let i = 3; i < cw.n; i += 9) {
    const sep = cw.gap[i] > MEDIAN_MAX;
    const off = sep ? CW_IN - 0.3 : -cw.gap[i];
    const x = cw.x[i] + cw.nx[i] * off, z = cw.z[i] + cw.nz[i] * off;
    lamps.push({ x, z, yaw: Math.atan2(cw.tx[i], cw.tz[i]), nx: cw.nx[i], nz: cw.nz[i], double: !sep, y: sep ? 0.95 : 0.22 });
    if (sep) { const o = cws[1], j = (o.n * i / cw.n) | 0; const k = Math.max(0, Math.min(o.n - 1, j)); lamps.push({ x: o.x[k] + o.nx[k] * (CW_IN - 0.3), z: o.z[k] + o.nz[k] * (CW_IN - 0.3), yaw: 0, nx: o.nx[k], nz: o.nz[k], double: false, y: 0.95 }); }
  }
  return { tiles: T, lamps };
}

function pier(b, x, z, yaw, c1, c2) {
  // local frame: a along the normal (across the road), w along the road
  const nx = Math.sin(yaw), nz = Math.cos(yaw), tx = nz, tz = -nx;
  const pt = (a, w, y) => [x + nx * a + tx * w, y, z + nz * a + tz * w];
  const hw = 1.1, hd = 0.8, top = -1.9, bot = -EMB - 0.4;
  const faces = [[hw, 0], [-hw, 0], [0, hd], [0, -hd]];
  for (const [fa, fw] of faces) {
    const n = [nx * Math.sign(fa) + tx * Math.sign(fw), 0, nz * Math.sign(fa) + tz * Math.sign(fw)];
    if (fa) b.quad(pt(fa, -hd, bot), pt(fa, hd, bot), pt(fa, hd, top - 0.9), pt(fa, -hd, top - 0.9), n, null, c2);
    else b.quad(pt(-hw, fw, bot), pt(hw, fw, bot), pt(hw, fw, top - 0.9), pt(-hw, fw, top - 0.9), n, null, c2);
  }
  // pier cap
  const cw = 4.6, cd = 1.0;
  for (const s of [-1, 1]) {
    b.quad(pt(-cw, s * cd, top - 0.9), pt(cw, s * cd, top - 0.9), pt(cw, s * cd, top), pt(-cw, s * cd, top), [tx * s, 0, tz * s], null, c1);
    b.quad(pt(s * cw, -cd, top - 0.9), pt(s * cw, cd, top - 0.9), pt(s * cw, cd, top), pt(s * cw, -cd, top), [nx * s, 0, nz * s], null, c1);
  }
  b.quad(pt(-cw, -cd, top - 0.9), pt(cw, -cd, top - 0.9), pt(cw, cd, top - 0.9), pt(-cw, cd, top - 0.9), [0, -1, 0], null, c1);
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
