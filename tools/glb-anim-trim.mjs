// Keep only the skeleton nodes and the named animations of a GLB: node tools/glb-anim-trim.mjs in.glb out.glb Clip1,Clip2,...
import fs from 'fs';
const [inp, out, list] = process.argv.slice(2), keep = new Set(list.split(','));
const b = fs.readFileSync(inp), jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl).toString());
const binStart = 20 + jl + 8, bin = b.slice(binStart);
const anims = j.animations.filter((a) => keep.has(a.name));
const SZ = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, CB = { 5126: 4, 5123: 2, 5125: 4, 5121: 1, 5122: 2, 5120: 1 };
const chunks = [], views = [], accs = [], remap = new Map(); let off = 0;
const take = (ai) => {
  if (remap.has(ai)) return remap.get(ai);
  const a = j.accessors[ai], v = j.bufferViews[a.bufferView], es = SZ[a.type] * CB[a.componentType];
  const stride = v.byteStride || es, start = (v.byteOffset || 0) + (a.byteOffset || 0), data = Buffer.alloc(a.count * es);
  for (let i = 0; i < a.count; i++) bin.copy(data, i * es, start + i * stride, start + i * stride + es);
  const pad = (4 - (data.length % 4)) % 4; chunks.push(data, Buffer.alloc(pad));
  views.push({ buffer: 0, byteOffset: off, byteLength: data.length }); off += data.length + pad;
  const na = { ...a, bufferView: views.length - 1 }; delete na.byteOffset; accs.push(na);
  remap.set(ai, accs.length - 1); return accs.length - 1;
};
for (const a of anims) for (const s of a.samplers) { s.input = take(s.input); s.output = take(s.output); }
const nodes = j.nodes.map((n) => { const m = { ...n }; delete m.mesh; delete m.skin; return m; });
const outJ = { asset: j.asset, scene: j.scene || 0, scenes: j.scenes, nodes, animations: anims, accessors: accs, bufferViews: views, buffers: [{ byteLength: off }] };
let js = Buffer.from(JSON.stringify(outJ)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
const body = Buffer.concat(chunks), hdr = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
hdr.write('glTF', 0); hdr.writeUInt32LE(2, 4); hdr.writeUInt32LE(12 + 8 + js.length + 8 + body.length, 8);
jh.writeUInt32LE(js.length, 0); jh.write('JSON', 4); bh.writeUInt32LE(body.length, 0); bh.write('BIN\0', 4);
fs.writeFileSync(out, Buffer.concat([hdr, jh, js, bh, body]));
console.log(out, anims.map((a) => a.name).join(','), (12 + 16 + js.length + body.length) / 1e6 + ' MB');
