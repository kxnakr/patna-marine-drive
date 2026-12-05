// Open-Meteo client for Patna: free, no key. Never blocks the frame: one timer, async fetch with an
// 8 s timeout, localStorage cache, 12 min refresh, exponential backoff on failure, offline fallback.
//
// state.status: 'idle' | 'loading' | 'live' (fresh fetch this session) | 'cached' (from storage, < 45 min)
//               | 'stale' (verified but old) | 'offline' (no verified data at all)
import { LAT, LON } from './astro.js';

const KEY = 'gangapath.openmeteo.v1';
const REFRESH = 12 * 60000, TIMEOUT = 8000, STALE = 45 * 60000, MAX_BACKOFF = 30 * 60000;
const CURRENT = 'temperature_2m,relative_humidity_2m,precipitation,rain,showers,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,weather_code,is_day';
const HOURLY = 'temperature_2m,relative_humidity_2m,precipitation,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,weather_code';
export const API_URL = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}`
  + `&current=${CURRENT}&hourly=${HOURLY}&daily=sunrise,sunset&past_days=2&forecast_days=3`
  + `&wind_speed_unit=ms&timezone=Asia%2FKolkata&timeformat=unixtime`;

const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi) ? v : null;

// Normalise one API response into our own shape. Every field may be null (missing or out of range).
export function parse(json, fetchedAt) {
  const c = json?.current;
  if (!c || typeof c.time !== 'number') throw new Error('Open-Meteo: no current block');
  const reading = {
    fetchedAt, observedAt: c.time * 1000,
    temp: num(c.temperature_2m, -20, 55), humidity: num(c.relative_humidity_2m, 0, 100),
    precipitation: num(c.precipitation, 0, 300), rain: num(c.rain, 0, 300), showers: num(c.showers, 0, 300),
    cloud: num(c.cloud_cover, 0, 100), windSpeed: num(c.wind_speed_10m, 0, 80), windDir: num(c.wind_direction_10m, 0, 360),
    gusts: num(c.wind_gusts_10m, 0, 120),
    // visibility is often missing or capped/odd in the model output: accept 0..100 km only
    visibility: num(c.visibility, 0, 100000), code: num(c.weather_code, 0, 99), isDay: num(c.is_day, 0, 1),
    sunrise: null, sunset: null, hourly: null,
  };
  const d = json.daily;
  if (d?.time?.length) {
    reading.sunrise = d.sunrise?.map(t => t * 1000) ?? null; reading.sunset = d.sunset?.map(t => t * 1000) ?? null;
  }
  const h = json.hourly;
  if (h?.time?.length) {
    const col = (name, lo, hi) => (h[name] || []).map(v => num(v, lo, hi));
    reading.hourly = {
      time: h.time.map(t => t * 1000), temp: col('temperature_2m', -20, 55), humidity: col('relative_humidity_2m', 0, 100),
      precipitation: col('precipitation', 0, 300), cloud: col('cloud_cover', 0, 100), windSpeed: col('wind_speed_10m', 0, 80),
      windDir: col('wind_direction_10m', 0, 360), gusts: col('wind_gusts_10m', 0, 120), visibility: col('visibility', 0, 100000),
      code: col('weather_code', 0, 99),
    };
  }
  return reading;
}

// Interpolate the hourly series at instant ms. Returns null outside the series or when no data.
// Angles (windDir) are blended on the circle; codes take the nearest hour.
export function sampleHourly(hourly, ms, out = {}) {
  const T = hourly?.time;
  if (!T || T.length < 2 || ms < T[0] || ms > T[T.length - 1]) return null;
  let i = Math.min(T.length - 2, Math.max(0, Math.floor((ms - T[0]) / 3600000)));
  while (i > 0 && T[i] > ms) i--;
  while (i < T.length - 2 && T[i + 1] < ms) i++;
  const f = (ms - T[i]) / (T[i + 1] - T[i]);
  const lerp = (arr) => {
    const a = arr[i], b = arr[i + 1];
    if (a == null) return b; if (b == null) return a;
    return a + (b - a) * f;
  };
  for (const k of ['temp', 'humidity', 'precipitation', 'cloud', 'windSpeed', 'gusts', 'visibility']) out[k] = lerp(hourly[k]);
  const a = hourly.windDir[i], b = hourly.windDir[i + 1];
  out.windDir = a == null ? b : b == null ? a : a + ((((b - a) % 360) + 540) % 360 - 180) * f;
  out.code = (f < .5 ? hourly.code[i] : hourly.code[i + 1]) ?? hourly.code[i] ?? hourly.code[i + 1];
  out.rain = out.precipitation;
  return out;
}

function storage() {
  try { const s = window.localStorage, k = '__gp_probe'; s.setItem(k, '1'); s.removeItem(k); return s; } catch { return null; }
}

export function createLive({ fetchImpl = (...a) => fetch(...a), now = () => Date.now(), autostart = true } = {}) {
  const store = storage();
  const state = { status: 'idle', reading: null, error: null, failures: 0, nextAt: 0, lastAttempt: 0, storage: !!store, source: null };
  let timer = 0, inflight = null, disposed = false;

  // load the cached copy first so the world starts on real (if old) numbers
  try {
    const raw = store?.getItem(KEY);
    if (raw) {
      const r = JSON.parse(raw);
      if (r && typeof r.fetchedAt === 'number' && typeof r.observedAt === 'number') { state.reading = r; state.source = 'cache'; }
    }
  } catch { /* corrupt cache: ignore */ }

  const refreshStatus = () => {
    const r = state.reading;
    if (!r) state.status = inflight ? 'loading' : 'offline';
    else if (now() - r.fetchedAt > STALE) state.status = 'stale';
    else state.status = state.source === 'net' ? 'live' : 'cached';
    return state.status;
  };

  const schedule = (ms) => {
    clearTimeout(timer);
    if (disposed) return;
    state.nextAt = now() + ms;
    timer = setTimeout(() => { if (document.hidden) schedule(30000); else refresh(); }, ms);
  };

  async function refresh() {
    if (inflight || disposed) return inflight;
    state.lastAttempt = now();
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const kill = setTimeout(() => ctl?.abort(), TIMEOUT);
    inflight = (async () => {
      try {
        const res = await fetchImpl(API_URL, { signal: ctl?.signal, cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const reading = parse(await res.json(), now());
        state.reading = reading; state.source = 'net'; state.error = null; state.failures = 0;
        try { store?.setItem(KEY, JSON.stringify(reading)); } catch { /* quota / private mode */ }
        schedule(REFRESH);
      } catch (err) {
        state.failures++;
        state.error = err?.name === 'AbortError' ? 'timeout after 8 s' : String(err?.message || err);
        // 30 s, 1 min, 2 min ... capped at 30 min, with jitter so many tabs don't sync up
        schedule(Math.min(MAX_BACKOFF, 30000 * 2 ** (state.failures - 1)) * (0.85 + Math.random() * 0.3));
      } finally {
        clearTimeout(kill); inflight = null; refreshStatus();
      }
    })();
    refreshStatus();
    return inflight;
  }

  // a tab coming back after a long sleep refreshes right away if its data is due
  const onVisible = () => { if (!document.hidden && now() >= state.nextAt - 1000) refresh(); };
  document.addEventListener('visibilitychange', onVisible);
  const onOnline = () => { state.failures = 0; refresh(); };
  addEventListener('online', onOnline);

  if (autostart) {
    const fresh = state.reading && now() - state.reading.fetchedAt < REFRESH;
    if (fresh) schedule(REFRESH - (now() - state.reading.fetchedAt)); else refresh();
  }
  refreshStatus();

  return {
    state, refresh, refreshStatus,
    sample: (ms, out) => sampleHourly(state.reading?.hourly, ms, out),
    dispose() {
      disposed = true; clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible); removeEventListener('online', onOnline);
    },
  };
}
