import * as THREE from 'three';
import * as C from './config.js';
import { TYPES } from './vehicles.js';
import { A, lampGlowMat, vehiclePartName } from './assets.js';
import { Avatar, advanceGait, bakePose } from './people.js';
import { contactMaterial, vehicleCaster } from './vehicle-shadows.js';
import { beamTexture, tharPlate } from './tex.js';
import { SCORPIO_S11 } from './scorpio-s11.js';

let beamMap, plateMesh;
// The modelled steering wheel (int_wheel_* meshes) goes under a pivot on its column axis so it can turn.
function steeringPivot(src) {
  const parts = [];
  src.traverse((o) => { if (o.isMesh && /^int_wheel_/.test(o.name)) parts.push(o); });
  const rim = parts.find((o) => /rim/.test(o.name));
  if (!rim) return null;
  // the rim's plane normal (smallest spread direction of its vertices) is the column axis
  const p = rim.geometry.attributes.position, v = new THREE.Vector3(), c = new THREE.Vector3(), pts = [];
  for (let i = 0; i < p.count; i += Math.max(1, (p.count / 600) | 0)) { pts.push(v.fromBufferAttribute(p, i).applyMatrix4(rim.matrixWorld).clone()); c.add(pts.at(-1)); }
  c.divideScalar(pts.length);
  const m = new THREE.Matrix3(), e = m.elements;
  for (const q of pts) { const d = q.clone().sub(c), a = [d.x, d.y, d.z]; for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) e[r * 3 + k] += a[r] * a[k]; }
  // inverse power iteration finds the smallest-variance axis
  const inv = m.clone().invert(); const axis = new THREE.Vector3(0, 0.3, 1).normalize();
  for (let i = 0; i < 30; i++) axis.applyMatrix3(inv).normalize();
  if (axis.z < 0) axis.negate();   // point toward the driver's face direction (+z is forward)
  const pivot = new THREE.Group();
  pivot.position.copy(c);
  pivot.userData.rimRadius = pts.reduce((radius, p) => Math.max(radius, c.distanceTo(p)), 0);
  pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
  pivot.updateMatrixWorld(true);
  const toPivot = pivot.matrixWorld.clone().invert();
  for (const o of parts) {
    const mw = o.matrixWorld.clone().premultiply(toPivot);
    o.removeFromParent(); mw.decompose(o.position, o.quaternion, o.scale); pivot.add(o);
  }
  src.add(pivot);
  return pivot;
}

// The driver's door (front right; India drives on the left, the driver sits on the vehicle's -x side)
// cut out of the body so it can swing open on a hinge at its front edge. The source models have their
// doors merged into the shell, so the shell is clipped exactly along the door's outline planes: clean,
// straight shut lines instead of ragged triangles.
function splitDoor(src, wheels, dims, side, owned, lining) {
  const fw = wheels.find((w) => w.front && w.pivot.position.x * side > 0);
  if (!fw) return null;
  src.updateWorldMatrix(true, true);
  const toModel = src.matrixWorld.clone().invert();
  const meshes = [];
  src.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || !o.geometry.attributes.position || o.name.startsWith('door_')) return;
    if (/^int_(?!door|cabin)/.test(o.name) || /int_carpet|int_fabric$|int_screen|^chassis$/.test(o.material.name)) return;
    meshes.push(o);
  });
  const matrices = new Map(meshes.map(o => [o, o.matrixWorld.clone().premultiply(toModel)]));
  const shell = new THREE.Box3();
  for (const o of meshes) if (!/^int/.test(o.name)) { o.geometry.computeBoundingBox(); shell.union(o.geometry.boundingBox.clone().applyMatrix4(matrices.get(o))); }
  const r = fw.r, zf = fw.pivot.position.z - r * 1.1, len = THREE.MathUtils.clamp(dims.L * 0.25, 0.95, 1.3), zb = zf - len;
  const y0 = r * 0.98, v = new THREE.Vector3();
  // the door skin: the body's side at door height between the wheel arches (flares, steps and
  // mirrors stick out further than the door itself)
  let xs = Infinity;
  for (const o of meshes) {
    if (/^int/.test(o.name)) continue;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrices.get(o));
      if (v.y > y0 + 0.15 && v.y < y0 + 0.55 && v.z < zf - 0.2 && v.z > zb + 0.2) xs = Math.min(xs, -side * v.x);
    }
  }
  const exterior = side < 0 ? shell.min.x : -shell.max.x;
  if (!isFinite(xs) || xs > exterior + 0.35) xs = exterior;
  const xi = -side * (xs + 0.3);
  // the door's top is the window frame on the side of the body, not the roof rails
  let y1 = -Infinity;
  for (const o of meshes) {
    if (/^int/.test(o.name)) continue;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrices.get(o));
      if (-side * v.x < xs + 0.14 && v.z < zf - 0.15 && v.z > zb + 0.15 && v.y > y1) y1 = v.y;
    }
  }
  if (!isFinite(y1)) return null;
  y1 -= 0.015;
  // inside: x < xi, zb < z < zf, y0 < y < y1   (each plane as [axis, value, keep-if-less])
  const planes = [[0, xi, side < 0], [2, zf, true], [2, zb, false], [1, y0, false], [1, y1, true]];
  const hinge = new THREE.Vector3(-side * (xs + 0.04), 0, zf);
  const door = new THREE.Group(); door.position.copy(hinge);
  door.name = side < 0 ? 'Driver door' : 'Front passenger door';
  door.userData = { side, position: 0, velocity: 0, target: 0, length: len,
    handle: new THREE.Vector3(side * .07, Math.min(y1 - .17, dims.H * .63), -len * .79) };
  let moved = 0;
  for (const o of meshes) {
    const g0 = o.geometry, pos = g0.attributes.position, idx = g0.index;
    const names = Object.keys(g0.attributes).filter((k) => !g0.attributes[k].isInterleavedBufferAttribute);
    if (names.length !== Object.keys(g0.attributes).length) continue;
    const sizes = names.map((k) => g0.attributes[k].itemSize);
    const world = matrices.get(o), n = idx ? idx.count : pos.count, vi = (i) => (idx ? idx.getX(i) : i);
    const keep = [], bodyExtra = [], doorTris = [];
    const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    // a polygon vertex: world position + every attribute's values
    const vert = (k, wp) => ({ p: wp.clone(), a: names.map((nm, j) => { const at = g0.attributes[nm], out = []; for (let c = 0; c < sizes[j]; c++) out.push(at.getComponent(k, c)); return out; }) });
    const lerp = (A, B, t) => ({ p: A.p.clone().lerp(B.p, t), a: A.a.map((x, j) => x.map((val, c) => val + (B.a[j][c] - val) * t)) });
    const clip = (poly, [ax, val, less]) => {
      const inn = [], out = [];
      for (let i = 0; i < poly.length; i++) {
        const A = poly[i], B = poly[(i + 1) % poly.length];
        const da = (A.p.getComponent(ax) - val) * (less ? 1 : -1), db = (B.p.getComponent(ax) - val) * (less ? 1 : -1);
        if (da <= 0) inn.push(A); else out.push(A);
        if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const X = lerp(A, B, da / (da - db)); inn.push(X); out.push(X); }
      }
      return [inn, out];
    };
    for (let i = 0; i < n; i += 3) {
      const ids = [vi(i), vi(i + 1), vi(i + 2)];
      for (let k = 0; k < 3; k++) P[k].fromBufferAttribute(pos, ids[k]).applyMatrix4(world);
      // quick rejects: wholly outside the door box stays in the body untouched
      const outer = Math.min(-side * (P[0].x - xi), -side * (P[1].x - xi), -side * (P[2].x - xi));
      const mnz = Math.min(P[0].z, P[1].z, P[2].z), mxz = Math.max(P[0].z, P[1].z, P[2].z);
      const mny = Math.min(P[0].y, P[1].y, P[2].y), mxy = Math.max(P[0].y, P[1].y, P[2].y);
      if (outer >= 0 || mnz >= zf || mxz <= zb || mxy <= y0 || mny >= y1) { keep.push(...ids); continue; }
      let poly = ids.map((k, j) => vert(k, P[j]));
      for (const pl of planes) {
        const [inn, out] = clip(poly, pl);
        if (out.length >= 3) bodyExtra.push(out);
        poly = inn;
        if (poly.length < 3) break;
      }
      if (poly.length >= 3) doorTris.push(poly);
    }
    if (!doorTris.length) continue;
    const inv = world.clone().invert();
    // body: untouched triangles keep their indices; the clipped remainders are appended
    const fan = (polys, emit) => { for (const pl of polys) for (let k = 1; k + 1 < pl.length; k++) { emit(pl[0]); emit(pl[k]); emit(pl[k + 1]); } };
    const extra = []; fan(bodyExtra, (q) => extra.push(q));
    const base = pos.count, gb = new THREE.BufferGeometry();
    names.forEach((nm, j) => {
      const at = g0.attributes[nm], arr = new at.array.constructor((base + extra.length) * sizes[j]);
      arr.set(at.array.subarray(0, base * sizes[j]));
      extra.forEach((q, e) => { const vals = nm === 'position' ? q.p.clone().applyMatrix4(inv).toArray() : q.a[j]; for (let c = 0; c < sizes[j]; c++) arr[(base + e) * sizes[j] + c] = vals[c]; });
      gb.setAttribute(nm, new THREE.BufferAttribute(arr, sizes[j], at.normalized));
    });
    const all = keep.slice(); for (let e = 0; e < extra.length; e++) all.push(base + e);
    gb.setIndex(all); gb.groups = []; o.geometry = gb;
    if (owned.delete(g0)) g0.dispose();
    owned.add(gb);
    // door: hinge-relative positions
    const dv = []; fan(doorTris, (q) => dv.push(q));
    const gd = new THREE.BufferGeometry();
    owned.add(gd);
    names.forEach((nm, j) => {
      const arr = new Float32Array(dv.length * sizes[j]);
      dv.forEach((q, e) => { const vals = nm === 'position' ? [q.p.x - hinge.x, q.p.y - hinge.y, q.p.z - hinge.z] : q.a[j]; for (let c = 0; c < sizes[j]; c++) arr[e * sizes[j] + c] = vals[c]; });
      gd.setAttribute(nm, new THREE.BufferAttribute(arr, sizes[j], g0.attributes[nm].normalized));
    });
    // normals/tangents were in the mesh's own frame: bring them to the car frame like the positions
    const nm3 = new THREE.Matrix3().getNormalMatrix(world);
    if (gd.attributes.normal) { const na = gd.attributes.normal; for (let e = 0; e < na.count; e++) { v.fromBufferAttribute(na, e).applyMatrix3(nm3).normalize(); na.setXYZ(e, v.x, v.y, v.z); } }
    if (gd.attributes.tangent) gd.deleteAttribute('tangent');
    // the door's inside face shows when it is open
    const source = Array.isArray(o.material) ? o.material[0] : o.material;
    let mat = source;
    if (source.side !== THREE.DoubleSide && !source.transparent) {
      if (!lining.has(source)) {
        const back = source.clone();
        back.side = THREE.DoubleSide;
        back.onBeforeCompile = source.onBeforeCompile;
        back.customProgramCacheKey = source.customProgramCacheKey;
        lining.set(source, back);
      }
      mat = lining.get(source);
    }
    const dm = new THREE.Mesh(gd, mat); dm.castShadow = o.castShadow; dm.receiveShadow = o.receiveShadow; dm.name = 'door_' + o.name;
    door.add(dm); moved += doorTris.length;
  }
  if (!moved) return null;
  src.add(door);
  return door;
}

function rearPlate() {
  if (!plateMesh) {
    const material = new THREE.MeshStandardMaterial({ map: tharPlate(), roughness: .38, metalness: .19 });
    plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(.51,.112), material);
    plateMesh.rotation.y = Math.PI;
    plateMesh.position.set(0,.585,-1.748);
  }
  return plateMesh.clone();
}

import { circleOBB, vehicleBox, boxesOverlap, sameLevel, separatePedestrian } from './collision.js';
import { occupants, seatedPerson } from './assets.js';

// World bounds for anything on the ground. Returns push or null.
export function bounds(x, z, r, world, foot, prevX, y) {
  // [bridges] up on a bridge deck the deck's own walls apply (y = body height)
  if (y !== undefined && world.deckBounds) { const d = world.deckBounds(x, z, r, y); if (d !== undefined) return d; }
  if (world.bounds) return world.bounds(x, z, r, foot, prevX, y);   // real-scale map (src/realmap)
  let nx = x, nz = z;
  const az = Math.abs(z), sz = Math.sign(z) || 1;
  const ghat = C.GHATS.find((g) => Math.abs(z - g.z) < g.len / 2 - r);
  if (az < C.ZEND - 20) {
    if (!foot) { if (nx > C.PROM_OUT - 0.3 - r) nx = C.PROM_OUT - 0.3 - r; }
    else {
      // the river railing can only be crossed at a ghat; below it is the slope + floodplain down to the water
      if (prevX !== undefined && !ghat) {
        if (prevX <= 22 && nx > 21.75 - r) nx = 21.75 - r;
        else if (prevX > 22 && nx < 22.25 + r) nx = 22.25 + r;
      }
      if (nx > C.shoreAt(z) - 1.2) nx = C.shoreAt(z) - 1.2;
    }
    if (nx < -16.15 + r) {
      const axis = C.pmchZ(nx), hw = C.PMCH_RAMP.halfWidth;
      if (Math.abs(nz-axis) < hw + 2.25 && nx > C.PMCH_RAMP.end - 3) {
        nz = Math.max(axis-hw+r+.12, Math.min(axis+hw-r-.12,nz));
        nx = Math.max(C.PMCH_RAMP.end,nx);
      } else nx = -16.15+r;
    }
  } else {
    const dz = az - C.ZEND, d = Math.hypot(nx, dz), lim = C.RING_OUT + 1.5 - r;
    const stubMax = C.RING_OUT + C.stubLength(z) - 6, zc = nz + C.ZEND;
    // the real arms off the Digha roundabout: JP Setu toward the river, Atal Path flyover into the city
    if (sz < 0 && nx > C.RING_OUT - 1 && Math.abs(zc) < C.JP_HW + 2.5) {
      nz = -C.ZEND + Math.max(-C.JP_HW + 0.4 + r, Math.min(C.JP_HW - 0.4 - r, zc)); nx = Math.min(nx, C.JP_END);
      return nx === x && nz === z ? null : { x: nx - x, z: nz - z };
    }
    if (sz < 0 && nx < -C.RING_OUT + 1 && Math.abs(zc) < C.ATAL_HW + 2.5) {
      nz = -C.ZEND + Math.max(-C.ATAL_HW + 0.4 + r, Math.min(C.ATAL_HW - 0.4 - r, zc)); nx = Math.max(nx, C.ATAL_END);
      return nx === x && nz === z ? null : { x: nx - x, z: nz - z };
    }
    const inStub = Math.abs(nx) <= 10.6 - r && dz >= 0 && dz <= stubMax;
    if (!inStub && d > lim) {
      if (dz > C.RING_OUT - 6) { nx = Math.max(-10.6 + r, Math.min(10.6 - r, nx)); if (dz > stubMax) nz = sz * (C.ZEND + stubMax); }
      else { const k = lim / d; nx = nx * k; nz = sz * (C.ZEND + dz * k); }
    }
    if (dz > stubMax) nz = sz * (C.ZEND + stubMax);
  }
  for (const c of world.circles) {
    const dx = nx - c.x, dz = nz - c.z, d = Math.hypot(dx, dz), m = c.r + r;
    if (d < m && d > 1e-6) { nx = c.x + dx / d * m; nz = c.z + dz / d * m; }
  }
  if (nx === x && nz === z) return null;
  return { x: nx - x, z: nz - z };
}

// Sprung mass per class: w = body natural frequency (rad/s), z = damping ratio, p / r = pitch / roll
// per m/s² of longitudinal / lateral acceleration. Tall SUVs and autos lean more and settle slower.
const SUSPENSION = {
  hatch: { w: 10, z: .55, p: .0034, r: .0042 }, sedan: { w: 9.5, z: .55, p: .0036, r: .0046 },
  suv: { w: 8, z: .5, p: .0044, r: .0062 }, auto: { w: 8.5, z: .45, p: .004, r: .0072 },
  bus: { w: 6, z: .5, p: .003, r: .0058 }, truck: { w: 6, z: .5, p: .003, r: .0058 }, bike: { w: 12, z: .6, p: .0028, r: 0 },
};

function tyreContact(source, contactY) {
  const material=source.clone();
  const previous=source.onBeforeCompile, previousKey=source.customProgramCacheKey();
  material.onBeforeCompile = function(shader, renderer) {
    previous.call(this,shader,renderer);
    shader.uniforms.tyreContactY=contactY;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nuniform float tyreContactY;')
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float h=(modelMatrix*vec4(transformed,1.)).y;
        float lift=max(0.,tyreContactY-h);
        transformed+=inverse(mat3(modelMatrix))*vec3(0.,min(.045,lift),0.);
      `);
  };
  material.customProgramCacheKey=()=>previousKey+'|loaded-tyre-contact';
  return material;
}

// ---------- the drivable vehicle ----------
export class PlayerVehicle {
  constructor(scene, type, variant, options = {}) {
    this.type = type; this.P = TYPES[type]; this.variant = variant;
    const vd = A.veh[variant]; this.dims = { L: vd.L, W: vd.W, H: vd.H };
    this.group = new THREE.Group();
    this.chassis = new THREE.Group();
    this.body = new THREE.Group();
    this.chassis.add(this.body);
    this.group.add(this.chassis);
    const classic = variant === SCORPIO_S11;
    const detailed = options.detailed !== false && vd.hi;
    this.detailed = Boolean(detailed);
    this.trafficOnly = !!options.traffic;
    this.paint = new Map(); this.paintColor = options.paint || null;
    const wheelSet = new Set(vd.wheels.map((w) => w.node));
    const src = (detailed || vd.node).clone(true);
    src.position.set(0, 0, 0); src.rotation.set(0, 0, 0); src.scale.set(1, 1, 1); src.updateMatrixWorld(true);
    // lamp unit by day: clear lens over a chrome reflector, not a flat cream disc
    this.headMat = new THREE.MeshStandardMaterial(classic
      ? { color: 0xc8cdd3, roughness: .17, metalness: .12, emissive: 0xf2f6ff }
      : { color: 0x9ea5a8, roughness: .1, metalness: .72, emissive: 0xffe7c8 });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x801014, roughness: .21, metalness: .22, emissive: 0xff2a13 });
    const wheelObjs = [], silhouette = A.shadows.get(variant);
    src.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !silhouette && !o.material.transparent;
      o.receiveShadow = !o.material.transparent;
      // a taken traffic car keeps the colour it was painted in traffic
      if ((this.trafficOnly || options.paint) && o.material.userData.paint && !o.material.map) {
        if (!this.paint.has(o.material)) this.paint.set(o.material, o.material.clone());
        o.material = this.paint.get(o.material);
        if (options.paint) o.material.color.copy(options.paint);
      }
      if (classic && o.material.name === 'rear_center_stop_lens') {
        this.centerStopMat ||= o.material.clone();
        this.centerStopMat.emissive.set(0xff1610);
        this.centerStopMat.emissiveIntensity = 0;
        o.material = this.centerStopMat;
      }
      const k = vehiclePartName(o, src);
      if (k === 'head' || k === 'tail') {
        if (k === 'tail') o.material = this.tailMat;
        else if (!classic || o.material.name === 'led_white') o.material = this.headMat;
        o.castShadow = false;
      }
      if (wheelSet.has(k)) wheelObjs.push(o);
      if (type === 'bike' && !wheelSet.has(o.name.split('_')[0]) && (k === 'rider' || /component|^Motor/.test(o.material.name))) (this.riderMeshes ||= []).push(o);
    });
    // wheels go on the chassis group (no body roll), each under a pivot at its centre
    const wheelBounds = new Map();
    const meshBox = new THREE.Box3();
    for (const o of wheelObjs) {
      const key = vehiclePartName(o, src);
      if (!wheelBounds.has(key)) wheelBounds.set(key, new THREE.Box3());
      o.geometry.computeBoundingBox();
      wheelBounds.get(key).union(meshBox.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
    }
    const tireBase = Math.min(...[...wheelBounds.values()].map((b) => b.min.y));
    this.lift = wheelBounds.size ? 0.027 - tireBase : vd.lift;
    this.tyreMaterials = [];
    const loadTyres = this.detailed && !this.trafficOnly && (variant === 'Thar' || variant === 'Roxx');
    this.wheels = vd.wheels.filter((w) => wheelBounds.has(w.node)).map((w) => {
      const bb = wheelBounds.get(w.node);
      const pivot = new THREE.Group();
      bb.getCenter(pivot.position);
      const spin = new THREE.Group();
      pivot.add(spin); this.chassis.add(pivot);
      const contactY = loadTyres ? { value: -10000 } : null;
      const loadedMaterials = new Map();
      for (const o of wheelObjs) {
        if (vehiclePartName(o, src) !== w.node) continue;
        const m = o.matrixWorld.clone().premultiply(new THREE.Matrix4().makeTranslation(-pivot.position.x, -pivot.position.y, -pivot.position.z));
        o.removeFromParent();
        m.decompose(o.position, o.quaternion, o.scale);
        spin.add(o);
        if (contactY) {
          if (!loadedMaterials.has(o.material)) {
            const loaded=tyreContact(o.material,contactY);
            loadedMaterials.set(o.material,loaded);
            this.tyreMaterials.push(loaded);
          }
          o.material=loadedMaterials.get(o.material);
        }
      }
      return { pivot, mesh: spin, contactY, front: w.front, r: (bb.max.y - bb.min.y) / 2, base: pivot.position.clone() };
    });
    const front = this.wheels.filter((w) => w.front), back = this.wheels.filter((w) => !w.front);
    this.frontAxle = front.length ? front.reduce((n, w) => n + w.pivot.position.z, 0) / front.length : vd.L * 0.31;
    this.backAxle = back.length ? back.reduce((n, w) => n + w.pivot.position.z, 0) / back.length : -vd.L * 0.31;
    this.wheelbase = Math.max(1.1, this.frontAxle - this.backAxle);
    this.ownedGeometry = new Set();
    this.doorLining = new Map();
    this.model = src;
    this.steerWheel = steeringPivot(src);
    this.hasCabinDoors = !this.trafficOnly && /^(hatch|sedan|suv|car|bus|truck)$/.test(type);
    this.doors = new Map();
    // the cabin cowl was modelled up to eye height and hid the road; keep it below the windscreen base
    src.traverse((o) => {
      if (!o.isMesh || o.name !== 'int_cowl') return;
      const g = o.geometry.clone(); this.ownedGeometry.add(g); o.geometry = g; g.computeBoundingBox();
      const { min, max } = g.boundingBox, top = min.y + (max.y - min.y) * 0.38, p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, min.y + (p.getY(i) - min.y) * (top - min.y) / (max.y - min.y));
      p.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere();
    });
    this.body.add(src);
    if ((variant === 'Thar' || variant === 'Roxx') && !this.trafficOnly) this.body.add(rearPlate());
    if (silhouette) this.body.add(vehicleCaster(silhouette));
    if (!this.trafficOnly) {
      const geometry = new THREE.PlaneGeometry(vd.W * 1.55, vd.L * 1.30).rotateX(-Math.PI / 2);
      this.contact = new THREE.Mesh(geometry, contactMaterial());
      this.contact.position.y = .046;
      this.group.add(this.contact);
    }
    this.driver = new THREE.Group();
    if (!this.trafficOnly && type !== 'bike') {
      const seat = occupants(variant, type, vd, 7, true)[0];
      if (seat) {
        this.driver.position.set(seat.x, seat.y, seat.z);
        this.driver.scale.setScalar(seat.scale);
        for (const mesh of seatedPerson(7, 'drive')) this.driver.add(mesh.clone());
      }
    }
    if (!this.trafficOnly && type === 'bike' && this.riderMeshes?.length) {
      // The model's own rider is the stranger you took it from: you ride it yourself. Bake the
      // player's avatar in the riding pose and fit it where the original rider sat.
      const box = new THREE.Box3(), mb = new THREE.Box3();
      for (const o of this.riderMeshes) { o.geometry.computeBoundingBox(); box.union(mb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); }
      const tpl = A.people[7], parts = tpl && (tpl.ride ||= bakePose(tpl, 'ride'));
      if (parts) {
        const pb = new THREE.Box3();
        for (const { geo } of parts) { geo.computeBoundingBox(); pb.union(geo.boundingBox); }
        const k = THREE.MathUtils.clamp((box.max.y - box.min.y) / (pb.max.y - pb.min.y), 0.8, 1.05);
        this.driver.scale.setScalar(k);
        this.driver.position.set((box.min.x + box.max.x) / 2 - (pb.min.x + pb.max.x) / 2 * k, box.min.y - pb.min.y * k + 0.02, (box.min.z + box.max.z) / 2 - (pb.min.z + pb.max.z) / 2 * k);
        for (const { geo, mat } of parts) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; this.driver.add(m); }
      }
    }
    if (type === 'bike' && !this.driver.children.length) this.driver.position.set(0, vd.H * .60, -.19);
    this.driver.visible = false;
    this.body.add(this.driver);
    let hasLamp = false; src.traverse((o) => { if (o.isMesh && vehiclePartName(o, src) === 'head') hasLamp = true; });
    this.synth = !hasLamp;
    if (!hasLamp) { this.headMat.dispose(); this.tailMat.dispose(); this.headMat = lampGlowMat(); this.tailMat = lampGlowMat(); this.body.add(new THREE.Mesh(vd.head, this.headMat), new THREE.Mesh(vd.tail, this.tailMat)); }
    // headlights
    this.spot = new THREE.SpotLight(0xfff2dc, 0, 80, 0.48, 0.55, 1.1);
    this.spot.position.set(0, 0.9, vd.L / 2); this.spot.target.position.set(0, -0.4, vd.L / 2 + 22);
    if (!this.trafficOnly) this.body.add(this.spot, this.spot.target);
    const bg = new THREE.PlaneGeometry(1, 1); bg.rotateX(-Math.PI / 2); bg.translate(0, 0, 0.5);
    this.beamMat = new THREE.MeshBasicMaterial({ map: beamMap ||= beamTexture(), color: 0xfff0d0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0 });
    this.beam = new THREE.Mesh(bg, this.beamMat); this.beam.scale.set(type === 'bike' ? 5 : 8, 1, type === 'bike' ? 12 : 20); this.beam.position.set(0, 0.07, vd.L / 2); this.beam.renderOrder = 4;
    if (!this.trafficOnly) this.group.add(this.beam);
    scene.add(this.group);
    this.spot.visible = false;
    this.x = 0; this.z = 0; this.y = 0; this.yaw = 0; this.vx = 0; this.vz = 0; this.spin = 0;
    this.steer = 0; this.speed = 0; this.vf = 0; this.slip = 0; this.pitch = 0; this.roll = 0;
    this.driven = false; this.braking = false; this.impact = 0; this.lean = 0;
    this.steerAngle = 0; this.pedal = 0; this.reverseTime = 0; this.travel = 0; this.yawTravel = 0;
  }
  get r() { return this.dims.W / 2 + 0.3; }
  getDoor(side) {
    if (!this.hasCabinDoors) return null;
    if (!this.doors.has(side)) {
      const pivot = splitDoor(this.model, this.wheels, this.dims, side, this.ownedGeometry, this.doorLining);
      this.doors.set(side, pivot);
    }
    return this.doors.get(side);
  }
  setDriven(d) { this.driven = d; this.driver.visible = d; this.spot.visible = d; for (const m of this.riderMeshes || []) m.visible = d && !this.driver.children.length; }
  dispose() {
    this.group.removeFromParent();
    for (const geometry of this.ownedGeometry) geometry.dispose();
    for (const material of this.doorLining.values()) material.dispose();
    for (const material of this.tyreMaterials) material.dispose();
    this.headMat.dispose(); this.tailMat.dispose(); this.centerStopMat?.dispose(); this.beamMat.dispose();
    this.contact?.geometry.dispose(); this.beam.geometry.dispose(); this.spot.dispose();
    for (const mat of this.paint.values()) mat.dispose();
  }

  update(dt, inp, world, traffic, others, night) {
    if (!(dt > 0)) { this.render(0,night); return; }
    const P = this.P, isBike = this.type === 'bike';
    const drive = this.driven && !this.interaction;
    const throttle = drive ? inp.up : 0, brake = drive ? inp.down : 0, hand = Boolean(this.interaction || drive && inp.hand);
    const steer = drive ? inp.steer : 0;
    const oldX = this.x, oldZ = this.z, oldYaw = this.yaw;
    const forward = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw);
    const lateral = this.vx * Math.cos(this.yaw) - this.vz * Math.sin(this.yaw);
    const offRoad = world.offRoad ? world.offRoad(this.x, this.z) : Math.abs(this.x) > 12.8 && Math.abs(this.z) < C.ZEND - 30;
    const vmax = P.maxV * (offRoad ? 0.55 : 1);
    const pedal = !brake ? throttle : 0;
    const mass = P.mass || 1;
    this.pedal = THREE.MathUtils.lerp(this.pedal, pedal, 1 - Math.exp(-dt * (pedal ? 5.4 / Math.sqrt(mass) : 9.0)));
    // steering weighs up with speed: quick to wind on when parking, calm and progressive on the highway;
    // letting go, the castor self-centres it at the old rate
    const steerRate = steer ? 5.6 / (1 + Math.abs(forward) / 28) : 8.4;
    this.steer = THREE.MathUtils.lerp(this.steer, steer, 1 - Math.exp(-dt * steerRate));
    this.reverseTime = brake && forward < 0.25 ? this.reverseTime + dt : 0;
    const reversing = brake && this.reverseTime > 0.23 && forward < 0.25;
    // env-life: weather grip. envGrip = ENV.traction (wet ~0.7, standing water lower). Deep puddles above
    // ~70 km/h can aquaplane: a brief loss of grip and braking, then the tyres bite again.
    const wet = this.envWet ?? (world.wetness ?? 0), tr = this.envGrip ?? 1 - wet * 0.17;
    if (drive && (this.envPuddles || 0) > 0.35 && !offRoad && Math.abs(forward) > 19.4 && !(this.aqua > 0) && !(this.aquaCd > 0)) {
      // puddles lie in patches: a hash of the road position decides where the water stands
      const cell = Math.floor(this.x / 9) * 7919 + Math.floor(this.z / 9) * 104729, h = Math.abs(Math.sin(cell * 12.9898) * 43758.5453) % 1;
      if (h < (this.envPuddles - 0.3) * 0.5) { this.aqua = 0.45 + h * 1.2; this.aquaCd = 2.5; this.spin += (h - 0.06) * 2.2 * Math.sign(forward); }
    }
    this.aqua = Math.max(0, (this.aqua || 0) - dt); this.aquaCd = Math.max(0, (this.aquaCd || 0) - dt);
    const aquaK = this.aqua > 0 ? 0.3 : 1;
    let accel = 0;
    if (hand || (brake && !reversing) || (throttle && forward < -0.18)) {
      // dry tarmac ~9.6 m/s2; wet ~6.7 (traction 0.7); aquaplaning almost nothing
      const strength = (hand ? Math.min(P.brake, 7.5) : Math.min(P.brake, offRoad ? 5.6 : 9.6 * (this.envGrip !== undefined ? tr : 1 - wet * 0.17))) * aquaK;
      accel = -Math.sign(forward) * Math.min(Math.abs(forward) / dt, strength);
    } else if (reversing) accel = forward > -6.2 ? -P.accel * 0.32 : 0;
    else {
      const drag = (this.driven ? 0.68 : 2.8) + forward * forward * 0.0022;
      const engine = P.accel * 0.69 * THREE.MathUtils.clamp(1 - Math.max(0, forward) / vmax, 0, 1.0);
      accel = this.pedal * engine - Math.sign(forward) * Math.min(Math.abs(forward) / dt, drag);
    }
    const grade = drive && !hand && !brake ? Math.sin(this.slope || 0) * 9.81 : 0;
    const speed = forward + (accel + grade) * dt;
    const maxTurn = P.steer / (1 + (Math.abs(speed) / 12) ** 1.55);
    this.steerAngle = this.steer * maxTurn;
    // lateral grip falls less than braking grip (keeps it fun): wet traction 0.7 -> 0.82 of the dry limit
    const grip = (offRoad ? .65 : this.envGrip !== undefined ? 0.4 + 0.6 * tr : 1 - wet * .17) * aquaK;
    // tyre limit (lateral m/s²): past it the car runs wide (understeer) instead of turning harder
    const latLimit = 8.2 * grip * Math.min(1.05, P.grip / 11);
    const yawRate = THREE.MathUtils.clamp(speed * Math.tan(this.steerAngle) / this.wheelbase,
      -latLimit / Math.max(2, Math.abs(speed)), latLimit / Math.max(2, Math.abs(speed)));
    const midYaw = this.yaw + (yawRate + this.spin) * dt * 0.5;
    this.yaw += (yawRate + this.spin) * dt;
    this.spin *= Math.exp(-dt * 5.5);
    const slip = lateral * Math.exp(-dt * P.grip * (hand ? 0.38 : grip));
    this.slip = Math.abs(slip);
    const sin = Math.sin(midYaw), cos = Math.cos(midYaw);
    this.vx = sin * speed + cos * slip; this.vz = cos * speed - sin * slip;
    if (Math.abs(this.vx) + Math.abs(this.vz) < 0.02) this.vx = this.vz = 0;
    this.braking = (brake && !reversing && forward > 0.15) || hand;
    this.impact = 0; this.impactVehicle = null;
    const steps = Math.max(1, Math.ceil(Math.hypot(this.vx, this.vz) * dt / 0.32));
    for (let i = 0; i < steps; i++) {
      this.x += this.vx * dt / steps; this.z += this.vz * dt / steps;
      this.collide(world, traffic, others);
    }
    this.vf = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw);
    this.speed = Math.hypot(this.vx, this.vz);
    const displacement = (this.x - oldX) * sin + (this.z - oldZ) * cos;
    this.travel = THREE.MathUtils.clamp(displacement, -Math.abs(speed * dt) * 1.1, Math.abs(speed * dt) * 1.1);
    this.yawTravel = this.yaw - oldYaw;
    const frontY = world.heightAt(this.x + sin * this.frontAxle, this.z + cos * this.frontAxle, this.y);
    const rearY = world.heightAt(this.x + sin * this.backAxle, this.z + cos * this.backAxle, this.y);
    const height = THREE.MathUtils.lerp(rearY, frontY, -this.backAxle / this.wheelbase);
    this.y = THREE.MathUtils.lerp(this.y, height, 1 - Math.exp(-dt * 16));
    this.slope = THREE.MathUtils.lerp(this.slope || 0, -Math.atan2(frontY - rearY, this.wheelbase), 1 - Math.exp(-dt * 14));
    // Weight transfer on a sprung body: the nose dives under braking and squats on throttle, the body
    // leans out of corners, then overshoots a touch and settles on its dampers.
    const S = SUSPENSION[this.type] || SUSPENSION.sedan, h = Math.min(dt, 0.05);
    const aLong = THREE.MathUtils.clamp((this.vf - forward) / dt, -11, 8);
    const aLat = THREE.MathUtils.clamp(yawRate * this.vf, -10, 10);
    this.accelLong=THREE.MathUtils.damp(this.accelLong||0,aLong,9,dt);
    const k = S.w * S.w, c = 2 * S.z * S.w;
    this.pitchV = (this.pitchV || 0) + ((-aLong * S.p - this.pitch) * k - (this.pitchV || 0) * c) * h;
    this.rollV = (this.rollV || 0) + ((-aLat * S.r - this.roll) * k - (this.rollV || 0) * c) * h;
    this.pitch += this.pitchV * h; this.roll += this.rollV * h;
    if (isBike) {
      if (this.impact > 2.8 && !drive && !this.interaction) this.tipped = Math.sign(this.roll || this.lean || 1);
      const support = this.interaction?.support ?? (drive ? 1 : 0);
      const parkedLean = this.tipped ? this.tipped * 1.06 : .14;
      const movingLean = -Math.atan(yawRate * Math.abs(speed) / 9.81);
      this.lean = THREE.MathUtils.damp(this.lean, THREE.MathUtils.lerp(parkedLean, movingLean, support), support ? 7 : 3.6, dt);
      if (this.tipped && support > .9 && Math.abs(this.lean) < .12) this.tipped = 0;
    }
    this.render(dt, night);
  }

  showTraffic(v, night) {
    this.x = v.x; this.y = v.y; this.z = v.z; this.yaw = v.yaw;
    this.slope = v.pitch || 0; this.steerAngle = v.steer || 0; this.pitch = -(v.accel || 0) * 0.0024;
    this.roll = v.roll || 0; this.braking = v.braking; this.driven = !v.parked;
    for (const mat of this.paint.values()) mat.color.copy(v.pcol);
    for (const wheel of this.wheels) wheel.mesh.rotation.x = (v.distance || 0) / wheel.r % (Math.PI * 2);
    this.render(0, night);
  }

  collide(world, traffic, others) {
    const L = this.dims.L, rad = this.dims.W / 2 + 0.05, n = this.type === 'bike' ? 2 : 3;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), tmp = {};
    const apply = (push, off = 0, other) => {
      this.x += push.x; this.z += push.z;
      const d = Math.hypot(push.x, push.z);
      if (d < 1e-6) return;
      const nx = push.x / d, nz = push.z / d, vn = this.vx * nx + this.vz * nz;
      if (vn >= 0) return;
      const bounce = other ? 1.17 : 1.1;
      this.vx = (this.vx - nx * vn * bounce) * 0.96;
      this.vz = (this.vz - nz * vn * bounce) * 0.96;
      if (-vn > this.impact) { this.impact = -vn; this.impactVehicle = other ?? null; }
      this.spin += off * (nx * fz - nz * fx) * -vn * 0.06;
      if (other) other.speed *= 0.6;
    };
    for (let k = 0; k < n; k++) {
      const off = (k / (n - 1) * 2 - 1) * (L / 2 - rad);
      let cx = this.x + fx * off, cz = this.z + fz * off;
      for (const o of world.near(cz)) {
        const p = circleOBB(cx, cz, rad, o, tmp, this.y);
        if (p) { apply(p, off); cx += p.x; cz += p.z; }
      }
      const b = bounds(cx, cz, rad, world, false, undefined, this.y);
      if (b) apply(b, off);
    }
    const a = vehicleBox(this), b = {};
    const separate = (v) => {
      if (v === this || !sameLevel(this.y, this.dims.H, v)) return;
      if (!boxesOverlap(a, vehicleBox(v, b), tmp)) return;
      apply(tmp, (v.x - this.x) * fx + (v.z - this.z) * fz, v);
      a.x = this.x; a.z = this.z;
    };
    for (const v of traffic.near(this.x, this.z, 13)) separate(v);
    for (const v of others) separate(v);
  }

  render(dt, night) {
    for (const pivot of this.doors.values()) if (pivot) {
      const door = pivot.userData;
      const h = Math.min(dt, 1 / 90), steps = dt > 0 ? Math.ceil(dt / h) : 0;
      for (let i = 0; i < steps; i++) {
        door.velocity += ((door.target - door.position) * 122 - door.velocity * 17) * dt / steps;
        door.position = THREE.MathUtils.clamp(door.position + door.velocity * dt / steps, 0, 1.08);
      }
      pivot.rotation.y = -door.side * door.position;
    }
    const g = this.group;
    g.position.set(this.x, this.y, this.z); g.rotation.set(0, this.yaw, 0);
    const cl = (v, m) => Math.max(-m, Math.min(m, v));
    this.chassis.position.y = this.lift;
    this.chassis.rotation.x = this.slope || 0;
    if (this.contact) this.contact.rotation.x = this.chassis.rotation.x;
    this.body.rotation.set(cl(this.pitch, 0.035), 0, this.type === 'bike' ? this.lean : cl(this.roll, 0.055));
    // about 14:1 steering ratio; the pivot z axis points away from the driver, so a left turn is a negative (anticlockwise) angle
    if (this.steerWheel) this.steerWheel.rotation.z = THREE.MathUtils.clamp(-this.steerAngle * 14, -8.8, 8.8);
    for (const w of this.wheels) {
      if (w.contactY) {
        const load=.018+cl(w.base.z*this.pitch*.25 - w.base.x*this.roll*.26,.014);
        w.pivot.position.y=w.base.y-load;
        const slope=this.slope||0;
        w.contactY.value=this.y+this.lift+w.base.y*Math.cos(slope)-w.base.z*Math.sin(slope)-w.r-.014;
      }
      const tangent = Math.tan(this.steerAngle);
      w.pivot.rotation.y = w.front ? Math.atan2(tangent, 1 - w.pivot.position.x * tangent / this.wheelbase) : 0;
      if (dt > 0 && !this.trafficOnly) {
        const travel = (this.travel - this.yawTravel * w.pivot.position.x) / Math.cos(w.pivot.rotation.y);
        w.mesh.rotation.x = (w.mesh.rotation.x + travel / w.r) % (Math.PI * 2);
      }
      if (this.type === 'bike') {
        // the frame leans about the contact line, so each wheel centre swings with it; leaning a
        // wheel about its own hub left it standing while the frame slid sideways off it
        const c = Math.cos(this.lean), sn = Math.sin(this.lean), b = w.base;
        w.pivot.position.set(b.x * c - b.y * sn, b.x * sn + b.y * c, b.z);
        w.pivot.rotation.z = this.lean;
      }
    }
    const on = this.driven ? 1 : 0;
    const head = this.synth ? night * 1.6 * on : 0.28 + on * (0.4 + night * 1.2);
    if (this.synth) this.headMat.color.setRGB(head, head * .95, head * .82);
    else this.headMat.emissiveIntensity = night * on * 1.7;
    const tl = this.synth ? night * 1.0 * on + (this.braking ? 1.2 : 0) : (0.16 + (0.18 + night * 0.8) * on) + (this.braking ? 1.6 : 0);
    if (this.synth) this.tailMat.color.setRGB(tl, tl * .08, tl * .04);
    else this.tailMat.emissiveIntensity = night * on * .55 + (this.braking ? 1.65 : .018);
    if (this.centerStopMat) this.centerStopMat.emissiveIntensity = this.braking ? 2.1 : 0;
    this.spot.intensity = night * on * 70;
    this.beamMat.opacity = night * on * 0.22;
  }
}

// ---------- on foot ----------
export class Walker {
  constructor(scene) {
    const tpl = A.people.find((p) => p.name === 'teen') || A.people[0];
    this.av = new Avatar(tpl); this.av.shadow(true);
    this.group = this.av.root;
    scene.add(this.group);
    this.x = 0; this.z = 0; this.y = 0; this.vy = 0; this.yaw = 0; this.phase = 0; this.speed = 0; this.ground = true;
    this.vx = 0; this.vz = 0; this.balance = { lean: 0, turn: 0 };
    this.group.visible = false;
  }
  get r() { return 0.46; }
  update(dt, inp, camYaw, world, traffic, vehicles, pedestrians = []) {
    let mx = inp.mx, mz = inp.mz;
    const len = Math.hypot(mx, mz);
    const back = !inp.goal && mz < -.1 && Math.abs(mx) < .5;
    const limit = inp.guarding ? 1.05 : inp.crouch ? .83 : back ? 1.04 : inp.run ? 4.5 : inp.jog ? 2.67 : 1.62;
    let target = 0, dx = 0, dz = 0, facing = this.yaw;
    if (inp.goal) {
      dx = inp.goal.x - this.x; dz = inp.goal.z - this.z;
      const distance = Math.hypot(dx, dz);
      if (distance > .035) { dx /= distance; dz /= distance; target = Math.min(1.55, distance * 4); }
      facing = distance > .18 ? Math.atan2(dx, dz) : inp.goal.yaw;
    } else if (len > 0.01) {
      mx /= Math.max(len, 1); mz /= Math.max(len, 1);
      // camera-relative: forward = camera look dir
      const fx = Math.sin(camYaw), fz = Math.cos(camYaw), rx = -Math.cos(camYaw), rz = Math.sin(camYaw);
      dx = fx * mz + rx * mx; dz = fz * mz + rz * mx;
      facing = Math.atan2(back ? -dx : dx, back ? -dz : dz);
      target = limit;
    }
    const deltaYaw = Math.atan2(Math.sin(facing - this.yaw), Math.cos(facing - this.yaw));
    const turn = THREE.MathUtils.clamp(deltaYaw, -dt * (this.speed > 2.6 ? 4.4 : 5.6), dt * (this.speed > 2.6 ? 4.4 : 5.6));
    this.yaw += turn;
    const priorSpeed = this.speed;
    this.stumble = Math.max(0, (this.stumble || 0) - dt);
    if (this.stumble) target *= .32;
    if (this.av.pt > 0) target = Math.min(target, 0.28);
    const traction = Math.max(.18, Math.cos(deltaYaw));
    target *= traction;
    this.vx = THREE.MathUtils.damp(this.vx, dx * target, target ? 8 : 11, dt);
    this.vz = THREE.MathUtils.damp(this.vz, dz * target, target ? 8 : 11, dt);
    this.speed = Math.hypot(this.vx, this.vz);
    if (this.speed < .03 && !target) this.speed = this.vx = this.vz = 0;
    const beforeX = this.x, beforeZ = this.z;
    this.x += this.vx * dt; this.z += this.vz * dt;
    const tmp = {};
    let propHeight = -Infinity;
    for (const o of world.near(this.z)) {
      const p = circleOBB(this.x, this.z, this.r, o, tmp, this.y);
      if (!p) continue;
      const height = o.top - this.y;
      if (this.ground && target > .3 && height > 0 && height < .22 && o.hw < .6 && o.hl < .6) {
        propHeight = Math.max(propHeight,o.top);
        continue;
      }
      this.x += p.x; this.z += p.z;
    }
    const b = bounds(this.x, this.z, this.r, world, true, this._px, this.y);
    if (b) { this.x += b.x; this.z += b.z; }
    for (const q of pedestrians) {
      const dx = this.x - q.x, dz = this.z - q.z, dist = Math.hypot(dx, dz);
      const clearance = q.mode === 'sit' ? 0.56 : 0.69;
      if (dist >= clearance || dist < 0.001) continue;
      this.x += dx * (clearance / dist - 1); this.z += dz * (clearance / dist - 1);
      this.speed *= 0.7;
    }
    const touching = [...traffic.near(this.x, this.z, 10), ...vehicles];
    if (separatePedestrian(this, touching, this.r)) {
      this.speed *= 0.28;
      const retreat = bounds(this.x, this.z, this.r, world, true, beforeX, this.y);
      if (retreat || world.near(this.z).some((wall) => circleOBB(this.x, this.z, this.r, wall, tmp, this.y))) {
        const prior = { x: beforeX, y: this.y, z: beforeZ, yaw: this.yaw };
        if (!separatePedestrian(prior, touching, this.r)) { this.x = beforeX; this.z = beforeZ; }
      }
    }
    this._px = this.x;
    // vertical
    const h = Math.max(propHeight,world.heightAt(this.x, this.z, this.y));
    if (inp.jump && this.ground && !inp.crouch) { this.vy = 4.6; this.ground = false; this.airTime = 0; }
    if (this.y-h > .55) this.ground = false;
    this.vy -= 14 * dt; this.y += this.vy * dt;
    // on the ground: ease over steps instead of snapping (a step is ~0.34 m)
    if (this.ground && this.vy <= 0 && Math.abs(this.y - h) < 0.6) { this.y += (h - this.y) * Math.min(1, dt * 14); this.vy = 0; if (this.y < h - 0.12) this.y = h - 0.12; }
    else if (this.y <= h) { if (this.vy < -2.4) this.onStep?.(this.group.position, 0, 'land'); this.y = h; this.vy = 0; this.ground = true; }
    const intended = Math.hypot(this.vx, this.vz) * dt;
    const distance = Math.min(intended, Math.hypot(this.x - beforeX, this.z - beforeZ));
    if (this.ground && priorSpeed > 2.4 && intended > .02 && distance < intended * .27 && !this.stumble) this.stumble = .46;
    const actualSpeed = distance / Math.max(dt, 0.001);
    const turnStride = this.ground && actualSpeed < .45 ? Math.abs(turn) * .24 : 0;
    const gait = inp.crouch ? 'walkF' : 'walk';
    if (this.ground && (distance > .0001 || turnStride > .0001)) advanceGait(this, this.av.tpl, (distance + turnStride) * (back ? -1 : 1), actualSpeed, gait);
    this.group.position.set(this.x, this.y, this.z); this.group.rotation.y = this.yaw;
    // a blow snaps the guard up and keeps it there for a few seconds, like a real person would
    if ((this.flinch || 0) > (this._fl || 0) + 0.5) { this.alert = 3; this.heavyHit = Math.random() < 0.3; }
    this.alert = Math.max(0, (this.alert || 0) - dt);
    this.flinch = Math.max(0, (this.flinch || 0) - dt * 3.6); this._fl = this.flinch;
    this.balance.lean = THREE.MathUtils.damp(this.balance.lean, THREE.MathUtils.clamp((this.speed - priorSpeed) / dt * .020, -.13, .22) + (inp.crouch ? .22 : 0) + (this.stumble ? .16 : 0), 8, dt);
    this.balance.turn = THREE.MathUtils.damp(this.balance.turn, turn / dt * .12, 7, dt);
    this.crouchHeight = THREE.MathUtils.damp(this.crouchHeight || 0,inp.crouch ? Math.min(.23,.095+actualSpeed*.19) : 0,10,dt);
    this.group.position.y -= this.crouchHeight;
    this.airTime = this.ground ? 0 : (this.airTime || 0) + dt;
    const leap = this.av.tpl.clips[this.vy > .25 ? 'hop' : 'land'];
    this.av.move(this.ground ? Math.max(actualSpeed, turnStride / dt) : 0, dt, inp.crouch ? 'crouch' : 'idle', gait, -this.balance.turn * .35, {
      phase: this.phase, groundAt: this.ground ? world.heightAt : null, fighting: inp.guarding || this.alert > 0,
      flinch: Math.max(this.flinch, this.stumble * .85), heavy: this.heavyHit, standing: !inp.crouch, balance: this.balance,
      onStep: this.onStep, alignFeet:true, down: !this.ground && leap ? [leap.name, Math.min(this.airTime, leap.duration * .95)] : null,
    });
  }
}
