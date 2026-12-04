// OSM building coverage in Patna is partial, so footprints are completed from the Microsoft
// Global ML Building Footprints (ODbL 1.0, https://github.com/microsoft/GlobalMLBuildingFootprints).
// Downloads the two quadkey tiles that cover the corridor and keeps the footprints inside BBOX:
//   node tools/osm/fetch-msb.mjs   ->  tools/osm/cache/msbuildings.json
// build.mjs merges them under the OSM buildings (an OSM footprint always wins where both exist).
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import readline from 'readline';
import { Readable } from 'stream';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const CACHE = path.join(HERE, 'cache');
fs.mkdirSync(CACHE, { recursive: true });
const UA = 'ganga-sim-dev/1.0';
const BBOX = [25.555, 85.06, 25.668, 85.28];
const LINKS = 'https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv';

function quadkey(lat, lon, z) {
  const x = (lon + 180) / 360, s = Math.sin(lat * Math.PI / 180), y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  const n = 2 ** z, tx = Math.floor(x * n), ty = Math.floor(y * n); let k = '';
  for (let i = z; i > 0; i--) { const m = 1 << (i - 1); k += ((tx & m) ? 1 : 0) + ((ty & m) ? 2 : 0); }
  return k;
}
const keys = new Set();
for (const lat of [BBOX[0], BBOX[2]]) for (let lon = BBOX[1]; lon <= BBOX[3] + 1e-9; lon += 0.02) keys.add(quadkey(lat, lon, 9));

const links = (await (await fetch(LINKS, { headers: { 'User-Agent': UA } })).text()).split('\n');
const urls = links.filter((l) => l.startsWith('India,') && keys.has(l.split(',')[1])).map((l) => l.split(',')[2]);
console.log('tiles', [...keys].join(' '), '->', urls.length, 'files');
const out = [];
for (const url of urls) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(url + ' ' + res.status);
  const rl = readline.createInterface({ input: Readable.fromWeb(res.body).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  let n = 0;
  for await (const line of rl) {
    if (!line.trim()) continue;
    let f; try { f = JSON.parse(line); } catch { continue; }
    const ring = f.geometry?.coordinates?.[0]; if (!ring) continue;
    const [lon, lat] = ring[0];
    if (lat < BBOX[0] || lat > BBOX[2] || lon < BBOX[1] || lon > BBOX[3]) continue;
    out.push({ h: f.properties?.height ?? -1, c: ring.map(([x, y]) => [+y.toFixed(7), +x.toFixed(7)]) });
    n++;
  }
  console.log(url.split('/').slice(-2, -1)[0], n, 'in bbox');
}
fs.writeFileSync(path.join(CACHE, 'msbuildings.json'), JSON.stringify({ source: 'Microsoft Global ML Building Footprints, ODbL 1.0', bbox: BBOX, buildings: out }));
console.log('msbuildings', out.length);
