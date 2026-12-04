// Traffic lanes on the real road, in the same shape as traffic.js LanePath:
//   { n, len, spacing, x, z, y, yaw, pitch (typed arrays), wrap(s), sample(s, out), nearest(x, z, guess, win), straight(s) }
// One closed loop per lane: eastbound on the river-side carriageway, a U-turn round the east end pad,
// westbound on the city-side carriageway, a U-turn round the west end pad. Lane 0 = fast lane (median side).
import { LANES } from './data.js';

const STEP = 0.5;

export class RealLanePath {
  constructor(pts, turns) {
    // light smoothing of the joins (closed moving average)
    let p = pts;
    for (let pass = 0; pass < 3; pass++) {
      const n = p.length, out = new Array(n), K = 4;
      for (let i = 0; i < n; i++) { let sx = 0, sz = 0; for (let k = -K; k <= K; k++) { const q = p[(i + k + n) % n]; sx += q[0]; sz += q[1]; } out[i] = [sx / (2 * K + 1), sz / (2 * K + 1), p[i][2]]; }
      p = out;
    }
    const cum = [0];
    for (let i = 1; i <= p.length; i++) { const a = p[i - 1], b = p[i % p.length]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    this.len = cum[cum.length - 1];
    const n = this.n = Math.floor(this.len / STEP);
    this.spacing = this.len / n;
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.y = new Float32Array(n); this.pitch = new Float32Array(n); this.yaw = new Float32Array(n);
    this.turn = new Uint8Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * this.spacing;
      while (cum[j + 1] < s) j++;
      const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1), a = p[j], b = p[(j + 1) % p.length];
      this.x[i] = a[0] + (b[0] - a[0]) * t; this.z[i] = a[1] + (b[1] - a[1]) * t; this.turn[i] = a[2] ? 1 : 0;
    }
    for (let i = 0; i < n; i++) { const a = (i - 2 + n) % n, b = (i + 2) % n; this.yaw[i] = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]); }
    // a little margin either side of the U-turns counts as "not straight" (no lane changes, slow down)
    const t2 = Uint8Array.from(this.turn), M = Math.round(30 / this.spacing);
    for (let i = 0; i < n; i++) if (this.turn[i]) for (let k = -M; k <= M; k++) t2[(i + k + n) % n] = 1;
    this.turn = t2;
    void turns;
  }
  wrap(s) { return ((s % this.len) + this.len) % this.len; }
  sample(s, out) {
    s = this.wrap(s);
    const f = s / this.spacing, i = Math.floor(f) % this.n, k = (i + 1) % this.n, t = f - Math.floor(f);
    out.x = this.x[i] + (this.x[k] - this.x[i]) * t;
    out.z = this.z[i] + (this.z[k] - this.z[i]) * t; out.y = 0; out.pitch = 0;
    let dy = this.yaw[k] - this.yaw[i]; if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI;
    out.yaw = this.yaw[i] + dy * t;
    return out;
  }
  nearest(x, z, guess, win = 60) {
    let best = guess, bd = 1e18; const g = Math.round(this.wrap(guess) / this.spacing);
    for (let k = -win; k <= win; k++) {
      const i = (g + k + this.n) % this.n, d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) { bd = d; best = i * this.spacing; }
    }
    return best;
  }
  straight(s) { return !this.turn[Math.floor(this.wrap(s) / this.spacing) % this.n]; }
}

// cws = [eastbound (river side), westbound (city side)]; pads = [west, east] { x, z, r }
export function buildLanePaths(cws, pads) {
  const [eb, wb] = cws;
  return LANES.map((off) => {
    const pts = [];
    for (let i = 0; i < eb.n; i += 2) pts.push([eb.x[i] + eb.nx[i] * off, eb.z[i] + eb.nz[i] * off, 0]);
    uturn(pts, pts[pts.length - 1], [wb.x[0] + wb.nx[0] * off, wb.z[0] + wb.nz[0] * off], pads[1], [eb.tx[eb.n - 1], eb.tz[eb.n - 1]]);
    for (let i = 0; i < wb.n; i += 2) pts.push([wb.x[i] + wb.nx[i] * off, wb.z[i] + wb.nz[i] * off, 0]);
    uturn(pts, pts[pts.length - 1], [eb.x[0] + eb.nx[0] * off, eb.z[0] + eb.nz[0] * off], pads[0], [wb.tx[wb.n - 1], wb.tz[wb.n - 1]]);
    return new RealLanePath(pts);
  });
}

// arc round the pad centre from a to b, sweeping through the far side (along `fwd`)
function uturn(pts, a, b, pad, fwd) {
  const a0 = Math.atan2(a[1] - pad.z, a[0] - pad.x);
  let a1 = Math.atan2(b[1] - pad.z, b[0] - pad.x);
  const far = Math.atan2(fwd[1], fwd[0]);
  const ra = Math.hypot(a[0] - pad.x, a[1] - pad.z), rb = Math.hypot(b[0] - pad.x, b[1] - pad.z);
  const R = Math.max(12, (ra + rb) / 2);
  // choose the sweep direction that passes the far point
  const norm = (v) => Math.atan2(Math.sin(v), Math.cos(v));
  let d = norm(a1 - a0); const mid = a0 + d / 2;
  if (Math.cos(norm(mid - far)) < 0) d = d > 0 ? d - 2 * Math.PI : d + 2 * Math.PI;
  const n = Math.max(8, Math.ceil(Math.abs(d) * R / 2));
  for (let k = 1; k < n; k++) { const t = k / n, ang = a0 + d * t, r = R; pts.push([pad.x + Math.cos(ang) * r, pad.z + Math.sin(ang) * r, 1]); }
}
