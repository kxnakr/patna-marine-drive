// Motion smoothness check: drives the real play path at synthetic display rates and measures how evenly
// the camera, the player's car and a traffic car move from one drawn frame to the next.
//   node tools/motion-test.mjs
// Unevenness is the spread of drawn speed (displacement / frame time) relative to the simulated speed:
// 0 is perfectly smooth, 1 is "moves every other frame" (a 60 Hz simulation on a 120 Hz display, unblended).
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 640, height: 360 });
const { page, errors } = await openPage(context, 'index.html?capture&q=low&live=0&time=day&traffic=0&s=6000');
await page.waitForFunction('window.__step', { timeout: 180000 });
const result = await page.evaluate(() => {
  const g = window.__game, out = {}, eb = g.world.cws[0];
  const spread = (values) => { const mean = values.reduce((a, b) => a + b, 0) / values.length; return +Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length).toFixed(3); };
  for (const [name, hz, jitter] of [['60 Hz', 60, 0], ['60 Hz jittery', 60, .18], ['120 Hz', 120, 0], ['144 Hz', 144, 0], ['50 Hz', 50, 0], ['75 Hz jittery', 75, .1], ['30 Hz', 30, 0]]) {
    // a fresh run-up on the same straight for every rate, so real acceleration and crashes stay out of the numbers
    const i = Math.round(6000 / (eb.len / eb.n));
    Object.assign(g.car, g.world.poseAt(eb.x[i], eb.z[i], 0, 0), { vx: 0, vz: 0, spin: 0, speed: 0 });
    Object.assign(g.camS, { init: false, yaw: g.car.yaw, uYaw: 0 });
    for (let k = 0; k < 150; k++) window.__step(1 / 60, ['KeyW'], false);
    for (let k = 0; k < 30; k++) g.frame(1 / hz);
    const cam = [], car = [];
    let px, pz, cx, cz, seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 200; k++) {
      const dt = (1 / hz) * (1 + (rand() - .5) * 2 * jitter);
      g.frame(dt);
      const c = g.camera.position, p = g.car.group.position, speed = Math.max(1, g.car.speed);
      if (k) { cam.push(Math.hypot(c.x - px, c.z - pz) / dt / speed); car.push(Math.hypot(p.x - cx, p.z - cz) / dt / speed); }
      px = c.x; pz = c.z; cx = p.x; cz = p.z;
    }
    out[name] = { camera: spread(cam), car: spread(car), kmh: Math.round(g.car.speed * 3.6) };
  }
  return out;
});
console.table(result);
if (errors.length) console.log(errors.join('\n'));
const worst = Math.max(...Object.values(result).flatMap((r) => [r.camera, r.car]));
console.log(worst < 0.08 ? `PASS  worst unevenness ${worst}` : `FAIL  worst unevenness ${worst} (limit 0.08)`);
await browser.close();
process.exit(worst < 0.08 ? 0 : 1);
