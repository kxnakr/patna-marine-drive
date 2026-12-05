// Bare Gangetic mud for the city side: the embankment slope, the strip below it and the ground between
// the houses. Three CC0 Poly Haven photo textures (dry field mud, cracked dry silt, damp mud) blended by
// world-space noise, with worn footpaths, darker damp hollows and erosion rills down the slope.
import * as THREE from 'three';
import * as C from './config.js';
import { strip } from './geo.js';

const ROOT = new URL('../', import.meta.url).href;
let shared = null;
export function textures() {
  if (shared) return shared;
  const tl = new THREE.TextureLoader();
  const T = (f, srgb = true) => {
    const t = tl.load(ROOT + 'assets/tex/city/' + f);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  shared = { mud: T('dry_mud_field_001_diff.jpg'), crack: T('dry_ground_01_diff.jpg'), damp: T('brown_mud_02_diff.jpg') };
  return shared;
}

// slope = true adds downhill erosion rills (the slope runs along x)
export function mudMaterial({ slope = false, tint = 0xffffff } = {}) {
  const t = textures();
  const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 1, map: t.mud });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCrack = { value: t.crack }; sh.uniforms.uDamp = { value: t.damp };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMudP;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvMudP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vMudP; uniform sampler2D uCrack, uDamp;
        float mHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float mNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(mHash(i), mHash(i + vec2(1, 0)), f.x), mix(mHash(i + vec2(0, 1)), mHash(i + vec2(1, 1)), f.x), f.y); }
        float mFbm(vec2 p) { return mNoise(p) * .5 + mNoise(p * 2.03 + 7.1) * .3 + mNoise(p * 4.1 + 3.7) * .2; }`)
      .replace('#include <map_fragment>', `
        vec2 wp = vMudP.xz;
        vec3 mud = mix(texture2D(map, wp / 3.1).rgb, texture2D(map, wp / 11.3 + .37).rgb, .4);
        vec3 crack = texture2D(uCrack, wp / 2.6).rgb * vec3(.93, .86, .76);
        vec3 damp = texture2D(uDamp, wp / 2.9).rgb;
        float n1 = mFbm(wp * .045), n2 = mFbm(wp * .11 + 19.), n3 = mFbm(wp * .3 + 5.);
        float cr = smoothstep(.56, .72, n1);                    // baked, cracked silt patches
        float dp = smoothstep(.6, .78, n2) * (1. - cr);         // darker damp hollows
        vec3 g = mix(mud, crack, cr * .85);
        g = mix(g, damp * .85, dp * .8);
        // worn footpaths: meandering lighter, smoother bands
        float path = 1. - smoothstep(.0, .9, abs(sin(wp.y * .021 + n1 * 3.) * 9. + (wp.x + 52.) * .9 - 2.));
        ${slope ? `
        float rill = smoothstep(.83, .97, mNoise(vec2(wp.y * .9 + n3 * 1.3, wp.x * .05))) * smoothstep(-35.5, -30., wp.x) * (1. - smoothstep(-20., -17., wp.x));
        g *= 1. - rill * .38;
        path = 0.;` : ''}
        g = mix(g, g * 1.12 + vec3(.03, .025, .015), path * .55);
        g *= .9 + n3 * .2;
        diffuseColor.rgb *= g * 1.08;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(1. - dp * .25 - path * .1, .6, 1.);`);
  };
  mat.customProgramCacheKey = () => 'cityMud' + (slope ? 'S' : '');
  return mat;
}

// Flat mud from the lane at the slope foot back under the houses.
export function cityGround(scene, x0, x1) {
  const zz = C.ZEND + 600;
  const m = new THREE.Mesh(strip(x0, -zz, x1, zz, -C.EMB + 0.015, 0, 1, 1 / 6, 60), mudMaterial({ tint: 0xe6ddd0 }));
  m.receiveShadow = true; m.name = 'City mud'; scene.add(m);
  return m;
}
