// Puts the existing Traffic system onto the real road without changing traffic.js:
//  - lanes 0 and 1 are the two Ganga Path lane loops (world.lanePaths: eastbound river-side carriageway -> east U-turn
//    -> westbound -> west U-turn; lane 0 = fast lane by the median),
//  - lanes 2.. are the real through-routes over the bridges and ramps (world.bridgeRoutes, bridges-real.js): J.P. Setu
//    both ways through the Digha junction, Gandhi Setu by the Gai Ghat ramps, the Atal Path corridor from the Digha end.
// The routes share their Ganga Path stretch sample-for-sample with lane 1, so Traffic.buildZones() turns those stretches
// and the ramp joins into merge zones: drivers follow, zip in and give way at the junctions as they do at the chowk.
// laneClear / changeLane are replaced on the instance with versions that work on real (curved) coordinates.
import { rng } from '../geo.js';

export function adoptTraffic(traffic, world) {
  const R = rng(4242);
  const loops = world.lanePaths, routes = world.bridgeRoutes || [];
  if (!loops?.length || !traffic.paths) return;
  const nLoop = loops.length;
  traffic.paths.length = 0;
  traffic.paths.push(...loops, ...routes);

  // vehicles: the compact world's bridge-route vehicles plus up to a quarter of the loop vehicles go onto the routes
  const want = routes.map((r) => Math.max(3, Math.round(r.len / 320)));
  const pool = traffic.vehicles.filter((v) => v.lane >= nLoop);
  const loopV = traffic.vehicles.filter((v) => v.lane < nLoop).sort(() => R() - 0.5);
  let need = want.reduce((a, b) => a + b, 0) - pool.length;
  while (need-- > 0 && pool.length < traffic.vehicles.length * 0.3 && loopV.length) pool.push(loopV.pop());
  // share what there is in proportion to the route lengths
  const tot = want.reduce((a, b) => a + b, 0), sc = Math.min(1, pool.length / Math.max(1, tot));
  let k = 0;
  routes.forEach((r, ri) => { for (let j = 0; j < Math.max(2, Math.floor(want[ri] * sc)) && k < pool.length; j++) pool[k++].lane = nLoop + ri; });
  for (; k < pool.length; k++) pool[k].lane = R() < 0.5 ? 0 : 1;

  for (const v of traffic.vehicles) {
    if (v.parked) continue;
    if (v.active) traffic.unindex(v);
    v.active = false; v.plan = null; v.lat = 0; v.sig = 0; v.change = 1;
    v.s = R() * traffic.paths[v.lane].len;
  }
  traffic.byLane = traffic.paths.map(() => []);
  traffic.stats.zones = 0;
  traffic.buildZones();

  // lane-change gap check on the target lane's real line (traffic.js assumes the straight compact road)
  traffic.laneClear = function (v, nl, obstacles, squeeze = false) {
    const np = this.paths[nl], path = this.paths[v.lane]; if (!np) return false;
    const o = np.sample(np.nearest(v.x, v.z, v.s * np.len / path.len, 500), this._lcq ||= {});
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    for (const b of [...this.near(o.x, o.z, 24), ...obstacles]) {
      if (b === v || Math.abs((b.y || 0) - (v.y || 0)) > 2.5) continue;
      const dx = b.x - o.x, dz = b.z - o.z;
      if (Math.abs(dx * fz - dz * fx) > 2.2) continue;
      const d = (b.x - v.x) * fx + (b.z - v.z) * fz;
      if (squeeze ? d > -5 - (b.speed || 0) * 0.8 && d < 9 : d > -14 && d < 22) return false;
    }
    return true;
  };
  // same as Traffic.changeLane with a search window wide enough for two real lane loops of slightly different length
  traffic.changeLane = function (v, nl, ds) {
    const path = this.paths[v.lane], np = this.paths[nl];
    const aheadX = v.x + Math.sin(v.pyaw) * ds, aheadZ = v.z + Math.cos(v.pyaw) * ds;
    const anchor = np.nearest(aheadX, aheadZ, v.s * np.len / path.len, 500);
    const at = np.sample(anchor, this._laneSample ||= {});
    const remainder = (aheadX - at.x) * Math.sin(at.yaw) + (aheadZ - at.z) * Math.cos(at.yaw);
    const ns = np.wrap(anchor + remainder);
    const q = np.sample(ns, {});
    const c = Math.cos(q.yaw), s = Math.sin(q.yaw);
    v.lat = (aheadX - q.x) * c - (aheadZ - q.z) * s - v.latOff;
    v.change = 0;
    v.lane = nl; v.s = ns;
  };

  for (const v of traffic.vehicles) if (!v.parked) traffic.tryRespawn(v, null, []);
  traffic.routeStats = routes.map((r, i) => ({ name: r.name, km: +(r.len / 1000).toFixed(2), vehicles: traffic.vehicles.filter((v) => v.lane === nLoop + i).length }));
}
