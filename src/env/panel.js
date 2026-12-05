// Environment panel (G key or the button by the clock): mode switch, live readout with provenance,
// which values are measured vs simulated, Custom sliders and Time-lapse controls.
// DOM is written at 4 Hz while open (the HUD badge at 2 Hz), never per frame.
import { ENV } from './env.js';
import { fmtIST, istParts, istToMs } from './astro.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const compass = (rad) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((rad / (Math.PI / 4)) % 8 + 8) % 8) % 8];
const DEG = 180 / Math.PI;

// the provenance badge text, shared by the HUD and the panel
export function badge(core) {
  const st = ENV.live.status, d = ENV.data, fetched = d ? fmtIST(d.fetchedAt) + ' IST' : '';
  if (ENV.mode === 'custom') return { cls: 'custom', text: 'CUSTOM', detail: 'Your settings, not real conditions' };
  if (ENV.mode === 'timelapse') {
    const rate = ENV.time.rate ? '×' + ENV.time.rate : 'paused';
    const real = ENV.provenance !== 'simulated';
    return { cls: 'lapse', text: `TIME-LAPSE ${rate}`, detail: real ? 'Open-Meteo hourly history/forecast, interpolated' : 'Outside the forecast window: SIMULATED Patna climate' };
  }
  if (ENV.provenance === 'simulated') {
    const why = st === 'loading' ? 'fetching Open-Meteo…' : ENV.live.error ? 'Open-Meteo unavailable (' + ENV.live.error + ')' : 'no live data yet';
    return { cls: 'sim', text: 'SIMULATED', detail: 'Patna climate model; ' + why };
  }
  if (st === 'stale' || ENV.provenance === 'stale') return { cls: 'stale', text: 'STALE', detail: `Last verified Open-Meteo data, fetched ${fetched}` + (ENV.live.error ? '; retrying (' + ENV.live.error + ')' : '') };
  if (st === 'cached') return { cls: 'cached', text: 'CACHED', detail: `Open-Meteo, fetched ${fetched} (stored copy)` };
  return { cls: 'live', text: 'LIVE', detail: `Open-Meteo · fetched ${fetched}` };
}

export function createEnvPanel(core, hud) {
  const root = el('div', 'envPanel hidden'); root.id = 'envPanel';
  root.addEventListener('keydown', (e) => { if (e.code !== 'KeyG' && e.code !== 'Escape') e.stopPropagation(); });
  for (const t of ['pointerdown', 'mousedown', 'wheel']) root.addEventListener(t, (e) => e.stopPropagation());
  const head = el('div', 'envHead');
  head.append(el('b', null, 'Environment · Patna'));
  const close = el('button', 'envX', '×'); close.title = 'Close (G)'; head.append(close);
  root.append(head);

  const modes = el('div', 'envModes');
  const modeBtn = {};
  for (const [m, label] of [['live', 'Live'], ['custom', 'Custom'], ['timelapse', 'Time-lapse']]) {
    const b = el('button', null, label); b.dataset.mode = m; modes.append(b); modeBtn[m] = b;
    b.addEventListener('click', () => { if (m === 'timelapse') core.lapseFrom(core.displayMs); else core.setMode(m); refresh(true); });
  }
  root.append(modes);
  const prov = el('div', 'envProv'), provTag = el('span', 'envTag'), provText = el('span');
  prov.append(provTag, provText); root.append(prov);

  // readout rows: [key, label, source key]
  const rows = [['time', 'Time (IST)'], ['sun', 'Sun'], ['moon', 'Moon'], ['cond', 'Sky', 'cloud'], ['temp', 'Temperature', 'temp'],
    ['hum', 'Humidity', 'humidity'], ['cloud', 'Cloud cover', 'cloud'], ['rain', 'Rain', 'rain'], ['wind', 'Wind', 'wind'],
    ['vis', 'Visibility', 'visibility'], ['air', 'Fog · haze', 'haze'], ['wet', 'Wet roads · puddles', 'wetness'],
    ['river', 'Ganga level', 'waterLevel'], ['crowd', 'Crowd · traffic', 'crowd'], ['lights', 'Street lights']];
  const table = el('div', 'envRows'), cells = {};
  for (const [k, label, s] of rows) {
    const r = el('div', 'envRow'), v = el('span', 'envVal'), tag = el('span', 'envSrc');
    r.append(el('span', 'envKey', label), v, tag); table.append(r);
    cells[k] = { v, tag, s };
  }
  root.append(table);
  root.append(el('div', 'envNote', 'measured = Open-Meteo reading · forecast = Open-Meteo hourly model · simulated = derived by the game from those inputs (or the Patna climate model when no data)'));

  // custom sliders
  const customBox = el('div', 'envBox');
  customBox.append(el('div', 'envSub', 'Custom weather'));
  const presets = el('div', 'envModes small');
  for (const [p, label] of [['clear', 'Clear'], ['monsoon', 'Monsoon'], ['storm', 'Storm'], ['fog', 'Winter fog']]) {
    const b = el('button', null, label); b.addEventListener('click', () => { core.preset(p); syncSliders(); refresh(true); }); presets.append(b);
  }
  customBox.append(presets);
  const sliders = {};
  const sliderDefs = [['hour', 'Time', 0, 24, .05, v => fmtIST(istToMs(2026, 1, 1) + v * 3600000)], ['rain', 'Rain', 0, 1, .01, v => Math.round(v * 100) + '%'],
    ['fog', 'Fog', 0, 1, .01, v => Math.round(v * 100) + '%'], ['cloud', 'Cloud', 0, 1, .01, v => Math.round(v * 100) + '%'],
    ['wind', 'Wind', 0, 20, .1, v => v.toFixed(1) + ' m/s'], ['temp', 'Temp', 4, 46, .5, v => v.toFixed(1) + ' °C'],
    ['month', 'Season', 1, 12, 1, v => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][v - 1] + ' (river level)']];
  for (const [k, label, min, max, stepV, fmt] of sliderDefs) {
    const row = el('label', 'envSlider'), input = el('input'), out = el('span', 'envOut');
    Object.assign(input, { type: 'range', min, max, step: stepV });
    input.addEventListener('input', () => { core.setCustom(k, +input.value); out.textContent = fmt(+input.value); refresh(true); });
    row.append(el('span', null, label), input, out); customBox.append(row);
    sliders[k] = { input, out, fmt };
  }
  root.append(customBox);

  // time-lapse controls
  const lapseBox = el('div', 'envBox');
  lapseBox.append(el('div', 'envSub', 'Time-lapse'));
  const rateRow = el('div', 'envModes small'), rateBtn = {};
  for (const r of [60, 300, 900, 1800, 3600]) {
    const b = el('button', null, '×' + r); b.addEventListener('click', () => { core.setRate(r); if (core.mode !== 'timelapse') core.lapseFrom(core.displayMs); refresh(true); });
    rateRow.append(b); rateBtn[r] = b;
  }
  lapseBox.append(rateRow);
  const ctl = el('div', 'envLapse');
  const pause = el('button', null, 'Pause'), fromNow = el('button', null, 'From now');
  const date = el('input'); date.type = 'date'; const hour = el('input'); Object.assign(hour, { type: 'number', min: 0, max: 23, value: 5 });
  const go = el('button', null, 'Start');
  pause.addEventListener('click', () => { core.lapse.paused = !core.lapse.paused; refresh(true); });
  fromNow.addEventListener('click', () => { core.lapseFrom(Date.now()); refresh(true); });
  go.addEventListener('click', () => {
    const [y, m, d] = (date.value || '').split('-').map(Number);
    if (y && m && d) { core.lapseFrom(istToMs(y, m, d, Math.max(0, Math.min(23, +hour.value || 0)))); refresh(true); }
  });
  ctl.append(pause, fromNow, date, el('span', null, 'h'), hour, go);
  lapseBox.append(ctl);
  root.append(lapseBox);
  document.body.append(root);

  function syncSliders() {
    for (const k in sliders) { const s = sliders[k]; s.input.value = core.custom[k]; s.out.textContent = s.fmt(+core.custom[k]); }
  }
  const pct = (x) => Math.round(x * 100) + '%';
  const set = (k, text) => { if (cells[k].v.textContent !== text) cells[k].v.textContent = text; };
  const tag = (k, s) => { const c = cells[k]; const t = s || ENV.sources[c.s] || ''; if (c.tag.dataset.s !== t) { c.tag.dataset.s = t; c.tag.textContent = t; } };
  let open = false, acc = 0, hudAcc = 1;

  function refresh(force) {
    const b = badge(core);
    if (open || force) {
      for (const m in modeBtn) modeBtn[m].classList.toggle('on', ENV.mode === m);
      provTag.className = 'envTag ' + b.cls; provTag.textContent = b.text; provText.textContent = b.detail;
      const s = ENV.sun, mo = ENV.moon, p = ENV.time.ist;
      set('time', `${ENV.time.label} · ${p.day}/${p.month}/${p.year}`); tag('time', ENV.mode === 'live' ? 'real clock' : ENV.mode);
      set('sun', `${(s.altitude * DEG).toFixed(1)}° up, az ${(s.azimuth * DEG).toFixed(0)}° · rise ${s.sunrise ? fmtIST(s.sunrise) : '–'} · set ${s.sunset ? fmtIST(s.sunset) : '–'}`); tag('sun', 'astronomy');
      set('moon', `${mo.name} ${pct(mo.illumination)} · ${(mo.altitude * DEG).toFixed(0)}° ${mo.altitude > 0 ? 'up' : 'below horizon'}`); tag('moon', 'astronomy');
      set('cond', `${ENV.condition}${ENV.storm > .2 ? ' · lightning' : ''}`);
      set('temp', `${ENV.temp.toFixed(1)} °C`); set('hum', pct(ENV.humidity)); set('cloud', pct(ENV.cloud));
      set('rain', `${ENV.rainMm.toFixed(1)} mm/h (${pct(ENV.rain)})`);
      set('wind', `${ENV.windSpeed.toFixed(1)} m/s toward ${compass(ENV.windDir)} · gusts ${ENV.gusts.toFixed(1)}`);
      set('vis', ENV.visibility >= 1000 ? (ENV.visibility / 1000).toFixed(1) + ' km' : Math.round(ENV.visibility) + ' m');
      set('air', `fog ${pct(ENV.fog)} · haze ${pct(ENV.haze)}${ENV.heatHaze > .05 ? ' · heat shimmer ' + pct(ENV.heatHaze) : ''}`);
      set('wet', `${pct(ENV.wetness)} · ${pct(ENV.puddles)}`); tag('wet', ENV.mode === 'custom' ? 'simulated' : 'simulated');
      set('river', `+${ENV.waterLevel.toFixed(1)} m over the May low`); tag('river', 'simulated');
      set('crowd', `${pct(ENV.crowdLevel)} · ${pct(ENV.trafficLevel)}`); tag('crowd', 'simulated');
      set('lights', ENV.lightsOn > .5 ? 'on' : ENV.lightsOn > .05 ? 'dimming' : 'off'); tag('lights', 'simulated');
      for (const k of ['cond', 'temp', 'hum', 'cloud', 'rain', 'wind', 'vis', 'air']) tag(k);
      customBox.classList.toggle('dim', ENV.mode !== 'custom');
      lapseBox.classList.toggle('dim', ENV.mode !== 'timelapse');
      pause.textContent = core.lapse.paused ? 'Resume' : 'Pause';
      for (const r in rateBtn) rateBtn[r].classList.toggle('on', ENV.mode === 'timelapse' && core.lapse.rate === +r);
    }
    hud.envBadge(b);
  }
  const toggle = (v = !open) => {
    open = v; root.classList.toggle('hidden', !open);
    if (open) {
      syncSliders();
      if (!date.value) { const p = istParts(Date.now()); date.value = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`; }
      refresh(true);
    }
    return open;
  };
  close.addEventListener('click', () => toggle(false));
  hud.onEnvButton = () => toggle();
  return {
    toggle, get open() { return open; }, syncSliders,
    tick(dt) {
      acc += dt; hudAcc += dt;
      if (open && acc > .25) { acc = 0; hudAcc = 0; refresh(); }
      else if (hudAcc > .5) { hudAcc = 0; hud.envBadge(badge(core)); }
      hud.clock(ENV.time.label);
    },
  };
}
