// Facade atlas for the Patna mohalla houses (procedural canvas, no external images).
// 8 x 8 cells of 256 px; one cell = one bay (3.2 m) x one storey (3.2 m), 80 px per metre.
// RGB = surface colour, A = tint mask (1 = plaster that takes the house colour from the vertex colour,
// 0 = keeps its own colour: glass, grills, doors, shutters, bricks, raw cement, tin).
// A second atlas holds the night emission of the window glass.
import * as THREE from 'three';
import { rng } from './geo.js';

export const CELLS = 8, CPX = 256, CELL_M = 3.2;
const PX = CPX / CELL_M, SIZE = CELLS * CPX;

// cell ids (col, row)
export const CELL = {
  win: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [7, 0]],   // upper-floor window bays on plaster
  balconyDoor: [5, 0], bathroom: [6, 0],
  shopShut: [[0, 1], [4, 1]], shopOpen: [[1, 1], [5, 1]], door: [2, 1], groundWin: [3, 1], posters: [6, 1], stairOpen: [7, 1],
  side: [[0, 2], [1, 2], [2, 2], [3, 2], [6, 2], [7, 2]], sideWin: [[4, 2], [5, 2]],
  brick: [0, 3], brickWin: [1, 3], brickGrill: [2, 3], brickDoor: [3, 3], frameOpen: [4, 3], brickPlain: [5, 3], cement: [6, 3], cementWin: [7, 3],
  bwall: [0, 4], bwallBrick: [1, 4], gate: [2, 4], bwallAd: [3, 4], roof: [4, 4], parapetIn: [5, 4], tin: [6, 4], tinBlue: [7, 4],
  apt: [[0, 5], [1, 5], [2, 5], [3, 5]], aptSide: [4, 5], aptStair: [5, 5], aptShop: [6, 5], aptBlank: [7, 5],
};

// uv rect of a cell, inset against mip bleed; v follows DataTexture rows (v = 0 at the canvas top)
export function cellUV([c, r], v0 = 0, v1 = 1) {
  const e = 3 / SIZE, u0 = c / CELLS + e, u1 = (c + 1) / CELLS - e;
  const top = r / CELLS + e, bot = (r + 1) / CELLS - e;
  // v0/v1 = fraction of the storey height from the floor (0) to the ceiling (1)
  return [u0, bot + (top - bot) * v0, u1, bot + (top - bot) * v1];
}

export function buildAtlas() {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = SIZE; return c.getContext('2d', { willReadFrequently: true }); };
  const C = mk(), M = mk(), E = mk(), I = mk();   // I = room mask: 1 where a room shows through clear glass
  M.fillStyle = '#000'; M.fillRect(0, 0, SIZE, SIZE);
  I.fillStyle = '#000'; I.fillRect(0, 0, SIZE, SIZE);
  E.fillStyle = '#000'; E.fillRect(0, 0, SIZE, SIZE);
  const R = rng(5150);
  let ox = 0, oy = 0;                       // current cell origin (px)
  const X = (m) => ox + m * PX, Y = (m) => oy + CPX - m * PX;   // metres from the cell's bottom-left
  // rectangle in metres (x, y = bottom-left), colour, tint mask, emission
  const rect = (x, y, w, h, col, tint = 0, em = null, room = 0) => {
    C.fillStyle = col; C.fillRect(X(x), Y(y + h), w * PX, h * PX);
    I.fillStyle = room ? '#fff' : '#000'; I.fillRect(X(x), Y(y + h), w * PX, h * PX);
    M.fillStyle = tint ? '#fff' : '#000'; M.fillRect(X(x), Y(y + h), w * PX, h * PX);
    if (em) { E.fillStyle = em; E.fillRect(X(x), Y(y + h), w * PX, h * PX); }
  };
  const shade = (x, y, w, h, col, a) => { C.globalAlpha = a; C.fillStyle = col; C.fillRect(X(x), Y(y + h), w * PX, h * PX); C.globalAlpha = 1; };
  const cell = ([c, r]) => { ox = c * CPX; oy = r * CPX; };
  // plaster: near white so the vertex colour tints it; mottled with repairs, dust and hairline cracks
  const plaster = (base = '#ebe7de', dirt = 1) => {
    rect(0, 0, CELL_M, CELL_M, base, 1);
    for (let i = 0; i < 260; i++) {
      const s = 2 + R() * 26, light = R() < 0.5;
      C.globalAlpha = 0.025 + R() * 0.05; C.fillStyle = light ? '#fff' : '#6d6457';
      C.fillRect(ox + R() * CPX, oy + R() * CPX, s, s * (0.4 + R()));
    }
    for (let i = 0; i < 3 * dirt; i++) {   // soft blotches
      const gx = ox + R() * CPX, gy = oy + R() * CPX, r = 20 + R() * 60;
      const g = C.createRadialGradient(gx, gy, 0, gx, gy, r);
      g.addColorStop(0, R() < 0.6 ? 'rgba(90,80,64,0.16)' : 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      C.globalAlpha = 1; C.fillStyle = g; C.fillRect(gx - r, gy - r, r * 2, r * 2);
    }
    C.globalAlpha = 0.35; C.strokeStyle = '#5d554a'; C.lineWidth = 0.8;
    for (let i = 0; i < 2; i++) {
      let x = ox + R() * CPX, y = oy + R() * CPX; C.beginPath(); C.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (R() - 0.5) * 18; y += 4 + R() * 12; C.lineTo(x, y); }
      C.stroke();
    }
    C.globalAlpha = 1;
    // plinth band and damp at the floor line, a slab band at the ceiling
    shade(0, 0, CELL_M, 0.12, '#4a4237', 0.25);
    shade(0, CELL_M - 0.22, CELL_M, 0.22, '#7a7266', 0.10);
  };
  // dirty streaks running down from a sill
  const streaks = (x, y, w, len = 1.2) => {
    for (let i = 0; i < 7; i++) {
      const sx = X(x + R() * w), sy = Y(y), l = len * PX * (0.4 + R() * 0.8);
      const g = C.createLinearGradient(0, sy, 0, sy + l);
      g.addColorStop(0, 'rgba(60,52,42,0.28)'); g.addColorStop(1, 'rgba(60,52,42,0)');
      C.fillStyle = g; C.fillRect(sx, sy, 2 + R() * 7, l);
    }
  };
  const glass = (x, y, w, h, lit = '#ffcf8f') => {
    const g = C.createLinearGradient(0, Y(y + h), 0, Y(y));
    g.addColorStop(0, '#2a3033'); g.addColorStop(1, '#151a1c');
    C.fillStyle = g; C.fillRect(X(x), Y(y + h), w * PX, h * PX);
    // faint reflection of the sky
    C.globalAlpha = 0.18; C.fillStyle = '#9fb3bd'; C.beginPath();
    C.moveTo(X(x), Y(y + h)); C.lineTo(X(x + w * 0.45), Y(y + h)); C.lineTo(X(x + w * 0.1), Y(y)); C.lineTo(X(x), Y(y)); C.fill(); C.globalAlpha = 1;
    M.fillStyle = '#000'; M.fillRect(X(x), Y(y + h), w * PX, h * PX);
    I.fillStyle = '#fff'; I.fillRect(X(x), Y(y + h), w * PX, h * PX);
    E.fillStyle = lit; E.fillRect(X(x), Y(y + h), w * PX, h * PX);
  };
  // steel window grill: vertical bars + two cross bars (painted dark green, black or blue)
  const grill = (x, y, w, h, col = '#24302a', step = 0.12, diamond = false) => {
    C.fillStyle = col; I.fillStyle = '#000';
    for (let gx = x + step / 2; gx < x + w; gx += step) { C.fillRect(X(gx) - 1.5, Y(y + h), 3, h * PX); I.fillRect(X(gx) - 1.5, Y(y + h), 3, h * PX); }
    for (const t of [0.33, 0.66]) { C.fillRect(X(x), Y(y + h * t) - 2, w * PX, 4); I.fillRect(X(x), Y(y + h * t) - 2, w * PX, 4); }
    if (diamond) {
      C.strokeStyle = col; C.lineWidth = 2.5; C.beginPath();
      for (let gx = x - h; gx < x + w; gx += 0.35) { C.moveTo(X(gx), Y(y)); C.lineTo(X(gx + h), Y(y + h)); C.moveTo(X(gx + h), Y(y)); C.lineTo(X(gx), Y(y + h)); }
      C.save(); C.beginPath(); C.rect(X(x), Y(y + h), w * PX, h * PX); C.clip();
      C.beginPath();
      for (let gx = x - h; gx < x + w; gx += 0.35) { C.moveTo(X(gx), Y(y)); C.lineTo(X(gx + h), Y(y + h)); C.moveTo(X(gx + h), Y(y)); C.lineTo(X(gx), Y(y + h)); }
      C.stroke(); C.restore();
    }
  };
  const frame = (x, y, w, h, col = '#d8d2c4', t = 0.06) => {
    rect(x - t, y - t, w + 2 * t, t, col); rect(x - t, y + h, w + 2 * t, t, col);
    rect(x - t, y, t, h, col); rect(x + w, y, t, h, col);
  };
  const shutters = (x, y, w, h, col, open = 0) => {   // wooden double shutters with panels
    const half = w / 2;
    for (const [sx, o] of [[x, open], [x + half, 0]]) {
      if (o) continue;
      rect(sx, y, half, h, col);
      shade(sx + 0.05, y + 0.05, half - 0.1, h * 0.45, '#000', 0.12);
      shade(sx + 0.05, y + h * 0.52, half - 0.1, h * 0.43, '#000', 0.12);
      shade(sx + half - 0.03, y, 0.03, h, '#000', 0.35);
    }
  };
  const sill = (x, y, w) => { rect(x - 0.08, y - 0.07, w + 0.16, 0.07, '#cfc8b8', 1); shade(x - 0.08, y - 0.1, w + 0.16, 0.03, '#000', 0.25); };
  // brick infill (unplastered), drawn brick by brick: 23 x 7.5 cm with grey mortar
  const bricks = (x0, y0, w, h, light = 0) => {
    rect(x0, y0, w, h, '#8f8478');
    const bh = 0.085, bw = 0.24;
    for (let y = y0, row = 0; y < y0 + h; y += bh, row++) {
      for (let x = x0 - (row % 2) * bw / 2; x < x0 + w; x += bw) {
        const r = 132 + R() * 40 + light, g = 74 + R() * 26 + light * 0.6, b = 58 + R() * 18 + light * 0.4;
        const k = R() < 0.08 ? 0.7 : 1;
        C.fillStyle = `rgb(${r * k | 0},${g * k | 0},${b * k | 0})`;
        const xa = Math.max(x0, x + 0.012), xb = Math.min(x0 + w, x + bw - 0.012);
        if (xb > xa) C.fillRect(X(xa), Y(Math.min(y0 + h, y + bh - 0.012)), (xb - xa) * PX, (Math.min(y0 + h, y + bh - 0.012) - y) * PX);
      }
    }
    // mortar smears and dust
    for (let i = 0; i < 60; i++) shade(x0 + R() * w, y0 + R() * h, 0.1 + R() * 0.4, 0.05 + R() * 0.2, R() < 0.5 ? '#b9b0a2' : '#3b2a20', 0.12);
  };
  const concrete = (x, y, w, h, col = '#9d978c') => {
    rect(x, y, w, h, col);
    for (let i = 0; i < 40; i++) shade(x + R() * w, y + R() * h, 0.05 + R() * 0.25, 0.03 + R() * 0.2, R() < 0.5 ? '#5b554c' : '#c9c3b6', 0.15);
  };
  const shutter = (x, y, w, h, col) => {   // rolling shutter
    rect(x, y, w, h, col);
    for (let k = 0; k < h / 0.075; k++) shade(x, y + k * 0.075, w, 0.02, '#000', 0.22);
    shade(x, y, w, 0.25, '#2f2a22', 0.35);
    rect(x + w / 2 - 0.15, y + 0.04, 0.3, 0.05, '#2d2d2b');
    for (let i = 0; i < 6; i++) shade(x + R() * w, y + R() * h * 0.6, 0.05, 0.6 + R(), '#5a3a22', 0.12);  // rust runs
  };
  const board = (x, y, w, h, bg, fg) => {   // painted flex signboard with lines of lettering
    rect(x, y, w, h, bg);
    shade(x, y, w, 0.03, '#000', 0.4);
    C.fillStyle = fg;
    const lines = [[0.18, 0.62, 0.34], [0.3, 0.3, 0.16]];
    for (const [lx, ly, lh] of lines) {
      let cx = x + w * lx * 0.4;
      while (cx < x + w * (1 - lx * 0.4) - 0.1) {
        const cw = 0.06 + R() * 0.12;
        C.fillRect(X(cx), Y(y + h * ly + lh * h * 0.5), cw * PX, lh * h * PX * (0.6 + R() * 0.4));
        cx += cw + 0.03 + (R() < 0.15 ? 0.12 : 0);
      }
      C.fillRect(X(x + w * lx * 0.4), Y(y + h * ly + lh * h * 0.55), (w * (1 - lx * 0.8)) * PX, 3);   // shirorekha
    }
  };
  const W = CELL_M;
  const GRILLS = ['#25302a', '#1d1f22', '#2d3d55', '#3a2f28', '#2f4a3a', '#6b6f70'];
  const SHUT = ['#3c6b4a', '#2f557a', '#7a3b2a', '#5d7f86', '#8a6a3a', '#425a3c'];
  // ---------- row 0: upper-floor window bays ----------
  const window1 = (c, kind) => {
    cell(c); plaster();
    const ww = kind === 3 ? 1.9 : kind === 4 ? 0.7 : 1.25, wh = kind === 4 ? 0.9 : 1.35, y = kind === 4 ? 1.25 : 0.9;
    const xs = kind === 4 ? [0.55, 1.95] : [(W - ww) / 2];
    for (const x of xs) {
      frame(x, y, ww, wh, R() < 0.5 ? '#d9d4c7' : '#a9a397');
      glass(x, y, ww, wh);
      if (kind === 1) shutters(x, y, ww, wh, SHUT[(R() * SHUT.length) | 0]);
      if (kind === 2) { shutters(x, y, ww, wh, SHUT[(R() * SHUT.length) | 0], 1); rect(x + 0.05, y + 0.1, ww / 2 - 0.1, wh - 0.2, R() < 0.5 ? '#8a3a3e' : '#c79a3c'); }
      grill(x, y, ww, wh, GRILLS[(R() * GRILLS.length) | 0], 0.11, kind === 3);
      sill(x, y, ww); streaks(x, y - 0.1, ww);
    }
    if (kind === 5) {   // window with a desert cooler mark and a little ventilator above
      rect(W / 2 - 0.3, 2.45, 0.6, 0.25, '#20262a'); grill(W / 2 - 0.3, 2.45, 0.6, 0.25, '#333', 0.08);
    }
  };
  [0, 1, 2, 3, 4, 5].forEach((k) => window1(CELL.win[k], k));
  // balcony door
  cell(CELL.balconyDoor); plaster();
  frame(0.9, 0.05, 1.4, 2.15, '#c9c2b2'); glass(0.9, 0.05, 1.4, 2.15);
  rect(0.95, 0.1, 0.62, 2.05, '#5b3a2a'); rect(1.62, 0.1, 0.62, 2.05, '#6a4a34');
  shade(0.95, 1.0, 1.3, 0.05, '#000', 0.3);
  // bathroom: small ventilator, a PVC drain pipe and a wet stain
  cell(CELL.bathroom); plaster('#e9e4da', 2);
  frame(1.9, 1.8, 0.6, 0.45); glass(1.9, 1.8, 0.6, 0.45, '#ffe2b0'); grill(1.9, 1.8, 0.6, 0.45, '#333', 0.1);
  rect(0.6, 0, 0.11, W, '#7d7f7a'); shade(0.6, 0, 0.03, W, '#000', 0.3);
  for (let i = 0; i < 12; i++) shade(0.3 + R() * 0.8, R() * 2, 0.2, 0.6 + R(), '#3f3a2f', 0.08);
  // ---------- row 1: ground floor ----------
  const SIGN = [['#c8102e', '#fff'], ['#f2c200', '#2a1a10'], ['#0b4f9c', '#fff'], ['#0f6b3a', '#fff'], ['#e8e2d0', '#a3161d'], ['#5a1d7a', '#ffe680']];
  const shop = (c, open, k) => {
    cell(c); plaster();
    const [bg, fg] = SIGN[k % SIGN.length];
    if (open) {
      rect(0.15, 0, W - 0.3, 2.35, '#16130f');
      // shelves and goods
      for (let s = 0; s < 4; s++) {
        rect(0.2, 0.35 + s * 0.5, W - 0.4, 0.04, '#5c4a36');
        for (let g = 0; g < 14; g++) rect(0.25 + g * 0.2, 0.4 + s * 0.5, 0.14, 0.12 + R() * 0.25, `hsl(${R() * 360},${30 + R() * 40}%,${25 + R() * 30}%)`);
      }
      rect(0.15, 0, W - 0.3, 0.75, '#6a5640'); shade(0.15, 0.7, W - 0.3, 0.05, '#000', 0.4);   // counter
      E.fillStyle = '#ffd9a0'; E.fillRect(X(0.2), Y(2.3), (W - 0.4) * PX, 1.5 * PX);
      shutter(0.15, 2.05, W - 0.3, 0.3, '#7d817f');
    } else shutter(0.15, 0, W - 0.3, 2.35, R() < 0.5 ? '#8a8e8a' : SHUT[k % SHUT.length]);
    board(0.05, 2.45, W - 0.1, 0.6, bg, fg);
  };
  shop(CELL.shopShut[0], false, 0); shop(CELL.shopShut[1], false, 2);
  shop(CELL.shopOpen[0], true, 1); shop(CELL.shopOpen[1], true, 3);
  // house door: steel double door with a ventilator and two steps
  cell(CELL.door); plaster('#e8e3d9', 2);
  frame(0.9, 0.3, 1.4, 2.1, '#cfc8b7', 0.08);
  rect(0.9, 0.3, 0.7, 2.1, '#6b2a28'); rect(1.6, 0.3, 0.7, 2.1, '#5e2422');
  for (const px of [0.95, 1.65]) { shade(px, 0.45, 0.6, 0.8, '#000', 0.18); shade(px, 1.4, 0.6, 0.85, '#000', 0.18); }
  rect(0.7, 0, 1.8, 0.15, '#a49d90'); rect(0.8, 0.15, 1.6, 0.15, '#b6afa2');
  rect(1.1, 2.48, 1.0, 0.3, '#1e2326'); grill(1.1, 2.48, 1.0, 0.3, '#333', 0.1);
  // ground floor window
  cell(CELL.groundWin); plaster('#e7e2d8', 2);
  frame(0.95, 0.95, 1.3, 1.3); glass(0.95, 0.95, 1.3, 1.3); shutters(0.95, 0.95, 1.3, 1.3, SHUT[1]); grill(0.95, 0.95, 1.3, 1.3, GRILLS[0], 0.1);
  sill(0.95, 0.95, 1.3); streaks(0.95, 0.85, 1.3, 0.8);
  // posters, a meter box and painted phone numbers
  cell(CELL.posters); plaster('#e6e1d6', 3);
  for (let i = 0; i < 5; i++) { rect(0.3 + R() * 2.2, 1.0 + R() * 0.9, 0.3 + R() * 0.2, 0.4 + R() * 0.15, `hsl(${R() * 360},${15 + R() * 25}%,${50 + R() * 20}%)`); shade(0.2, 0.9, 2.8, 1.4, '#d8d0c0', 0.25); }
  rect(2.3, 1.6, 0.45, 0.6, '#d7d4ca'); shade(2.3, 1.6, 0.45, 0.6, '#000', 0.15); rect(2.4, 1.75, 0.25, 0.2, '#22262a');
  C.fillStyle = 'rgba(20,20,20,0.6)'; for (let k = 0; k < 10; k++) C.fillRect(X(0.4 + k * 0.14), Y(0.62), 7, 14);
  // open stairwell / entrance passage
  cell(CELL.stairOpen); plaster();
  rect(0.7, 0, 1.6, 2.3, '#1d1a16'); for (let s = 0; s < 8; s++) rect(0.7, s * 0.18, 1.6, 0.05, '#3a352e');
  shade(0.7, 0, 1.6, 2.3, '#000', 0.2);
  // ---------- row 2: side walls ----------
  CELL.side.forEach((c, i) => {
    cell(c); plaster('#e9e5dc', 2 + i);
    if (i === 4) { bricks(0.4 + R(), 0.2, 1.1, 0.9); }    // plaster fallen off, bricks show
    if (i === 5) {   // faded painted wall advert
      shade(0.2, 0.9, 2.8, 1.5, ['#b8452a', '#2a6aa0', '#d1a12a'][(R() * 3) | 0], 0.32);
      C.globalAlpha = 0.35; C.fillStyle = '#f4efe2';
      for (let k = 0; k < 9; k++) C.fillRect(X(0.4 + k * 0.28), Y(2.0), 12, 26 + R() * 16);
      C.globalAlpha = 1;
    }
    if (i === 2) rect(1.5, 0, 0.11, W, '#7b7d78');
    if (i === 3) for (let k = 0; k < 18; k++) shade(R() * W, R() * 1.4, 0.4, 0.3, '#3a3328', 0.08);
  });
  CELL.sideWin.forEach((c, i) => {
    cell(c); plaster('#e8e4da', 2);
    const x = i ? 1.9 : 0.8, w = 0.75;
    frame(x, 1.2, w, 0.9); glass(x, 1.2, w, 0.9); grill(x, 1.2, w, 0.9, GRILLS[i + 2], 0.1); sill(x, 1.2, w); streaks(x, 1.1, w);
  });
  // ---------- row 3: brick and RCC frame ----------
  const column = (x, w = 0.3) => concrete(x, 0, w, W, '#a19b90');
  const beam = () => concrete(0, W - 0.42, W, 0.42, '#a7a195');
  cell(CELL.brick); bricks(0, 0, W, W); column(0); beam();
  cell(CELL.brickWin); bricks(0, 0, W, W); column(0); beam();
  rect(1.0, 0.9, 1.25, 1.35, '#111412', 0, null, 1); concrete(0.95, 2.25, 1.35, 0.15, '#9d978c');
  cell(CELL.brickGrill); bricks(0, 0, W, W); column(0); beam();
  frame(1.0, 0.9, 1.25, 1.35, '#8c8a83'); glass(1.0, 0.9, 1.25, 1.35); grill(1.0, 0.9, 1.25, 1.35, GRILLS[1], 0.11);
  cell(CELL.brickDoor); bricks(0, 0, W, W); column(0); beam();
  rect(1.0, 0, 1.2, 2.2, '#16130f'); concrete(0.95, 2.2, 1.3, 0.15);
  cell(CELL.frameOpen); rect(0, 0, W, W, '#0f0e0c');
  shade(0, 0, W, W * 0.5, '#4a4237', 0.3);
  for (let s = 0; s < 6; s++) rect(R() * W, 0, 0.06, 2.4 + R() * 0.4, '#6d5a3c');   // shuttering props
  column(0, 0.35); beam();
  cell(CELL.brickPlain); bricks(0, 0, W, W, 8);
  cell(CELL.cement); concrete(0, 0, W, W, '#a8a297'); shade(0, 0, W, 0.4, '#3d362c', 0.25);
  cell(CELL.cementWin); concrete(0, 0, W, W, '#a39d92'); frame(0.95, 0.9, 1.3, 1.35, '#8e8b84'); glass(0.95, 0.9, 1.3, 1.35); grill(0.95, 0.9, 1.3, 1.35, GRILLS[0], 0.11); streaks(0.95, 0.8, 1.3);
  // ---------- row 4: boundary walls, roof, tin ----------
  cell(CELL.bwall); plaster('#e7e2d7', 3); shade(0, 0, W, 0.7, '#3b3428', 0.25);
  cell(CELL.bwallBrick); bricks(0, 0, W, W, -6); for (const x of [0, 2.9]) concrete(x, 0, 0.3, W, '#9a948a');
  cell(CELL.gate); plaster('#e5e0d5', 2);
  rect(0.15, 0, W - 0.3, 1.9, '#3b4a52');
  for (let k = 0; k < 9; k++) shade(0.15 + k * 0.33, 0, 0.04, 1.9, '#000', 0.35);
  shade(0.15, 1.5, W - 0.3, 0.06, '#000', 0.4); rect(1.58, 0, 0.04, 1.9, '#1f2629');
  for (let i = 0; i < 10; i++) shade(0.2 + R() * 2.6, R() * 0.8, 0.1, 0.5, '#6a4024', 0.18);
  cell(CELL.bwallAd); plaster('#e8e3d8', 2);
  shade(0.1, 0.4, 3.0, 1.0, '#1f5f9a', 0.55);
  C.fillStyle = 'rgba(250,245,230,0.7)'; for (let k = 0; k < 11; k++) C.fillRect(X(0.25 + k * 0.25), Y(1.2), 11, 30 + R() * 10);
  cell(CELL.roof); concrete(0, 0, W, W, '#8d877c');
  for (let i = 0; i < 14; i++) shade(R() * W, R() * W, 0.3 + R() * 1.2, 0.2 + R() * 0.8, '#2f2a24', 0.15);
  cell(CELL.parapetIn); plaster('#dcd6ca', 3); shade(0, 0, W, W, '#3b3428', 0.12);
  const tin = (base, rust) => {
    rect(0, 0, W, W, base);
    for (let k = 0; k < W / 0.076; k++) { shade(k * 0.076, 0, 0.03, W, '#000', 0.22); shade(k * 0.076 + 0.035, 0, 0.015, W, '#fff', 0.15); }
    for (let i = 0; i < rust; i++) shade(R() * W, R() * W, 0.2 + R() * 0.8, 0.1 + R() * 0.6, '#7a4423', 0.3);
  };
  cell(CELL.tin); tin('#8f918d', 60);
  cell(CELL.tinBlue); tin('#4f74a0', 25);
  // ---------- row 5: apartment blocks (4-6 storey) ----------
  CELL.apt.forEach((c, i) => {
    cell(c); plaster('#ebe7de', 2);
    if (i === 1) {   // recessed balcony with clothes drying and a grill cage
      rect(0.25, 0.05, 2.7, 2.6, '#2a2724'); shade(0.25, 0.05, 2.7, 1.0, '#000', 0.2);
      for (let k = 0; k < 5; k++) rect(0.4 + k * 0.5, 1.4, 0.4, 0.7 + R() * 0.4, `hsl(${R() * 360},${40 + R() * 30}%,${40 + R() * 30}%)`);
      rect(0.25, 0.05, 2.7, 0.95, '#d9d3c6', 1);
      grill(0.25, 1.0, 2.7, 1.65, GRILLS[(R() * GRILLS.length) | 0], 0.12);
      E.fillStyle = '#c99a62'; E.fillRect(X(0.3), Y(2.5), 2.6 * PX, 1.2 * PX);
    } else {
      const ww = i === 2 ? 0.9 : 1.4;
      const xs = i === 2 ? [0.5, 1.8] : [(W - ww) / 2];
      for (const x of xs) { frame(x, 0.9, ww, 1.3, '#cfc9bc'); glass(x, 0.9, ww, 1.3); grill(x, 0.9, ww, 1.3, GRILLS[i], 0.11, i === 3); sill(x, 0.9, ww); streaks(x, 0.8, ww); }
    }
  });
  cell(CELL.aptSide); plaster('#e8e4db', 3); rect(1.4, 0, 0.12, W, '#7a7c77');
  cell(CELL.aptStair); plaster(); rect(0.8, 0.4, 1.6, 2.2, '#2a2826');
  for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) if ((a + b) % 2) rect(0.85 + a * 0.19, 0.45 + b * 0.26, 0.12, 0.2, '#d4cec1', 1);   // concrete jali
  cell(CELL.aptShop); plaster(); shutter(0.15, 0, W - 0.3, 2.4, '#9a9c98'); board(0.05, 2.5, W - 0.1, 0.55, '#d8261c', '#fff');
  cell(CELL.aptBlank); plaster('#e9e5dc', 4);

  const pack = (ctx, mask) => {
    const c = ctx.getImageData(0, 0, SIZE, SIZE).data;
    if (mask) { const m = mask.getImageData(0, 0, SIZE, SIZE).data; for (let i = 3; i < c.length; i += 4) c[i] = m[i - 3]; }
    const t = new THREE.DataTexture(new Uint8Array(c.buffer.slice(0)), SIZE, SIZE, THREE.RGBAFormat);
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4; t.needsUpdate = true;
    return t;
  };
  const map = pack(C, M); map.colorSpace = THREE.SRGBColorSpace;
  // emissive alpha = room mask (interior mapping behind the glass, see patchWalls)
  const emissive = pack(E, I); emissive.colorSpace = THREE.SRGBColorSpace;
  return { map, emissive, canvas: C.canvas };
}

// Steel grill texture (alpha) for balcony cages and gates.
export function grillTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff'; g.lineWidth = 5;
  for (let x = 8; x < 128; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
  g.lineWidth = 6; g.beginPath(); g.moveTo(0, 3); g.lineTo(128, 3); g.moveTo(0, 64); g.lineTo(128, 64); g.stroke();
  g.lineWidth = 3; g.beginPath();
  for (let x = 0; x < 128; x += 32) { g.moveTo(x, 64); g.quadraticCurveTo(x + 16, 30, x + 32, 64); }
  g.stroke();
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
