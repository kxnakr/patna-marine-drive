import * as THREE from 'three';

// ScorpioS11: the classic (boxy) Mahindra Scorpio, S11 trim, in Z-black: deep black clear-coat,
// gloss black alloys, chrome grille, dark tinted glass and HSRP number plates front and rear.
export const SCORPIO_S11 = 'ScorpioS11';
export const Z_BLACK = new THREE.Color().setRGB(0.0042, 0.0046, 0.0054);   // linear; about #0b0c0d in sRGB
export const PLATE_TEXT = 'BR 01 CX 0001';   // fictional fancy number

// ---------- HSRP plate ----------
// 1000 x 240 px = 500 x 120 mm. White retro-reflective sheet on aluminium, embossed black border and
// characters, blue IND band with a chakra-like hologram, laser-etched serial. The bump map lifts the
// embossed parts so the plate catches light like stamped metal.
let _plate;
function plateTextures() {
  if (_plate) return _plate;
  const W = 1000, H = 240;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')]; };
  const [c, g] = mk(), [cb, b] = mk();
  const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
  g.fillStyle = '#a9acae'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#f3f4f0'; rr(g, 5, 5, W - 10, H - 10, 16); g.fill();
  // faint retro-reflective "INDIA" watermark at 45 degrees
  g.save(); g.translate(W / 2, H / 2); g.rotate(-Math.PI / 4);
  g.font = '600 15px Helvetica, Arial, sans-serif'; g.fillStyle = 'rgba(90,110,140,0.06)';
  for (let y = -620, k = 0; y < 620; y += 26, k++) for (let x = -620; x < 620; x += 74) g.fillText('INDIA', x + (k % 2) * 37, y);
  g.restore();
  b.fillStyle = '#000'; b.fillRect(0, 0, W, H);
  // embossed border
  for (const [ctx, col] of [[g, '#141516'], [b, '#fff']]) { ctx.strokeStyle = col; ctx.lineWidth = 7; rr(ctx, 16, 16, W - 32, H - 32, 14); ctx.stroke(); }
  // blue IND band with the chakra hologram
  const bx = 24, bw = 92;
  g.fillStyle = '#1f4fa3'; rr(g, bx, 24, bw, H - 48, 6); g.fill();
  const cx = bx + bw / 2, cy = 80, R = 29;
  const holo = g.createRadialGradient(cx - 8, cy - 8, 2, cx, cy, R + 4);
  holo.addColorStop(0, '#e3f1ff'); holo.addColorStop(0.45, '#8bb9ee'); holo.addColorStop(1, '#3a70c6');
  g.fillStyle = holo; g.beginPath(); g.arc(cx, cy, R + 3, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#0d2f74'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R - 2, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 1.6; g.beginPath();
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; g.moveTo(cx + Math.cos(a) * 5, cy + Math.sin(a) * 5); g.lineTo(cx + Math.cos(a) * (R - 3), cy + Math.sin(a) * (R - 3)); }
  g.stroke(); g.fillStyle = '#0d2f74'; g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.font = 'bold 40px Helvetica, Arial, sans-serif'; g.fillText('IND', cx, 176);
  // laser-etched serial (fictional)
  g.fillStyle = 'rgba(30,30,34,0.7)'; g.font = '600 13px Menlo, monospace'; g.textAlign = 'left';
  g.fillText('0004417962', bx + bw + 14, H - 25);
  // registration: condensed bold, stamped
  const drawText = (ctx, col, dx = 0, dy = 0) => {
    ctx.save(); ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 150px "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.translate((bx + bw + W - 24) / 2 + dx, H / 2 + 6 + dy); ctx.scale(0.8, 1);
    ctx.fillText(PLATE_TEXT, 0, 0, (W - bx - bw - 60) / 0.8); ctx.restore();
  };
  drawText(g, 'rgba(255,255,255,0.95)', -2, -2);   // light catch on the stamped edge
  drawText(g, 'rgba(0,0,0,0.35)', 2.5, 3);
  drawText(g, '#101113');
  drawText(b, '#fff');
  // snap locks
  for (const x of [176, W - 176]) for (const [ctx, col] of [[g, '#9a9ea0'], [b, '#bbb']]) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, 30, 7, 0, Math.PI * 2); ctx.fill(); }
  const [cs, s] = mk(); s.filter = 'blur(1.6px)'; s.drawImage(cb, 0, 0);
  const map = new THREE.CanvasTexture(c), bump = new THREE.CanvasTexture(cs);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, bump]) t.anisotropy = 8;
  _plate = new THREE.MeshStandardMaterial({ name: 'hsrp_plate', map, bumpMap: bump, bumpScale: 2.5, roughness: 0.38, metalness: 0.15, envMapIntensity: 0.75 });
  return _plate;
}

// Plate positions on this model (vehicle space, +z = front). Real HSRP: 500 x 120 mm.
const PLATES = [
  { x: 0.150, y: 0.685, z: -2.047, ry: Math.PI },   // rear, on the tail door (offset like the real car's)
  { x: 0, y: 0.5, z: 2.2, ry: 0 },                   // front, on the bumper face
];
function plates() {
  const geo = new THREE.PlaneGeometry(0.5, 0.12);
  return PLATES.map((p) => {
    const m = new THREE.Mesh(geo, plateTextures());
    m.name = 'plate_' + (p.ry ? 'rear' : 'front');
    m.position.set(p.x, p.y, p.z); m.rotation.y = p.ry;
    return m;
  });
}

// Re-finish the freshly loaded (unshared) classic Scorpio.
export function finishScorpioS11(node, partName) {
  const done = new Map();
  const swap = (o, key, make) => { if (!done.has(key)) done.set(key, make(o.material)); o.material = done.get(key); };
  node.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material.name, wheel = partName(o, node).startsWith('wheel');
    if (name === 'Body_d2') swap(o, 'paint', (m) => new THREE.MeshPhysicalMaterial({
      // solid Z-black under a sharp clear-coat (toned down: the sky probe would wash black out to grey)
      name: 'z_black', userData: { paint: true }, color: Z_BLACK, roughness: 0.22, metalness: 0,
      specularIntensity: 0.35, clearcoat: 0.5, clearcoatRoughness: 0.03, side: m.side }));
    else if (name === 'black_int') swap(o, 'trim', () => new THREE.MeshStandardMaterial({
      name: 'black_trim', color: 0x0c0d0e, roughness: 0.55, metalness: 0.05 }));
    else if (/^Mat_landstal_01[23]$/.test(name)) swap(o, 'chrome', () => new THREE.MeshStandardMaterial({
      name: 'chrome', color: 0xdde2e6, metalness: 1, roughness: 0.08, envMapIntensity: 1.6 }));
    else if (name === 'New_Material_6_d1') o.visible = false;   // blank plate quad: the HSRP sits here
    else if (o.material.transparent && !wheel && o.material.color?.r < 0.3) swap(o, 'glass', (src) => {
      const t = src.clone(); t.setValues({ name: 'glass_tint', color: 0x0a0e11, opacity: 0.82, envMapIntensity: 1.5 }); return t;
    });
  });
  const body = node.getObjectByName('body_' + SCORPIO_S11) || node;
  for (const p of plates()) body.add(p);
}

// The model has no separate lamp meshes: fit the glow quads to the real lamp shapes
// (twin-pod headlamps in the front, tall vertical lamps on the D-pillars).
export function scorpioS11Lamps(vd) {
  const quads = (list) => {
    const gs = list.map(([w, h, x, y, z, ry]) => new THREE.PlaneGeometry(w, h).rotateY(ry).translate(x, y, z).toNonIndexed());
    const pos = [], uv = [];
    for (const g of gs) { pos.push(...g.attributes.position.array); uv.push(...g.attributes.uv.array); }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    out.computeVertexNormals();
    return out;
  };
  const H = SCORPIO_S11_LAMPS;
  vd.head = quads(H.head); vd.tail = quads(H.tail);
}
const SCORPIO_S11_LAMPS = {
  head: [[0.42, 0.26, 0.62, 0.98, 2.13, 0], [0.42, 0.26, -0.62, 0.98, 2.13, 0]],
  tail: [[0.13, 0.44, 0.76, 1.08, -2.08, Math.PI], [0.13, 0.44, -0.76, 1.08, -2.08, Math.PI]],
};
