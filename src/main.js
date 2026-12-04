import * as THREE from 'three';
import * as C from './config.js';
import { buildDiara } from './diara.js';
import { buildWorld } from './world.js';
import { makeSky, loadSkyLighting, skyReflection } from './sky.js';
import { Traffic } from './traffic.js';
import { Crowd } from './crowd.js';
import { LifeFX } from './fx.js';
import { PlayerVehicle, Walker, bounds } from './player.js';
import { CarReflections } from './car-reflections.js';
import { circleOBB, sameLevel, vehicleBox, separatePedestrian } from './collision.js';
import { TYPES } from './vehicles.js';
import { PUNCH_CONTACT, PUNCH_LENGTH } from './people.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { loadAll, loadHi, A, VARIANTS, seatedPerson } from './assets.js';

const Q = new URLSearchParams(location.search);
// ?map=real: the real-scale OSM corridor (src/realmap/); default is the compressed 3 km world
const REAL = Q.get('map') === 'real';
const canvas = document.getElementById('c');
const profile = Q.get('q');
const quality = { high: profile !== 'balanced' && profile !== 'low', low: profile === 'low', ultra: profile === 'ultra' };
const requestedTraffic = Number(Q.get('traffic') ?? (REAL ? (quality.low ? 70 : 120) : quality.low ? 38 : 58));
const perLane = Number.isFinite(requestedTraffic) ? Math.max(0, Math.min(144, Math.round(requestedTraffic))) : 58;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('capture') });
// A pixel budget keeps the same preset usable across laptop and external displays.
function pixelLimit() {
  const pixels = quality.ultra ? 11000000 : quality.low ? 1800000 : quality.high ? 4500000 : 2900000;
  return Math.min(devicePixelRatio, quality.ultra || quality.high ? 2 : quality.low ? 1 : 1.5,
    Math.sqrt(pixels / (innerWidth * innerHeight)));
}
let renderScale = pixelLimit();
renderer.setPixelRatio(renderScale);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, 0.38, 6200);
addEventListener('resize', () => { renderScale = pixelLimit(); renderer.setPixelRatio(renderScale); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// ---------- sky, env, lights ----------
const [{ sky, uniforms: skyU }, lighting] = await Promise.all([
  makeSky(), loadSkyLighting(), loadAll(renderer, quality),
]);
scene.add(sky);
const reflectionsFor = skyReflection(renderer, lighting);
const SUN_DAY = new THREE.Vector3(-.28, .235, -.96).normalize();
const SUN_GOLD = new THREE.Vector3(-.28, .075, -.96).normalize();
const MOON = new THREE.Vector3(.83, .32, .55).normalize();

const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); scene.add(hemi);
let shadowAt = 0;
const sun = new THREE.DirectionalLight(0xffffff, 1);
sun.castShadow = true;
const shadowSize = quality.ultra ? 3072 : quality.high ? 2048 : quality.low ? 1024 : 1536;
sun.shadow.mapSize.set(shadowSize, shadowSize);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 480 });
sun.shadow.bias = -0.00016; sun.shadow.normalBias = 0.025;
scene.add(sun, sun.target);
scene.fog = new THREE.FogExp2(0x0b1018, 0.002);

const realmap = REAL ? await import('./realmap/index.js') : null;
const world = REAL ? await realmap.buildRealWorld(scene, quality, { infill: Q.get('fill') !== '0', forceInfill: Q.get('fill') === '1' }) : buildWorld(scene, quality);
if (!REAL) buildDiara(scene, world);
// real lights borrowed from the nearest street lamps (fixed count, so no shader recompiles)
const LAMP_N = quality.ultra ? 5 : quality.low ? 1 : quality.high ? 3 : 2, lampLights = [];
for (let i = 0; i < LAMP_N; i++) { const l = new THREE.PointLight(0xffe6c4, 0, 34, 1.4); scene.add(l); lampLights.push(l); }
function updateLampLights(fx, fz) {
  const near = world.lampPos.filter((p) => Math.abs(p[2] - fz) < 120)
    .map((p) => [p, (p[0] - fx) ** 2 + (p[2] - fz) ** 2]).sort((a, b) => a[1] - b[1]);
  for (let i = 0; i < LAMP_N; i++) {
    const l = lampLights[i], e = near[i];
    if (!e || lampN < 0.05) { l.intensity = 0; continue; }
    l.position.set(e[0][0], e[0][1], e[0][2]);
    l.intensity = lampN * 55 * e[0][3] * Math.min(1, Math.max(0, 1.4 - Math.sqrt(e[1]) / 80));
  }
}
const traffic = new Traffic(scene, perLane, quality, world.parked);
if (REAL) (await import('./realmap/traffic-bridge.js')).adoptTraffic(traffic, world);
// the crowd and roadside life are laid out for the compressed world: stand-ins on the real map for now
const crowd = REAL ? realmap.noCrowd(scene, world) : new Crowd(scene, world.stallSpots, world, quality);
const life = REAL ? realmap.noLife() : new LifeFX(scene, world, quality);
traffic.cam = camera;
// Upload streamed textures between presentation frames while the instanced car stays visible.
traffic.warmModel = async (model) => {
  const maps = new Set();
  model.traverse(object => {
    if (!object.isMesh) return;
    for (const texture of Object.values(object.material)) if (texture?.isTexture) maps.add(texture);
  });
  await renderer.compileAsync(model, camera, scene);
  let start = performance.now();
  for (const texture of maps) {
    renderer.initTexture(texture);
    if (performance.now() - start > 2) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      start = performance.now();
    }
  }
};
const hud = new HUD();
if (REAL) hud.minimap = (px, pz, heading, tr, pk) => world.drawMinimap(hud.mg, hud.map.width, px, pz, heading, tr, pk);
const sound = new Sound();

// ---------- day / night ----------
const T0 = Q.get('time');
let night = T0 === 'night' ? 1 : 0, nightTarget = night, gold = T0 === 'night' || T0 === 'day' ? 0 : 1, goldTarget = gold;
const cN = { hs: new THREE.Color(0x2a3a58), hg: new THREE.Color(0x0c0c10), fog: new THREE.Color(0x0d121c) };
const cD = { hs: new THREE.Color(0xc4d6e8), hg: new THREE.Color(0x6f6450), fog: new THREE.Color(0xb7bcbc) };
const cG = { hs: new THREE.Color(0xbac7d4), hg: new THREE.Color(0x807368), fog: new THREE.Color(0xc8b7ac), sun: new THREE.Color(0xffb16c) };
const tmpC = new THREE.Color(), sunDir = new THREE.Vector3();
let lampN = night;
function applyNight(n, g = gold) {
  // g = golden hour (sunset over the Ganga, low sun in the west), n = night
  lampN = Math.max(n, g * 0.19);
  world.setNight(lampN); traffic.night = Math.max(n, g * 0.24);
  skyU.uDay.value = 1 - n; skyU.uGold.value = Math.min(1, g / Math.max(.001, 1 - n));
  skyU.uSun.value.copy(SUN_DAY).lerp(SUN_GOLD, g).normalize();
  world.setLight?.(n, g, skyU.uSun.value);
  hemi.color.copy(cD.hs).lerp(cG.hs, g).lerp(cN.hs, n); hemi.groundColor.copy(cD.hg).lerp(cG.hg, g).lerp(cN.hg, n);
  hemi.intensity = (1.30 - g * 0.16) * (1 - n) + 0.50 * n;
  sun.castShadow = !quality.low || n < 0.65;
  const moonlight = THREE.MathUtils.smoothstep(n,.52,.93);
  sun.color.set(0xffe2bc).lerp(cG.sun,g).lerp(cN.hs,moonlight*.66);
  sun.intensity = (2.8-g*.9) * (1-n) ** 2.1 + .24 * moonlight;
  sunDir.copy(SUN_DAY).lerp(SUN_GOLD,g).lerp(MOON,moonlight).normalize();
  scene.fog.color.copy(tmpC.copy(cD.fog).lerp(cG.fog, g).lerp(cN.fog, n)); scene.fog.density = 0.0010 + g * 0.00034 + n * 0.0012;
  scene.environment = reflectionsFor(n, g);
  scene.environmentIntensity = THREE.MathUtils.lerp(1.02, .62, n);
  renderer.toneMappingExposure = 0.95 + n * 0.25 + g * 0.08;
  hud.clock(n, g);
}
applyNight(night);

// ---------- player ----------
const parked = [];   // vehicles the player owns (driven one included)
const startVar = A.veh[Q.get('car')] ? Q.get('car') : 'ScorpioS11';
const carProbe = !quality.high || Q.get('probe') === '0' ? null : new CarReflections(renderer, quality.ultra ? 256 : 128);
let car = new PlayerVehicle(scene, Object.keys(VARIANTS).find((k) => VARIANTS[k].includes(startVar)) || 'suv', startVar, { detailed: !quality.low });
const defaultZ = Q.get('cam') === 'drone' ? -1374 : -892;
const requestedZ = Q.has('z') ? Number(Q.get('z')) : defaultZ;
car.x = C.LANE_X[1] + 3.1;   // parked on the paved shoulder, not blocking the kerb lane
car.z = Number.isFinite(requestedZ) ? requestedZ : defaultZ;
car.yaw = 0;
if (REAL) Object.assign(car, world.spawn(Q));
car.setDriven(true); parked.push(car);
const walker = new Walker(scene);
let mode = 'car';
for (const v of traffic.vehicles) if (Math.hypot(v.x - car.x, v.z - car.z) < 30) traffic.hide(v);

// ---------- input ----------
const keys = new Set();
const once = new Set();
addEventListener('keydown', (e) => {
  if (e.code === 'Tab') { e.preventDefault(); document.getElementById('help').classList.toggle('hidden'); return; }
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (!keys.has(e.code)) once.add(e.code);
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const k = (...c) => c.some((x) => keys.has(x)) ? 1 : 0;

const camS = { mode: 0, yaw: 0, uYaw: 0, uPitch: 0.0, idle: 9, zoom: 1, cine: null, pos: new THREE.Vector3(), init: false };
const MODES = ['Chase cam', 'Far chase', 'Hood cam', 'Drone (aerial)', 'Cinematic', 'First person'];
let dragging = false, lx = 0, ly = 0;
canvas.addEventListener('pointerdown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; if (started && !document.pointerLockElement && !Q.has('capture')) canvas.requestPointerLock?.(); });
addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('mousedown', (e) => { if (e.button === 0 && document.pointerLockElement === canvas) once.add('Mouse0'); });
addEventListener('pointermove', (e) => {
  let dx = 0, dy = 0;
  if (document.pointerLockElement === canvas) { dx = e.movementX; dy = e.movementY; }
  else if (dragging) { dx = e.clientX - lx; dy = e.clientY - ly; lx = e.clientX; ly = e.clientY; }
  else return;
  camS.uYaw -= dx * 0.0042; camS.uPitch = Math.max(-0.35, Math.min(0.9, camS.uPitch + dy * 0.003)); camS.idle = 0;
});
addEventListener('wheel', (e) => { camS.zoom = Math.max(0.6, Math.min(2.2, camS.zoom * (e.deltaY > 0 ? 1.08 : 0.93))); }, { passive: true });

// ---------- camera ----------
const v3 = new THREE.Vector3(), look = new THREE.Vector3();
const shadowX = new THREE.Vector3(), shadowY = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
const shadowFocus = new THREE.Vector3();
const ad = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
function updateCamera(dt) {
  const tgt = mode === 'car' ? car : walker;
  // follow height is low-passed so stairs / kerbs don't shake the view
  if (camS.py === undefined || !camS.init) camS.py = tgt.y;
  camS.py += (tgt.y - camS.py) * Math.min(1, dt * (mode === 'car' ? 9 : 4.5));
  const px = tgt.x, py = camS.py, pz = tgt.z;
  camS.idle += dt;
  if (mode === 'car') {
    camS.yaw += ad(car.yaw, camS.yaw) * Math.min(1, dt * 3.4);
    if (camS.idle > 1.6) { camS.uYaw *= Math.exp(-dt * 2.2); camS.uPitch += (0 - camS.uPitch) * Math.min(1, dt * 1.5); }
  } else {
    if (camS.idle > 1.6 && walker.speed > 0.5 && inputCache.mz > 0) camS.yaw += ad(walker.yaw, camS.yaw + camS.uYaw) * Math.min(1, dt * 1.4);
  }
  let yaw = camS.yaw + camS.uYaw;
  if (mode === 'car' && camS.mode === 0 && camS.idle > 1.6) {
    // Start with a view of the flank. Once the driver sets off, settle into the lane view.
    if (car.speed > 1.4) camS.departed = true;
    const target = camS.departed ? 0 : -.27;
    camS.shoulderYaw = THREE.MathUtils.lerp(camS.shoulderYaw ?? target,target,1 - Math.exp(-dt * 2));
    yaw += camS.shoulderYaw;
  }
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const spd = mode === 'car' ? car.speed : walker.speed;
  let fov = 55;
  const m = mode === 'car' ? camS.mode : (camS.mode === 2 ? 0 : camS.mode);
  const first = m === 5;
  car.driver.visible = mode === 'car' && !first;
  walker.group.visible = mode === 'foot' && !first;
  const near = first ? .095 : .38;
  if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
  if (first) {
    // The Thar and Roxx have a modelled cabin: sit the eye at the driver's seat behind the wheel.
    const cabin = mode === 'car' && (car.variant === 'Thar' || car.variant === 'Roxx');
    const heading = tgt.yaw, ahead = mode === 'car' ? (car.type === 'bike' ? .08 : cabin ? -.5 : -.15) : .14;
    const side = mode === 'car' && car.type !== 'bike' && car.type !== 'auto' ? (cabin ? -.4 : -.39) : 0;
    const height = mode === 'car' ? (cabin ? 1.56 : car.dims.H * .84) : 1.59;
    const sway = Math.sin(t * (mode === 'car' ? 9 : 7.3)) * Math.min(.032,spd * .009);
    camera.position.set(px + Math.sin(heading)*ahead + Math.cos(heading)*side,
      py + height + sway, pz + Math.cos(heading)*ahead - Math.sin(heading)*side);
    const pitch = -camS.uPitch;
    look.set(camera.position.x + fx * 12, camera.position.y + Math.tan(pitch) * 12, camera.position.z + fz * 12);
    camera.lookAt(look);
    fov = 67 + Math.min(8,spd*.18);
  } else if (m === 0 || m === 1) {
    const big = mode === 'car' ? Math.max(car.dims.L, 3.6) : 1.2;
    const dist = (mode === 'car' ? (m === 1 ? 2.1 : 1.15) * big + 2.4 + spd * 0.04 : 4.2) * camS.zoom;
    const h = (mode === 'car' ? (m === 1 ? 3.6 : 1.45) + car.dims.H * 0.41 : 1.9) + camS.uPitch * dist * 0.9;
    const shoulder = mode === 'car' && m === 0 ? .72 * camS.zoom : 0;
    v3.set(px - fx * dist + fz * shoulder, py + h, pz - fz * dist - fx * shoulder);
    const gh = world.heightAt(v3.x, v3.z) + 0.5;
    camS.gh = camS.gh === undefined ? gh : camS.gh + (gh - camS.gh) * Math.min(1, dt * 4);
    if (v3.y < camS.gh) v3.y = camS.gh;
    if (!camS.init) { camS.pos.copy(v3); camS.init = true; }
    else if (camS.followX !== undefined) {
      // Translate the rig with its subject; damp the boom in the subject's frame.
      camS.pos.x += px - camS.followX; camS.pos.z += pz - camS.followZ;
    }
    camS.followX = px; camS.followZ = pz;
    camS.pos.lerp(v3, 1 - Math.exp(-dt * (mode === 'car' ? 14 : 10)));
    camera.position.copy(camS.pos);
    for (const v of [...traffic.near(camS.pos.x, camS.pos.z, 9), ...parked]) {
      if (v === tgt || !sameLevel(camera.position.y - 0.18, 0.36, v)) continue;
      const hit = circleOBB(camera.position.x, camera.position.z, 0.34, vehicleBox(v));
      if (hit) { camera.position.x += hit.x; camera.position.z += hit.z; }
    }
    look.set(px + fx * (mode === 'car' ? 4 : 0.6), py + (mode === 'car' ? 1.1 + car.dims.H * 0.3 : 1.5), pz + fz * (mode === 'car' ? 4 : 0.6));
    camera.lookAt(look);
    fov = 54 + Math.min(9, spd * 0.21);
  } else if (m === 2) {
    const cy = car.yaw + camS.uYaw;
    const hx = Math.sin(car.yaw), hz = Math.cos(car.yaw);
    const hood = car.type === 'bike' ? 0.1 : car.dims.L * 0.28;
    camera.position.set(px + hx * hood, py + car.dims.H * (car.type === 'bike' ? 1 : 0.88), pz + hz * hood);
    look.set(camera.position.x + Math.sin(cy) * 10, camera.position.y - 0.6 + camS.uPitch * -8, camera.position.z + Math.cos(cy) * 10);
    camera.lookAt(look);
    fov = 68 + Math.min(12, spd * 0.2);
  } else if (m === 3) {
    const digha = THREE.MathUtils.smoothstep(-pz, 1230, 1385) * THREE.MathUtils.smoothstep(fz, 0.3, 0.95);
    const distance = 78 + digha * 158;
    const angle = yaw - 0.39 - digha * 0.065;
    v3.set(px - Math.sin(angle) * distance, py + 56 + digha * 43 + camS.uPitch * 32, pz - Math.cos(angle) * distance);
    if (!camS.init) { camS.pos.copy(v3); camS.init = true; }
    camS.pos.lerp(v3, 1 - Math.exp(-dt * 3));
    camera.position.copy(camS.pos);
    const lead = 34 - digha * 99;
    look.set(px + fx * lead + 23, py - 3, pz + fz * lead);
    camera.lookAt(look);
    fov = 55;
  } else {
    const c = camS.cine;
    if (!c || Math.hypot(c.x - px, c.z - pz) > 95 || c.t > 9) {
      const dir = Math.cos(car.yaw) >= 0 ? 1 : -1, side = [16.5, -14.5, 0, 21][(Math.random() * 4) | 0];
      camS.cine = { x: side, y: side === 0 ? 10 : side === 21 ? 2.2 : 1.4, z: pz + dir * (50 + Math.random() * 30), t: 0 };
    }
    camS.cine.t += dt;
    camera.position.set(camS.cine.x, camS.cine.y, camS.cine.z);
    look.set(px, py + 1, pz); camera.lookAt(look);
    fov = Math.max(18, Math.min(55, 1400 / Math.max(10, Math.hypot(camS.cine.x - px, camS.cine.z - pz)) * 0.9));
  }
  if (Math.abs(camera.fov - fov) > 0.015) {
    camera.fov += (fov - camera.fov) * Math.min(1, dt * 5);
    camera.updateProjectionMatrix();
  }
  if (m === 4 && spd > 1) {
    const j = Math.min(.042,spd*.00145);
    camera.position.y += Math.sin(t*8.3 + .15) * j;
    camera.position.x += Math.sin(t*4.71) * j * .55;
  }
  camS.bump = Math.max((camS.bump || 0) * Math.exp(-dt * 12),
    mode === 'car' && car.impact > 6 ? Math.min(.075, car.impact * .004) : 0);
  camera.position.y += camS.bump;
  sky.position.copy(camera.position);
  // Stabilise the orthographic projection in the light's own pixel grid, including on ramps.
  const texel = (sun.shadow.camera.right - sun.shadow.camera.left) / shadowSize;
  shadowX.crossVectors(up, sunDir).normalize();
  shadowY.crossVectors(sunDir, shadowX);
  shadowFocus.set(px, py, pz);
  for (const axis of [shadowX, shadowY]) {
    const coordinate = shadowFocus.dot(axis);
    shadowFocus.addScaledVector(axis, Math.round(coordinate / texel) * texel - coordinate);
  }
  sun.target.position.copy(shadowFocus);
  sun.position.copy(shadowFocus).addScaledVector(sunDir, 300);
}

// ---------- enter / exit ----------
function nearestEnterable() {
  let best = null, bd = 1.55;
  const check = (kind, v) => {
    if (!sameLevel(walker.y, 1.6, v) || (kind === 'ai' && v.speed > 3.2)) return;
    const o = vehicleBox(v), dx = walker.x - v.x, dz = walker.z - v.z;
    const d = Math.hypot(Math.max(0, Math.abs(dx * o.c - dz * o.s) - o.hw), Math.max(0, Math.abs(dx * o.s + dz * o.c) - o.hl));
    if (d < bd) { bd = d; best = { kind, v }; }
  };
  for (const v of parked) check('own', v);
  for (const v of traffic.near(walker.x, walker.z, 9)) check('ai', v);
  return best;
}
// Taking a vehicle from someone. Cars: walk to the driver's door, pull it open, reach in, drag the
// driver out onto the road, get in and shut the door. Bikes, autos and big vehicles have no door:
// you grab the rider or driver and yank them off.
let jack = null;
const DOORED = /^(hatch|sedan|suv)$/;
function startJack(t) {
  const v = t.v, o = vehicleBox(v), seat = v.seats?.[0];
  const who = seat ? seat.who : [0, 1, 3, 5, 6][(Math.random() * 5) | 0];
  v.speed = 0; v.jacked = true;
  if (DOORED.test(v.type) && !doorClear(v)) { v.jacked = false; hud.toast("Can't get to the driver's door"); return; }
  if (DOORED.test(v.type)) {
    // swap the traffic car for a full vehicle now, so its door can open
    const pv = new PlayerVehicle(scene, v.type, v.variant, { paint: v.pcol });
    pv.x = v.x; pv.z = v.z; pv.y = v.y; pv.yaw = v.yaw;
    traffic.hide(v); v.jacked = false; parked.push(pv);
    // everyone who was in it stays in it until the door opens
    pv.npcs = (v.seats || []).map((st, i) => {
      const g = new THREE.Group(); g.position.set(st.x, st.y, st.z); g.scale.setScalar(st.scale);
      for (const m of seatedPerson(st.who, i === 0 ? 'drive' : 'sitC')) g.add(m.clone());
      g.userData.seat = st; pv.body.add(g); return g;
    });
    pv.npc = pv.npcs[0] || null;
    trimParked(pv);
    pv.render(0, traffic.night);
    if (pv.door) {
      const h = pv.door.position;
      jack = { t: 0, pv, who, seat: seat || { x: -0.4, y: 0.9, z: h.z - 0.6 }, stand: [h.x - 0.62, h.z - 1.0], thrown: false, kind: 'door' };
      return;
    }
    // no door could be cut: fall back to the quick yank
    t = { kind: 'own', v: pv };
  }
  const lx = (walker.x - v.x) * o.c - (walker.z - v.z) * o.s;
  const side = v.type === 'bike' ? Math.sign(lx) || -1 : -1;
  const fore = seat ? seat.z : 0, off = side * (o.hw + 0.45);
  jack = { t: 0, target: t, kind: 'yank', who, thrown: false,
    door: { x: v.x + off * o.c + fore * o.s, z: v.z - off * o.s + fore * o.c }, out: { x: side * o.c, z: -side * o.s } };
  walker.av.punch(1);
}
// Room on the driver's side for the door to swing and for you to stand?
function doorClear(v) {
  const o = vehicleBox(v), others = [...parked, ...traffic.near(v.x, v.z, 14)].filter((q) => q !== v && sameLevel(v.y, 1.6, q));
  const seatZ = v.seats?.[0]?.z ?? 0;
  for (const [lx, lz] of [[-(o.hw + 0.55), seatZ - 0.4], [-(o.hw + 0.75), seatZ + 0.3], [-(o.hw + 0.35), seatZ + 0.6]]) {
    const x = v.x + lx * o.c + lz * o.s, z = v.z - lx * o.s + lz * o.c, y = world.heightAt(x, z, v.y);
    // a kerb or a low median doesn't stop a door: only what stands at door height does
    if (Math.abs(y - v.y) > 0.6) return false;
    if (world.near(z).some((wall) => circleOBB(x, z, 0.05, wall, undefined, v.y + 0.8))) return false;
    if (others.some((q) => circleOBB(x, z, 0.25, vehicleBox(q)))) return false;
  }
  return true;
}
function trimParked(keep) {
  while (parked.length > 6) {
    const old = parked.find((p) => p !== car && p !== keep);
    if (!old) break;
    old.dispose(); parked.splice(parked.indexOf(old), 1);
  }
}
// Throw the driver out and let any passengers scramble out and run (also used if the jack is cut short).
function emptyVehicle(pv, j) {
  if (j.thrown) return;
  j.thrown = true;
  const c = Math.cos(pv.yaw), s = Math.sin(pv.yaw);
  for (const g of pv.npcs || []) {
    const st = g.userData.seat, driver = g === pv.npc;
    g.removeFromParent();
    // the driver comes out of the driver's door (-x side); passengers out of their own side
    const side = driver ? -1 : Math.sign(st.x) || 1;
    const lx = side * (pv.dims.W / 2 + (driver ? 0.75 : 0.5)), lz = st.z + (driver ? 0.2 : 0);
    const x = pv.x + lx * c + lz * s, z = pv.z - lx * s + lz * c;
    const ox = side * c - (driver ? s * 0.6 : 0), oz = -side * s - (driver ? c * 0.6 : 0), l = Math.hypot(ox, oz);
    crowd.eject(x, z, world.heightAt(x, z, pv.y), ox / l, oz / l, st.who, walker, !driver);
  }
  pv.npcs = []; pv.npc = null;
}
function abortJack() {
  if (!jack) return;
  if (jack.kind === 'door') { emptyVehicle(jack.pv, jack); jack.pv.doorHold = 0; }
  else { jack.target.v.jacked = false; }
  jack = null;
}
const toWorld = (pv, lx, lz) => { const c = Math.cos(pv.yaw), s = Math.sin(pv.yaw); return [pv.x + lx * c + lz * s, pv.z - lx * s + lz * c]; };
function stepWalkerTo(x, z, dt, speed) {
  const dx = x - walker.x, dz = z - walker.z, d = Math.hypot(dx, dz);
  if (d > 0.03) { const k = Math.min(d, dt * speed) / d; walker.x += dx * k; walker.z += dz * k; walker._px = walker.x; walker._pz = walker.z; }
  return d;
}
function updateJack(dt) {
  const j = jack; j.t += dt;
  if (j.kind === 'yank') {
    const v = j.target.v; v.speed = 0;
    stepWalkerTo(j.door.x - j.out.x * 0.55, j.door.z - j.out.z * 0.55, dt, 2.4);
    walker.yaw = Math.atan2(v.x - walker.x, v.z - walker.z);
    if (!j.thrown && j.t >= 0.32) {
      j.thrown = true;
      crowd.eject(j.door.x + j.out.x * 0.5, j.door.z + j.out.z * 0.5, world.heightAt(j.door.x, j.door.z, v.y), j.out.x, j.out.z, j.who, walker);
      // passengers (auto, bus, truck cab) jump out and run
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
      for (const st of (v.seats || []).slice(1)) {
        const side = Math.sign(st.x) || 1, lx = side * ((v.dims?.W || 1.6) / 2 + 0.6);
        const x = v.x + lx * c + st.z * s, z = v.z - lx * s + st.z * c;
        crowd.eject(x, z, world.heightAt(x, z, v.y), side * c, -side * s, st.who, walker, true);
      }
      if (v.type === 'bike') hud.toast('Rider dragged off!');
    }
    if (j.t >= 0.9) { jack = null; v.jacked = false; enter(j.target); }
    return;
  }
  const pv = j.pv;
  pv.vx = pv.vz = 0;
  const [sx, sz] = toWorld(pv, j.stand[0], j.stand[1]);
  const [cx, cz] = toWorld(pv, j.seat.x, j.seat.z);
  // 1) walk up to the door, 2) pull it open, 3) reach in and haul him out, 4) get in, shut it
  if (j.t < 0.55) stepWalkerTo(sx, sz, dt, 3.2);
  if (j.t >= 0.3) pv.doorHold = 1;
  walker.yaw = Math.atan2(cx - walker.x, cz - walker.z);
  if (j.t >= 0.95 && !j.reach) { j.reach = true; walker.av.punch(1); }
  if (j.t >= 1.2) emptyVehicle(pv, j);
  if (j.t >= 1.2 && j.t < 1.7) stepWalkerTo(cx, cz, dt, 2.2);
  if (j.t >= 1.7) {
    jack = null; pv.doorHold = 0; pv.doorPulse = 0.25;
    hud.toast('Vehicle hijacked!');
    enter({ kind: 'own', v: pv });
  }
}
function enter(t) {
  if (t.kind === 'own') { car = t.v; if (car.npcs?.length) emptyVehicle(car, {}); }
  else {
    const v = t.v;
    const pv = new PlayerVehicle(scene, v.type, v.variant, { paint: v.pcol });
    pv.x = v.x; pv.z = v.z; pv.y = v.y; pv.yaw = v.yaw; pv.vx = Math.sin(v.yaw) * v.speed * 0.3; pv.vz = Math.cos(v.yaw) * v.speed * 0.3;
    traffic.hide(v); parked.push(pv); car = pv;
    hud.toast(v.type === 'bike' ? 'Bike borrowed. Ride safe!' : v.type === 'auto' ? 'Auto-rickshaw hijacked!' : 'Vehicle hijacked!');
    // keep at most 6 player vehicles around
    trimParked(car);
  }
  car.setDriven(true); walker.group.visible = false; mode = 'car'; camS.yaw = car.yaw; camS.init = false;
  const current = car;
  if (!quality.low && !current.detailed) loadHi(current.variant).then(() => {
    if (!A.veh[current.variant].hi || !parked.includes(current)) return;
    const detailed = new PlayerVehicle(scene, current.type, current.variant, { paint: current.paintColor });
    for (const field of ['x', 'y', 'z', 'yaw', 'vx', 'vz', 'vf', 'speed', 'spin', 'steer', 'steerAngle', 'pitch', 'roll', 'lean', 'slope', 'slip', 'braking', 'impact', 'pedal', 'reverseTime']) {
      detailed[field] = current[field];
    }
    detailed.setDriven(current.driven);
    detailed.render(0, traffic.night);
    parked[parked.indexOf(current)] = detailed;
    if (car === current) car = detailed;
    current.dispose();
  });
}
function exitCar() {
  const o = vehicleBox(car);
  const other = [...parked, ...traffic.near(car.x, car.z, car.dims.L + 9)].filter((v) => v !== car && sameLevel(car.y, 1.6, v));
  const exit = [[-1, 0.18], [1, 0.18], [-1, -0.35], [1, -0.35]].find(([side, fore]) => {
    const off = side * (o.hw + walker.r + 0.29);
    const x = car.x + off * o.c + fore * o.hl * o.s;
    const z = car.z - off * o.s + fore * o.hl * o.c;
    const y = world.heightAt(x, z, car.y);
    if (Math.abs(y - car.y) > 0.6 || bounds(x, z, walker.r, world, true, car.x, y)) return false;
    if (world.near(z).some((wall) => circleOBB(x, z, walker.r, wall, undefined, y))) return false;
    if (other.some((v) => circleOBB(x, z, walker.r + 0.25, vehicleBox(v)))) return false;
    walker.x = x; walker.z = z; walker.y = y;
    return true;
  });
  if (!exit) { hud.toast('No room to open a door'); return; }
  if (car.door && exit[0] === -1) car.doorPulse = 0.9;
  car.setDriven(false);
  walker.yaw = car.yaw; walker._px = walker.x;
  walker.speed = 0; walker.vy = 0; walker.ground = true;
  walker.group.visible = true; mode = 'foot'; camS.yaw = car.yaw; camS.init = false;
}
function resetCar() {
  if (mode !== 'car') return;
  if (REAL) { world.resetPose(car); car.vx = car.vz = 0; car.spin = 0; hud.toast('Back on the road'); return; }
  const side = car.x >= 0 ? 1 : -1;
  car.x = side * C.LANE_X[1]; car.z = Math.max(-C.ROAD_END + 40, Math.min(C.ROAD_END - 40, car.z));
  car.yaw = side > 0 ? 0 : Math.PI; car.vx = car.vz = 0; car.spin = 0;
  hud.toast('Back on the road');
}

// ---------- loop ----------
const inputCache = { up: 0, down: 0, steer: 0, hand: false, mx: 0, mz: 0, run: false, jump: false };
let started = false, t = 0, last = performance.now(), hornCd = 0, mapClock = 0;
let hp = 100, wasted = 0, flash = 0, punchCd = 0, punchAt = 0, punchSide = 1;
// health bar + hit vignette
const hpWrap = Object.assign(document.createElement('div'), { style: 'position:fixed;left:24px;bottom:206px;width:180px;height:7px;background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.35);border-radius:2px;z-index:20;opacity:0;transition:opacity .3s' });
const hpEl = Object.assign(document.createElement('div'), { style: 'height:100%;width:100%;background:linear-gradient(90deg,#3fb950,#7ee787)' });
hpWrap.appendChild(hpEl); document.body.appendChild(hpWrap);
const vign = Object.assign(document.createElement('div'), { style: 'position:fixed;inset:0;pointer-events:none;z-index:15;opacity:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 45%,rgba(150,0,0,.75) 100%)' });
document.body.appendChild(vign);
function step(dt) {
  dt = Math.max(.001,dt);
  t += dt;
  if (once.has('KeyT')) {
    if (nightTarget > 0.5) { nightTarget = 0; goldTarget = 0; hud.toast('Afternoon haze'); }
    else if (goldTarget < 0.5) { goldTarget = 1; hud.toast('Sunset over the Ganga'); }
    else { goldTarget = 0; nightTarget = 1; hud.toast('Night drive'); }
  }
  if (once.has('KeyV')) {
    camS.mode = camS.mode === 5 ? 0 : 5;
    camS.init = false; hud.toast(MODES[camS.mode]);
  }
  if (once.has('KeyC')) { camS.mode = (camS.mode + 1) % MODES.length; camS.cine = null; camS.init = false; hud.toast(MODES[camS.mode]); }
  if (once.has('KeyM')) hud.toast(sound.toggle() ? 'Sound on' : 'Sound off');
  if (once.has('KeyR')) resetCar();
  if (once.has('KeyH') && hornCd <= 0) { sound.horn(); hornCd = 0.45; }
  hornCd -= dt;
  if (Math.abs(night - nightTarget) > 0.001 || Math.abs(gold - goldTarget) > 0.001) {
    night += Math.sign(nightTarget - night) * Math.min(Math.abs(nightTarget - night), dt / 2.5);
    gold += Math.sign(goldTarget - gold) * Math.min(Math.abs(goldTarget - gold), dt / 2.5);
    applyNight(night, gold);
  }

  inputCache.up = k('KeyW', 'ArrowUp'); inputCache.down = k('KeyS', 'ArrowDown');
  inputCache.steer = k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight');
  inputCache.hand = !!k('Space'); inputCache.run = !!k('ShiftLeft', 'ShiftRight');
  inputCache.mx = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'); inputCache.mz = inputCache.up - inputCache.down;
  inputCache.jump = once.has('Space');
  inputCache.guarding = mode === 'foot' && (punchCd > 0 || k('KeyE'));
  if (!started) { inputCache.up = inputCache.down = inputCache.steer = 0; inputCache.hand = false; }

  // fists: E / left click on foot
  if ((once.has('KeyE') || once.has('Mouse0')) && started && mode === 'foot' && punchCd <= 0 && !wasted && !jack) {
    if (walker.av.punch(punchSide)) {
      punchSide = -punchSide; punchCd = PUNCH_LENGTH + 0.02; punchAt = PUNCH_CONTACT;
    }
  }
  punchCd -= dt;
  if (once.has('KeyF') && started) {
    if (mode === 'car') { if (car.speed < 6) exitCar(); else hud.toast('Slow down to get out'); }
    else if (!jack) { const tgt = nearestEnterable(); if (tgt) (tgt.kind === 'ai' ? startJack(tgt) : enter(tgt)); }
  }
  once.clear();

  // AI first (uses last-frame player positions)
  const solidCars = [...parked, ...world.parked, ...life.drift.map(({ v }) => v)];
  const obstacles = [...solidCars];
  if (mode === 'foot') obstacles.push(walker);
  const focus = mode === 'car' ? car : walker;
  for (const person of crowd.people) {
    if (Math.abs(person.z - focus.z) > 75 || Math.abs(person.x - focus.x) > 38 || Math.abs(person.x) > 13.4) continue;
    obstacles.push({ x: person.x, y: person.y, z: person.z, r: 0.5, speed: 0 });
  }
  traffic.update(dt, obstacles, focus);
  for (const p of parked) p.update(dt, inputCache, world, traffic, parked, traffic.night);
  if (car.impact > 3) sound.crash(car.impact);
  if (mode === 'foot') {
    if (jack && (wasted > 0 || hp <= 0)) abortJack();
    if (jack) { inputCache.mx = inputCache.mz = 0; inputCache.run = inputCache.jump = false; updateJack(dt); }
    if (mode === 'foot') walker.update(dt, inputCache, camS.yaw + camS.uYaw, world, traffic, solidCars, crowd.nearby(walker.x, walker.z, walker.y, 1.6));
    if (punchAt > 0) {
      punchAt -= dt;
      if (punchAt <= 0) {
        const hit = crowd.playerPunch(walker, [...solidCars, ...traffic.near(walker.x, walker.z, 8)]);
        if (hit) { sound.crash(2); if (hit.mode === 'down') hud.toast('Knocked out'); }
      }
    }
  } else punchAt = 0;

  const threats = [{ x: car.x, y: car.y, z: car.z, width: car.dims.W, fast: car.speed > 2, spd: Math.abs(car.speed), vx: car.vx || 0, vz: car.vz || 0, player: mode === 'car' }];
  life.threats(threats);
  for (const v of traffic.near(focus.x, focus.z, 105)) if (Math.abs(v.x) > 9 && Math.abs(v.y) < 3) threats.push({ x: v.x, y: v.y, z: v.z, width: v.dims.W, fast: v.speed > 2, spd: v.speed, vx: Math.sin(v.yaw) * v.speed, vz: Math.cos(v.yaw) * v.speed });
  updateCamera(dt);
  const ev = crowd.update(t, dt, threats, focus, mode === 'foot' && !wasted ? walker : null, traffic, solidCars, camera);
  for (const e of ev) {
    if (e.type === 'hitPlayer') {
      hp -= e.dmg; sound.crash(2.4); flash = 0.35; walker.flinch = 1;
      const dx = walker.x - e.from.x, dz = walker.z - e.from.z, d = Math.hypot(dx, dz) || 1; walker.x += dx / d * 0.11; walker.z += dz / d * 0.11;
      separatePedestrian(walker, [...solidCars, ...traffic.near(walker.x, walker.z, 8)], walker.r);
      if (hp <= 0) { wasted = 3.2; hud.toast('WASTED', 3); for (const p of crowd.people) if (p.mode === 'fight') { p.mode = 'stand'; p.timer = 4; p.angry = 0; } }
    } else if (e.type === 'runover') { hud.toast('Pedestrian down!', 1.5); sound.crash(2); }
  }
  if (wasted > 0) { wasted -= dt; walker.speed = 0; if (wasted <= 0) { wasted = 0; hp = 100; hud.toast('Back on your feet'); } }
  hp = Math.min(100, hp + dt * 1.5); flash = Math.max(0, flash - dt);
  hpEl.style.width = Math.max(0, hp) + '%'; hpWrap.style.opacity = mode === 'foot' ? 1 : 0;
  vign.style.opacity = Math.min(0.85, flash * 2.4 + (wasted > 0 ? 0.6 : 0));
  life.update(t, dt, lampN, focus, mode === 'car' ? car : null);
  if (life.lastSmash) { sound.crash(1 + life.lastSmash * 2); life.lastSmash = 0; }
  world.update(t, dt);
  traffic.writeMatrices();
  if (lampN > 0.05 || lampLights[0].intensity > 0) updateLampLights(focus.x, focus.z);
  world.treeFocus(camera.position.x, camera.position.z);
  world.updateScenery(camera);

  // HUD
  hud.tick(dt);
  hud.zone((world.zoneAt || C.zoneAt)(focus.z, focus.x), dt);
  if (mode === 'car') {
    hud.speed(car.speed * 3.6, TYPES[car.type].maxV * 3.6, carName(car.type));
    hud.prompt(car.speed < 6 ? 'F  get out' : '');
    const ratios = car.type === 'auto' || car.type === 'bike' ? [3.5,7.5,12.5,20,30] : [5.2,10.8,17.8,26,37,51];
    const spd = Math.abs(car.vf), limit = ratios.find((v)=>spd<v) ?? ratios.at(-1);
    const rpm = THREE.MathUtils.clamp(.18 + (spd/limit) * .74 + (car.pedal || 0) * .09,.18,1.15);
    sound.engine(rpm, inputCache.up, car.slip, true);
  } else {
    hud.speed(walker.speed * 3.6, 25, 'On foot');
    const n = nearestEnterable();
    hud.prompt(n ? `F  ${n.kind === 'own' ? 'get in' : n.v.type === 'bike' ? 'take the bike' : 'hijack ' + carName(n.v.type).toLowerCase()}` : '');
    sound.engine(0, 0, 0, false);
  }
  mapClock -= dt;
  if (mapClock <= 0) {
    mapClock = 1 / 20;
    hud.minimap(focus.x, focus.z, mode === 'car' ? camS.yaw : camS.yaw + camS.uYaw, traffic, parked.filter((p) => p !== car || mode === 'foot'), walker);
  }
  if (sound.on) sound.ambience(focus, camS.yaw + camS.uYaw, mode === 'car', world.vendorSteam || [],
    traffic.near(focus.x,focus.z,95));
  if (carProbe) { carProbe.attach(car); carProbe.update(scene); }
  if (t >= shadowAt) {
    renderer.shadowMap.needsUpdate = true;
    shadowAt = t + (quality.low ? 1/30 : 1/60) - .001;
  }
  renderer.render(scene, camera);
}
const carName = (t) => ({ hatch: 'Hatchback', sedan: 'Sedan', suv: 'SUV', auto: 'Auto-rickshaw', bus: 'Bus', truck: 'Truck', bike: 'Motorbike' }[t]);

// React to sustained missed frames. A single streamed model cannot change the resolution.
let sampleStart = 0, sampleCount = 0, lateFrames = 0, healthyWindows = 0, lastChange = 0;
quality.budget = 0;
function frame(now) {
  const raw = Math.max(0, (now - last) / 1000); last = now;
  if (raw === 0) { requestAnimationFrame(frame); return; }
  const dt = Math.min(.055, raw);
  if (!quality.ultra && raw < .30 && !document.hidden) {
    if (!sampleStart) sampleStart = now;
    sampleCount++;
    if (raw > .022) lateFrames++;
    if (now - sampleStart >= 2000 && sampleCount >= 12) {
      const missed = lateFrames / sampleCount;
      healthyWindows = missed < .035 ? healthyWindows + 1 : 0;
      const cap = pixelLimit();
      let next = renderScale;
      if (missed > .23 && now - lastChange > 2800) {
        quality.budget = Math.min(2, quality.budget + 1);
        next = Math.max(Math.min(cap, quality.low ? .8 : 1), renderScale * .88);
      } else if (healthyWindows >= 4 && now - lastChange > 8000) {
        quality.budget = Math.max(0, quality.budget - 1);
        next = Math.min(cap, renderScale + .125);
        healthyWindows = 0;
      }
      if (Math.abs(next - renderScale) > .035) {
        renderScale = next; renderer.setPixelRatio(renderScale); lastChange = now;
      }
      sampleStart = now; sampleCount = lateFrames = 0;
    }
  }
  step(dt);
  if (!Q.has('capture')) requestAnimationFrame(frame);
}

// ---------- start screen ----------
const startEl = document.getElementById('start');
function begin() {
  if (started && startEl.classList.contains('hidden')) return;
  started = true; startEl.classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  if (!Q.has('capture') && !Q.has('autostart')) hud.toast('W/S drive · F get out · C camera · T time · Tab controls', 4);
}
startEl.addEventListener('click', begin);
addEventListener('keydown', (e) => { if (!started && (e.code === 'Enter' || e.code === 'Space')) begin(); });
if (Q.has('autostart') || Q.has('capture')) begin();

if (Q.get('cam')) camS.mode = Math.max(0, MODES.findIndex((m) => m.toLowerCase().startsWith(Q.get('cam'))));
if (Q.has('capture')) {
  // deterministic stepping for headless checks
  window.__step = (dt, keysDown = []) => { keys.clear(); keysDown.forEach((c) => keys.add(c)); step(dt); };
  window.__press = (c) => once.add(c);
  window.__game = { scene, get car() { return car; }, get mode() { return mode; }, traffic, walker, world, camS, camera, renderer, crowd, life, get hp() { return hp; }, set hp(v) { hp = v; }, get jack() { return jack; }, get parked() { return parked; } };
} else {
  // Resolve and upload the first visible frame while the loading screen is still up.
  updateCamera(.016);
  await renderer.compileAsync(scene, camera);
  step(1 / 60);
  await new Promise(resolve => requestAnimationFrame(resolve));
  last = performance.now();
  requestAnimationFrame(frame);
}
document.getElementById('loading')?.remove();
