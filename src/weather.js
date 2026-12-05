import * as THREE from 'three';

const modes = ['clear', 'monsoon', 'fog'];
const labels = ['Clear skies', 'Monsoon rain', 'Winter river fog'];

export function createWeather(scene, quality, initial) {
  let mode = Math.max(0, modes.indexOf(initial));
  let rain = mode === 1 ? 1 : 0, fog = mode === 2 ? 1 : 0;
  let wetness = rain, flash = 0, nextFlash = 8, lightning = 0;
  const count = quality.low ? 650 : 1700;
  const positions = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) positions[i*6+3] = 1;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions,3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time: {value:0}, strength:{value:0}, focus: {value:new THREE.Vector3()} },
    vertexShader: `
      uniform float time, strength;
      uniform vec3 focus;
      varying float alpha;
      float h(float x){return fract(sin(x*91.83)*4375.86);}
      void main(){
        float seed=float(gl_VertexID/2);
        float x=h(seed+.2), z=h(seed+11.2), y=h(seed+52.8);
        float tall=22.;
        vec3 volume=vec3(58.,tall,64.);
        float fall=time*(.65+.35*h(seed+13.2))*tall;
        vec3 world=vec3(x,y,z)*volume+vec3(-.11,-1.,.085)*fall;
        vec3 local=mod(world-focus+volume*.5,volume)-volume*.5;
        vec3 p=focus+local;
        float streak=(.30+h(seed+21.0)*.37)*position.x;
        p+=vec3(.11,1.,-.085)*streak;
        vec4 view=viewMatrix*vec4(p,1.);
        float d=length(view.xyz);
        vec3 edge=smoothstep(vec3(10.,7.,12.),volume*.5,abs(local));
        alpha=strength*smoothstep(1.8,5.,d)*(1.-smoothstep(24.,38.,d))*(.29+.34*x)
          *(1.-max(edge.x,max(edge.y,edge.z)));
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:`
      varying float alpha;
      void main(){
        gl_FragColor=vec4(.53,.65,.74,alpha*.68);
        #include <colorspace_fragment>
      }`,
  });
  const lines = new THREE.LineSegments(geometry,material);
  lines.name='Monsoon rain'; lines.frustumCulled=false; lines.renderOrder=5; lines.visible=false;
  scene.add(lines);
  return {
    get name() { return modes[mode]; },
    get rain() { return rain; },
    get fog() { return fog; },
    get wetness() { return wetness; },
    get flash() { return flash; },
    cycle() { mode=(mode+1)%modes.length; return labels[mode]; },
    update(dt,t,camera) {
      const oldRain=rain, oldFog=fog, oldWet=wetness, oldFlash=flash;
      rain=THREE.MathUtils.damp(rain,mode===1?1:0,1.7,dt);
      fog=THREE.MathUtils.damp(fog,mode===2?1:0,1.4,dt);
      wetness=THREE.MathUtils.damp(wetness,rain, mode===1?.82:.16,dt);
      if (rain>.55 && t>nextFlash) {
        lightning=.39; nextFlash=t+11+8*(.5+.5*Math.sin(t*1.03));
      }
      lightning=Math.max(0,lightning-dt);
      flash=lightning > 0 ? Math.max(0,Math.sin(lightning*41)) * (lightning/.39) : 0;
      lines.visible = rain > .025;
      if (lines.visible) {
        material.uniforms.time.value=t;
        material.uniforms.strength.value=rain;
        material.uniforms.focus.value.copy(camera.position);
      }
      return Math.max(Math.abs(rain-oldRain),Math.abs(fog-oldFog),Math.abs(wetness-oldWet),Math.abs(flash-oldFlash))>.00007;
    },
  };
}
