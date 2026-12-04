// list connected islands of bike parts: node tools/islands.mjs
import fs from 'fs';
const b = fs.readFileSync('assets/models/traffic.glb'); const len = b.readUInt32LE(12);
const j = JSON.parse(b.slice(20, 20 + len).toString()); const bin = b.slice(20 + len + 8);
const acc = (i) => { const a = j.accessors[i], bv = j.bufferViews[a.bufferView]; const off = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const C = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : Uint16Array; const n = a.count * ({ SCALAR: 1, VEC3: 3, VEC2: 2 }[a.type]);
  return new C(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + n * C.BYTES_PER_ELEMENT)); };
for (const n of j.nodes.filter((n) => /^body_Motorbike/.test(n.name))) {
  const m = j.meshes[n.mesh];
  m.primitives.forEach((p, pi) => {
    const pos = acc(p.attributes.POSITION), idx = acc(p.indices), N = pos.length / 3;
    // weld by position
    const key = new Map(), rep = new Int32Array(N);
    for (let i = 0; i < N; i++) { const k = pos.slice(i * 3, i * 3 + 3).map((v) => v.toFixed(4)).join(); if (!key.has(k)) key.set(k, i); rep[i] = key.get(k); }
    const par = Int32Array.from({ length: N }, (_, i) => i); const f = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
    for (let t = 0; t < idx.length; t += 3) { const a = f(rep[idx[t]]), b2 = f(rep[idx[t + 1]]), c = f(rep[idx[t + 2]]); par[b2] = a; par[f(c)] = a; }
    const isl = new Map();
    for (let i = 0; i < N; i++) { const r = f(rep[i]); let e = isl.get(r); if (!e) isl.set(r, e = { n: 0, mn: [1e9, 1e9, 1e9], mx: [-1e9, -1e9, -1e9] }); e.n++; for (let k = 0; k < 3; k++) { e.mn[k] = Math.min(e.mn[k], pos[i * 3 + k]); e.mx[k] = Math.max(e.mx[k], pos[i * 3 + k]); } }
    console.log(n.name, 'prim', pi, j.materials[p.material].name, 'islands', isl.size, 'node T', JSON.stringify(n.translation), JSON.stringify(n.rotation), JSON.stringify(n.scale));
    [...isl.values()].sort((a, b) => b.n - a.n).slice(0, 14).forEach((e) => console.log('   ', e.n, 'min', e.mn.map((v) => v.toFixed(2)).join(','), 'max', e.mx.map((v) => v.toFixed(2)).join(',')));
  });
}
