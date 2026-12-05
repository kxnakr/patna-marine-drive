// node tools/env-astro-test.mjs : checks src/env/astro.js against an independent NOAA solar
// calculation and Patna sunrise/sunset times published by Open-Meteo (archive + forecast APIs,
// fetched 2026-12-05, IST, minute resolution; tolerance 2 min).
import { sunTimes, sunPosition, moonIllumination, istToMs, fmtIST, istParts, phaseName } from '../src/env/astro.js';
const rad = Math.PI / 180;
let fail = 0;
const check = (label, ok, info) => { console.log((ok ? 'PASS ' : 'FAIL ') + label + '  ' + info); if (!ok) fail++; };

// NOAA general solar position (Spencer/NOAA fractional-year equations) - independent of SunCalc
function noaa(ms, lat = 25.61, lon = 85.14) {
  const d = new Date(ms), y = d.getUTCFullYear();
  const doy = (Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(y, 0, 1)) / 864e5 + 1;
  const hr = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  const g = 2 * Math.PI / 365 * (doy - 1 + (hr - 12) / 24);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const tst = hr * 60 + eq + 4 * lon, ha = (tst / 4 - 180) * rad, phi = lat * rad;
  const cz = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha), zen = Math.acos(cz);
  let az = Math.acos((Math.sin(phi) * cz - Math.sin(dec)) / (Math.cos(phi) * Math.sin(zen)));
  az = ha > 0 ? (az + Math.PI) % (2 * Math.PI) : (3 * Math.PI - az) % (2 * Math.PI);
  return { alt: Math.PI / 2 - zen, az };
}
// Open-Meteo Patna times [y,m,d, sunrise h:m, sunset h:m] (IST)
const ref = [[2026, 3, 20, '5:53', '18:00'], [2026, 6, 21, '4:59', '18:43'], [2026, 9, 23, '5:38', '17:45'], [2026, 12, 5, '6:21', '16:58'], [2026, 12, 20, '6:30', '17:03']];
const mins = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
for (const [y, m, d, sr, ss] of ref) {
  const t = sunTimes(istToMs(y, m, d, 12));
  const r = istParts(t.sunrise), s = istParts(t.sunset);
  const dr = r.h * 60 + r.m + r.s / 60 - mins(sr), dsn = s.h * 60 + s.m + s.s / 60 - mins(ss);
  check(`${y}-${m}-${d} sunrise`, Math.abs(dr) <= 2, `${fmtIST(t.sunrise)} vs ${sr} (${dr.toFixed(1)} min)`);
  check(`${y}-${m}-${d} sunset `, Math.abs(dsn) <= 2, `${fmtIST(t.sunset)} vs ${ss} (${dsn.toFixed(1)} min)`);
}
let worst = 0;
for (let h = 0; h < 24 * 365; h += 37) {
  const ms = istToMs(2026, 1, 1) + h * 3600e3, a = sunPosition(ms), b = noaa(ms);
  if (b.alt < 0.05) continue; // skip refraction zone / night
  const sep = Math.acos(Math.min(1, Math.sin(a.trueAltitude) * Math.sin(b.alt) + Math.cos(a.trueAltitude) * Math.cos(b.alt) * Math.cos(a.azimuth - b.az)));
  worst = Math.max(worst, sep / rad); // angular separation on the sky
}
check('sun position vs NOAA over 2026', worst < 0.5, `max error ${worst.toFixed(3)} deg`);
const noon = sunPosition(sunTimes(istToMs(2026, 6, 21, 12)).solarNoon);
check('June solstice noon altitude', Math.abs(noon.trueAltitude / rad - (90 - 25.61 + 23.44)) < .3, `${(noon.trueAltitude / rad).toFixed(2)} deg`);
// known lunar phases: full moon 2026-12-24 01:28 UTC, new moon 2026-12-09 00:52 UTC
const full = moonIllumination(Date.UTC(2026, 11, 24, 1, 28)), nw = moonIllumination(Date.UTC(2026, 11, 9, 0, 52));
check('full moon 2026-12-24', full.fraction > .99, `fraction ${full.fraction.toFixed(3)} phase ${full.phase.toFixed(3)} ${phaseName(full.phase)}`);
check('new moon 2026-12-09', nw.fraction < .01, `fraction ${nw.fraction.toFixed(3)} ${phaseName(nw.phase)}`);
const now = Date.now(), sp = sunPosition(now), mi = moonIllumination(now);
console.log(`now ${fmtIST(now, true)} IST: sun alt ${(sp.altitude / rad).toFixed(1)} az ${(sp.azimuth / rad).toFixed(1)}; moon ${phaseName(mi.phase)} ${(mi.fraction * 100).toFixed(0)}%`);
process.exit(fail ? 1 : 0);
