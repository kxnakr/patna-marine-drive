// Shared headless-browser plumbing for the tools: serves the checkout from disk at http://game.local/
// (no local server) and opens pages in a GPU-backed Chromium. Needs `npm install` in tools/ once, and a
// Chromium that playwright-core can find (`npx playwright-core install chromium`).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary',
};

export async function launch({ width = 1280, height = 720 } = {}) {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  const context = await browser.newContext({ viewport: { width, height } });
  return { browser, context };
}

// Opens a project page. Returns the page plus what it fetched and logged, for load budgets.
export async function openPage(context, target, { blockWeather = true } = {}) {
  const page = await context.newPage();
  const net = { bytes: 0, requests: 0, files: [] }, errors = [], info = [];
  await page.route('http://game.local/**', (route) => {
    let file = path.join(ROOT, decodeURIComponent(new URL(route.request().url()).pathname));
    if (file.startsWith(ROOT) && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    const body = fs.readFileSync(file);
    net.bytes += body.length; net.requests++; net.files.push([path.relative(ROOT, file), body.length]);
    route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body });
  });
  if (blockWeather) await page.route(/open-meteo\.com/, (route) => route.abort());
  page.on('pageerror', (error) => errors.push('pageerror ' + error.message));
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' && !/open-meteo|ERR_FAILED/.test(text)) errors.push('console ' + text.slice(0, 400));
    else if (text.startsWith('[')) info.push(text.slice(0, 2000));
  });
  await page.goto('http://game.local/' + target);
  return { page, net, errors, info };
}
