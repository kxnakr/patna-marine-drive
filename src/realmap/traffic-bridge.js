// Puts the existing Traffic system onto the real road without changing traffic.js:
// lanes 0 and 1 (the two Ganga Path lane loops) get the real lane paths from world.lanePaths,
// the compressed-world bridge routes (lanes >= 2) are switched off.
// For the traffic agent: world.lanePaths[k] has the LanePath interface
//   { n, len, spacing, x, z, y, yaw, pitch, wrap(s), sample(s, out), nearest(x, z, guess, win), straight(s) }
// and is a closed loop (eastbound river-side carriageway -> east U-turn -> westbound -> west U-turn).
// Known gap: Traffic.laneClear() tests lanes by C.LANE_X * sign(x), which assumes the straight
// compressed road; on the real map it is only an approximation for lane-change gaps.
import { rng } from '../geo.js';

export function adoptTraffic(traffic, world) {
  const R = rng(4242);
  const paths = world.lanePaths;
  if (!paths?.length || !traffic.paths) return;
  for (let k = 0; k < paths.length && k < traffic.paths.length; k++) traffic.paths[k] = paths[k];
  for (const v of traffic.vehicles) {
    if (v.lane >= paths.length) { traffic.hide(v); v.respawn = Infinity; continue; }
    if (v.active) traffic.unindex(v);
    v.active = false;
    v.s = R() * paths[v.lane].len;
    traffic.tryRespawn(v, null, []);
  }
}
