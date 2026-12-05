// Real-scale JP Ganga Path world (?map=real). Built from OpenStreetMap (assets/osm/, see tools/osm/).
// Returns the same interface as world.js buildWorld so player.js / main.js work unchanged:
//   addOBB, near, grid, obbs, circles, parked, lampPos, stallSpots, deckAt, heightAt, groundAt,
//   setNight, setLight, update, treeFocus, updateScenery
// plus real-map extras: bounds, offRoad, zoneAt, spawn, resetPose, drawMinimap, lanePaths, osm.
import { WET_MASK } from '../screen-effects.js';
import * as THREE from 'three';
import { A, pbrTop } from '../assets.js';
import { Avatar } from '../people.js';
import * as TX from '../tex.js';
import { rng } from '../geo.js';
import { waveMaterial } from '../env/city-life.js';
import { loadOSM, Carriageway, RoadIndex, Land, EMB, GROUND, CW_IN, CW_OUT, PARAPET, LANES, ring } from './data.js';
import { Tiles, Streamer } from './batch.js';
import { buildRoad, mainRoadOpenings, buildRoadPiers, buildLamps, buildParapets, buildMedianShrubs, roadStudPoints } from './road.js';
import * as RX from './road-look.js';   // [rx-road]
import { buildRealBridges } from './bridges-real.js';   // real-roads
import { decodeBuildings, decodeStreets, buildStreets, buildStreetSurface, infill, buildBuildings, buildTanks, placeSigns, buildSignMeshes, SpatialGrid, shopTextures } from './city.js';
import { Terrain, landTexture, buildWater, buildGhats, ghatHeight, terrainMaterial, terrainGrass } from './terrain.js';
import { groundSet, soilMaterial, soilGrass, stoneTextures } from '../ground-pbr.js';   // [rx-ground]
import { buildGroundDetail } from './ground-detail.js';   // [rx-ground]
import { WATER_Y } from './data.js';   // [rx-ground]
import { buildLanePaths } from './lanes.js';
import { buildTrees, preloadTrees } from './trees.js';
import { rippleTexture } from '../river.js';
import { naavMaterial } from '../patna.js';
import { roadPatina } from '../scene-detail.js';
import { buildLinks, roundaboutIslands } from './links.js';
import { realHouses } from './houses.js';                                         // real-city
import { facadePatch } from '../house-pbr.js';                                    // rx-houses
import { prepareCity, buildCitySide, cityLandmarks } from './cityside.js';   // real-city
import { ghatSites, riverRoadOptions, buildRiverside } from './riverside.js';   // [real-river]

const MEDIAN_MAX = 14;

export function loadRealMap() {
  preloadTrees();
  stoneTextures();
  rippleTexture();
  naavMaterial();
  return loadOSM();
}

export async function buildRealWorld(scene, quality = {}, opts = {}) {
  const wet = { value: 0 };
  const t0 = performance.now();
  // The build takes seconds. Between phases it reports where it is and lets the page draw, so the
  // loading screen moves instead of freezing.
  const phases = [];
  const stage = async (label) => {
    phases.push([label, Math.round(performance.now() - t0)]);
    opts.progress?.(label, phases.length - 1);
    await new Promise(resolve => setTimeout(resolve, 0));
  };
  const osm = opts.osm || await loadOSM();
  const R = rng(20251204);
  const W = { real: true, osm, obbs: [], grid: new Map(), circles: [], parked: [], nightSet: [], tick: [], lampPos: [], stallSpots: [], vendorSteam: [] };
  W.setWetness = amount => { wet.value = W.wetness = amount; };
  const onNight = (f) => W.nightSet.push(f);
  const add = (m) => { scene.add(m); return m; };
  const stream = new Streamer();
  const stats = W.stats = {};

  await stage('Reading the map');
  // ---------- road model ----------
  const eb = new Carriageway(osm.road.eb, 1), wb = new Carriageway(osm.road.wb, -1);
  const cws = [eb, wb];
  // The map joins the viaduct to surface streets at Didarganj. Feather the descent
  // into the last span so the full vertical change does not happen in the junction.
  if (osm.road.links.some(l => l.id === 1393755917) && osm.road.links.some(l => l.id === 1393755918)) {
    eb.terminalGrade(true, -4.8, 160);
    wb.terminalGrade(false, -4.8, 160);
  }
  const index = new RoadIndex(cws);
  eb.pair(wb, index); wb.pair(eb, index);
  W.cws = cws; W.index = index;
  let xr = [1e9, -1e9], zr = [1e9, -1e9];
  for (const c of cws) for (let i = 0; i < c.n; i++) { xr[0] = Math.min(xr[0], c.x[i]); xr[1] = Math.max(xr[1], c.x[i]); zr[0] = Math.min(zr[0], c.z[i]); zr[1] = Math.max(zr[1], c.z[i]); }
  index.xRange = [xr[0] - 700, xr[1] + 700]; index.zRange = [zr[0] - 700, zr[1] + 700];
  // the river side is +x of the eastbound carriageway's outward normal
  const citySide = (q) => (q.ci === 0 ? 1 : -1) * Math.sign(q.u) < 0;

  // ---------- materials ----------
  // [rx-road] photo-real asphalt / concrete / median earth (src/realmap/road-look.js)
  const roadMat = RX.asphaltLook({ mode: 'gp', wet, low: quality.low });
  const concMat = RX.concreteLook();
  const medianMat = RX.medianLook();
  // [/rx-road]
  const slopeMat = soilMaterial({ grass: 1.6, damp: 0.3, key: 'roadSlope' });   // [rx-ground] embankment earth: PBR splat soil + dry grass
  const facade = TX.facadeTextures();
  const bldMat = new THREE.MeshStandardMaterial({ map: facade.map, vertexColors: true, roughness: 0.92, emissive: 0xffffff, emissiveMap: facade.emissive, emissiveIntensity: 0 });
  facadePatch(bldMat, 'far', { ground: GROUND, storey: 3.2, plinth: 0, low: !!quality.low });   // rx-houses: plaster scan + weathering on the far LOD
  onNight((n) => { bldMat.emissiveIntensity = n * 1.5; }); waveMaterial(bldMat);   // env-life: windows light up one by one
  // [rx-road] wetness is handled inside asphaltLook (roadPatina no longer applied to the Ganga Path)
  const streetMat = pbrTop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), A.tex.asphalt, 5, { k: 0.75, nor: 0.4, rough: 0.8, last: WET_MASK });
  const ghatMat = pbrTop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), A.tex.concrete, 2, { k: 0.5, nor: 0.5 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xfff0dc, emissiveIntensity: 0 });
  onNight((n) => { headMat.emissiveIntensity = 0.2 + n * 15; }); waveMaterial(headMat);   // env-life: lamp-by-lamp switch-on

  // ---------- road ----------
  const riverSites = ghatSites(osm.poi.ghats, eb);   // [real-river] ghats on the river side
  const riverOpt = riverRoadOptions(riverSites);
  await stage('Shaping the riverbank');
  // ---------- terrain + water ----------
  const land = new Land(osm.land);
  const terrain = new Terrain(land, 20);
  // [real-river] floodplain, diara, channel bed, embankment pitching, ghats, kans, boats (src/realmap/riverside.js)
  const river = W.river = buildRiverside(scene, { land, terrain, eb, sites: riverSites, stream, quality });
  const groundMat = terrainMaterial(land);   // [rx-ground] PBR splat ground on the land classes (terrain.js)
  const jpLanding = (x, z) => osm.jpRail?.length && x > 4200 && z > -6100 && z < 300;
  const keepTile = (x, z) => jpLanding(x, z) || index.about(x, z) < 3200;
  const groundMeshes = terrain.meshes(groundMat, 1000, keepTile, river.skipCell);
  for (const m of groundMeshes) {
    const { x, z } = m.geometry.boundingSphere.center;
    add(m); stream.add(m, jpLanding(x, z) ? 5600 : 3200);
  }
  const water = buildWater(osm.land, A.tex.roadside.waterNormal, opts.sky, river.model);   // [rx-water] depth from the river grid
  add(water.mesh);
  W.water = water.mesh.material;

  await stage('Raising the city');
  // ---------- city ----------
  const streets = decodeStreets(osm.streets, new Set(osm.road.links.map(link => link.streetKey).filter(Boolean)));
  // Microsoft detections inside the river polygon are boats / sand-bar huts that fall in the water: drop them
  // [int] and the footprints on the river side of the road (floodplain, sand, water: real-river's region R), only
  // along the road itself so the far bank and the old city past the road ends keep theirs
  const rq = {}, landSide = (b) => {
    let cx = 0, cz = 0; for (const [x, z] of b.pts) { cx += x; cz += z; } cx /= b.pts.length; cz /= b.pts.length;
    if (!river.model.inR(cx, cz)) return true;
    const r = index.query(cx, cz, 800, 0, rq);
    return !(r && r.i > 2 && r.i < eb.n - 3 && r.u > CW_OUT);
  };
  const osmB0 = decodeBuildings(osm.buildings).filter((b, k) => osm.buildings[k][2] < 2 || land.classAt(b.pts[0][0], b.pts[0][1]) !== 1);
  const osmB = osmB0.filter(landSide);
  stats.riverSideBuildingsDropped = osmB0.length - osmB.length;
  const cityT = new Tiles(500);
  // one unioned street surface when the bake is present; the per-way ribbons are the fallback
  if (osm.streetMesh) stats.streetSurface = buildStreetSurface(osm.streetMesh, cityT, (x, z) => terrain.at(x, z), (x, z) => { const c = land.classAt(x, z); return c === 1 || c === 2 || c === 6 || river.skipCell(Math.floor((x - terrain.x0) / terrain.G), Math.floor((z - terrain.z0) / terrain.G)); });
  else buildStreets(streets, cityT, (x, z) => terrain.at(x, z));
  // with the Microsoft footprints in the data the real fabric is complete: infill only on request (?fill=1)
  const hasMS = osm.buildings.some((r) => r[2] >= 2);
  const fill = opts.infill === false || (hasMS && !opts.forceInfill) ? [] : infill({ buildings: osmB, streets, land, road: index, R, citySide });
  const streetGrid = new SpatialGrid(60);
  for (const s of streets) for (let i = 0; i + 1 < s.pts.length; i++) { const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1]; streetGrid.addBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), [ax, az, bx, bz]); }
  // add the Ganga Path itself so roadside shops face it
  for (const c of cws) for (let i = 0; i + 4 < c.n; i += 4) streetGrid.addBox(Math.min(c.x[i], c.x[i + 4]), Math.min(c.z[i], c.z[i + 4]), Math.max(c.x[i], c.x[i + 4]), Math.max(c.z[i], c.z[i + 4]), [c.x[i], c.z[i], c.x[i + 4], c.z[i + 4]]);
  const { signs, extra } = placeSigns(osm.poi.pois, [...osmB, ...fill], streetGrid, R);
  const allB = [...osmB, ...fill, ...extra].filter(landSide);   // [int]
  // >>> real-city: building specs + landmarks, far LOD inset under the streamed near detail (houses.js)
  Object.assign(stats, prepareCity({ allB, index, citySide, streets, land, cws }));
  const tanks = buildBuildings(allB, cityT, R, (x, z) => terrain.at(x, z), 0.22);
  const sClsGrid = new SpatialGrid(40);
  for (const s of streets) for (let i = 0; i + 1 < s.pts.length; i++) { const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1]; sClsGrid.addBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), [ax, az, bx, bz, s.cls]); }
  const sClsSet = new Set();
  const streetCls = (x, z, r) => {
    let best = -1, bd = 1e9; sClsSet.clear();
    for (const [ax, az, bx, bz, cls] of sClsGrid.around(x, z, r, sClsSet)) {
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - [13, 10, 8, 6, 4.5, 3][cls] / 2;
      if (d < r && d < bd) { bd = d; best = cls; }
    }
    return best;
  };
  const houses = realHouses(scene, { buildings: allB, groundAt: (x, z) => terrain.at(x, z), streets, streetCls, onNight, quality });
  W.cityUpdate = (camera) => houses.update(camera.position);
  W.allB = allB; W.houses = houses;
  const citySideBits = buildCitySide(scene, W, { cws, index, land, terrain, allB, streets, streetCls, quality, stream, citySide });
  Object.assign(stats, { houseTiles: houses.tiles.length }, citySideBits.stats);
  // <<< real-city
  const ghatT = new Tiles(500);
  const ghatZones = river.zones;   // [real-river]
  W.ghatZones = ghatZones;   // real-life: people sit on the ghat steps (src/realmap/life.js)
  const shopTex = shopTextures();
  const shopMat = new THREE.MeshStandardMaterial({ map: shopTex.map, roughness: 0.8, emissive: 0xffffff, emissiveMap: shopTex.emissive, emissiveIntensity: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  onNight((n) => { shopMat.emissiveIntensity = n * 1.1; }); waveMaterial(shopMat);
  const cityMeshes = [...cityT.meshes({ bld: bldMat, street: streetMat, shop: shopMat }, { shadow: { bld: true } }), ...ghatT.meshes({ ghat: ghatMat })];
  for (const m of cityMeshes) { add(m); stream.add(m, m.material === streetMat ? 1400 : 2400, m.material === streetMat); }
  const tankMesh = add(buildTanks(tanks));
  const signMeshes = buildSignMeshes(signs);
  for (const m of signMeshes) { add(m); onNight((n) => { m.material.emissiveIntensity = n * 0.55; }); }
  Object.assign(stats, { osmBuildings: osmB.length, infill: fill.length, poiShops: extra.length, signs: signs.length, tanks: tanks.length, streets: streets.length, ghats: ghatZones.length });

  await stage('Building flyovers and ramps');
  // ---------- junction ramps ----------
  // Compile bridges and road links together before placing supports.
  const RB = buildRealBridges({ osm, index, cws, terrain, land, quality, concMat, onNight, streets, wet });
  const { links, linkIndex, network } = RB;
  const islands = roundaboutIslands(links);
  for (const m of RB.meshes) {
    add(m);
    if (m.isMesh && !m.isInstancedMesh) {
      const { x, z } = m.geometry.boundingSphere.center;
      stream.add(m, jpLanding(x, z) ? 5650 : 3200);
    }
  }
  W.lampPos.push(...RB.lampPos); W.bridges = RB;
  const openings = mainRoadOpenings(cws, linkIndex);
  const linkMat = RX.asphaltLook({ mode: 'plain', wet, low: quality.low });
  const markedMat = RX.asphaltLook({ mode: 'deck', wet, low: quality.low });
  const { tiles: roadTiles, lamps: plannedLamps } = buildRoad(cws, null, 500, { ...riverOpt, openings, parapets: false });
  const roadMaterials = { road: roadMat, conc: concMat, median: medianMat, slope: slopeMat, junction: linkMat };
  for (const mesh of roadTiles.meshes(roadMaterials, { shadow: { conc: true } })) { add(mesh); stream.add(mesh, 2600); }
  const lamps = plannedLamps.filter(l => {
    const slot = openings.get(l.road), i = l.sample;
    return !slot.median[i - 1] && !slot.median[i] && !linkIndex.intersects(l.x, l.z, 0.25, l.y + 0.5, l.y + 10);
  });
  const L = buildLamps(lamps, headMat);
  L.meshes.forEach(add); W.lampPos.push(...L.lampPos);
  { // warm light pools on the carriageways under each lamp head (additive decals, night only)
    const g = new THREE.PlaneGeometry(14, 40); g.rotateX(-Math.PI / 2);
    const m = TX.lightPool(TX.glowTexture(), 0xffe6c8, 12, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const heads = lamps.flatMap((l) => (l.double ? [1, -1] : [1]).map((s) => [l.x + l.nx * 2.6 * s, l.deckY, l.z + l.nz * 2.6 * s, l.yaw]));
    const im = new THREE.InstancedMesh(g, m, heads.length), o = new THREE.Object3D();
    heads.forEach(([x, y, z, yaw], i) => { o.position.set(x, y + 0.06, z); o.rotation.set(0, yaw, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.frustumCulled = false; im.renderOrder = 2; add(im);
    // seen from above, dark asphalt returns little of the lamp light: a faint glow keeps the lit road readable from the air
    const wash = new THREE.MeshBasicMaterial({ map: m.map, color: 0xffdcb0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const glow = new THREE.InstancedMesh(g, wash, heads.length); glow.instanceMatrix = im.instanceMatrix; glow.frustumCulled = false; glow.renderOrder = 2; add(glow);
    onNight((n) => { m.opacity = n; im.visible = glow.visible = n > 0.03; wash.opacity = n * 0.11; }); waveMaterial(m); waveMaterial(wash);
  }
  stats.lamps = lamps.length;

  const mainPiers = buildRoadPiers(cws, network, (x, z) => terrain.at(x, z));
  for (const m of mainPiers.meshes({ conc: concMat }, { shadow: { conc: true } })) { add(m); stream.add(m, 2600); }
  { // the Ganga Path's parapets, open where ramps, links and decks join at grade; median planting
    const pt = buildParapets(cws, openings, riverOpt.gap, 500);
    for (const m of pt.meshes({ conc: concMat }, { shadow: { conc: true } })) { add(m); stream.add(m, 2600); }
    { // [rx-road] junction mouths (oil and rubber on the asphalt) and road studs in ~600 m chunks, streamed
      const J = roadMat.userData.junctions; let n = 0;
      { const i = eb.s.findIndex((v) => v > 1500); if (i > 0) roadMat.userData.drift.set(eb.x[i], eb.z[i], 1900, 1); }   // sand at Digha
      for (const c of cws) {
        const { outer, inner } = openings.get(c);
        for (let i = 1; i < c.n - 1 && n < J.length; i++) {
          if (!(outer[i] && !outer[i - 1]) && !(inner[i] && !inner[i - 1])) continue;
          const x = c.x[i], z = c.z[i];
          if (!J.slice(0, n).some(v => Math.hypot(v.x - x, v.y - z) < 30)) J[n++].set(x, z, 35, 1);
        }
      }
      const chunks = new Map();
      for (const p of roadStudPoints(cws, (c, i) => openings.get(c).median[i])) { const k = p.ci + ':' + Math.floor(p.s / 600); let a = chunks.get(k); if (!a) chunks.set(k, a = []); a.push(p); }
      let nStud = 0;
      for (const pts of chunks.values()) for (const m of RX.buildStuds(pts, onNight)) { add(m); stream.items.push({ mesh: m, range: 320, c: m.boundingSphere.center, r: m.boundingSphere.radius }); nStud += m.count / 2; }
      stats.studs = nStud;
    }
    const sh = buildMedianShrubs(cws, R, quality, openings); sh.meshes.forEach(add); stats.shrubs = sh.count;
  }
  stats.decks = RB.decks.length;
  const linkT = new Tiles(500);
  buildLinks(links, linkT, (x, z) => terrain.at(x, z), network, islands, { streetSurface: !!osm.streetMesh, streetAt: (x, z) => streetCls(x, z, 1.5) >= 0 });
  for (const m of linkT.meshes({ link: linkMat, marked: markedMat, conc: concMat, median: medianMat, slope: slopeMat }, { shadow: { conc: true } })) { add(m); stream.add(m, 2400); }
  stats.ramps = links.length;
  const sGridQ = new SpatialGrid(50);
  for (const s of streets) for (let i = 0; i + 1 < s.pts.length; i++) { const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1]; sGridQ.addBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), [ax, az, bx, bz, s.cls]); }

  await stage('Planting trees');
  // ---------- trees (parks, maidans, along streets, roadside) ----------
  const trees = buildTrees({ land, streets, index, citySide, occupiedBy: allB, R, quality, extra: citySideBits.treeSpots, built: citySideBits.built });
  if (trees) { add(trees.mesh); scene.add(trees.group); stats.trees = trees.count; }   // [rx-ground] near LOD group

  // ---------- named bridges: built above with the junction ramps (bridges-real.js, real-roads) ----------

  await stage('Opening the road');
  // ---------- queries ----------
  // Choose the surface nearest the vehicle’s current height at grade-separated crossings.
  const q = {}, lq = {};
  const pastEnd = (r) => (r.i === 0 && r.along < -0.25) || (r.i === r.c.n - 1 && r.along > 0.25);
  W.deckAt = (x, z) => {
    const r = index.query(x, z, 30, -1, q);
    if (!r || r.c.b[r.i] !== 1 || pastEnd(r)) return null;
    const lo = r.c.gap[r.i] > MEDIAN_MAX ? CW_IN - 0.6 : -r.c.gap[r.i] - 0.3;
    if (r.u < lo || r.u > PARAPET + 0.2) return null;
    return r.c.elevation(r.i, r.along) + (r.u < CW_IN && r.c.gap[r.i] <= MEDIAN_MAX && !openings.get(r.c).median[r.i] ? 0.22 : 0);
  };
  W.groundAt = (x, z) => {
    for (const island of islands) if (Math.hypot(x - island.x, z - island.z) < island.radius) return island.y + 0.2;
    { const gh = river.ghatAt(x, z); if (gh !== null) return gh; }   // [real-river] ghat steps
    const r = index.query(x, z, 36, -1, q);
    if (r && r.c.b[r.i] !== 1 && !pastEnd(r)) {
      const gap = r.c.gap[r.i], sep = gap > MEDIAN_MAX;
      const lo = sep ? CW_IN - 0.5 : -gap - 0.3;
      const level = r.c.elevation(r.i, r.along);
      if (r.u >= lo && r.u <= PARAPET + 0.15) return level + (r.u < CW_IN && !sep && !openings.get(r.c).median[r.i] ? 0.22 : 0);
      const t = r.u > 0 ? (r.u - PARAPET - 0.15) / (EMB * 2) : (lo - r.u) / (EMB * 2);
      if (t < 1) { const g = terrain.at(x, z); return Math.max(g, level - 0.4 - t * (EMB + level - 0.1)); }
    }
    return terrain.at(x, z);
  };
  W.heightAt = (x, z, y) => {
    const ground = W.groundAt(x, z);
    if (y === undefined) return ground;
    const deck = W.deckAt(x, z);
    const base = deck !== null && Math.abs(y - deck) < 2.5 ? deck : ground;
    const link = linkIndex.query(x, z, y, lq);
    if (link && link.d < link.hw + 0.4 && Math.abs(y - link.y) <= Math.abs(y - base) + 0.08) return link.y;
    return base;
  };
  // env-life: height of a deck / flyover passing over (x, z) at least 3.2 m above the ground, or null (rain shelter)
  W.overheadAt = (x, z) => {
    const g = W.groundAt(x, z), d = W.deckAt(x, z);
    if (d !== null && d - g > 3.2) return d;
    for (let y = g + 4; y < g + 26; y += 3) { const l = linkIndex.query(x, z, y, lq); if (l && l.d < l.hw - 0.5 && l.y - g > 3.2) return l.y; }
    return null;
  };
  // buildings are solid at street level
  const bColl = new SpatialGrid(40);
  for (const b of allB) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of b.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } bColl.addBox(x0, z0, x1, z1, b); }
  const pushOutOfBuildings = (x, z, r) => {
    let px = 0, pz = 0;
    for (const b of bColl.around(x, z, r + 1)) {
      const pts = b.pts, n = pts.length;
      let inside = false, bd = 1e9, bx = 0, bz = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const [xi, zi] = pts[i], [xj, zj] = pts[j];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
        const dx = xi - xj, dz = zi - zj, t = Math.max(0, Math.min(1, ((x - xj) * dx + (z - zj) * dz) / (dx * dx + dz * dz || 1)));
        const cx = xj + dx * t, cz = zj + dz * t, d = Math.hypot(x - cx, z - cz);
        if (d < bd) { bd = d; bx = cx; bz = cz; }
      }
      if (!inside && bd >= r) continue;
      const nx = (x - bx) / (bd || 1), nz = (z - bz) / (bd || 1), k = inside ? -(bd + r) : r - bd;
      px += nx * k; pz += nz * k; x += nx * k; z += nz * k;
    }
    return px || pz ? { x: px, z: pz } : null;
  };
  const bq = {};
  const deckBounds = (x, z, r, foot) => {
    const s = index.query(x, z, 90, -1, bq);
    if (!s) return null;
    const c = s.c, i = s.i, gap = c.gap[i];
    const hi = (foot ? PARAPET - 0.05 : CW_OUT - 0.15) - r;
    const lo = gap > MEDIAN_MAX ? CW_IN - (foot ? 0.1 : -0.25) + r : foot ? -gap : (gap > -CW_IN + 0.25 ? CW_IN + 0.25 + r : -1e9);
    let du = 0;
    if (s.u > hi) du = hi - s.u; else if (s.u < lo) du = lo - s.u;
    if (du < 0 && foot && river.gateAt(x, z)) du = 0;   // [real-river] walk through a ghat's parapet gap
    let px = c.nx[i] * du, pz = c.nz[i] * du;
    const atEnd = (i === 0 && s.along < 0) || (i === c.n - 1 && s.along > 0);
    if (atEnd) { px -= c.tx[i] * s.along; pz -= c.tz[i] * s.along; }
    if (!px && !pz) return null;
    return { x: px, z: pz };
  };
  W.bounds = (x, z, r, foot, prevX, y = 0) => {
    if (!foot) for (const island of islands) {
      if (Math.abs(y - island.y) > 1) continue;
      const dx = x - island.x, dz = z - island.z, distance = Math.hypot(dx, dz);
      if (distance < island.radius + r) {
        const push = (island.radius + r - distance) / (distance || 1);
        return { x: distance ? dx * push : island.radius + r, z: dz * push };
      }
    }
    const nearest = index.query(x, z, 22, -1, bq);
    const main = nearest && Math.abs(y - nearest.c.elevation(nearest.i, nearest.along)) < 1.25;
    const db = main ? deckBounds(x, z, r, foot) : null;
    if (main && !db) return null;
    const link = linkIndex.query(x, z, y, lq);
    if (link && link.d < link.hw + 1.5) {
      const limit = Math.max(0.1, link.hw - r - 0.1);
      if (link.d <= limit) return null;
      if (link.y - terrain.at(x, z) > 1.2) {
        const k = limit / link.d;
        const push = { x: (x - link.px) * (k - 1), z: (z - link.pz) * (k - 1) };
        if (!db || Math.hypot(push.x, push.z) < Math.hypot(db.x, db.z)) return push;
      }
    }
    if (db) return db;
    // street level: anywhere on land, buildings are solid, the river is not drivable
    if (land.classAt(x, z) === 1 && terrain.at(x, z) < GROUND - 1.2 && river.ghatAt(x, z) === null) {   // [real-river] ghat steps
      for (let a = 0; a < 8; a++) for (const d of [4, 8, 14]) {
        const ax = x + Math.cos(a * Math.PI / 4) * d, az = z + Math.sin(a * Math.PI / 4) * d;
        if (terrain.at(ax, az) > GROUND - 0.6) return { x: (ax - x) * 0.5, z: (az - z) * 0.5 };
      }
    }
    return pushOutOfBuildings(x, z, r);
  };
  W.trafficSurfaceAt = (x, z, y, margin = 0.6) => network.trafficAt(x, z, y, margin);
  const sq = new Set();
  W.offRoad = (x, z) => {
    if (index.query(x, z, 10, -1, bq)) return false;
    if (linkIndex.query(x, z, undefined, lq)?.d < 6) return false;
    sq.clear();
    for (const [ax, az, bx, bz, cls] of sGridQ.around(x, z, 8, sq)) {
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < [13, 10, 8, 6, 4.5, 3][cls] / 2 + 1) return false;
    }
    return true;
  };

  // ---------- OBBs (fx / props); buildings are off the drivable corridor ----------
  W.addOBB = (x, z, hw, hl, yaw = 0) => {
    const o = { x, z, hw, hl, c: Math.cos(yaw), s: Math.sin(yaw) };
    const r = Math.abs(o.s) * hw + Math.abs(o.c) * hl + 8;
    for (let k = Math.floor((z - r) / 20); k <= Math.floor((z + r) / 20); k++) { if (!W.grid.has(k)) W.grid.set(k, []); W.grid.get(k).push(o); }
    W.obbs.push(o); return o;
  };
  W.near = (z) => W.grid.get(Math.floor(z / 20)) || [];
  Object.assign(stats, cityLandmarks(scene, W, { allB, index, land, terrain }));   // real-city

  // ---------- zones: real ghats and neighbourhoods ----------
  const places = osm.poi.places.filter((p) => /suburb|neighbourhood|quarter|locality/.test(p.k));
  const ghatNames = river.zones;   // [real-river] OSM ghats + the known ones missing from the extract
  // well-known landmarks name the area around them (markets, maidans, hospitals, colleges)
  const landmarks = osm.poi.pois.filter((p) => /market|maidan|chowk|hospital|college|university|park|stadium|mandir|masjid|gurudwara|church/i.test(p.n) && p.n.length < 34);
  W.zoneAt = (z, x) => {
    let gb = null, gd = 420;
    for (const g of ghatNames) { const d = Math.hypot(g.x - x, g.z - z); if (d < gd) { gd = d; gb = g; } }
    if (gb) return gb.n;
    let lb = null, ld = 450;
    for (const p of landmarks) { const d = Math.hypot(p.x - x, p.z - z); if (d < ld) { ld = d; lb = p; } }
    if (lb) return lb.n;
    let pb = null, pd = 2600;
    for (const p of places) { const d = Math.hypot(p.x - x, p.z - z); if (d < pd) { pd = d; pb = p; } }
    return pb ? pb.n : 'JP Ganga Path';
  };

  // ---------- spawning ----------
  const findNamed = (name) => {
    const n = name.toLowerCase();
    return [...ghatNames, ...places, ...osm.poi.pois].find((p) => p.n.toLowerCase().includes(n));
  };
  W.poseAt = (x, z, lane = 1, shoulder = 0) => {
    const r = index.query(x, z, 5000, 0, {}) || index.query(x, z, 50000, -1, {});
    const c = r.c, i = Math.max(4, Math.min(c.n - 5, r.i));
    const off = LANES[lane] + shoulder;
    return { x: c.x[i] + c.nx[i] * off, y: c.elevation(i), z: c.z[i] + c.nz[i] * off, yaw: Math.atan2(c.tx[i], c.tz[i]) };
  };
  W.spawn = (params) => {
    const at = params.get('at'), s = Number(params.get('s'));
    if (Number.isFinite(s) && params.has('s')) { const i = Math.max(4, Math.min(eb.n - 5, Math.round(s / (eb.len / eb.n)))); return W.poseAt(eb.x[i], eb.z[i], 1, 3.1); }
    const p = at && findNamed(at);
    if (p) return W.poseAt(p.x, p.z, 1, 3.1);
    // real-roads: default spawn at the Digha end, on the eastbound shoulder, J.P. Setu crossing ahead
    { const i = Math.max(4, Math.min(eb.n - 5, Math.round(640 / (eb.len / eb.n)))); return W.poseAt(eb.x[i], eb.z[i], 1, 3.1); }
  };
  W.resetPose = (car) => {
    const r = index.query(car.x, car.z, 50000, -1, {});
    const c = r.c, i = Math.max(4, Math.min(c.n - 5, r.i)), off = LANES[1];
    car.x = c.x[i] + c.nx[i] * off; car.y = c.elevation(i); car.z = c.z[i] + c.nz[i] * off; car.yaw = Math.atan2(c.tx[i], c.tz[i]);
  };

  // ---------- traffic lanes (phase 3) ----------
  W.lanePaths = buildLanePaths(cws);
  W.bridgeRoutes = RB.routes();   // real-roads: J.P. Setu, Gandhi Setu, Atal Path through-routes

  // ---------- minimap ----------
  const mapCanvas = document.createElement('canvas');
  {
    // land raster as an image whose pixel x axis = world x (north) and y axis = world z (east)
    const Lw = osm.land.w, Lh = osm.land.h, src = osm.land.img.data;
    mapCanvas.width = Lh; mapCanvas.height = Lw;
    const g = mapCanvas.getContext('2d'), id = g.createImageData(Lh, Lw);
    const COLS = [[43, 43, 48], [22, 56, 74], [120, 108, 82], [44, 64, 44], [47, 90, 44], [70, 96, 52], [52, 70, 44], [56, 56, 60], [46, 62, 46]];
    for (let r = 0; r < Lh; r++) for (let cI = 0; cI < Lw; cI++) {
      const cls = src[r * Lw + cI], col = COLS[cls] || COLS[0];
      const px = Lh - 1 - r, py = cI, o = (py * Lh + px) * 4;
      id.data[o] = col[0]; id.data[o + 1] = col[1]; id.data[o + 2] = col[2]; id.data[o + 3] = 255;
    }
    g.putImageData(id, 0, 0);
    river.paintMinimap(g, osm.land);   // [real-river]
  }
  const bGrid = new SpatialGrid(100);
  for (const b of allB) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of b.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } bGrid.addBox(x0, z0, x1, z1, b); }
  const sGrid = new SpatialGrid(100);
  for (const s of streets) for (let i = 0; i + 1 < s.pts.length; i++) { const [ax, az] = s.pts[i], [bx, bz] = s.pts[i + 1]; sGrid.addBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), [ax, az, bx, bz, s.cls]); }
  const mappedRoads = new SpatialGrid(100);
  for (const l of [...links, ...RB.decks]) for (let i = 1; i < l.p.length; i++) {
    const [ax, az] = l.p[i - 1], [bx, bz] = l.p[i];
    mappedRoads.addBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), [ax, az, bx, bz, l.hw * 2]);
  }
  const mapByClass = [[], [], [], [], [], []], mapSeen = new Set(), mapQuery = {};
  W.drawMinimap = (g, S, px, pz, heading, traffic, parked) => {
    const sc = 0.6;
    g.save(); g.clearRect(0, 0, S, S);
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#2b2b30'; g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2); g.rotate(heading); g.scale(-sc, -sc); g.translate(-px, -pz);
    g.imageSmoothingEnabled = true;
    g.drawImage(mapCanvas, osm.land.x0, osm.land.z0, osm.land.x1 - osm.land.x0, osm.land.z1 - osm.land.z0);
    // one path per street class and one for all buildings: a stroke or fill per segment was most of the cost
    const reach = S / 2 / sc + 14;
    g.strokeStyle = '#4a4a50'; g.lineCap = 'round';
    for (const list of mapByClass) list.length = 0;
    mapSeen.clear();
    for (const seg of sGrid.around(px, pz, reach, mapSeen)) mapByClass[seg[4]].push(seg);
    mapByClass.forEach((list, cls) => {
      if (!list.length) return;
      g.lineWidth = [12, 10, 8, 6, 4, 3][cls]; g.beginPath();
      for (const [ax, az, bx, bz] of list) { g.moveTo(ax, az); g.lineTo(bx, bz); }
      g.stroke();
    });
    g.fillStyle = '#3c3a40'; g.beginPath();
    mapSeen.clear();
    for (const b of bGrid.around(px, pz, reach, mapSeen)) {
      const pts = b.pts; g.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) g.lineTo(pts[k][0], pts[k][1]);
      g.closePath();
    }
    g.fill();
    g.strokeStyle = '#6a6d76'; g.lineWidth = CW_OUT - CW_IN;
    for (let ci = 0; ci < cws.length; ci++) {
      const c = cws[ci], r = index.query(px, pz, 400, ci, mapQuery); if (!r) continue;
      g.beginPath();
      for (let i = Math.max(0, r.i - 120), k = 0; i < Math.min(c.n, r.i + 120); i++, k++) { const off = (CW_IN + CW_OUT) / 2; const x = c.x[i] + c.nx[i] * off, z = c.z[i] + c.nz[i] * off; k ? g.lineTo(x, z) : g.moveTo(x, z); }
      g.stroke();
    }
    g.strokeStyle = '#5e6068';
    mapSeen.clear();
    for (const [ax, az, bx, bz, width] of mappedRoads.around(px, pz, reach, mapSeen)) {
      g.lineWidth = width; g.beginPath(); g.moveTo(ax, az); g.lineTo(bx, bz); g.stroke();
    }
    g.fillStyle = '#c9ab80'; for (const gz of ghatZones) { g.beginPath(); g.arc(gz.ex, gz.ez, 12, 0, Math.PI * 2); g.fill(); }
    if (traffic) for (const v of traffic.vehicles) {
      if (!v.active || Math.abs(v.z - pz) > 320 || Math.abs(v.x - px) > 320) continue;
      g.fillStyle = v.type === 'bike' ? '#c9d3e0' : v.type === 'bus' || v.type === 'truck' ? '#f0b040' : '#e8e8e8';
      g.fillRect(v.x - 1, v.z - 2, 2, 4);
    }
    g.fillStyle = '#58c4ff'; for (const p of parked || []) g.fillRect(p.x - 1.2, p.z - 2.2, 2.4, 4.4);
    g.restore();
    g.save(); g.translate(S / 2, S / 2);
    g.fillStyle = '#ffffff'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke();
    g.restore();
    // north marker (the Ganga is to the north)
    g.save(); g.translate(S / 2, S / 2); g.rotate(heading - Math.PI / 2);
    g.fillStyle = '#7fd0ff'; g.font = 'bold 11px system-ui'; g.textAlign = 'center'; g.fillText('N · GANGA', 0, -S / 2 + 16);
    g.restore();
  };

  // [rx-ground] near-camera 3D grass, stones, brick bits, leaves and litter (ground-detail.js). The
  // near field asks: ground height, grass share of the ground splat, debris density, how urban the spot is.
  const gd = (() => {
    const q2 = {}, built = citySideBits.built;
    const sample = (x, z) => {
      const h = W.groundAt(x, z);
      if (h < WATER_Y + 0.25) return [h, 0, 0, 0];
      const r = index.query(x, z, 60, -1, q2);
      if (r && r.c.b[r.i] !== 1) {
        const gap = r.c.gap[r.i], lo = gap > MEDIAN_MAX ? CW_IN - 0.5 : -gap - 0.3;
        if (r.u >= lo && r.u <= PARAPET + 0.15) return [h, 0, 0, 0];                          // deck and median
        if (r.c.dir === 1 && r.u > 0 && r.u < PARAPET + 23) return [h, 0, 0.12, 0];            // river-side stone pitching
        const t = r.u > 0 ? (r.u - PARAPET - 0.15) / (EMB * 2) : (lo - r.u) / (EMB * 2);
        if (t < 1) { const g = soilGrass(x, z, 1.6) * 1.8; return [h, g / (g + 0.8), 0.15, 0.3]; }   // earth slopes (share as in the splat)
      }
      if (river.ghatAt(x, z) !== null) return [h, 0, 0.1, 0.4];
      const fg = river.grassAt(x, z);
      if (fg >= 0) return [h, fg, 0.07, 0];                                                    // floodplain
      if (built(x, z)) return [h, 0, 0, 0];
      const g = terrainGrass(land, x, z);
      const nearHouse = built(x + 2.5, z) || built(x - 2.5, z) || built(x, z + 2.5) || built(x, z - 2.5);
      const nearStreet = streetCls(x, z, 3) >= 0;
      const deb = nearHouse ? 0.95 : nearStreet ? 0.6 : land.classAt(x, z) === 0 ? 0.22 : 0.1;
      return [h, nearHouse ? g * 0.4 : g, deb, nearHouse || nearStreet ? 1 : 0.6];
    };
    return buildGroundDetail(scene, { sample, quality, R: rng(4407) });
  })();
  stats.groundDetail = gd.stats;

  // ---------- per-frame ----------
  W.setNight = (n) => W.nightSet.forEach((f) => f(n));
  W.update = (t, dt = 1 / 60) => { water.flow.value = t; river.update(t); RB.update(t, dt); };   // [real-river] boats, real-roads trains
  W.treeFocus = (x, z) => trees?.focus(x, z);   // [rx-ground] nearest trees as real trunk + leaf-cluster canopy
  let gdT = 0;
  W.updateScenery = (camera, dt = 1 / 60) => { stream.update(camera.position); W.cityUpdate?.(camera); gd.update(camera, gdT += dt); };   // [rx-ground] gd
  stream.update(new THREE.Vector3(eb.x[0], 0, eb.z[0]), true);
  await groundSet().ready;   // [rx-ground] ground PBR arrays decoded before the first frame
  stats.buildMs = Math.round(performance.now() - t0);
  stats.phases = phases;
  stats.roadKm = +(eb.len / 1000).toFixed(2);
  console.info('[realmap]', JSON.stringify(stats));
  return W;
}
export { ring };

// Stand-ins for the crowd / roadside life systems (they are laid out for the compressed world).
// No crowd is laid out on the real map yet. People you drag out of vehicles still need to land,
// get up and run off, so they get their own avatars here.
export function noCrowd(scene, world) {
  const out = [];
  const crowd = {
    people: [], nearby: () => [], playerPunch: () => null,
    eject(x, z, y, ax, az, tpl, focus, flee = false) {
      const t = A.people[tpl] || A.people[0];
      if (!t || !scene) return null;
      const av = new Avatar(t); av.shadow(true);
      av.root.position.set(x, y, z); scene.add(av.root);
      const e = { av, x, z, y, ax, az, t: 0, flee, yaw: flee ? Math.atan2(ax, az) : Math.atan2(-ax, -az) };
      av.root.rotation.y = e.yaw; out.push(e); return e;
    },
    update(t, dt) {
      for (let i = out.length - 1; i >= 0; i--) {
        const e = out[i], av = e.av; e.t += dt;
        const down = e.flee ? 0 : 0.75, up = e.flee ? 0 : 1.5;
        if (e.t < down) {
          const k = Math.max(0, 1 - e.t / 0.6);   // thrown clear: slide out over the first moments
          e.x += e.ax * 2.4 * k * dt; e.z += e.az * 2.4 * k * dt;
          av.downPose('knock', e.t, dt);
        } else if (e.t < down + up) av.downPose('getup', e.t - down, dt);
        else {
          e.yaw = Math.atan2(e.ax, e.az);
          const v = 3.6;   // everyone who gets up runs for it
          e.x += e.ax * v * dt; e.z += e.az * v * dt;
          av.move(v, dt, 'idle', 'run');
        }
        e.y = world ? world.heightAt(e.x, e.z, e.y) : e.y;
        av.root.position.set(e.x, e.y, e.z); av.root.rotation.y = e.yaw;
        if (e.t > down + up + 9) { av.root.removeFromParent(); out.splice(i, 1); }
      }
      return [];
    },
  };
  return crowd;
}
export function noLife() {
  return { drift: [], threats: () => {}, update: () => {}, lastSmash: 0 };
}
