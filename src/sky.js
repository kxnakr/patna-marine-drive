import * as THREE from 'three';

const stages = ['day', 'dusk', 'night'];
const url = (stage, extension) => new URL('../assets/hdri/patna-' + stage + extension, import.meta.url);

export async function makeSky() {
  const loader = new THREE.TextureLoader();
  const maps = await Promise.all(stages.map(stage => loader.loadAsync(url(stage, '.webp').href)));
  for (const map of maps) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
  }
  const uniforms = {
    uDay: { value: 1 }, uGold: { value: 1 },
    daySky: { value: maps[0] }, duskSky: { value: maps[1] }, nightSky: { value: maps[2] },
    uSun: { value: new THREE.Vector3() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_Position.z = gl_Position.w;
      }`,
    fragmentShader: `varying vec3 direction;
      uniform sampler2D daySky, duskSky, nightSky;
      uniform float uDay, uGold;
      void main() {
        vec3 ray = normalize(direction);
        float altitude = asin(clamp(ray.y, -1., 1.));
        // Both daylight grades share a horizon and clouds throughout the transition.
        float az = atan(ray.z, ray.x) * .15915494;
        vec2 uv = vec2(az + .90802, clamp(altitude * .63661977, .001, .999));
        vec3 light;
        if (uGold > .999) light = texture2D(duskSky,uv).rgb;
        else if (uGold < .001) light = texture2D(daySky,uv).rgb;
        else light = mix(texture2D(daySky,uv).rgb,texture2D(duskSky,uv).rgb,uGold);
        if (uDay < .999) {
          vec3 dark = texture2D(nightSky, vec2(az + .45446, uv.y)).rgb;
          light = mix(dark, light, uDay);
        }
        gl_FragColor = vec4(light, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4500, 48, 24), material);
  sky.frustumCulled = false;
  // Depth-test after the opaque world to shade only uncovered sky pixels.
  sky.renderOrder = 1000;
  return { sky, uniforms };
}

export async function loadSkyLighting() {
  const entries = await Promise.all(stages.map(async stage => {
    const response = await fetch(url(stage, '.env.gz'));
    if (!response.ok) throw new Error('Missing sky lighting for ' + stage);
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const data = new Uint16Array(await new Response(stream).arrayBuffer());
    const texture = new THREE.DataTexture(data, 384, 512, THREE.RGBAFormat, THREE.HalfFloatType);
    texture.mapping = THREE.CubeUVReflectionMapping;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.colorSpace = THREE.LinearSRGBColorSpace;
    texture.needsUpdate = true;
    return [stage, texture];
  }));
  return Object.fromEntries(entries);
}

// Cross-fade the baked radiance atlases in linear light during time-of-day changes.
export function skyReflection(renderer, lighting) {
  const target = new THREE.WebGLRenderTarget(384, 512, { type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  target.texture.mapping = THREE.CubeUVReflectionMapping;
  target.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const material = new THREE.ShaderMaterial({
    uniforms: { day: { value: lighting.day }, dusk: { value: lighting.dusk },
      night: { value: lighting.night }, weights: { value: new THREE.Vector3() } },
    depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 sampleUv; void main(){ sampleUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `varying vec2 sampleUv; uniform sampler2D day,dusk,night; uniform vec3 weights;
      void main(){ gl_FragColor=vec4(texture2D(day,sampleUv).rgb*weights.x +
        texture2D(dusk,sampleUv).rgb*weights.y + texture2D(night,sampleUv).rgb*weights.z,1.); }`,
  });
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2),material));
  return (night, gold) => {
    if (night >= .999) return lighting.night;
    if (gold >= .999) return lighting.dusk;
    if (night <= .001 && gold <= .001) return lighting.day;
    const dusk = Math.min(1 - night, gold);
    material.uniforms.weights.value.set(1 - dusk - night, dusk, night);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target); renderer.render(scene,camera); renderer.setRenderTarget(previous);
    return target.texture;
  };
}
