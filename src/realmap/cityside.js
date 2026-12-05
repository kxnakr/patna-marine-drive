// The city side of the real JP Ganga Path, from the outer parapet down and inland:
//  - building specs and landmark tints (PMCH, Collectorate, NIT Patna, Science College), Golghar footprint
//  - the embankment slope as bare mud with dense shrubs and small trees (no lawn)
//  - bare mud ground on the city land class (worn paths, damp hollows), parks / fields keep their colour
//  - scrub on the open ground, a continuous tree row along the slope foot, trees in the gaps between houses
//  - landmarks: Golghar (ported from the compact world), Gandhi Maidan boundary wall and gates
//  - colliders (OBBs) for the houses near the road
import * as THREE from 'three';
import { A } from '../assets.js';
import { rng, merge, box, paint } from '../geo.js';
import { textures as mudTextures } from '../city-ground.js';
import { addGolghar } from '../patna.js';
import { signTexture } from '../tex.js';
import { grillTexture } from '../city-atlas.js';
import { EMB, GROUND, PARAPET } from './data.js';
import { specFor, centroid, areaOf } from './houses.js';

// real landmark campuses: footprints within r take the institutional facade and paint
const LANDMARKS = [
  { n: 'Patna Medical College and Hospital', x: 57, z: 2019, r: 170, paint: 0xb3603f },
  { n: 'District Collectorate', x: 219, z: 842, r: 75, paint: 0xd7b878 },
  { n: 'NIT Patna', x: 110, z: 3290, r: 160, paint: 0xa8563c },
  { n: 'Patna Science College', x: -150, z: 3080, r: 110, paint: 0xae5a3e },
  { n: 'Patna College', x: -20, z: 2640, r: 110, paint: 0xb15d40 },
];
const GOLGHAR = { x: 33, z: -53 };
const CITY_MUD = [1, 0, 0, 0.8, 0, 0, 0, 0.75, 0.55];   // mud weight per land class

export function prepareCity({ allB, index, citySide, streets, land, cws }) {
  // Golghar: the real dome replaces its footprint
  for (let i = allB.length - 1; i >= 0; i--) {
    const b = allB[i], [cx, cz] = centroid(b.pts);
    if (Math.hypot(cx - GOLGHAR.x, cz - GOLGHAR.z) < 14 && (b.name === 'गोलघर' || Math.abs(areaOf(b.pts)) > 600)) allB.splice(i, 1);
  }
  const q = {};
  const nInfill = cws ? mohallaInfill({ allB, index, streets, land, cws }) : 0;
  for (const b of allB) {
    const [cx, cz] = centroid(b.pts);
    const lm = LANDMARKS.find((l) => Math.hypot(cx - l.x, cz - l.z) < l.r && Math.abs(areaOf(b.pts)) > 120);
    specFor(b, lm);
    // footprints lying on the road corridor (bad detections) get no near detail
    const r = index.query(cx, cz, 30, -1, q);
    if (r && Math.abs(r.u) < PARAPET + 2 * EMB) b.noDetail = true;
  }
  return { mohallaInfill: nInfill };
}

// Infill where the footprint data is sparse inside a mohalla: only on the city land class, only where
// real footprints already cluster (>= 4 within 45 m), never in front of the real first row of houses
// (the open ground keeps its real width), oriented to the nearest street, clear of streets and footprints.
function mohallaInfill({ allB, index, streets, land, cws }) {
  const R = rng(7717), C = 4;
  const occ = new Set(), key = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
  const dens = new Map(), dk = (x, z) => Math.floor(x / 30) * 100003 + Math.floor(z / 30);
  const markPoly = (pts, pad) => {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let x = x0 - pad; x <= x1 + pad; x += C / 2) for (let z = z0 - pad; z <= z1 + pad; z += C / 2) occ.add(key(x, z));
  };
  const wb = cws[1], q = {};
  // real first row per 40 m of road: nearest footprint distance on the city side
  const front = new Float32Array(Math.ceil(wb.len / 40) + 1).fill(1e9);
  for (const b of allB) {
    markPoly(b.pts, 0.6);
    const [cx, cz] = centroid(b.pts); const k = dk(cx, cz); dens.set(k, (dens.get(k) || 0) + 1);
    const r = index.query(cx, cz, 700, 1, q);
    if (r && r.u > 0) { const f = Math.floor(wb.s[r.i] / 40); front[f] = Math.min(front[f], r.d); }
  }
  for (const s of streets) for (let i = 0; i + 1 < s.pts.length; i++) {
    const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1], L = Math.hypot(bx - ax, bz - az), w = [13, 10, 8, 6, 4.5, 3][s.cls] / 2 + 1;
    for (let t = 0; t <= L; t += 2) { const x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L; for (let a = -w; a <= w; a += 2) for (let c = -w; c <= w; c += 2) occ.add(key(x + a, z + c)); }
  }
  const sg = new Map(), sk = (x, z) => Math.floor(x / 50) * 100003 + Math.floor(z / 50);
  for (const s of streets) for (let i = 0; i + 1 < s.pts.length; i++) { const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1]; const k = sk((ax + bx) / 2, (az + bz) / 2); let a = sg.get(k); if (!a) sg.set(k, a = []); a.push([ax, az, bx, bz]); }
  const streetDir = (x, z) => {
    let best = null, bd = 60;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [ax, az, bx, bz] of sg.get(sk(x + i * 50, z + j * 50)) || []) {
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; if (L2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < bd) { bd = d; best = [dx / Math.sqrt(L2), dz / Math.sqrt(L2)]; }
    }
    return best;
  };
  const density = (x, z) => { let n = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += dens.get(dk(x + i * 30, z + j * 30)) || 0; return n; };
  let added = 0;
  for (let i = 0; i < wb.n; i += 3) {
    const f = Math.floor(wb.s[i] / 40), fr = Math.min(front[f], front[Math.max(0, f - 1)], front[Math.min(front.length - 1, f + 1)]);
    if (fr > 650) continue;
    for (let u = Math.max(fr + 6, 50); u < 650; u += 10) {
      const x = wb.x[i] + wb.nx[i] * u + (R() - 0.5) * 8, z = wb.z[i] + wb.nz[i] * u + (R() - 0.5) * 8;
      if (land.classAt(x, z) !== 0 || occ.has(key(x, z))) continue;
      if (density(x, z) < 5) continue;      // 5 per 90 x 90 m: real houses around
      const r = index.query(x, z, 700, -1, q); if (!r || r.ci === 0) continue;
      const dir = streetDir(x, z); if (!dir) continue;
      const [ux, uz] = dir, nx = -uz, nz = ux, w = 5 + R() * 6, d = 8 + R() * 7;
      const pts = [[x - ux * w / 2 - nx * d / 2, z - uz * w / 2 - nz * d / 2], [x + ux * w / 2 - nx * d / 2, z + uz * w / 2 - nz * d / 2], [x + ux * w / 2 + nx * d / 2, z + uz * w / 2 + nz * d / 2], [x - ux * w / 2 + nx * d / 2, z - uz * w / 2 + nz * d / 2]];
      let free = true;
      for (let a = 0; a <= 1 && free; a += 0.25) for (let c = 0; c <= 1 && free; c += 0.25) {
        const px = pts[0][0] + (pts[1][0] - pts[0][0]) * a + (pts[3][0] - pts[0][0]) * c, pz = pts[0][1] + (pts[1][1] - pts[0][1]) * a + (pts[3][1] - pts[0][1]) * c;
        if (occ.has(key(px, pz)) || land.classAt(px, pz) !== 0) free = false;
      }
      if (!free) continue;
      if (areaOf(pts) < 0) pts.reverse();
      const rr = R(), storeys = rr < 0.08 ? 1 : rr < 0.3 ? 2 : rr < 0.65 ? 3 : rr < 0.9 ? 4 : 5;
      allB.push({ pts, h: storeys * 3.1 + 0.9, type: 0, osm: false, infill: true });
      markPoly(pts, 0.4); added++;
    }
  }
  return added;
}

// ---------------------------------------------------------------- mud shading
const MUD_GLSL = `
  float mHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float mNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(mHash(i), mHash(i + vec2(1, 0)), f.x), mix(mHash(i + vec2(0, 1)), mHash(i + vec2(1, 1)), f.x), f.y); }
  float mFbm(vec2 p) { return mNoise(p) * .5 + mNoise(p * 2.03 + 7.1) * .3 + mNoise(p * 4.1 + 3.7) * .2; }
  vec3 mudAt(vec2 wp, float paths) {
    vec3 mud = mix(texture2D(uMud, wp / 3.1).rgb, texture2D(uMud, wp / 11.3 + .37).rgb, .4);
    vec3 crack = texture2D(uCrack, wp / 2.6).rgb * vec3(.93, .86, .76);
    vec3 damp = texture2D(uDamp, wp / 2.9).rgb;
    float n1 = mFbm(wp * .045), n2 = mFbm(wp * .11 + 19.), n3 = mFbm(wp * .3 + 5.);
    float cr = smoothstep(.56, .72, n1), dp = smoothstep(.6, .78, n2) * (1. - cr);
    vec3 g = mix(mud, crack, cr * .85);
    g = mix(g, damp * .85, dp * .8);
    // worn footpaths: two meandering families of lighter, smoother bands
    float p1 = 1. - smoothstep(.0, .7, abs(sin(wp.x * .031 + n1 * 4.) * 14. + wp.y * .37 - floor(wp.y * .37 / 40.) * 40. - 20.));
    float p2 = 1. - smoothstep(.0, .6, abs(sin(wp.y * .027 + n2 * 4.) * 12. + wp.x * .41 - floor(wp.x * .41 / 55.) * 55. - 27.));
    float path = max(p1, p2) * paths * smoothstep(.35, .6, mNoise(wp * .013 + 3.));
    g = mix(g, g * 1.12 + vec3(.03, .025, .015), path * .6);
    // patches of dry grass and weeds
    float weed = smoothstep(.62, .8, mFbm(wp * .07 + 41.)) * (1. - path);
    g = mix(g, g * vec3(.82, .9, .62), weed * .55);
    return g * (.9 + n3 * .2);
  }`;
function mudUniforms(sh) { const t = mudTextures(); sh.uniforms.uMud = { value: t.mud }; sh.uniforms.uCrack = { value: t.crack }; sh.uniforms.uDamp = { value: t.damp }; }

// Patch the real-map terrain material: city land classes become bare Gangetic mud.
export function mudGround(mat, landImg) {
  const { w, h, data } = landImg;
  const m = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const o = ((h - 1 - r) * w + c) * 4; m[o] = (CITY_MUD[data[r * w + c]] || 0) * 255; m[o + 3] = 255; }
  const mask = new THREE.DataTexture(m, w, h, THREE.RGBAFormat);
  mask.magFilter = THREE.LinearFilter; mask.minFilter = THREE.LinearFilter; mask.needsUpdate = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    mudUniforms(sh); sh.uniforms.uMudMask = { value: mask };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uMud, uCrack, uDamp, uMudMask;' + MUD_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float mw = texture2D(uMudMask, vMapUv).r;
          if (mw > 0.01) diffuseColor.rgb = mix(diffuseColor.rgb, mudAt(vPW.xz, 1.) * vec3(1.02, .97, .9), mw); }`);
  };
  const key = mat.customProgramCacheKey?.() || '';
  mat.customProgramCacheKey = () => key + '|cityMudReal';
  return mat;
}
function slopeMudMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (sh) => {
    mudUniforms(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMP; attribute float aRill;\nvarying float vRill;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvMP = (modelMatrix * vec4(transformed, 1.0)).xyz; vRill = aRill;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMP; varying float vRill; uniform sampler2D uMud, uCrack, uDamp;' + MUD_GLSL)
      .replace('#include <map_fragment>', `
        vec3 g = mudAt(vMP.xz, 0.);
        // erosion rills running down the slope and darker shrub litter
        float rill = smoothstep(.83, .97, mNoise(vec2(vRill * .9, vMP.y * .3)));
        float litter = smoothstep(.5, .75, mFbm(vMP.xz * .35 + 9.));
        g *= 1. - rill * .35;
        g = mix(g, g * vec3(.62, .66, .48), litter * .5);
        diffuseColor.rgb *= g * 1.05;`);
  };
  mat.customProgramCacheKey = () => 'slopeMudReal';
  return mat;
}

// ---------------------------------------------------------------- build
export function buildCitySide(scene, W, { cws, index, land, terrain, allB, streets, streetCls, quality, stream, citySide }) {
  const R = rng(9051);
  const low = !!quality.low;
  const stats = {};
  // coarse occupancy of footprints (4 m cells) so trees and shrubs stay in the open
  const occ = new Set(), ok4 = (x, z) => Math.floor(x / 4) * 100003 + Math.floor(z / 4);
  for (const b of allB) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of b.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let x = Math.floor(x0 / 4) * 4; x <= x1 + 2; x += 4) for (let z = Math.floor(z0 / 4) * 4; z <= z1 + 2; z += 4) occ.add(ok4(x, z));
  }
  const onStreet = (x, z) => streetCls && streetCls(x, z, 1.2) >= 0;
  const built = (x, z) => occ.has(ok4(x, z)) || onStreet(x, z);
  const groundAt = (x, z) => terrain.at(x, z);
  const q = {};
  const onRoad = (x, z, pad) => { const r = index.query(x, z, 40, -1, q); return r && r.c.b[r.i] !== 1 ? Math.abs(r.u) < PARAPET + pad : r && Math.abs(r.u) < PARAPET + 2; };

  // ---------- city-side slope: wb (ci 1) outward side, embankment sections ----------
  const wb = cws[1], FOOT = PARAPET + 0.15 + EMB * 2;
  const slopeMat = slopeMudMaterial();
  const chunks = new Map();
  const chunk = (x, z) => { const k = Math.floor(x / 500) + ':' + Math.floor(z / 500); let c = chunks.get(k); if (!c) chunks.set(k, c = { P: [], N: [], Rl: [], I: [] }); return c; };
  const shrubSpots = [], treeSpots = [];
  const P = (i, u, y) => [wb.x[i] + wb.nx[i] * u, y, wb.z[i] + wb.nz[i] * u];
  for (let i = 0; i + 1 < wb.n; i++) {
    const j = i + 1;
    if (wb.b[i] === 1 || wb.b[j] === 1) continue;
    const c = chunk(wb.x[i], wb.z[i]), k0 = c.P.length / 3;
    const ACROSS = 6;
    for (const s of [i, j]) for (let a = 0; a <= ACROSS; a++) {
      const t = a / ACROSS, u = PARAPET + 0.15 + t * EMB * 2, y = -0.4 - t * (EMB - 0.1) + 0.06;
      const p = P(s, u, y); c.P.push(...p); c.N.push(wb.nx[s] * 0.45, 1, wb.nz[s] * 0.45); c.Rl.push(wb.s[s]);
    }
    // wind up-facing: (p+1 - p) x (qq - p) must have +y
    const ax = c.P[(k0 + 1) * 3] - c.P[k0 * 3], az = c.P[(k0 + 1) * 3 + 2] - c.P[k0 * 3 + 2];
    const bx = c.P[(k0 + ACROSS + 1) * 3] - c.P[k0 * 3], bz = c.P[(k0 + ACROSS + 1) * 3 + 2] - c.P[k0 * 3 + 2];
    const up = az * bx - ax * bz > 0;
    for (let a = 0; a < ACROSS; a++) { const p = k0 + a, qq = k0 + ACROSS + 1 + a; if (up) c.I.push(p, p + 1, qq, p + 1, qq + 1, qq); else c.I.push(p, qq, p + 1, p + 1, qq, qq + 1); }
    // shrubs and small trees on the slope, dense (the slope is planted and gone wild)
    const segL = wb.s[j] - wb.s[i];
    for (let t = 0; t < segL; t += 0.12 + R() * 0.25) {
      if (R() < 0.06) continue;
      const f = t / segL, a = R();
      const u = PARAPET + 0.6 + a * (EMB * 2 - 0.4), x = wb.x[i] + (wb.x[j] - wb.x[i]) * f + wb.nx[i] * u, z = wb.z[i] + (wb.z[j] - wb.z[i]) * f + wb.nz[i] * u;
      const y = -0.4 - (u - PARAPET - 0.15) / (EMB * 2) * (EMB - 0.1);
      shrubSpots.push([x, y - 0.15, z, 1.3 + R() * 2.2]);
      if (R() < 0.012 && a > 0.2) treeSpots.push([x, z, 0.4 + R() * 0.35, y - 0.2]);
    }
    // continuous tree row just beyond the slope foot, with a scrub hem
    for (let t = R() * 4; t < segL; t += 7 + R() * 6) {
      const f = t / segL, u = FOOT + 3 + R() * 4;
      const x = wb.x[i] + (wb.x[j] - wb.x[i]) * f + wb.nx[i] * u, z = wb.z[i] + (wb.z[j] - wb.z[i]) * f + wb.nz[i] * u;
      if (built(x, z) || land.classAt(x, z) === 1) continue;
      treeSpots.push([x, z, 0.8 + R() * 0.5]);
    }
    for (let t = R() * 2; t < segL; t += 1.5 + R() * 2.5) {
      const f = t / segL, u = FOOT - 0.5 + R() * 9;
      const x = wb.x[i] + (wb.x[j] - wb.x[i]) * f + wb.nx[i] * u, z = wb.z[i] + (wb.z[j] - wb.z[i]) * f + wb.nz[i] * u;
      if (built(x, z) || land.classAt(x, z) === 1) continue;
      shrubSpots.push([x, GROUND + 0.02, z, 0.9 + R() * 1.6]);
    }
  }
  for (const c of chunks.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(c.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(c.N, 3));
    g.setAttribute('aRill', new THREE.Float32BufferAttribute(c.Rl, 1));
    g.setIndex(c.I); g.computeBoundingSphere();
    // normals: (out*0.45, 1) normalised
    const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) { const v = new THREE.Vector3(nn.getX(i), nn.getY(i), nn.getZ(i)).normalize(); nn.setXYZ(i, v.x, v.y, v.z); }
    const m = new THREE.Mesh(g, slopeMat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.name = 'city slope mud';
    scene.add(m); stream.add(m, 2600);
  }

  // ---------- open ground and the gaps between houses (city side, up to ~700 m inland) ----------
  const frontRow = new Float32Array(Math.ceil(wb.len / 40) + 1).fill(260);
  for (const b of allB) {
    if (b.infill) continue;
    const [cx, cz] = [b.pts[0][0], b.pts[0][1]], r = index.query(cx, cz, 400, 1, q);
    if (r && r.u > 0) { const f = Math.floor(wb.s[r.i] / 40); frontRow[f] = Math.min(frontRow[f], r.d); }
  }
  const front = (i) => { const f = Math.floor(wb.s[i] / 40); return Math.min(frontRow[f], frontRow[Math.max(0, f - 1)], frontRow[Math.min(frontRow.length - 1, f + 1)]) - 6; };
  // lateral scan lines from the city-side slope foot inland, every ~9 m along the road
  for (let i = 0; i < wb.n; i += 2) {
    for (let u = FOOT + 2; u < 700; u += 9) {
      const jx = wb.x[i] + wb.nx[i] * u + (R() - 0.5) * 9, jz = wb.z[i] + wb.nz[i] * u + (R() - 0.5) * 9;
      const cls = land.classAt(jx, jz); if (cls === 1 || cls === 2) continue;
      if (built(jx, jz)) continue;
      if (u < 60) { const r = index.query(jx, jz, 30, -1, q); if (r && (r.ci === 0 || Math.abs(r.u) < FOOT)) continue; }   // other carriageway / its slope
      const nearB = built(jx + 5, jz) || built(jx - 5, jz) || built(jx, jz + 5) || built(jx, jz - 5);
      // the open belt in front of the houses is mud with plenty of trees; fewer in the packed mohalla
      const belt = u < (front(i) ?? 200);
      const pT = cls === 0 ? (belt ? 0.2 : nearB ? 0.07 : 0.04) : cls === 3 ? 0.14 : cls === 7 ? 0.1 : 0;
      if (R() < pT) treeSpots.push([jx, jz, 0.65 + R() * 0.7]);
      else if ((cls === 0 || cls === 3) && R() < (belt ? 0.4 : u < 260 ? 0.15 : 0.05)) shrubSpots.push([jx, groundAt(jx, jz) + 0.02, jz, 0.8 + R() * 1.5]);
    }
  }
  // under and beside the viaduct: scrub on the mud
  for (const c of cws) for (let i = 0; i < c.n; i += 2) {
    if (c.b[i] !== 1 || R() < 0.4) continue;
    const u = (R() - 0.3) * 40, x = c.x[i] + c.nx[i] * u, z = c.z[i] + c.nz[i] * u;
    if (built(x, z) || land.classAt(x, z) === 1) continue;
    shrubSpots.push([x, groundAt(x, z) + 0.02, z, 0.8 + R() * 1.3]);
  }

  // ---------- shrubs: crossed leaf cards, instanced per 500 m chunk ----------
  if (A.tree?.bush) {
    const planes = [0, 1, 2].map((k) => { const p = new THREE.PlaneGeometry(1.6, 0.8); p.translate(0, 0.4, 0); p.rotateY(k * Math.PI / 3); p.deleteAttribute('normal'); p.computeVertexNormals(); return p; });
    const g = merge(planes);
    { const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, nn.getX(i) * 0.3, 1, nn.getZ(i) * 0.3); }
    const m = new THREE.MeshStandardMaterial({ map: A.tree.bush, alphaTest: .33, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.9 });
    const byChunk = new Map();
    const keep = low ? shrubSpots.filter((_, i) => i % 2 === 0) : shrubSpots;
    for (const s of keep) { const k = Math.floor(s[0] / 500) + ':' + Math.floor(s[2] / 500); let a = byChunk.get(k); if (!a) byChunk.set(k, a = []); a.push(s); }
    const o = new THREE.Object3D(), cc = new THREE.Color();
    for (const list of byChunk.values()) {
      const im = new THREE.InstancedMesh(g, m, list.length);
      list.forEach(([x, y, z, s], i) => {
        o.position.set(x, y, z); o.scale.set(s, s * (0.7 + R() * 0.7), s); o.rotation.set(0, R() * 6, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
        im.setColorAt(i, cc.setHSL(0.14 + R() * 0.1, 0.2 + R() * 0.2, 0.62 + R() * 0.3));
      });
      im.computeBoundingSphere(); im.name = 'city shrubs';
      // streamed by the instances' bounds (Streamer.add would read the card geometry)
      const sp = im.boundingSphere;
      scene.add(im); stream.items.push({ mesh: im, range: low ? 500 : 800, c: sp.center, r: sp.radius });
    }
    stats.shrubs = keep.length;
  }

  stats.trees = treeSpots.length;
  return { treeSpots, stats, built };
}

// Landmarks and house colliders (needs W.addOBB, so it runs after the query section of index.js).
export function cityLandmarks(scene, W, { allB, index, land, terrain }) {
  const stats = {}, q = {};
  addGolghar(scene, W, GOLGHAR, terrain.at(GOLGHAR.x, GOLGHAR.z) + 0.045);
  gandhiMaidan(scene, W, land, terrain);
  let nObb = 0;
  for (const b of allB) {
    const [cx, cz] = centroid(b.pts), r = index.query(cx, cz, 160, -1, q);
    if (!r) continue;
    const o = minRect(b.pts); if (!o) continue;
    const ob = W.addOBB(o.x, o.z, o.hw, o.hl, o.yaw); ob.top = GROUND + b.h + 1; nObb++;
  }
  stats.obbs = nObb;
  return stats;
}

// minimum-area rectangle over the footprint's edge directions -> OBB for W.addOBB / circleOBB
function minRect(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.5) continue;
    const ax = (b[0] - a[0]) / L, az = (b[1] - a[1]) / L;
    let u0 = 1e9, u1 = -1e9, w0 = 1e9, w1 = -1e9;
    for (const p of pts) { const u = p[0] * ax + p[1] * az, w = -p[0] * az + p[1] * ax; u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
    const area = (u1 - u0) * (w1 - w0);
    if (!best || area < best.area) {
      const um = (u0 + u1) / 2, wm = (w0 + w1) / 2;
      // circleOBB: hl along (sin yaw, cos yaw), hw along (cos yaw, -sin yaw)
      best = { area, x: um * ax - wm * az, z: um * az + wm * ax, hl: (u1 - u0) / 2, hw: (w1 - w0) / 2, yaw: Math.atan2(ax, az) };
    }
  }
  return best;
}

// Gandhi Maidan: the big open ground. Its outline is traced from the land raster (park / pitch cells
// connected to the OSM point), then a low brick boundary wall with pillars, green railings and gates.
function gandhiMaidan(scene, W, land, terrain) {
  const C0 = { x: -300, z: 508 }, cell = land.cell;
  const cls = land.classAt(C0.x, C0.z); if (cls !== 4 && cls !== 5) return;
  const seen = new Set(), stack = [[0, 0]], rows = new Map();
  while (stack.length && seen.size < 12000) {
    const [i, j] = stack.pop(), k = i * 4096 + j; if (seen.has(k)) continue;
    const c = land.classAt(C0.x + i * cell, C0.z + j * cell); if (c !== 4 && c !== 5) continue;
    seen.add(k);
    const r = rows.get(i) || [1e9, -1e9]; r[0] = Math.min(r[0], j); r[1] = Math.max(r[1], j); rows.set(i, r);
    if (Math.abs(i) < 60 && Math.abs(j) < 60) stack.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  const is = [...rows.keys()].sort((a, b) => a - b); if (is.length < 8) return;
  // outline: west edge going north, east edge coming back (smoothed)
  const left = [], right = [];
  for (const i of is) { const [a, b] = rows.get(i); left.push([C0.x + i * cell, C0.z + (a - 0.5) * cell]); right.push([C0.x + i * cell, C0.z + (b + 0.5) * cell]); }
  const smooth = (l) => l.map((p, k) => { let s = 0, n = 0; for (let d = -3; d <= 3; d++) { const q = l[k + d]; if (q) { s += q[1]; n++; } } return [p[0], s / n]; });
  const ring = [...smooth(left), ...smooth(right).reverse()];
  const brick = [], rail = [], y0 = GROUND;
  const railMat = new THREE.MeshStandardMaterial({ map: grillTexture(), alphaTest: 0.45, side: THREE.DoubleSide, color: 0x2f5a3c, roughness: 0.6, metalness: 0.3 });
  const rp = [], rn = [], ru = [], ri = [];
  let gateAt = null;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], b = ring[(k + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.5) continue;
    const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, y = terrain.at(mx, mz);
    if (k % 14 === 7) { if (!gateAt) gateAt = { x: mx, z: mz, yaw }; continue; }   // openings / gates
    brick.push(paint(box(0.4, 0.75, L, mx, y + 0.37, mz, yaw), 0x9a6a50));
    brick.push(paint(box(0.6, 1.9, 0.6, a[0], y + 0.95, a[1]), 0xb8a58a));
    // railing panel on top of the low wall
    const nx = Math.cos(yaw), nz = -Math.sin(yaw), i0 = rp.length / 3;
    rp.push(a[0], y + 0.75, a[1], b[0], y + 0.75, b[1], b[0], y + 1.8, b[1], a[0], y + 1.8, a[1]);
    for (let q = 0; q < 4; q++) rn.push(nx, 0, nz);
    ru.push(0, 0, L / 1.0, 0, L / 1.0, 1, 0, 1); ri.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    W.addOBB(mx, mz, 0.25, L / 2, yaw);
  }
  const mas = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const m1 = new THREE.Mesh(merge(brick), mas); m1.receiveShadow = m1.castShadow = true; m1.name = 'Gandhi Maidan wall'; scene.add(m1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(rn, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2)); g.setIndex(ri);
  scene.add(new THREE.Mesh(g, railMat));
  if (gateAt) {   // name board at a gate
    const t = signTexture(['गांधी मैदान', 'GANDHI MAIDAN'], { hwy: true, w: 512, h: 160, bg: '#31574b', font: 'bold 52px "Kohinoor Devanagari", Arial, sans-serif' });
    const sg = new THREE.PlaneGeometry(5, 1.55); sg.rotateY(gateAt.yaw + Math.PI / 2); sg.translate(gateAt.x, terrain.at(gateAt.x, gateAt.z) + 3.2, gateAt.z);
    scene.add(new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: t, roughness: 0.75, side: THREE.DoubleSide })));
    const gp = [];
    for (const s of [-1, 1]) gp.push(paint(box(0.7, 4.2, 0.7, gateAt.x + Math.cos(gateAt.yaw) * 0 + Math.sin(gateAt.yaw) * s * 3, terrain.at(gateAt.x, gateAt.z) + 2.1, gateAt.z + Math.cos(gateAt.yaw) * s * 3), 0xc9b79a));
    scene.add(new THREE.Mesh(merge(gp), mas));
  }
}
