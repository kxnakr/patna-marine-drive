// Trees as camera-facing impostor cards (the same baked roadside tree as the compressed world):
// dense in parks and maidan edges, lines along city streets, scattered in fields and campuses.
import * as THREE from 'three';
import { A } from '../assets.js';
import { GROUND } from './data.js';
import { STREET_W } from './city.js';

// extra: [x, z, scale, y?] spots from the city side (slope, slope-foot row, gaps between houses);
// built(x, z): footprint occupancy so no tree grows out of a house
export function buildTrees({ land, streets, index, R, quality, extra = [], built = null }) {
  const T = A.tree; if (!T?.imp) return null;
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
      if (!index.query((ax + bx) / 2, (az + bz) / 2, 1500)) continue;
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
    for (const s of spots) { const q = index.query(s[0], s[1], 3000); s[4] = q ? q.d : 1e9; }
    spots.sort((a, b) => a[4] - b[4]); spots.length = cap | 0;
  }
  const card = new THREE.PlaneGeometry(T.half * 2, T.half * 2); card.translate(0, T.cy, 0);
  const im = new THREE.MeshStandardMaterial({ map: T.imp, alphaTest: .32, alphaToCoverage: true, side: THREE.FrontSide, roughness: 1, color: 0xc0c4b0 });
  im.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `
      vec3 transformed = vec3(position);
      #ifdef USE_INSTANCING
        vec3 ip = instanceMatrix[3].xyz; vec2 d = normalize(cameraPosition.xz - ip.xz + vec2(.00001));
        float ang = atan(d.x, d.y);
        float c = cos(ang), s = sin(ang);
        float sc = length(instanceMatrix[0].xyz);
        transformed = vec3(position.x * c, position.y, -position.x * s);
      #endif`).replace('#include <project_vertex>', `
        vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = vec4(ip + transformed * sc, 1.0);
        #endif
        mvPosition = viewMatrix * modelMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 0.3, 1.0);');
  };
  im.customProgramCacheKey = () => 'treeImpReal';
  const mesh = new THREE.InstancedMesh(card, im, spots.length);
  mesh.frustumCulled = false;
  const o = new THREE.Object3D();
  spots.forEach(([x, z, s, y], i) => { o.position.set(x, y ?? GROUND - 0.2, z); o.scale.setScalar(s * 1.25); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
  return { mesh, count: spots.length };
}
