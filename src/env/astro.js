// Sun and moon for Patna (25.61 N, 85.14 E).
// The formulas are a port of SunCalc by Vladimir Agafonkin (https://github.com/mourner/suncalc,
// BSD-2-Clause, (c) 2011-2015 Vladimir Agafonkin), itself based on the astronomy formulas at
// aa.quae.nl/en/reken/zonpositie.html and Meeus' lunar terms. Accurate to about a minute for
// sunrise/sunset and well under a degree for the sun and moon positions.
//
// Output angles: altitude above the horizon (radians, refraction included for the sun's rise/set)
// and azimuth measured from NORTH, clockwise toward east (radians). World frame: x north, z east.

export const LAT = 25.61, LON = 85.14;
const PI = Math.PI, rad = PI / 180;
const dayMs = 86400000, J1970 = 2440588, J2000 = 2451545;
const e = rad * 23.4397; // obliquity of the Earth

const toJulian = (ms) => ms / dayMs - 0.5 + J1970;
const fromJulian = (j) => (j + 0.5 - J1970) * dayMs;
const toDays = (ms) => toJulian(ms) - J2000;

const rightAscension = (l, b) => Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
const declination = (l, b) => Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
const azimuthS = (H, phi, dec) => Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
const altitude = (H, phi, dec) => Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
const siderealTime = (d, lw) => rad * (280.16 + 360.9856235 * d) - lw;
function astroRefraction(h) {
  if (h < 0) h = 0;
  return 0.0002967 / Math.tan(h + 0.00312536 / (h + 0.08901179));
}
const solarMeanAnomaly = (d) => rad * (357.5291 + 0.98560028 * d);
function eclipticLongitude(M) {
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  return M + C + rad * 102.9372 + PI;
}
function sunCoords(d) {
  const L = eclipticLongitude(solarMeanAnomaly(d));
  return { dec: declination(L, 0), ra: rightAscension(L, 0) };
}

// sun position at instant ms; altitude includes refraction (what the eye sees)
export function sunPosition(ms, lat = LAT, lng = LON, out = {}) {
  const lw = rad * -lng, phi = rad * lat, d = toDays(ms);
  const c = sunCoords(d), H = siderealTime(d, lw) - c.ra;
  const h = altitude(H, phi, c.dec);
  out.altitude = h + astroRefraction(h) * (h > -0.0175 ? 1 : 0);
  out.trueAltitude = h;
  out.azimuth = (azimuthS(H, phi, c.dec) + PI) % (2 * PI);
  return out;
}

const J0 = 0.0009;
const julianCycle = (d, lw) => Math.round(d - J0 - lw / (2 * PI));
const approxTransit = (Ht, lw, n) => J0 + (Ht + lw) / (2 * PI) + n;
const solarTransitJ = (ds, M, L) => J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
const hourAngle = (h, phi, d) => Math.acos((Math.sin(h) - Math.sin(phi) * Math.sin(d)) / (Math.cos(phi) * Math.cos(d)));

// sunrise / sunset / civil dawn & dusk (ms) for the day containing ms (local solar day)
export function sunTimes(ms, lat = LAT, lng = LON) {
  const lw = rad * -lng, phi = rad * lat, d = toDays(ms);
  const n = julianCycle(d, lw), ds = approxTransit(0, lw, n);
  const M = solarMeanAnomaly(ds), L = eclipticLongitude(M), dec = declination(L, 0);
  const Jnoon = solarTransitJ(ds, M, L);
  const at = (h) => {
    const w = hourAngle(h * rad, phi, dec), a = approxTransit(w, lw, n);
    const Jset = solarTransitJ(a, M, L);
    return [fromJulian(Jnoon - (Jset - Jnoon)), fromJulian(Jset)];
  };
  // SunCalc's closed-form transit runs ~1 min late against its own position model, so polish each
  // event by bisection on the same sunPosition() the renderer uses: the clock and the sun agree.
  const pos = {};
  const refine = (est, h, rising) => {
    let a = est - 1800000, b = est + 1800000;
    for (let i = 0; i < 22; i++) {
      const mid = (a + b) / 2, above = sunPosition(mid, lat, lng, pos).trueAltitude > h * rad;
      if (above === rising) b = mid; else a = mid;
    }
    return (a + b) / 2;
  };
  const [r0, s0] = at(-0.833), [d0, k0] = at(-6);
  let noon = fromJulian(Jnoon), lo = noon - 1800000, hi = noon + 1800000;
  for (let i = 0; i < 30; i++) { // golden-free ternary search for the true transit
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (sunPosition(m1, lat, lng, pos).trueAltitude < sunPosition(m2, lat, lng, pos).trueAltitude) lo = m1; else hi = m2;
  }
  noon = (lo + hi) / 2;
  return { solarNoon: noon, sunrise: refine(r0, -0.833, true), sunset: refine(s0, -0.833, false),
    dawn: refine(d0, -6, true), dusk: refine(k0, -6, false) };
}

function moonCoords(d) {
  const L = rad * (218.316 + 13.176396 * d), M = rad * (134.963 + 13.064993 * d), F = rad * (93.272 + 13.22935 * d);
  const l = L + rad * 6.289 * Math.sin(M), b = rad * 5.128 * Math.sin(F), dt = 385001 - 20905 * Math.cos(M);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: dt };
}

export function moonPosition(ms, lat = LAT, lng = LON, out = {}) {
  const lw = rad * -lng, phi = rad * lat, d = toDays(ms);
  const c = moonCoords(d), H = siderealTime(d, lw) - c.ra;
  let h = altitude(H, phi, c.dec);
  h += astroRefraction(h);
  out.altitude = h;
  out.azimuth = (azimuthS(H, phi, c.dec) + PI) % (2 * PI);
  out.distance = c.dist;
  return out;
}

// phase: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter; fraction = illuminated part
export function moonIllumination(ms, out = {}) {
  const d = toDays(ms), s = sunCoords(d), m = moonCoords(d), sdist = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
  out.fraction = (1 + Math.cos(inc)) / 2;
  out.phase = 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / PI;
  return out;
}

export const PHASE_NAMES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
export const phaseName = (p) => PHASE_NAMES[Math.round(p * 8) % 8];

// unit direction in the world frame (x north, y up, z east)
export function toDir(alt, az, out = [0, 0, 0]) {
  const c = Math.cos(alt);
  out[0] = c * Math.cos(az); out[1] = Math.sin(alt); out[2] = c * Math.sin(az);
  return out;
}

// ---------- IST clock (UTC+5:30, no DST) ----------
export const IST_OFFSET = 5.5 * 3600000;
export function istParts(ms, out = {}) { // arithmetic only: no Date allocation (called per frame)
  const t = ms + IST_OFFSET, days = Math.floor(t / dayMs), sec = Math.floor((t - days * dayMs) / 1000);
  out.h = Math.floor(sec / 3600); out.m = Math.floor(sec / 60) % 60; out.s = sec % 60;
  // civil-from-days (H. Hinnant)
  const z = days + 719468, era = Math.floor(z / 146097), doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy0 = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)), mp = Math.floor((5 * doy0 + 2) / 153);
  out.day = doy0 - Math.floor((153 * mp + 2) / 5) + 1; out.month = mp < 10 ? mp + 3 : mp - 9;
  out.year = yoe + era * 400 + (out.month <= 2 ? 1 : 0);
  const leap = (out.year % 4 === 0 && out.year % 100 !== 0) || out.year % 400 === 0;
  out.dayOfYear = doy0 + (mp >= 10 ? -306 : 59 + (leap ? 1 : 0)) + 1; // doy0 counts from 1 March
  out.hour = out.h + out.m / 60 + out.s / 3600 + (t - days * dayMs - sec * 1000) / 3600000; // fractional IST hour
  return out;
}
export const fmtIST = (ms, seconds = false) => {
  const p = istParts(ms), h12 = ((p.h + 11) % 12) + 1;
  return `${h12}:${String(p.m).padStart(2, '0')}${seconds ? ':' + String(p.s).padStart(2, '0') : ''} ${p.h < 12 ? 'AM' : 'PM'}`;
};
// ms for an IST wall-clock date/time
export const istToMs = (y, mo, d, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi) - IST_OFFSET;
