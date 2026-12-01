import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const FINISH = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uSpeed: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader:  `uniform sampler2D tDiffuse; uniform float uTime,uSpeed; varying vec2 vUv;
void main(){
  vec2 d=vUv-.5; float r=dot(d,d); vec2 s=d*r*uSpeed*.045;
  vec3 c=vec3(texture2D(tDiffuse,vUv+s).r, texture2D(tDiffuse,vUv).g, texture2D(tDiffuse,vUv-s).b);
  float flare=0.;
  for(int i=1;i<=3;i++){ float o=float(i)*.022; float w=1.-float(i)/4.;
    vec3 a=texture2D(tDiffuse,vUv+vec2(o,0.)).rgb, b=texture2D(tDiffuse,vUv-vec2(o,0.)).rgb;
    flare+=(max(0.,dot(a,vec3(.33))-.8)+max(0.,dot(b,vec3(.33))-.8))*w; }
  c+=vec3(1.,.76,.44)*flare*.26;
  float l=dot(c,vec3(.2126,.7152,.0722));
  c+=vec3(.010,.000,.007)*(1.-l)*(1.-l);
  c*=mix(vec3(1.),vec3(1.05,1.0,.92),smoothstep(.25,.9,l));
  c=mix(c,c*c*(3.-2.*c),.24);
  c*=1.-smoothstep(.16,.72,r)*.62;
  float n=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*91.7, vec2(12.9898,78.233)))*43758.5453);
  c+=(n-.5)*.02;
  gl_FragColor=vec4(c,1.);
}`,
};

export function buildPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, msaa: boolean) {
  const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: msaa ? 2 : 0 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.55, 0.92); composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const finish = new ShaderPass(FINISH); composer.addPass(finish);
  return {
    bloom, target: composer.readBuffer,
    size(w: number, h: number, ratio: number) { composer.setPixelRatio(ratio); composer.setSize(w, h); },
    render(time: number, speed: number) { finish.uniforms.uTime.value = time; finish.uniforms.uSpeed.value = speed; composer.render(); },
    dispose() { composer.dispose(); },
  };
}
