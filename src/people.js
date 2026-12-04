import * as THREE from 'three';
import * as SkeletonUtils from '../lib/addons/SkeletonUtils.js';
import { A } from './assets.js';

import { getBones, reach } from './rig.js';

const Y = new THREE.Vector3(0, 1, 0);
const phoneGeo = new THREE.BoxGeometry(.068,.119,.012);
const phoneMat = new THREE.MeshStandardMaterial({ color:0x262936,roughness:.43,metalness:.2 });
const cupGeo = new THREE.CylinderGeometry(.033,.024,.071,12,1,true).translate(0,.027,0);
const cupMat = new THREE.MeshStandardMaterial({ color:0x9f6242, roughness:.9,side:THREE.DoubleSide });
const current = new THREE.Vector3(), target = new THREE.Vector3(), pole = new THREE.Vector3();
const q = new THREE.Quaternion(), pq = new THREE.Quaternion();
const EASE = (v) => THREE.MathUtils.smoothstep(v, 0, 1);
export const PUNCH_CONTACT = 0.195;
export const PUNCH_LENGTH = 0.49;

export function gaitFor(tpl, speed, gait = 'walk') {
  return speed > 2.55 ? 'run' : tpl.gaits[gait] ? gait : 'walk';
}

export function advanceGait(p, tpl, distance, speed, gait, scale = 1) {
  const name = gaitFor(tpl, speed, gait);
  const stride = tpl.gaits[name].stride * scale;
  p.phase = ((p.phase ?? p.ph ?? 0) + distance / stride) % 1;
}

// One animated person (a clone of a template) with idle / walk / run actions.
export class Avatar {
  constructor(tpl) {
    this.tpl = tpl;
    this.root = SkeletonUtils.clone(tpl.root);
    this.meshes = []; this.root.traverse((o) => { if (o.isMesh) this.meshes.push(o); });
    this.mixer = new THREE.AnimationMixer(this.root);
    this.act = {};
    this.act.idle = this.mixer.clipAction(tpl.clips.idle).play();
    this.w = { idle: 1 }; this.cur = 'idle';
    this.act.idle.setEffectiveWeight(1);
    this.bones = getBones(this.root);
    this.feet = ['Left', 'Right'].map((side) => ({
      thigh: this.bones[side + 'UpLeg'], shin: this.bones[side + 'Leg'], ankle: this.bones[side + 'Foot'],
      lock: new THREE.Vector3(), planted: false, weight: 0,
    }));
    this.pt = 0; this.pside = 1; this.phase = 0;
  }
  punch(side = 1) {
    if (this.pt > 0) return false;
    this.pt = 1e-4; this.pside = side;
    // mix the strikes like a real street fight: jabs from the lead hand, crosses and wild hooks from the rear
    const c = this.tpl.combat;
    this.strike = side > 0 ? (c.hook && Math.random() < 0.4 ? c.hook : c.cross) : c.jab;
    return true;
  }

  hand() { return this.bones[this.strike?.hand || 'RightHand']; }

  blendUpper(clip, time, weight, torso = 1) {
    if (!clip || weight <= 0) return;
    for (const [id, sampler] of clip.tracks) {
      const bone = this.bones[id];
      if (bone) bone.quaternion.slerp(q.fromArray(sampler.evaluate(time)), weight * (/^Spine/.test(id) ? torso : 1));
    }
  }

  upperBody(fighting, flinch) {
    const t = this.pt, strike = this.strike;
    if (t > 0 && strike) {
      const time = t <= PUNCH_CONTACT ? strike.contact * t / PUNCH_CONTACT
        : THREE.MathUtils.lerp(strike.contact, strike.duration, (t - PUNCH_CONTACT) / (PUNCH_LENGTH - PUNCH_CONTACT));
      this.blendUpper(strike, time, EASE(t / 0.1) * (1 - EASE((t - 0.34) / (PUNCH_LENGTH - 0.34))));
      // step into the blow: the whole body lunges forward and settles back
      this.shiftRoot(Math.sin(Math.PI * Math.min(1, t / PUNCH_LENGTH)) * 0.13, 0);
    } else if (fighting) {
      // a live guard, not a frozen frame: hands breathe in and out of the jab's chamber,
      // the body bounces on the balls of the feet and weaves side to side
      const g = this.gt, jab = this.tpl.combat.jab;
      // arms come up into the chamber; the torso stays mostly upright (the clip's lean made fighters look hunched)
      this.blendUpper(jab, jab.contact * (0.3 + 0.08 * (0.5 + 0.5 * Math.sin(g * 4.6))), 0.9, 0.3);
      this.shiftRoot(Math.sin(g * 2.3) * 0.03, Math.abs(Math.sin(g * 4.6)) * 0.025, Math.sin(g * 1.7) * 0.06);
    }
    if (flinch > 0.02) {
      const hit = this.flinchClip || this.tpl.combat.recoil;
      this.blendUpper(hit, (1 - flinch) * hit.duration, Math.sin(Math.PI * flinch));
      this.shiftRoot(-Math.sin(Math.PI * flinch) * 0.16, 0);   // knocked back half a step
    } else this.flinchClip = null;
    this.root.updateMatrixWorld(true);
  }

  // Offset the whole body in its own frame (forward, up) and twist it, on top of the position the crowd gave it.
  shiftRoot(fwd, up = 0, twist = 0) {
    const r = this.root, yaw = r.rotation.y;
    r.position.x += Math.sin(yaw) * fwd; r.position.z += Math.cos(yaw) * fwd; r.position.y += up;
    if (twist) r.rotation.y += twist;
  }

  // Knocked down / getting up: full-body mocap (fall, then lay-to-idle) instead of tipping the body over like a plank.
  downPose(clip, t, dt) {
    const c = this.tpl.clips[clip];
    const a = this.act[clip] ||= this.mixer.clipAction(c).setLoop(THREE.LoopOnce, 1);
    if (this.cur !== clip) { a.reset().play(); this.cur = clip; }
    const k = 1 - Math.exp(-dt * 16);
    for (const [name, action] of Object.entries(this.act)) {
      const w = THREE.MathUtils.lerp(this.w[name] || 0, name === clip ? 1 : 0, k);
      this.w[name] = w < 0.003 ? 0 : w;
      action.enabled = this.w[name] > 0; action.setEffectiveWeight(this.w[name]);
      if (action.enabled) action.paused = true;
    }
    a.time = Math.min(t, c.duration - 1e-3);
    this.mixer.update(0);
    this.pt = 0;
    for (const f of this.feet) { f.weight = 0; f.planted = false; }
  }

  streetAction(kind, time) {
    const hand = this.bones.RightHand;
    if (!hand) return;
    const selfie = kind === 'selfie', serving = kind === 'serve';
    if (this.heldProp) this.heldProp.visible = selfie || serving;
    if (!selfie && !serving) return;
    if (!this.heldProp) {
      this.heldProp = new THREE.Mesh(phoneGeo,phoneMat);
      this.heldProp.position.set(.035,.061,.017);
      hand.add(this.heldProp);
    }
    this.heldProp.geometry = selfie ? phoneGeo : cupGeo;
    this.heldProp.material = selfie ? phoneMat : cupMat;
    const arm = this.bones.RightArm, hinge = this.bones.RightForeArm;
    if (!arm || !hinge) return;
    this.root.updateMatrixWorld(true);
    arm.getWorldPosition(current);
    target.set(selfie ? -.21 : -.025,
      selfie ? .23 + .05*Math.sin(time*1.8) : -.29 + .08*Math.sin(time*3.4),
      selfie ? .46 + .04*Math.sin(time*2.3) : .38 + .075*Math.sin(time*2.8));
    target.multiplyScalar(this.root.scale.x).applyAxisAngle(Y,this.root.rotation.y).add(current);
    pole.set(-.42,-.91,-.11).applyAxisAngle(Y,this.root.rotation.y);
    reach(arm,hinge,hand,target,pole);
  }

  plantFeet(name, phase, dt, groundAt) {
    const gait = this.tpl.gaits[name];
    const curvePhase = gait ? (phase + gait.offset) % 1 : 0;
    this.root.updateMatrixWorld(true);
    this.feet.forEach((f, i) => {
      if (!f.ankle || !f.shin || !f.thigh) return;
      const curve = gait?.contacts[i];
      const frame = curvePhase * (curve?.length || 0);
      const ix = Math.floor(frame);
      const contact = groundAt && curve ? THREE.MathUtils.lerp(curve[ix], curve[(ix + 1) % curve.length], frame - ix) : 0;
      f.ankle.getWorldPosition(current);
      if (contact > 0.65 && !f.planted) {
        f.lock.copy(current);
        const ground = groundAt(current.x, current.z, this.root.position.y);
        f.lock.y += THREE.MathUtils.clamp(ground - this.root.position.y, -0.10, 0.10);
        f.planted = true;
      }
      if (contact < 0.24 || f.lock.distanceTo(current) > 0.29) f.planted = false;
      f.weight = THREE.MathUtils.lerp(f.weight, f.planted ? contact : 0, 1 - Math.exp(-dt * 30));
      if (f.weight < 0.03) return;
      target.copy(f.lock).sub(current).clampLength(0, 0.18).multiplyScalar(f.weight).add(current);
      pole.set(0, 0.18, 1).applyAxisAngle(Y, this.root.rotation.y);
      f.ankle.getWorldQuaternion(f.rotation ||= new THREE.Quaternion());
      reach(f.thigh, f.shin, f.ankle, target, pole);
      f.ankle.parent.getWorldQuaternion(pq);
      f.ankle.quaternion.copy(pq.invert().multiply(f.rotation));
      f.ankle.updateMatrixWorld(true);
    });
  }

  shadow(on) {
    if (this._sh === on) return;
    this._sh = on;
    for (const m of this.meshes) m.castShadow = on;
  }

  move(speed, dt, act = 'idle', gait = 'walk', head = 0, motion = {}) {
    const { groundAt, fighting = false, flinch = 0, lockFeet = true } = motion;
    this.gt = (this.gt || 0) + dt;
    if (motion.down && this.tpl.clips[motion.down[0]]) { this.downPose(motion.down[0], motion.down[1], dt); return; }
    if (flinch > 0.9 && !this.flinchClip) this.flinchClip = Math.random() < 0.5 && this.tpl.combat.hitHead || this.tpl.combat.recoil;
    const running = gaitFor(this.tpl, speed, gait);
    const want = speed > 0.095 ? running : this.tpl.clips[act] && !this.tpl.combat[act] ? act : 'idle';
    if (motion.phase === undefined) advanceGait(this, this.tpl, speed * dt, speed, gait, this.root.scale.x);
    const phase = motion.phase ?? this.phase;
    const k = this.cur == null ? 1 : 1 - Math.exp(-dt * (want.startsWith('sit') || this.cur?.startsWith('sit') ? 5 : 13));
    if (want !== this.cur) {
      const a = this.act[want] ||= this.mixer.clipAction(this.tpl.clips[want]).play();
      if ((this.w[want] || 0) < 0.02 && !this.tpl.gaits[want]) a.time = Math.random() * a.getClip().duration;
      this.cur = want;
    }
    for (const [name, action] of Object.entries(this.act)) {
      const w = THREE.MathUtils.lerp(this.w[name] || 0, name === want ? 1 : 0, k);
      this.w[name] = w < 0.003 ? 0 : w;
      action.enabled = this.w[name] > 0;
      action.setEffectiveWeight(this.w[name]);
      const motion = this.tpl.gaits[name];
      if (motion && action.enabled) {
        action.paused = true;
        action.time = ((phase + motion.offset) % 1) * action.getClip().duration;
      }
    }
    this.mixer.update(dt);
    this.streetAction(speed < .25 && !fighting && !this.pt ? act : null, this.mixer.time);
    this.hy = THREE.MathUtils.lerp(this.hy || 0, head, 1 - Math.exp(-dt * 4));
    if ((Math.abs(this.hy) > 0.02 || flinch > 0) && this.bones.Head) {
      this.root.updateMatrixWorld(true);
      for (const [b, w] of [[this.bones.Neck, 0.4], [this.bones.Head, 0.6]]) {
        if (!b) continue;
        q.setFromAxisAngle(Y, this.hy * w - flinch * 0.16 * w);
        b.getWorldQuaternion(pq); q.multiply(pq);
        b.parent.getWorldQuaternion(pq);
        b.quaternion.copy(pq.invert().multiply(q)); b.updateMatrixWorld(true);
      }
    }
    if (lockFeet) this.plantFeet(want, phase, dt, groundAt);
    if (this.pt > 0) {
      this.pt += dt;
      if (this.pt >= PUNCH_LENGTH) this.pt = 0;
    }
    if (this.pt > 0 || fighting || flinch > 0.02) this.upperBody(fighting, flinch);
  }
}

export class AvatarPool {
  constructor(scene, capacity = 90) {
    this.scene = scene;
    this.capacity = capacity;
    this.free = A.people.map(() => []);
    this.active = new Set();
    this.count = 0;
  }

  update(people, fx, fz, dt, rIn, visible, groundAt) {
    const candidates = [];
    for (const p of people) {
      const d = Math.hypot(p.x - fx, p.z - fz);
      if (rIn > 0 && d < rIn + (p.av ? 5 : 0) && visible(p)) candidates.push([d - (p.av ? 4 : 0), p]);
    }
    candidates.sort((a, b) => a[0] - b[0]);
    const selected = new Set(candidates.slice(0, this.limit || this.capacity).map(([, p]) => p));
    for (const p of this.active) {
      if (selected.has(p)) continue;
      p.av.root.visible = false;
      this.free[p.tpl].push(p.av); p.av = null;
      this.active.delete(p);
    }
    for (const p of selected) {
      if (!p.av) {
        let a = this.free[p.tpl].pop();
        if (!a) {
          if (this.count >= this.capacity) {
            const old = this.free.find((list) => list.length)?.pop();
            if (old) {
              old.root.removeFromParent(); old.mixer.stopAllAction(); old.mixer.uncacheRoot(old.root);
              for (const m of old.meshes) m.skeleton?.dispose();
              this.count--;
            }
          }
          a = new Avatar(A.people[p.tpl]); this.scene.add(a.root); this.count++;
        }
        p.av = a; a.root.visible = true; this.active.add(p);
        a.pt = 0; a.strike = null; a.hy = 0; a.cur = null;
        for (const f of a.feet) { f.weight = 0; f.planted = false; }
      }
      const a = p.av, r = a.root, f = p.fall || 0, mocapFall = Boolean(a.tpl.clips.fall);
      const down = !mocapFall || !f ? null : p.mode === 'getup' ? ['getup', p.upT || 0] : ['fall', p.downT || 0];
      r.position.set(p.x, p.y + (mocapFall ? 0 : f * 0.12), p.z);
      r.rotation.set(mocapFall ? 0 : -f * Math.PI / 2 * 0.96, p.yaw, 0, 'YXZ'); r.scale.setScalar(p.s);
      const d2 = (p.x - fx) ** 2 + (p.z - fz) ** 2;
      a.shadow(d2 < 19 ** 2);
      if (p.doPunch) { a.punch(p.doPunch); p.doPunch = 0; }
      p.poseTime = (p.poseTime || 0) + dt;
      if (d2 > 25 ** 2 && p.poseTime < 1/30 && !a.pt && !p.flinch && !f && a.cur) continue;
      const poseTime = p.poseTime; p.poseTime = 0;
      a.move(f > 0 ? 0 : p.animSpeed || 0, poseTime, f > 0 ? 'idle' : p.act || 'idle', p.gait, p.head, {
        phase: p.phase ?? p.ph, groundAt: f === 0 ? groundAt : null,
        lockFeet: d2 < 34 ** 2 && !down, fighting: p.mode === 'fight', flinch: p.flinch, down,
      });
    }
  }
}

const base = (n) => n.replace(/^mixamorig:?/, '').replace(/_\d+$/, '');
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);

// ---------- static posed people (bike riders, sitting) ----------
// Rotate a bone in WORLD space about its own pivot (children follow).
function rotWorld(bone, axis, ang) {
  bone.parent.getWorldQuaternion(_q2);
  bone.getWorldQuaternion(_q);
  const d = new THREE.Quaternion().setFromAxisAngle(axis, ang);
  bone.quaternion.copy(_q2.invert().multiply(d.multiply(_q)));
  bone.updateMatrixWorld(true);
}

// Pose a clone of a template as a motorbike rider and bake it to static geometry (per material).
// Returns [{geo, mat}] in rider space: hips at (0, hipY, 0), facing +Z.
export function bakePose(tpl, pose = 'ride') {
  const root = SkeletonUtils.clone(tpl.root);
  root.updateMatrixWorld(true);
  const bones = {}; root.traverse((o) => { if (o.isBone) bones[base(o.name)] = o; });
  const B = (n) => bones[n] || bones['mixamorig' + n];
  if (pose === 'ride' || pose === 'sit') {
    for (const s of ['Left', 'Right']) {
      rotWorld(B(s + 'UpLeg'), X, -1.45);
      rotWorld(B(s + 'UpLeg'), Y, (s === 'Left' ? 1 : -1) * 0.12);
      rotWorld(B(s + 'Leg'), X, pose === 'ride' ? 1.25 : 1.5);
    }
  }
  if (pose === 'ride') {
    rotWorld(B('Spine'), X, 0.18);
    for (const s of ['Left', 'Right']) {
      const sg = s === 'Left' ? 1 : -1;
      const arm = B(s + 'Arm');
      // aim the upper arm forward-down toward the handlebar
      arm.getWorldPosition(_v); const fa = B(s + 'ForeArm').getWorldPosition(new THREE.Vector3());
      const cur = fa.sub(_v).normalize(), want = new THREE.Vector3(sg * 0.25, -0.55, 0.8).normalize();
      const d = new THREE.Quaternion().setFromUnitVectors(cur, want);
      arm.parent.getWorldQuaternion(_q2); arm.getWorldQuaternion(_q);
      arm.quaternion.copy(_q2.invert().multiply(d.multiply(_q))); arm.updateMatrixWorld(true);
      const fore = B(s + 'ForeArm'), hand = B(s + 'Hand');
      fore.getWorldPosition(_v); const hp = hand.getWorldPosition(new THREE.Vector3());
      const cur2 = hp.sub(_v).normalize(), want2 = new THREE.Vector3(sg * 0.05, -0.2, 1).normalize();
      fore.parent.getWorldQuaternion(_q2); fore.getWorldQuaternion(_q);
      fore.quaternion.copy(_q2.invert().multiply(new THREE.Quaternion().setFromUnitVectors(cur2, want2).multiply(_q))); fore.updateMatrixWorld(true);
    }
  }
  root.updateMatrixWorld(true);
  const hips = B('Hips').getWorldPosition(new THREE.Vector3());
  const out = [];
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    const src = o.geometry, n = src.attributes.position.count;
    const pos = new Float32Array(n * 3), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); v.sub(hips);
      pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (src.attributes.uv) g.setAttribute('uv', src.attributes.uv);
    if (src.index) g.setIndex(src.index);
    g.computeVertexNormals();
    out.push({ geo: g, mat: o.material });
  });
  return out;
}
