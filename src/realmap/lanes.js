// Traffic lanes on the real road, in the same shape as traffic.js LanePath:
//   { n, len, spacing, x, z, y, yaw, pitch (typed arrays), wrap(s), sample(s, out), nearest(x, z, guess, win), straight(s) }
// Each mapped carriageway ends at the boundary of the imported road.
import { LANES } from './data.js';

const STEP = 0.5;

export function buildLanePaths(cws) {
  return cws.flatMap((c, direction) => LANES.map((offset, lane) => {
    const points = Array.from(c.x, (x, i) => [x + c.nx[i] * offset, c.z[i] + c.nz[i] * offset, c.elevation(i)]);
    const path = new OpenLane(points, direction === 0 ? 'Ganga Path eastbound' : 'Ganga Path westbound', false);
    path.mainline = true;
    path.adjacent = direction * LANES.length + (1 - lane);
    return path;
  }));
}

export class OpenLane {
  constructor(pts, name = '', smooth = true) {
    this.name = name;
    // drop near-duplicates, then a light open moving average on x, z and y
    let p = [pts[0]];
    for (const q of pts) { const l = p[p.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 0.6) p.push(q); }
    for (let pass = 0; pass < (smooth ? 3 : 0); pass++) {
      const n = p.length, out = new Array(n), K = 5;
      for (let i = 0; i < n; i++) { let sx = 0, sz = 0, sy = 0, c = 0; for (let k = -K; k <= K; k++) { const j = i + k; if (j < 0 || j >= n) continue; sx += p[j][0]; sz += p[j][1]; sy += p[j][2]; c++; } out[i] = [sx / c, sz / c, sy / c]; }
      out[0] = p[0]; out[n - 1] = p[n - 1]; p = out;
    }
    const cum = [0];
    for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    const n = this.n = Math.max(2, Math.floor(cum[cum.length - 1] / STEP));
    this.spacing = STEP; this.len = (n - 1) * STEP; this.open = true; this.rz = 1e9;
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.y = new Float32Array(n); this.yaw = new Float32Array(n); this.pitch = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * STEP;
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const t = Math.min(1, (s - cum[j]) / (cum[j + 1] - cum[j] || 1)), a = p[j], b = p[j + 1];
      this.x[i] = a[0] + (b[0] - a[0]) * t; this.z[i] = a[1] + (b[1] - a[1]) * t; this.y[i] = a[2] + (b[2] - a[2]) * t;
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
      this.yaw[i] = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]);
      this.pitch[i] = -Math.atan2(this.y[b] - this.y[a], (b - a) * STEP);
    }
    // junction turns (sharp heading change within ~12 m) count as "not straight": slow down, no overtaking
    this.turn = new Uint8Array(n);
    const W = Math.round(12 / STEP);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - W), b = Math.min(n - 1, i + W);
      let d = this.yaw[b] - this.yaw[a]; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) > 0.35) for (let k = Math.max(0, i - 4 * W); k <= Math.min(n - 1, i + 2 * W); k++) this.turn[k] = 1;
    }
  }
  wrap(s) { return Math.max(0, Math.min(this.len, s)); }
  sample(s, out) {
    s = this.wrap(s);
    const f = s / STEP, i = Math.min(this.n - 2, Math.floor(f)), k = i + 1, t = f - i;
    out.x = this.x[i] + (this.x[k] - this.x[i]) * t;
    out.z = this.z[i] + (this.z[k] - this.z[i]) * t;
    out.y = this.y[i] + (this.y[k] - this.y[i]) * t;
    out.pitch = this.pitch[i];
    let dy = this.yaw[k] - this.yaw[i]; if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI;
    out.yaw = this.yaw[i] + dy * t;
    return out;
  }
  nearest(x, z, guess, win = 60) {
    let best = guess, bd = 1e18; const g = Math.round(this.wrap(guess) / STEP);
    for (let k = -win; k <= win; k++) {
      const i = g + k; if (i < 0 || i >= this.n) continue;
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) { bd = d; best = i * STEP; }
    }
    return best;
  }
  straight(s) { return !this.turn[Math.min(this.n - 1, Math.floor(this.wrap(s) / STEP))]; }
}

// points [x, z, y] along a polyline with heights (a deck or a decoded link) from s0 to s1 (backwards if s1 < s0),
// shifted `left` metres to the left of the direction of travel (keep-left lanes on two-way roads)
export function polyPoints(w, s0, s1, left = 0, step = 2) {
  const p = w.p, cum = w.s || (() => { const c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return c; })();
  const len = cum[cum.length - 1], dir = s1 >= s0 ? 1 : -1, out = [];
  const at = (s) => {
    s = Math.max(0, Math.min(len, s));
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1), a = p[lo], b = p[hi], Lg = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const tx = (b[0] - a[0]) / Lg * dir, tz = (b[1] - a[1]) / Lg * dir;
    return [a[0] + (b[0] - a[0]) * t + tz * left, a[1] + (b[1] - a[1]) * t - tx * left, w.y[lo] + (w.y[hi] - w.y[lo]) * t];   // left of heading (tx, tz) is (tz, -tx)
  };
  const L = Math.abs(s1 - s0);
  for (let d = 0; d <= L; d += step) out.push(at(s0 + dir * d));
  out.push(at(s1));
  return out;
}
