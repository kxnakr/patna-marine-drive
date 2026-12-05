import * as THREE from 'three';

// World-space current shared by the shallow bank and the open channel.
export function riverSurface(normalMap, sky, shore) {
  const flow = { value: 0 };
  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      daySky: sky.daySky, duskSky: sky.duskSky, nightSky: sky.nightSky,
      daylight: sky.uDay, sunset: sky.uGold, sunDir: sky.uSun, storm: sky.uStorm,
      normalMap: { value: normalMap }, flow,
      shore: { value: shore },
    },
    defines: { BANK: shore > 0 ? 1 : 0 },
    vertexShader: `
      varying vec3 riverPosition;
      #include <fog_pars_vertex>
      void main() {
        riverPosition = (modelMatrix * vec4(position,1.)).xyz;
        vec4 mvPosition = modelViewMatrix * vec4(position,1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec3 riverPosition;
      uniform sampler2D normalMap, daySky, duskSky, nightSky;
      uniform float flow, daylight, sunset, storm, shore;
      uniform vec3 sunDir;
      #include <fog_pars_fragment>
      vec3 reflection(vec3 ray) {
        float az = atan(ray.z,ray.x) * .15915494;
        float el = asin(clamp(ray.y,0.,1.)) * .63661977;
        vec2 uv = vec2(az + .90802, max(.007,el));
        vec3 day = mix(texture2D(daySky,uv).rgb,texture2D(duskSky,uv).rgb,sunset);
        vec3 lit = mix(day,vec3(.28,.33,.36),storm*.80);
        if (daylight > .999) return lit;
        return mix(texture2D(nightSky,vec2(az+.45446,uv.y)).rgb,lit,daylight);
      }
      void main() {
        vec2 p = riverPosition.xz;
        vec2 warp = vec2(sin(p.y*.030+p.x*.022),sin(p.x*.027-p.y*.017))*.21;
        vec2 longWave = texture2D(normalMap,p*vec2(.033,.014)-vec2(.002,.012)*flow+warp).rg-.5;
        vec2 shortWave = texture2D(normalMap,p.yx*vec2(.175,.230)+vec2(-.039,.014)*flow-warp.yx).rg-.5;
        float footprint = max(length(dFdx(p)),length(dFdy(p)));
        vec2 ripples = longWave*.24/(1.+footprint*.09) + shortWave*.094/(1.+footprint*.55);
        vec3 normal = normalize(vec3(ripples.x,1.,ripples.y));
        vec3 view = normalize(cameraPosition-riverPosition);
        float cosView = max(0.,dot(normal,view));
        float fresnel = .022+.978*pow(1.-cosView,5.);
        vec3 reflected = reflection(reflect(-view,normal));
        float shear = sin(p.x*.14+p.y*.041+sin(p.y*.016)*2.3);
        float silt = .51 + .25*sin(p.x*.073+p.y*.017+shear) + .11*sin(p.x*.25-p.y*.044-flow*.1);
        float bank = 0.;
        float foam = 0.;
        #if BANK == 1
          float edge = p.x - (shore + sin(p.y*.0055+.8)*22. + sin(p.y*.016)*9.);
          bank = exp(-max(edge,0.)*.087);
          float spread = max(fwidth(edge),.09);
          float ripple = sin(p.y*.59-flow*1.7)*.22+sin(p.y*.111+flow*.42)*.6;
          foam = (1.-smoothstep(.14,.51+spread,abs(edge-1.4+ripple))) * min(1.,.65/spread)
                * smoothstep(.44,.63,longWave.r+.53) * .28;
        #endif
        vec3 body = mix(vec3(.039,.058,.042),vec3(.117,.088,.046),silt);
        body = mix(body,vec3(.153,.122,.075),bank*.5);
        body *= (.89+longWave.y*.23) * (1.-storm*.33);
        float aerial=smoothstep(11.,65.,cameraPosition.y-riverPosition.y);
        float skyWeight=min(.87,fresnel+.034)*(1.-aerial*.56);
        vec3 color=mix(body*(.10+.90*daylight),reflected*.78,skyWeight);
        vec3 halfVector = normalize(sunDir+view);
        float glint = pow(max(0.,dot(normal,halfVector)),mix(112.,34.,clamp(footprint*.13+storm,0.,1.)));
        color += mix(vec3(.85,.73,.54),vec3(1.4,.56,.19),sunset)*glint*daylight*(1.-storm)*.44;
        color += vec3(.31,.30,.25)*foam*daylight;
        gl_FragColor = vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  material.name = 'Ganga silt, current and sky reflection';
  return { material, flow };
}
