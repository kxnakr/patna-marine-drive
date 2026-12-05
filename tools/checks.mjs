// Runs every scenario of tools/interaction-test.html headlessly and reports pass/fail.
//   node tools/checks.mjs [scenario ...]
import { launch, openPage } from './headless.mjs';

const { browser, context } = await launch({ width: 1100, height: 900 });
const { page } = await openPage(context, 'tools/interaction-test.html');
const all = await page.$$eval('#scenario option', (options) => options.map((o) => o.value));
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : all;
let failed = 0;
for (const name of wanted) {
  await page.selectOption('#scenario', name);
  await page.click('#run');
  await page.waitForFunction(() => !document.querySelector('#run').disabled && !/^Loading/.test(document.querySelector('#result').textContent), { timeout: 240000 }).catch(() => {});
  const text = (await page.textContent('#result')).trim();
  const ok = text.startsWith('Passed');
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '\n      ' + text.split('\n').slice(0, 4).join('\n      ')}`);
}
console.log(failed ? `${failed} of ${wanted.length} failed` : `all ${wanted.length} passed`);
await browser.close();
process.exit(failed ? 1 : 0);
