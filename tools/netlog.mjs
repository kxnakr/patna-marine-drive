// What the game downloads before it can be played: node tools/netlog.mjs [query] [--files]
// Prints bytes per folder (and every file with --files), so loading work can be measured.
import fs from 'node:fs';
import { launch, openPage } from './headless.mjs';

const query = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'q=high&live=0&time=day';
const { browser, context } = await launch({ width: 1280, height: 720 });
const started = Date.now();
const { page, net, errors } = await openPage(context, 'index.html?capture&' + query);
await page.waitForFunction('window.__step', { timeout: 240000 });
const ready = Date.now() - started;
const folders = {};
for (const [file, bytes] of net.files) { const dir = file.split('/').slice(0, -1).join('/') || '.'; (folders[dir] ||= [0, 0])[0] += bytes; folders[dir][1]++; }
console.log(`${(net.bytes / 1e6).toFixed(1)} MB in ${net.requests} requests, playable after ${(ready / 1000).toFixed(1)} s`);
for (const [dir, [bytes, count]] of Object.entries(folders).sort((a, b) => b[1][0] - a[1][0])) console.log(`${(bytes / 1e6).toFixed(2).padStart(7)} MB ${String(count).padStart(4)}  ${dir}`);
if (process.argv.includes('--files')) for (const [file, bytes] of net.files.sort((a, b) => b[1] - a[1])) console.log(`${(bytes / 1e6).toFixed(2).padStart(7)}  ${file}`);
if (process.argv.includes('--json')) fs.writeFileSync(process.argv[process.argv.indexOf('--json') + 1], JSON.stringify(net.files.map(([file]) => file)));
if (errors.length) console.log(errors.join('\n'));
await browser.close();
