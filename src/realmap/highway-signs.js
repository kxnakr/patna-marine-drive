// [rx-road] NHAI / PWD style highway signs: green (or blue) retro-reflective sheeting, white border and legend,
// Hindi (Noto Sans Devanagari, OFL) over English (Overpass, OFL, a Highway Gothic revival), right-hand distance
// column, proper highway arrows, dust and weathering. Hardware: galvanised CHS posts with base plates and bolts,
// back channels and stiffeners, U-bolt clamps, and a cantilever truss gantry for the junction direction signs.
// All boards share texture atlases (one draw call per 10 boards); all steel is one merged mesh.
import * as THREE from 'three';
import { galvanisedLook } from './road-look.js';

export const FONT_DEVA = '"RXDeva", "Noto Sans Devanagari", "Kohinoor Devanagari", sans-serif';
export const FONT_HWY = '"RXHwy", "Overpass", "Helvetica Neue", Arial, sans-serif';
const BG = { green: ['#0d6a3c', '#0b5d35'], blue: ['#0f4f96', '#0c4482'] };

const KEEP = new Set(['PMCH', 'AIIMS', 'NH', 'SH', 'J.P.', 'R', 'M.G.']);
const title = (s) => s.split(' ').map((w) => (KEEP.has(w) || /\.\w*\./.test(w) || /^\d/.test(w) || w.length < 2) ? w : w[0] + w.slice(1).toLowerCase()).join(' ');
const ARROWS = { '←': -Math.PI / 2, '→': Math.PI / 2, '↑': 0, '↖': -Math.PI / 4, '↗': Math.PI / 4 };

// lines = [hindi, english] in the old format (' · ' separators, trailing arrow, 'NAME 6 km' parts) -> rows
export function parseSign(lines) {
  let [hi = '', en = ''] = lines;
  let arrow = null;
  for (const a of Object.keys(ARROWS)) if (en.trim().endsWith(a) || hi.trim().endsWith(a)) { arrow = a; hi = hi.replace(a, '').trim(); en = en.replace(a, '').trim(); }
  const ep = en.split(' · '), hp = hi.split(' · ');
  if (ep.length > 1 && ep.every((p) => / \d+ km$/.test(p))) {
    return { arrow, rows: ep.map((p, k) => { const m = p.match(/^(.*) (\d+) km$/); return { en: title(m[1]), hi: (hp[k] || '').replace(/\s*\d+$/, ''), dist: m[2] }; }) };
  }
  return { arrow, rows: [{ hi, en: title(en).replace(/ · /g, ' – ') }] };
}

function arrowPath(g, x, y, rot, s) {
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s);
  g.beginPath();
  // NH arrow: long shaft, broad open head
  const P = [[-0.09, 0.5], [-0.09, -0.12], [-0.3, -0.12], [0, -0.5], [0.3, -0.12], [0.09, -0.12], [0.09, 0.5]];
  P.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
  g.closePath(); g.fill(); g.restore();
}

// draws a sign face into g over a W x H box (canvas px), already scaled by the caller
function drawFace(g, W, H, spec, rnd) {
  const [c0, c1] = BG[spec.bg] || BG.green;
  const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, c0); grd.addColorStop(1, c1);
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  // UV-faded sheeting toward the top, uneven
  for (let k = 0; k < 6; k++) { const r = g.createRadialGradient(rnd() * W, rnd() * H * 0.4, 0, rnd() * W, rnd() * H * 0.4, W * (0.2 + rnd() * 0.3)); r.addColorStop(0, 'rgba(190,200,190,0.07)'); r.addColorStop(1, 'rgba(190,200,190,0)'); g.fillStyle = r; g.fillRect(0, 0, W, H); }
  // prismatic micro-pattern of the retro-reflective sheeting
  g.globalAlpha = 0.035; g.strokeStyle = '#ffffff'; g.lineWidth = 1;
  for (let x = -H; x < W; x += 7) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + H, H); g.stroke(); }
  g.globalAlpha = 1;
  const m = H * 0.06, bw = Math.max(3, H * 0.028);
  g.strokeStyle = '#eef0ea'; g.lineWidth = bw;
  g.beginPath(); g.roundRect(m, m, W - 2 * m, H - 2 * m, H * 0.07); g.stroke();
  g.fillStyle = '#f2f3ee'; g.textBaseline = 'middle';
  const rows = spec.rows, n = rows.length;
  const arrowW = spec.arrow ? H * (n > 1 ? 0.5 : 0.62) : 0, distW = rows.some((r) => r.dist) ? W * 0.13 : 0;
  const x0 = m + bw + W * 0.03 + (spec.arrow && ARROWS[spec.arrow] <= 0 ? arrowW : 0), x1 = W - m - bw - W * 0.03 - distW - (spec.arrow && ARROWS[spec.arrow] > 0 ? arrowW : 0);
  const inner = H - 2 * (m + bw), rowH = inner / n;
  rows.forEach((r, k) => {
    const cy = m + bw + rowH * (k + 0.5), center = !spec.arrow && !r.dist;
    g.textAlign = center ? 'center' : 'left';
    const tx = center ? W / 2 : x0, maxW = x1 - x0;
    const fh = Math.min(rowH * 0.4, H * 0.27), fe = Math.min(rowH * 0.33, H * 0.22);
    g.font = `600 ${fh.toFixed(0)}px ${FONT_DEVA}`;
    g.fillText(r.hi, tx, cy - rowH * 0.19, maxW);
    g.font = `700 ${fe.toFixed(0)}px ${FONT_HWY}`;
    g.fillText(r.en, tx, cy + rowH * 0.22, maxW);
    if (r.dist) { g.textAlign = 'right'; g.font = `700 ${(rowH * 0.42).toFixed(0)}px ${FONT_HWY}`; g.fillText(r.dist, W - m - bw - W * 0.035, cy + rowH * 0.03); }
    if (k > 0) { g.fillRect(m + bw + W * 0.02, m + bw + rowH * k - 1.5, W - 2 * (m + bw) - W * 0.04, 3); }
  });
  if (spec.arrow) {
    const rot = ARROWS[spec.arrow], right = rot > 0, ax = right ? W - m - bw - arrowW * 0.55 - distW : m + bw + arrowW * 0.55;
    arrowPath(g, ax, H / 2, rot, Math.min(arrowW * 1.05, inner * 0.8));
  }
  weatherSign(g, W, H, rnd);
}

// dust settling toward the bottom edge, streaks from the top clamps, grime and a few scratches
export function weatherSign(g, W, H, rnd = Math.random) {
  const d = g.createLinearGradient(0, H * 0.45, 0, H);
  d.addColorStop(0, 'rgba(150,128,96,0)'); d.addColorStop(1, 'rgba(150,128,96,0.2)');
  g.fillStyle = d; g.fillRect(0, 0, W, H);
  for (let k = 0; k < 22; k++) {
    const x = rnd() * W, len = H * (0.15 + rnd() * 0.6);
    const s = g.createLinearGradient(0, 0, 0, len); s.addColorStop(0, `rgba(70,60,45,${(0.05 + rnd() * 0.08).toFixed(3)})`); s.addColorStop(1, 'rgba(70,60,45,0)');
    g.fillStyle = s; g.fillRect(x, 0, 1 + rnd() * 3, len);
  }
  for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${rnd() < 0.6 ? '95,80,60' : '220,215,200'},${(rnd() * 0.12).toFixed(3)})`; const y = H * Math.sqrt(rnd()); g.fillRect(rnd() * W, y, 1 + rnd() * 2, 1 + rnd() * 2); }
  g.strokeStyle = 'rgba(230,230,220,0.07)'; g.lineWidth = 1;
  for (let k = 0; k < 6; k++) { const x = rnd() * W, y = rnd() * H; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * W * 0.2, y + (rnd() - 0.5) * H * 0.1); g.stroke(); }
}

const SLOT_W = 1024, SLOT_H = 404, PER = 10;   // 2 x 5 slots in a 2048 x 2048 atlas
function atlasFor(specs, rnd) {
  const out = [];
  for (let a = 0; a < specs.length; a += PER) {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 2048;
    const g = c.getContext('2d');
    g.fillStyle = '#0b5d35'; g.fillRect(0, 0, 2048, 2048);
    specs.slice(a, a + PER).forEach((sp, k) => {
      const sx = (k % 2) * SLOT_W, sy = Math.floor(k / 2) * SLOT_H;
      const W = SLOT_W, H = SLOT_W * sp.h / sp.w;
      g.save(); g.beginPath(); g.rect(sx, sy, SLOT_W, SLOT_H); g.clip();
      g.translate(sx, sy); g.scale(1, SLOT_H / H);
      drawFace(g, W, H, sp, rnd);
      g.restore();
      sp.uv = [sx / 2048, 1 - (sy + SLOT_H) / 2048, (sx + SLOT_W) / 2048, 1 - sy / 2048];
      sp.atlas = out.length;
    });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true;
    out.push(t);
  }
  return out;
}

// ---- tiny geometry helpers (merged into one BufferGeometry per material)
class Geo {
  constructor() { this.parts = []; }
  add(g, m) { g.applyMatrix4(m); this.parts.push(g.index ? g.toNonIndexed() : g); }
  box(w, h, d, m) { this.add(new THREE.BoxGeometry(w, h, d), m); }
  cyl(r0, r1, h, seg, m) { this.add(new THREE.CylinderGeometry(r0, r1, h, seg), m); }
  merge() {
    let n = 0; for (const p of this.parts) n += p.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
    for (const p of this.parts) { pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); if (p.attributes.uv) uv.set(p.attributes.uv.array, o * 2); o += p.attributes.position.count; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.computeBoundingSphere(); return g;
  }
}

// signs: [{ lines, x, y, z, yaw, w, h, bg ('#0b4f9c' = blue), post?, kind?: 'post'|'cantilever'|'truss', nx, nz, reach }]
export function buildHighwaySigns(signs, { onNight, rnd = Math.random } = {}) {
  const specs = signs.map((s) => {
    const p = parseSign(s.lines);
    const blue = /4f9|4f96|0b4f|blue/i.test(s.bg || '');
    const kind = s.kind || (s.post ? 'post' : 'truss');
    let w = s.w, h = s.h;
    if (kind === 'cantilever') { w = Math.max(w, 5.4); h = Math.max(h, 2.4); }
    if (p.rows.length > 1) h = Math.max(h, 0.85 * p.rows.length + 0.3);
    return { ...s, ...p, bg: blue ? 'blue' : 'green', kind, w, h };
  });
  const atl = atlasFor(specs, rnd);
  const mats = atl.map((t) => {
    const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.42, metalness: 0.0 });
    onNight?.((n) => { m.emissiveIntensity = n * 0.42; });
    return m;
  });
  const faces = atl.map(() => []), steel = new Geo(), conc = new Geo();
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
  // local frame of a sign: x across the board, y up, z toward the traffic it faces
  const place = (sp, x, y, z, rx = 0, rz = 0) => {
    Q.setFromAxisAngle(Y, sp.yaw); V.set(x, y, z).applyQuaternion(Q);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(sp.x + V.x, sp.y + V.y, sp.z + V.z), Q, S1);
    if (rx || rz) m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)));
    return m;
  };
  const bolts = (sp, x, y, z, s) => {   // base plate with 4 anchor bolts and nuts
    steel.box(s, 0.025, s, place(sp, x, y + 0.0125, z));
    for (const bx of [-1, 1]) for (const bz of [-1, 1]) {
      steel.cyl(0.012, 0.012, 0.07, 6, place(sp, x + bx * s * 0.36, y + 0.06, z + bz * s * 0.36));
      steel.cyl(0.024, 0.024, 0.022, 6, place(sp, x + bx * s * 0.36, y + 0.035, z + bz * s * 0.36));
    }
  };
  const board = (sp, cx, cy, cz) => {
    const { w, h } = sp, g = new THREE.PlaneGeometry(w, h), [u0, v0, u1, v1] = sp.uv, uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) ? u1 : u0, uv.getY(k) ? v1 : v0);
    g.applyMatrix4(place(sp, cx, cy, cz + 0.016));
    faces[sp.atlas].push(g);
    steel.box(w + 0.03, h + 0.03, 0.03, place(sp, cx, cy, cz));                          // aluminium panel + edge
    for (const fy of [-0.3, 0.3]) steel.box(w * 0.98, 0.07, 0.05, place(sp, cx, cy + h * fy, cz - 0.045));   // back channels
    const nst = Math.max(2, Math.round(w / 1.2));
    for (let k = 0; k <= nst; k++) steel.box(0.04, h * 0.94, 0.035, place(sp, cx - w * 0.47 + (w * 0.94) * k / nst, cy, cz - 0.033));   // stiffeners
  };
  for (const sp of specs) {
    const { w, h } = sp;
    if (sp.kind === 'post') {
      // on the parapet top: two CHS posts behind the board, base plates bolted to the barrier
      const lift = 2.2, cy = lift + h / 2, r = 0.057;
      board(sp, 0, cy, 0);
      for (const e of [-1, 1]) {
        const px = e * w * 0.3, top = cy + h / 2 + 0.05;
        steel.cyl(r, r, top, 12, place(sp, px, top / 2, -0.12));
        steel.cyl(r + 0.004, r + 0.004, 0.02, 12, place(sp, px, top, -0.12));          // cap
        bolts(sp, px, 0, -0.12, 0.26);
        for (const fy of [-0.3, 0.3]) steel.box(0.16, 0.05, 0.1, place(sp, px, cy + h * fy, -0.08));   // U-bolt clamps
      }
      steel.box(w * 0.6, 0.05, 0.05, place(sp, 0, lift * 0.55, -0.12));                // a tie between the posts
    } else if (sp.kind === 'cantilever') {
      // post outside the parapet on a concrete pedestal, a two-chord truss arm out over the lanes, board hung under it
      const reach = sp.reach ?? 6.5, clear = 5.6, cy = clear + h / 2, top = cy + h / 2 + 0.35;
      // the post stands `reach` m outward (local +x) of the board centre: on a pedestal on the embankment, or bolted
      // to the parapet top on a viaduct
      const px = reach, foot = sp.onDeck ? 1.0 : 0.2;
      if (!sp.onDeck) conc.box(0.9, 1.1, 0.9, place(sp, px, foot - 0.55, -0.3));
      bolts(sp, px, foot, -0.3, sp.onDeck ? 0.4 : 0.5);
      steel.cyl(0.14, 0.16, top - foot, 16, place(sp, px, (top + foot) / 2, -0.3));
      steel.box(0.06, 0.06, 0.3, place(sp, px, top + 0.03, -0.3));
      const dir = Math.sign(px) || 1, x0 = -dir * (w / 2 + 0.3), L = Math.abs(px - x0), xl = Math.min(x0, px);
      for (const yy of [cy + h * 0.32, top - 0.05]) steel.cyl(0.07, 0.07, L, 10, place(sp, (x0 + px) / 2, yy, -0.3, 0, Math.PI / 2));
      const nd = Math.max(3, Math.round(L / 1.1)), dy = top - 0.05 - (cy + h * 0.32);
      for (let k = 0; k < nd; k++) {   // zig-zag lacing between the chords
        const xa = xl + L * k / nd, xb = xl + L * (k + 1) / nd, len = Math.hypot(xb - xa, dy), ang = Math.atan2(dy, xb - xa) * (k % 2 ? -1 : 1);
        steel.cyl(0.03, 0.03, len, 6, place(sp, (xa + xb) / 2, cy + h * 0.32 + dy / 2, -0.3, 0, -Math.PI / 2 + ang));
      }
      for (const e of [-1, 1]) steel.cyl(0.025, 0.025, Math.hypot(0.8, 0.8), 6, place(sp, px - dir * 0.4, top - 0.45 + e * 0, -0.3, 0, dir * Math.PI / 4));   // knee brace
      for (const xx of [-w * 0.35, 0, w * 0.35]) steel.box(0.06, h * 0.75, 0.06, place(sp, xx, cy + h * 0.1, -0.16));   // hangers
      board(sp, 0, cy, 0);
    } else {
      // on a truss portal: board on two short brackets
      board(sp, 0, h / 2 + 0.3, 0);
      for (const e of [-1, 1]) steel.box(0.08, h + 0.5, 0.08, place(sp, e * w * 0.35, h / 2 + 0.3, -0.08));
    }
  }
  const meshes = [];
  faces.forEach((list, k) => { if (!list.length) return; const g = mergeFaces(list); const m = new THREE.Mesh(g, mats[k]); m.name = 'highway sign faces'; m.receiveShadow = true; meshes.push(m); });
  const st = new THREE.Mesh(steel.merge(), galvanisedLook()); st.castShadow = st.receiveShadow = true; st.name = 'sign steel'; meshes.push(st);
  if (conc.parts.length) { const cm = new THREE.Mesh(conc.merge(), new THREE.MeshStandardMaterial({ color: 0x9a958b, roughness: 0.95 })); cm.castShadow = cm.receiveShadow = true; meshes.push(cm); }
  if (typeof location !== 'undefined' && location.search.includes('capture')) window.__rxSigns = specs.map(({ x, y, z, yaw, kind, w, h }) => ({ x, y, z, yaw, kind, w, h }));
  return meshes;
}

function mergeFaces(list) {
  const geo = new Geo(); for (const g of list) geo.parts.push(g.index ? g.toNonIndexed() : g); return geo.merge();
}
