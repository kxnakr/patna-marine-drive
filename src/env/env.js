// Shared environment state: the ONE source of truth every system reads (sky, light, weather FX, water,
// crowd, traffic, vehicle physics, audio, HUD). Owned by src/env/core.js, which fills it each frame.
// Every value is already smoothed, so readers never see jumps. Readers must not write to it.
//
// provenance: what the current numbers are based on, shown in the HUD:
//   'live'      verified Open-Meteo data for Patna, fetched at env.data.fetchedAt (cached copies say so)
//   'stale'     the last verified data, older than 45 min (offline / API failure); still real, but old
//   'simulated' no real data available: a plausible season/time-of-day model (clearly labelled)
//   'custom'    the user's own settings (Custom Weather Mode)
// mode: 'live' | 'custom' | 'timelapse'
export const ENV = {
  mode: 'live',
  provenance: 'simulated',
  data: null,            // last raw verified reading { fetchedAt, temp, humidity, rain, cloud, windSpeed, windDir, visibility, code, sunrise, sunset }

  // clock (Asia/Kolkata)
  time: {
    date: new Date(),    // the simulated instant (real now in live mode, scrubbed in time-lapse)
    ist: { h: 12, m: 0, s: 0, dayOfYear: 1, month: 1, hour: 12 },   // env-core: + year, day, hour (fractional)
    label: '12:00 PM',   // env-core: formatted IST clock
    rate: 1,             // simulated seconds per real second (time-lapse > 1)
  },

  // astronomy for Patna (25.61 N, 85.14 E)
  sun: { dir: [0, 1, 0], altitude: 0.7, azimuth: 0, sunrise: null, sunset: null, daylight: 1, twilight: 0, solarNoon: null, dawn: null, dusk: null },   // env-core: + solarNoon, civil dawn/dusk (ms)
  moon: { dir: [0, -1, 0], altitude: -0.5, azimuth: 0, phase: 0, illumination: 0, name: '' },   // env-core: + phase name

  // weather, all 0..1 unless a unit is given, smoothed
  temp: 26,              // deg C
  humidity: 0.6,
  cloud: 0.2,
  rain: 0,               // rain intensity (0 = none, 1 = heavy monsoon ~ 20 mm/h)
  rainMm: 0,             // mm/h
  storm: 0,              // thunderstorm strength (drives lightning + thunder)
  fog: 0,                // winter fog density
  visibility: 10000,     // metres
  haze: 0.3,             // dust/pollution haze
  heatHaze: 0,           // shimmer over hot asphalt (hot, sunny, dry)
  windSpeed: 2,          // m/s
  windDir: 0,            // radians, direction the wind blows TOWARDS, in world frame (x north, z east)
  wind: [0, 0],          // world-space wind vector (m/s)
  wetness: 0,            // surfaces: rises with rain, dries slowly with sun/wind
  puddles: 0,            // standing water amount, lags wetness
  waterLevel: 0,         // Ganga level offset in metres from the dry-season model (seasonal)

  // events (one-frame pulses or decaying)
  lightning: 0,          // flash brightness 0..1 this frame
  thunderQueue: [],      // [{ at: seconds on performance.now()/1000 when the thunder is heard, power, dist }] for audio

  // derived helpers for the living city
  lightsOn: 0,           // street/shop/headlights level 0..1 (dusk, night, storm, fog)
  crowdLevel: 1,         // how many people are out, 0..1 (time of day x weather)
  trafficLevel: 1,       // traffic density 0..1 (rush hours x weather)
  traction: 1,           // tyre grip multiplier (wet 0.7, puddles lower)
  driven: false,         // [env-life] env-core sets true once it fills ENV each frame; until then the living city follows the legacy T / Y state

  // ---- env-core additions (defaults; filled by src/env/core.js) ----
  t: 0,                  // env-core: env seconds since start (real time). NOTE thunderQueue[].at uses performance.now()/1000
  gusts: 3,              // env-core: wind gusts m/s
  code: 0,               // env-core: WMO weather code in use
  condition: 'Clear',    // env-core: human label for the code
  sources: {             // env-core: per value 'measured' | 'forecast' | 'simulated' | 'custom'
    temp: 'simulated', humidity: 'simulated', cloud: 'simulated', rain: 'simulated', wind: 'simulated', visibility: 'simulated',
    haze: 'simulated', wetness: 'simulated', puddles: 'simulated', waterLevel: 'simulated', crowd: 'simulated', traffic: 'simulated',
  },
  live: { status: 'idle', error: null, nextAt: 0, storage: true },   // env-core: Open-Meteo client state
  timelapse: { rate: 600, paused: false, startMs: 0 },               // env-core: time-lapse settings
};
export const listeners = new Set();     // f(ENV) called after each core update
export const onEnv = (f) => { listeners.add(f); return () => listeners.delete(f); };
