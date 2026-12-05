// Browser-synthesized vehicle and street sound. N toggles audio.
// env-audio: the ENV-driven spatial ambience (rain, thunder, wind, birds, river, traffic, crowd) lives in
// src/env/audio-ambience.js and is created here on the first user gesture (the N key).
import { Ambience } from './env/audio-ambience.js';
export class Sound {
  constructor() { this.ctx = null; this.on = false; this.paused = false; this.amb = null; this.sleepTimer = 0; }
  init() {
    if (this.ctx) return;
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const c = this.ctx = new A();
    this.master = c.createGain(); this.master.gain.value = 0; this.master.connect(c.destination);
    // engine: two detuned saws through a lowpass
    this.eGain = c.createGain(); this.eGain.gain.value = 0.0;
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 600;
    this.o1 = c.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = c.createOscillator(); this.o2.type = 'square';
    const g2 = c.createGain(); g2.gain.value = 0.35;
    this.o1.connect(this.lp); this.o2.connect(g2).connect(this.lp); this.lp.connect(this.eGain).connect(this.master);
    this.o1.start(); this.o2.start();
    // noise (tyres / wind)
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = c.createBufferSource(); this.noise.buffer = buf; this.noise.loop = true;
    this.bp = c.createBiquadFilter(); this.bp.type = 'bandpass'; this.bp.frequency.value = 1800; this.bp.Q.value = 2;
    this.nGain = c.createGain(); this.nGain.gain.value = 0;
    this.noise.connect(this.bp).connect(this.nGain).connect(this.master);
    const bus = (type, frequency, q) => {
      const filter = c.createBiquadFilter(), level = c.createGain(), pan = c.createStereoPanner();
      filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; level.gain.value = 0;
      this.noise.connect(filter).connect(level).connect(pan).connect(this.master);
      return { filter, level:level.gain, pan:pan.pan };
    };
    this.breeze = bus('lowpass', 435,.7);
    this.murmur = bus('bandpass', 390,.92);
    this.griddle = bus('bandpass', 2600,.72);
    this.roadNoise = bus('bandpass', 164,.88);
    this.hornAt = c.currentTime + 9;
    this.lastAmbience = -1;
    this.noise.start();
    try { this.amb = new Ambience(c, this.master); } catch (e) { console.warn('ambience disabled', e); this.amb = null; }
    // a hidden tab costs nothing: suspend the context, resume on return (if sound is on and not paused)
    this.onVis = () => this.wake();
    document.addEventListener('visibilitychange', this.onVis);
  }
  // run the context only while it can be heard (sound on, map closed, tab visible)
  wake() {
    if (!this.ctx) return;
    clearTimeout(this.sleepTimer); this.sleepTimer = 0;
    const audible = this.on && !this.paused && !document.hidden;
    const g = audible ? 0.625 * (this.volume ?? 0.8) : 0;
    this.master.gain.setTargetAtTime(g, this.ctx.currentTime, audible ? 0.1 : 0.05);
    if (audible) this.ctx.resume();
    else this.sleepTimer = setTimeout(() => { this.sleepTimer = 0; if (!(this.on && !this.paused && !document.hidden)) this.ctx.suspend(); }, 350);
  }
  toggle() { this.init(); if (!this.ctx) return false; this.on = !this.on; this.wake(); return this.on; }
  pause(p) { this.paused = !!p; this.wake(); }
  // ENV ambience; s = { inCar, speed, world, traffic, people, focus, scene }
  envUpdate(dt, camera, s) { if (this.amb && this.on && !this.paused) this.amb.update(dt, camera, s); }
  dispose() {
    clearTimeout(this.sleepTimer);
    if (this.onVis) document.removeEventListener('visibilitychange', this.onVis);
    this.amb?.dispose(); this.ctx?.close();
  }
  engine(rpm, load, slip, active) {
    if (!this.ctx || !this.on) return;
    const t = this.ctx.currentTime, f = 38 + rpm * 120;
    this.o1.frequency.setTargetAtTime(f, t, 0.05); this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.lp.frequency.setTargetAtTime(400 + load * 1400 + rpm * 500, t, 0.08);
    this.eGain.gain.setTargetAtTime(active ? 0.08 + load * 0.08 : 0, t, 0.1);
    this.nGain.gain.setTargetAtTime(active ? Math.min(0.25, slip * 0.03) : 0, t, 0.05);
  }
  ambience(listener, yaw, inCar, stalls, traffic) {
    if (!this.ctx || !this.on) return;
    const time = this.ctx.currentTime;
    if (time - this.lastAmbience < .052) return;
    this.lastAmbience = time;
    const rightX = -Math.cos(yaw), rightZ = Math.sin(yaw);
    let vendor = null, vendorD = 68;
    for (const p of stalls) {
      const d = Math.hypot(p.x - listener.x,p.z - listener.z);
      if (d < vendorD) { vendor = p; vendorD = d; }
    }
    const panAt = (p,d) => p ? ((p.x-listener.x)*rightX + (p.z-listener.z)*rightZ) / Math.max(1,d) : 0;
    const outside = inCar ? .38 : 1;
    const pan = panAt(vendor,vendorD);
    const crowd = vendor ? Math.exp(-vendorD/23) : 0;
    const sizzle = vendor ? Math.exp(-vendorD/5.5) : 0;
    this.murmur.level.setTargetAtTime(crowd * (.070 + Math.sin(time*1.64)*.017) * outside,time,.17);
    this.murmur.filter.frequency.setTargetAtTime(320 + 90*Math.sin(time*2.9) + 45*Math.cos(time*5.3),time,.12);
    this.murmur.pan.setTargetAtTime(pan,time,.15);
    this.griddle.level.setTargetAtTime(sizzle*.125*outside,time,.10);
    this.griddle.pan.setTargetAtTime(pan,time,.10);
    // env-audio: wind and distant horns now come from the ENV ambience (Ambience.update)
    const breeze = this.amb ? 0 : (.018+.006*Math.sin(time*.48)) * (listener.x>14?1.3:.6) + Math.min(.044,(listener.speed||0)*.0013);
    this.breeze.level.setTargetAtTime(breeze,time,.26);
    this.breeze.pan.setTargetAtTime(-Math.cos(yaw)*.48,time,.21);
    let passing = null, passingD = 45, distant = null;
    for (const v of traffic) {
      if (v.speed < 3) continue;
      const d = Math.hypot(v.x-listener.x,v.z-listener.z);
      if (d<passingD) { passing=v; passingD=d; }
      if (d>22 && d<95 && !distant) distant=v;
    }
    this.roadNoise.level.setTargetAtTime(passing ? Math.exp(-passingD/13)*.14*outside : 0,time,.17);
    this.roadNoise.pan.setTargetAtTime(panAt(passing,passingD),time,.15);
    if (!this.amb && time > this.hornAt) {
      this.hornAt = time + 9 + Math.random()*17;
      if (distant) this.horn(panAt(distant,Math.hypot(distant.x-listener.x,distant.z-listener.z)),.05);
    }
  }

  siren(unit, focus, yaw, time) {
    if (!this.ctx || !this.on) return;
    if (!unit && !this.policeTone) return;
    const c=this.ctx;
    if (!this.policeTone) {
      const osc=c.createOscillator(), pan=c.createStereoPanner(), gain=c.createGain();
      osc.type='triangle'; gain.gain.value=0;
      osc.connect(gain).connect(pan).connect(this.master); osc.start();
      this.policeTone={osc,pan,gain};
    }
    const {osc,pan,gain}=this.policeTone;
    const dx=(unit?.x ?? focus.x)-focus.x, dz=(unit?.z ?? focus.z)-focus.z;
    const d=Math.hypot(dx,dz);
    gain.gain.setTargetAtTime(unit ? .17/(1+(d/28)**2) : 0,c.currentTime,.10);
    pan.pan.setTargetAtTime(Math.max(-1,Math.min(1,(dx*Math.cos(yaw)-dz*Math.sin(yaw))/Math.max(1,d))),c.currentTime,.08);
    osc.frequency.setTargetAtTime(705+192*Math.sin(time*9.4),c.currentTime,.034);
  }

  horn(pan = 0, loudness = .16) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx, t = c.currentTime, g = c.createGain(), stereo = c.createStereoPanner();
    stereo.pan.value = pan;
    g.gain.setValueAtTime(0.0, t); g.gain.linearRampToValueAtTime(loudness, t + 0.035);
    g.gain.setValueAtTime(loudness * .84, t + 0.27); g.gain.linearRampToValueAtTime(0, t + 0.37);
    g.connect(stereo).connect(this.master);
    for (const f of [397, 486]) {
      const o = c.createOscillator(), lp = c.createBiquadFilter();
      o.type = 'triangle'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 1450;
      o.connect(lp).connect(g); o.start(t); o.stop(t + 0.39);
    }
  }
  contact(event, point, listener, yaw) {
    if (!this.ctx || !this.on) return;
    const profiles = {
      step:[420,.104,.13], pavers:[690,.092,.12], sand:[900,.145,.09], land:[175,.23,.18],
      handle:[1850,.07,.16], hinge:[1180,.32,.07], close:[245,.21,.24],
      mount:[710,.18,.12], seat:[540,.16,.075], shock:[175,.22,.14], startle:[730,.19,.09],
    };
    const [frequency,duration,volume] = profiles[event] || profiles.step;
    const dx=point.x-listener.x, dz=point.z-listener.z;
    const distance=Math.hypot(dx,dz), attenuation=1/(1+(distance/4)**2);
    if (attenuation < .015) return;
    const c=this.ctx, now=c.currentTime;
    const source=c.createBufferSource(), filter=c.createBiquadFilter(), level=c.createGain(), pan=c.createStereoPanner();
    source.buffer=this.noise.buffer;
    filter.type=event === 'close' || event === 'land' ? 'lowpass' : 'bandpass';
    filter.frequency.value=frequency*(.84+Math.random()*.33); filter.Q.value=event === 'hinge' ? 5.1 : 1.1;
    pan.pan.value=Math.max(-1,Math.min(1,(dx*Math.cos(yaw)-dz*Math.sin(yaw))/Math.max(1,distance)));
    level.gain.setValueAtTime(.0001,now);
    level.gain.exponentialRampToValueAtTime(volume*attenuation,now+.012);
    level.gain.exponentialRampToValueAtTime(.0001,now+duration);
    source.connect(filter).connect(level).connect(pan).connect(this.master);
    source.start(now,Math.random()); source.stop(now+duration+.02);
    source.onended=()=>{ source.disconnect(); filter.disconnect(); level.disconnect(); pan.disconnect(); };
  }
  crash(k) {
    if (!this.ctx || !this.on || k < 2) return;
    const c = this.ctx, t = c.currentTime, g = c.createGain();
    g.gain.setValueAtTime(Math.min(0.5, k * 0.05), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    const s = c.createBufferSource(); s.buffer = this.noise.buffer; const lp = c.createBiquadFilter(); lp.frequency.value = 500;
    s.connect(lp).connect(g).connect(this.master); s.start(t); s.stop(t + 0.4);
  }
}
