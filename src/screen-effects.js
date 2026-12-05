import * as THREE from 'three';

// Highlights and occlusion share the main colour/depth buffer. No second world render.
export function screenEffects(renderer, compact, force) {
  const target = new THREE.WebGLRenderTarget(1,1,{
    type:THREE.HalfFloatType, depthTexture:new THREE.DepthTexture(1,1,THREE.UnsignedIntType),
    samples:force?4:2, stencilBuffer:false,
  });
  target.depthTexture.minFilter=target.depthTexture.magFilter=THREE.NearestFilter;
  const uniforms = {
    source:{value:target.texture}, depth:{value:target.depthTexture},
    pixel:{value:new THREE.Vector2()}, projection:{value:new THREE.Matrix4()},
    inverseProjection:{value:new THREE.Matrix4()}, inverseView:{value:new THREE.Matrix4()},
    wet:{value:0}, strength:{value:1}, compact:{value:compact?1:0},
  };
  const material=new THREE.ShaderMaterial({
    uniforms, depthTest:false, depthWrite:false,
    vertexShader:`
      varying vec2 screenUV;
      void main(){screenUV=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      varying vec2 screenUV;
      uniform sampler2D source,depth;
      uniform vec2 pixel;
      uniform mat4 projection,inverseProjection,inverseView;
      uniform float wet,strength,compact;

      vec3 viewAt(vec2 uv,float d){
        vec4 p=inverseProjection*vec4(uv*2.-1.,d*2.-1.,1.);
        return p.xyz/p.w;
      }
      float horizon(vec2 uv,vec3 p,vec3 n){
        float d=texture2D(depth,uv).r;
        vec3 delta=viewAt(uv,d)-p;
        float dist=length(delta);
        return max(0.,dot(n,delta)/max(dist,.001)-.075)*
          smoothstep(.027,.11,dist)*(1.-smoothstep(1.2,3.4,dist));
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
          float offset=r.z-viewAt(uv,depthHere).z;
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
      void main(){
        vec2 uv=screenUV;
        vec3 color=texture2D(source,uv).rgb;
        float d=texture2D(depth,uv).r;
        vec3 p=viewAt(uv,d);
        vec3 n=normalize(cross(dFdx(p),dFdy(p))+vec3(0.,0.,1e-10));
        if(dot(n,p)>0.) n=-n;
        if(d<.999995 && -p.z<215.){
          // Four azimuths with two horizon samples each. Soft distance weighting
          // rejects silhouette bleed and isolates contact-scale occlusion.
          vec2 radius=pixel*clamp(140./max(2.,-p.z),2.,24.);
          float ao=0.;
          for (int i=0;i<4;i++) {
            float angle=.29+float(i)*1.570796;
            vec2 dir=vec2(cos(angle),sin(angle))*radius;
            ao+=max(horizon(uv+dir*.45,p,n),horizon(uv+dir,p,n));
          }
          float stable=1.-smoothstep(.08,.48,length(dFdx(p))+length(dFdy(p)));
          color*=1.-min(.34,ao*.18)*stable*strength;
          if(wet>.06 && -p.z<76. && stable>.22){
            vec3 wp=(inverseView*vec4(p,1.)).xyz, wn=mat3(inverseView)*n;
            bool road=compact>.5 ? (abs(wp.y)<.09 && abs(wp.x)>1.5 && abs(wp.x)<12.55) : true;
            if(road && wn.y>.90){
              float confidence;
              vec3 glossy=reflectionRay(p,n,confidence);
              float f=pow(1.-max(0.,dot(n,normalize(-p))),2.);
              color=mix(color,glossy,confidence*wet*(.05+.24*f)*stable);
            }
          }
        }
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const composite=new THREE.Scene(), view=new THREE.Camera();
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  quad.frustumCulled=false; composite.add(quad);
  const size=new THREE.Vector2();
  return (scene,camera,wet,budget) => {
    if (!force && budget > 0) { renderer.render(scene,camera); return; }
    renderer.getDrawingBufferSize(size);
    if (size.x!==target.width || size.y!==target.height) target.setSize(size.x,size.y);
    uniforms.pixel.value.set(1/size.x,1/size.y);
    uniforms.projection.value.copy(camera.projectionMatrix);
    uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
    uniforms.inverseView.value.copy(camera.matrixWorld);
    uniforms.wet.value=wet;
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    renderer.setRenderTarget(previous);
    renderer.shadowMap.needsUpdate=false;
    renderer.render(composite,view);
  };
}
