import * as THREE from 'three';

export interface TissueUniforms {
  uTime: { value: number }; uGhost: { value: number }; uFade: { value: number }; uGlow: { value: number };
  uFlow: { value: number }; uGrain: { value: number }; uFibre: { value: number }; uCutColor: { value: THREE.Color }; uAccent: { value: THREE.Color };
}
export type Tissue = THREE.MeshPhysicalMaterial & { tissue: TissueUniforms };

export interface Look {
  color: string; cut?: string; roughness?: number; clearcoat?: number; grain?: number; fibre?: number;
  sheen?: string; vessel?: boolean; accent?: string;
}

const NOISE =  `
float hash3(vec3 p){p=fract(p*.3183099+vec3(.71,.113,.419));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fibres(vec3 p){float a=atan(p.z,p.x);vec3 q=vec3(a*9.+p.y*7.5,p.y*2.1-a*1.6,length(p.xz)*5.);
return noise3(q*vec3(1.7,.55,1.))*.62+noise3(q*vec3(4.3,1.3,2.))*.38;}
`;

export function tissue(look: Look): Tissue {
  const m = new THREE.MeshPhysicalMaterial({
    color: look.color, roughness: look.roughness ?? 0.46, metalness: 0, clearcoat: look.clearcoat ?? 0.62,
    clearcoatRoughness: 0.27, sheen: 0.5, sheenColor: new THREE.Color(look.sheen ?? '#ff9d86'), sheenRoughness: 0.55,
    side: THREE.DoubleSide, envMapIntensity: 0.9, transparent: true, forceSinglePass: true,
  }) as Tissue;
  const u: TissueUniforms = {
    uTime: { value: 0 }, uGhost: { value: 0 }, uFade: { value: 1 }, uGlow: { value: 0 }, uFlow: { value: 0 }, uGrain: { value: look.grain ?? 1 }, uFibre: { value: look.fibre ?? 1 },
    uCutColor: { value: new THREE.Color(look.cut ?? '#8e2f33') }, uAccent: { value: new THREE.Color(look.accent ?? '#ffd9a0') },
  };
  m.tissue = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vObj; ${look.vessel ? 'varying float vDist; attribute float aDist;' : 'varying float vFat; attribute float aFat;'}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vObj = position; ${look.vessel ? 'vDist = aDist;' : 'vFat = aFat;'}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vObj; ${look.vessel ? 'varying float vDist;' : 'varying float vFat;'}
uniform float uTime,uGhost,uFade,uGlow,uFlow,uGrain,uFibre; uniform vec3 uCutColor,uAccent;
${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float fib = fibres(vObj); float mott = noise3(vObj*3.1); float pore = noise3(vObj*26.);
diffuseColor.rgb *= 1. + (fib-.5)*.5*uFibre + (mott-.5)*.42*uGrain + (pore-.5)*.12*uGrain;
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(1.2,.82,.7), smoothstep(.55,.9,noise3(vObj*1.35+7.))*uGrain);
${look.vessel ? '' : `float fat = smoothstep(.34,.82, vFat*.95 + (noise3(vObj*6.5)-.5)*.75 + (noise3(vObj*19.)-.5)*.25);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.60,.355,.11)*(.8+noise3(vObj*13.)*.45), fat*.9);`}
if(!gl_FrontFacing){ float band=fibres(vObj*1.8+3.); diffuseColor.rgb = uCutColor*(.72+band*.62+(pore-.5)*.2); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + (noise3(vObj*9.)-.5)*.28, .08, 1.);
if(!gl_FrontFacing) roughnessFactor = .78;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ float h = (fibres(vObj)*.7*uFibre + noise3(vObj*21.)*.3*uGrain)*.021;
vec3 dpx=dFdx(-vViewPosition), dpy=dFdy(-vViewPosition); vec3 r1=cross(dpy,normal), r2=cross(normal,dpx);
float det=dot(dpx,r1); vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2); vec3 bent=abs(det)*normal-g; if(dot(bent,bent)>1e-24) normal=normalize(bent); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float rim = pow(max(0., 1.-abs(dot(normal, normalize(vViewPosition)))), 2.4);
totalEmissiveRadiance += uAccent * uGlow * (.16 + rim*1.05);
if(gl_FrontFacing) totalEmissiveRadiance += diffuseColor.rgb * vec3(1.35,.42,.26) * pow(rim,.9) * .3 * (1.-uGhost);
${look.vessel ? `float pulse = pow(max(0., .5+.5*sin(vDist*7.5 - uTime*3.4)), 9.); totalEmissiveRadiance += uAccent * uFlow * (pulse*1.5 + .05);` : ''}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
float shell = .035 + pow(rim,1.35)*.62;
gl_FragColor.a *= uFade * mix(1., shell, uGhost);
gl_FragColor.rgb += vec3(.55,.34,.3) * rim * uGhost * .35;`);
  };
  m.customProgramCacheKey = () => `tissue-${look.vessel ? 1 : 0}`;
  return m;
}

export function setPresence(mesh: THREE.Mesh, fade: number, ghost: number) {
  const m = mesh.material as Tissue;
  m.tissue.uFade.value = fade; m.tissue.uGhost.value = ghost;
  const see = fade < 0.995 || ghost > 0.005;
  m.depthWrite = !see || (ghost < 0.25 && fade > 0.6);
  mesh.visible = fade > 0.012;
  mesh.castShadow = !see;
}
