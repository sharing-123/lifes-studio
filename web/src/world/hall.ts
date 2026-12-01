import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { Key } from './state';

const FLOOR = -4.35;

const VAULT =  `
uniform float uWarm,uCool,uDim;
vec3 vault(vec3 d){
  vec3 c=mix(vec3(.0048,.0032,.0042), vec3(.027,.0145,.0125), exp(-abs(d.y-.05)*3.2));
  c+=vec3(.036,.018,.006)*exp(-(d.y-.06)*(d.y-.06)*42.)*uWarm;
  float a=atan(d.x,d.z);
  float pleat=pow(abs(sin(a*34.)),4.)*smoothstep(-.01,.16,d.y)*(1.-smoothstep(.2,.75,d.y));
  c*=1.+pleat*.55;
  c+=vec3(.120,.052,.017)*pow(max(0.,dot(d,normalize(vec3(.12,.07,-1.)))),6.)*uWarm;
  c+=vec3(.052,.008,.014)*pow(max(0.,dot(d,normalize(vec3(.9,.12,-.35)))),4.)*uWarm;
  c+=vec3(.007,.014,.040)*pow(max(0.,dot(d,normalize(vec3(-.92,.12,-.35)))),5.)*uCool;
  c+=vec3(.065,.043,.015)*pow(max(0.,d.y),3.)*uWarm*.5;
  return c*(1.-uDim*.55);
}`;

function environment(renderer: THREE.WebGLRenderer) {
  const env = new THREE.Scene(); env.background = new THREE.Color('#090608');
  const box = (color: string, power: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
  };
  box('#ffecd0', 6.2, 5, 3, -5, 5, 4); box('#ffc98a', 2.8, 0.8, 8, 6, 1, 3); box('#a9bfff', 3.4, 1, 7, -5, 0, -5);
  box('#ffffff', 3.4, 7, 0.4, 0, 6.5, -1); box('#ff7d62', 1.1, 4, 1, 2, -4, -4); box('#f6dca6', 0.9, 9, 5, 0, 0, 9);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; box('#ffd58c', 1.7, 0.22, 5, Math.sin(a) * 7.5, 1.5, Math.cos(a) * 7.5); }
  const pmrem = new THREE.PMREMGenerator(renderer); const tex = pmrem.fromScene(env, 0.03).texture; pmrem.dispose();
  return tex;
}

const UV_VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';

export function buildStage(scene: THREE.Scene, renderer: THREE.WebGLRenderer, rich: boolean) {
  scene.environment = environment(renderer);
  const shared = { uWarm: { value: 1 }, uCool: { value: 1 }, uDim: { value: 0 }, uTime: { value: 0 }, uScale: { value: 1 }, uMirror: { value: rich ? 1 : 0 } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(130, 48, 28), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: shared,
    vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 vP; ${VAULT} void main(){ gl_FragColor=vec4(vault(normalize(vP)),1.); }`,
  }));
  scene.add(dome);

  const key = new THREE.DirectionalLight('#ffeed6', 2.6); key.position.set(-5, 7, 6);
  key.castShadow = rich; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.03; key.shadow.radius = 5;
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 26 });
  const rim = new THREE.DirectionalLight('#93aeff', 2.4); rim.position.set(-6, 1.5, -6);
  const edge = new THREE.DirectionalLight('#ffb070', 2.2); edge.position.set(7, 0.5, -3);
  const top = new THREE.DirectionalLight('#ffdca0', 1.1); top.position.set(0.5, 9, -1);
  scene.add(key, rim, edge, top, new THREE.HemisphereLight('#cbbfd0', '#1a0b0a', 0.34));

  const floor = new THREE.Group(); floor.position.y = FLOOR; scene.add(floor);
  let mirror: Reflector | null = null;
  if (rich) {
    mirror = new Reflector(new THREE.CircleGeometry(100, 96), { textureWidth: 512, textureHeight: 512, color: 0x77706c });
    mirror.rotation.x = -Math.PI / 2; mirror.position.y = -0.84; floor.add(mirror);
    const reflect = mirror.onBeforeRender; let turn = 0;
    mirror.onBeforeRender = (...args) => { if (turn++ % 2 === 0) reflect.apply(mirror!, args); };
  }
  const marble = new THREE.Mesh(new THREE.CircleGeometry(100, 128), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: shared,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader:  `varying vec3 vW; uniform float uScale,uMirror,uTime; ${VAULT}
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}
float fbm(vec2 p){return n2(p)*.55+n2(p*2.3)*.3+n2(p*5.1)*.15;}
float ring(float r,float at,float w){return 1.-smoothstep(w,w+fwidth(r)*1.5,abs(r-at));}
void main(){
  vec2 p=vW.xz; float r=length(p), a=atan(p.y,p.x);
  float n=fbm(p*.19), m=fbm(p*.5+11.);
  float vein=pow(max(0.,1.-abs(sin((p.x*.31+p.y*.17+n*6.4)*1.35))),26.)+pow(max(0.,1.-abs(sin((p.x*-.2+p.y*.42+m*5.)))),40.)*.6;
  vec3 col=vec3(.0055,.0038,.0048)*(.7+m*.7)+vec3(.19,.115,.035)*vein*(.18+n*.55)*(1.-uDim*.7);
  float inlay=ring(r,5.35,.012)+ring(r,5.6,.035)+ring(r,8.9,.012)+ring(r,13.2,.05)+ring(r,13.55,.012)+ring(r,21.,.03);
  float ray=1.-smoothstep(.008,.008+fwidth(r*a)*1.2,abs(fract(a/6.28318*48.+.5)-.5)*r*.1309);
  inlay+=ray*step(5.6,r)*step(r,8.9)*.55;
  float star=abs(fract(a/6.28318*16.)-.5)*2.;
  inlay+=ring(r,9.2+star*3.6,.014)*.7;
  float shimmer=.55+.45*pow(max(0.,.5+.5*sin(a*3.-uTime*.35+r*.25)),3.);
  col+=vec3(.55,.36,.13)*inlay*shimmer*(1.-uDim*.65)*uWarm;
  col+=vec3(.045,.022,.009)*exp(-r*r*.02)*uWarm;
  float alpha=mix(1.,mix(.70,.94,smoothstep(3.,15.,r)),uMirror);
  float far=smoothstep(12.*uScale,44.*uScale,r);
  vec3 flatDir=normalize(vec3(vW.x-cameraPosition.x,0.,vW.z-cameraPosition.z));
  if(far>0.){ col=mix(col,vault(flatDir),far); alpha=mix(alpha,1.,far); }
  gl_FragColor=vec4(col,alpha);
}`,
  }));
  marble.rotation.x = -Math.PI / 2; marble.position.y = -0.83; floor.add(marble);

  const lacquer = new THREE.MeshPhysicalMaterial({ color: '#0c0709', roughness: 0.34, metalness: 0.45, clearcoat: 0.7, clearcoatRoughness: 0.3, envMapIntensity: 0.6 });
  const gold = new THREE.MeshStandardMaterial({ color: '#e9c373', metalness: 1, roughness: 0.3, envMapIntensity: 1.1 });
  const flutes: THREE.Matrix4[] = []; const dummy = new THREE.Object3D();
  for (const [r, h, y] of [[4.35, 0.16, -0.74], [3.75, 0.3, -0.52], [2.95, 0.2, -0.27]] as const) {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.05, h, 144), lacquer); disc.position.y = y; disc.receiveShadow = true; floor.add(disc);
    for (const edgeY of [y + h / 2, y - h / 2]) { const lip = new THREE.Mesh(new THREE.TorusGeometry(r + 0.02, edgeY > y ? 0.024 : 0.012, 10, 240), gold); lip.rotation.x = Math.PI / 2; lip.position.y = edgeY; floor.add(lip); }
    if (h > 0.25) for (let i = 0; i < 180; i++) { const a = (i / 180) * Math.PI * 2; dummy.position.set(Math.cos(a) * (r + 0.035), y, Math.sin(a) * (r + 0.035)); dummy.rotation.set(0, -a, 0); dummy.updateMatrix(); flutes.push(dummy.matrix.clone()); }
  }
  const band = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, 0.19, 0.032), gold, flutes.length); flutes.forEach((m, i) => band.setMatrixAt(i, m)); floor.add(band);
  const ticks = (inner: number, outer: number, count: number, major: number, opacity: number, y: number) => {
    const pts: number[] = [];
    for (let i = 0; i < count; i++) { const a = (i / count) * Math.PI * 2; const from = i % major ? inner + (outer - inner) * 0.55 : inner; pts.push(Math.cos(a) * from, 0, Math.sin(a) * from, Math.cos(a) * outer, 0, Math.sin(a) * outer); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#f0cf85', transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false })); l.position.y = y; floor.add(l); return l;
  };
  const dials = [ticks(2.45, 2.8, 360, 10, 0.55, -0.165), ticks(3.15, 3.55, 180, 15, 0.42, -0.365), ticks(4.65, 4.95, 120, 5, 0.3, -0.8), ticks(6.7, 6.82, 720, 20, 0.22, -0.8)];

  const hall = new THREE.Group(); hall.position.y = FLOOR - 0.85; scene.add(hall);
  const COLS = 22, RAD = 27, TALL = 17;
  const stone = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: `varying vec3 vN; varying vec3 vW; varying float vY; void main(){ vY=position.y/${TALL}.+.5; vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vW; varying float vY; ${VAULT}
void main(){
  vec3 v=normalize(cameraPosition-vW); vec3 n=normalize(vN); float f=max(0.,dot(n,v)); float a=atan(n.z,n.x);
  float flute=clamp(abs(sin(a*13.)),0.,1.);
  float lit=smoothstep(.0,.2,vY)*(1.-smoothstep(.5,.98,vY));
  vec3 base=vault(normalize(vW-cameraPosition));
  vec3 col=base*(.55+flute*.9*f)+vec3(.085,.052,.02)*pow(flute,14.)*pow(f,3.)*lit*uWarm;
  col+=vec3(.20,.125,.045)*pow(max(0.,1.-f),4.)*lit*uWarm;
  col+=vec3(.05,.022,.008)*exp(-vY*14.)*uWarm;
  gl_FragColor=vec4(col*(1.-uDim*.45),1.);
}`,
  });
  const shafts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.72, 0.86, TALL, 28, 1, true), stone, COLS);
  const collarMat = new THREE.MeshBasicMaterial({ color: '#8a6425', transparent: true, opacity: 0.85 });
  const collars = new THREE.InstancedMesh(new THREE.TorusGeometry(0.92, 0.045, 8, 40), collarMat, COLS * 4);
  for (let i = 0; i < COLS; i++) {
    const a = (i / COLS) * Math.PI * 2 + 0.07; const x = Math.sin(a) * RAD, z = Math.cos(a) * RAD;
    dummy.rotation.set(0, 0, 0); dummy.position.set(x, TALL / 2, z); dummy.scale.setScalar(1); dummy.updateMatrix(); shafts.setMatrixAt(i, dummy.matrix);
    [0.12, 0.42, 10.6, 10.95].forEach((y, k) => { dummy.position.set(x, y, z); dummy.rotation.set(Math.PI / 2, 0, 0); dummy.scale.setScalar(k === 0 ? 1.18 : k === 3 ? 1.1 : 1); dummy.updateMatrix(); collars.setMatrixAt(i * 4 + k, dummy.matrix); });
  }
  shafts.frustumCulled = collars.frustumCulled = false; hall.add(shafts, collars);
  for (const [r, y, t] of [[RAD, 11.35, 0.07], [RAD, 11.9, 0.025], [RAD - 0.4, 0.05, 0.03]] as const) { const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, 360), collarMat); m.rotation.x = Math.PI / 2; m.position.y = y; hall.add(m); }

  const oculus = new THREE.Group(); oculus.position.y = 5.55; scene.add(oculus);
  for (const [r, t, y] of [[3.4, 0.045, 0], [4.15, 0.018, 0.22], [5.3, 0.03, 0.5], [6.1, 0.012, 0.62]] as const) { const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 10, 260), gold); m.rotation.x = Math.PI / 2; m.position.y = y; oculus.add(m); }
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd48a').multiplyScalar(2.6) });
  const lamps = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.055), lampMat, 120);
  for (let i = 0; i < 120; i++) { const inner = i < 48; const a = (i / (inner ? 48 : 72)) * Math.PI * 2; const r = inner ? 3.4 : 5.3; dummy.position.set(Math.cos(a) * r, (inner ? -0.14 : 0.34) - (i % 2) * 0.1, Math.sin(a) * r); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1.9, 1); dummy.updateMatrix(); lamps.setMatrixAt(i, dummy.matrix); }
  oculus.add(lamps);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uA: { value: 1 }, uTime: shared.uTime },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 m=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-m.xyz; gl_Position=projectionMatrix*m; }',
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uA,uTime;
void main(){ float f=pow(clamp(abs(dot(normalize(vN),normalize(vV))),0.,1.),4.5);
float s=.55+.3*sin(vUv.x*150.+uTime*.21)+.15*sin(vUv.x*61.-uTime*.37);
float y=smoothstep(0.,.35,vUv.y)*(1.-smoothstep(.75,1.,vUv.y));
gl_FragColor=vec4(vec3(1.,.74,.40)*f*s*y*uA*.04,1.); }`,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 4.4, 12, 72, 1, true), beamMat); beam.position.y = 1.2; beam.renderOrder = 2; scene.add(beam);

  const orrery = new THREE.Group(); orrery.position.y = 0.25; scene.add(orrery);
  const ringGold = gold.clone(); ringGold.transparent = true; ringGold.envMapIntensity = 1.5; ringGold.roughness = 0.22;
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#ff9a7a', metalness: 0.9, roughness: 0.08, emissive: '#7a1620', emissiveIntensity: 1.4, transparent: true });
  const rings = ([[4.35, 0.016, 0.42, 0.2], [4.8, 0.007, -0.62, -0.35], [5.35, 0.024, 0.16, -0.12]] as const).map(([r, t, tx, tz], i) => {
    const g = new THREE.Group(); g.rotation.set(tx, 0, tz);
    const spin = new THREE.Group(); g.add(spin);
    const band1 = new THREE.Mesh(new THREE.TorusGeometry(r, t, 12, 300), ringGold); band1.rotation.x = Math.PI / 2; spin.add(band1);
    if (i !== 1) {
      const hair = new THREE.Mesh(new THREE.TorusGeometry(r + 0.13, 0.004, 6, 300), ringGold); hair.rotation.x = Math.PI / 2; spin.add(hair);
      const n = i ? 240 : 120; const marks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.008, 0.008), ringGold, n);
      for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; const long = k % 10 === 0; dummy.position.set(Math.cos(a) * (r + (long ? 0.075 : 0.05)), 0, Math.sin(a) * (r + (long ? 0.075 : 0.05))); dummy.rotation.set(0, -a, 0); dummy.scale.set(long ? 1.25 : 0.55, 1, 1); dummy.updateMatrix(); marks.setMatrixAt(k, dummy.matrix); }
      spin.add(marks);
    }
    for (let k = 0; k < 3 + i; k++) { const a = (k / (3 + i)) * Math.PI * 2 + i; const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(i === 1 ? 0.05 : 0.085, 0), stoneMat); jewel.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); jewel.scale.y = 1.35; spin.add(jewel); }
    orrery.add(g); return spin;
  });

  const N = rich ? 700 : 260; const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { const a = i * 2.39996, r = 2.8 + ((i * 53) % 131) / 7; pos.set([Math.cos(a) * r, -4 + ((i * 29) % 127) / 11, Math.sin(a) * r], i * 3); seed[i] = ((i * 61) % 101) / 101; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); dg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: shared.uTime, uA: { value: 1 }, uPx: { value: 1 } },
    vertexShader: `attribute float aSeed; uniform float uTime,uPx; varying float vA; void main(){ vec3 p=position; p.y+=sin(uTime*.13+aSeed*30.)*.35; vec4 m=modelViewMatrix*vec4(p,1.);
float big=step(.94,aSeed); gl_PointSize=min(34.,(.045+big*.16+aSeed*.03)*620./-m.z)*uPx; vA=(.35+.65*pow(max(0.,.5+.5*sin(uTime*(.6+aSeed)+aSeed*47.)),3.))*mix(1.,.28,big); gl_Position=projectionMatrix*m; }`,
    fragmentShader: 'uniform float uA; varying float vA; void main(){ float d=length(gl_PointCoord-.5)*2.; float s=pow(max(0.,1.-d),2.4); gl_FragColor=vec4(vec3(1.,.76,.38)*s*vA*uA*1.25,1.); }',
  });
  const dust = new THREE.Points(dg, dustMat); dust.frustumCulled = false; scene.add(dust);

  return {

    setRich(on: boolean) { if (mirror) mirror.visible = on; shared.uMirror.value = on ? 1 : 0; renderer.shadowMap.autoUpdate = on; },
    update(k: Key, time: number, scroll: number, distance: number) {
      const overhead = k.face < 0.4; floor.visible = hall.visible = overhead;
      shared.uWarm.value = k.warm; shared.uCool.value = k.cool; shared.uDim.value = k.dim; shared.uTime.value = time;
      key.intensity = 2.6 * k.warm * (1 - k.dim * 0.35); rim.intensity = 2.4 * k.cool * (1 - k.usg * 0.8); edge.intensity = 2.2 * k.warm * (1 - k.dim * 0.5); top.intensity = 1.1 * (1 - k.dim * 0.6);
      lacquer.envMapIntensity = 0.6 * (1 - k.usg * 0.8); lacquer.clearcoat = 0.7 - k.usg * 0.6;
      const grow = Math.max(1, (distance + 11) / RAD); hall.scale.set(grow, 1, grow); shared.uScale.value = grow;
      hall.rotation.y = scroll * 0.000028;
      oculus.visible = overhead; oculus.rotation.y = time * 0.025 + scroll * 0.00006;
      beam.visible = overhead; beamMat.uniforms.uA.value = (1 - k.dim) * k.warm; beam.rotation.y = time * 0.02;
      dials.forEach((d, i) => { d.rotation.y = (i % 2 ? -1 : 1) * (scroll * 0.00009 * (i + 1) + time * 0.008); (d.material as THREE.LineBasicMaterial).opacity = [0.55, 0.42, 0.3, 0.22][i] * (0.35 + k.ring * 0.65); });
      const o = k.orn; orrery.visible = o > 0.02; ringGold.opacity = Math.min(1, o); stoneMat.opacity = Math.min(1, o); ringGold.depthWrite = o > 0.7;
      orrery.scale.setScalar(1 + (1 - Math.min(1, o)) * 0.45);
      rings.forEach((r, i) => { r.rotation.y = (i % 2 ? -1 : 1) * (time * 0.035 * (i + 1) + scroll * 0.00022 * (1 + i * 0.4)); });
      dustMat.uniforms.uA.value = 0.35 + 0.65 * (1 - k.dim); dustMat.uniforms.uPx.value = renderer.getPixelRatio(); dust.rotation.y = time * 0.01 + scroll * 0.00003;
    },
  };
}
