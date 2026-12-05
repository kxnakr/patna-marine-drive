import * as THREE from 'three';
import { bounds } from './player.js';
import { circleOBB, sameLevel, vehicleBox } from './collision.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const ease = (p) => smoothstep(p, 0, 1);
const profiles = {
  car: { transfer: 1.08, pause: .29 },
  auto: { transfer: .88, pause: .24 },
  tall: { transfer: 1.31, pause: .33 },
  bike: { transfer: 1.03, pause: .26 },
  scooter: { transfer: .88, pause: .24 },
};
const riggedCabins = new Set(['ScorpioS11','Fortuner']);
export const supportsInteraction = (vehicle) => vehicle.type === 'bike' || vehicle.type === 'auto' || riggedCabins.has(vehicle.variant);
const profileFor = (v) => v.type === 'bike' ? (v.variant.includes('03') || /Activa/i.test(v.variant) ? profiles.scooter : profiles.bike)
  : v.type === 'auto' ? profiles.auto : /^(bus|truck)$/.test(v.type) ? profiles.tall : profiles.car;

const toLocal = (v, x, z) => {
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
  return { x: (x - v.x) * c - (z - v.z) * s, z: (x - v.x) * s + (z - v.z) * c };
};
const toWorld = (v, x, z) => {
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
  return { x: v.x + x * c + z * s, z: v.z - x * s + z * c };
};
const grip = new THREE.Vector3(), hip = new THREE.Vector3(), foot = new THREE.Vector3();
const localSeat = new THREE.Vector3(), target = new THREE.Vector3();
const normal = new THREE.Vector3(), doorPoint = new THREE.Vector3(), shoulder = new THREE.Vector3();
const elbow = new THREE.Vector3(), wrist = new THREE.Vector3();
const standingFeet = [new THREE.Vector3(),new THREE.Vector3()];

export class VehicleInteractions {
  constructor(services) {
    Object.assign(this, services);
    this.active = null;
    this.seatLook = 0;
    this.driverClock = 0;
    this.last = 'idle';
  }

  pointClear(vehicle, x, z, radius, height, crowds = false) {
    const ground = this.world.heightAt(x, z, vehicle.y);
    if (Math.abs(ground - vehicle.y) > .56 || bounds(x, z, radius, this.world, true, vehicle.x, ground)) return false;
    if (this.world.near(z).some(wall => circleOBB(x, z, radius, wall, undefined, vehicle.y + height))) return false;
    if (this.obstacles(vehicle, x, z).some(v => circleOBB(x, z, radius, vehicleBox(v)))) return false;
    return !crowds || !this.crowd.nearby(x, z, ground, radius + .29).some(p => p.mode !== 'flee');
  }

  route(v, end) {
    const w = this.walker, start = toLocal(v, w.x, w.z), half = v.dims.L / 2;
    const edge = v.dims.W / 2 + w.r + .11;
    const clearSegment = (a, b) => {
      const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / .22);
      const box = vehicleBox(v);
      for (let i = 1; i <= n; i++) {
        const p = toWorld(v, lerp(a.x, b.x, i / n), lerp(a.z, b.z, i / n));
        if (circleOBB(p.x, p.z, w.r + .035, box) || !this.pointClear(v, p.x, p.z, w.r, .25)) return false;
      }
      return true;
    };
    if (clearSegment(start, end)) return [end];
    const side = Math.sign(start.x) || -end.side;
    const around = [-1, 1].map(sign => {
      const z = sign * (half + w.r + .24);
      return [{ x: side * edge, z }, { x: end.side * edge, z }, end];
    }).filter(path => path.every((p, i) => clearSegment(i ? path[i - 1] : start, p)));
    return around.sort((a, b) => Math.abs(a[0].z - start.z) - Math.abs(b[0].z - start.z))[0];
  }

  access(v, side, exiting, pv = null) {
    const profile = profileFor(v);
    const door = pv?.getDoor(side);
    if (pv?.hasCabinDoors && !door) return null;
    const seat = pv?.driver.position || v.seats?.[0];
    const baseZ = seat?.z ?? (v.type === 'bike' ? -.20 : v.type === 'auto' ? .37 : -.12);
    if (side > 0 && pv?.passengers?.some(p => p.position.x > 0 && Math.abs(p.position.z-baseZ) < .56)) return null;
    const swingZ = door?.pivot.position.z ?? baseZ + .60;
    const length = door?.length ?? Math.min(1.25, v.dims.L * .25);
    const z = door ? clamp(baseZ, swingZ-length+.14, swingZ-.27) : baseZ;
    const clearSide = side * (v.dims.W / 2 + this.walker.r + .07);
    const stand = { x: clearSide, z: z - .11, side };
    const at = toWorld(v, stand.x, stand.z);
    if (!this.pointClear(v, at.x, at.z, this.walker.r, .25, true)) return null;
    if (door) {
      for (const opening of [.15,.36,.58,.80,1.01]) {
        if (!this.sweepClear(v,door,opening)) return null;
      }
    }
    const route = exiting ? [stand] : this.route(v, stand);
    return route && { stand, side, route, profile, door, z };
  }

  sweepClear(v, door, opening) {
    for (const fraction of [.23,.50,.76,1]) {
      const p=door.sample(opening,fraction,doorPoint);
      if (!this.pointClear(v,p.x,p.z,.095,p.y-v.y)) return false;
    }
    return true;
  }

  start(target, exiting = false) {
    if (this.active || !target?.v?.dims || target.v.interaction) return false;
    const { v } = target;
    if (Math.abs(v.speed || 0) > (exiting ? .9 : 2.2) || Math.abs(v.spin || 0) > .3 || Math.abs(v.lean || 0) > .65 && exiting) return false;
    const pv = target.kind === 'own' ? v : null;
    const cabin = !['bike','auto'].includes(v.type);
    if (cabin && (pv ? !pv.doors.size : !supportsInteraction(v))) {
      this.message('This vehicle has a sealed cabin model');
      return false;
    }
    const position = toLocal(v, this.walker.x, this.walker.z);
    const occupied = !exiting && (target.kind === 'ai' || pv?.npc);
    const nearSide = Math.sign(position.x) || -1;
    const sides = occupied && v.type !== 'bike' ? [-1] : v.type === 'bike' || v.type === 'auto' ? [nearSide, -nearSide] : [-1, 1];
    let chosen;
    for (const side of sides) { chosen = this.access(v,side,exiting,pv); if (chosen) break; }
    if (!chosen) { this.message('No room to use the door or mount'); return false; }
    const j = { target, v, pv, occupied, exiting, ...chosen, phase: pv ? (exiting ? 'reach' : 'approach') : 'stop', elapsed: 0, age: 0, progress: 0, support: exiting ? 1 : 0, origin: new THREE.Vector3(v.x, v.y, v.z) };
    this.active = j;
    v.interaction = j;
    if (!pv) v.jacked = true;
    return true;
  }

  next(j, phase) {
    j.phase = phase; j.elapsed = 0;
    this.last = phase;
  }

  beginTransfer(j) {
    this.next(j,!j.exiting && j.pv.type === 'bike' && Math.abs(j.pv.lean) > .40 ? 'righting' : 'transfer');
  }

  cancel() {
    const j = this.active;
    if (!j) return false;
    if (!['stop','approach','align','reach','open'].includes(j.phase)) {
      this.message('Finishing the current movement');
      return false;
    }
    if (j.door && j.door.state !== 'closed') this.close(j,false);
    else this.finish(j,false);
    return true;
  }

  finish(j, completed) {
    j.door?.release(j);
    if (j.target.kind === 'ai') {
      j.target.v.jacked = false;
      j.target.v.interaction = null;
    }
    if (j.pv) j.pv.interaction = null;
    this.walker.av.doorContact = null;
    this.active = null;
    this.last = completed ? 'complete' : 'cancelled';
    if (completed) this.complete(j.pv, j.exiting);
  }

  prepareWalker(pos, yaw, dt, slot) {
    const w = this.walker;
    w.x = pos.x; w.y = pos.y; w.z = pos.z; w.yaw = yaw;
    w.vx = w.vz = w.vy = w.speed = 0; w.ground = true; w._px = w.x;
    w.group.position.copy(pos); w.group.rotation.set(0,yaw,0,'YXZ');
    w.group.scale.setScalar(slot || 1);
    w.av.move(0, dt, 'idle', 'walk', 0, {lockFeet:false});
  }

  handle(j, av, amount, inside = false, adjust = false) {
    if (!j.door) return Infinity;
    const door = j.door;
    door.grip(grip, inside);
    door.outward(normal);
    if (inside) normal.negate();
    const side = j.side < 0 ? 'Right' : 'Left';
    if (adjust) {
      const arm = av.bones[side+'Arm'];
      const fore = av.bones[side+'ForeArm'], hand = av.bones[side+'Hand'];
      if (arm && fore && hand) {
        if (!inside) av.feet.forEach((f,i)=>f.ankle?.getWorldPosition(standingFeet[i]));
        arm.getWorldPosition(shoulder);
        fore.getWorldPosition(elbow);
        hand.getWorldPosition(wrist);
        const reach=shoulder.distanceTo(elbow)+elbow.distanceTo(wrist);
        target.subVectors(grip,shoulder);
        const dist = target.length();
        const budget = inside ? .48 : .31;
        target.setY(0).clampLength(0,Math.min(budget,Math.max(0,dist-reach+.095))*amount);
        av.root.position.add(target);
        av.bones.Spine?.rotateX((inside ? -.20 : -.07)*amount);
        av.root.updateMatrixWorld(true);
        if (!inside) av.feet.forEach((f,i)=>{ if (f.ankle) av.footTo(i,standingFeet[i],.92); });
      }
    }
    return av.contactHand(side,grip,normal,amount);
  }

  close(j, completed) {
    j.completed=completed;
    this.next(j,'close');
  }

  drivePose(v, dt) {
    const w = this.walker, av = w.av, bike = v.type === 'bike';
    v.driver.getWorldPosition(hip);
    const steering = v.steerAngle || 0;
    this.driverClock += dt;
    this.seatLook = THREE.MathUtils.damp(this.seatLook, v.vf < -.4 ? -.82 : clamp(steering * 1.05, -.4, .4), 5, dt);
    this.prepareWalker(hip, v.yaw, dt, v.driver.scale.x);
    const breath = Math.sin(this.driverClock * 2.9) * .012;
    av.seatPose(bike ? 'bike' : 'car', 1, hip, clamp((v.accelLong || 0) * .016, -.14, .12) + breath, v.body.rotation.z * .72, this.seatLook);
    this.drivingHands(v, av);
    if (!v.interaction && ['Thar','Roxx','ScorpioS11'].includes(v.variant) && v.vf > 0) {
      const gear = [3.8,8.9,14,21,31].filter(speed=>v.vf>speed).length;
      if (gear !== this.gear && this.gear !== undefined && !this.shifting) this.shifting=.44;
      this.gear=gear;
      if (this.shifting) {
        this.shifting=Math.max(0,this.shifting-dt);
        grip.set(v.driver.position.x+v.dims.W*.19,v.driver.position.y-.05,v.driver.position.z+.18);
        v.body.localToWorld(grip);
        av.handTo('Left',grip,Math.sin(this.shifting/.44*Math.PI)*.92);
      }
    }
  }

  drivingHands(v, av, influence = 1) {
    const bike = v.type === 'bike', wheel = v.steerWheel;
    for (const [name, side] of [['Left',1],['Right',-1]]) {
      if (!bike && wheel) {
        const r = wheel.userData.rimRadius * .93;
        // Riders regrip as the rim passes the bottom of the wheel.
        const regrip = v.steerAngle * 14 - clamp(v.steerAngle * 14, -1.9, 1.9);
        grip.set(side * r * Math.cos(regrip), side * r * Math.sin(regrip), -.022);
        wheel.localToWorld(grip);
      } else {
        const width = bike ? v.dims.W * .31 : .17;
        localSeat.copy(v.driver.position);
        grip.set(localSeat.x + side * width, localSeat.y + (bike ? .24 : .25), localSeat.z + (bike ? .53 : .42));
        grip.x += (v.steerAngle || 0) * .12;
        grip.z -= side * (v.steerAngle || 0) * .12;
        v.body.localToWorld(grip);
      }
      av.handTo(name, grip, influence);
      if (bike) {
        const scooter = profileFor(v) === profiles.scooter;
        foot.set(side * v.dims.W * .23, scooter ? .43 : .35, v.driver.position.z + (scooter ? .39 : -.09));
        v.body.localToWorld(foot);
        av.footTo(side > 0 ? 0 : 1, foot, influence);
      }
    }
  }

  transfer(j, av, u, dt, npc = null) {
    const v = j.pv, bike = v.type === 'bike', stand = npc ? j.npcStand : j.stand;
    const base = toWorld(v, stand.x, stand.z);
    const ground = this.world.heightAt(base.x, base.z, v.y);
    const scale = npc?.scale ?? v.driver.scale.x;
    const start = smoothstep(u, .04, .47), slide = smoothstep(u, .28, .89), legs = smoothstep(u, .24, .98);
    const entryHeading = v.yaw - j.side * Math.PI * .49;
    const facing = entryHeading + angle(entryHeading, v.yaw) * smoothstep(u, .20, .90);
    if (npc) {
      av.root.scale.setScalar(scale);
      av.root.rotation.set(0,facing,0,'YXZ');
      av.root.position.set(base.x,ground,base.z);
      av.move(0,dt);
    } else this.prepareWalker(target.set(base.x, ground, base.z), facing, dt, lerp(1,scale,start));
    if (!av.bones.Hips) return;
    av.bones.Hips.getWorldPosition(hip);
    localSeat.copy(npc?.position || v.driver.position);
    v.body.localToWorld(localSeat);
    const portal = toWorld(v, j.side * (v.dims.W * .5 + .03), j.z);
    const middle = smoothstep(u, .07, .48);
    hip.x = lerp(lerp(base.x, portal.x, middle), localSeat.x, slide);
    hip.z = lerp(lerp(base.z, portal.z, middle), localSeat.z, slide);
    hip.y = lerp(hip.y, localSeat.y, start) - (bike ? -.055 : .17) * Math.sin(Math.PI * slide);
    const pitch = (bike ? .25 : .51) * Math.sin(Math.PI * start);
    av.seatPose(bike ? 'bike' : 'car', legs, hip, pitch, j.side * .15 * Math.sin(Math.PI * slide), 0, 1);
    if (!npc) {
      const outer = j.side < 0 ? 1 : 0, weight = 1 - smoothstep(u,.23,.68);
      foot.set(base.x + Math.cos(v.yaw) * j.side * .06, ground + .085, base.z - Math.sin(v.yaw) * j.side * .06);
      av.footTo(outer, foot, weight * smoothstep(u,0,.15));
      if (bike) this.drivingHands(v,av,smoothstep(u,.33,.88));
      else if (j.door) {
        const insideFoot = 1-outer, leg=smoothstep(u,.13,.62);
        foot.set(j.side*-.04 + localSeat.x,ground+.17,localSeat.z+.29);
        foot.lerp(target.set(base.x,ground+.08,base.z+.14),1-leg);
        foot.y += Math.sin(leg*Math.PI)*.28;
        av.footTo(insideFoot,foot,smoothstep(u,.04,.15)*(1-smoothstep(u,.69,.98)));
      }
      this.walker.x = av.root.position.x; this.walker.z = av.root.position.z;
      this.walker.y = Math.max(ground, av.root.position.y);
    }
  }

  update(dt, mode, car, input, cameraYaw, solids) {
    const j = this.active;
    if (!j) {
      if (mode === 'car') this.drivePose(car,dt);
      return false;
    }
    const w = this.walker;
    j.age += dt; j.elapsed += dt;
    if (j.phase === 'stop') {
      if (!j.v.active || j.age > 2.6) { this.finish(j,false); return false; }
      this.walk(j, dt, input, cameraYaw, solids);
      if (j.v.speed <= .20) {
        const zone = this.access(j.v, j.side, false, null);
        if (!zone) { this.finish(j,false); return false; }
        j.pv = this.promote(j.target.v);
        const live = this.access(j.pv, j.side, false, j.pv);
        if (!live) { this.finish(j,false); return false; }
        Object.assign(j, live);
        j.pv.interaction = j;
        j.origin.set(j.pv.x,j.pv.y,j.pv.z);
        this.next(j,'approach');
      }
      return true;
    }
    const v = j.pv;
    if (!v.group.parent) { this.finish(j,false); return false; }
    w.av.doorContact=null;
    const drift = Math.hypot(v.x-j.origin.x,v.z-j.origin.z);
    if (drift > .35 && ['stop','approach','align','reach','open'].includes(j.phase) && this.cancel()) {
      this.message('Vehicle moved'); return false;
    }
    if (j.phase === 'approach' || j.phase === 'align') {
      this.walk(j, dt, input, cameraYaw, solids);
      if (j.elapsed > 5.5) { this.finish(j,false); this.message('Path to vehicle blocked'); }
      return true;
    }
    const at = toWorld(v, j.stand.x, j.stand.z), y = this.world.heightAt(at.x, at.z, v.y);
    const heading = v.yaw - j.side * Math.PI * .49;
    if (j.phase === 'reach' && j.elapsed < .055 && !this.pointClear(v,at.x,at.z,.38,.24,true)) {
      this.finish(j,false); this.message('The way is blocked'); return false;
    }
    if (j.phase === 'transfer' && (drift > .55 || j.elapsed > .12 && !this.pointClear(v,at.x,at.z,.29,.23))) {
      const toSeat = j.exiting || j.progress > .35;
      j.recovery = { from:j.progress, to:toSeat ? 1 : 0, completed:toSeat !== j.exiting };
      this.next(j,'recover');
    }
    if (['reach','open','vacate','righting'].includes(j.phase)) {
      if (j.exiting) this.drivePose(v,dt);
      else this.prepareWalker(target.set(w.x, y, w.z), heading, dt, 1);
    }
    if (j.phase === 'reach') {
      const amount=ease(j.elapsed / j.profile.pause);
      const error=this.handle(j,w.av,amount,j.exiting,true);
      if (j.door) {
        if (amount>.97 && error<.034) {
          this.sound('handle',at.x,y+.9,at.z);
          j.door.request(j,true);
          this.next(j,'open');
        } else if (j.elapsed>1.15) {
          this.message('Could not reach the door handle');
          this.finish(j,false);
        }
      } else if (j.elapsed>j.profile.pause) {
        if (j.occupied) this.next(j,'vacate'); else this.beginTransfer(j);
      }
    } else if (j.phase === 'open') {
      const door=j.door;
      const angleBefore=door.angle;
      if (!door.step(dt,amount=>this.sweepClear(v,door,amount))) {
        this.message('Door swing blocked');
        this.close(j,false);
      } else {
        const contact=j.exiting ? 1-smoothstep(door.angle,.36,.57) : 1;
        this.handle(j,w.av,contact,j.exiting,true);
        if (angleBefore===0 && door.angle>0) this.sound('hinge',at.x,y+.75,at.z);
        if (door.state==='open') {
          w.av.doorContact=null;
          if (j.occupied) this.next(j,'vacate'); else this.beginTransfer(j);
        }
      }
    } else if (j.phase === 'vacate') {
      if (!j.npcStand) {
        const placements = [.96,-1.05,.55].map(z => ({x:j.stand.x+j.side*.42,z:j.stand.z+z}));
        j.npcStand = placements.find(p => {
          const spot = toWorld(v,p.x,p.z);
          return this.pointClear(v,spot.x,spot.z,.38,.18,true);
        });
        if (!j.npcStand || !v.npc) { if (!v.npc) this.beginTransfer(j); else this.finish(j,false); return true; }
        this.sound('startle',at.x,y+.9,at.z);
      }
      const amount = clamp(j.elapsed / (j.profile.transfer + .24), 0, 1);
      this.transfer(j,v.npc.avatar,1 - ease(amount),dt,v.npc);
      if (amount >= 1) {
        const pos = v.npc.avatar.root.position;
        this.release(v, pos, j.side);
        this.sound('land',pos.x,y,pos.z);
        this.beginTransfer(j);
      }
    } else if (j.phase === 'righting') {
      const lift = smoothstep(j.elapsed,.04,.70);
      j.support = lift;
      w.av.bones.Spine?.rotateX(Math.sin(lift*Math.PI)*.34);
      if (j.elapsed>.74 && Math.abs(v.lean)<.20) this.next(j,'transfer');
      else if (j.elapsed>1.8) this.finish(j,false);
    } else if (j.phase === 'transfer') {
      const fraction = clamp(j.elapsed / j.profile.transfer, 0, 1);
      j.support = j.exiting ? 1 - smoothstep(fraction,.3,1) : Math.max(j.support,smoothstep(fraction,0,.65));
      j.progress = j.exiting ? 1-ease(fraction) : ease(fraction);
      this.transfer(j,w.av,j.progress,dt);
      if (!j.contactSound && fraction > .70) {
        j.contactSound=true;
        this.sound(j.exiting ? 'land' : v.type === 'bike' ? 'mount' : 'seat',at.x,y+.3,at.z);
      }
      if (fraction >= 1) {
        if (j.door) this.close(j,true); else this.finish(j,true);
      }
    } else if (j.phase === 'recover') {
      const recovery = j.recovery;
      const u = smoothstep(j.elapsed,0,.61);
      j.progress = lerp(recovery.from,recovery.to,u);
      this.transfer(j,w.av,j.progress,dt);
      if (u >= 1) { if (j.door) this.close(j,recovery.completed); else this.finish(j,recovery.completed); }
    } else if (j.phase === 'close') {
      const door=j.door, seated=j.completed ? !j.exiting : j.exiting;
      if (seated) this.drivePose(v,dt);
      else this.prepareWalker(target.set(w.x,y,w.z),heading,dt,1);
      const contact=ease(j.elapsed / .24);
      const error=this.handle(j,w.av,contact,seated,true);
      if (door.state==='closed') {
        this.sound('close',at.x,y+.65,at.z);
        this.finish(j,j.completed);
      } else if (door.state==='closing') {
        if (!door.step(dt,amount=>this.sweepClear(v,door,amount))) {
          door.request(j,true);
          this.next(j,'unblock');
        } else this.handle(j,w.av,1,seated,true);
      } else if (door.state==='open' || door.state==='opening') {
        if (contact>.94 && (error<.045 || !j.completed)) door.request(j,false);
        else if (j.elapsed>1.3) { this.message('Door remains open'); this.finish(j,j.completed); }
      }
    } else if (j.phase === 'unblock') {
      if (j.door.step(dt,amount=>this.sweepClear(v,j.door,amount)) && j.door.state==='open') this.finish(j,j.completed);
      else if (j.elapsed>1.1) { this.message('Door obstructed'); this.finish(j,j.completed); }
    }
    return true;
  }

  walk(j, dt, input, cameraYaw, solids) {
    const w = this.walker, v = j.pv || j.v;
    const waypoint = j.route[0] || j.stand;
    const pos = toWorld(v,waypoint.x,waypoint.z), yaw = v.yaw - j.side * Math.PI * .49;
    const distance = Math.hypot(w.x-pos.x,w.z-pos.z);
    if (distance < .13 && j.route.length > 1) j.route.shift();
    this.walker.update(dt, {...input, mx:0,mz:0,run:false,crouch:false,guarding:false,jump:false,goal:{...pos,yaw}}, cameraYaw, this.world, this.traffic, solids, this.crowd.nearby(w.x,w.z,w.y,1.65));
    if (j.phase === 'approach' && j.route.length === 1 && distance < .16) this.next(j,'align');
    if (j.phase === 'align' && distance < .095 && Math.abs(angle(w.yaw,yaw)) < .12 && j.elapsed > .08) this.next(j,'reach');
  }
}
