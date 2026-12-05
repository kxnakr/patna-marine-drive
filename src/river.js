import * as THREE from 'three';

// [rx-water] The Ganga's surface: one physically lit material, no reflection render target.
//  - silty brown-grey-green water whose colour follows the real depth (a baked 10 m depth texture on the
//    real map, an analytic bank on the compact map): wet sand at the edge, then opaque silt
//  - Fresnel (IOR 1.333) reflection of whatever scene.environment is (the sky probe), sun glint from the
//    directional light; ripple roughness grows with distance so far water turns into a soft glint path
//  - wind ripples at two scales from one tileable normal map, drifting downstream (east, +z),
//    gust patches and long silt streaks along the current
//  - a thin broken foam / wet line where the water meets the sand, lapping in and out
const ROOT = new URL('../', import.meta.url).href;
const FLOW = new THREE.Vector2(0.06, 1).normalize();   // downstream, the Ganga runs west -> east past Patna

let ripples = null;
export function rippleTexture(fallback) {
  if (!ripples) {
    ripples = new THREE.TextureLoader().load(ROOT + 'assets/tex/water/ganga_ripples_nor.jpg');
    ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;
    ripples.anisotropy = 4;
    ripples.colorSpace = THREE.NoColorSpace;
  }
  if (!ripples.image && fallback?.image) { ripples.image = fallback.image; ripples.needsUpdate = true; }
  return ripples;
}

// Water depth below WATER_Y on a 10 m grid (RiverModel.H, NaN = dry city side), as an R8 texture:
// byte = (depth + 1 m) / 8 m. Returns { tex, box: Vector4(x0, z0, 1/(NX*G), 1/(NZ*G)) }.
export function riverDepthTexture(model, waterY) {
  const { NX, NZ, H } = model, G = 10;
  const data = new Uint8Array(NX * NZ);
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
    const h = H[i * NZ + j], d = Number.isNaN(h) ? -1 : waterY - h;
    data[i * NZ + j] = Math.max(0, Math.min(255, Math.round((d + 1) / 8 * 255)));
  }
  const tex = new THREE.DataTexture(data, NZ, NX, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  // node j sits at texel centre: u = ((z - z0) / G + 0.5) / NZ
  return { tex, box: new THREE.Vector4(model.x0 - G / 2, model.z0 - G / 2, 1 / (NX * G), 1 / (NZ * G)) };
}

// sky: kept for the signature (the sky uniforms); shore > 0: compact map's analytic bank at x = shore;
// depth: riverDepthTexture() result on the real map.
export function riverSurface(normalMap, sky, shore, depth = null) {
  const flow = { value: 0 };
  const material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.1, metalness: 0, ior: 1.333, specularIntensity: 1,
    envMapIntensity: 1,
  });
  const uniforms = {
    uRipple: { value: rippleTexture(normalMap) }, uFlow: flow,
    uDepth: { value: depth?.tex ?? null }, uDepthBox: { value: depth?.box ?? new THREE.Vector4() },
    uShore: { value: shore }, uFlowDir: { value: FLOW }, uStorm: sky?.uStorm ?? { value: 0 },
  };
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.defines = { ...(sh.defines || {}), WATER_DEPTHMAP: depth ? 1 : 0, WATER_BANK: shore > 0 ? 1 : 0 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWaterPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      // the sky probe below the horizon is ground: rippled water reflects the low sky instead
      .replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment
        .replace('reflectVec = inverseTransformDirection( reflectVec, viewMatrix );',
          'reflectVec = inverseTransformDirection( reflectVec, viewMatrix ); reflectVec.y = max(reflectVec.y, 0.02); reflectVec = normalize(reflectVec);'))
      .replace('#include <common>', `#include <common>
        varying vec3 vWaterPos;
        uniform sampler2D uRipple, uDepth;
        uniform vec4 uDepthBox;
        uniform float uFlow, uShore, uStorm;
        uniform vec2 uFlowDir;
        vec3 waterN; float waterRough, waterFoam;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 p = vWaterPos.xz;                       // x = north, y(z) = east
          float fp = max(length(dFdx(p)), length(dFdy(p)));   // metres per pixel
          vec2 fd = uFlowDir, fs = vec2(-fd.y, fd.x);  // along / across the current
          float t = uFlow;
          // ---- depth below the surface
          float depth = 6.0, puddle = 0.0;
          #if WATER_DEPTHMAP == 1
            depth = texture2D(uDepth, vec2((p.y - uDepthBox.y) * uDepthBox.w, (p.x - uDepthBox.x) * uDepthBox.z)).r * 8.0 - 1.0;
            puddle = smoothstep(-0.2, -0.5, depth);   // dips in dry ground (city side): stagnant, calm, murkier
            depth = mix(depth, 0.6, puddle);
          #elif WATER_BANK == 1
            float edge = p.x - (uShore + sin(p.y*.0055+.8)*22. + sin(p.y*.016)*9.);
            depth = edge * 0.06 - 0.08;
          #endif
          // ---- slow, broad features: gust patches (cats paws) and silt streaks drawn out by the current
          vec2 q = vec2(dot(p, fs), dot(p, fd));       // across, along
          float gust = textureLod(uRipple, p / 1700.0 + vec2(0.011, 0.017) * t * 0.01, 6.0).r;
          gust = smoothstep(0.38, 0.62, gust);
          float streak = textureLod(uRipple, vec2(q.x / 260.0, q.y / 2600.0 - t * 0.00012), 5.0).g;
          float plume = textureLod(uRipple, vec2(q.x / 900.0 + 0.3, q.y / 5200.0), 6.0).r;
          // ---- ripples: wind chop (fine, across-wind) on a slower swell, both carried downstream
          vec2 uvA = (p + fd * t * 0.55) / 23.0;
          vec2 uvB = mat2(0.8, -0.6, 0.6, 0.8) * (p + fd * t * 0.32 + vec2(0.0, t * 0.18)) / 5.3;
          vec2 uvC = mat2(0.28, 0.96, -0.96, 0.28) * (p + fd * t * 0.40) / 1.7;
          vec2 sA = texture2D(uRipple, uvA).rg * 2.0 - 1.0;
          vec2 sB = texture2D(uRipple, uvB).rg * 2.0 - 1.0;
          vec2 sC = texture2D(uRipple, uvC).rg * 2.0 - 1.0;
          float wind = mix(0.55, 1.15, gust) * (1.0 + uStorm * 1.2);
          float calm = smoothstep(0.02, 0.9, depth) * (1.0 - puddle * 0.8);    // the edge water is glassier
          vec2 s = (sA * 0.16 + sB * 0.11 * wind + sC * 0.06 * wind / (1.0 + fp * 2.0)) * mix(0.35, 1.0, calm);
          waterN = normalize(vec3(s.x, 1.0, s.y));
          // the slope variance the mip chain averages away goes into roughness: far water = broad soft glint
          waterRough = clamp(sqrt(0.0036 + fp * 0.010 * wind + 0.0025 * gust), 0.06, 0.32);
          // ---- body: opaque silt, colour from depth (sand under the first hand-span, then turbid khaki)
          vec3 silt = mix(vec3(0.205, 0.190, 0.130), vec3(0.128, 0.160, 0.118), smoothstep(0.3, 0.7, plume));   // silt brown <-> river green
          silt *= 0.86 + 0.28 * streak;
          silt = mix(silt, vec3(0.070, 0.100, 0.085), smoothstep(1.0, 5.5, depth) * 0.62);   // deep channel: darker and greener
          vec3 bed = vec3(0.215, 0.178, 0.125);         // wet sand seen through ~10 cm of muddy water
          vec3 body = mix(bed, silt, 1.0 - exp(-max(depth, 0.0) * 9.0));
          body = mix(body, vec3(0.075, 0.074, 0.050), puddle);
          // ---- foam / wet line at the waterline, lapping in and out
          float lap = 0.035 * sin(t * 1.15 + dot(p, vec2(0.21, 0.13))) + 0.02 * sin(t * 0.63 - p.y * 0.07);
          float d0 = depth + lap;
          float line = (1.0 - puddle) * smoothstep(-0.01, 0.02, d0) * (1.0 - smoothstep(0.035, 0.09, d0));
          float breakup = texture2D(uRipple, p / 3.1 + vec2(0.0, t * 0.02)).r;
          waterFoam = line * smoothstep(0.45, 0.65, breakup) * 0.6 + line * 0.12;
          waterFoam *= 1.0 / (1.0 + fp * 0.6);
          #if WATER_DEPTHMAP == 0 && WATER_BANK == 0
            waterFoam = 0.0;
          #endif
          diffuseColor.rgb = mix(body, vec3(0.36, 0.33, 0.28), waterFoam);
          waterRough = mix(waterRough, 0.8, waterFoam);
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = waterRough;')
      .replace('#include <normal_fragment_maps>', `
        normal = normalize((viewMatrix * vec4(waterN, 0.0)).xyz);`);
  };
  material.customProgramCacheKey = () => 'ganga-water' + (depth ? 'D' : '') + (shore > 0 ? 'B' : '');
  material.name = 'Ganga silt, current and sky reflection';
  return { material, flow };
}
