// Download the JP Ganga Path corridor from OpenStreetMap (Overpass API) into tools/osm/cache/.
//   node tools/osm/fetch.mjs            fetch every layer not cached yet
//   node tools/osm/fetch.mjs --force    refetch all
//   node tools/osm/fetch.mjs roads poi  fetch only these layers
// Then run `node tools/osm/build.mjs` to project and compact into assets/osm/.
// Data (c) OpenStreetMap contributors, ODbL 1.0. See CREDITS.md.
import fs from 'fs';
import path from 'path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const CACHE = path.join(HERE, 'cache');
fs.mkdirSync(CACHE, { recursive: true });
const ENDPOINTS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter'];
const UA = 'ganga-sim-dev/1.0';

// Corridor bbox (S,W,N,E): Digha Ghat (85.07E) to Kacchi Dargah (85.27E), Ganga to Ashok Rajpath.
export const BBOX = [25.555, 85.06, 25.668, 85.28];
const B = BBOX.join(',');

const LAYERS = {
  // both carriageways of the Ganga Path plus every motorway / link in the corridor
  roads: `way[highway][name~"Ganga Path|Marine Drive",i](${B});
          way[highway~"^motorway(_link)?$"](${B});`,
  // the real bridges at the two ends and the Atal Path flyover
  bridges: `way[name~"Setu|Atal Path|Sonpur",i](${B});
            way[bridge][railway](${B});
            way(id:1459741921,395991040,395991042,97952992,966783397,97953620,1272616217,1272616216,1272616214,1272616215);
            way[highway~"^(trunk|primary)(_link)?$"][bridge](${B});`,
  // the city street grid (drawn on the ground, gives the real block pattern)
  streets: `way[highway~"^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian)(_link)?$"](${B});`,
  // every building footprint (filtered by distance to the road in build.mjs)
  buildings: `way[building](${B}); relation[building](${B});`,
  // named shops, amenities, landmarks, ghats, places
  poi: `nwr[name][~"^(shop|amenity|tourism|leisure|historic|office|healthcare|craft|man_made|building)$"~"."](${B});
        nwr[name~"ghat",i](${B});
        node[place~"^(suburb|neighbourhood|quarter|locality|village|hamlet)$"](${B});`,
  // the Ganga itself is mapped as many closed water=river ways: fetch them unclipped
  river: `way[natural=water][water~"^(river|oxbow|canal)$"](${B}); way[waterway=riverbank](${B}); way[natural=sand](${B}); way[natural=wetland](${B});`,
  // river, sand bars, parks, maidans, institutional campuses
  land: `nwr[natural~"^(water|sand|wetland|beach|scrub|grassland)$"](${B});
         nwr[waterway=riverbank](${B});
         nwr[water=river](${B});
         nwr[leisure~"^(park|pitch|stadium|garden|playground)$"](${B});
         nwr[landuse~"^(grass|recreation_ground|cemetery|farmland|meadow|forest|orchard|village_green)$"](${B});
         nwr[amenity~"^(university|college|school|hospital)$"](${B});`,
};
const SPLIT = { buildings: 12, streets: 1, poi: 2, land: 1 };
const OUT = { river: 'geom', roads: 'geom', bridges: 'geom', streets: 'geom', buildings: 'geom', poi: 'center tags', land: `geom(${B})` };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function overpass(q) {
  let wait = 25000;
  for (let attempt = 0; attempt < 10; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(240000) });
      const text = await res.text();
      if (res.ok && text.trimStart().startsWith('{')) return text;
      console.warn(`  ${url} -> ${res.status} ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
    } catch (e) { console.warn(`  ${url} -> ${e.message}`); }
    console.warn(`  retry in ${wait / 1000}s`);
    await sleep(wait); wait = Math.min(wait * 2, 400000);
  }
  throw new Error('Overpass failed');
}

const args = process.argv.slice(2), force = args.includes('--force');
const want = args.filter((a) => !a.startsWith('--'));
for (const [name, body] of Object.entries(LAYERS)) {
  if (want.length && !want.includes(name)) continue;
  const file = path.join(CACHE, name + '.json');
  if (!force && fs.existsSync(file)) { console.log(`${name}: cached`); continue; }
  // big layers go in longitude strips (public servers time out on the whole corridor at once)
  const strips = SPLIT[name] || 1, t = Date.now(), seen = new Set(), elements = [];
  for (let k = 0; k < strips; k++) {
    const w = BBOX[1] + (BBOX[3] - BBOX[1]) * k / strips, e = BBOX[1] + (BBOX[3] - BBOX[1]) * (k + 1) / strips;
    const bb = [BBOX[0], w, BBOX[2], e].map((v) => +v.toFixed(5)).join(',');
    const q = `[out:json][timeout:180][maxsize:536870912];(${body.replaceAll(B, bb)});out ${OUT[name].replaceAll(B, bb)};`;
    const partFile = path.join(CACHE, `${name}.part${k}of${strips}.json`);
    let part;
    if (!force && fs.existsSync(partFile)) part = JSON.parse(fs.readFileSync(partFile, 'utf8'));
    else {
      console.log(`${name}: fetching ${k + 1}/${strips}…`);
      const text = await overpass(q); part = JSON.parse(text);
      if (strips > 1) fs.writeFileSync(partFile, text);
    }
    for (const el of part.elements) { const id = el.type + el.id; if (!seen.has(id)) { seen.add(id); elements.push(el); } }
    await sleep(3000);
  }
  const text = JSON.stringify({ version: 0.6, generator: 'tools/osm/fetch.mjs', osm3s: { copyright: 'The data included in this document is from www.openstreetmap.org. The data is made available under ODbL.' }, elements });
  fs.writeFileSync(file, text);
  console.log(`${name}: ${elements.length} elements, ${(text.length / 1e6).toFixed(1)} MB, ${((Date.now() - t) / 1000).toFixed(0)}s`);
}
