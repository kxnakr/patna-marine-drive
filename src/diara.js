// Life on the diara (the sandy floodplain between the embankment and the Ganga), as seen from the satellite:
// vegetable plots in long strips with bamboo fences and a farmer's hut, and shallow wetland ponds with reeds.
import * as THREE from 'three';
import * as C from './config.js';
import { box, paint, merge, rng } from './geo.js';
import { A } from './assets.js';

const R = rng(9090);
const rr = (a, b) => a + R() * (b - a);

export function buildDiara(scene, W) {
  const gy = (x, z) => W.groundAt(x, z);
  const X0 = C.SLOPE_R + 46, X1 = C.WATER_X - 14;
  const PLOTS = [[-470, -170], [640, 820], [980, 1240], [-1300, -1060]];
  const PONDS = [[-950, 0.45], [-880, 0.7], [120, 0.5], [210, 0.62], [1320, 0.55]];

  // ---------- vegetable plots: furrowed strips (crop rows / soil), fenced, with a hut ----------
  const soil = [], crops = [], fence = [], huts = [];
  for (const [za, zb] of PLOTS) {
    for (let z = za; z < zb;) {
      const w = rr(14, 30), xa = X0 + rr(-4, 8), xb = X1 - rr(0, 30);
      // strip surface: rows run along x (toward the river), alternating crop green and wet soil
      const g = new THREE.PlaneGeometry(xb - xa, w, Math.ceil((xb - xa) / 6), Math.ceil(w / 0.8)); g.rotateX(-Math.PI / 2);
      const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
      const kind = R(), base = kind < 0.35 ? 0x3f6a2a : kind < 0.7 ? 0x5a7a30 : 0x6b8a3a;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) + (xa + xb) / 2, zz = p.getZ(i) + z + w / 2;
        p.setXYZ(i, x, gy(x, zz) + 0.04, zz);
        const row = Math.floor((zz - z) / 0.8) % 2;
        c.set(row ? base : 0x6e5a40).multiplyScalar(0.85 + Math.sin(x * 0.07 + zz * 0.3) * 0.08);
        col.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.deleteAttribute('uv'); g.computeVertexNormals();
      soil.push(g);
      // crop clumps on the green rows (parwal / pumpkin vines, low leafy mounds)
      for (let k = 0; k < (xb - xa) * w / 9; k++) {
        const x = rr(xa + 1, xb - 1), r0 = Math.floor(rr(0, w / 0.8)), zz = z + r0 * 0.8 + (r0 % 2 ? 0.4 : 1.2);
        if (zz > z + w - 0.4) continue;
        crops.push([x, gy(x, zz), zz, rr(0.5, 1.0), base]);
      }
      // bamboo fence along the plot edge facing the embankment + a gap
      for (let zz = z + 0.5; zz < z + w - 0.5; zz += 2.4) if (R() < 0.85) {
        const y = gy(xa - 0.6, zz);
        fence.push(paint(box(0.08, 1.2, 0.08, xa - 0.6, y + 0.6, zz), 0x8a7650), paint(box(0.05, 0.05, 2.4, xa - 0.6, y + 0.95, zz + 1.2), 0x9c875c), paint(box(0.05, 0.05, 2.4, xa - 0.6, y + 0.45, zz + 1.2), 0x9c875c));
      }
      z += w + rr(2, 6);
    }
    // a farmer's hut (mud walls, thatch) at the plot's embankment end
    const hx = X0 - 10, hz = (za + zb) / 2 + rr(-30, 30), y = gy(hx, hz);
    huts.push(paint(box(3.6, 2.0, 4.6, hx, y + 1.0, hz), 0x9a7b5a));
    const roof = new THREE.ConeGeometry(3.7, 1.8, 4, 1); roof.rotateY(Math.PI / 4); roof.scale(1, 1, 1.25); roof.translate(hx, y + 2.9, hz); huts.push(paint(roof, 0xb79a5c));
    huts.push(paint(box(0.05, 1.5, 0.9, hx - 1.82, y + 0.8, hz), 0x2a2018));
    for (let k = 0; k < 4; k++) huts.push(paint(box(0.1, 2.3, 0.1, hx - 3.2, y + 1.15, hz - 1.5 + k), 0x7a6040));  // drying rack posts
    huts.push(paint(box(0.06, 0.06, 3.2, hx - 3.2, y + 2.2, hz), 0x7a6040));
  }
  const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  if (soil.length) scene.add(Object.assign(new THREE.Mesh(merge(soil), vc), { receiveShadow: true }));
  if (fence.length || huts.length) { const m = new THREE.Mesh(merge([...fence, ...huts]), vc); m.castShadow = m.receiveShadow = true; scene.add(m); }
  // crop clumps: crossed leaf cards (same leaf texture as the median shrubs), instanced
  {
    const planes = [0, 1].map((k) => { const q = new THREE.PlaneGeometry(1.1, 0.55); q.translate(0, 0.26, 0); q.rotateY(k * Math.PI / 2); return q; });
    const g = merge(planes.map((q) => { q.deleteAttribute('normal'); q.computeVertexNormals(); return q; }));
    { const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, nn.getX(i) * 0.3, 1, nn.getZ(i) * 0.3); }
    const m = new THREE.MeshStandardMaterial({ map: A.tree.bush, alphaTest: .33, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.9 });
    const im = new THREE.InstancedMesh(g, m, crops.length), o = new THREE.Object3D(), c = new THREE.Color();
    crops.forEach(([x, y, z, s, base], i) => {
      o.position.set(x, y, z); o.rotation.set(0, R() * 6, 0); o.scale.set(s, s * rr(0.6, 1.0), s); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      im.setColorAt(i, c.set(base).lerp(new THREE.Color(0xffffff), 0.45));
    });
    im.castShadow = true; scene.add(im);
  }

  // ---------- wetland ponds: irregular shallow water with reeds ----------
  const ponds = [], reeds = [];
  for (const [pz, fx] of PONDS) {
    const px = X0 + (X1 - X0) * fx, rx = rr(14, 26), rz = rr(20, 42), seg = 40;
    const shape = [];
    for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2, k = 1 + Math.sin(a * 3 + pz) * 0.12 + Math.sin(a * 5 + px) * 0.07; shape.push([Math.cos(a) * rx * k, Math.sin(a) * rz * k]); }
    let ymin = -1e9; for (const [dx, dz] of shape) for (const f of [0.3, 0.6, 1]) ymin = Math.max(ymin, gy(px + dx * f, pz + dz * f)); ymin = Math.max(ymin, gy(px, pz)) + 0.02;
    const pos = [px, ymin + 0.02, pz];
    for (const [dx, dz] of shape) pos.push(px + dx, ymin + 0.02, pz + dz);
    const idx = []; for (let i = 0; i < seg; i++) idx.push(0, 1 + ((i + 1) % seg), 1 + i);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    ponds.push(g.toNonIndexed());
    // muddy rim, slightly darker sand, so the pond sits in the ground
    const rim = []; for (let i = 0; i < seg; i++) { const [dx, dz] = shape[i]; rim.push(px + dx * 1.18, gy(px + dx * 1.18, pz + dz * 1.18) + 0.03, pz + dz * 1.18); }
    const rp = [], ri = [];
    for (let i = 0; i < seg; i++) { const [dx, dz] = shape[i]; rp.push(px + dx, ymin + 0.025, pz + dz, rim[i * 3], rim[i * 3 + 1], rim[i * 3 + 2]); }
    for (let i = 0; i < seg; i++) { const a = i * 2, b = ((i + 1) % seg) * 2; ri.push(a, a + 1, b + 1, a, b + 1, b); }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setIndex(ri); rg.computeVertexNormals();
    scene.add(Object.assign(new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: 0x5c5040, roughness: 1, side: THREE.DoubleSide })), { receiveShadow: true }));
    for (let k = 0; k < 140; k++) {
      const a = R() * Math.PI * 2, f = rr(0.85, 1.25), x = px + Math.cos(a) * rx * f, z = pz + Math.sin(a) * rz * f;
      reeds.push([x, gy(x, z), z]);
    }
  }
  if (ponds.length) {
    // floodplain ponds are silty and green-brown; a mirror finish turned them into white sky patches from above
    const wm = new THREE.MeshStandardMaterial({ color: 0x1f2a22, roughness: 0.32, metalness: 0, envMapIntensity: 0.55 });
    if (W.water) wm.normalMap = W.water.normalMap;
    scene.add(new THREE.Mesh(merge(ponds), wm));
  }
  if (reeds.length) {
    const blade = merge([0, 1, 2].map((k) => { const q = new THREE.PlaneGeometry(0.9, 1.7); q.translate(0, 0.85, 0); q.rotateY(k * Math.PI / 3); return q; }));
    const m = new THREE.MeshStandardMaterial({ map: A.tree.bush, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, color: 0xb8c080 });
    const im = new THREE.InstancedMesh(blade, m, reeds.length), o = new THREE.Object3D();
    reeds.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.rotation.set(0, R() * 6, 0); const s = rr(1.1, 1.9); o.scale.set(s, s * rr(0.9, 1.4), s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.castShadow = true; scene.add(im);
  }
}
