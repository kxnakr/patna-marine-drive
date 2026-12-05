// Player settings kept between visits. A URL parameter always wins for the visit it is given in
// (?q=low, ?shake=0), which is what the capture and check tools rely on.
const KEY = 'gangapath.settings.v1';
const DEFAULTS = { quality: 'auto', ao: true, bloom: 1, grain: true, shake: 1, sensitivity: 1, volume: 0.8, sound: true };

function store() {
  try { const s = window.localStorage; s.getItem(KEY); return s; } catch { return null; }
}
function read() {
  try { return { ...DEFAULTS, ...JSON.parse(store()?.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}

export const settings = read();
export function saveSettings() {
  try { store()?.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode: settings last for the visit */ }
}

// The graphics preset for this device when the player has not chosen one. Phones and tablets, and
// computers that report little memory, start on the light presets; the frame-time governor in main.js
// then lowers the resolution further if frames still run late.
export function autoQuality() {
  const touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  const memory = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 8;
  if (touch) return memory >= 6 && cores >= 6 ? 'balanced' : 'low';
  if (memory <= 4 || cores <= 4) return 'balanced';
  return 'high';
}
export const isTouch = () => matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
