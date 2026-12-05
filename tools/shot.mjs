// Headless check: node tools/shot.mjs <name> "<query>" <steps> [keys,comma] [w] [h]
// Serves files via page.route; needs playwright-core (borrowed from another local project).
import { createRequire } from 'module';
const require = createRequire('/Users/shashwat/Documents/ChatGPT/hello/aetheria/');
const { chromium } = require('playwright-core');
const [name = 'a', query = '', steps = '60', keyStr = '', W = '1280', H = '720'] = process.argv.slice(2);
const OUT = process.env.OUT || '/private/tmp/claude-501/s/195188918881/scratchpad';
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const page = await (await browser.newContext({ viewport: { width: +W, height: +H } })).newPage();
const errs = [];
// serve the project from disk (no local server needed)
import fs from 'fs'; import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json' };
await page.route('http://game.local/**', (route) => {
  const u = new URL(route.request().url()); const f = path.join(ROOT, decodeURIComponent(u.pathname));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
  route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
});
// BLOCK=1 aborts Open-Meteo (API-down test); INIT runs before page scripts (e.g. seed localStorage)
if (process.env.BLOCK) await page.route(/open-meteo\.com/, (route) => route.abort());
if (process.env.INIT) await page.addInitScript(process.env.INIT);
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text()); });
await page.goto(`http://game.local/index.html?capture&${query}`);
await page.waitForFunction('window.__step', { timeout: 60000 }).catch(() => {});
// steps: "60" (hold keyStr) or a script "60:KeyW,KeyA|1:!KeyF|30:KeyW" (! = press once)
const segs = steps.includes(':') ? steps.split('|').map((s) => { const [n, k = ''] = s.split(':'); return [+n, k ? k.split(',') : []]; }) : [[+steps, keyStr ? keyStr.split(',') : []]];
if (process.env.EVAL) await page.evaluate(process.env.EVAL);
const t0 = Date.now(); let total = 0;
let segI = 0;
for (const [n, ks] of segs) {
  if (segI++ === 1 && process.env.MID) await page.evaluate(process.env.MID);
  const hold = ks.filter((k) => !k.startsWith('!')), press = ks.filter((k) => k.startsWith('!')).map((k) => k.slice(1));
  for (let i = 0; i < n; i++) { await page.evaluate(([h, p]) => { p.forEach((c) => window.__press(c)); window.__step(1 / 30, h); }, [hold, i === 0 ? press : []]); total++; }
}
const ms = (Date.now() - t0) / Math.max(1, total);
const info = await page.evaluate(() => { const g = window.__game; if (!g) return null; const c = g.car; return { mode: g.mode, x: +c.x.toFixed(1), z: +c.z.toFixed(1), kmh: Math.round(c.speed * 3.6), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles }; });
if (process.env.END) await page.evaluate(process.env.END);
if (process.env.PROBE) console.log('PROBE ' + JSON.stringify(await page.evaluate(process.env.PROBE)));
await page.screenshot({ path: `${OUT}/${name}.png` });
console.log(JSON.stringify({ info, msPerStep: ms.toFixed(1) }));
console.log(errs.filter((e)=>!e.includes("useProgram")).slice(0, 15).join('\n'));
await browser.close();
