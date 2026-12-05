import { CW_IN, CW_OUT } from './data.js';

export const STREET_WIDTHS = [13, 10, 8, 6, 4.5, 3];

export function sharesRoadNode(a, b) {
  const nodes = b.junctionNodes || b.nodes;
  if (!nodes) return false;
  for (const id of a.nodeIds || a.nodes || []) if (nodes.has(id)) return true;
  return false;
}

// Use a shared cross-section at each vertex so consecutive asphalt strips meet at the bend.
export function roadFrame(points) {
  const across = (a, b) => {
    const x = b[0] - a[0], z = b[1] - a[1], length = Math.hypot(x, z) || 1;
    return [-z / length, x / length];
  };
  const last = points.at(-1);
  const closed = points.length > 3 && Math.hypot(points[0][0] - last[0], points[0][1] - last[1]) < 0.16;
  return points.map((point, i) => {
    const a = across(points[i - 1] || (closed ? points.at(-2) : point), point);
    const b = across(point, points[i + 1] || (closed ? points[1] : point));
    if (!Math.hypot(...a)) return b;
    if (!Math.hypot(...b)) return a;
    const scale = 1 / Math.max(1.25, 1 + a[0] * b[0] + a[1] * b[1]);
    return [(a[0] + b[0]) * scale, (a[1] + b[1]) * scale];
  });
}

// Treat each carriageway as a separate vertical clearance envelope.
export function roadNetwork(index, links, streets, terrainAt) {
  const grid = new Map(), size = 28;
  const cell = (x, z) => x * 100003 + z;
  for (const street of streets) {
    if (street.br) continue;
    const width = STREET_WIDTHS[street.cls] / 2, pad = width + 16;
    for (let i = 1; i < street.pts.length; i++) {
      const [ax, az] = street.pts[i - 1], [bx, bz] = street.pts[i];
      const dx = bx - ax, dz = bz - az;
      const segment = { ax, az, dx, dz, width, inv: 1 / (dx * dx + dz * dz || 1) };
      const x0 = Math.floor((Math.min(ax, bx) - pad) / size), x1 = Math.floor((Math.max(ax, bx) + pad) / size);
      const z0 = Math.floor((Math.min(az, bz) - pad) / size), z1 = Math.floor((Math.max(az, bz) + pad) / size);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const key = cell(x, z);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(segment);
      }
    }
  }
  const q = {};
  const inMain = (x, z, radius, matches) => {
    for (let ci = 0; ci < 2; ci++) {
      const m = index.query(x, z, 24, ci, q);
      if (!m || m.u < CW_IN - radius || m.u > CW_OUT + radius) continue;
      if ((m.i === 0 && m.along < -radius) || (m.i === m.c.n - 1 && m.along > radius)) continue;
      if (matches(m.c.elevation(m.i, m.along))) return true;
    }
    return false;
  };
  const streetAt = (x, z, radius) => {
    const segments = grid.get(cell(Math.floor(x / size), Math.floor(z / size)));
    if (!segments) return false;
    for (const { ax, az, dx, dz, inv, width } of segments) {
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) * inv));
      if (Math.hypot(x - ax - u * dx, z - az - u * dz) < width + radius) return true;
    }
    return false;
  };
  const accepted = [], blocked = [];
  const check = (x, z, r, bottom, top, own) => {
    if (top <= bottom) return true;
    if (inMain(x, z, r, y => bottom < y + 4.6 && top > y - 0.3)) return false;
    if (links.intersects(x, z, r, bottom, top, own)) return false;
    const y = terrainAt(x, z);
    return !(bottom < y + 4.6 && top > y - 0.28 && streetAt(x, z, r));
  };
  return {
    accepted, blocked, check,
    trafficAt(x, z, y, margin) {
      return inMain(x, z, margin, level => Math.abs(level - y) < 0.9)
        || links.levelAt(x, z, y, margin, null, 0.9);
    },
    surfaceAt(x, z, y, own, margin = 0) {
      return (own.mainConnection && inMain(x, z, margin, level => Math.abs(level - y) < 0.7))
        || links.levelAt(x, z, y, margin, own, 0.7, other => sharesRoadNode(own, other));
    },
    support(x, z, r, bottom, top, own, cap = []) {
      const clear = check(x, z, r, bottom, top, own)
        && cap.every(p => check(p.x, p.z, p.r, p.bottom, p.top, own));
      (clear ? accepted : blocked).push({ x, z, r, bottom, top, way: own?.id || 'ganga', cap });
      return clear;
    },
  };
}
