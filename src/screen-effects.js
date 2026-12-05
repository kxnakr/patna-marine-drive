import * as THREE from 'three';
import { GTAOPass } from '../lib/addons/GTAOPass.js';

// One HDR render of the world, then:
//   1. GTAO (three r170 GTAOPass, depth-reconstructed normals, no second scene pass) at half res,
//      applied to the linear HDR colour BEFORE tone mapping, faded out with distance;
//   2. a screen-space wet-road reflection when it rains;
//   3. a phone-camera grade: slight warm white balance, gentle saturation, tone mapping
//      (renderer.toneMapping), a mild contrast curve, a faint vignette and fine grain. No bloom.
// options.ao: false = no AO (cheap), 'half' (default high) or 'full' (ultra).
export function screenEffects(renderer, compact, force, options = {}) {
  const target = new THREE.WebGLRenderTarget(1,1,{
    type:THREE.HalfFloatType, depthTexture:new THREE.DepthTexture(1,1,THREE.UnsignedIntType),
    samples:force?4:2, stencilBuffer:false,
  });
  target.depthTexture.minFilter=target.depthTexture.magFilter=THREE.NearestFilter;
  let aoMode = options.ao ?? 'half';
  let gtao = null, gtaoCamera = null;
  const white = new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1); white.needsUpdate = true;
  const uniforms = {
    source:{value:target.texture}, depth:{value:target.depthTexture}, aoMap:{value:white},
    pixel:{value:new THREE.Vector2()}, projection:{value:new THREE.Matrix4()},
    inverseProjection:{value:new THREE.Matrix4()}, inverseView:{value:new THREE.Matrix4()},
    wet:{value:0}, aoStrength:{value:0}, compact:{value:compact?1:0}, time:{value:0},
    grade:{value:1},
  };
  const material=new THREE.ShaderMaterial({
    uniforms, depthTest:false, depthWrite:false,
    vertexShader:`
      varying vec2 screenUV;
      void main(){screenUV=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      varying vec2 screenUV;
      uniform sampler2D source,depth,aoMap;
      uniform vec2 pixel;
      uniform mat4 projection,inverseProjection,inverseView;
      uniform float wet,aoStrength,compact,time,grade;

      vec3 viewAt(vec2 uv,float d){
        vec4 p=inverseProjection*vec4(uv*2.-1.,d*2.-1.,1.);
        return p.xyz/p.w;
      }
      // For this perspective camera, clip x/y do not contribute to the
      // view-space depth. The ray only needs a scalar depth at each sample.
      float viewDepth(float depthValue){
        float z=depthValue*2.-1.;
        return (inverseProjection[2][2]*z+inverseProjection[3][2])/
               (inverseProjection[2][3]*z+inverseProjection[3][3]);
      }
      vec3 reflectionRay(vec3 p,vec3 normal,out float amount){
        vec3 ray=reflect(normalize(p),normal);
        float stepSize=.24+length(p)*.012;
        vec3 r=p+normal*.105;
        float prior=.0;
        amount=0.;
        for (int i=0;i<17;i++){
          r+=ray*stepSize; stepSize*=1.15;
          if(r.z>-.10) break;
          vec4 clip=projection*vec4(r,1.);
          vec2 uv=clip.xy/clip.w*.5+.5;
          if(any(lessThan(uv,vec2(.01)))||any(greaterThan(uv,vec2(.99)))) break;
          float depthHere=texture2D(depth,uv).r;
          float offset=r.z-viewDepth(depthHere);
          if(i>0 && offset<0. && prior>=0. && offset>-(stepSize*1.2+.12)){
            vec2 border=smoothstep(vec2(.014),vec2(.13),min(uv,1.-uv));
            amount=border.x*border.y*(1.-float(i)*.045);
            vec2 blur=pixel*2.3;
            return (texture2D(source,uv).rgb*2.+texture2D(source,uv+blur).rgb+texture2D(source,uv-blur).rgb)*.25;
          }
          prior=offset;
        }
        return vec3(0.);
      }
      float hash(vec2 p){ p=fract(p*vec2(443.897,441.423)); p+=dot(p,p.yx+19.19); return fract((p.x+p.y)*p.x); }
      void main(){
        vec2 uv=screenUV;
        vec3 color=texture2D(source,uv).rgb;
        float d=texture2D(depth,uv).r;
        if(d<.999995){
          vec3 p=viewAt(uv,d);
          float dist=-p.z;
          if(aoStrength>0.){
            // GTAO is ambient-only in spirit: keep it subtle and let it fade into the haze.
            float ao=texture2D(aoMap,uv).r;
            float fade=1.-smoothstep(60.,180.,dist);
            color*=mix(1.,ao,aoStrength*fade);
          }
          if(wet>.06 && dist<76.){
            vec3 px=dFdx(p), py=dFdy(p);
            vec3 n=normalize(cross(px,py)+vec3(0.,0.,1e-10));
            if(dot(n,p)>0.) n=-n;
            float stable=1.-smoothstep(.08,.48,length(px)+length(py));
            float up=dot(n,vec3(inverseView[0][1],inverseView[1][1],inverseView[2][1]));
            bool road=true;
            if(compact>.5){
              vec2 wp=(inverseView*vec4(p,1.)).xy;
              road=abs(wp.y)<.09 && abs(wp.x)>1.5 && abs(wp.x)<12.55;
            }
            if(road && up>.90 && stable>.22){
              float confidence;
              vec3 glossy=reflectionRay(p,n,confidence);
              float f=pow(1.-max(0.,dot(n,normalize(-p))),2.);
              color=mix(color,glossy,confidence*wet*(.05+.24*f)*stable);
            }
          }
        }
        // camera white balance: a touch warm, and slightly less saturated than the renderer
        float luma=dot(color,vec3(.2126,.7152,.0722));
        color=mix(color,mix(vec3(luma),color,.92)*vec3(1.025,1.,.965),grade);
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        // gentle phone-style S-curve on the display-referred image
        vec3 t=clamp(gl_FragColor.rgb,0.,1.);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,t*t*(3.-2.*t),.16*grade);
        #include <colorspace_fragment>
        // faint lens falloff and sensor grain (display space, no glow anywhere)
        vec2 q=uv-.5;
        gl_FragColor.rgb*=1.-grade*.16*smoothstep(.25,.95,dot(q,q)*2.1);
        gl_FragColor.rgb+=grade*(hash(gl_FragCoord.xy+fract(time)*vec2(97.,57.))-.5)*.014;
      }`,
  });
  const composite=new THREE.Scene(), view=new THREE.Camera();
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  quad.frustumCulled=false; composite.add(quad);
  const size=new THREE.Vector2();

  function ensureAO(camera, w, h) {
    if (!aoMode) return null;
    const div = aoMode === 'full' ? 1 : 2;
    const aw = Math.max(1, Math.round(w / div)), ah = Math.max(1, Math.round(h / div));
    if (!gtao || gtaoCamera !== camera) {
      gtao?.dispose();
      gtaoCamera = camera;
      gtao = new GTAOPass(null, camera, aw, ah, { depthTexture: target.depthTexture });
      gtao.output = GTAOPass.OUTPUT.Off;
      // metres: a car's skirt, a kerb, a person's feet, a barrier's foot
      gtao.updateGtaoMaterial({ radius: .9, distanceExponent: 1.6, thickness: 1.4, distanceFallOff: 1, scale: 1.1,
        samples: aoMode === 'full' ? 16 : 8 });
      gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: aoMode === 'full' ? 6 : 4, rings: 2, samples: aoMode === 'full' ? 16 : 8 });
    }
    if (gtao.width !== aw || gtao.height !== ah) gtao.setSize(aw, ah);
    return gtao;
  }

  const draw = (scene,camera,wet,budget) => {
    renderer.getDrawingBufferSize(size);
    if (size.x!==target.width || size.y!==target.height) target.setSize(size.x,size.y);
    uniforms.pixel.value.set(1/size.x,1/size.y);
    uniforms.projection.value.copy(camera.projectionMatrix);
    uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
    uniforms.inverseView.value.copy(camera.matrixWorld);
    uniforms.wet.value=budget > 1 && !force ? 0 : wet;
    uniforms.time.value=performance.now()*.001;
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    renderer.shadowMap.needsUpdate=false;
    // Under sustained frame drops the AO goes first; the grade stays so the look is stable.
    const ao = (force || budget === 0) ? ensureAO(camera, size.x, size.y) : null;
    if (ao) {
      ao.render(renderer, null, target);
      uniforms.aoMap.value = ao.gtaoMap; uniforms.aoStrength.value = .85;
    } else uniforms.aoStrength.value = 0;
    renderer.setRenderTarget(previous);
    renderer.render(composite,view);
  };
  draw.setAO = (mode) => { aoMode = mode; return aoMode; };
  Object.defineProperty(draw, 'ao', { get: () => aoMode });
  return draw;
}
