// Shrinks what the game downloads without changing what it shows: node tools/assets/optimize.mjs [--dry]
//
//   models    geometry is Draco-compressed and embedded textures become WebP, capped at a size that
//             suits how close the camera gets (traffic cars 1024, enterable cars 2048, people 1024).
//             Node names, hierarchy and materials are left exactly as they are: the game finds wheels,
//             doors and seats by name.
//   textures  stand-alone JPEGs are re-encoded with mozjpeg at a visually lossless quality.
//
// Files are rewritten in place and only when the result is clearly smaller, so running it twice is safe.
// Needs `npm install` in tools/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco, textureCompress } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dry = process.argv.includes('--dry');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const mb = (bytes) => (bytes / 1e6).toFixed(2);
let before = 0, after = 0;
const record = (file, was, now, note = '') => { before += was; after += now; console.log(`${mb(was).padStart(7)} -> ${mb(now).padStart(6)}  ${path.relative(ROOT, file)} ${note}`); };

// ---------------------------------------------------------------- models
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(), 'draco3d.encoder': await draco3d.createEncoderModule(),
});
const textureLimit = (file) => (file.includes('/cars/hi/') ? 2048 : 1024);
for (const file of [...walk(path.join(ROOT, 'assets/models')), ...walk(path.join(ROOT, 'assets/generated'))].filter((f) => f.endsWith('.glb'))) {
  const was = fs.statSync(file).size;
  const document = await io.read(file), root = document.getRoot();
  if (root.listExtensionsUsed().some((e) => e.extensionName === 'KHR_draco_mesh_compression' || e.extensionName === 'EXT_meshopt_compression')) { record(file, was, was, '(already compressed)'); continue; }
  const limit = textureLimit(file);
  await document.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [limit, limit], quality: 84 }),
    draco({ method: 'edgebreaker', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeColor: 8, quantizeGeneric: 12 }),
  );
  const bytes = await io.writeBinary(document);
  if (bytes.byteLength > was * 0.9) { record(file, was, was, '(kept)'); continue; }
  if (!dry) fs.writeFileSync(file, bytes);
  record(file, was, bytes.byteLength);
}

// ---------------------------------------------------------------- textures
for (const file of [...walk(path.join(ROOT, 'assets/tex')), ...walk(path.join(ROOT, 'assets/generated'))].filter((f) => /\.jpe?g$/i.test(f))) {
  const was = fs.statSync(file).size;
  if (was < 60000) continue;
  // normal maps and packed occlusion/roughness/metal maps are data: keep every channel at full resolution
  const data = /(_nor|_n\.|normal|_arm)/i.test(path.basename(file));
  const bytes = await sharp(file).resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: data ? 86 : 80, mozjpeg: true, chromaSubsampling: data ? '4:4:4' : '4:2:0' }).toBuffer();
  if (bytes.byteLength > was * 0.85) continue;
  if (!dry) fs.writeFileSync(file, bytes);
  record(file, was, bytes.byteLength);
}
console.log(`total ${mb(before)} MB -> ${mb(after)} MB`);
