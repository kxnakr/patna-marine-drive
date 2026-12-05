import * as THREE from 'three';

// Geometry accumulator keyed by (tile, material). Quads get a flat normal and are wound to face `want`.
export class Batch {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
  get count() { return this.pos.length / 3; }
  vert(x, y, z, nx, ny, nz, u = 0, v = 0, c = null) {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.uv.push(u, v);
    if (c) this.col.push(c.r, c.g, c.b); else this.col.push(1, 1, 1);
    return this.pos.length / 3 - 1;
  }
  // p = [x,y,z] x4 in ring order; uv = [u,v] x4
  quad(a, b, c, d, want, uv = null, col = null) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz); if (L < 1e-9) return;
    nx /= L; ny /= L; nz /= L;
    let flip = false;
    if (want && nx * want[0] + ny * want[1] + nz * want[2] < 0) { nx = -nx; ny = -ny; nz = -nz; flip = true; }
    const P = [a, b, c, d], i0 = this.count;
    for (let k = 0; k < 4; k++) this.vert(P[k][0], P[k][1], P[k][2], nx, ny, nz, uv ? uv[k][0] : 0, uv ? uv[k][1] : 0, col);
    // (a,b,d) has normal u x v; three.js front faces are counter-clockwise, i.e. normal = (b-a)x(c-a)
    if (!flip) this.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    else this.idx.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// Map of tile -> material key -> Batch
export class Tiles {
  constructor(size) { this.size = size; this.map = new Map(); }
  key(x, z) { return Math.floor(x / this.size) + ':' + Math.floor(z / this.size); }
  get(x, z, mat) {
    const k = this.key(x, z); let t = this.map.get(k);
    if (!t) this.map.set(k, t = new Map());
    let b = t.get(mat); if (!b) t.set(mat, b = new Batch());
    return b;
  }
  // build meshes; returns [{ mesh, cx, cz }]
  meshes(materials, opts = {}) {
    const out = [];
    for (const [k, t] of this.map) for (const [mk, b] of t) {
      if (!b.count) continue;
      const m = new THREE.Mesh(b.geometry(), materials[mk]);
      m.castShadow = !!opts.shadow?.[mk]; m.receiveShadow = opts.receive !== false;
      m.matrixAutoUpdate = false; m.name = 'tile ' + k + ' ' + mk;
      out.push(m);
    }
    return out;
  }
}

// Distance streaming: show meshes whose bounding sphere is within `range` of the camera (frustum culling
// is left to three.js). Cheap enough to run every few frames.
// add(mesh, range, true) also dissolves the mesh's material over the last 200 m before `range` (the
// TILE_FADE define, read by the fog chunk in sky.js), so the tile is already invisible when it is switched.
// Only for materials that belong to streamed tiles of one range.
export class Streamer {
  constructor() { this.items = []; this.last = new THREE.Vector3(1e9, 0, 1e9); }
  add(mesh, range, dissolve = false) {
    const geometry = mesh.geometry, material = mesh.material;
    if (dissolve && material.defines?.TILE_FADE === undefined) { material.defines = { ...material.defines, TILE_FADE: range.toFixed(1) }; material.needsUpdate = true; }
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const { center: c, radius: r } = geometry.boundingSphere;
    this.items.push({ mesh, range, c, r });
  }
  update(cam, force = false) {
    if (!force && cam.distanceToSquared(this.last) < 100) return;
    this.last.copy(cam);
    for (const it of this.items) {
      const dx = it.c.x - cam.x, dz = it.c.z - cam.z, R = it.range + it.r;
      // a little slack on the way out, so a tile on the boundary does not flip with every small move
      const far = it.mesh.visible ? R + 25 : R;
      it.mesh.visible = dx * dx + dz * dz < far * far;
    }
  }
}
