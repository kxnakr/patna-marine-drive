// The real connections at both ends of Ganga Path.
//  Digha (z = -ZEND): JP Setu, the Digha–Sonpur rail-cum-road bridge (road on top of a steel truss, railway inside it),
//                     and the Atal Path flyover heading into the city.
//  Gai Ghat (z ≈ +ZEND): Mahatma Gandhi Setu, high above the road, two carriageways in steel through-trusses.
import * as THREE from 'three';
import * as C from './config.js';
import * as TX from './tex.js';
import { box, cyl, paint, merge, decal, rng } from './geo.js';
import { A, pbrTop } from './assets.js';

const R = rng(4242);
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), XA = new THREE.Vector3(1, 0, 0);

// square-section member from a to b
function beam(out, ax, ay, az, bx, by, bz, s, col) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz);
  const g = new THREE.BoxGeometry(L, s, s);
  _q.setFromUnitVectors(XA, _v.set(dx / L, dy / L, dz / L));
  g.applyQuaternion(_q); g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  out.push(paint(g, col));
}
// one Warren truss plane with verticals, sloped end posts; panels must be even
function trussPlane(out, x0, x1, z, yb, yt, panels, col, chord = 0.85, web = 0.45) {
  const p = (x1 - x0) / panels;
  beam(out, x0, yb, z, x1, yb, z, chord, col);
  beam(out, x0 + p, yt, z, x1 - p, yt, z, chord, col);
  beam(out, x0, yb, z, x0 + p, yt, z, chord, col);
  beam(out, x1, yb, z, x1 - p, yt, z, chord, col);
  for (let i = 1; i < panels - 1; i++) {
    const xa = x0 + i * p, xb = xa + p;
    if (i % 2) beam(out, xa, yt, z, xb, yb, z, web, col); else beam(out, xa, yb, z, xb, yt, z, web, col);
    beam(out, xa, yb, z, xa, yt, z, web * 0.6, col);
  }
  beam(out, x1 - p, yb, z, x1 - p, yt, z, web * 0.6, col);
}
// a box swept along x whose top follows f(x)
function sweep(x0, x1, z0, z1, f, top, bot, seg) {
  const g = new THREE.BoxGeometry(x1 - x0, 1, z1 - z0, seg, 1, 1), p = g.attributes.position, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) + cx; p.setXYZ(i, x, f(x) + (p.getY(i) > 0 ? top : bot), p.getZ(i) + cz); }
  g.computeVertexNormals(); return g;
}
// flat ribbon (road surface / markings) following f(x)
function ribbon(x0, x1, z0, z1, f, lift, seg, uvs = 70) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, seg, 1); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) + cx, z = p.getZ(i) + cz; p.setXYZ(i, x, f(x) + lift, z); uv.setXY(i, x / uvs, z / uvs); }
  g.computeVertexNormals(); return g;
}

// drape a flat decal over a deck profile
function onDeck(g, f, lift) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, f(p.getX(i)) + lift); return g; }

export function buildBridges(scene, W, k) {
  const { add, onNight, onTick, haloAt, pools, streaks, asphMat, lineMat, metal, lampHeadMat } = k;
  const conc = pbrTop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), A.tex.concrete, 3, { k: 0.75, wall: true });
  const steelJP = pbrTop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 }), A.tex.concrete, 4, { k: 0.25, wall: true });
  const cz = -C.ZEND;
  const ground = (x) => (x < C.SLOPE_R ? -C.EMB + 0.5 : x < C.WATER_X ? -C.EMB - 1.2 : C.WATER_Y - 3);
  const lamps = [], heads = [], chain = [];
  const lampPost = (x, y, z, side, h = 9) => { // side: +1 arm toward +z
    lamps.push(paint(cyl(0.09, 0.14, h, 6, x, y + h / 2, z), 0x8a8f94));
    lamps.push(paint(box(0.08, 0.08, 1.8, x, y + h - 0.1, z + side * 0.9), 0x8a8f94));
    heads.push(box(0.5, 0.14, 0.26, x, y + h - 0.22, z + side * 1.7));
    haloAt(x, y + h - 0.4, z + side * 1.7, 0xffd9a0, 1.1);
    chain.push(x, y + h - 0.3, z + side * 1.7);
  };

  // =====================================================================
  // JP Setu
  // =====================================================================
  const SPAN = 123, NSP = 20, X0 = C.JP_TRUSS0, X1 = X0 + SPAN * NSP, f = C.jpY, HW = C.JP_HW;
  const YT = C.JP_DECK - 0.9, YB = YT - 9.6, RAIL_Y = YB + 0.55;
  {
    const cp = [], sp = [];
    // deck slab + parapets + road all the way from the ring
    cp.push(paint(sweep(33, X1, cz - HW, cz + HW, f, -0.05, -0.6, 220), 0xbdb8ac));
    cp.push(paint(sweep(33, X0 + 2, cz - HW + 1.2, cz + HW - 1.2, f, -0.5, -2.3, 40), 0xb1ab9f));   // box girder of the approach
    for (const s of [-1, 1]) cp.push(paint(sweep(33, X1, cz + s * (HW - 0.18) - 0.18, cz + s * (HW - 0.18) + 0.18, f, 1.0, -0.05, 220), 0xd6d1c4));
    add(new THREE.Mesh(ribbon(33, X1, cz - HW + 0.36, cz + HW - 0.36, f, 0.01, 220), asphMat), { receive: true });
    // markings: solid edges, dashed centre
    const mk = [];
    for (const s of [-1, 1]) mk.push(ribbon(33, X1, cz + s * (HW - 0.75) - 0.08, cz + s * (HW - 0.75) + 0.08, f, 0.03, 220));
    for (let x = 40; x < X1; x += 9) mk.push(ribbon(x, x + 3.5, cz - 0.08, cz + 0.08, f, 0.03, 1));
    add(new THREE.Mesh(merge(mk.map((g) => { g.deleteAttribute('uv'); return g; })), lineMat));
    // approach piers (stay clear of the railway curving away underneath)
    for (const x of [62, 94, 126, 158, 190, 222]) {
      const top = f(x) - 2.3, b = ground(x);
      cp.push(paint(cyl(1.25, 1.4, top - 1.1 - b, 14, x, (top - 1.1 + b) / 2, cz), 0xaaa498));
      cp.push(paint(box(2.4, 1.1, 8.6, x, top - 0.55, cz), 0xaaa498));
    }
    // the steel truss: road on top, railway inside
    const col = 0x666d73;
    for (let s = 0; s < NSP; s++) {
      const a = X0 + s * SPAN + 0.6, b = a + SPAN - 1.2;
      for (const zz of [cz - 4.9, cz + 4.9]) trussPlane(sp, a, b, zz, YB, YT, 12, col);
      const p = (b - a) / 12;
      for (let i = 0; i <= 12; i++) {
        const x = a + i * p;
        beam(sp, x, YT, cz - 4.9, x, YT, cz + 4.9, 0.55, col);                      // deck cross girders
        beam(sp, x, YB, cz - 4.9, x, YB, cz + 4.9, 0.6, col);                       // floor beams
        if (i < 12) { beam(sp, x, YB + 0.2, cz - 4.9, x + p, YB + 0.2, cz + 4.9, 0.25, col); beam(sp, x, YT - 0.25, cz + 4.9, x + p, YT - 0.25, cz - 4.9, 0.25, col); }
      }
      // rail deck + rails inside
      sp.push(paint(box(b - a, 0.35, 6.6, (a + b) / 2, YB + 0.25, cz), 0x55595c));
      for (const r of [-0.76, 0.76]) sp.push(paint(box(b - a, 0.16, 0.1, (a + b) / 2, RAIL_Y, cz + r), 0x3a3836));
    }
    // twin-column piers on well foundations
    for (let s = 0; s <= NSP; s++) {
      const x = X0 + s * SPAN, b = ground(x), top = YB - 0.9;
      for (const zz of [cz - 4.3, cz + 4.3]) cp.push(paint(cyl(1.55, 1.75, top - b, 16, x, (top + b) / 2, zz), 0xa7a195));
      cp.push(paint(box(3.6, 1.6, 12.4, x, top + 0.3, cz), 0xa7a195));
      if (x > C.WATER_X) cp.push(paint(cyl(3.6, 3.8, 2.4, 18, x, C.WATER_Y + 0.6, cz), 0x8e887c));
    }
    add(new THREE.Mesh(merge(cp), conc), { shadow: true, receive: true });
    add(new THREE.Mesh(merge(sp), steelJP), { shadow: true, receive: true });
    // lamps, night pools, water reflections
    for (let x = 46, i = 0; x < X1; x += 19, i++) {
      const s = i % 2 ? 1 : -1, z = cz + s * (HW - 0.35);
      lampPost(x, f(x) + 1.0, z, -s);
      pools.push(onDeck(decal(x, z - s * 2.6, 0, 12, 11, 0, 0xfff0d8, 0.42), f, 0.06));
      if (i % 2 && x > C.WATER_X + 20 && x < 1150) streaks.push(decal(x, cz + 62, C.WATER_Y + 0.03, 2.4, 120, 0, 0xffc070, 0.45));
    }
    // direction gantry at the start of the approach + far-bank barricade (edge of the map)
    const sg = TX.signTexture(['सोनपुर · हाजीपुर · छपरा', 'SONPUR · HAJIPUR · CHHAPRA  →  JP SETU'], { w: 1024, h: 256, bg: '#0d5a2a', fg: '#ffffff', border: '#ffffff', font: (j) => (j === 0 ? 'bold 64px "Kohinoor Devanagari", "Noto Sans Devanagari", Arial' : 'bold 46px Arial') });
    const sm = new THREE.MeshStandardMaterial({ map: sg, emissiveMap: sg, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6, side: THREE.DoubleSide });
    onNight((n) => { sm.emissiveIntensity = n * 0.55; });
    const gx = 58, gy = f(gx) + 1.0;
    const board = new THREE.PlaneGeometry(9.5, 2.4); board.rotateY(-Math.PI / 2); board.translate(gx, gy + 6.4, cz);
    add(new THREE.Mesh(board, sm));
    const gf = [paint(box(0.3, 2.6, 9.8, gx + 0.2, gy + 6.4, cz), 0x30343a)];
    for (const s of [-1, 1]) gf.push(paint(cyl(0.22, 0.26, 7.8, 8, gx + 0.2, gy + 3.9, cz + s * (HW - 0.2)), 0x8a8f94));
    gf.push(paint(box(0.4, 0.4, 2 * HW, gx + 0.2, gy + 7.7, cz), 0x8a8f94));
    const bar = [];
    for (let z = -HW + 0.8; z < HW; z += 1.6) bar.push(paint(box(0.5, 0.9, 1.4, C.JP_END + 6, C.JP_DECK + 0.45, cz + z), Math.round(z / 1.6) % 2 ? 0xf0f0f0 : 0xd02020));
    add(new THREE.Mesh(merge([...gf, ...bar]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })), { shadow: true });
  }

  // ---------- railway: truss -> viaduct curving away south over the floodplain ----------
  const rail = { x: [], z: [] };
  {
    const pts = [];
    for (let x = X1 + 300; x > X0; x -= 1) pts.push([x, cz]);
    const RC = 220;
    for (let a = Math.PI / 2; a < Math.PI; a += 1 / RC) pts.push([X0 + RC * Math.cos(a), cz - RC + RC * Math.sin(a)]);
    for (let z = cz - RC; z > cz - RC - 1400; z -= 1) pts.push([X0 - RC, z]);
    for (const p of pts) { rail.x.push(p[0]); rail.z.push(p[1]); }
    rail.n = pts.length;
    // viaduct for the part outside the truss (every 1 m point -> 6 m deck pieces)
    const vp = [];
    for (let i = X1 + 300 - X0; i < pts.length - 6; i += 6) {
      const a = pts[i], b = pts[i + 6], yaw = Math.atan2(b[0] - a[0], b[1] - a[1]), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const g = new THREE.BoxGeometry(6.4, 0.9, 6.3); g.rotateY(yaw); g.translate(mx, RAIL_Y - 0.65, mz); vp.push(paint(g, 0xb5afa3));
      for (const r of [-0.76, 0.76]) { const q = new THREE.BoxGeometry(0.1, 0.16, 6.3); q.translate(r, 0, 0); q.rotateY(yaw); q.translate(mx, RAIL_Y, mz); vp.push(paint(q, 0x3a3836)); }
      for (const r of [-3.1, 3.1]) { const q = new THREE.BoxGeometry(0.2, 0.9, 6.3); q.translate(r, 0, 0); q.rotateY(yaw); q.translate(mx, RAIL_Y, mz); vp.push(paint(q, 0xcfc9bc)); }
      if ((i / 6) % 5 === 0) { const gy = -C.EMB - 1; vp.push(paint(box(1.6, RAIL_Y - 1.1 - gy, 4.6, mx, (RAIL_Y - 1.1 + gy) / 2, mz, yaw), 0xa7a195)); }
    }
    add(new THREE.Mesh(merge(vp), conc), { shadow: true, receive: true });
  }
  // ---------- the train (WAP-7 style loco + LHB coaches) ----------
  {
    const mkTex = (draw, w = 1024, h = 128) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
    const coachSide = (lit) => (g, w, h) => {
      g.fillStyle = lit ? '#000' : '#8a1f1f'; g.fillRect(0, 0, w, h);
      if (!lit) { g.fillStyle = '#b9b9b2'; g.fillRect(0, 34, w, 4); g.fillRect(0, 74, w, 4); g.fillStyle = '#5e1414'; g.fillRect(0, h - 10, w, 10); }
      for (let x = 70; x < w - 70; x += 52) { g.fillStyle = lit ? '#ffd796' : '#1a2026'; g.fillRect(x, 42, 36, 27); }
      if (!lit) { g.fillStyle = '#4a1010'; for (const x of [14, w - 50]) g.fillRect(x, 26, 36, 92); }
    };
    const locoSide = (g, w, h) => {
      g.fillStyle = '#ece4cf'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#b3261e'; g.fillRect(0, 70, w, 58);
      g.fillStyle = '#1f3f8a'; g.fillRect(0, 62, w, 8);
      g.fillStyle = '#1a2026'; g.fillRect(24, 22, 70, 34); g.fillRect(w - 94, 22, 70, 34);
      g.fillStyle = '#7a7a76'; for (let x = 180; x < w - 180; x += 40) g.fillRect(x, 18, 24, 36);
    };
    const flatUV = (geo, u, v) => { const uv = geo.attributes.uv; for (let i = 8; i < 24; i++) uv.setXY(i, u, v); return geo; };
    // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 verts each): keep sides (+x/-x) textured
    const body = (L) => { const g = new THREE.BoxGeometry(3.1, 3.3, L); g.translate(0, 2.75, 0); return flatUV(g, 0.5, 0.97); };
    const cMat = new THREE.MeshStandardMaterial({ map: mkTex(coachSide(false)), emissiveMap: mkTex(coachSide(true)), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.5, metalness: 0.2 });
    const lMat = new THREE.MeshStandardMaterial({ map: mkTex(locoSide), roughness: 0.5, metalness: 0.2 });
    onNight((n) => { cMat.emissiveIntensity = n * 1.2; });
    const NC = 18, CL = 22.3, GAP = 1.0, LL = 20.5;
    const frame = (L, roofC) => merge([
      paint(new THREE.CylinderGeometry(1.75, 1.75, L, 12, 1, false, Math.PI - 0.9, 1.8).rotateX(Math.PI / 2).scale(1.13, 0.55, 1).translate(0, 3.8, 0), roofC),
      paint(box(2.6, 0.6, 2.8, 0, 0.75, L / 2 - 3), 0x222426), paint(box(2.6, 0.6, 2.8, 0, 0.75, -L / 2 + 3), 0x222426),
      paint(box(2.2, 0.5, L - 2, 0, 0.95, 0), 0x2b2d30),
    ]);
    const fMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 });
    const coachB = new THREE.InstancedMesh(body(CL), cMat, NC), coachF = new THREE.InstancedMesh(frame(CL, 0x7c8186), fMat, NC);
    const locoB = new THREE.InstancedMesh(body(LL), lMat, 1), locoF = new THREE.InstancedMesh(frame(LL, 0x9a9c98), fMat, 1);
    for (const m of [coachB, coachF, locoB, locoF]) { m.frustumCulled = false; m.castShadow = true; add(m); }
    // headlamp
    const hp = new Float32Array(3), hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.BufferAttribute(hp, 3));
    const hm = new THREE.PointsMaterial({ size: 5, map: TX.dotTexture(), color: 0xfff2d0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    onNight((n) => { hm.opacity = 0.25 + n * 0.75; });
    const hpt = new THREE.Points(hg, hm); hpt.frustumCulled = false; add(hpt);
    const st = { s: 900, dir: 1, wait: 0 }, SP = 24, TRAIN = LL + NC * (CL + GAP), o = new THREE.Object3D();
    const at = (s, dir) => { // position along the rail at distance s in travel direction
      const u = Math.max(0, Math.min(rail.n - 2, dir > 0 ? s : rail.n - 1 - s)), i = Math.floor(u), t = u - i;
      const x = rail.x[i] + (rail.x[i + 1] - rail.x[i]) * t, z = rail.z[i] + (rail.z[i + 1] - rail.z[i]) * t;
      const j = Math.min(rail.n - 1, i + 3), h = Math.max(0, i - 3);
      let yaw = Math.atan2(rail.x[j] - rail.x[h], rail.z[j] - rail.z[h]); if (dir < 0) yaw += Math.PI;
      return { x, z, yaw };
    };
    const put = (im, i, p) => { o.position.set(p.x, RAIL_Y + 0.08, p.z); o.rotation.set(0, p.yaw, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); };
    W.train = st;
    onTick((t, dt) => {
      if (st.wait > 0) { st.wait -= dt; return; }
      st.s += SP * dt;
      if (st.s > rail.n + TRAIN) { st.s = 0; st.dir = -st.dir; st.wait = 25 + R() * 30; }
      const head = at(st.s - LL / 2, st.dir); put(locoB, 0, head); put(locoF, 0, head);
      const hd = at(st.s, st.dir); hp[0] = hd.x; hp[1] = RAIL_Y + 3.0; hp[2] = hd.z; hg.attributes.position.needsUpdate = true;
      for (let i = 0; i < NC; i++) { const p = at(st.s - LL - GAP - (i + 0.5) * (CL + GAP), st.dir); put(coachB, i, p); put(coachF, i, p); }
      for (const m of [coachB, coachF, locoB, locoF]) m.instanceMatrix.needsUpdate = true;
    });
  }

  // =====================================================================
  // Atal Path flyover into the city
  // =====================================================================
  {
    const AH = C.ATAL_HW, xa = C.ATAL_END - 520, flat = () => 0, cp = [];
    cp.push(paint(sweep(xa, -33, cz - AH, cz + AH, flat, -0.02, -0.55, 1), 0xbdb8ac));
    for (const s of [-1, 1]) {
      cp.push(paint(sweep(xa, -40, cz + s * 4.2 - 2.6, cz + s * 4.2 + 2.6, flat, -0.5, -2.3, 1), 0xb1ab9f));  // twin box girders
      cp.push(paint(sweep(xa, -33, cz + s * (AH - 0.18) - 0.18, cz + s * (AH - 0.18) + 0.18, flat, 1.0, -0.02, 1), 0xd6d1c4));
    }
    cp.push(paint(sweep(xa, -40, cz - 0.3, cz + 0.3, flat, 0.85, -0.02, 1), 0xd6d1c4));   // median barrier
    for (let x = -64; x > xa; x -= 32) {
      const b = -C.EMB;
      cp.push(paint(box(2.0, -3.4 - b, 3.2, x, (-3.4 + b) / 2, cz), 0xa7a195));
      const cap = new THREE.BoxGeometry(2.2, 1.2, 15.6); const pp = cap.attributes.position;
      for (let i = 0; i < pp.count; i++) if (pp.getY(i) < 0) pp.setZ(i, pp.getZ(i) * 0.35);
      cap.computeVertexNormals(); cap.translate(x, -2.9, cz); cp.push(paint(cap, 0xa7a195));
    }
    add(new THREE.Mesh(merge(cp), conc), { shadow: true, receive: true });
    add(new THREE.Mesh(ribbon(xa, -33, cz - AH + 0.36, cz + AH - 0.36, flat, 0.01, 40), asphMat), { receive: true });
    const mk = [];
    for (const s of [-1, 1]) {
      mk.push(ribbon(xa, -36, cz + s * (AH - 0.8) - 0.08, cz + s * (AH - 0.8) + 0.08, flat, 0.03, 1));
      mk.push(ribbon(xa, -36, cz + s * 0.75 - 0.07, cz + s * 0.75 + 0.07, flat, 0.03, 1));
      for (let x = -40; x > xa; x -= 9) mk.push(ribbon(x - 3.5, x, cz + s * 4.25 - 0.08, cz + s * 4.25 + 0.08, flat, 0.03, 1));
    }
    add(new THREE.Mesh(merge(mk.map((g) => { g.deleteAttribute('uv'); return g; })), lineMat));
    // twin-arm median lamps
    for (let x = -50; x > xa; x -= 36) {
      lamps.push(paint(cyl(0.1, 0.16, 10, 6, x, 0.85 + 5, cz), 0x8a8f94));
      for (const s of [-1, 1]) { lamps.push(paint(box(0.08, 0.08, 2.2, x, 10.7, cz + s * 1.1), 0x8a8f94)); heads.push(box(0.5, 0.14, 0.26, x, 10.6, cz + s * 2.1)); haloAt(x, 10.4, cz + s * 2.1, 0xffd9a0, 1.1); pools.push(decal(x, cz + s * 4.2, 0.06, 12, 12, 0, 0xfff0d8, 0.45)); }
    }
    const sg = TX.signTexture(['अटल पथ · बोरिंग रोड · राजा बाजार', '←  ATAL PATH · BORING ROAD · RAJA BAZAR'], { w: 1024, h: 256, bg: '#0d5a2a', fg: '#ffffff', border: '#ffffff', font: (j) => (j === 0 ? 'bold 60px "Kohinoor Devanagari", "Noto Sans Devanagari", Arial' : 'bold 42px Arial') });
    const sm = new THREE.MeshStandardMaterial({ map: sg, emissiveMap: sg, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6, side: THREE.DoubleSide });
    onNight((n) => { sm.emissiveIntensity = n * 0.55; });
    const gx = -58, board = new THREE.PlaneGeometry(7.4, 1.85); board.rotateY(Math.PI / 2); board.translate(gx, 7.2, cz + 4.2);
    add(new THREE.Mesh(board, sm));
    const gf = [paint(box(0.3, 2.0, 7.7, gx - 0.2, 7.2, cz + 4.2), 0x30343a), paint(cyl(0.22, 0.26, 8.4, 8, gx - 0.2, 4.2, cz + AH - 0.2), 0x8a8f94), paint(box(0.4, 0.4, AH, gx - 0.2, 8.3, cz + AH / 2), 0x8a8f94)];
    for (let z = -AH + 0.8; z < AH; z += 1.6) gf.push(paint(box(0.5, 0.9, 1.4, C.ATAL_END - 6, 0.45, cz + z), Math.round(z / 1.6) % 2 ? 0xf0f0f0 : 0xd02020));
    add(new THREE.Mesh(merge(gf), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })), { shadow: true });
  }

  // =====================================================================
  // Mahatma Gandhi Setu (Gai Ghat): concrete approach from the city, steel through-trusses over the river
  // =====================================================================
  {
    const S = C.SETU_Z, g = C.setuY, xs = C.SETU_FOOT - 420, T0 = 196, SSP = 121, NS = 18, T1 = T0 + SSP * NS;
    const cp = [], sp = [], col = 0xa3abb0, mk = [];
    for (const dz of [-C.SETU_LANE, C.SETU_LANE]) {
      const zc = S + dz, h = 4.6;
      cp.push(paint(sweep(xs, T1, zc - h, zc + h, g, -0.05, -0.6, 260), 0xb8b2a6));
      cp.push(paint(sweep(xs, T0 + 2, zc - h + 1.1, zc + h - 1.1, g, -0.5, -2.4, 70), 0xa9a397));
      for (const s of [-1, 1]) cp.push(paint(sweep(xs, T0, zc + s * (h - 0.18) - 0.18, zc + s * (h - 0.18) + 0.18, g, 1.0, -0.05, 70), 0xcdc7ba));
      add(new THREE.Mesh(ribbon(xs, T1, zc - h + 0.36, zc + h - 0.36, g, 0.01, 260), asphMat), { receive: true });
      for (const s of [-1, 1]) mk.push(ribbon(xs, T1, zc + s * (h - 0.75) - 0.08, zc + s * (h - 0.75) + 0.08, g, 0.03, 260));
      for (let x = xs + 10; x < T1; x += 9) mk.push(ribbon(x, x + 3.5, zc - 0.08, zc + 0.08, g, 0.03, 1));
      // through-truss spans
      const yb = C.SETU_DECK - 1.0, yt = yb + 9.2;
      for (let s = 0; s < NS; s++) {
        const a = T0 + s * SSP + 0.6, b = a + SSP - 1.2, p = (b - a) / 12;
        for (const zz of [zc - h - 0.3, zc + h + 0.3]) trussPlane(sp, a, b, zz, yb, yt, 12, col, 0.9, 0.5);
        for (let i = 1; i < 12; i++) {
          const x = a + i * p;
          beam(sp, x, yt, zc - h - 0.3, x, yt, zc + h + 0.3, 0.45, col);
          if (i < 11) beam(sp, x, yt, zc - h - 0.3, x + p, yt, zc + h + 0.3, 0.22, col);
        }
        // portal frames at both ends
        for (const x of [a + p, b - p]) { beam(sp, x, yt - 1.4, zc - h - 0.3, x, yt - 1.4, zc + h + 0.3, 0.6, col); }
      }
    }
    add(new THREE.Mesh(merge(mk.map((q) => { q.deleteAttribute('uv'); return q; })), lineMat));
    // approach piers: wall piers under both carriageways (one sits on the Ganga Path median)
    const pierXs = [];
    for (let x = xs + 40; x < T0 - 10; x += 34) if (x < -26 || x > 30) pierXs.push(x);
    pierXs.push(-26, 0, T0 - 4);
    for (const x of pierXs) {
      const top = g(x) - 2.5, b = x < -36 ? -C.EMB : x < 22 ? (x > -16.3 ? 0.15 : -C.EMB) : ground(x);
      if (top - b < 2) continue;
      const w = Math.abs(x) < 1 ? 1.4 : 2.2;
      cp.push(paint(box(w, top - b, 19.5, x, (top + b) / 2, S), 0xa59f92));
      cp.push(paint(box(w + 0.6, 0.9, 22, x, top + 0.2, S), 0xa59f92));
    }
    W.addOBB(0, S, 0.75, 9.8);
    // river piers with cutwaters
    for (let s = 0; s <= NS; s++) {
      const x = T0 + s * SSP, b = ground(x), top = C.SETU_DECK - 1.6;
      cp.push(paint(box(4.2, top - b, 20, x, (top + b) / 2, S), 0xa59f92));
      for (const e of [-1, 1]) cp.push(paint(cyl(2.1, 2.1, top - b, 14, x, (top + b) / 2, S + e * 10), 0xa59f92));
      cp.push(paint(box(5.4, 1.4, 23, x, top - 0.2, S), 0x9b958a));
    }
    add(new THREE.Mesh(merge(cp), conc), { shadow: true, receive: true });
    add(new THREE.Mesh(merge(sp), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 })), { shadow: true, receive: true });
    // lamps on the outer edges, reflections on the river
    for (let x = xs + 20, i = 0; x < T1; x += 35, i++) for (const s of [-1, 1]) {
      const z = S + s * (C.SETU_LANE + 4.6) - s * 0.3;
      if (x < T0) { lampPost(x, g(x) + 1.0, z, -s, 8); pools.push(onDeck(decal(x, z - s * 2.4, 0, 11, 10, 0, 0xfff0d8, 0.4), g, 0.06)); }
      else { haloAt(x, C.SETU_DECK + 7.6, z - s * 1.2, 0xffd9a0, 1.0); chain.push(x, C.SETU_DECK + 7.7, z - s * 1.2); }
      if (x > C.WATER_X + 20 && x < 1150 && s < 0) streaks.push(decal(x, S - 66, C.WATER_Y + 0.03, 2.4, 120, 0, 0xffc070, 0.45));
      if (x >= T0) heads.push(box(0.45, 0.12, 0.3, x, C.SETU_DECK + 7.85, z - s * 1.2));
    }
  }

  add(new THREE.Mesh(merge(lamps), metal), { shadow: true });
  // the chain of bridge lamps stays readable across the river at night (no fog on these)
  { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(chain, 3));
    const m = new THREE.PointsMaterial({ size: 1.6, map: TX.dotTexture(), color: 0xffcf8a, fog: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    onNight((n) => { m.opacity = n * 0.85; });
    const p = new THREE.Points(g, m); p.renderOrder = 3; add(p); }
  add(new THREE.Mesh(merge(heads), lampHeadMat));
}
