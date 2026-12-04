// Live local reflections for the car you drive: a cube probe at the car captures the real street
// (lane paint, trees, buildings, other cars, the sky at that moment) one face per frame, and the
// car's paint, chrome and glass reflect it through PMREM. The global sky probe stays on everything else.
import * as THREE from 'three';

export class CarReflections {
  constructor(renderer, size = 192) {
    this.renderer = renderer;
    this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.cam = new THREE.CubeCamera(0.4, 260, this.rt);
    this.face = 0; this.tick = 0; this.ready = false; this.car = null; this.mats = [];
  }

  // Give the driven car its own copies of its materials and point them at the probe.
  attach(car) {
    if (this.car === car) return;
    this.detach();
    this.car = car; this.ready = false; this.face = 0;
    // lamp materials are driven live by PlayerVehicle.render(): leave them shared
    const own = new Map(), live = new Set([car.headMat, car.tailMat, car.beamMat]);
    car.group.traverse((o) => {
      if (!o.isMesh || !o.material || live.has(o.material) || o.material.isMeshBasicMaterial || o.material.envMapIntensity === undefined) return;
      // only surfaces that mirror the street (paint, chrome, glass, lenses); rough trim and the
      // cabin stay on the sky probe, so the interior isn't lit by the bright street capture
      const m0 = Array.isArray(o.material) ? o.material[0] : o.material;
      if (/(^|_)int(_|\d|$)|seat|interior|leather|lether/i.test(o.name + ' ' + m0.name)) return;
      if (!(m0.userData.paint || m0.clearcoat > 0 || m0.metalness > 0.5 || m0.roughness < 0.3 || m0.transparent)) return;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      const out = list.map((m) => {
        if (!own.has(m)) { const c = m.clone(); c.userData = { ...m.userData, probeOf: m, envI: m.envMapIntensity };
          // clone() drops shader patches (tinted glass etc.): carry them over
          c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; own.set(m, c); }
        return own.get(m);
      });
      o.material = Array.isArray(o.material) ? out : out[0];
    });
    this.mats = [...own.values()];
  }

  detach() {
    if (!this.car) return;
    this.car.group.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const back = (m) => m.userData?.probeOf || m;
      o.material = Array.isArray(o.material) ? o.material.map(back) : back(o.material);
    });
    for (const m of this.mats) m.dispose();
    this.mats = []; this.car = null;
  }

  // One cube face per frame (a full refresh every 6 frames); the first fill renders all six.
  update(scene) {
    const car = this.car;
    if (!car) return;
    // capture on every other frame: a full refresh about 5 times a second at 60 fps
    if (this.ready && (this.tick++ & 1)) return;
    const r = this.renderer, cam = this.cam;
    car.group.updateMatrixWorld();
    cam.position.set(car.x, car.y + 0.95, car.z);
    cam.updateMatrixWorld();
    const shadowAuto = r.shadowMap.autoUpdate, xr = r.xr.enabled;
    r.shadowMap.autoUpdate = false; r.xr.enabled = false;
    const hidden = car.group.visible; car.group.visible = false;
    const prevTarget = r.getRenderTarget(), prevTone = r.toneMapping;
    const faces = this.ready ? [this.face] : [0, 1, 2, 3, 4, 5];
    // CubeCamera children are the six face cameras in +x, -x, +y, -y, +z, -z order
    if (cam.coordinateSystem !== r.coordinateSystem) { cam.coordinateSystem = r.coordinateSystem; cam.updateCoordinateSystem(); }
    for (const f of faces) {
      r.setRenderTarget(this.rt, f);
      r.render(scene, cam.children[f]);
    }
    r.setRenderTarget(prevTarget); r.toneMapping = prevTone;
    car.group.visible = hidden; r.shadowMap.autoUpdate = shadowAuto; r.xr.enabled = xr;
    this.face = (this.face + 1) % 6;
    // prefilter (PMREM) once per complete cube, not per face
    if (this.face === 0) this.rt.texture.needsPMREMUpdate = true;
    // a material's own envMap ignores scene.environmentIntensity: keep the same day/night scaling
    const k = scene.environmentIntensity ?? 1;
    for (const m of this.mats) m.envMapIntensity = m.userData.envI * k;
    if (!this.ready) {
      this.ready = true;
      for (const m of this.mats) { m.envMap = this.rt.texture; m.needsUpdate = true; }
    }
  }
}
