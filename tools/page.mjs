// Screenshot any project page headlessly: node tools/page.mjs <path?query> <out.png> [evalJS] [w] [h]
import { createRequire } from 'module';
import fs from 'fs'; import path from 'path';
const require = createRequire('/Users/shashwat/Documents/ChatGPT/hello/aetheria/');
const { chromium } = require('playwright-core');
const [url, out, ev = '', W = '1200', H = '600'] = process.argv.slice(2);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.hdr': 'application/octet-stream' };
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const page = await (await browser.newContext({ viewport: { width: +W, height: +H } })).newPage();
await page.route('http://game.local/**', (route) => {
  const f = path.join(ROOT, decodeURIComponent(new URL(route.request().url()).pathname));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
  route.fulfill({ status: 200, contentType: T[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
});
const errs = []; page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); else if (process.env.LOG) console.log(m.text()); });
await page.goto('http://game.local/' + url);
await page.waitForFunction('window.__ready', { timeout: 90000 }).catch(() => errs.push('timeout waiting __ready'));
if (ev) console.log(await page.evaluate(ev));
await page.screenshot({ path: out });
console.log(errs.slice(0, 10).join('\n'));
await browser.close();
