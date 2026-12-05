import * as THREE from 'three';
import * as SkeletonUtils from '../lib/addons/SkeletonUtils.js';
import { A } from './assets.js';

import { getBones, reach } from './rig.js';
import { GroundReaction } from './reaction.js';

const Y = new THREE.Vector3(0, 1, 0);
const phoneGeo = new THREE.BoxGeometry(.068,.119,.012);
const phoneMat = new THREE.MeshStandardMaterial({ color:0x262936,roughness:.43,metalness:.2 });
const cupGeo = new THREE.CylinderGeometry(.033,.024,.071,12,1,true).translate(0,.027,0);
const cupMat = new THREE.MeshStandardMaterial({ color:0x9f6242, roughness:.9,side:THREE.DoubleSide });
const current = new THREE.Vector3(), target = new THREE.Vector3(), pole = new THREE.Vector3();
const q = new THREE.Quaternion(), pq = new THREE.Quaternion();
const wristGoal = new THREE.Vector3(), fingers = new THREE.Vector3(), palm = new THREE.Vector3();
const upper = new THREE.Vector3(), lower = new THREE.Vector3();
const want = new THREE.Vector3(), fwdV = new THREE.Vector3(), leftV = new THREE.Vector3();
const EASE = (v) => THREE.MathUtils.smoothstep(v, 0, 1);
export const PUNCH_CONTACT = 0.195;
export const PUNCH_LENGTH = 0.49;

export function gaitFor(tpl, speed, gait = 'walk') {
  return speed > 2.55 && tpl.clips.run ? 'run' : tpl.gaits[gait] ? gait : 'walk';
}

export function advanceGait(p, tpl, distance, speed, gait, scale = 1) {
  const name = gaitFor(tpl, speed, gait);
  const stride = (tpl.gaits[name]?.stride || 1.25) * scale;
  p.phase = ((p.phase ?? p.ph ?? 0) + distance / stride + 1) % 1;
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
      toe: this.bones[side + 'ToeBase'],
      lock: new THREE.Vector3(), planted: false, weight: 0,
    }));
    this.pt = 0; this.pside = 1; this.phase = 0; this.fw = 0; this.lunge = 0; this.tempo = 1; this.seed = Math.random() * 6.28;
  }
  dispose() {
    this.root.removeFromParent();
    this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.root);
    for (const skeleton of new Set(this.meshes.map(m => m.skeleton).filter(Boolean))) skeleton.dispose();
  }

  handTo(side, point, influence = 1) {
    pole.set(side === 'Left' ? .45 : -.45, -.92, -.18).applyAxisAngle(Y, this.root.rotation.y);
    reach(this.bones[`${side}Arm`], this.bones[`${side}ForeArm`], this.bones[`${side}Hand`], point, pole, influence);
  }

  contactHand(side, handle, outside, influence = 1) {
    const arm=this.bones[side+'Arm'], fore=this.bones[side+'ForeArm'], hand=this.bones[side+'Hand'];
    if (!arm || !fore || !hand || influence<=0) return Infinity;
    const digit=this.bones[side+'HandMiddle1'] || this.bones[side+'HandIndex1'];
    hand.getWorldPosition(current);
    const palmLength=digit ? THREE.MathUtils.clamp(digit.getWorldPosition(palm).distanceTo(current)*.68,.035,.075) : .056;
    fingers.set(0,-1,0).addScaledVector(outside,-.14).normalize();
    wristGoal.copy(handle).addScaledVector(outside,.032).addScaledVector(fingers,-palmLength);
    pole.copy(outside).multiplyScalar(.38).addScaledVector(Y,-.91);
    reach(arm,fore,hand,wristGoal,pole,influence);
    hand.getWorldPosition(current);
    if (digit) {
      digit.getWorldPosition(palm).sub(current).normalize();
      hand.getWorldQuaternion(pq);
      q.setFromUnitVectors(palm,fingers).multiply(pq);
      hand.parent.getWorldQuaternion(pq);
      hand.quaternion.slerp(pq.invert().multiply(q),influence);
      hand.updateMatrixWorld(true);
      digit.getWorldPosition(palm).sub(current).normalize().multiplyScalar(palmLength).add(current);
    } else palm.copy(current).addScaledVector(fingers,palmLength);
    this.doorContact = { side, target:(this.doorContact?.target || new THREE.Vector3()).copy(wristGoal),
      actual:(this.doorContact?.actual || new THREE.Vector3()).copy(current),
      palm:(this.doorContact?.palm || new THREE.Vector3()).copy(palm), error:current.distanceTo(wristGoal), weight:influence };
    arm.getWorldPosition(upper); fore.getWorldPosition(lower);
    this.doorContact.reach = upper.distanceTo(lower)+lower.distanceTo(current);
    return this.doorContact.error;
  }

  footTo(index, point, influence = 1) {
    const f = this.feet[index];
    pole.set(0, .18, 1).applyAxisAngle(Y, this.root.rotation.y);
    reach(f.thigh, f.shin, f.ankle, point, pole, influence);
  }

  seatPose(style, weight, hip, pitch = 0, roll = 0, look = 0, placement = weight) {
    const pose = seatedRig(this.tpl, style);
    for (const [key, rotation] of pose) this.bones[key]?.quaternion.slerp(rotation, weight);
    this.bones.Spine?.rotateX(pitch);
    this.bones.Spine1?.rotateZ(roll);
    this.bones.Head?.rotateY(look);
    if (hip && this.bones.Hips) {
      this.bones.Hips.getWorldPosition(current);
      this.root.position.addScaledVector(target.subVectors(hip, current), placement);
    }
    this.root.updateMatrixWorld(true);
  }
  punch(side = 1) {
    if (this.pt > 0 || !this.tpl.combat.jab || !this.tpl.combat.cross) return false;
    this.pt = 1e-4; this.pside = side;
    // mix the strikes like a real street fight: jabs from the lead hand, crosses and wild hooks from the rear
    const c = this.tpl.combat;
    this.strike = side > 0 ? (c.hook && Math.random() < 0.4 ? c.hook : c.cross) : c.jab;
    // power shots carry the body (and the lead foot) further in than a jab
    this.reachFwd = this.strike === c.jab ? 0.09 : this.strike === c.hook ? 0.14 : 0.18;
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

  // Whole-body offsets in the avatar's own frame, applied before the legs are solved so the feet stay put:
  // the lunge into a strike, the guard's bounce and weave, the knock-back of a hit.
  bodyMotion(stance, flinch) {
    const s = this.root.scale.x, t = this.pt, fw = this.fw;
    let fwd = 0, up = 0, twist = 0;
    this.lunge = t > 0 && this.strike ? Math.sin(Math.PI * Math.min(1, t / PUNCH_LENGTH)) * this.reachFwd : 0;
    fwd += this.lunge;
    if (fw > 0.01) {
      const g = this.gt * this.tempo;
      // weight rocks between the feet, shoulders weave; knees sink into the stance
      fwd += (Math.sin(g * 2.3) * 0.022 + Math.sin(g * 0.9 + this.seed) * 0.018) * fw;
      up += (-0.05 + Math.abs(Math.sin(g * 4.4)) * 0.018) * stance;
      twist += (Math.sin(g * 1.7 + this.seed) * 0.05 - 0.12) * fw;   // bladed: lead shoulder toward the opponent
    }
    if (flinch > 0.02) {
      const k = Math.sin(Math.PI * flinch);
      fwd -= k * (this.heavy ? 0.24 : 0.13);
      twist += k * (this.flinchTwist || 0);
    }
    if (fwd || up || twist) this.shiftRoot(fwd * s, up * s, twist);
  }

  upperBody(flinch) {
    const t = this.pt, strike = this.strike, fw = this.fw;
    if (fw > 0.01 && this.tpl.combat.jab) {
      // a live guard: hands breathe in and out of the jab's chamber; the torso stays mostly upright
      const g = this.gt * this.tempo, jab = this.tpl.combat.jab;
      this.blendUpper(jab, jab.contact * (0.3 + 0.08 * (0.5 + 0.5 * Math.sin(g * 4.6))), 0.9 * fw, 0.3);
    }
    if (t > 0 && strike) {
      const time = t <= PUNCH_CONTACT ? strike.contact * t / PUNCH_CONTACT
        : THREE.MathUtils.lerp(strike.contact, strike.duration, (t - PUNCH_CONTACT) / (PUNCH_LENGTH - PUNCH_CONTACT));
      // laid over the guard, so the hand leaves from and returns to the chamber instead of popping
      this.blendUpper(strike, time, EASE(t / 0.09) * (1 - EASE((t - 0.3) / (PUNCH_LENGTH - 0.3))), 0.55);
    }
    if (flinch > 0.02) {
      const hit = this.flinchClip || this.tpl.combat.recoil;
      if (hit) this.blendUpper(hit, (1 - flinch) * hit.duration, Math.sin(Math.PI * Math.min(1, flinch * 1.15)), this.heavy ? 1 : 0.7);
    } else { this.flinchClip = null; this.heavy = false; }
    this.root.updateMatrixWorld(true);
  }

  // Offset the whole body in its own frame (forward, up) and twist it, on top of the position the crowd gave it.
  shiftRoot(fwd, up = 0, twist = 0) {
    const r = this.root, yaw = r.rotation.y;
    r.position.x += Math.sin(yaw) * fwd; r.position.z += Math.cos(yaw) * fwd; r.position.y += up;
    if (twist) r.rotation.y += twist;
  }

  // Full-body one-shot mocap (knock-back, fall, get-up, dive): the crowd owns the clock.
  downPose(clip, t, dt) {
    const c = this.tpl.clips[clip];
    const a = this.act[clip] ||= this.mixer.clipAction(c).setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    if (this.cur !== clip) { a.reset().play(); this.cur = clip; }
    const k = 1 - Math.exp(-dt * 14);
    for (const [name, action] of Object.entries(this.act)) {
      const w = THREE.MathUtils.lerp(this.w[name] || 0, name === clip ? 1 : 0, k);
      this.w[name] = w < 0.003 ? 0 : w;
      action.enabled = this.w[name] > 0; action.setEffectiveWeight(this.w[name]);
      if (action.enabled) action.paused = true;
    }
    // the UAL one-shots snap back to their first pose on the very last key
    a.time = Math.min(t, c.duration * 0.97);
    this.mixer.update(0);
    this.pt = 0; this.fw = 0;
    for (const f of this.feet) { f.weight = 0; f.planted = false; f.ok = false; }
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
    arm.getWorldPosition(current);
    target.set(selfie ? -.21 : -.025,
      selfie ? .23 + .05*Math.sin(time*1.8) : -.29 + .08*Math.sin(time*3.4),
      selfie ? .46 + .04*Math.sin(time*2.3) : .38 + .075*Math.sin(time*2.8));
    target.multiplyScalar(this.root.scale.x).applyAxisAngle(Y,this.root.rotation.y).add(current);
    pole.set(-.42,-.91,-.11).applyAxisAngle(Y,this.root.rotation.y);
    reach(arm,hinge,hand,target,pole);
  }

  plantFeet(name, phase, dt, groundAt, motion) {
    const gait = this.tpl.gaits[name];
    if (!gait && !motion.standing && !this.feet.some(f => f.planted || f.weight >= 0.03)) return;
    const curvePhase = gait ? (phase + gait.offset) % 1 : 0;
    this.feet.forEach((f, i) => {
      if (!f.ankle || !f.shin || !f.thigh) return;
      const curve = gait?.contacts[i];
      const frame = curvePhase * (curve?.length || 0);
      const ix = Math.floor(frame);
      const contact = !groundAt ? 0 : curve ? THREE.MathUtils.lerp(curve[ix], curve[(ix + 1) % curve.length], frame - ix)
        : motion.standing && (!f.planted || f.weight > .15) ? 1 : 0;
      f.ankle.getWorldPosition(current);
      if (contact > 0.60 && !f.planted) {
        f.lock.copy(current);
        const ground = groundAt(current.x, current.z, this.root.position.y);
        f.lock.y += THREE.MathUtils.clamp(ground - this.root.position.y, -0.25, 0.24);
        f.planted = true;
        if (curve) motion.onStep?.(f.lock, i);
      }
      if (contact < 0.28 || f.lock.distanceTo(current) > 0.32) f.planted = false;
      f.weight = THREE.MathUtils.lerp(f.weight, f.planted ? contact : 0, 1 - Math.exp(-dt * 30));
      if (f.weight < 0.03) return;
      target.copy(f.lock).sub(current).clampLength(0, 0.30).multiplyScalar(f.weight).add(current);
      pole.set(0, 0.18, 1).applyAxisAngle(Y, this.root.rotation.y);
      f.ankle.getWorldQuaternion(f.rotation ||= new THREE.Quaternion());
      reach(f.thigh, f.shin, f.ankle, target, pole);
      if (groundAt && motion.alignFeet && f.planted) {
        const yaw=this.root.rotation.y, sx=Math.sin(yaw)*.16, sz=Math.cos(yaw)*.16;
        const forward=groundAt(f.lock.x+sx,f.lock.z+sz,this.root.position.y);
        const rear=groundAt(f.lock.x-sx,f.lock.z-sz,this.root.position.y);
        pole.set(Math.cos(yaw),0,-Math.sin(yaw));
        q.setFromAxisAngle(pole,THREE.MathUtils.clamp(-Math.atan2(forward-rear,.32),-.28,.28)*f.weight);
        f.rotation.premultiply(q);
      }
      f.ankle.parent.getWorldQuaternion(pq);
      f.ankle.quaternion.copy(pq.invert().multiply(f.rotation));
      f.ankle.updateMatrixWorld(true);
    });
  }

  // Boxer's footwork: each foot stays nailed to the ground until the body has drifted too far from it, then
  // takes a quick lifted step to where the stance wants it. Circling, stepping in and backing off all come out
  // of this, with no foot sliding. The lead (left) foot is ahead, the rear foot back and out.
  fightFeet(dt, w) {
    // a saree or kurta hem would tear between wide-set feet: those wearers keep a narrower stance
    const s = this.root.scale.x * (/saree|kurta/.test(this.tpl.name) ? 0.55 : 1), yaw = this.yaw0;
    fwdV.set(Math.sin(yaw), 0, Math.cos(yaw)); leftV.set(Math.cos(yaw), 0, -Math.sin(yaw));
    this.feet.forEach((f, i) => {
      if (!f.ankle || !f.shin || !f.thigh) return;
      const lead = i === 0;
      want.copy(f.anim)
        .addScaledVector(fwdV, (lead ? 0.15 + this.lunge * 0.9 : -0.15) * s)
        .addScaledVector(leftV, (lead ? 0.03 : -0.06) * s);
      if (!f.ok) { (f.fp ||= new THREE.Vector3()).copy(want); f.from ||= new THREE.Vector3(); f.st = -1; f.ok = true; }
      const other = this.feet[1 - i];
      if (f.st < 0 && !(other.st >= 0)) {
        const dx = want.x - f.fp.x, dz = want.z - f.fp.z;
        if (dx * dx + dz * dz > (0.1 * s) ** 2) { f.st = 0; f.from.copy(f.fp); }
      }
      let lift = 0;
      if (f.st >= 0) {
        f.st = Math.min(1, f.st + dt / 0.16);
        f.fp.lerpVectors(f.from, want, EASE(f.st));
        lift = Math.sin(Math.PI * f.st) * 0.055 * s;
        if (f.st >= 1) f.st = -1;
      } else f.fp.y = want.y;
      f.ankle.getWorldPosition(current);
      target.set(f.fp.x, f.fp.y + lift, f.fp.z).sub(current).multiplyScalar(w).add(current);
      pole.set(0, 0.25, 1).applyAxisAngle(Y, this.root.rotation.y + (lead ? 0.15 : -0.5));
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
    const { groundAt, fighting = false, flinch = 0, lockFeet = true, idle = 'idle', tempo = 1 } = motion;
    this.gt = (this.gt || 0) + dt; this.tempo = tempo;
    if (motion.down && this.tpl.clips[motion.down[0]]) {
      this.downPose(motion.down[0], motion.down[1], dt);
      if (motion.reaction) (this.reaction ||= new GroundReaction()).apply(this,dt,motion.groundAt,motion.reaction);
      return;
    }
    this.reaction?.reset();
    this.fw = THREE.MathUtils.lerp(this.fw || 0, fighting ? 1 : 0, 1 - Math.exp(-dt * 6));
    if (this.fw < 0.004) this.fw = 0;
    if (flinch > 0.9 && !this.flinchClip) {
      this.flinchClip = Math.random() < 0.5 && this.tpl.combat.hitHead || this.tpl.combat.recoil;
      this.heavy = !!motion.heavy; this.flinchTwist = (Math.random() - 0.5) * (this.heavy ? 0.7 : 0.35);
    }
    const running = gaitFor(this.tpl, speed, gait);
    const still = act === 'idle' && this.tpl.clips[idle] ? idle : act;
    const want = speed > 0.095 ? running : this.tpl.clips[still] && !this.tpl.combat[still] ? still : 'idle';
    if (motion.phase === undefined) advanceGait(this, this.tpl, speed * dt, speed, gait, this.root.scale.x);
    const phase = motion.phase ?? this.phase;
    const k = this.cur == null ? 1 : 1 - Math.exp(-dt * (want.startsWith('sit') || this.cur?.startsWith('sit') ? 5 : 9));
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
      } else if (action.enabled) {
        // one-shots (falls, get-ups) stay frozen on their last pose while they fade out; loops run at this person's tempo
        action.paused = action.loop === THREE.LoopOnce;
        action.timeScale = tempo;
      }
    }
    this.mixer.update(dt);
    if (motion.balance) {
      const { lean = 0, turn = 0 } = motion.balance;
      this.bones.Hips?.rotateY(turn * .14);
      this.bones.Spine?.rotateX(lean * .6);
      this.bones.Spine1?.rotateZ(-turn * .24);
      this.bones.Spine2?.rotateY(-turn * .20);
      this.bones.Head?.rotateX(-lean * .28);
      this.bones.Head?.rotateZ(turn * .12);
    }
    this.streetAction(speed < .25 && !fighting && !this.pt ? act : null, this.mixer.time);
    this.hy = THREE.MathUtils.lerp(this.hy || 0, head, 1 - Math.exp(-dt * 4));
    if ((Math.abs(this.hy) > 0.02 || flinch > 0) && this.bones.Head) {
      for (const [b, w] of [[this.bones.Neck, 0.4], [this.bones.Head, 0.6]]) {
        if (!b) continue;
        q.setFromAxisAngle(Y, this.hy * w - flinch * 0.16 * w);
        b.getWorldQuaternion(pq); q.multiply(pq);
        b.parent.getWorldQuaternion(pq);
        b.quaternion.copy(pq.invert().multiply(q));
      }
    }
    // stance legs only while (nearly) standing: an approaching fighter runs normally
    const stance = this.fw * (1 - THREE.MathUtils.smoothstep(speed, 0.45, 1.3));
    if (stance > 0.01) {
      for (const f of this.feet) f.ankle?.getWorldPosition(f.anim ||= new THREE.Vector3());
    }
    this.yaw0 = this.root.rotation.y;
    this.bodyMotion(stance, flinch);
    // World-space limb queries update their own branches. The renderer updates the full rig.
    if (stance > 0.01) this.fightFeet(dt, stance);
    else {
      for (const f of this.feet) f.ok = false;
      if (lockFeet) this.plantFeet(want, phase, dt, groundAt, motion);
    }
    if (this.pt > 0) {
      this.pt += dt;
      if (this.pt >= PUNCH_LENGTH) this.pt = 0;
    }
    if (this.pt > 0 || this.fw > 0.01 || flinch > 0.02) this.upperBody(flinch);
  }
}

// env-life: an umbrella held up in the right hand, or both hands over the head in the rain
const wpA = new THREE.Vector3(), wpB = new THREE.Vector3();
function weatherArms(a, p) {
  const r = a.root, s = r.scale.x, yaw = r.rotation.y, c = Math.cos(yaw), sn = Math.sin(yaw);
  const cover = p.coverO || 0, umb = p.umbO || 0;
  if (cover > 0.02 && a.bones.Head) {
    a.bones.Head.getWorldPosition(wpA);
    for (const [side, x] of [['Left', 0.09], ['Right', -0.09]]) {
      wpB.set(x * c + 0.06 * sn, 0.14, -x * sn + 0.06 * c).multiplyScalar(s).add(wpA);
      a.handTo(side, wpB, Math.min(1, cover));
    }
  } else if (umb > 0.02) {
    // local: right of the body (-x), in front (+z), a little above the shoulder
    wpB.set(-0.14 * c + 0.27 * sn, 1.22, 0.14 * sn + 0.27 * c).multiplyScalar(s).add(r.position);
    a.handTo('Right', wpB, Math.min(1, umb * 1.5));
    (p.uh ||= new THREE.Vector3());
    a.bones.RightHand ? a.bones.RightHand.getWorldPosition(p.uh) : p.uh.copy(wpB);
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

  adopt(person, avatar) {
    this.scene.attach(avatar.root);
    person.av = avatar; this.active.add(person); this.count++;
  }

  update(people, fx, fz, dt, rIn, visible, groundAt, levelAware = false) {
    const candidates = [];
    if (rIn > 0) for (const p of people) {
      const d2 = (p.x - fx) ** 2 + (p.z - fz) ** 2;
      if (d2 < (rIn + (p.av ? 5 : 0)) ** 2 && visible(p)) candidates.push([Math.sqrt(d2) - (p.av ? 4 : 0), p]);
    }
    candidates.sort((a, b) => a[0] - b[0]);
    const selected = new Set(candidates.slice(0, this.limit || this.capacity).map(([, p]) => p));
    for (const p of this.active) {
      if (selected.has(p)) continue;
      p.av.root.visible = false;
      p.av.root.removeFromParent();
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
              old.dispose();
              this.count--;
            }
          }
          a = new Avatar(A.people[p.tpl]); this.count++;
        }
        this.scene.add(a.root);
        p.av = a; a.root.visible = true; this.active.add(p);
        a.pt = 0; a.strike = null; a.hy = 0; a.cur = null; a.fw = 0;
        for (const f of a.feet) { f.weight = 0; f.planted = false; }
      }
      const a = p.av, r = a.root, f = p.fall || 0, mocapFall = Boolean(a.tpl.clips.fall);
      // full-body one-shots: a dive out of a car's way, or knocked down (punch / car) and getting back up
      const down = p.body && a.tpl.clips[p.body[0]] ? p.body : !mocapFall || !f ? null : p.mode === 'getup' ? ['getup', p.upT || 0] : [p.fallClip || 'fall', p.downT || 0];
      r.position.set(p.x, p.y + (mocapFall ? 0 : f * 0.12), p.z);
      r.rotation.set(mocapFall ? 0 : -f * Math.PI / 2 * 0.96, p.yaw, 0, 'YXZ'); r.scale.setScalar(p.s);
      const d2 = (p.x - fx) ** 2 + (p.z - fz) ** 2;
      a.shadow(d2 < 19 ** 2);
      if (p.doPunch) { a.punch(p.doPunch); p.doPunch = 0; }
      p.poseTime = (p.poseTime || 0) + dt;
      if (d2 > 25 ** 2 && p.poseTime < 1/30 && !a.pt && !p.flinch && !f && !p.body && a.cur) continue;
      const poseTime = p.poseTime; p.poseTime = 0;
      a.move(f > 0 ? 0 : p.animSpeed || 0, poseTime, f > 0 ? 'idle' : p.act || 'idle', p.gait, p.head, {
        phase: p.phase ?? p.ph, groundAt: levelAware ? (x, z) => groundAt(x, z, p.y) : groundAt,
        lockFeet: d2 < 34 ** 2 && !down, fighting: p.mode === 'fight', flinch: p.flinch, down,
        idle: p.idle, tempo: p.tempo, heavy: p.heavy,
        reaction: f > 0 && d2 < 22 ** 2 ? {time:p.mode === 'getup' ? p.upT : p.downT, recovering:p.mode === 'getup',vx:p.kx,vz:p.kz} : null,
      });
      if (!down && !f && (p.umbO > 0.02 || p.coverO > 0.02)) weatherArms(a, p);
    }
  }
}

const base = (n) => n.replace(/^mixamorig:?/, '').replace(/_\d+$/, '');
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);

// ---------- static posed people (bike riders, sitting) ----------
// Rotate a bone in WORLD space about its own pivot (children follow).
function rotWorld(bone, axis, ang) {
  if (!bone?.parent) return;
  bone.parent.getWorldQuaternion(_q2);
  bone.getWorldQuaternion(_q);
  const d = new THREE.Quaternion().setFromAxisAngle(axis, ang);
  bone.quaternion.copy(_q2.invert().multiply(d.multiply(_q)));
  bone.updateMatrixWorld(true);
}

function poseRider(root, pose) {
  root.updateMatrixWorld(true);
  const bones = {}; root.traverse((o) => { if (o.isBone) bones[base(o.name)] = o; });
  const B = (n) => bones[n] || bones['mixamorig' + n];
  if (pose === 'ride' || pose === 'sit') {
    for (const s of ['Left', 'Right']) {
      rotWorld(B(s + 'UpLeg'), X, -1.45);
      rotWorld(B(s + 'UpLeg'), Y, (s === 'Left' ? 1 : -1) * (pose === 'ride' ? .22 : .10));
      rotWorld(B(s + 'Leg'), X, pose === 'ride' ? 1.25 : 1.5);
    }
  }
  if (pose === 'ride') {
    rotWorld(B('Spine'), X, 0.18);
    for (const s of ['Left', 'Right']) {
      const sg = s === 'Left' ? 1 : -1;
      const arm = B(s + 'Arm');
      const fore = B(s + 'ForeArm'), hand = B(s + 'Hand');
      if (!arm || !fore || !hand) continue;
      // aim the upper arm forward-down toward the handlebar
      arm.getWorldPosition(_v); const fa = B(s + 'ForeArm').getWorldPosition(new THREE.Vector3());
      const cur = fa.sub(_v).normalize(), want = new THREE.Vector3(sg * 0.25, -0.55, 0.8).normalize();
      const d = new THREE.Quaternion().setFromUnitVectors(cur, want);
      arm.parent.getWorldQuaternion(_q2); arm.getWorldQuaternion(_q);
      arm.quaternion.copy(_q2.invert().multiply(d.multiply(_q))); arm.updateMatrixWorld(true);
      fore.getWorldPosition(_v); const hp = hand.getWorldPosition(new THREE.Vector3());
      const cur2 = hp.sub(_v).normalize(), want2 = new THREE.Vector3(sg * 0.05, -0.2, 1).normalize();
      fore.parent.getWorldQuaternion(_q2); fore.getWorldQuaternion(_q);
      fore.quaternion.copy(_q2.invert().multiply(new THREE.Quaternion().setFromUnitVectors(cur2, want2).multiply(_q))); fore.updateMatrixWorld(true);
    }
  }
  root.updateMatrixWorld(true);
  return B;
}

const seatRigCache = new WeakMap();
function seatedRig(template, style) {
  if (!seatRigCache.has(template)) seatRigCache.set(template, new Map());
  const cache = seatRigCache.get(template);
  if (!cache.has(style)) {
    const root = SkeletonUtils.clone(template.root);
    if (style === 'bike') poseRider(root, 'ride');
    else if (template.clips.sitC) {
      const mixer = new THREE.AnimationMixer(root);
      mixer.clipAction(template.clips.sitC).play(); mixer.setTime(.68);
    } else poseRider(root, 'sit');
    const pose = Object.entries(getBones(root)).map(([name, bone]) => [name, bone.quaternion.clone()]);
    cache.set(style, pose);
  }
  return cache.get(style);
}

// Bake a low-cost distant rider, expressed relative to the hips and facing +Z.
export function bakePose(tpl, pose = 'ride') {
  const root = SkeletonUtils.clone(tpl.root);
  const B = poseRider(root, pose);
  const hips = (B('Hips') || root).getWorldPosition(new THREE.Vector3());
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
