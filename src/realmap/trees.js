// [rx-ground] Trees of the real map as neem / peepal / eucalyptus with full canopies.
// Source: Poly Haven jacaranda_tree (CC0; fine pinnate leaves like neem), processed in Blender:
//  - far: one camera-facing impostor card rendered from the full model (albedo x AO, cut-out leaves)
//  - near (the nearest dozen trees): the decimated trunk and limbs plus a canopy of leaf-cluster cards
//    (cards rendered from the model's own leaves, placed at its k-means leaf clusters, bent normals)
// Species are the same tree shaped and tinted: neem (dense, dark), peepal (broad, lighter), eucalyptus
// (tall, narrow, grey-green). Shrubs reuse the leaf-cluster cards as small domes.
import * as THREE from 'three';
import { GROUND } from './data.js';
import { STREET_W } from './city.js';
import { loader } from '../assets.js';

const ROOT = new URL('../../', import.meta.url).href;
// jacaranda frame (metres, trunk base at 0): impostor card side and centre offset, game scale
const IMP = 24.9, IMP_X = -1.38, BASE = 0.5;
// leaf clusters: [x, y, z, radius, nx, ny, nz]
const CLUSTERS = [[5.92,9.38,1.82,1.61,0.95,0.04,0.31],[3.02,11.26,-0.06,2.03,0.98,0.21,0.04],[-4.43,15.07,-3.08,0.91,-0.56,0.74,-0.38],[-7.8,14.02,-2.43,0.91,-0.79,0.57,-0.23],[-5,9.65,0.68,1.41,-0.98,-0.02,0.18],[-1.76,15.58,7.12,0.48,-0.15,0.69,0.71],[8.68,12.24,-1.89,0.65,0.9,0.4,-0.17],[8.37,12.48,-5.12,1.01,0.79,0.42,-0.45],[-0.88,14.79,7.91,0.81,-0.07,0.62,0.78],[4.7,13.63,-4.18,0.94,0.64,0.57,-0.52],[5.89,10.91,7.03,1.12,0.62,0.29,0.73],[7.07,13.34,0.68,0.56,0.85,0.52,0.1],[8.65,11.79,0.04,0.74,0.93,0.36,0.02],[-3.31,11.05,-1.93,1.65,-0.86,0.18,-0.48],[1.65,17.65,5.05,0.98,0.18,0.85,0.5],[-1.56,17.16,2.11,0.65,-0.17,0.94,0.28],[6.73,12.24,-6.76,0.96,0.67,0.4,-0.63],[-1.13,14.63,5.9,0.7,-0.11,0.66,0.74],[-9.12,15.46,2.43,0.78,-0.74,0.63,0.22],[3.94,6.7,5.6,0.64,0.57,-0.23,0.79],[-10.37,13.28,0.63,1.17,-0.88,0.48,0.07],[5.82,9.46,7.08,0.97,0.63,0.15,0.76],[7.27,12.95,-0.41,0.78,0.88,0.48,-0.03],[-0.08,10.88,7.83,0.76,0.02,0.27,0.96],[2.86,14.08,4.93,1.29,0.4,0.62,0.67],[-0.13,12.77,-6.26,1.38,0.01,0.48,-0.88],[-9.25,9.6,0.52,1.39,-0.98,0.16,0.08],[-7.29,10.13,-4.34,0.72,-0.85,0.19,-0.5],[-2.07,17.43,2.96,0.7,-0.21,0.91,0.35],[-3.88,13.84,4.1,1.21,-0.52,0.61,0.6],[-4.87,11.22,-5.51,1.26,-0.63,0.3,-0.72],[1.94,18.07,2.19,1.29,0.23,0.94,0.25],[-8.01,13.85,-4.17,0.69,-0.75,0.54,-0.38],[2.39,4.62,-4.16,1.55,0.43,-0.62,-0.66],[-7.11,15.76,-1.85,0.68,-0.69,0.71,-0.17],[-2.36,5.53,-5.79,1.2,-0.32,-0.43,-0.84],[3.2,10.85,-4.01,1.51,0.65,0.2,-0.73],[6.96,7.51,8.21,1.2,0.65,0.04,0.76],[-2.11,15.6,6.53,0.39,-0.19,0.7,0.69],[7.15,6.58,-2.43,1.36,0.94,-0.2,-0.29],[-7.42,14.05,1.49,1,-0.79,0.58,0.18],[3.51,9.75,3.77,1.62,0.68,0.04,0.73],[-2.64,5.99,3.72,1.28,-0.45,-0.53,0.72],[-9.88,15.28,3.45,0.87,-0.75,0.6,0.28],[-1.59,8.58,0.4,1.86,-0.58,-0.78,0.24],[-8.14,14.54,0.84,0.89,-0.79,0.6,0.1],[-0.93,13.4,4.17,1.43,-0.13,0.61,0.78],[-4.18,13.53,7.59,0.52,-0.39,0.51,0.77],[-6.31,15.01,-2.04,0.75,-0.7,0.68,-0.21],[5.93,14.43,-4.66,0.73,0.64,0.6,-0.47],[2.33,7.68,3,1.55,0.57,-0.41,0.71],[0.2,17.5,-1.04,0.62,0.05,0.99,-0.11],[-6.04,3.1,1.77,1.07,-0.77,-0.59,0.26],[-12.19,14.3,0.01,0.8,-0.85,0.52,0.01],[0.95,11.6,5.14,1.53,0.2,0.33,0.92],[-5.61,13.95,-6,1.13,-0.56,0.56,-0.61],[5.5,7,6.55,0.68,0.64,-0.1,0.76],[-1.57,9.43,-6.05,0.85,-0.23,0.03,-0.97],[-0.69,16,0.86,0.95,-0.08,0.98,0.18],[1.26,12.34,-3.98,1.11,0.32,0.46,-0.83],[1.29,15.31,3.43,1.4,0.22,0.82,0.53],[-0.32,16.54,-4.9,0.65,-0.01,0.84,-0.54],[-3.78,12.88,7.31,0.56,-0.38,0.47,0.8],[-6.46,11.64,-2.49,1.03,-0.88,0.34,-0.33],[0.74,13.97,-7.81,0.84,0.1,0.57,-0.82],[8.21,13.42,0.6,0.46,0.86,0.51,0.08],[7.41,11.92,-2.68,1.09,0.88,0.38,-0.29],[-7.13,8.23,-0.19,1.44,-1,-0.07,-0],[-3.26,16.14,-5.5,0.86,-0.32,0.76,-0.56],[9.67,12.5,-0.28,0.63,0.91,0.42,-0.01],[-1.5,10.69,2.94,1.56,-0.38,0.07,0.92],[-7.14,11.07,-0.01,1.25,-0.96,0.28,0.02]];

let texCache = null;
export function treeTextures() {
  if (texCache) return texCache;
  const tl = new THREE.TextureLoader();
  const T = (f) => { const t = tl.load(ROOT + 'assets/tex/trees/' + f); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  texCache = { imp: T('neem_imp.png'), cards: T('neem_cards.png') };
  return texCache;
}
// species: [share, xz scale, y scale, tint]
const SPECIES = [
  [0.58, 1, 1, new THREE.Color(0.86, 0.9, 0.8)],        // neem
  [0.27, 1.22, 0.92, new THREE.Color(0.9, 0.94, 0.78)],  // peepal
  [0.15, 0.5, 1.35, new THREE.Color(0.9, 0.95, 0.92)],   // eucalyptus
];
export function pickSpecies(r) { return r < SPECIES[0][0] ? 0 : r < SPECIES[0][0] + SPECIES[1][0] ? 1 : 2; }
export const speciesTint = (k) => SPECIES[k][3];

// camera-facing impostor material (non-uniform instance scale: x = width, y = height)
export function impostorMaterial(key, color = 0xffffff) {
  const im = new THREE.MeshStandardMaterial({ map: treeTextures().imp, alphaTest: 0.4, alphaToCoverage: true, roughness: 1, color });
  im.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `
      vec3 transformed = vec3(position);
      #ifdef USE_INSTANCING
        vec3 ip = instanceMatrix[3].xyz; vec2 dd = normalize(cameraPosition.xz - ip.xz + vec2(.00001));
        float ang = atan(dd.x, dd.y), c = cos(ang), s = sin(ang);
        float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
        transformed = vec3(position.x * c * sx, position.y * sy, -position.x * s * sx);
      #endif`).replace('#include <project_vertex>', `
        vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = vec4(ip + transformed, 1.0);
        #endif
        mvPosition = viewMatrix * modelMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`)
      // one normal for every card whatever its yaw: mostly up, leaning to the viewer, so a stand of trees is lit evenly
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <defaultnormal_vertex>', `
        #ifdef USE_INSTANCING
          vec2 nd = normalize(cameraPosition.xz - instanceMatrix[3].xz + vec2(.00001));
          vec3 transformedNormal = normalize((viewMatrix * vec4(nd.x * .4, .92, nd.y * .4, 0.)).xyz);
        #else
          vec3 transformedNormal = normalize(normalMatrix * objectNormal);
        #endif`);
  };
  im.customProgramCacheKey = () => 'neemImp' + key;
  return im;
}
export function impostorCard() {
  const card = new THREE.PlaneGeometry(IMP * BASE, IMP * BASE); card.translate(IMP_X * BASE, IMP * BASE / 2, 0);
  return card;
}
// matrix for a tree at (x, y, z), size s, species k (impostor and near model share it)
const _o = new THREE.Object3D();
export function treeMatrix(x, y, z, s, k, yaw) {
  const [, sxz, sy] = SPECIES[k];
  _o.position.set(x, y, z); _o.rotation.set(0, yaw, 0); _o.scale.set(s * sxz, s * sy, s * sxz); _o.updateMatrix();
  return _o.matrix.clone();
}

// canopy: two crossed cards per leaf cluster, facing out of the crown, normals bent round the crown
function canopyGeometry(clusters, scale, cardMin) {
  const P = [], N = [], U = [], I = [];
  let cx = 0, cy = 0, cz = 0; for (const c of clusters) { cx += c[0]; cy += c[1]; cz += c[2]; } cx /= clusters.length; cy /= clusters.length; cz /= clusters.length;
  const up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3(), sn = new THREE.Vector3();
  clusters.forEach((c, k) => {
    const [x, y, z, r, nx, ny, nz] = c, sz = Math.max(cardMin, r * 2.5) * scale;
    n.set(nx, ny, nz).normalize();
    for (let q = 0; q < 2; q++) {
      a.crossVectors(up, n); if (a.lengthSq() < 1e-3) a.set(1, 0, 0); a.normalize();
      if (q) a.applyAxisAngle(n, Math.PI / 2);
      b.crossVectors(n, a).normalize();
      if (q) b.lerp(up, 0.5).normalize();
      const base = P.length / 3, u0 = (k + q) % 2 ? 0.5 : 0;
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        v.set(x, y, z).multiplyScalar(scale).addScaledVector(a, s * sz / 2).addScaledVector(b, t * sz / 2);
        P.push(v.x, v.y, v.z);
        sn.set(v.x - cx * scale, (v.y - cy * scale) * 1.3, v.z - cz * scale).normalize().lerp(n, 0.35).normalize();
        N.push(sn.x, sn.y, sn.z);
        U.push(u0 + (s + 1) / 4, (t + 1) / 2);
      }
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I); g.computeBoundingSphere();
  return g;
}
const windU = { value: 0 };
// fade: instances carry a `fade` attribute (0..1) and dissolve in through a screen-door pattern
export function foliageMaterial(key, wind = 1, fade = false) {
  const m = new THREE.MeshStandardMaterial({ map: treeTextures().cards, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.92 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = windU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;' + (fade ? '\nattribute float fade; varying float vFade;' : ''))
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 wp0 = instanceMatrix[3].xyz;
        #else
          vec3 wp0 = vec3(0.);
        #endif
        float sway = sin(uWind * 1.3 + wp0.x * .21 + position.y * .35) * .5 + sin(uWind * 2.9 + wp0.z * .17 + position.x) * .25;
        transformed.xz += vec2(.7, .5) * sway * .012 * ${wind.toFixed(2)} * max(position.y, 0.);${fade ? '\n        vFade = fade;' : ''}`);
    // leaf cards: keep the bent crown normals on both faces
    // light passes through a crown: the normal leans toward the sun so the far side is dim, not black
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);\n#if NUM_DIR_LIGHTS > 0\nnormal = normalize(normal + directionalLights[0].direction * .8);\n#endif');
    if (fade) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;')
      .replace('#include <map_fragment>', 'if (vFade < 1. && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > vFade) discard;\n#include <map_fragment>');
  };
  m.customProgramCacheKey = () => 'neemLeaf' + key + (fade ? 'F' : '');
  return m;
}
export function shrubGeometry(R) {
  // a small dome of leaf-cluster cards (about 1 m across before instance scaling)
  const cl = [];
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2 + R() * 0.6, e = k === 5 ? 1.2 : 0.35 + R() * 0.4;
    cl.push([Math.cos(a) * 0.32 * Math.cos(e), 0.3 + Math.sin(e) * 0.25, Math.sin(a) * 0.32 * Math.cos(e), 0.25, Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]);
  }
  return canopyGeometry(cl, 1, 0.75);
}
export const tickFoliage = (t) => { windU.value = t; };

let woodP = null;
function loadWood() {
  if (!woodP) woodP = loader.loadAsync(ROOT + 'assets/models/neem_wood.glb').then((g) => {
    const parts = [];
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => { if (o.isMesh) { const geo = o.geometry.clone().applyMatrix4(o.matrixWorld); geo.scale(BASE, BASE, BASE); o.material.side = THREE.FrontSide; parts.push({ geo, mat: o.material }); } });
    return parts;
  }).catch((e) => { console.warn('[trees] wood', e); return []; });
  return woodP;
}

export function preloadTrees() {
  treeTextures();
  loadWood();
}

// extra: [x, z, scale, y?] spots from the city side (slope, slope-foot row, gaps between houses);
// built(x, z): footprint occupancy so no tree grows out of a house
export function buildTrees({ land, streets, index, R, quality, extra = [], built = null }) {
  const spots = [];
  const max = quality.low ? 9000 : 26000;
  const ok = (x, z) => { const q = index.query(x, z, 26); return !q && !(built && built(x, z)); };
  // land classes: parks and wild scrub get trees on a jittered grid; maidans (pitch) only round the edge
  const step = 22;
  for (let x = land.x0; x < land.x1; x += step) for (let z = land.z0; z < land.z1; z += step) {
    const jx = x + R() * step, jz = z + R() * step, c = land.classAt(jx, jz);
    const p = c === 4 ? 0.55 : c === 3 ? 0.18 : c === 6 ? 0.05 : c === 7 ? 0.22 : c === 8 ? 0.35 : c === 5 ? (land.classAt(jx + 30, jz) !== 5 || land.classAt(jx - 30, jz) !== 5 || land.classAt(jx, jz + 30) !== 5 || land.classAt(jx, jz - 30) !== 5 ? 0.5 : 0) : 0;
    if (p && R() < p && ok(jx, jz)) spots.push([jx, jz, 0.8 + R() * 0.6]);
  }
  // street trees (neem, peepal, ashoka lines) on bigger roads
  for (const s of streets) {
    if (s.cls > 3) continue;
    const off = STREET_W[s.cls] / 2 + 0.6;
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
      if (index.about((ax + bx) / 2, (az + bz) / 2) > 1500) continue;
      for (let t = R() * 20; t < L; t += 14 + R() * 26) {
        if (R() < 0.45) continue;
        const side = R() < 0.5 ? 1 : -1, x = ax + (bx - ax) * t / L - (bz - az) / L * off * side, z = az + (bz - az) * t / L + (bx - ax) / L * off * side;
        if (ok(x, z) && land.classAt(x, z) !== 1) spots.push([x, z, 0.75 + R() * 0.5]);
      }
    }
  }
  for (const e of extra) spots.push(e);
  // trim (keep the nearest-to-road first so the corridor is always dressed)
  const cap = max + extra.length * (quality.low ? 0.5 : 1);
  if (spots.length > cap) {
    for (const s of spots) s[4] = index.about(s[0], s[1]);
    spots.sort((a, b) => a[4] - b[4]); spots.length = cap | 0;
  }
  // ---------- far: impostor cards ----------
  const n = spots.length;
  const mesh = new THREE.InstancedMesh(impostorCard(), impostorMaterial('real', 0xc2cca8), n);
  mesh.frustumCulled = false; mesh.name = 'tree impostors';
  const M = [], tint = [], cc = new THREE.Color();
  spots.forEach(([x, z, s, y], i) => {
    const k = pickSpecies(R());
    const m = treeMatrix(x, y ?? GROUND - 0.2, z, s, k, R() * 6.283); M.push(m); mesh.setMatrixAt(i, m);
    cc.copy(SPECIES[k][3]).multiplyScalar(0.86 + R() * 0.22); tint.push(cc.clone()); mesh.setColorAt(i, cc);
  });
  // ---------- near: real trunk and limbs + leaf-cluster canopy for the K nearest trees ----------
  const K = quality.low ? 4 : quality.ultra ? 20 : 14, NEAR = 90;
  const group = new THREE.Group(); group.name = 'near trees';
  const canopy = new THREE.InstancedMesh(canopyGeometry(CLUSTERS, BASE, 2.6), foliageMaterial('tree', 1, true), K);
  const fade = new THREE.InstancedBufferAttribute(new Float32Array(K).fill(1), 1); fade.setUsage(THREE.DynamicDrawUsage);
  canopy.geometry.setAttribute('fade', fade);
  canopy.count = 0; canopy.castShadow = true; canopy.receiveShadow = false; canopy.frustumCulled = false;
  canopy.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: treeTextures().cards, alphaTest: 0.45 });
  group.add(canopy);
  let wood = [], last = null, lastF = [1e9, 1e9];
  loadWood().then((parts) => {
    wood = parts.map((p) => { const m = new THREE.InstancedMesh(p.geo, p.mat, K); m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; group.add(m); return m; });
    lastF = [1e9, 1e9];
  });
  // 50 m buckets for the nearest search
  const B = new Map(), bk = (x, z) => Math.floor(x / 50) * 100003 + Math.floor(z / 50);
  spots.forEach(([x, z], i) => { const k = bk(x, z); let a = B.get(k); if (!a) B.set(k, a = []); a.push(i); });
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  // A tree that becomes one of the nearest gets a real canopy that dissolves in over its impostor card;
  // the card is removed once the canopy is solid. Only the instances that change are uploaded.
  const born = new Map(), carded = new Set();
  const card = (i, matrix) => { mesh.setMatrixAt(i, matrix); mesh.instanceMatrix.addUpdateRange(i * 16, 16); mesh.instanceMatrix.needsUpdate = true; };
  const focus = (fx, fz) => {
    const now = performance.now() / 1000;
    windU.value = now;
    if (last) {
      let changed = false;
      last.forEach((i, j) => {
        const f = Math.min(1, (now - born.get(i)) / 0.5);
        if (fade.array[j] !== f) { fade.array[j] = f; changed = true; }
        if (f >= 1 && !carded.has(i)) { carded.add(i); card(i, zero); }
      });
      if (changed) fade.needsUpdate = true;
    }
    const moved = Math.hypot(fx - lastF[0], fz - lastF[1]);
    if (moved < 5) return;
    const arrived = !last || moved > 120;   // the start, a respawn, fast travel: nothing to dissolve from
    lastF = [fx, fz];
    const cand = [];
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const i of B.get(bk(fx + a * 50, fz + b * 50)) || []) {
      const e = M[i].elements, d = Math.hypot(e[12] - fx, e[14] - fz); if (d < NEAR) cand.push([d - (born.has(i) ? 8 : 0), i]);
    }
    cand.sort((p, q) => p[0] - q[0]);
    const next = cand.slice(0, K).map((c) => c[1]);
    for (const i of last || []) if (!next.includes(i)) { born.delete(i); if (carded.delete(i)) card(i, M[i]); }
    for (const i of next) if (!born.has(i)) born.set(i, arrived ? -1e9 : now);
    last = next;
    last.forEach((i, j) => {
      canopy.setMatrixAt(j, M[i]); canopy.setColorAt(j, tint[i]);
      fade.array[j] = Math.min(1, (now - born.get(i)) / 0.5);
      for (const w of wood) w.setMatrixAt(j, M[i]);
    });
    fade.needsUpdate = true;
    canopy.count = last.length; canopy.instanceMatrix.needsUpdate = true; if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
    for (const w of wood) { w.count = last.length; w.instanceMatrix.needsUpdate = true; }
  };
  return { mesh, group, count: n, focus };
}
