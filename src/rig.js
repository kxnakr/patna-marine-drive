import * as THREE from 'three';

const current = new THREE.Vector3(), desired = new THREE.Vector3();
const rotation = new THREE.Quaternion(), parentRotation = new THREE.Quaternion();

export function aimJoint(joint, child, target) {
  joint.getWorldPosition(current);
  child.getWorldPosition(desired);
  desired.sub(current).normalize();
  current.negate().add(target).normalize();
  rotation.setFromUnitVectors(desired, current);
  joint.getWorldQuaternion(parentRotation);
  rotation.multiply(parentRotation);
  joint.parent.getWorldQuaternion(parentRotation);
  joint.quaternion.copy(parentRotation.invert().multiply(rotation));
  joint.updateMatrixWorld(true);
}

const start = new THREE.Vector3(), mid = new THREE.Vector3(), end = new THREE.Vector3();
const axis = new THREE.Vector3(), bend = new THREE.Vector3(), elbow = new THREE.Vector3(), tip = new THREE.Vector3();

export function reach(joint, hinge, hand, target, pole) {
  if (!joint || !hinge || !hand) return;
  joint.getWorldPosition(start);
  hinge.getWorldPosition(mid);
  hand.getWorldPosition(end);
  const a = start.distanceTo(mid), b = mid.distanceTo(end);
  axis.subVectors(target, start);
  const d = Math.min(a + b - 0.002, Math.max(Math.abs(a - b) + 0.002, axis.length()));
  if (axis.lengthSq() < 1e-8 || d <= 0) return;
  axis.normalize();
  bend.copy(pole).addScaledVector(axis, -pole.dot(axis)).normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  elbow.copy(start).addScaledVector(axis, along).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
  tip.copy(start).addScaledVector(axis, d);
  aimJoint(joint, hinge, elbow);
  aimJoint(hinge, hand, tip);
}

const boneName = (name) => name.replace(/^mixamorig\d*:?/, '').replace(/_\d+$/, '');

export function getBones(root) {
  const bones = {};
  root.traverse((o) => { if (o.isBone) bones[boneName(o.name)] = o; });
  return bones;
}

export function measureGaits(template) {
  const bones = getBones(template.root);
  const mixer = new THREE.AnimationMixer(template.root);
  const gaits = {};
  const frames = 48, h = new THREE.Vector3(), t = new THREE.Vector3();
  for (const name of ['walk', 'walk2', 'walkF', 'run']) {
    const clip = template.clips[name];
    if (!clip || !bones.LeftFoot || !bones.RightFoot) continue;
    const action = mixer.clipAction(clip).play();
    const samples = ['Left', 'Right'].map(() => []);
    for (let i = 0; i < frames; i++) {
      mixer.setTime(i / frames * clip.duration);
      template.root.updateMatrixWorld(true);
      ['Left', 'Right'].forEach((side, leg) => {
        bones[side + 'Foot'].getWorldPosition(h);
        (bones[side + 'ToeBase'] || bones[side + 'Foot']).getWorldPosition(t);
        samples[leg].push([Math.min(h.y, t.y), (h.z + t.z) * 0.5]);
      });
    }
    action.stop();
    const backwards = [], contacts = samples.map((poses) => {
      const lo = Math.min(...poses.map(([y]) => y)), hi = Math.max(...poses.map(([y]) => y));
      return poses.map(([y], i) => {
        const prev = poses[(i + frames - 1) % frames][1], next = poses[(i + 1) % frames][1];
        const travel = (prev - next) * frames * 0.5;
        const nearGround = y < lo + (hi - lo) * 0.26 + 0.014;
        if (nearGround && travel > 0.25) backwards.push(travel);
        return nearGround && travel > 0.12 ? 1 : 0;
      });
    });
    backwards.sort((a, b) => a - b);
    const stride = THREE.MathUtils.clamp(backwards[Math.floor(backwards.length * 0.48)] || (name === 'run' ? 3.7 : 1.5) * clip.duration, 0.72, 4.4);
    const phase = contacts[0].findIndex((value, i, row) => value && !row[(i + frames - 1) % frames]);
    gaits[name] = { stride, offset: Math.max(0, phase) / frames, contacts };
  }
  mixer.uncacheRoot(template.root);
  return gaits;
}

export function prepareCombat(template) {
  const bones = getBones(template.root);
  const mixer = new THREE.AnimationMixer(template.root);
  const upper = /^(?:Spine\d*|Neck\d*|Head|(?:Left|Right)(?:Shoulder|Arm|ForeArm|Hand\w*))$/;
  const moves = {};
  const chest = new THREE.Vector3(), wrist = [new THREE.Vector3(), new THREE.Vector3()];
  for (const name of ['jab', 'cross', 'hook', 'recoil', 'hitHead']) {
    const clip = template.clips[name];
    if (!clip) continue;
    const tracks = clip.tracks.flatMap((track) => {
      const key = boneName(track.name.split('.')[0]);
      return track.name.endsWith('.quaternion') && upper.test(key) ? [[key, track.createInterpolant()]] : [];
    });
    const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play();
    const baseline = [0, 0];
    let reach = -Infinity, contact = clip.duration * 0.48, hand = 'RightHand';
    for (let i = 0; i < 28; i++) {
      const t = i / 28 * clip.duration;
      mixer.setTime(t); template.root.updateMatrixWorld(true);
      (bones.Spine2 || bones.Spine).getWorldPosition(chest);
      ['LeftHand', 'RightHand'].forEach((key, side) => {
        bones[key].getWorldPosition(wrist[side]);
        const forward = wrist[side].z - chest.z;
        if (i === 0) baseline[side] = forward;
        const extension = forward + (forward - baseline[side]) * 0.28;
        if (extension > reach) { reach = extension; contact = t; hand = key; }
      });
    }
    action.stop();
    moves[name] = { tracks, duration: clip.duration, contact, hand };
  }
  mixer.uncacheRoot(template.root);
  return moves;
}
